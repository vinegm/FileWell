import { beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildFfmpegArgs } from "@/utils/convert";
import { FORMAT_OPTIONS, getAvailableFormats } from "@/utils/file-types";

const CORE_DIR = "node_modules/@ffmpeg/core/dist/esm";
const CORE_JS_PATH = `${process.cwd()}/${CORE_DIR}/ffmpeg-core.js`;
const CORE_WASM = readFileSync(`${CORE_DIR}/ffmpeg-core.wasm`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FfmpegCore = any;

type Category = keyof typeof FORMAT_OPTIONS;

interface Sample {
  category: Category;
  format: string;
  fileName: string;
}

const generatedInput = (source: string) => ["-f", "lavfi", "-i", source];

const TEST_IMAGE = [
  ...generatedInput("testsrc=size=1280x720:rate=1"),
  "-vf",
  "format=rgba",
];
const TEST_VIDEO = generatedInput("testsrc=size=64x64:rate=10:duration=1");
const TEST_AUDIO = generatedInput("sine=duration=1");

const BASE_SAMPLES: Record<Category, { format: string; args: string[] }> = {
  image: {
    format: "png",
    args: [...TEST_IMAGE, "-frames:v", "1"],
  },
  audio: {
    format: "wav",
    args: TEST_AUDIO,
  },
  video: {
    format: "mp4",
    args: [...TEST_VIDEO, ...TEST_AUDIO],
  },
};

const CATEGORIES = Object.keys(FORMAT_OPTIONS) as Category[];

const SAMPLES: Sample[] = CATEGORIES.flatMap((category) =>
  FORMAT_OPTIONS[category].map((option) => ({
    category,
    format: option.value,
    fileName: `in.${option.value}`,
  })),
);

let createCore: (options: object) => Promise<FfmpegCore>;
const sampleContents = new Map<string, Uint8Array>();

function loadFreshCore(): Promise<FfmpegCore> {
  return createCore({
    wasmBinary: CORE_WASM,
  });
}

function runFfmpeg(core: FfmpegCore, args: string[]): number {
  core.exec(...args);
  const exitCode = core.ret;
  core.reset();

  return exitCode;
}

function baseFileName(category: Category): string {
  return `in.${BASE_SAMPLES[category].format}`;
}

function formatsOfferedFor(sample: Sample): string[] {
  const mimeType = `${sample.category}/${sample.format}`;
  const file = new File([], sample.fileName, {
    type: mimeType,
  });

  const groups = getAvailableFormats(file);
  return groups.flatMap((group) => group.options.map((option) => option.value));
}

function createSamples(core: FfmpegCore): void {
  for (const category of CATEGORIES) {
    const args = [...BASE_SAMPLES[category].args, baseFileName(category)];
    expect(runFfmpeg(core, args)).toBe(0);
  }

  for (const sample of SAMPLES) {
    const base = baseFileName(sample.category);

    if (sample.fileName !== base) {
      const args = buildFfmpegArgs(base, sample.fileName, sample.format);
      expect(runFfmpeg(core, args)).toBe(0);
    }

    sampleContents.set(sample.fileName, core.FS.readFile(sample.fileName));
  }
}

beforeAll(async () => {
  // The core is a browser build; these are the only browser globals it needs.
  Object.assign(globalThis, {
    self: globalThis,
    location: { href: "file:///" },
  });

  const coreModule = await import(CORE_JS_PATH);
  createCore = coreModule.default;

  createSamples(await loadFreshCore());
});

for (const sample of SAMPLES) {
  for (const format of formatsOfferedFor(sample)) {
    test(`${sample.fileName} -> ${format}`, async () => {
      // A fresh core per test, so one crash can't break the tests after it.
      const core = await loadFreshCore();
      core.FS.writeFile(sample.fileName, sampleContents.get(sample.fileName));

      const outputPath = `out.${format}`;
      const args = buildFfmpegArgs(sample.fileName, outputPath, format);

      expect(runFfmpeg(core, args)).toBe(0);
      expect(core.FS.readFile(outputPath).length).toBeGreaterThan(0);
    });
  }
}
