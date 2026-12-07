import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HAIKU_LABEL, HAIKU_MODEL, OPUS_LABEL, OPUS_MODEL, modelLabel } from "@/lib/anthropic/models";

describe("modelLabel", () => {
  it("turns a model ID into the name a page shows", () => {
    expect(modelLabel("claude-opus-5-5")).toBe("Claude Opus 5.5");
    expect(modelLabel("claude-haiku-5-5")).toBe("Claude Haiku 5.5");
  });

  it("drops a date suffix", () => {
    expect(modelLabel("claude-haiku-4-5-20251001")).toBe("Claude Haiku 4.5");
  });

  it("returns anything else as written", () => {
    expect(modelLabel("claude-mythos-preview")).toBe("claude-mythos-preview");
    expect(modelLabel("")).toBe("");
  });
});

describe("the site's models", () => {
  it("shows the name of the model it calls", () => {
    expect(OPUS_MODEL).toBe("claude-opus-5-5");
    expect(OPUS_LABEL).toBe("Claude Opus 5.5");
    expect(HAIKU_MODEL).toBe("claude-haiku-5-5");
    expect(HAIKU_LABEL).toBe("Claude Haiku 5.5");
  });

  it("keeps the bulk-fill script on the same Haiku as the site", () => {
    const script = readFileSync(resolve(__dirname, "../../scripts/ai-fill-items.ts"), "utf8");
    const ids = script.match(/claude-[a-z]+-\d[\w-]*/g) ?? [];
    expect(ids).toEqual([HAIKU_MODEL]);
  });
});
