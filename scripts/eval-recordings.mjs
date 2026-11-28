// Replays tests/records through Tilawa and through the app's own Recitation,
// exactly as the app wires them, and says what the page would end up showing.
//
//   npm run eval                 # the place is found by listening
//   npm run eval -- --placed     # the place is chosen first, as from the menu
//   npm run eval -- --lite       # the lite (phone) model
//   npm run eval -- --again      # the recording is the second take: recited once, stopped, recited again
//   npm run eval -- --manifest tests/field/sobolev.json
//                                # another corpus: learners reciting into phones
//
// Two lists of mistakes are printed per recording: Tilawa's own
// (`session.mistakes()`) and the page's. They should agree. Where they do not,
// the app's place rule dropped something, and that is worth looking at.

import { spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTilawa, loadNodeModel } from "@tilawa/core/node";
import { Recitation } from "../src/recitation.ts";
import { globalIndex, key, wordsIn } from "../src/quran.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const records = join(root, "tests", "records");
const placed = process.argv.includes("--placed");
const again = process.argv.includes("--again");
const tier = process.argv.includes("--lite") ? "spliced-clean-lite" : "spliced-clean";
const manifestAt = process.argv.indexOf("--manifest");
const manifestPath = manifestAt > 0 ? join(process.cwd(), process.argv[manifestAt + 1]) : join(records, "expectations.json");
const only = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--manifest");

function decode(path) {
  return new Promise((resolve, reject) => {
    const ff = spawn("ffmpeg", ["-loglevel", "error", "-i", path, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"]);
    const chunks = [];
    ff.stdout.on("data", (c) => chunks.push(c));
    ff.on("error", reject);
    ff.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg failed on ${path}`));
      const buf = Buffer.concat(chunks);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4));
    });
  });
}

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const base = dirname(manifestPath);
// Manifests written by the old Python tooling count words from 0; Tilawa counts from 1.
const shift = String(manifest.generated_by ?? "").endsWith(".py") ? 1 : 0;
const toRef = ([surah, ayah, word]) => ({ surah, ayah, word: word + shift });
const { cases } = manifest;
const files = (await readdir(base, { recursive: true })).filter((f) => f.endsWith(".flac"));
const model = await loadNodeModel(join(root, "public/tilawa/models", tier, "1-int8"));
const tilawa = await createTilawa({ model });

const fmt = (w) => key(w);

/** "skipped@4:12:20–43" rather than twenty-four entries. */
function summarise(marks) {
  const runs = [];
  for (const m of marks) {
    const last = runs.at(-1);
    if (last && last.mark === m.mark && globalIndex(m.word) === globalIndex(last.to) + 1) last.to = m.word;
    else runs.push({ mark: m.mark, from: m.word, to: m.word });
  }
  return runs
    .map((r) => `${r.mark}@${fmt(r.from)}${globalIndex(r.to) > globalIndex(r.from) ? "–" + (r.to.ayah === r.from.ayah ? r.to.word : fmt(r.to)) : ""}`)
    .join("  ");
}
let totals = { words: 0, shown: 0, planted: 0, caught: 0, alarms: 0, dropped: 0, audio: 0, cpu: 0, seen: 0, redWords: 0 };

for (const c of cases) {
  if (only && !(c.id ?? c.file).includes(only)) continue;
  const file = files.find((f) => f.includes(c.file));
  if (!file) {
    console.log(`?? ${c.file}: no recording`);
    continue;
  }
  const samples = await decode(join(base, file));
  const page = new Recitation();
  if (placed) page.placeAt(c.surah, c.ayahs[0]);
  if (again) {
    // A first take of the same recording, then Start again as the app does it.
    const first = tilawa.startFreeRecitation();
    first.subscribe((e) => page.handle(e));
    for (let i = 0; i < samples.length; i += 4800) first.pushAudio(samples.subarray(i, i + 4800), 16000);
    await first.end();
    first.dispose();
    page.nextTake();
  }

  const session = tilawa.startFreeRecitation();
  session.subscribe((e) => page.handle(e));
  const t0 = performance.now();
  for (let i = 0; i < samples.length; i += 4800) session.pushAudio(samples.subarray(i, i + 4800), 16000);
  await session.end();
  const cpu = performance.now() - t0;

  // Coverage: how much of the expected range the page shows.
  let words = 0;
  let shown = 0;
  for (let a = c.ayahs[0]; a <= c.ayahs[1]; a++) {
    for (let w = 1; w <= wordsIn(c.surah, a); w++) {
      words++;
      if (page.state({ surah: c.surah, ayah: a, word: w })?.shown) shown++;
    }
  }

  const planted = (c.mistakes ?? []).map(toRef);
  // Labelled mistakes Tilawa's model cannot see (tajweed, tashkeel): neither a catch nor a false alarm.
  const tolerated = (c.tolerated ?? []).map(toRef);
  const skips = (c.skips ?? []).map(([s1, a1, s2, a2]) => [globalIndex({ surah: s1, ayah: a1, word: 1 }), globalIndex({ surah: s2, ayah: a2, word: wordsIn(s2, a2) })]);
  const inSkip = (w) => skips.some(([lo, hi]) => globalIndex(w) >= lo && globalIndex(w) <= hi);
  const marks = page.mistakes();
  // Scored per Tilawa mistake, at the word Tilawa names, not per coloured word: a skipped passage
  // colours many, and one that happens to cover a planted mistake has not found it.
  const tilawaMistakes = session.mistakes();
  const pageIds = new Set();
  for (const m of tilawaMistakes) {
    const s = page.state(m.location);
    if (s && (s.mark || s.added)) pageIds.add(m.id);
  }
  const onPage = tilawaMistakes.filter((m) => pageIds.has(m.id));
  const close = (a, b) => Math.abs(globalIndex(a) - globalIndex(b)) <= 1;
  const caught = planted.filter((p) => onPage.some((m) => close(m.location, p)));
  const alarms = onPage.filter(
    (m) => !inSkip(m.location) && ![...planted, ...tolerated].some((p) => close(m.location, p)),
  );
  const dropped = tilawaMistakes.filter((m) => !pageIds.has(m.id));
  // Per word, as the old app was measured: coloured words that are not a labelled mistake, over
  // every word the page shows.
  const excused = (w) => inSkip(w) || [...planted, ...tolerated].some((p) => close(w, p));
  const redWords = marks.filter((m) => !excused(m.word)).length;

  const secs = samples.length / 16000;
  console.log(`\n${c.id ?? file.replace(/\.flac$/, "")}  (${secs.toFixed(1)} s, ${(cpu / 1000).toFixed(1)} s cpu)`);
  console.log(`  place      ${page.phase}${page.position ? " @ " + fmt(page.position) : ""}${page.elsewhere ? "  suggests " + fmt(page.elsewhere) : ""}`);
  console.log(`  shown      ${shown}/${words}${c.partial ? " (partial recording)" : ""}`);
  console.log(`  tilawa     ${tilawaMistakes.map((m) => `${m.errorClass}@${fmt(m.location)}`).join("  ") || "—"}`);
  console.log(`  page       ${summarise(marks) || "—"}`);
  if (planted.length) console.log(`  planted    ${caught.length}/${planted.length} caught  (${planted.map(fmt).join(" ")})`);
  if (alarms.length) console.log(`  false      ${alarms.map((m) => `${m.errorClass}@${fmt(m.location)}`).join("  ")}`);
  if (dropped.length) console.log(`  DROPPED    ${dropped.map((m) => `${m.errorClass}@${fmt(m.location)}`).join("  ")}`);

  if (!c.partial) {
    totals.words += words;
    totals.shown += shown;
  }
  totals.seen += page.shownCount();
  totals.redWords += redWords;
  totals.planted += planted.length;
  totals.caught += caught.length;
  totals.alarms += alarms.length;
  totals.dropped += dropped.length;
  totals.audio += secs;
  totals.cpu += cpu / 1000;
}

console.log(`\n── ${tier}, place ${placed ? "chosen" : "found by listening"}${again ? ", second take" : ""}, ${manifestPath.replace(root + "/", "")} ──`);
console.log(`coverage        ${totals.shown}/${totals.words} words shown (${((100 * totals.shown) / Math.max(1, totals.words)).toFixed(1)}%), full recordings only`);
console.log(`planted         ${totals.caught}/${totals.planted} caught`);
console.log(`false alarms    ${totals.alarms} of Tilawa's mistakes; ${totals.redWords}/${totals.seen} words coloured wrongly (${((100 * totals.redWords) / Math.max(1, totals.seen)).toFixed(1)}%)`);
console.log(`dropped         ${totals.dropped} of Tilawa's mistakes not on the page`);
console.log(`speed           ${(totals.cpu / totals.audio).toFixed(3)}× real time`);
await tilawa.dispose();
