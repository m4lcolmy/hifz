"""Suite 1 — the mistakes a hafiz actually makes.

The premise, and the reason this is a separate suite: **the transcription is
assumed correct**. Every case here hands the matcher exactly what the reciter
said and asks one question — is the mistake named, at the word where it was
made? Nothing here measures Whisper. That is Suite 2's job, and the two must
not be mixed, because `src/config.py:295` established that the app's commonest
false alarm and the reciter's commonest mistake are the *same edit*: 190 و↔ف
swaps across the session logs, half of them producing a word that is itself
real Quran.

Which is why every case carries a twin. `test_the_correct_recitation_is_clean`
recites the same span correctly and demands silence. Without it, a suite of
"does it go red" tests is passed perfectly by an app that reddens everything.

The error classes are ranked by what the corpus says, not by intuition —
see ERROR-TAXONOMY.md for the counts behind each one.

A case is built from the Quran's own words, so the only Arabic typed by hand
is the substitution itself. Get an index wrong and
`test_every_case_substitutes_a_word_that_is_really_there` says so, rather than
the case quietly testing nothing.
"""

import sys
import unittest
from dataclasses import dataclass
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.core.arabic import normalize, split_words
from src.core.page_map import PageMap
from src.core.quran import QuranIndex
from src.ui.recitation import RecitationTracker
from test_recitation_tracker import DummyMushafView, settle

INDEX = QuranIndex()
PAGE_MAP = PageMap()


def words(surah: int, ayah: int) -> list[str]:
    """The ayah as the Mushaf counts it — the same split the index uses."""
    verse = INDEX._surahs[surah - 1]["verses"][ayah - 1]
    return split_words(verse["text"])


def span(surah: int, ayah: int, lo: int, hi: int) -> tuple[str, ...]:
    return tuple(words(surah, ayah)[lo:hi])


def pointer_before(surah: int, ayah: int, index: int) -> tuple[int, int, int]:
    """Where the tracker sits when `index` is the next word due.

    Both `set_position` and `track` take the word last *recited*, not the one
    expected next — so a chunk opening an ayah is recited with the pointer on
    the last word of the ayah before. Getting this backwards moves every
    alignment one word along, which the ordinary cases survive (the anchor
    rules allow a drift of one) and the fallback path does not.
    """
    pos = INDEX._pos_map[(surah, ayah, index)]
    _, _, prev_surah, prev_ayah, prev_word = INDEX._flat[pos - 1]
    return prev_surah, prev_ayah, prev_word


@dataclass(frozen=True)
class Case:
    """One mistake, and the correct recitation of the same span.

    `said` is word-for-word what came out of the reciter's mouth. `wrong_at`
    are reference word indices inside (surah, ayah) that must end up red —
    every one of them, and nothing else.
    """
    id: str
    kind: str
    surah: int
    ayah: int
    start: int
    said: tuple[str, ...]
    wrong_at: tuple[int, ...]
    why: str = ""
    #: (surah, ayah) the recited words really belong to, for a jump.
    into: tuple[int, int] | None = None
    #: Cases one window cannot settle, for two different reasons — see the
    #: `why` of each. They are kept, because they are mistakes a hafiz makes
    #: and the app does not report, and excluded from the scoring tests,
    #: because asserting them here would assert the harness rather than the
    #: app. Suite 2's audio path is where they belong.
    beyond_one_window: bool = False

    @property
    def correct(self) -> tuple[str, ...]:
        """What the page says at this position — the twin."""
        return span(self.surah, self.ayah, self.start,
                    self.start + len(self.said))


# ═══════════════════════════════════════════════════════════════════════
# 1.1  Fasila — swapping the divine names that close an ayah
#
# 175 ayahs (2.8%) end in a pair of divine names; 51% of all ayahs end in a
# two-word sequence shared with another ayah. `وكان الله` alone is followed by
# nine different endings, `إن الله` by thirteen. The fasila is the least
# distinctive part of the text and the last thing said before a pause.
# ═══════════════════════════════════════════════════════════════════════

FASILA = (
    Case("fasila/2-182-takes-2-181s-ending", "fasila", 2, 182, 12,
         span(2, 182, 12, 14) + ("سَمِيعٌ", "عَلِيمٌ"), (14, 15),
         "2:181 ends سَمِيعٌ عَلِيمٌ one ayah back, after the same إِنَّ اللَّهَ"),
    Case("fasila/2-226-takes-2-227s-ending", "fasila", 2, 226, 9,
         span(2, 226, 9, 11) + ("سَمِيعٌ", "عَلِيمٌ"), (11, 12),
         "2:226 and 2:227 both run فَإِنَّ اللَّهَ and end differently"),
    Case("fasila/4-17-carries-over-rahiman", "fasila", 4, 17, 15,
         span(4, 17, 15, 19) + ("رَحِيمًا",), (19,),
         "4:16 ends تَوَّابًا رَحِيمًا sixteen words back; only the second "
         "name is wrong, which is the commonest form of this slip"),
    Case("fasila/2-209-no-rival-nearby", "fasila", 2, 209, 8,
         span(2, 209, 8, 10) + ("غَفُورٌ", "رَّحِيمٌ"), (10, 11),
         "the control: 2:209 ends عَزِيزٌ حَكِيمٌ and no rival divine name "
         "sits within ECHO_LOOKBACK, so nothing can suppress the verdict"),
)

# ═══════════════════════════════════════════════════════════════════════
# 1.2  Sliding into a similar verse
#
# 280 ayahs are word-for-word identical to another ayah; 417 share a four-word
# opening and then fork. The reciter says a phrase that really does occur in
# both places — so the only thing that can tell them apart is which one is
# nearer to where he already was.
# ═══════════════════════════════════════════════════════════════════════

JUMP = (
    Case("jump/12-59-into-12-70", "jump", 12, 59, 0,
         span(12, 59, 0, 3) + span(12, 70, 3, 8), (3, 4, 5, 6, 7),
         "وَلَمَّا جَهَّزَهُم بِجَهَازِهِمْ opens both; 12:70 continues جَعَلَ السِّقَايَةَ",
         into=(12, 70)),
    Case("jump/12-69-into-12-99", "jump", 12, 69, 0,
         span(12, 69, 0, 6) + span(12, 99, 6, 9), (6, 7, 8),
         "six identical words, and the fork is a single pronoun",
         into=(12, 99)),
    Case("jump/26-10-replaced-by-26-69", "jump", 26, 10, 0,
         span(26, 69, 0, 4), (0, 1, 2, 3),
         "26:9 and 26:68 are the same ayah verbatim, so memory carries on "
         "from the wrong one of them. Not one word of 26:69 lands on a word "
         "of 26:10, so tracking rightly refuses to paint reds here and hands "
         "the position to discovery — which needs the windows after this one",
         into=(26, 69), beyond_one_window=True),
    Case("jump/83-15-replaced-by-83-18", "jump", 83, 15, 0,
         span(83, 18, 0, 6), (1, 2, 3, 4, 5),
         "five consecutive ayahs open كَلَّا. TRACKING_GAP_PER_ANCHOR_WORD was "
         "calibrated on exactly this jump and reads it as a genuine skip "
         "(18 >= 16) — which it is, if the reciter meant to skip. From one "
         "window the two are the same six words; what tells them apart is "
         "whether he carries on into 83:19 or comes back",
         into=(83, 18), beyond_one_window=True),
)

# ═══════════════════════════════════════════════════════════════════════
# 1.3  و / ف at the head of a word
#
# 367 distinct words exist in both forms, over 7,214 occurrences, in 63.7% of
# ayahs. This is also Whisper's single commonest letter confusion, which is
# why the twin assertion matters more here than anywhere else.
# ═══════════════════════════════════════════════════════════════════════

WAW_FA = (
    Case("waw-fa/12-69-falamma-for-walamma", "waw-fa", 12, 69, 0,
         ("فَلَمَّا",) + span(12, 69, 1, 6), (0,),
         "12:99 really does open فَلَمَّا over the same six words — the letter "
         "and the jump are one act"),
    Case("waw-fa/4-11-walammihi-for-falammihi", "waw-fa", 4, 11, 38,
         span(4, 11, 38, 40) + ("وَلِأُمِّهِ",) + span(4, 11, 41, 43), (40,),
         "the case that named this class: فلأمه الثلث in An-Nisa"),
    Case("waw-fa/2-7-falahum-for-walahum", "waw-fa", 2, 7, 6,
         span(2, 7, 6, 9) + ("فَلَهُمْ",) + span(2, 7, 10, 12), (9,),
         "one of the two deliberate mistakes the benchmark already carries"),
)

# ═══════════════════════════════════════════════════════════════════════
# 1.4  The inheritance amounts
#
# Not a class of its own — the densest concentration of the three above.
# 4:12 has six repeated 3-grams over 88 words, the highest in the Quran, and
# the fractions are interchangeable words inside identical frames.
# ═══════════════════════════════════════════════════════════════════════

FRACTION = (
    Case("fraction/4-11-sudus-for-thuluth", "fraction", 4, 11, 38,
         span(4, 11, 38, 41) + ("السُّدُسُ",) + span(4, 11, 42, 44), (41,),
         "السُّدُسُ is twelve words back at 4:11:26 — a sixth said where the "
         "Quran says a third"),
    Case("fraction/4-11-thuluth-for-sudus", "fraction", 4, 11, 44,
         span(4, 11, 44, 47) + ("الثُّلُثُ",) + span(4, 11, 48, 50), (47,),
         "the same swap in the other direction, six words later"),
    Case("fraction/4-11-nisf-for-thulutha", "fraction", 4, 11, 13,
         span(4, 11, 13, 14) + ("النِّصْفُ",) + span(4, 11, 15, 19), (14,),
         "النِّصْفُ is ahead at 4:11:21, not behind — the contrast case"),
    Case("fraction/4-12-thumun-for-rubu", "fraction", 4, 12, 25,
         span(4, 12, 25, 26) + ("الثُّمُنُ",) + span(4, 12, 27, 31), (26,),
         "الثُّمُنُ is ahead at 4:12:39; a quarter and an eighth in the same "
         "frame one ayah apart"),
)

# ═══════════════════════════════════════════════════════════════════════
# 1.5  The pronoun suffix that carries the ruling
#
# 302 of the logged wrong verdicts (2.6%) are a matching stem with a different
# suffix. Invisible to a reader; changes who inherits.
# ═══════════════════════════════════════════════════════════════════════

PRONOUN = (
    Case("pronoun/4-12-lahum-for-lahunna", "pronoun", 4, 12, 5,
         span(4, 12, 5, 8) + ("لَّهُمْ",) + span(4, 12, 9, 11), (8,),
         "masculine for feminine in the clause that sets the husband's share"),
    Case("pronoun/4-12-lakum-for-lahunna", "pronoun", 4, 12, 10,
         span(4, 12, 10, 12) + ("لَكُمْ",) + span(4, 12, 13, 15), (12,),
         "لَكُمْ occurs twenty words back at 4:11:61"),
)

SETTLED_JUMPS = tuple(c for c in JUMP if not c.beyond_one_window)
CASES = tuple(c for c in FASILA + JUMP + WAW_FA + FRACTION + PRONOUN
              if not c.beyond_one_window)


# ═══════════════════════════════════════════════════════════════════════
# The harness
# ═══════════════════════════════════════════════════════════════════════

def page_after(case: Case, said: tuple[str, ...]) -> dict:
    """Recite `said` at the case's position and return what the page shows.

    One window, then stop. That is the weakest evidence the app ever works
    from — the reciter pausing at the end of a phrase — and it is what
    `finalize()` exists to handle, so a verdict withheld at a window edge is
    still committed. Feeding more windows would only add looks, and more
    looks can only make a red *less* likely, never more; so a mistake this
    harness misses is a mistake the live app misses too.
    """
    mushaf = DummyMushafView()
    tracker = RecitationTracker(mushaf, PAGE_MAP, strictness="strict")
    pointer = pointer_before(case.surah, case.ayah, case.start)
    tracker.set_position(*pointer)

    text = " ".join(said)
    tracker.on_result({
        "text": text,
        "match": INDEX.track(text, *pointer),
        "mode": "tracking",
        "attempted": True,
    })
    settle(tracker)
    tracker.finalize()
    return mushaf.final()


def reds(page: dict, surah: int, ayah: int) -> set[int]:
    """Word indices painted red inside one ayah."""
    return {w for (s, a, w), status in page.items()
            if s == surah and a == ayah and status is False}


def verdict_for(case: Case, page: dict, index: int) -> str:
    """How the page answered for one reference word.

    The three outcomes ERROR-TAXONOMY.md asks to be counted separately —
    an absent word is not the same failure as an amber one, and neither is
    the same failure as a red in the wrong place.
    """
    key = (case.surah, case.ayah, index)
    if key not in page:
        return "silent"          # never shown, never judged
    if page[key] is None:
        return "amber"           # reached, verdict withheld
    return "red" if page[key] is False else "green"


class CaseFixtureTests(unittest.TestCase):
    """The cases themselves, before they are allowed to test anything."""

    def test_every_case_substitutes_a_word_that_is_really_there(self):
        """A wrong index makes a case that quietly tests nothing: `said` would
        equal `correct`, both assertions would pass, and the suite would grow
        a hole rather than a failure."""
        for c in CASES:
            with self.subTest(case=c.id):
                self.assertEqual(len(c.said), len(c.correct),
                                 "the span runs off the end of the ayah")
                self.assertNotEqual(c.said, c.correct,
                                    "this case recites the ayah correctly")

    def test_wrong_at_names_exactly_the_words_that_differ(self):
        """The expectation has to be derived from the substitution, not
        typed beside it, or the suite drifts from what it recites."""
        for c in CASES:
            with self.subTest(case=c.id):
                differ = {
                    c.start + i for i, (said, ref)
                    in enumerate(zip(c.said, c.correct))
                    if normalize(said) != normalize(ref)
                }
                self.assertEqual(differ, set(c.wrong_at))

    def test_the_classes_are_all_represented(self):
        kinds = {c.kind for c in CASES}
        self.assertEqual(
            kinds, {"fasila", "jump", "waw-fa", "fraction", "pronoun"})


class CorrectRecitationTests(unittest.TestCase):
    """The twin. Half of this suite, and the half that cannot be faked."""

    def test_the_correct_recitation_is_clean(self):
        """Recite the same span correctly and nothing may go red.

        Without this every test below is passed by an app that reddens the
        whole page — and given §0, an app that reddens every فَلَهُمْ would
        score full marks on the و/ف class while being useless.
        """
        for c in CASES:
            with self.subTest(case=c.id):
                page = page_after(c, c.correct)
                self.assertEqual(
                    reds(page, c.surah, c.ayah), set(),
                    f"{c.id}: correct recitation painted red",
                )


class MistakeIsReportedTests(unittest.TestCase):
    """Does the app name the mistake at all?"""

    def test_every_mistake_is_reported(self):
        for c in CASES:
            with self.subTest(case=c.id):
                page = page_after(c, c.said)
                got = {i: verdict_for(c, page, i) for i in c.wrong_at}
                self.assertEqual(
                    set(got.values()), {"red"},
                    f"{c.id} ({c.why}): {got}",
                )

    def test_no_mistake_is_silent(self):
        """The failure worth separating out: not amber, not red elsewhere —
        absent. The word was recited wrongly and the page says nothing about
        it, which is indistinguishable from reciting it correctly.

        This is the number ERROR-TAXONOMY.md calls SILENT, and nothing else
        in the repo produces it: coverage and the false-alarm rate both score
        the page as it is left, and a word that was never scored costs
        neither of them anything.
        """
        silent = []
        for c in CASES:
            page = page_after(c, c.said)
            for i in c.wrong_at:
                if verdict_for(c, page, i) == "silent":
                    silent.append(f"{c.id}:{i}")
        self.assertEqual(silent, [], f"{len(silent)} wrong words never judged")


class MistakeIsReportedWhereItWasMadeTests(unittest.TestCase):
    """Naming the wrong word is its own failure — the README's opening claim
    is that a mistake is marked *where you said it*, because the word a
    reciter gets wrong is usually one that occurs again a line or two down."""

    def test_no_correctly_recited_word_is_painted_red(self):
        for c in CASES:
            with self.subTest(case=c.id):
                page = page_after(c, c.said)
                self.assertEqual(
                    reds(page, c.surah, c.ayah) - set(c.wrong_at), set(),
                    f"{c.id}: red on a word the reciter got right",
                )


class JumpDiagnosisTests(unittest.TestCase):
    """A jump is one mistake with an address, not a run of wrong words.

    Three separate things can go wrong and they need three separate fixes, so
    they get three separate assertions rather than one that fails for any of
    them.

    One caveat this harness cannot cover: where tracking returns nothing, the
    live app keeps going, counts misses, and falls back to discovery — which
    lands it in the ayah the reciter jumped to and moves the page there.
    These tests see only the first window, so what they prove about that case
    is the narrower claim that the window itself produces silence.
    """

    def test_the_reciter_is_not_followed_into_the_similar_verse(self):
        """The words genuinely occur in the other ayah, so the aligner would
        rather go there than call it a mistake. Tier K's jump gate exists to
        refuse that, and where it does not, the pointer leaves with him."""
        for c in SETTLED_JUMPS:
            with self.subTest(case=c.id):
                match = INDEX.track(" ".join(c.said),
                                    *pointer_before(c.surah, c.ayah, c.start))
                if match is None:
                    continue        # a different failure — the test below
                self.assertEqual(
                    (match.surah_id, match.ayah_id), (c.surah, c.ayah),
                    f"{c.id}: followed the reciter into the similar verse",
                )

    def test_the_position_is_not_simply_lost(self):
        """Refusing the jump and returning nothing are not the same answer.
        The words were recited either way, and scoring them where the reciter
        actually is, is what turns a slip into a red word rather than a
        silent leap — `_choose_anchor` says so in its own docstring."""
        for c in SETTLED_JUMPS:
            with self.subTest(case=c.id):
                self.assertIsNotNone(
                    INDEX.track(" ".join(c.said),
                                *pointer_before(c.surah, c.ayah, c.start)),
                    f"{c.id}: tracking gave up rather than place the words",
                )

    def test_a_jump_is_named(self):
        """The reciter did not get five words wrong. He went to 12:70.

        A run of reds is the app knowing something it does not say: those
        words sit consecutively in one specific ayah, and naming it is the
        difference between "five mistakes" and one a hafiz can go and fix.
        """
        for c in SETTLED_JUMPS:
            with self.subTest(case=c.id):
                match = INDEX.track(" ".join(c.said),
                                    *pointer_before(c.surah, c.ayah, c.start))
                self.assertEqual(match.slid_into, c.into,
                                 f"{c.id}: {len(c.wrong_at)} reds, no address")

    def test_an_ordinary_mistake_is_not_called_a_jump(self):
        """The other half: a wrong word belongs nowhere in particular, and
        saying "you slid into 4:12" over a single mis-said fraction would be
        worse than saying nothing."""
        for c in CASES:
            if c.kind == "jump":
                continue
            with self.subTest(case=c.id):
                match = INDEX.track(" ".join(c.said),
                                    *pointer_before(c.surah, c.ayah, c.start))
                self.assertIsNone(match.slid_into,
                                  f"{c.id}: an ordinary mistake read as a jump")


if __name__ == "__main__":
    unittest.main()
