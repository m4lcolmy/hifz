// Tilawa names words by (surah, ayah, word) in its own reference; the page is
// drawn from QCF4 glyph data. The two must count words the same way, or a
// mistake Tilawa finds is painted on the wrong word.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SURAHS, WORD_COUNT, fromGlobal, globalIndex, pageOf, search } from "../src/quran.ts";

const root = join(import.meta.dirname, "..");
const ref = JSON.parse(readFileSync(join(root, "node_modules/@tilawa/core/assets/ref-v2.json"), "utf8"));

function qcfWords(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const dir = join(root, "public/qcf/pages");
  for (const f of readdirSync(dir)) {
    const page = JSON.parse(readFileSync(join(dir, f), "utf8"));
    for (const line of page.lines) {
      for (const w of line.words) {
        if (w.type !== "word") continue;
        const list = out.get(w.verse_key) ?? [];
        list[w.position - 1] = w.text;
        out.set(w.verse_key, list);
      }
    }
  }
  return out;
}

describe("Tilawa's words and the Mushaf's words", () => {
  const qcf = qcfWords();

  it("cover the same 6236 ayahs", () => {
    expect(ref.ayahs).toHaveLength(6236);
    expect(qcf.size).toBe(6236);
  });

  it("count the same words in every ayah, once the sajda mark is set aside", () => {
    const differ: string[] = [];
    for (const a of ref.ayahs) {
      const page = (qcf.get(`${a.s}:${a.a}`) ?? []).filter((t) => !t.startsWith("#"));
      if (page.length !== a.w.length) differ.push(`${a.s}:${a.a} tilawa=${a.w.length} mushaf=${page.length}`);
    }
    expect(differ).toEqual([]);
  });

  it("put the sajda mark last, so it never shifts a word's position", () => {
    for (const [verse, words] of qcf) {
      const at = words.findIndex((t) => t.startsWith("#"));
      if (at >= 0) expect(at, verse).toBe(words.length - 1);
    }
  });
});

describe("the word arithmetic", () => {
  it("numbers every word once, end to end", () => {
    expect(WORD_COUNT).toBe(ref.ayahs.reduce((n: number, a: { w: unknown[] }) => n + a.w.length, 0));
    expect(globalIndex({ surah: 1, ayah: 1, word: 1 })).toBe(0);
    expect(fromGlobal(WORD_COUNT - 1)).toEqual({ surah: 114, ayah: 6, word: 3 });
  });

  it("round-trips", () => {
    for (const g of [0, 1, 28, 29, 5000, 40000, WORD_COUNT - 1]) expect(globalIndex(fromGlobal(g))).toBe(g);
  });

  it("knows the page each ayah is on", () => {
    expect(pageOf(1, 1)).toBe(1);
    expect(pageOf(2, 1)).toBe(2);
    expect(pageOf(4, 12)).toBe(79);
    expect(pageOf(114, 6)).toBe(604);
    expect(SURAHS).toHaveLength(114);
  });
});

describe("the place search", () => {
  it("reads surah:ayah", () => {
    expect(search("2:255")).toEqual([{ surah: 2, ayah: 255 }]);
    expect(search("2 255")).toEqual([{ surah: 2, ayah: 255 }]);
    expect(search("36")).toEqual([{ surah: 36, ayah: undefined }]);
  });

  it("finds a surah by name without its article", () => {
    expect(search("fatiha").map((h) => h.surah)).toContain(1);
    expect(search("baqara 255")).toEqual([{ surah: 2, ayah: 255 }]);
    expect(search("البقرة").map((h) => h.surah)).toEqual([2]);
  });

  it("ignores an ayah the surah does not have", () => {
    expect(search("1:9")).toEqual([{ surah: 1 }]);
    expect(search("115")).toEqual([]);
  });
});
