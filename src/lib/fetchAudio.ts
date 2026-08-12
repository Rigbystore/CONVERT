export interface FetchedAudio {
  blob: Blob;
  filename: string;
  title?: string;
}

export class LinkError extends Error {
  hint?: string;
  constructor(message: string, hint?: string) {
    super(message);
    this.hint = hint;
  }
}

const CORS_HINT =
  "Website konverter lain bisa karena mereka punya SERVER yang mengunduh dari YouTube/SoundCloud (server-ke-server tidak kena CORS). " +
  "Aplikasi ini 100% frontend, jadi browser-lah yang harus mengunduh — dan itu diblokir oleh kebijakan CORS. " +
  "Solusi pasti berhasil: unduh dulu file audio/video-nya, lalu seret ke tab \"Upload File\" — konversi tetap jalan 100% offline.";

// ---------- Helpers ----------

function fetchWithTimeout(url: string, ms: number, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(t));
}

// Proxy CORS publik — dipakai sebagai fallback terakhir.
const CORS_PROXIES: ((u: string) => string)[] = [
  (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
  (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  (u) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(u)}`,
];

async function fetchBlobWithProxies(
  url: string,
  timeout = 90000,
  onStatus?: (s: string) => void
): Promise<Blob> {
  // 1. Coba langsung
  try {
    onStatus?.("Mengunduh audio langsung…");
    const res = await fetchWithTimeout(url, timeout);
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0) return blob;
    }
  } catch {
    /* lanjut ke proxy */
  }
  // 2. Coba lewat proxy CORS publik
  for (let i = 0; i < CORS_PROXIES.length; i++) {
    try {
      onStatus?.(`Mencoba lewat proxy CORS publik (${i + 1}/${CORS_PROXIES.length})…`);
      const res = await fetchWithTimeout(CORS_PROXIES[i](url), timeout);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.size > 0) return blob;
    } catch {
      /* coba proxy berikutnya */
    }
  }
  throw new Error("Semua jalur unduhan (langsung + proxy CORS) gagal.");
}

export function detectSource(raw: string): "youtube" | "soundcloud" | "direct" | "invalid" {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return "invalid";
  }
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtu.be"
  ) {
    return "youtube";
  }
  if (host === "soundcloud.com" || host === "on.soundcloud.com" || host === "m.soundcloud.com") {
    return "soundcloud";
  }
  return "direct";
}

export function extractYoutubeId(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") return u.pathname.slice(1).split("/")[0] || null;
    if (u.pathname.startsWith("/shorts/")) return u.pathname.split("/")[2] || null;
    if (u.pathname.startsWith("/embed/")) return u.pathname.split("/")[2] || null;
    return u.searchParams.get("v");
  } catch {
    return null;
  }
}

function sanitize(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120) || "audio";
}

// ---------- YouTube: Piped + Invidious + fallback proxy ----------

const PIPED_INSTANCES = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://api.piped.private.coffee",
  "https://pipedapi.reallyaweso.me",
];

const INVIDIOUS_INSTANCES = [
  "https://inv.nadeko.net",
  "https://invidious.nerdvpn.de",
  "https://yewtu.be",
  "https://invidious.f5.si",
];

interface PipedStream {
  url: string;
  bitrate?: number;
  mimeType?: string;
}

interface InvFormat {
  url: string;
  bitrate?: string;
  type?: string;
}

async function tryPiped(
  id: string,
  onStatus?: (s: string) => void
): Promise<FetchedAudio | null> {
  for (const base of PIPED_INSTANCES) {
    try {
      onStatus?.(`Mencoba gateway Piped: ${new URL(base).hostname}…`);
      const res = await fetchWithTimeout(`${base}/streams/${id}`, 9000);
      if (!res.ok) continue;
      const data = (await res.json()) as { title?: string; audioStreams?: PipedStream[] };
      const streams = (data.audioStreams ?? []).filter((s) => s.url);
      if (streams.length === 0) continue;
      streams.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
      const best = streams[0];
      const blob = await fetchBlobWithProxies(best.url, 90000, onStatus);
      const ext = best.mimeType?.includes("webm") ? "webm" : "m4a";
      const title = data.title ? sanitize(data.title) : `youtube_${id}`;
      return { blob, filename: `${title}.${ext}`, title: data.title };
    } catch {
      /* instance berikutnya */
    }
  }
  return null;
}

async function tryInvidious(
  id: string,
  onStatus?: (s: string) => void
): Promise<FetchedAudio | null> {
  for (const base of INVIDIOUS_INSTANCES) {
    try {
      onStatus?.(`Mencoba gateway Invidious: ${new URL(base).hostname}…`);
      const res = await fetchWithTimeout(`${base}/api/v1/videos/${id}`, 9000);
      if (!res.ok) continue;
      const data = (await res.json()) as { title?: string; adaptiveFormats?: InvFormat[] };
      const formats = (data.adaptiveFormats ?? []).filter(
        (f) => f.url && f.type?.startsWith("audio/")
      );
      if (formats.length === 0) continue;
      formats.sort((a, b) => parseInt(b.bitrate ?? "0", 10) - parseInt(a.bitrate ?? "0", 10));
      const best = formats[0];

      // Bangun URL yang diproksi lewat instance Invidious sendiri (local=true)
      // supaya unduhan ikut CORS-nya instance, bukan googlevideo.com.
      let streamUrl = best.url;
      try {
        const su = new URL(best.url);
        streamUrl = `${base}${su.pathname}${su.search}${su.search ? "&" : "?"}local=true`;
      } catch {
        /* pakai URL asli */
      }

      let blob: Blob;
      try {
        blob = await fetchBlobWithProxies(streamUrl, 90000, onStatus);
      } catch {
        blob = await fetchBlobWithProxies(best.url, 90000, onStatus);
      }
      const ext = best.type?.includes("webm") ? "webm" : "m4a";
      const title = data.title ? sanitize(data.title) : `youtube_${id}`;
      return { blob, filename: `${title}.${ext}`, title: data.title };
    } catch {
      /* instance berikutnya */
    }
  }
  return null;
}

async function fetchYoutube(raw: string, onStatus?: (s: string) => void): Promise<FetchedAudio> {
  const id = extractYoutubeId(raw);
  if (!id) {
    throw new LinkError("Link YouTube tidak valid — ID video tidak ditemukan.");
  }

  const viaPiped = await tryPiped(id, onStatus);
  if (viaPiped) return viaPiped;

  const viaInvidious = await tryInvidious(id, onStatus);
  if (viaInvidious) return viaInvidious;

  throw new LinkError(
    "Semua gateway publik (Piped & Invidious) gagal diakses dari browser kamu saat ini.",
    CORS_HINT
  );
}

// ---------- SoundCloud ----------

async function fetchSoundcloud(): Promise<FetchedAudio> {
  throw new LinkError(
    "SoundCloud mewajibkan API key yang hanya boleh dipakai dari server, jadi tidak bisa diambil langsung oleh browser.",
    CORS_HINT
  );
}

// ---------- Link audio/video langsung ----------

async function fetchDirect(raw: string, onStatus?: (s: string) => void): Promise<FetchedAudio> {
  try {
    const blob = await fetchBlobWithProxies(raw.trim(), 90000, onStatus);
    const u = new URL(raw.trim());
    const last = decodeURIComponent(u.pathname.split("/").pop() || "audio");
    const filename = /\.[a-zA-Z0-9]{2,4}$/.test(last) ? sanitize(last) : `${sanitize(last)}.mp4`;
    return { blob, filename };
  } catch (e) {
    if (e instanceof LinkError) throw e;
    throw new LinkError(
      "Tidak bisa mengunduh dari link tersebut, baik langsung maupun lewat proxy CORS.",
      "Pastikan link menunjuk langsung ke file audio/video. " + CORS_HINT
    );
  }
}

export async function fetchAudioFromLink(
  raw: string,
  onStatus?: (s: string) => void
): Promise<FetchedAudio> {
  const kind = detectSource(raw);
  switch (kind) {
    case "youtube":
      return fetchYoutube(raw, onStatus);
    case "soundcloud":
      return fetchSoundcloud();
    case "direct":
      return fetchDirect(raw, onStatus);
    default:
      throw new LinkError("Link tidak valid. Tempelkan URL lengkap, contoh: https://youtu.be/xxxx");
  }
}
