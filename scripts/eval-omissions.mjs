// Left-out words, made from the clean recordings in tests/records: each word in
// turn is cut out of the audio, and the cut recording is replayed through
// Tilawa and through the page, both as a first take and as a second take (the
// reciter recited the passage once, stopped, and recites it again).
//
//   npm run eval:omissions                 # every word of the short recordings, every 4th of the long page
//   npm run eval:omissions -- --lite
//   npm run eval:omissions -- --declared   # also a Tilawa memorization session for the passage (slow)
//
// Word timings come from aligning Tilawa's own phonemes for the clean
// recording to the reference phonemes of the passage. A word is cut from the
// midpoint of the pause before it to the midpoint of the pause after it. It is
// a lab test: a cut word leaves no trace, a reciter who forgets one usually does.

import { spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createTilawa, loadNodeModel } from "@tilawa/core/node";
import { Recitation } from "../src/recitation.ts";
import { globalIndex, key } from "../src/quran.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const records = join(root, "tests", "records");
const tier = process.argv.includes("--lite") ? "spliced-clean-lite" : "spliced-clean";
const declared = process.argv.includes("--declared");
const ref = createRequire(import.meta.url)("@tilawa/core/assets/ref-v2.json");
const ayahs = new Map(ref.ayahs.map((a) => [`${a.s}:${a.a}`, a]));

/** Recordings to cut words from, and how many words to step each time. The rest carry real mistakes or start mid-ayah. */
const SOURCES = { "fatiha first": 1, "tariq 11": 1, "insan 7": 1, "muddathir 8-10": 1, "qadr 1-2": 1, "mutaffifin 1-19": 1, "hujurat 13": 1, "baqarah ayahs 6-7": 1, "nisa 12-14 whole page": 4 };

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

async function run(session, samples) {
  const events = [];
  session.subscribe((e) => events.push(e));
  for (let i = 0; i < samples.length; i += 4800) session.pushAudio(samples.subarray(i, i + 4800), 16000);
  await session.end();
  return events;
}

/** Each word's first and last second, from Tilawa's decoded phonemes aligned to the reference by edit distance. */
function timings(evidence, surah, a0, a1) {
  const refChars = [];
  const words = [];
  for (let a = a0; a <= a1; a++) {
    const ay = ayahs.get(`${surah}:${a}`);
    ay.w.forEach((_, i) => {
      const at = words.push({ surah, ayah: a, word: i + 1, start: null, end: null }) - 1;
      for (const ch of ay.p.slice(ay.o[i], ay.o[i + 1] ?? ay.p.length)) refChars.push({ ch, at });
    });
  }
  const frameMs = evidence[0]?.frameMs ?? 40;
  const heard = evidence.flatMap((e) => e.phonemes.flatMap((p) => [...p.p].map((ch) => ({ ch, f0: p.start, f1: p.end }))));
  const n = refChars.length;
  const m = heard.length;
  const D = Array.from({ length: n + 1 }, (_, i) => new Float32Array(m + 1).fill(i));
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      D[i][j] = Math.min(D[i - 1][j - 1] + (refChars[i - 1].ch === heard[j - 1].ch ? 0 : 1), D[i - 1][j] + 1, D[i][j - 1] + 1);
  // Heard phonemes before and after the passage (an isti'adha, a basmala) cost nothing.
  let j = 0;
  for (let jj = 1; jj <= m; jj++) if (D[n][jj] < D[n][j]) j = jj;
  for (let i = n; i > 0 && j > 0; ) {
    if (D[i][j] === D[i - 1][j - 1] + (refChars[i - 1].ch === heard[j - 1].ch ? 0 : 1)) {
      const w = words[refChars[i - 1].at];
      w.start = Math.min(w.start ?? Infinity, (heard[j - 1].f0 * frameMs) / 1000);
      w.end = Math.max(w.end ?? -Infinity, ((heard[j - 1].f1 + 1) * frameMs) / 1000);
      i--;
      j--;
    } else if (D[i][j] === D[i - 1][j] + 1) i--;
    else j--;
  }
  return words;
}

/** The audio without [t0, t1) seconds, joined with a 10 ms crossfade. */
function cut(samples, t0, t1) {
  const i0 = Math.round(t0 * 16000);
  const i1 = Math.round(t1 * 16000);
  const out = new Float32Array(samples.length - (i1 - i0));
  out.set(samples.subarray(0, i0), 0);
  out.set(samples.subarray(i1), i0);
  for (let k = 0; k < 160 && i0 - 160 + k >= 0; k++) {
    const g = k / 160;
    out[i0 - 160 + k] = samples[i0 - 160 + k] * (1 - g) + samples[i1 - 160 + k] * g;
  }
  return out;
}

const { cases } = JSON.parse(await readFile(join(records, "expectations.json"), "utf8"));
const files = (await readdir(records)).filter((f) => f.endsWith(".flac"));
const model = await loadNodeModel(join(root, "public/tilawa/models", tier, "1-int8"));
const tilawa = await createTilawa({ model, recordEvidence: true });
const near = (a, b) => Math.abs(globalIndex(a) - globalIndex(b)) <= 1;
const total = { cut: 0, tilawa: 0, declared: 0, first: 0, second: 0, alarms: 0, shownFirst: 0, shownSecond: 0 };

for (const c of cases) {
  const source = Object.keys(SOURCES).find((s) => c.file.includes(s));
  if (!source) continue;
  const samples = await decode(join(records, files.find((f) => f.includes(c.file))));
  const clean = tilawa.startFreeRecitation();
  const firstTake = await run(clean, samples);
  const words = timings(clean.evidence(), c.surah, c.ayahs[0], c.ayahs[1]);
  clean.dispose();
  const avoid = [...(c.mistakes ?? []).map(([s, a, w]) => globalIndex({ surah: s, ayah: a, word: w }))];
  const skipFrom = c.skips?.length ? globalIndex({ surah: c.surah, ayah: c.skips[0][1], word: 1 }) - 3 : Infinity;
  const row = { cut: 0, tilawa: 0, declared: 0, first: 0, second: 0 };
  const missed = [];

  for (let i = 1; i < words.length - 1; i += SOURCES[source]) {
    const [before, w, after] = [words[i - 1], words[i], words[i + 1]];
    if (w.start === null || before.end === null || after.start === null) continue;
    if (avoid.some((g) => Math.abs(g - globalIndex(w)) <= 2) || globalIndex(w) >= skipFrom) continue;
    const audio = cut(samples, (before.end + w.start) / 2, (w.end + after.start) / 2);

    const session = tilawa.startFreeRecitation();
    const events = await run(session, audio);
    const mistakes = session.mistakes();
    session.dispose();
    const first = new Recitation();
    events.forEach((e) => first.handle(e));
    const second = new Recitation();
    firstTake.forEach((e) => second.handle(e));
    second.nextTake();
    events.forEach((e) => second.handle(e));
    const onPage = (r) => r.mistakes().some((m) => near(m.word, w));

    row.cut++;
    row.tilawa += mistakes.some((m) => near(m.location, w));
    row.first += onPage(first);
    row.second += onPage(second);
    if (!mistakes.some((m) => near(m.location, w))) missed.push(key(w));
    total.alarms += mistakes.filter((m) => !near(m.location, w) && !avoid.some((g) => Math.abs(g - globalIndex(m.location)) <= 1) && globalIndex(m.location) < skipFrom).length;
    total.shownFirst += first.shownCount();
    total.shownSecond += second.shownCount();
    if (declared) {
      const d = tilawa.startMemorization({ surah: c.surah, fromAyah: c.ayahs[0], toAyah: c.ayahs[1] });
      await run(d, audio);
      row.declared += d.mistakes().some((m) => near(m.location, w));
      d.dispose();
    }
  }
  for (const k of Object.keys(row)) total[k] += row[k];
  console.log(
    `${source.padEnd(24)} ${String(row.cut).padStart(3)} cut   tilawa ${row.tilawa}${declared ? `  declared ${row.declared}` : ""}   page ${row.first}, second take ${row.second}${missed.length ? `   missed ${missed.join(" ")}` : ""}`,
  );
}

console.log(`\n── ${tier}: ${total.cut} words left out ──`);
console.log(`tilawa          ${total.tilawa}/${total.cut} found (free recitation)${declared ? `; ${total.declared}/${total.cut} with the passage declared` : ""}`);
console.log(`page            ${total.first}/${total.cut} shown on a first take, ${total.second}/${total.cut} on a second take`);
console.log(`words shown     ${total.shownFirst} on first takes, ${total.shownSecond} on second takes`);
console.log(`other mistakes  ${total.alarms} reported elsewhere in the cut recordings`);
await tilawa.dispose();
