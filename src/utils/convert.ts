import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
import ffmpegHandler, { FfmpegExitError } from "@/utils/load-ffmpeg";
import { FORMAT_OPTIONS } from "@/utils/file-types";

// fixed guess what fits in ffmpeg.wasm memory
const MAX_FILE_SIZE_GB = 1;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_GB * 1024 ** 3;

const LOG_LINES_IN_ERRORS = 3;

const QUALITY_ARGS: Record<string, string[]> = {
  jpg: ["-q:v", "2", "-huffman", "default"],
  png: ["-compression_level", "6"],
  webp: ["-q:v", "80"],
};

let nextCallId = 0;

function isAudioFormat(format: string): boolean {
  return FORMAT_OPTIONS.audio.some((option) => option.value === format);
}

export function buildFfmpegArgs(
  input: string,
  output: string,
  format: string,
): string[] {
  const args = ["-i", input, ...(QUALITY_ARGS[format] ?? [])];

  // VP9, webm's default video encoder, crashes ffmpeg.wasm.
  if (format === "webm") {
    args.push("-c:v", "libvpx");
  }

  // ICO can't hold images over 256x256
  if (format === "ico") {
    args.push(
      "-vf",
      "scale='min(256,iw)':'min(256,ih)':force_original_aspect_ratio=decrease",
    );
  }

  // Theora, ogg's default video encoder, crashes ffmpeg.wasm.
  if (isAudioFormat(format)) {
    args.push("-vn");
  }

  return [...args, output];
}

function getFileExtension(fileName: string): string {
  const match = /(?:\.([^.]+))?$/.exec(fileName);
  return match?.[1] || "";
}

async function deleteIfExists(ffmpeg: FFmpeg, path: string): Promise<void> {
  try {
    await ffmpeg.deleteFile(path);
  } catch {
    // never created
  }
}

class FileConverter {
  async convertFile(file: File, format: string): Promise<Blob> {
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(
        `File is too large. The limit for in-browser conversion is ${MAX_FILE_SIZE_GB} GB.`,
      );
    }

    const callId = nextCallId++;
    const inputPath = `input-${callId}.${getFileExtension(file.name)}`;
    const outputPath = `output-${callId}.${format}`;

    return ffmpegHandler.run(async (ffmpeg) => {
      const recentLogs: string[] = [];
      const rememberLog = ({ message }: { message: string }) => {
        recentLogs.push(message);
        if (recentLogs.length > LOG_LINES_IN_ERRORS) {
          recentLogs.shift();
        }
      };
      ffmpeg.on("log", rememberLog);

      try {
        const inputData = await fetchFile(file);
        await ffmpeg.writeFile(inputPath, inputData);

        // exec() returns ffmpeg's exit code instead of throwing.
        const args = buildFfmpegArgs(inputPath, outputPath, format);
        const exitCode = await ffmpeg.exec(args);

        if (exitCode !== 0) {
          const details = recentLogs.join(" | ");
          throw new FfmpegExitError(
            `ffmpeg exited with code ${exitCode}: ${details}`,
          );
        }

        const outputData = await ffmpeg.readFile(outputPath);
        return new Blob([outputData as BlobPart]);
      } finally {
        ffmpeg.off("log", rememberLog);
        await deleteIfExists(ffmpeg, inputPath);
        await deleteIfExists(ffmpeg, outputPath);
      }
    });
  }
}

const converter = new FileConverter();
export default converter;
