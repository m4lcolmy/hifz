// Builds src/data/quran-index.json: the surah list, words per ayah and the page
// each ayah starts on. Small enough to ship inside the app bundle, so the place
// picker and the word arithmetic never have to fetch 604 page files.
//
//   node scripts/build-index.mjs
//
// Word counts come from Tilawa's own reference (ref-v2), because Tilawa's word
// indices are the ones the app receives. The Mushaf pages agree with it on all
// 6236 ayahs once the sajda mark is set aside; tests/mapping.test.ts holds that.

import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ref = JSON.parse(await readFile(join(root, "node_modules/@tilawa/core/assets/ref-v2.json"), "utf8"));
const pagesDir = join(root, "public/qcf/pages");

const surahs = new Map();
for (const a of ref.ayahs) {
  if (!surahs.has(a.s)) surahs.set(a.s, { id: a.s, name: "", arabic: "", words: [], pages: [] });
  surahs.get(a.s).words[a.a - 1] = a.w.length;
}

for (const file of (await readdir(pagesDir)).sort()) {
  const page = JSON.parse(await readFile(join(pagesDir, file), "utf8"));
  for (const s of page.surahs) {
    const entry = surahs.get(s.id);
    entry.name ||= s.name;
    entry.arabic ||= s.name_arabic;
  }
  for (const line of page.lines) {
    for (const w of line.words) {
      if (w.type !== "word" || !w.verse_key) continue;
      const [s, a] = w.verse_key.split(":").map(Number);
      const entry = surahs.get(s);
      entry.pages[a - 1] ??= page.page;
    }
  }
}

const out = { surahs: [...surahs.values()] };
for (const s of out.surahs) {
  if (s.pages.length !== s.words.length || s.pages.includes(undefined)) throw new Error(`surah ${s.id}: page missing`);
}
await mkdir(join(root, "src/data"), { recursive: true });
await writeFile(join(root, "src/data/quran-index.json"), JSON.stringify(out));
console.log(`✓ src/data/quran-index.json: ${out.surahs.length} surahs, ${ref.ayahs.length} ayahs`);
