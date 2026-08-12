import { useCallback, useEffect, useRef, useState } from "react";
import { convertToMp3 } from "./lib/ffmpeg";
import { fetchAudioFromLink, detectSource, LinkError } from "./lib/fetchAudio";

type Bitrate = 128 | 192 | 320;
type Tab = "link" | "file";
type Phase = "idle" | "fetching" | "loading" | "converting" | "done" | "error";

interface Result {
  url: string;
  name: string;
  size: number;
}

const BITRATES: { value: Bitrate; label: string; desc: string }[] = [
  { value: 128, label: "128 kbps", desc: "Hemat ukuran" },
  { value: 192, label: "192 kbps", desc: "Seimbang" },
  { value: 320, label: "320 kbps", desc: "Kualitas terbaik" },
];

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function MusicIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </svg>
  );
}

export default function App() {
  const [tab, setTab] = useState<Tab>("link");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [bitrate, setBitrate] = useState<Bitrate>(192);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<{ msg: string; hint?: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [logLine, setLogLine] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  const busy = phase === "fetching" || phase === "loading" || phase === "converting";

  const reset = () => {
    setPhase("idle");
    setProgress(0);
    setError(null);
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    setResult(null);
    setLogLine("");
  };

  const runConversion = useCallback(
    async (input: Blob, inputName: string) => {
      setPhase("loading");
      setProgress(0);
      setLogLine("Memuat mesin FFmpeg.wasm (±31 MB, hanya sekali)…");
      try {
        setPhase("converting");
        const blob = await convertToMp3(input, inputName, {
          bitrate,
          onProgress: (r) => setProgress(r),
          onLog: (m) => setLogLine(m),
        });
        const outName = inputName.replace(/\.[a-zA-Z0-9]+$/, "") + `_${bitrate}kbps.mp3`;
        const objUrl = URL.createObjectURL(blob);
        if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
        resultUrlRef.current = objUrl;
        setResult({ url: objUrl, name: outName, size: blob.size });
        setPhase("done");
        setProgress(1);
      } catch (e) {
        setError({
          msg: e instanceof Error ? e.message : "Terjadi kesalahan saat konversi.",
        });
        setPhase("error");
      }
    },
    [bitrate]
  );

  const handleConvertLink = async () => {
    if (!url.trim()) return;
    reset();
    setPhase("fetching");
    setLogLine("Mengambil audio dari link…");
    try {
      const fetched = await fetchAudioFromLink(url, (s) => setLogLine(s));
      await runConversion(fetched.blob, fetched.filename);
    } catch (e) {
      if (e instanceof LinkError) {
        setError({ msg: e.message, hint: e.hint });
      } else {
        setError({ msg: e instanceof Error ? e.message : "Gagal mengambil audio." });
      }
      setPhase("error");
    }
  };

  const handleConvertFile = async () => {
    if (!file) return;
    reset();
    await runConversion(file, file.name);
  };

  const acceptFile = (f: File | undefined | null) => {
    if (!f) return;
    reset();
    setFile(f);
    setTab("file");
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    acceptFile(e.dataTransfer.files?.[0]);
  };

  const source = detectSource(url);
  const phaseLabel =
    phase === "fetching"
      ? "Mengambil audio…"
      : phase === "loading"
        ? "Memuat FFmpeg.wasm…"
        : phase === "converting"
          ? `Mengonversi ke MP3 ${bitrate} kbps…`
          : "";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 relative overflow-hidden">
      {/* background glow */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 h-96 w-[42rem] -translate-x-1/2 rounded-full bg-fuchsia-600/20 blur-3xl" />
        <div className="absolute bottom-0 right-0 h-80 w-80 rounded-full bg-violet-600/15 blur-3xl" />
        <div className="absolute bottom-10 left-0 h-72 w-72 rounded-full bg-cyan-500/10 blur-3xl" />
      </div>

      <div
        className="relative mx-auto flex min-h-screen max-w-2xl flex-col px-4 py-10 sm:py-14"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragOver(false);
        }}
        onDrop={onDrop}
      >
        {/* Header */}
        <header className="mb-8 text-center">
          <div className="mx-auto mb-4 inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 to-violet-600 shadow-lg shadow-fuchsia-500/25">
            <MusicIcon className="h-8 w-8 text-white" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Konverter{" "}
            <span className="bg-gradient-to-r from-fuchsia-400 to-violet-400 bg-clip-text text-transparent">
              Audio → MP3
            </span>
          </h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-400">
            Konversi dari link YouTube / SoundCloud atau file lokal ke MP3, langsung di browser
            dengan <span className="font-semibold text-slate-300">FFmpeg.wasm</span>. File kamu
            tidak pernah diunggah ke server mana pun. 🔒
          </p>
        </header>

        {/* Card */}
        <main className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-8">
          {/* Tabs */}
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-2xl bg-black/30 p-1">
            {(
              [
                { id: "link", label: "🔗 Dari Link" },
                { id: "file", label: "📁 Upload File" },
              ] as { id: Tab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setTab(t.id);
                  reset();
                }}
                className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-all ${
                  tab === t.id
                    ? "bg-gradient-to-r from-fuchsia-600 to-violet-600 text-white shadow-lg shadow-fuchsia-600/25"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Link tab */}
          {tab === "link" && (
            <div className="space-y-4">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Tempel link YouTube, SoundCloud, atau link file audio langsung
              </label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !busy && handleConvertLink()}
                  placeholder="https://youtu.be/dQw4w9WgXcQ"
                  disabled={busy}
                  className="w-full flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-fuchsia-500/60 focus:ring-2 focus:ring-fuchsia-500/20 disabled:opacity-50"
                />
              </div>
              {url.trim() && (
                <p className="text-xs text-slate-500">
                  Terdeteksi:{" "}
                  <span className="font-semibold text-slate-300">
                    {source === "youtube"
                      ? "▶️ YouTube"
                      : source === "soundcloud"
                        ? "🟠 SoundCloud"
                        : source === "direct"
                          ? "🌐 Link langsung"
                          : "❓ Link tidak valid"}
                  </span>
                </p>
              )}
              <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-xs leading-relaxed text-amber-200/80">
                ⚠️ <span className="font-semibold">Catatan:</span> pengambilan dari YouTube
                mencoba beberapa jalur berurutan — gateway Piped → Invidious → proxy CORS publik.
                Jika semuanya gagal, unduh file audionya dulu lalu gunakan tab{" "}
                <span className="font-semibold">Upload File</span> — konversinya tetap sepenuhnya
                offline.
              </div>
            </div>
          )}

          {/* File tab */}
          {tab === "file" && (
            <div className="space-y-4">
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => e.key === "Enter" && fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDrop={onDrop}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all ${
                  dragOver
                    ? "border-fuchsia-400 bg-fuchsia-500/10 scale-[1.01]"
                    : "border-white/15 bg-black/20 hover:border-fuchsia-500/50 hover:bg-black/30"
                }`}
              >
                <div className="mb-3 text-4xl">{dragOver ? "🎯" : "🎵"}</div>
                {file ? (
                  <>
                    <p className="max-w-full truncate text-sm font-semibold text-slate-200">
                      {file.name}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {fmtSize(file.size)} · klik atau seret file lain untuk mengganti
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-semibold text-slate-200">
                      Seret &amp; lepas file audio/video di sini
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      atau klik untuk memilih · MP4, WebM, M4A, WAV, OGG, FLAC, MKV, dll.
                    </p>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,video/*,.m4a,.webm,.mkv,.opus,.aac,.flac"
                  className="hidden"
                  onChange={(e) => acceptFile(e.target.files?.[0])}
                />
              </div>
            </div>
          )}

          {/* Bitrate */}
          <div className="mt-6">
            <label className="mb-3 block text-xs font-semibold uppercase tracking-wider text-slate-400">
              Bitrate MP3
            </label>
            <div className="grid grid-cols-3 gap-2">
              {BITRATES.map((b) => (
                <button
                  key={b.value}
                  onClick={() => setBitrate(b.value)}
                  disabled={busy}
                  className={`rounded-xl border px-3 py-3 text-center transition-all disabled:opacity-50 ${
                    bitrate === b.value
                      ? "border-fuchsia-500/60 bg-fuchsia-500/15 shadow-lg shadow-fuchsia-500/10"
                      : "border-white/10 bg-black/20 hover:border-white/25"
                  }`}
                >
                  <span
                    className={`block text-sm font-bold ${
                      bitrate === b.value ? "text-fuchsia-300" : "text-slate-200"
                    }`}
                  >
                    {b.label}
                  </span>
                  <span className="mt-0.5 block text-[10px] text-slate-500">{b.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Convert button */}
          <button
            onClick={tab === "link" ? handleConvertLink : handleConvertFile}
            disabled={busy || (tab === "link" ? !url.trim() : !file)}
            className="mt-6 w-full rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-fuchsia-600/25 transition-all hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
          >
            {busy ? (
              <span className="inline-flex items-center gap-2">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                {phaseLabel}
              </span>
            ) : (
              `⚡ Konversi ke MP3 ${bitrate} kbps`
            )}
          </button>

          {/* Progress */}
          {busy && (
            <div className="mt-5 space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/40">
                <div
                  className={`h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-all duration-300 ${
                    phase !== "converting" ? "w-1/3 animate-pulse" : ""
                  }`}
                  style={phase === "converting" ? { width: `${Math.round(progress * 100)}%` } : undefined}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="truncate pr-4 font-mono text-[10px] opacity-70">
                  {logLine.slice(0, 80)}
                </span>
                {phase === "converting" && <span>{Math.round(progress * 100)}%</span>}
              </div>
            </div>
          )}

          {/* Error */}
          {phase === "error" && error && (
            <div className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3">
              <p className="text-sm font-semibold text-rose-300">❌ {error.msg}</p>
              {error.hint && (
                <p className="mt-2 text-xs leading-relaxed text-rose-200/70">💡 {error.hint}</p>
              )}
            </div>
          )}

          {/* Result */}
          {phase === "done" && result && (
            <div className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-lg">
                  ✅
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-emerald-200">{result.name}</p>
                  <p className="text-xs text-emerald-300/60">
                    {fmtSize(result.size)} · MP3 · {bitrate} kbps
                  </p>
                </div>
              </div>
              <audio controls src={result.url} className="mt-3 w-full" />
              <a
                href={result.url}
                download={result.name}
                className="mt-3 block w-full rounded-xl bg-emerald-500 px-6 py-3 text-center text-sm font-bold text-emerald-950 transition hover:brightness-110 active:scale-[0.99]"
              >
                ⬇️ Unduh MP3
              </a>
            </div>
          )}
        </main>

        {/* FAQ: kenapa website lain bisa */}
        <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-xs leading-relaxed text-slate-400 backdrop-blur-xl">
          <h2 className="mb-3 text-sm font-bold text-slate-200">
            🤔 Kenapa website konverter lain bisa, tapi yang ini kadang gagal?
          </h2>
          <div className="space-y-2.5">
            <p>
              <span className="font-semibold text-slate-300">Website lain punya backend server.</span>{" "}
              Server mereka yang mengunduh audio dari YouTube/SoundCloud (pakai tool seperti{" "}
              <span className="font-mono text-[11px] text-fuchsia-300">yt-dlp</span>), lalu hasilnya
              dikirim ke kamu. Komunikasi server-ke-server{" "}
              <span className="font-semibold text-slate-300">tidak terkena aturan CORS</span>.
            </p>
            <p>
              <span className="font-semibold text-slate-300">Aplikasi ini 100% frontend</span> —
              tidak ada server sama sekali. Artinya browser kamu sendiri yang harus mengunduh dari
              YouTube, dan itu diblokir oleh kebijakan keamanan browser (
              <span className="font-semibold text-slate-300">Same-Origin Policy / CORS</span>).
              Ini aturan browser, bukan bug aplikasi.
            </p>
            <p>
              Sebagai gantinya, aplikasi ini mencoba{" "}
              <span className="font-semibold text-slate-300">3 lapis jalur alternatif</span>:
              gateway Piped → gateway Invidious → proxy CORS publik. Kalau semua sedang down,
              gunakan tab <span className="font-semibold text-slate-300">Upload File</span> —
              bagian konversi MP3-nya (FFmpeg.wasm) selalu berhasil karena berjalan lokal tanpa
              internet.
            </p>
            <p className="text-slate-500">
              ✅ Kelebihannya: privasi total — file kamu tidak pernah meninggalkan perangkat, tidak
              ada batas ukuran server, dan tidak ada antrean.
            </p>
          </div>
        </section>

        {/* Footer */}
        <footer className="mt-8 text-center text-xs leading-relaxed text-slate-600">
          <p>
            Ditenagai{" "}
            <a
              href="https://ffmpegwasm.netlify.app/"
              target="_blank"
              rel="noreferrer"
              className="text-slate-400 underline decoration-dotted hover:text-fuchsia-400"
            >
              FFmpeg.wasm
            </a>{" "}
            — semua konversi berjalan lokal di perangkatmu.
          </p>
          <p className="mt-1">
            Hormati hak cipta: hanya konversi konten milikmu sendiri atau yang berlisensi bebas.
          </p>
        </footer>

        {/* Global drag overlay */}
        {dragOver && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm">
            <div className="rounded-3xl border-2 border-dashed border-fuchsia-400 bg-fuchsia-500/10 px-12 py-10 text-center">
              <div className="mb-2 text-5xl">🎧</div>
              <p className="text-lg font-bold text-fuchsia-200">Lepaskan file di sini</p>
              <p className="text-sm text-fuchsia-300/60">untuk dikonversi ke MP3</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
