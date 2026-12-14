import { describe, expect, it } from "vitest";
import example from "../examples/digest.example.json";
import { digestSchema } from "../src/schema";
import { validateDigest } from "../src/validate";

function baseItem(overrides: Record<string, unknown> = {}) {
  return {
    title: "Test title",
    url: "https://x.com/alice/status/1234567890",
    author: "alice",
    summary: "First sentence. Second sentence.",
    why_it_matters: "It directly solves a daily bottleneck.",
    topic: "ai-coding-agents",
    ...overrides,
  };
}

function baseDigest(overrides: Record<string, unknown> = {}) {
  return {
    date: "2026-12-14",
    items: [baseItem()],
    ...overrides,
  };
}

describe("zero-dep validator parity with zod digestSchema", () => {
  const validCases: Array<[string, unknown]> = [
    ["committed example", example],
    ["minimal digest", baseDigest()],
    [
      "full digest with all optional fields",
      baseDigest({
        generated_at: "2026-12-14T08:00:00+08:00",
        also_notable: ["Item A", "Item B"],
        short_day: true,
        note: "A quiet Monday.",
        items: [
          baseItem({
            url: "https://www.twitter.com/Bob_99/status/9999?s=20&t=abc",
            author: "Bob_99",
            summary: "One. Two! Three?",
            caveats: ["unconfirmed", "tiny-post", "non-english"],
            caveat_note: "Translated from Japanese.",
            engagement: { likes: 0, reposts: 12, replies: 3, views: 4500 },
            media_thumbnail_url: "https://pbs.twimg.com/media/example.jpg",
          }),
        ],
      }),
    ],
    ["generated_at with Z and fractional seconds", baseDigest({ generated_at: "2026-12-14T00:00:00.123Z" })],
    ["also_notable as single string", baseDigest({ also_notable: "One quick note." })],
    ["leap day 2024-02-29", baseDigest({ date: "2024-02-29" })],
    [
      "trims surrounding whitespace",
      baseDigest({
        note: "  Trimmed note  ",
        items: [baseItem({ title: "  Trimmed  ", why_it_matters: "  Why  " })],
      }),
    ],
  ];

  for (const [name, payload] of validCases) {
    it(`accepts ${name} identically to zod`, () => {
      const zRes = digestSchema.safeParse(payload);
      const vRes = validateDigest(payload);
      expect(zRes.success).toBe(true);
      expect(vRes.success).toBe(true);
      if (zRes.success && vRes.success) {
        expect(vRes.data).toEqual(zRes.data);
      }
    });
  }

  const invalidCases: Array<[string, unknown]> = [
    ["null root", null],
    ["array root", []],
    ["unknown root key", baseDigest({ extra: 1 })],
    ["non-existent calendar date", baseDigest({ date: "2026-02-29" })],
    ["bad date format", baseDigest({ date: "2026/12/14" })],
    ["generated_at missing offset", baseDigest({ generated_at: "2026-12-14T08:00:00" })],
    ["empty items", baseDigest({ items: [] })],
    [
      "11 items",
      baseDigest({
        items: Array.from({ length: 11 }, (_, i) =>
          baseItem({ url: `https://x.com/alice/status/${100 + i}` }),
        ),
      }),
    ],
    ["duplicate item urls", baseDigest({ items: [baseItem(), baseItem()] })],
    ["unknown item key", baseDigest({ items: [baseItem({ nope: true })] })],
    ["http status url", baseDigest({ items: [baseItem({ url: "http://x.com/a/status/1" })] })],
    ["non-x domain url", baseDigest({ items: [baseItem({ url: "https://example.com/a/status/1" })] })],
    ["handle with @", baseDigest({ items: [baseItem({ author: "@alice" })] })],
    ["4-sentence summary", baseDigest({ items: [baseItem({ summary: "One. Two. Three. Four." })] })],
    ["multiline why_it_matters", baseDigest({ items: [baseItem({ why_it_matters: "Line 1\nLine 2" })] })],
    ["invalid topic", baseDigest({ items: [baseItem({ topic: "sports" })] })],
    ["empty caveats array", baseDigest({ items: [baseItem({ caveats: [] })] })],
    ["invalid caveat value", baseDigest({ items: [baseItem({ caveats: ["rumor"] })] })],
    ["negative engagement", baseDigest({ items: [baseItem({ engagement: { likes: -1 } })] })],
    ["float engagement", baseDigest({ items: [baseItem({ engagement: { views: 1.5 } })] })],
    ["unknown engagement key", baseDigest({ items: [baseItem({ engagement: { bookmarks: 2 } })] })],
    ["http thumbnail", baseDigest({ items: [baseItem({ media_thumbnail_url: "http://img.test/a.png" })] })],
    ["empty also_notable array", baseDigest({ also_notable: [] })],
    ["non-boolean short_day", baseDigest({ short_day: "yes" })],
    ["whitespace-only title", baseDigest({ items: [baseItem({ title: "   " })] })],
  ];

  for (const [name, payload] of invalidCases) {
    it(`rejects ${name} identically to zod`, () => {
      const zRes = digestSchema.safeParse(payload);
      const vRes = validateDigest(payload);
      expect(zRes.success).toBe(false);
      expect(vRes.success).toBe(false);
      if (!vRes.success) {
        expect(vRes.issues.length).toBeGreaterThan(0);
      }
    });
  }
});
