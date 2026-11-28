// The Quran as positions: surahs, ayahs, words, and the page each ayah is on.
//
// Words are numbered the way Tilawa numbers them (1-based within an ayah), and
// every word also has a global index — its place in the whole Mushaf — so that
// "how far is this from where the reciter is" is a subtraction.

import index from "./data/quran-index.json" with { type: "json" };

export interface WordRef {
  surah: number;
  ayah: number;
  word: number;
}

export interface Surah {
  id: number;
  /** Transliterated name, e.g. "Al-Fatihah". */
  name: string;
  arabic: string;
  /** Words in each ayah, ayah 1 first. */
  words: number[];
  /** The page each ayah starts on. */
  pages: number[];
}

export const SURAHS: Surah[] = index.surahs;
export const PAGE_COUNT = 604;

// Global index of each ayah's first word.
const ayahStart: number[][] = [];
let total = 0;
for (const s of SURAHS) {
  ayahStart[s.id] = [];
  s.words.forEach((n, i) => {
    ayahStart[s.id][i + 1] = total;
    total += n;
  });
}
export const WORD_COUNT = total;

export function surah(id: number): Surah {
  const s = SURAHS[id - 1];
  if (!s) throw new RangeError(`no surah ${id}`);
  return s;
}

export function ayahCount(id: number): number {
  return surah(id).words.length;
}

export function wordsIn(s: number, a: number): number {
  return surah(s).words[a - 1] ?? 0;
}

/** The word's place in the whole Mushaf, from 0. */
export function globalIndex(w: WordRef): number {
  return ayahStart[w.surah][w.ayah] + w.word - 1;
}

export function fromGlobal(g: number): WordRef {
  let lo = 0;
  let hi = SURAHS.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ayahStart[SURAHS[mid].id][1] <= g) lo = mid;
    else hi = mid - 1;
  }
  const s = SURAHS[lo];
  let a = 1;
  while (a < s.words.length && ayahStart[s.id][a + 1] <= g) a++;
  return { surah: s.id, ayah: a, word: g - ayahStart[s.id][a] + 1 };
}

export function pageOf(s: number, a: number): number {
  return surah(s).pages[a - 1];
}

export function key(w: WordRef): string {
  return `${w.surah}:${w.ayah}:${w.word}`;
}

export function label(s: number, a?: number): string {
  const name = surah(s).name;
  return a ? `${name} ${s}:${a}` : name;
}

/** Ambiguous between the Arabic article forms people type: "fatiha" finds Al-Fatihah. */
function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/^(al|an|ar|as|ash|at|ad|adh|az)[- ]/, "")
    .replace(/[^a-z؀-ۿ0-9]/g, "")
    .replace(/h$/, "");
}

export interface SearchHit {
  surah: number;
  ayah?: number;
}

/**
 * What the place picker's search box means. "2:255", "2 255" and "baqara 255"
 * name an ayah; "36", "yasin" or "يس" name a surah.
 */
export function search(query: string): SearchHit[] {
  const q = query.trim();
  if (!q) return SURAHS.map((s) => ({ surah: s.id }));
  const numeric = q.match(/^(\d{1,3})(?:\s*[:\s.]\s*(\d{1,3}))?$/);
  if (numeric) {
    const s = Number(numeric[1]);
    if (s < 1 || s > SURAHS.length) return [];
    const a = numeric[2] ? Number(numeric[2]) : undefined;
    if (a !== undefined && (a < 1 || a > ayahCount(s))) return [{ surah: s }];
    return [{ surah: s, ayah: a }];
  }
  const named = q.match(/^(.*?)(?:\s+(\d{1,3}))?$/)!;
  const needle = fold(named[1]);
  const a = named[2] ? Number(named[2]) : undefined;
  return SURAHS.filter((s) => fold(s.name).includes(needle) || s.arabic.includes(named[1].trim()))
    .map((s) => ({ surah: s.id, ayah: a !== undefined && a <= s.words.length ? a : undefined }));
}
