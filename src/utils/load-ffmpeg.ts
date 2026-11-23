import { FFmpeg } from "@ffmpeg/ffmpeg";

export class FfmpegExitError extends Error {}

/**
 * Wraps a single shared FFmpeg WebAssembly instance, lazily loaded and
 * reused across conversions to avoid re-initializing the wasm module
 * on every call. Work is serialized via `run()` so concurrent
 * conversions never interleave writeFile/exec/readFile calls against
 * the shared virtual filesystem.
 */
class FfmpegHandler {
  private instance: FFmpeg | null = null;
  private loadingPromise: Promise<FFmpeg> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  async getInstance(): Promise<FFmpeg> {
    if (this.instance) return this.instance;

    if (!this.loadingPromise) {
      this.loadingPromise = (async () => {
        const ffmpeg = new FFmpeg();

        await ffmpeg.load({
          coreURL: "/ffmpeg/ffmpeg-core.js",
          wasmURL: "/ffmpeg/ffmpeg-core.wasm",
        });
        this.instance = ffmpeg;

        return ffmpeg;
      })().catch((err) => {
        this.loadingPromise = null;
        throw err;
      });
    }

    return this.loadingPromise;
  }

  // Only call from inside the queue.
  private reset(): void {
    this.instance?.terminate();
    this.instance = null;
    this.loadingPromise = null;
  }

  run<T>(task: (ffmpeg: FFmpeg) => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      try {
        const ffmpeg = await this.getInstance();
        return await task(ffmpeg);
      } catch (err) {
        if (err instanceof FfmpegExitError) {
          throw err;
        }

        // Anything else means the instance itself
        // broke (crash, out of memory).
        this.reset();
        const freshFfmpeg = await this.getInstance();
        return task(freshFfmpeg);
      }
    });

    // A failed task must not stop the tasks queued after it.
    this.queue = result.catch(() => undefined);

    return result;
  }
}

const ffmpegHandler = new FfmpegHandler();
export default ffmpegHandler;
