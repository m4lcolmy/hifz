# Measurements

What the app catches, measured on recordings rather than argued from the code.
Every number here comes from `npm run eval`, which replays audio through
Tilawa and through the page's own `Recitation` exactly as the app wires them.

**What Tilawa is for.** Its V1 model judges memorisation at the level of
words: a wrong word, an omitted word, an added word, a skipped passage. It does
not judge letters, harakat or tajweed. So the question for each corpus is
which of its mistakes are word-level, and only those count as misses.

The Whisper-era journal (v1, the Python app) is in git history: `git show
fbc2d96:MEASUREMENTS.md`. Its numbers measured a different job (letter and
diacritic errors included) and are not compared here.

## 2026-11-28 — left-out words, and the second take

**Why.** Reciting into tilawa.dev, Tilawa found left-out words; reciting into
the app, it did not. Both run the same SDK the same way (`startFreeRecitation`,
the same microphone settings), so the difference had to be in the app.

**The corpus.** `npm run eval:omissions` cuts each word in turn out of the
clean recordings in tests/records (every 4th word on the long 4:12-14 page)
and replays the cut audio. Word timings come from aligning Tilawa's phonemes
for the clean take to the reference. 144 left-out words.

| | found |
|---|---|
| Tilawa, free recitation (as the app and tilawa.dev run it) | 127/144 (88%) |
| the page, first take | 127/144 |
| the page, second take, **before** | **90/144**, and 1,312 of 8,225 words shown |
| the page, second take, after | 127/144, 8,237 words shown |

Tilawa's own figure for learner clips is 87.5% (its model card); this lab set
lands on the same number.

**What was wrong.** After a take, the next one was placed at the *last* ayah
recited, and the first words had to fall inside that ayah. Going over the same
ayahs again (what a hifz student does after stopping) started before that
ayah, so the page took the reciter for somewhere else: words stayed hidden and
Tilawa's mistakes there were dropped as not being about this page.
`npm run eval` never saw it because every recording starts on a fresh page.

**The fix.** A new take is placed on the stretch the last one covered, from
the ayah it began at to the ayah it reached (`Recitation.nextTake`); a mistake
Tilawa confirms while the page is following another place is kept and shown if
the reciter accepts "Go there". `npm run eval -- --again` replays every
recording as a second take: 296/296 words shown, same mistakes as the first
take.

**What Tilawa misses.** 10 of the 17 misses are a word left out before Tilawa
has locked: 1:1:2–1:2:3, 86:11:2, 76:7:2, 97:1:2, 83:1:2 — the second word of
a take. A memorization session for the declared passage catches those
(137/144 on the same set, passage = the recording's own ayahs). The app
does not know where a passage ends, and with the passage open to the end of
the surah the same set had not finished after 40 minutes of CPU (free
recitation: about 10), so the app still uses free recitation. Not measured
further.

## 2026-11-28 — Tilawa 1.0.0-rc.1, first measurement

### tests/records — 13 recordings in one voice

| | full | lite |
|---|---|---|
| words shown (coverage) | 296/296 (100%) | 296/296 (100%) |
| words coloured wrongly | 21/371 (5.7%) | 22/371 (5.9%) |
| Tilawa mistakes dropped by the place rule | 0 | 0 |
| CPU, × real time (Node, 1 thread) | 0.14 | 0.11 |

Choosing the place first (`--placed`) gives the same numbers.

Recording by recording, for the mistakes Tilawa is meant to find:

| recording | mistake | in scope | result |
|---|---|---|---|
| mutaffifin 1-19 | 83:14-17 skipped | skipped passage | **caught**, `skipped_passage` at 83:14:1 |
| hujurat 13 | وَأُنثَىٰ said wrong | wrong word | **caught** at 49:13:7 |
| nisa 12, five swaps | السُّدُسُ for الثُّلُثِ (4:12:64) | wrong word | **caught** |
| | the other fraction swap (4:12:73) | wrong word | suspected, then withdrawn |
| | يُوصِينَ/تُوصُونَ swapped both ways (4:12:22, 4:12:46) | wrong word | missed — see below |
| | حَكِيمٌ for حَلِيمٌ (4:12:88) | wrong word, one letter apart | missed |
| baqarah 6-7 | ف for و in وَلَهُمْ | a letter | out of scope |

The 21 wrongly coloured words are all one event. With the two fawasil swapped
for each other, Tilawa's tracker reads the first swap as the reciter jumping to
the other fasila 24 words on, and reports a `skipped_passage` from 4:12:20.
That is Tilawa's judgement and the page shows it as given.

No clean recording drew a single mistake.

### tests/field/sobolev.json — 57 learner sessions, as a false-alarm test

Ordinary people reciting into phones (`sobolev210/quran-recitation-errors`,
MIT). Its 35 labelled mistakes are 33 `Letters` (one consonant said wrong) and
2 `Wording`, so it says almost nothing about what Tilawa is for; around 32 of
the 35, Tilawa emits no event at all, as expected for letter errors. What it
does measure is how quiet Tilawa stays on amateur voices:

| | full | lite |
|---|---|---|
| words shown (coverage, full sessions) | 329/333 (98.8%) | 328/333 (98.5%) |
| words coloured wrongly | **12/2881 (0.4%)** | 12/2879 (0.4%) |
| Tilawa mistakes reported, not matching a label | 9 | 9 |
| CPU, × real time | 0.10 | 0.07 |

### What is not measured yet

There is no corpus here of the mistakes Tilawa is built for: words left out,
words added, passages skipped, by a reciter who did not mean to. Only one
recording (mutaffifin) has a real skip. Until there is one, "caught" above is
seven word-level cases, not a rate.

### What the place rule had to deal with

On 4:12 with the fawasil swapped, Tilawa's free-recitation tracker visited
4:14:11 and 4:11:53 for half a second each and came back. Before the hold in
`Recitation.follow()` (a move of more than 4 words is followed only once
Tilawa stays for 1.2 s), those leaps moved the page and revealed words that
were never recited. After it, coverage on tests/records went from 91.2% to
100% and no leap reaches the page.

The first version also took Al-Falaq 113:1 for an isti'adha before a chosen
Al-Kafirun, and At-Tariq 86:1 for a chosen 86:11, because the window around a
chosen place was the whole neighbourhood. The first word at a chosen place now
has to be inside the chosen ayah.

### Browser

In Chromium (onnxruntime-web, WASM, no WebGPU) the Al-Hujurat recording ran at
0.35× real time and gave the same verdict as Node. Fast enough to follow a
reciter live.
