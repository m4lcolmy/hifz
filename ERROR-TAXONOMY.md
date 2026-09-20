# What the app is supposed to catch, and what it does catch

Input for two test suites:

* **Suite 1 — reciter errors.** Assume the transcription is correct. Feed the
  matcher the mistakes real huffāẓ make and assert it names them.
* **Suite 2 — model errors.** Find the words Whisper is simply bad at, and
  separate them from the reciter's mistakes using other voices.

Every number below is measured on this repo: `data/quran.json` for the corpus
counts, the 20 files in `logs/` for the model counts, and direct calls to
`QuranIndex.track()` for "what it does today". Nothing here is an estimate.

> **Suite 1 is now written and run** — `tests/test_reciter_errors.py`, and
> SUITE1-FINDINGS.md for the result (6 of 16 caught, 0 false alarms) and the
> fix plan. Two "what it does today" notes below were taken from the matcher
> alone and are refined there by what the *page* shows; both are marked.

---

## 0. The fact that shapes both suites

The reciter's commonest slip and the model's commonest slip are the **same
edit**.

Across the 20 session logs: **11,543 WRONG verdicts**, 6,984 distinct
heard/reference pairs. Of those, **190 are a و↔ف swap on the first letter**,
the largest single-letter substitution class — and **50% of them produce a
word that is itself a real Quran word**:

```
  17  heard فلا      expected ولا      (فلا occurs 156x in the Quran)
  12  heard فكان     expected وكان     (8x)
  10  heard فما      expected وما      (86x)
   9  heard فاذا     expected واذا     (87x)
   6  heard واذا     expected فاذا     (134x)
```

Read that second number carefully: it does not say half of these reds are
false. It says that in half the cases the model's output is a **legitimate
Quranic word**, so no string rule can tell "the reciter said فَلَا" from
"Whisper heard فَلَا".

So Suite 1 cannot be scored alone. A test that asserts "reciting فَلَهُمْ for
وَلَهُمْ goes red" is equally passed by an app that paints **every** فَلَهُمْ
red, including the ones the reciter got right. `src/config.py:295` already
says this ("the mistake and the false
alarm are the same edit at the same distance") — the consequence for testing is
that **every Suite 1 case needs a Suite 2 twin**: the same ayah recited
*correctly*, asserted clean. One fixture, two recordings, two assertions.

`scripts/benchmark_recordings.py` already has half of this
(`DELIBERATE MISTAKES` vs `FALSE ALARM RATE`) — over 12 recordings and **2**
deliberate mistakes. That is the whole of the app's evidence that it catches
anything at all.

---

## Suite 1 — reciter errors

Ordered by what the corpus says is most frequent, not by intuition.

### 1.1 Fasila substitution — swapping the divine names that end an ayah

**Size.** 175 ayahs (2.8%) end in a pair of divine names, over 37 distinct
pairs. 120 of them sit after a two-word lead-in that admits **more than one**
ending — which is what makes the slip possible at all:

| lead-in | ayahs | distinct endings that follow it |
|---|---|---|
| `إن الله` | 38 | **13** — غفور رحيم (13), عزيز حكيم (6), سميع عليم (4), سميع بصير (3), غفور حليم, عليم خبير, قوي عزيز, … |
| `وكان الله` | 25 | **9** — غفورا رحيما (9), عليما حكيما (6), عزيزا حكيما (4), عفوا غفورا, واسعا حكيما, سميعا بصيرا, سميعا عليما, قويا عزيزا, عليما حليما |
| `الله كان` | 14 | **8** |
| `فإن الله` | 10 | 3 |
| `يشاء والله` | 8 | 4 |
| `وإن الله` | 5 | **5** — every one different |

The wider fact: **51% of all ayahs (3,178) end in a two-word sequence shared
with at least one other ayah.** The fasila is the least distinctive part of
the text and the last thing recited before a pause.

**What it does today — half-caught.** Probe: at `4:17:15`, reciting
`… عَلَيْهِمْ وَكَانَ اللَّهُ غَفُورًا رَحِيمًا` where `عَلِيمًا حَكِيمًا` is due:

```
OK  15 'عَلَيْهِمْ'                      RED 18 said 'غَفُورًا' expected 'عَلِيمًا'
OK  16 'وَكَانَ'                          ... and nothing at all for word 19
OK  17 'اللَّهُ'
```

Two wrong words, one red. `رَحِيمًا` is not reported wrong, not reported
missed — it is **absent from the verdict list**. Cause: `ECHO_LOOKBACK`
(`src/core/quran.py:667`) treats a heard word that occurs in the previous 25
reference words as Whisper echoing itself, and blanks it; the trailing-pop at
the end of `_compare_words` then deletes the blank. 4:16 ends
`تَوَّابًا رَحِيمًا`, sixteen words back.

That is not a coincidence in this case — **it is the mechanism of the error**.
The reciter carries over the fasila he just said. The app's echo suppressor is
defined as "a word that appeared a few words ago", which is the same signal.
**22% of the 175 name-pair endings (39 ayahs) have a rival divine name inside
the 25-word lookback and are silent today.**

**Cases to write.** The cleanest are consecutive ayahs with different endings
and the same lead-in, because the rival is guaranteed to be inside the
lookback:

```
2:181  … إِنَّ اللَّهَ سَمِيعٌ عَلِيمٌ        2:225  … وَاللَّهُ غَفُورٌ حَلِيمٌ
2:182  … إِنَّ اللَّهَ غَفُورٌ رَّحِيمٌ        2:226  … فَإِنَّ اللَّهَ غَفُورٌ رَّحِيمٌ
                                            2:227  … فَإِنَّ اللَّهَ سَمِيعٌ عَلِيمٌ
```

Plus 4:17 (`رحيما` for `حكيما`, rival 16 words back → silent today), and one
control where no rival is in range, so the red *is* expected and the test
distinguishes "suppressed" from "not detected".

One trap to avoid: **4:24 (`عَلِيمًا حَكِيمًا`) vs 4:26 (`عَلِيمٌ حَكِيمٌ`) is not
a usable case.** That is a case-ending difference, which the app forgives on
purpose (`README.md`, "Final vowel (waqf)") because it depends only on where
the audio window cut. A fasila case must differ in *letters*.

### 1.2 Sliding from one similar verse into another (mutashābihāt)

**Size.**

| shape | count |
|---|---|
| ayahs word-for-word identical to another ayah | **280** in 98 groups |
| ayahs sharing a **4**-word opening, then diverging | **417** across 143 openings |
| sharing a **5**-word opening | 198 across 76 |
| sharing a **6**-word opening | 104 across 45 |

The worst openings, with the continuations that fork off them:

```
ان الذين امنوا وعملوا الصالحات   → 10 ayahs: انا / اولئك / سيجعل / كانت / لهم / واخبتوا
يايها الذين امنوا اتقوا الله     →  7 ayahs: حق / وابتغوا / وامنوا / وذروا / وقولوا / وكونوا
الله لا اله الا هو               →  6 ayahs: الحي / رب / له / ليجمعنكم / وعلي
يايها الذين امنوا لا تتخذوا      →  6 ayahs: اباءكم / الذين / الكافرين / اليهود / بطانه / عدوي
```

**What it does today — the position is held, the diagnosis is wrong.**
Probe: at `12:59:2`, continuing with 12:70's words:

```
RED 12:59:3 said 'جَعَلَ'         expected 'قَالَ'
RED 12:59:4 said 'ٱلسِّقَايَةَ'   expected 'ائْتُونِي'
RED 12:59:5 said 'فِى'            expected 'بِأَخٍ'
RED 12:59:6 said 'رَحْلِ'         expected 'لَّكُم'
RED 12:59:7 said 'أَخِيهِ'        expected 'مِّنْ'
```

The jump gate (`TRACKING_GAP_PER_ANCHOR_WORD`) did its job — it refused to
follow the reciter to 12:70, which is the whole point of Tier K. But the
output is five unrelated wrong words.

*Refined by the Suite 1 run:* on the page only the **first** of the five is
red. The other four are amber, because `_neighbours_clear` will not condemn a
word whose neighbour was also mis-heard — and in a jump every neighbour is.
See SUITE1-FINDINGS.md P2. The reciter did not get five words
wrong; he got **one** thing wrong, and it has a name and an address: *you
left 12:59 and went to 12:70.*

**This is the gap that matters most for hifz and it is not a bug in the
matcher — it is a missing output.** The app has the information (a run of
≥3 consecutive reds whose recited words align consecutively somewhere else in
the Quran) and throws it away. Suite 1 should assert the *classification*, not
just the reds, which means the matcher needs somewhere to put it.

**Cases to write.** 12:59→12:70 and 12:69→12:99 (below); 26:9 / 26:68 /
26:104 and five more, all `وَإِنَّ رَبَّكَ لَهُوَ الْعَزِيزُ الرَّحِيمُ` verbatim, where
the only thing distinguishing them is the pointer; 83:14→83:18 (already known
to break the tracker — `README.md`, neighbours stratum).

A second shape the prefix counts above do **not** cover: parallel narratives
that are similar without sharing an opening —

```
2:58   وَإِذْ قُلْنَا ادْخُلُوا  هَٰذِهِ الْقَرْيَةَ فَكُلُوا مِنْهَا … خَطَايَاكُمْ  وَسَنَزِيدُ الْمُحْسِنِينَ
7:161  وَإِذْ قِيلَ لَهُمُ اسْكُنُوا هَٰذِهِ الْقَرْيَةَ وَكُلُوا مِنْهَا … خَطِيئَاتِكُمْ  سَنَزِيدُ الْمُحْسِنِينَ
```

Four differences in one ayah, including a و/ف swap and a dropped و. These are
the pairs huffāẓ actually list, and they cannot be enumerated by prefix; this
is what [Waqar144/Quran_Mutashabihat_Data](https://github.com/Waqar144/Quran_Mutashabihat_Data)
is for.

### 1.3 و / ف at the head of a word

**Size.** **367 distinct words** exist in the Quran in both a و- and a ف-
form, over **7,214 occurrences**. **3,972 ayahs (63.7%)** contain at least one.
Top of the list: `ولا`/`فلا` (658/156), `وما`/`فما` (646/86), `وان`/`فان`
(323/171), `ومن`/`فمن` (342/90), `ولما`/`فلما` (32/101).

Sūrat Yūsuf is the canonical case because the fork is **only** that letter:

```
12:69  وَلَمَّا دَخَلُوا عَلَىٰ يُوسُفَ آوَىٰ إِلَيْهِ  أَخَاهُ   قَالَ إِنِّي أَنَا أَخُوكَ …
12:99  فَلَمَّا دَخَلُوا عَلَىٰ يُوسُفَ آوَىٰ إِلَيْهِ  أَبَوَيْهِ وَقَالَ ادْخُلُوا مِصْرَ …
       └──────────────── six identical words ────────────────┘

12:59  وَلَمَّا جَهَّزَهُم بِجَهَازِهِمْ  قَالَ ائْتُونِي بِأَخٍ …
12:70  فَلَمَّا جَهَّزَهُم بِجَهَازِهِمْ  جَعَلَ السِّقَايَةَ فِي رَحْلِ …
```

15 ayahs in Yūsuf open `ولما` or `فلما`. Two pairs differ in nothing else for
three and six words respectively. **Getting the letter wrong and jumping to
the twin are the same act** — 1.3 and 1.2 are one test, not two.

**What it does today — caught.** Probe at `12:69:0` saying `فَلَمَّا`:
`RED 12:69:0 said 'فَلَمَّا' expected 'وَلَمَّا'`. Likewise `4:11:40`
(`وَلِأُمِّهِ` for `فَلِأُمِّهِ`): `RED 4:11:40`. This class works — and see §0
for why a passing test here means less than it looks.

### 1.4 The inheritance verses

Not a separate error type; the **densest concentration** of 1.1–1.3, which is
why they are where huffāẓ break. Measured by repeated 3-grams inside a single
ayah:

| ayah | words | repeated 3-grams |
|---|---|---|
| **An-Nisā 4:12** | **88** | **6** — the highest in the Quran |
| An-Nisā 4:131 | 32 | 4 |
| An-Nūr 24:45 | 31 | 3 |
| An-Nūr 24:31 | 78 | 3 |
| An-Nisā 4:92 | 60 | 3 |

4:11 contains `السُّدُسُ` twice (words 26 and 47), `فَلِأُمِّهِ` twice (40, 46),
and `مِن بَعْدِ وَصِيَّةٍ` in both 4:11 and 4:12. The fractions —
`النصف / الثلث / الثلثان / الربع / الثمن / السدس` — are interchangeable words
in identical frames.

**What it does today — silent.** Probe: at `4:11:38`, reciting
`وَوَرِثَهُ أَبَوَاهُ فَلِأُمِّهِ **السُّدُسُ**` where `الثُّلُثُ` is due:

```
OK  38 'وَوَرِثَهُ'
OK  39 'أَبَوَاهُ'
OK  40 'فَلِأُمِّهِ'
      ← nothing. The wrong word is not in the list.
```

Same cause as 1.1: `السدس` sits 12 words back (4:11:26), inside
`ECHO_LOOKBACK`, so it is classed as a Whisper echo and dropped. **A reciter
can say "a sixth" where the Quran says "a third" and this app will not
mention it.**

*Refined by the Suite 1 run:* whether it comes out silent or amber depends
only on whether the reciter said anything after it. Suppressed and trailing,
it is deleted outright; suppressed mid-chunk, it survives as amber. Neither
is a mistake report.

Note the overlap: 4:12 is already the recording that dominates the benchmark
(941 of the 11,543 logged WRONG verdicts land on 4:12 alone, and it is the
one real-microphone recording in `tests/records/`). The app is measured most
heavily on exactly the page where this blind spot is widest.

### 1.5 Pronoun-suffix substitution

Worth its own class because it is invisible to a reader and changes the ruling.
**302 logged WRONG verdicts (2.6%) are a stem that matches with a different
pronoun suffix:**

```
56  heard -ه   expected -هن     35  heard -كم  expected -هم
50  heard -ه   expected -هم     28  heard -كم  expected -ه
41  heard -هم  expected -هن     12  heard -كم  expected -كن
```

This is the one class where reciter and model are **not** symmetric: `لهن`
→ `له` is a Whisper failure to hear a final nūn (which is why `لحم → لهن` and
`لهم → لهن` appear 21 and 24 times in the logs), while a reciter's suffix
error is a *grammatical* substitution. Suite 2 arbitration (§2) is what
separates them, and the inheritance verses are where it pays.

---

## Suite 2 — model errors

### 2.1 What the logs already say

20 session logs, 38,000+ scored words:

```
WRONG 11,543     OK 26,658     MISSED 731     DIAC 324     GAP 127
```

Edit-distance profile of the 11,543 wrong verdicts:

```
d=1  4,328  37.5%      d=4  1,342  11.6%
d=2  2,731  23.7%      d=5    756   6.5%
d=3  1,912  16.6%      d≥6    474   4.1%
```

Top letter substitutions, which are **acoustic, not orthographic** —
`ك↔ه`, `س↔ص`, `ح↔ه`, `م↔ن` are confusions of place of articulation, and no
string rule will fix them:

```
ف→و 162    ك→ه 130    ب→و 105    س→ص  90    ح→ه  71
م→ن  64    ي→ا  59    ق→ح  54    ت→ط  47    ت→د  44
```

Top individual words the model gets wrong, with counts:

```
38 يتمع→يطمع    31 عليم→عليهم    29 مالك→ماله     28 قتر→قدر
25 وسيه→وصيه    25 الذين→للذين   23 فطحر→فطهر     21 الذين→الذي
20 شكودا→شهودا  18 نسرا→نصرا     16 اسواتهم→اصواتهم
16 السلف→الثلث  16 احدكما→احدهما 15 القطم→الحطمه
```

`السلف → الثلث` is the same word as §1.4, from the other direction: the model
cannot hear *"the third"* either.

### 2.2 The arbitration loop

The user's proposal — test a suspect word against master reciters — is already
buildable. `tests/recitations/manifest.json` has **275 cases across 5
reciters** spanning a very slow teaching pace to a fast one, and
`scripts/fetch_recitations.py` fetches any `<surah><ayah>.mp3` from the same
source. So:

> For a word `w` at position `(s, a, i)` that the app painted red: fetch that
> ayah from all 5 reciters, run the pipeline, and count how many of them also
> produce a red on `w`.
>
> * **5/5 red** → the model cannot hear that word. Not the reciter's fault.
>   Goes in a `MODEL_BLIND` fixture; the app should withhold the verdict.
> * **0/5 red** → the model handles the word. The user's red stands.
> * **1–4/5** → reciter-dependent (pace, dialect, madd length). This is the
>   interesting bucket and it is where `Husary_Muallim` (very slow) vs
>   `As-Sudais` (fast) will disagree.

This turns "is it me or the model?" into a number, per word, reproducible from
a committed manifest. It is also the only honest way to run Suite 1: a Suite 1
case is only valid on a word that scores 0/5.

**Cost note.** 5 reciters × N ayahs of fetching and full-pipeline inference.
Run it as a marked, non-default suite, not in `pytest tests/`.

### 2.3 Hallucination

`src/config.py:72` already names this ("Whisper invents words out of silence —
this project kept getting تَعْمَى") and handles it with VAD +
`ASR_NO_SPEECH_THRESHOLD` / `ASR_MIN_AVG_LOGPROB` /
`ASR_MAX_COMPRESSION_RATIO`. What is missing is a **test that those three
thresholds still work**: feed the pipeline silence, room tone, and non-Quranic
Arabic speech and assert zero words are scored. Currently nothing does.

---

## 3. The shared blind spot

`ECHO_LOOKBACK = 25` is the single mechanism behind the two silent failures
above (§1.1, §1.4). Its stated purpose is Whisper repeating a window tail
(`23:7 الْعَادُونَ`), and it is defined as: *a heard word that appears in the
previous 25 reference words is not evidence.*

But **13.9% of all 77,432 Quran word positions have their own word recurring
within the previous 25 words.** Repetition at close range is not an artefact
of this corpus — it is a feature of it, and it is precisely the structure that
produces the mutashābihāt slip. The rule cannot tell the two apart because,
as strings, they are the same thing.

This is the first thing to fix, and it is the first thing to test. A
suppressed echo currently vanishes; at minimum it should be **amber**
(word reached, verdict withheld) rather than absent — the README's own
contract for "heard it, haven't decided". That change is testable without
touching the model, and it converts both silent failures into visible ones.

---

## 4. What the test scripts need

**One fixture format for both suites**, because §0 says every Suite 1 case
needs its correct twin:

```python
Case(
    id="fasila/4-17-rahiman",
    surah=4, ayah=17,
    start_word=15,
    recited="عَلَيْهِمْ وَكَانَ اللَّهُ عَلِيمًا رَحِيمًا",   # what was said
    expect=[(19, "wrong")],                              # (word index, verdict)
    kind="fasila-swap",
    twin="fasila/4-17-correct",                          # the clean control
)
```

**Two harnesses, and they measure different things** — the existing split
holds here:

* **Text-level** (`QuranIndex.track()` directly, like
  `tests/test_recitation_tracker.py`): fast, deterministic, no audio, runs in
  `pytest`. Catches every case in §1 above. This is where Suite 1 lives. It
  assumes perfect transcription — which is exactly the user's premise.
* **Audio-level** (`benchmark_recordings.py --from-recitations`): needed for
  Suite 2 only, because model errors do not exist at the text level.

**A metric Suite 1 can fail on.** The four benchmark numbers cannot express
any of this: coverage and false-alarm rate score the final page, and
`DELIBERATE MISTAKES` is currently `2/2`. Suite 1 needs its own:

```
CAUGHT        n/N reciter errors reported as wrong at the right word
MISLABELLED   reported wrong, but at the wrong word or the wrong count
SILENT        not reported at all          ← 4:11 السدس, 4:17 رحيما today
```

`SILENT` is the number that matters and nothing in the repo currently
produces it.

---

## Sources

Corpus counts computed from `data/quran.json`; model counts from the 20
`logs/hifz-*.log` files; behaviour from direct `QuranIndex.track()` probes.
Background on the error classes:

- [Mutashabihat: the similar verses that trip up advanced memorizers](https://getitqan.com/blog/what-is-mutashabihat)
- [Mutashabihat in Quran: stop mixing up similar ayahs](https://get-sabr.com/blog/mutashabihat-quran-how-to-stop-mixing-similar-ayahs)
- [13 Quran memorization mistakes and how to fix them](https://noor-path.com/quran-memorization-mistakes/)
- [الفرق بين الفاء والواو في سورة يوسف](https://www.alukah.net/literature_language/0/41904/)
- [ضبط متشابهات سورة يوسف](https://waytoalgannawaytoallah.blogspot.com/2013/01/blog-post_2.html)
- [قواعد في ضبط وحفظ الآيات المتشابهة — إسلام ويب](https://www.islamweb.net/ar/fatwa/57337/)
- [Lahn Jali and Lahn Khafi — major and minor mistakes](https://www.knowledgequran.com/lahn-jali-and-lahn-khafi/)
- [Waqar144/Quran_Mutashabihat_Data](https://github.com/Waqar144/Quran_Mutashabihat_Data) — a ready-made list of the pairs that confuse huffāẓ, free to use, if the openings computed here are not enough
