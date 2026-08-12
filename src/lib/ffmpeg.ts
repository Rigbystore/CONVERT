import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL, fetchFile } from "@ffmpeg/util";

let instance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

const CORE_BASE = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd";

export function getFFmpeg(): Promise<FFmpeg> {
  if (instance && instance.loaded) return Promise.resolve(instance);
  if (loadPromise) return loadPromise;

  const ff = new FFmpeg();
  loadPromise = (async () => {
    await ff.load({
      coreURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
      wasmURL: await toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, "application/wasm"),
    });
    instance = ff;
    return ff;
  })();

  loadPromise.catch(() => {
    loadPromise = null;
  });

  return loadPromise;
}

export interface ConvertOptions {
  bitrate: 128 | 192 | 320;
  onProgress?: (ratio: number) => void; // 0..1
  onLog?: (message: string) => void;
}

function extOf(name: string): string {
  const m = name.match(/\.([a-zA-Z0-9]+)$/);
  return m ? m[1].toLowerCase() : "dat";
}

export async function convertToMp3(
  input: Blob | File,
  inputName: string,
  opts: ConvertOptions
): Promise<Blob> {
  const ff = await getFFmpeg();

  const inFile = `input.${extOf(inputName)}`;
  const outFile = "output.mp3";

  const progressHandler = ({ progress }: { progress: number }) => {
    if (opts.onProgress) opts.onProgress(Math.min(Math.max(progress, 0), 1));
  };
  const logHandler = ({ message }: { message: string }) => {
    if (opts.onLog) opts.onLog(message);
  };

  ff.on("progress", progressHandler);
  ff.on("log", logHandler);

  try {
    await ff.writeFile(inFile, await fetchFile(input));
    const code = await ff.exec([
      "-i", inFile,
      "-vn",
      "-c:a", "libmp3lame",
      "-b:a", `${opts.bitrate}k`,
      "-ar", "44100",
      outFile,
    ]);
    if (code !== 0) {
      throw new Error(
        "FFmpeg gagal mengonversi file. Pastikan file berisi audio yang valid."
      );
    }
    const data = (await ff.readFile(outFile)) as Uint8Array;
    if (!data || data.length === 0) {
      throw new Error("Hasil konversi kosong. File mungkin tidak berisi audio.");
    }
    return new Blob([data.slice().buffer as ArrayBuffer], { type: "audio/mpeg" });
  } finally {
    ff.off("progress", progressHandler);
    ff.off("log", logHandler);
    try {
      await ff.deleteFile(inFile);
    } catch {
      /* ignore */
    }
    try {
      await ff.deleteFile(outFile);
    } catch {
      /* ignore */
    }
  }
}
