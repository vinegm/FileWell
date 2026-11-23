import { fetchFile } from "@ffmpeg/util";
import ffmpegHandler, { FfmpegExitError } from "@/utils/load-ffmpeg";

// fixed guess what fits in ffmpeg.wasm memory
const MAX_FILE_SIZE = 1024 ** 3; // 1 GB

let nextCallId = 0;

class FileConverter {
  getFileExtension(fileName: string): string {
    const match = /(?:\.([^.]+))?$/.exec(fileName);
    return match?.[1] || "";
  }

  async convertFile(file: File, format: string): Promise<Blob> {
    if (file.size > MAX_FILE_SIZE) {
      throw new Error(
        `File is too large (max ${MAX_FILE_SIZE / 1024 ** 3} GB for in-browser conversion).`,
      );
    }

    const callId = nextCallId++;
    const input = `input-${callId}.${this.getFileExtension(file.name)}`;
    const output = `output-${callId}.${format}`;

    return ffmpegHandler.run(async (ffmpeg) => {
      const logs: string[] = [];
      const onLog = ({ message }: { message: string }) => {
        logs.push(message);
        if (logs.length > 3) logs.shift();
      };
      ffmpeg.on("log", onLog);

      try {
        await ffmpeg.writeFile(input, await fetchFile(file));

        const ffmpegCmd: string[] = ["-i", input];

        // Format-specific optimizations
        if (format === "jpeg" || format === "jpg") {
          ffmpegCmd.push("-q:v", "2");
        } else if (format === "png") {
          ffmpegCmd.push("-compression_level", "6");
        } else if (format === "webp") {
          ffmpegCmd.push("-q:v", "80");
        }

        ffmpegCmd.push(output);

        const exitCode = await ffmpeg.exec(ffmpegCmd);
        if (exitCode !== 0) {
          throw new FfmpegExitError(
            `ffmpeg exited with code ${exitCode}: ${logs.join(" | ")}`,
          );
        }

        const data = await ffmpeg.readFile(output);
        return new Blob([data as BlobPart]);
      } finally {
        ffmpeg.off("log", onLog);
        try {
          await ffmpeg.deleteFile(input);
        } catch {
          // input may not have been written yet
        }
        try {
          await ffmpeg.deleteFile(output);
        } catch {
          // output may not have been produced
        }
      }
    });
  }
}

const converter = new FileConverter();
export default converter;
