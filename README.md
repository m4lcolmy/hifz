# Hifz

A desktop app for practising Quran memorisation. You recite from memory; it
listens, finds your place in the Quran by itself, and shows you on a real
Mushaf page which words you got right and which you did not.

Everything runs locally. No audio leaves the machine.

## The page

Words start hidden and are uncovered as you recite them. **Correct recitation
is not marked.** A word you got right simply appears, in the Mushaf's own ink,
because that is what a correctly recited page looks like: a page. Only the
exceptions carry a colour — red for a word you got wrong, amber for one the
app could not vouch for or that you skipped. So the two words worth looking at
are not buried inside a page-wide wash of the colour that means "fine".

A word in plain ink can also be one the app heard but never managed to place —
the run before it works out where you are. It says nothing about those words,
and it looks like it is saying nothing.

Never hidden: the surah title in its banner, the ayah numbers — so you can see
the shape of the page before you start — and the bismillah line, which belongs
to no ayah and so cannot be scored word by word.

Say the wrong word and it is marked where you said it. That sounds obvious and
is not: the word a reciter gets wrong is usually a word that occurs again a
line or two down, and an aligner left to itself would rather jump to it than
call it a mistake, taking your place on the page with it.

Where the wrong words are a run that belongs somewhere specific, the app says
so: *↪ that is Yusuf 12:70*. Sliding out of the ayah you are on into a similar
one is one mistake, not five, and the useful thing to know is which ayah you
went to.

## Running it

```bash
./run.sh                          # Whisper, the tuned default
./run.sh --record                 # also capture the session as test data
./run.sh --engine ctc             # a second engine, once one is downloaded
```

Press play, recite, press stop when you are done.

The first few seconds are spent working out where you are; the bar says
`Searching…` and then names the place. An opening like
`بسم الله الرحمن الرحيم` appears in many places, so the app waits for a phrase
that identifies one spot before it commits. The words you recited while it was
searching are not lost — they are re-matched against the position once it is
known, and whatever still cannot be placed is at least uncovered, so the ayah
does not appear to begin halfway through.

## Installing

```bash
conda create -n hifz python=3.12 && conda activate hifz
pip install -r requirements.txt
```

You also need the speech model in `models/` — a CTranslate2 build of
[`tarteel-ai/whisper-base-ar-quran`](https://huggingface.co/tarteel-ai/whisper-base-ar-quran),
which is Whisper fine-tuned on Quran recitation. A general Whisper model will
run but will not produce reliable tashkeel, and the app compares diacritics.

**A bigger model is not better here.** `whisper-small-quran` measured far
worse on the same recordings — 23.4% false alarms against 4.6% — because the
app feeds the model 3-second windows and the small model degrades on partial
context. Details in MEASUREMENTS.md. Benchmark before swapping:

```bash
python scripts/benchmark_recordings.py --model path/to/other-model
```

**GPU (optional, strongly recommended):**

```bash
pip install nvidia-cublas-cu12 nvidia-cudnn-cu12
```

Nothing else to configure. Inference goes from ~600 ms per window to ~100 ms,
so feedback appears as you recite instead of a beat behind. The app detects
the GPU and falls back to CPU on its own.

## How it works

```
microphone → VAD → Whisper → search → Mushaf highlighting
```

Audio is cut into 3-second windows that overlap heavily. Each window is
transcribed, and the text is matched against the Quran in one of two modes:

**Discovery** — the app has no idea where you are. It looks your words up in
an n-gram index of every word in the Quran and accepts a position *only* when
the phrase occurs exactly once. If the phrase is ambiguous it stays silent
rather than guessing.

**Tracking** — your position is known. It searches only a small window around
where you are, which is faster and far more accurate. If it loses you for
several chunks in a row it drops back to discovery.

### Why the red arrives a few seconds late

Because the windows overlap, the same word is transcribed many times — about
twenty times at 70 wpm — and Whisper is roughly half right on any one of them.
A window boundary can also cut a word in half, so the model hears `الصَّ`
instead of `الصَّلَاةَ`.

Two rules follow. Verdicts are ranked by how good the evidence is: a word
heard whole outranks one heard at a window edge, and a word at a window edge
can *confirm* correct recitation but never condemn it. And no colour goes on a
word until the looks are finished — a word stays inside the sliding window for
one window's length (`SETTLE_SECONDS`, 4 s) after it is recited, and once
nothing has mentioned it for that long, no further window ever will and the
verdict is final. Until then it is uncovered and left plain: it has been heard
and the app has not finished deciding. Stopping settles everything at once.

The cost is that a red appears about four seconds after the mistake, four or
five words further on, and then stays. The alternative was worse — a quarter
of every word scored used to go red and then clear, which the benchmark could
not see and the reciter could not miss (MEASUREMENTS.md).

### What is not treated as a mistake

Some differences are spelling or pronunciation conventions rather than
memorisation errors, and flagging them would just be noise:

| Difference | Example |
|---|---|
| Hamza seat | `إُولَئِكَ` vs `أُولَٰئِكَ` |
| Doubled alef | `أَنذَرْتَهُمْ` vs `أَأَنذَرْتَهُمْ` |
| Final vowel (waqf) | `يَوْمِ` vs `يَوْمَ` |

The last one matters most: when you stop on a word you pronounce it with
sukun, and when you continue you pronounce its case ending. Both are correct
tajweed, and which one the app hears depends only on where the audio window
happened to cut.

Actual wrong words — `فَلَهُمْ` for `وَلَهُمْ`, `عَظِيمٌ` for `أَلِيمٌ` — are still
reported.

## Testing

```bash
python -m pytest tests/ -q                   # search engine, scoring, Arabic handling
python scripts/test_search_algorithm.py      # 63 cases over the search engine alone
python scripts/benchmark_recordings.py       # the real one
```

The benchmark plays the recordings in `tests/records/` through the actual
pipeline — same VAD, same model, same matching — and scores the result against
the ground truth in each filename. It simulates the real-time drop behaviour,
so its numbers reflect the live app rather than an idealised offline run.

Four numbers, and they have to be read together:

```
COVERAGE             recited words given a verdict
FALSE ALARM RATE     correct words painted red
RETRACTED REDS       words that went red and came back
DELIBERATE MISTAKES  planted errors still caught
```

**Coverage first.** The false alarm rate is a fraction of the words the app
*scored*, so a word it never showed costs nothing, and a change that quietly
shows fewer words scores better. The per-recording `unseen` column says where
the gaps are. The recordings with a deliberate mistake must keep catching it,
so a change that "improves" the rate by missing real mistakes cannot pass
unnoticed. **Retracted reds** is the only one of the four that scores the
session rather than the page as it is left.

Current on 13 hand-made recordings: **99.7% coverage, 9.3% false alarms, 7/7
caught.** One of the thirteen is a Mushaf page of An-Nisa into a room
microphone and carries 14 of the 34 false alarms by itself; it is also the
only recording made in the conditions the app is used in. MEASUREMENTS.md has
the breakdown.

### Fetched corpora

One reciter's hand-made recordings measure the corpus, not the app. Published
recitations are correct by construction and carry their ground truth in the
URL.

```bash
python scripts/fetch_recitations.py --plan          # what it would fetch, on what terms
python scripts/fetch_recitations.py --agree
python scripts/benchmark_recordings.py --from-recitations
```

275 cases, 347 ayahs, five reciters from a very slow teaching pace to a fast
one, sampled by stratum — muqattaat, openings, long ayahs, one-word ayahs,
confusable neighbours, consecutive runs, and ordinary ayahs as a control. The
report breaks every number down per stratum and per reciter, because one
overall number hides a category failing completely.

```bash
python scripts/fetch_recitations.py --juz30 --plan
python scripts/fetch_recitations.py --juz30 --agree
python scripts/benchmark_recordings.py --from-recitations --juz30
```

Juz 30 is whole surahs rather than sampled ayahs — Ad-Duhaa to An-Nas, all 22
— because nobody recites an ayah. They open a surah, say the basmala and go to
the end, and that is the shape the app has to survive.

Neither fetched corpus contains a mistake, so both move coverage and false
alarms and nothing else. A corpus that only measures false alarms rewards an
app that says nothing; run these and the hand-made recordings together. Audio
is gitignored, manifests and seed are committed. What these corpora found is
in MEASUREMENTS.md.

### Recording your own cases

Every session can become test data:

```bash
./run.sh --record
```

On stop this writes `logs/session-<timestamp>/`: the whole session as
`full.flac`, one clip per ayah the tracker entered, and a `manifest.json` with
the labels, the time spans, every transcription and every verdict.

```bash
python scripts/benchmark_recordings.py --from-session logs/session-20260919-131925/
```

Clips are cut on the tracker's **own** ayah transitions, so each is labelled
with the ayah the app *believed* it was in. Where that belief was wrong the
clip is worth more, not less: it is the failing case, already isolated and
already carrying the wrong answer. Check a clip before trusting its label,
then move it into `tests/records/` with a proper name. The audio recited
before discovery finds you is kept as its own clip — that is where discovery
struggles, and no hand-made recording contains it, because a person recording
a test case starts cleanly.

**A whole surah needs no label at all.** Drop it in `tests/records/surahs/`
named after its surah and the benchmark works the rest out:

```
093 ad-duhaa.flac
109 al-kafirun mistake 3:2.flac
112.flac
```

A surah runs from ayah 1 to its last ayah and the app knows how many ayahs a
surah has, so the number in the name is the whole ground truth. The only thing
still typed is `mistake <ayah>:<word>`, counting the word from 1, because no
file can know what you meant to do. `partial` in the name says you stopped
early, so coverage is not charged for what you never recited. These are scored
beside the hand-made recordings and broken out as their own row, because they
are the only audio here with a real microphone in it. See
`tests/records/surahs/README.md`.

For a recording that is not a whole surah, name the file after what you
recited and note any deliberate mistake:

```
surah muddathir 8-10 no mistake.flac
surah baqarah ayahs 6-7 mistake at the and used ف letter instead of و (ولهم).flac
```

Then add a line to `EXPECTATIONS` in `scripts/benchmark_recordings.py` with
the surah, the ayah range, and the position of any deliberate mistake. Mark it
`partial=True` if the recording covers only part of the range.

## Debugging a bad session

**Every run is logged**, so you never have to reproduce a problem to
investigate it. Logs go to `logs/hifz-<timestamp>.log`, the newest run is
linked as `hifz-session.log`, and only the last 20 are kept. Turn it off with
`./run.sh --no-debug`.

A log records every audio chunk, everything Whisper heard, every match
attempt, and a verdict for every word. Press ■ to stop — that is what writes
the summary at the bottom:

```
words scored      618   ok=450 (73%)  diac=20 (3%)  wrong=148 (24%)
mushaf            pages=3 highlights=154 OFF-PAGE=0
>>> Tracking was lost 6 time(s) and fell back to discovery.
```

`diac` means the right word with the wrong diacritics — usually the model
failing to vocalise rather than a recitation mistake. If your log is mostly
`diac`, the model is the problem; if it is mostly `wrong`, the matching is.

## Layout

```
app.py                      entry point
run.sh                      launcher (activates the conda env)
src/
  config.py                 every tunable constant, with the reasoning
  core/
    quran.py                the search engine — n-gram index, discovery, tracking
    arabic.py               normalisation and word splitting
    matching.py             which search runs, shared by app and benchmark
    device.py               GPU detection and CUDA library loading
    page_map.py             surah/ayah → Mushaf page
    qcf_data.py             Mushaf page fonts and glyph data
    debug.py                the session log
  audio/
    capture.py              microphone
    vad.py                  speech detection and windowing
    recorder.py             --record: session audio cut into benchmark cases
    transcriber.py          Whisper, plus the gates that drop hallucinations
    model_loader.py         loads the model off the UI thread
  ui/
    main_window.py          the window
    mushaf_view.py          page rendering and word highlighting
    recitation.py           the scoring rules
data/
  quran.json                the text
  qcf_assets/               604 Mushaf pages + fonts
logs/                       one log per run, newest 20 kept
tests/
  records/                  hand-made recordings, ground truth in the filename
    surahs/                 a whole surah in your own voice — name it after the surah
  recitations/              fetched corpora (audio gitignored, manifests committed)
scripts/
  benchmark_recordings.py   end-to-end benchmark (--from-session, --from-recitations, --juz30)
  recitation_corpus.py      which ayahs each fetched corpus holds, and why those
  fetch_recitations.py      downloads them (audio gitignored, manifest committed)
  test_search_algorithm.py  search engine evaluation
```

`src/config.py` is the place to start if you want to change behaviour. Every
constant there has a comment explaining why it is the value it is.

Working notes live outside this file: MEASUREMENTS.md (what the benchmarks
found), TODO.md (the roadmap and its gates), ERROR-TAXONOMY.md and
SUITE1-FINDINGS.md (reciter-error suites).
