# What the benchmarks have found

Working notes. The README says how to run the benchmarks and how to read the
four numbers; this file is the record of what each corpus actually said, kept
out of the README so the README stays a description of the app.

Related: TODO.md (the tiers and their gates), ERROR-TAXONOMY.md (what the app
is supposed to catch), SUITE1-FINDINGS.md (reciter-error suite).

---

## The model bake-off

`whisper-small-quran` against the tuned `whisper-base-ar-quran`, same
recordings: **23.4% false alarms against 4.6%**, and it caught one of the two
deliberate mistakes rather than both.

On a complete recording the two transcribe almost identically. The app does
not feed complete recordings — it feeds 3-second windows, and the small model
degrades badly on partial context. It is also five times slower, which drops
45% of the audio windows, and dropped windows are what the scoring relies on
to correct a bad first impression of a word.

Bigger is not better here, and nothing about that is visible from reading
code. Benchmark before swapping.

## Retracted reds, and why the number exists

The reciter reported that "most of the words seem red but while reciting
they're gone", and every number the benchmark reported read clean. The other
three numbers score the page as it is *left*; nothing could see a word that
went red and came back.

Measured on `tests/records` once the metric existed: 16 words ended red and
**63 more had been red on the way and were retracted** — 24% of every word
scored. A clean recitation of Al-Mutaffifin put 25 of its 69 words through
red and finished with a clean page.

The settle rule (`SETTLE_SECONDS`) fixed it at no cost to the final page: the
same 16 words red, the same 100% coverage, the same 2/2 deliberate mistakes.
Retracted reds went **24.0% → 0.4%**.

Anything that waits longer before painting red drives this number down and can
only push coverage down with it, never the other way round. That is why the
two are read together.

## Coverage first

The false alarm rate is a fraction of the words the app *scored*, so a word it
never showed at all costs nothing — a change that quietly shows fewer words
scores better.

Not hypothetical: `surah mutaffifin 1-19` reported a clean 0% while never
scoring 83:15, 83:16 or 83:17 — 24 of the recording's 93 words. The
per-recording `unseen` column says where the gaps are.

## The hand-made corpus: 13 recordings

Current: **99.7% coverage, 9.3% false alarms, 7/7 deliberate mistakes caught.**

`DELIBERATE MISTAKES` went 2/2 → 7/7 when the thirteenth recording was added:
An-Nisa 4:12 recited whole with five mistakes put in on purpose — two fawāsil
swapped for each other, two inheritance fractions swapped for each other, and
`حَكِيمٌ` for `حَلِيمٌ`. Before the work in SUITE1-FINDINGS.md the app found
three of the five and missed the other two by saying nothing at all.

The false alarm rate rose with it, and the reason is the corpus rather than
the app. That one recording accounts for 14 of the 34 false alarms over 69 of
the 366 scored words: a room microphone on the densest ayah in the Quran is
the hardest thing here. On the twelve older recordings the count is 20 false
alarms, against 21 before any of this work.

The split is the point. Eleven of the twelve are short surahs recorded for
testing and score 2.5%; the twelfth is a whole Mushaf page of An-Nisa recited
into a room microphone at speaking pace, and it scores 10%. That one is worth
more than the other eleven, because it is the only audio recorded in the
conditions the app is used in.

`tests/test_reciter_errors.py` measures what the app catches; the benchmark
measures what that costs. Neither number means anything without the other.

## The fetched corpus: 275 cases, 347 ayahs, five reciters

Eleven hand-made recordings by one reciter measures the corpus, not the app —
and two of the eleven turned out to be labelled with ayahs they do not
contain, because the labels were typed by hand (Tier D). Published recitations
fix both: the recitation is correct by construction, and the ground truth
comes from the ayah number in the URL.

The ayahs are chosen deliberately rather than at random. Uniform sampling over
6,236 ayahs gives mostly medium ayahs from the middle of the Quran and would
miss every case that has ever broken this app:

| stratum | why |
|---|---|
| `muqattaat` | all 30 — `الم` was invisible for months and `حم` still is |
| `openings` | every session starts with one, and discovery refuses the basmala |
| `long` | the hand-made corpus tops out at 17 words; 2:282 is 129 |
| `short` | includes every one-word ayah in the Quran |
| `neighbours` | 83:14 and 83:18 both open `كَلَّا`, and the tracker took the wrong one |
| `runs` | 3–5 consecutive ayahs — gap-fill, page turns, tracking across a boundary |
| `random` | the ordinary ayah, as a control |

The report breaks every number down per stratum and per reciter. One overall
number hides a category failing completely, which is how `surah ala 11` scored
zero for months.

**What this corpus cannot do.** A correct recitation contains no mistakes, so
it moves coverage and false alarms and nothing else. `DELIBERATE MISTAKES`
still comes only from a human reciting one wrong on purpose, and a corpus that
only measures false alarms rewards an app that says nothing. Run both.

The manifest (`tests/recitations/manifest.json`) is version controlled and the
audio is not: these are somebody else's recordings, and a research corpus is
not a licence to redistribute. The seed is committed, so a regression traces
to a specific ayah rather than to luck.

## Juz 30, as sessions rather than ayahs

Every other corpus samples *ayahs*, and nobody recites an ayah. They open a
surah, say the basmala and go to the end. That shape is what the app has to
survive — one cold start, one last word, and every ayah boundary in between —
and a corpus of sampled ayahs measures the two hardest moments over and over
and the ordinary twenty seconds between them not at all.

So this one is whole surahs: Ad-Duhaa to An-Nas, all 22, one case each, a
range rather than a selection so the app is not shown only the surahs it is
good at. The fifteen before Ad-Duhaa are out on length alone — An-Naba is 40
ayahs and An-Nazi'at 46, either one more audio than the whole tail.

Only two of the five reciters have a basmala file at this source, so the
corpus says which is which instead of pretending:

```
surah-from-basmala     9 cases   97.7% coverage   0.8% false alarms
surah-from-ayah-1     13 cases   98.4% coverage   0.7% false alarms
                      22 found / 22            0.8% over 657 words scored
```

**The basmala costs nothing.** Four words of audio before anything scorable,
and the one phrase discovery is guaranteed to refuse — and neither shows up in
either column.

**What it found instead.** Every failure in juz 30 is the same two defects,
both visible in the two worst cases:

| case | what happened |
|---|---|
| An-Nasr 110 | `إِذَا جَاءَ نَصْرُ` heard as `إِذَا جَاءَنَا`, which is unique — to **43:38**. Discovery took it, and tracking then held Az-Zukhruf for twelve windows while the transcription read `إِذَا جَاءَ نَصْرُ اللَّهِ`, a phrase that occurs in exactly one place and is not that one. 110:1 never scored. |
| Al-Qari'ah 101 | `وَمَا أَدْرَاكَ` cut to `وَمَا أَدْرَى`, unique to **46:9**. Page 503 loaded, six words revealed under the wrong ayah. |

A wrong lock is never reconsidered. Every escape hatch the tracker has counts
*misses* — `TRACKING_MAX_MISSES`, `TRACKING_MAX_MISS_SECONDS` — and a
confident wrong lock produces no misses at all: `إِذَا جَاءَ` really is inside
43:38, so tracking succeeds every window and never doubts itself. Those two
are the cases that lost words, so they are the two that were traced; a
mis-lock recovered quickly leaves no mark on the summary table, so the real
count is unknown and is at least two. See Tier K in TODO.md.

Three of the five words painted red are a fragment, not a mistake: `هُ`
against `أَنزَلْنَاهُ`, `ضَرٌّ` against `ضَالًّا`. The other two are the surah's
own refrain coming back in the wrong slot — `النَّاسِ` where
`النَّفَّاثَاتِ` is due, `النَّارِ` for `النَّاسِ` — which is the model, not the
matcher.

## The two engines disagree, usefully

The same juz 30 corpus through the CTC engine: **0.3% false alarms against
Whisper's 0.8%** at the same coverage and half the latency. On the twelve
hand-made recordings CTC was *seven times worse*. Neither number is wrong; the
corpus decides the answer.

They also fail in different places. Of the nine cases with a problem, seven
have it under only one engine, and CTC never mis-hears `إِذَا جَاءَ نَصْرُ`, so
An-Nasr comes back 19/19. That is the case for running both and believing a
red word only where they agree — measured, not proposed.

It is not a case for switching. This corpus has no mistakes in it, so it
cannot say whether CTC still catches one.
