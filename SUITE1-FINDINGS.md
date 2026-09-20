# Suite 1 — what the app did with real hifz mistakes, and what was changed

> **Applied.** All five fixes below are in. Suite 1 went **6/16 → 15/15**
> scored cases (0 silent, 0 amber, 0 misplaced reds), the full suite is
> **230 passing**, and the benchmark cost was **7.6% → 8.6% false alarms** at
> unchanged coverage and 2/2 deliberate mistakes. Measured step by step:
>
> | after | Suite 1 | benchmark false alarms | coverage | caught |
> |---|---|---|---|---|
> | baseline | 6/16 | 7.6% (21/275) | 99.7% | 2/2 |
> | P1 echo → contiguity | 9/16 | 8.0% (22/276) | 99.7% | 2/2 |
> | P2 neighbour → run-aware | 12/16 | 8.6% (24/278) | 99.7% | 2/2 |
> | P3 reads-here + fallback | 15/15 | 8.6% (24/278) | 99.7% | 2/2 |
> | P4 jump diagnosis | 15/15 | 8.6% (24/278) | 99.7% | 2/2 |
>
> Three extra false alarms bought thirteen mistake classes the app could not
> report at all. P3 and P4 cost nothing measurable. Two places where applying
> the fix taught something the plan had wrong are marked **↯** below.
>
> The baseline is 7.6%, not the 5.3% in README.md: that figure predates
> uncommitted changes already in the working tree, and was re-measured here
> before anything was touched.

## Checked against a real recitation

`logs/hifz-20260920-133028.log` — An-Nisa 4:12 recited whole with five
mistakes put in on purpose, by the app's own user, into a room microphone,
after these fixes were in. Replayed through the matcher on both the old code
and the new:

| | 4:12:21 يُوصِينَ | 4:12:45 تُوصُونَ | 4:12:63 السُّدُسُ | 4:12:72 الثُّلُثِ | 4:12:87 حَلِيمٌ | caught | false alarms |
|---|---|---|---|---|---|---|---|
| before | red | red | **amber** | red | **amber** | 3/5 | 16 |
| after | red | red | red | red | red | **5/5** | 19 → **14** |

The two it used to miss are the two a hafiz would least forgive: a sixth
where the Quran says a third, and the wrong name of Allah. Neither was
reported as amber-because-uncertain in any useful sense — both were words the
app had heard, judged, and then declined to show.

The recording is now `tests/records/surah nisa 12 five deliberate mistakes.flac`
with its five mistakes in `EXPECTATIONS`, which takes the benchmark's
`DELIBERATE MISTAKES` from 2/2 to **7/7**. Two of the twelve recordings had one
mistake each; this one has five, all of them classes ERROR-TAXONOMY.md names.

It also found two defects the test suite had not:

**The jump diagnosis fired on the ayah being recited.** 4:12 says
`مِن بَعْدِ وَصِيَّةٍ` three times and `بِهَا أَوْ دَيْنٍ` three times, so a
mis-heard run finds itself a few words along without anyone having gone
anywhere — and the panel said *↪ that is An-Nisa 4:12* while the reciter was
in 4:12. `_slid_into` now refuses a hit in the ayah the words are already in.
The case is pinned in `SlidIntoTests` from the transcription that caused it.

**Tanween was charged as a mistake at a stop.** `_to_imlai` dropped a final
short vowel as waqf and kept tanween, on the written grounds that tanween is
"a letter's worth of sound, not a vowel mark". True mid-phrase; not true at a
stop, which is where it matters — `دَيْنٍ` stopped on is pronounced `دَيْنْ`.
4:12 closes three clauses on `أَوْ دَيْنٍ`, all three natural stops, and all
three came back red for correct recitation. Tanween now goes with the other
endings, which is **19 → 14** false alarms on this recording and **8.6% →
7.2%** over the twelve older ones, with both their deliberate mistakes still
caught.

It gives away less than the old comment feared: only `ٌ` and `ٍ` merge, because
the accusative is written with an alef and an alef is a letter — so `عَلِيمًا`
and `عَلِيمٌ` still differ, which is the ending swap a hafiz actually makes.
`test_what_forgiving_tanween_costs_and_what_it_does_not` states both halves.

---

# The run that produced this

`tests/test_reciter_errors.py`, 16 scored cases over five error classes, run
against the matcher and the tracker together, so what is asserted is the
colour the page actually shows.

```
CAUGHT      6 / 16 cases
words       28 that must be red:   9 red   ·   11 amber   ·   8 silent
FALSE ALARMS 0 — all 16 correct twins came back clean
```

The twins are the load-bearing half of that result. Every case is recited
twice, once correctly and once with the mistake, and not one correct
recitation was painted red. So nothing below can be fixed by loosening a
threshold: the app is not over-eager, it is **structurally unable to report
certain shapes of mistake**, and every one of those shapes is a shape huffāẓ
actually make.

Full run:

| case | must be red | got | matched |
|---|---|---|---|
| fasila/2-182-takes-2-181s-ending | 14, 15 | silent, silent | **2:181** |
| fasila/2-226-takes-2-227s-ending | 11, 12 | amber, amber | **2:227** |
| fasila/4-17-carries-over-rahiman | 19 | silent | 4:17 |
| fasila/2-209-no-rival-nearby | 10, 11 | **red**, amber | 2:209 |
| jump/12-59-into-12-70 | 3, 4, 5, 6, 7 | **red**, amber ×4 | 12:59 |
| jump/12-69-into-12-99 | 6, 7, 8 | **red**, amber ×2 | 12:69 |
| jump/26-10-replaced-by-26-69 | 0, 1, 2, 3 | silent ×4 | **NO MATCH** |
| waw-fa/12-69-falamma-for-walamma | 0 | **red** | 12:69 |
| waw-fa/4-11-walammihi-for-falammihi | 40 | **red** | 4:11 |
| waw-fa/2-7-falahum-for-walahum | 9 | **red** | 2:7 |
| fraction/4-11-sudus-for-thuluth | 41 | amber | 4:11 |
| fraction/4-11-thuluth-for-sudus | 47 | amber | 4:11 |
| fraction/4-11-nisf-for-thulutha | 14 | **red** | 4:11 |
| fraction/4-12-thumun-for-rubu | 26 | **red** | 4:12 |
| pronoun/4-12-lahum-for-lahunna | 8 | **red** | 4:12 |
| pronoun/4-12-lakum-for-lahunna | 12 | silent | **NO MATCH** |

The pattern in one line: **a single wrong word between two right ones is
caught; anything else is not.** Every one of the six passes is an isolated
substitution. Every failure is either a word whose neighbour is also wrong, a
word that occurs again nearby, or a phrase that exists verbatim somewhere
else — and those three are the definition of the mutashābihāt.

---

## P1 — The echo suppressor cannot tell a repeat from a mutashabih slip

**Fails:** `fasila/4-17` (silent), `fraction/4-11-sudus-for-thuluth` (amber),
`fraction/4-11-thuluth-for-sudus` (amber).

**Cause.** [`src/core/quran.py:787`](src/core/quran.py#L787), inside
`_compare_words`:

```python
echoed = set(ref_norm[:j1]) | set(preceding or ())
```

Any heard word that appears anywhere in the previous `ECHO_LOOKBACK` (25)
reference words is declared a model echo, reported as *not heard*, and — if it
is the last word of the chunk — deleted outright by the trailing-pop at the end
of the same function. Said a sixth where the Quran says a third, and the page
says nothing.

The rule was written for a real defect: Whisper repeating a window tail
(23:7's `الْعَادُونَ` coming back at the head of the next window). But the test
it uses is *vocabulary*, not position, and **13.9% of all 77,432 Quran word
positions have their own word recurring within the previous 25**. Worse, the
overlap is not random — repetition at close range is exactly what produces the
slip, so the rule is at its most aggressive precisely where the reciter is
most likely to err. 22% of the 175 divine-name endings have a rival name
inside that window.

**Fix.** Make the test contiguity, not membership. A real echo is the model
re-emitting a *run* of words it has just produced, and that run sits at the
**head** of the chunk and matches the immediately preceding reference words in
order. A lone word in the middle of an otherwise-aligned chunk is not an echo,
whatever its vocabulary.

So: replace the `echoed` set with a check that the suspect token is part of a
run of ≥2 consecutive heard words matching the tail of `preceding` in order,
and only at the start of the chunk.

**Do not bloat.** The `echoed` set, the `preceding` parameter threaded through
`_build_match` → `_compare_words`, and `ECHO_LOOKBACK` all exist to serve this
one test. The contiguity check needs `preceding` too, so the plumbing stays;
the set construction and the `in echoed` branch are the lines that go. If the
new rule only ever looks at the head of the chunk, `ECHO_LOOKBACK` can shrink
to the longest run worth checking and the 25-word slice disappears.

**Must not break.** `tests/test_recitation_tracker.py:1420`
`test_a_stray_word_does_not_drag_the_pointer_into_the_next_ayah` is the 48:2/48:3
echo case and is the only guard on this rule. Run it before and after. The
23:7/23:8 case that the constant's comment describes has **no test at all** —
write one from the comment before touching the rule, or the fix is unfalsifiable.

**↯ What applying it changed.** Two corrections, both found by the run:

1. *Not the head — either end.* The 23:7 echo is a **tail**: the window's last
   words run back into text already produced. The rule is now a head overlap
   plus a tail run, and a repeat sandwiched between two correctly aligned
   stretches is not an echo at all — which is what
   `fraction/4-11-thuluth-for-sudus` is, since a hafiz saying فَلِأُمِّهِ الثُّلُثُ
   five words early reproduces an earlier phrase of the same ayah exactly.
2. *`ECHO_LOOKBACK` had to come down, 25 → 8.* Contiguity alone was not
   enough: closing 2:182 with 2:181's `سَمِيعٌ عَلِيمٌ` is a two-word tail run
   sitting sixteen words back, indistinguishable from a model echo by order
   alone. The bound that separates them is the mechanism — **a window can only
   repeat audio it contains.** `WINDOW_MS` is 4 s, five words at the corpus
   pace and eight at its fastest reciter, so anything further back was never
   in the same window. 25 was far enough back to reach the previous ayah's
   fasila, which is precisely the text a hafiz borrows.

   The 23:7 guard stays green at 8: its echo source is six words back.

The guard test for 23:7 was written first, as the plan said, and it earned
its place immediately — both corrections above were caught by it going red.

---

## P2 — The second of two adjacent wrong words can never be condemned

**Fails:** `fasila/2-209` (the control case — word 10 red, word 11 amber),
`jump/12-59` (1 red, 4 amber), `jump/12-69` (1 red, 2 amber). 11 of the 28
words are amber for this reason alone.

**Cause.** [`src/ui/recitation.py:804`](src/ui/recitation.py#L804),
`_neighbours_clear`: a wrong verdict is only painted when at least one
**immediate neighbour in the same ayah** was heard correctly.

Two consequences the rule did not intend:

1. Two wrong words side by side mutually disqualify each other. The second
   word of a divine-name pair has a wrong word on its left and, being the last
   word of the ayah, nothing at all on its right. **It is unreachable by
   construction** — and the fasila error is *by definition* two adjacent wrong
   words at the end of an ayah. That is why `fasila/2-209` fails: it is the
   control, with no echo and no relocation, and it still only half-reports.
2. A jump produces a run of wrong words, so only the first can ever be red.

The rule's own justification — "a wrong verdict between two words that were
themselves mis-heard is far more likely to be the alignment slipping" — is
about *isolated* noise. A coherent run of wrong words is the opposite of noise;
it is the strongest signal in the app.

**Fix.** Make the rule run-aware rather than word-aware: take the contiguous
run of wrong verdicts a word belongs to, and license the whole run if **any**
word in it has a clear neighbour. One understood word at either end of the run
is the evidence that the alignment did not slip.

**Do not bloat.** `_neighbours_clear` becomes one function that walks the run
outward; it does not need a second helper beside it. Nothing is deleted — this
is a rewrite of one method, not an addition.

**Must not break.** Both existing guards are in
`tests/test_recitation_tracker.py:713` `UntrustedRegionTests`:
`test_a_wrong_word_with_no_confident_neighbour_is_not_condemned` feeds three
wrong words with no clear neighbour anywhere, so the run rule still withholds
them — it must stay green. `test_a_wrong_word_beside_a_confident_one_is_still_condemned`
will newly redden a second word it does not assert about; check that is
intended before the change lands.

---

## P3 — The matcher prefers a perfect match elsewhere to an imperfect one here

Three symptoms, one idea behind them.

**3a. Backwards is free.** `fasila/2-182`: the reciter closes 2:182 with
2:181's ending. `إِنَّ اللَّهَ سَمِيعٌ عَلِيمٌ` exists verbatim at 2:181:9-12, so the
matcher relocates the pointer **16 words backwards**, scores all four words
correct, and reports nothing. [`src/core/quran.py:448`](src/core/quran.py#L448)
`_jump_is_paid_for` returns `True` for `drift <= 1`, and every backward drift
satisfies that: *"Backwards and level cost nothing: that is the reciter
carrying on, or going back over a line."* Going back over a line is real —
going back a full line to land exactly on a fasila you just borrowed is not.

**3b. Forwards, it is read as a skip.** `fasila/2-226`: the reciter closes
2:226 with 2:227's ending. Seven words forward, four-word anchor, `4 × 3 ≥ 7`,
so the gate pays for it. The last three words of 2:226 and the first three of
2:227 are gap-filled amber and the page moves on. The app has decided the
reciter skipped an ayah; he did not, he mixed up two fawāsil.

**3c. When nothing can pay, tracking returns nothing.** `pronoun/4-12-lakum`
and `jump/26-10`, both `NO MATCH`, all words silent. `_choose_anchor` can only
rank the blocks `difflib.get_matching_blocks()` gives it, and difflib returns a
single maximal non-crossing chain — so a longer run far away **suppresses the
shorter run at the pointer entirely**. Measured for the 4:12 case:

```
trans : ['فان', 'كان', 'لكم', 'ولد', 'فلكم']
difflib returns exactly one block:  ['فان','كان','لكم']  at drift +23
_jump_is_paid_for(3, 23) -> 23 > min(9, 20) -> refused, and there is no
next-best block to fall through to, so track() returns None.

Meanwhile ['فان','كان'] sits at drift -1, right where the reciter is,
and was never a candidate.
```

`_choose_anchor`'s docstring already promises the right behaviour — *"an
anchor that cannot pay for its jump is not used at all. The matcher falls
through to the next-best run instead of returning nothing… scoring them where
the reciter actually is, is what turns a slip into a red word rather than a
silent leap."* The intent is correct and unreachable, because there is usually
no next-best run.

**Fix.** Two changes in `_choose_anchor`, both small:

1. Charge backward drift on the same arithmetic as forward, with the allowance
   set to `TRACKING_LOOKBACK` — which is already defined as "the line being
   recited and the one before". Re-reading a line stays free; relocating
   further back has to be paid for.
2. Give the ranked loop a terminal candidate: an alignment at `context_pos`
   itself, size 0. Then "the reciter carried straight on from where he was" is
   always the last resort, and a chunk is never dropped for want of an anchor
   it could pay for.

(2) is what makes (1) safe — without it, refusing the backward jump turns a
silently-wrong answer into a silently-absent one, which is worse.

**Do not bloat.** (2) is one `return` after the loop, replacing the current
bare `return None`. Nothing new is needed in `track()` — `best_start` already
derives from the anchor. (1) is a branch inside `_jump_is_paid_for`, replacing
the `if drift <= 1: return True` shortcut with one that separates "level or one
word" from "further back than a line".

**The risk, and it is real.** A pointer fallback means tracking stops ever
returning `None`, and `TRACKING_MAX_MISSES` / `TRACKING_MAX_MISS_SECONDS` —
the only route back to discovery — count exactly those `None`s. A reciter who
genuinely turns the page would be scored as wrong at the old position forever.
**The fallback match must still register as a miss.** That is a design
decision, not a line of code: either a flag on `VerseMatch` that the tracker
reads before incrementing `_misses`, or the fallback returns the match and
`track()` signals the miss separately. Settle which before writing either.

**Must not break.** `tests/test_quran_index.py:230` `JumpMustBePaidForTests` is
the whole existing guard on this machinery, in particular
`test_a_skip_no_anchor_can_account_for_is_refused` (83:13 → 83:18) and
`test_the_mutashabih_slip_is_scored_where_it_was_said` (4:15 → 4:16), which
already asserts the principle P3 is trying to generalise. Also
`test_a_real_skip_is_still_believed` — a genuine 74:22 → 74:24 skip must not
become a pointer-fallback.

**↯ What applying it changed — fix (1) was wrong and is not in.**

Charging backward drift by distance was tried and reverted. It cannot work,
and the reason is worth keeping: **a line back and a borrowed fasila sit the
same sixteen words apart.** 2:182 borrowing 2:181's ending is a 4-word anchor
at −16; the 48:2 stray-word echo in `test_a_stray_word_does_not_drag_the_
pointer_into_the_next_ayah` is a 4-word anchor at −16. One is a mistake, one
is the reciter genuinely going back, and no threshold on distance separates
them. The symmetric charge broke that test, and refusing the jump only turned
a silently-wrong answer into a silently-absent one.

What does separate them is what the chunk does **here**:

```
2:182   said إِنَّ اللَّهَ سَمِيعٌ عَلِيمٌ   → 2 of 4 words land on the words due  → a mistake here
48:2    said اللَّهُ مَا تَقَدَّمَ مِنْ …     → 0 of 9 land                          → he really is back there
```

So the rule is *a reading here beats a better one elsewhere*: laid straight on
the next expected word with no alignment to flatter it,
`TRACKING_FALLBACK_MIN_MATCHES` words landing where they are due refuses the
relocation. It is symmetric, so it also closed **3b** — 2:226 closing with
2:227's ending lands `فَإِنَّ اللَّهَ` exactly where it is due — and
`_jump_is_paid_for` was left untouched, which is one fewer calibrated constant
disturbed. Fix (2), the pointer fallback, went in as planned.

**↯ And one bug in the harness, not the app.** `track()` takes the word last
*recited*, not the next one expected. Suite 1 was passing the first word of
the chunk, so every alignment sat one word along. The ordinary cases survived
it (the anchor rules allow a drift of one) and the fallback path did not —
`pronoun/4-12-lakum` read as a failure of the fix when it was a failure of the
test. `pointer_before()` now does the conversion.

---

## P4 — A jump is reported as a run of unrelated wrong words

**Fails:** all four jump cases, and by design —
`test_a_jump_is_reported_as_one_mistake_not_several` asserts a field that does
not exist yet.

`jump/12-59-into-12-70` produces five wrong words in a row. The reciter did not
get five words wrong. He got one thing wrong, and it has an address: *he left
12:59 and went to 12:70*. The app holds the correct position — the jump gate
working — computes the whole alignment, and throws the diagnosis away.

**Fix.** When a contiguous replace-run of ≥3 words lines up consecutively at
another position in the Quran, carry that position on the `VerseMatch` and show
one line for it. The search is already done: `_choose_anchor` enumerated every
occurrence of the run inside the window, and refused it — the refused
occurrence *is* the answer.

**Do not bloat.** One field on `VerseMatch`, set where `_choose_anchor`
already rejects a paid-for jump, and one line in the UI. If it needs a second
search pass over the whole Quran, the design is wrong; take it from the
candidate that was already rejected.

---

## Not a bug: `jump/83-15-replaced-by-83-18`

Reciting `كَلَّا إِنَّ كِتَابَ الْأَبْرَارِ لَفِي عِلِّيِّينَ` where 83:15 is due, the app
follows the reciter to 83:18 and gap-fills seventeen words.
[`src/config.py:136`](src/config.py#L136) shows `TRACKING_GAP_PER_ANCHOR_WORD`
was calibrated on **exactly this jump** and deliberately reads it as a genuine
skip: *"six consecutive words are not coincidence in any text."*

It is right, if the reciter meant to skip. From one window a skip and a
substitution are the same six words, and no threshold can separate them. The
case is marked `ambiguous=True`, excluded from the scoring tests, and kept for
the diagnosis test — because P4's output is the only thing that could ever tell
the reciter which of the two the app thinks happened.

---

## What is in, and what is left

| # | fix | where | cases closed |
|---|---|---|---|
| 1 | echo → contiguity at a window end, `ECHO_LOOKBACK` 25 → 8 | `_echoed_indices`, `ECHO_MIN_RUN` | 4:17, both 4:11 fractions |
| 2 | neighbour rule → run-aware | `_neighbours_clear` | 2:209, 12:59, 12:69 |
| 3 | a reading here beats a better one elsewhere | `track`, `_lines_up` | 2:182, 2:226 |
| 3 | pointer fallback when nothing can pay | `_carry_on`, `TRACKING_FALLBACK_MIN_MATCHES`, `VerseMatch.anchored` | 4:12-lakum |
| 4 | name the ayah he slid into | `_slid_into`, `JUMP_DIAGNOSIS_WORDS`, `_slide_note` | the jump diagnosis |

The pointer fallback carries the risk the plan flagged, and it is handled as
the plan required rather than waved through: a fallback match comes back
`anchored=False`, and `on_result` scores its words **and** counts a miss, so
`TRACKING_MAX_MISSES` / `TRACKING_MAX_MISS_SECONDS` still hand the position to
discovery. A reciter who has really turned the page is not followed at the old
one. `test_a_real_skip_is_still_believed` and
`test_a_skip_no_anchor_can_account_for_is_refused` are both still green.

### The two cases Suite 1 cannot settle

Both are real mistakes the app still does not report. They are marked
`beyond_one_window=True` — kept in the file, excluded from scoring, because
asserting them in a single-window text harness would be asserting the harness.

- **`jump/26-10-replaced-by-26-69`.** 26:9 and 26:68 are the same ayah
  verbatim, so memory carries on from the wrong one. Not one word of 26:69
  lands on a word of 26:10, so tracking correctly refuses to invent reds and
  hands the position to discovery — which needs the windows *after* this one.
  What the reciter should see is a jump report, and that path is Suite 2's.
- **`jump/83-15-replaced-by-83-18`.** Still not a bug: `config.py:136`
  calibrated `TRACKING_GAP_PER_ANCHOR_WORD` on exactly this jump and reads it
  as a genuine skip. From one window a skip and a substitution are the same
  six words; what tells them apart is whether he carries on into 83:19 or
  comes back.

### What the benchmark says about the trade

Three extra false alarms over twelve recordings, all of them in the P1/P2
steps; P3 and P4 measured identical. That is the expected direction — every
fix here widens what the app is willing to call wrong — and it is the number
to watch if any of this is tuned further. Coverage did not move (99.7%) and
both deliberate mistakes are still caught.

The far more useful number is the one Suite 1 added: **SILENT went 8 → 0.**
No mistake in the file is now met with nothing at all, which was the failure
neither the coverage nor the false-alarm rate could see.
