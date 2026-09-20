import unittest

from src.core.arabic import normalize, split_words
from src.config import ECHO_LOOKBACK
from src.core.quran import QuranIndex


class QuranIndexTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = QuranIndex()

    # ── Discovery ──────────────────────────────────────────────────────

    def test_discovery_finds_short_unique_ayah(self):
        """Three-word ayahs must be discoverable — they used to be rejected."""
        match = self.index.discover("مالك يوم الدين")
        self.assertIsNotNone(match)
        self.assertEqual((match.surah_id, match.ayah_id), (1, 4))

    def test_discovery_finds_two_word_unique_ayah(self):
        match = self.index.discover("الله الصمد")
        self.assertIsNotNone(match)
        self.assertEqual((match.surah_id, match.ayah_id), (112, 2))

    def test_discovery_rejects_ambiguous_phrase(self):
        """A phrase occurring more than once must not pin a position."""
        self.assertIsNone(self.index.discover("بسم الله الرحمن الرحيم"))
        self.assertIsNone(self.index.discover("قال الله"))

    # ── Tracking ───────────────────────────────────────────────────────

    def test_partial_recitation_does_not_mark_next_word_missed(self):
        """Stopping mid-ayah must not score the words not yet recited."""
        # Context: end of 1:1 (bismillah, 4 words) → next expected word is 1:2:0
        match = self.index.track("الْحَمْدُ لِلَّهِ", 1, 1, 3)
        self.assertIsNotNone(match)
        self.assertEqual((match.surah_id, match.ayah_id, match.start_offset), (1, 2, 0))
        # Exactly the two recited words — the rest of the ayah is not scored
        self.assertEqual(len(match.words), 2)
        self.assertTrue(all(w.is_correct for w in match.words))
        self.assertTrue(all(w.recited and w.reference for w in match.words))

    def test_repeated_words_keep_real_start_offset(self):
        """'الرحمن الرحيم' repeats all over the Quran; context must decide."""
        match = self.index.track("الرَّحْمَٰنِ الرَّحِيمِ", 1, 2, 3)
        self.assertIsNotNone(match)
        self.assertEqual((match.surah_id, match.ayah_id, match.start_offset), (1, 3, 0))

    def test_skipped_words_are_reported_as_gap_filled(self):
        """Jumping forward must keep tracking and flag the skipped words."""
        # Context at start of 1:2, reciter jumps to 1:5
        match = self.index.track("اياك نعبد واياك نستعين", 1, 2, 0)
        self.assertIsNotNone(match)
        self.assertEqual((match.surah_id, match.ayah_id), (1, 5))
        gaps = [w for w in match.words if w.is_gap_filled]
        self.assertGreaterEqual(len(gaps), 3)
        # Gap words are reference-only — nothing was recited for them
        self.assertTrue(all(w.reference and not w.recited for w in gaps))

    # ── Word alignment ─────────────────────────────────────────────────

    def test_split_words_drops_waqf_marks(self):
        """Standalone pause marks are not words on the Mushaf page."""
        words = split_words("ذَٰلِكَ الْكِتَابُ لَا رَيْبَ ۛ فِيهِ ۛ هُدًى")
        self.assertEqual(len(words), 6)

    def test_split_words_joins_vocative(self):
        """يَا is written joined in Uthmani script, so it is one word."""
        words = split_words("يَا أَيُّهَا النَّاسُ")
        self.assertEqual(len(words), 2)

    def test_word_index_matches_qcf_positions(self):
        """Index word_idx + 1 must equal the QCF word position it highlights."""
        # 2:21 — "يَا أَيُّهَا النَّاسُ اعْبُدُوا ..." has 11 words on the page
        count = sum(1 for key in self.index._pos_map if key[0] == 2 and key[1] == 21)
        self.assertEqual(count, 11)

    # ── Normalization ──────────────────────────────────────────────────

    def test_normalize_keeps_real_letters(self):
        self.assertEqual(normalize("ذَلِكَ"), normalize("ذَٰلِكَ"))
        self.assertEqual(normalize("هَذَا"), normalize("هَٰذَا"))
        self.assertEqual(normalize("الْعَالَمِينَ"), "العالمين")


class OrthographyTests(unittest.TestCase):
    """Spelling differences that are not recitation mistakes."""

    @staticmethod
    def same(a: str, b: str) -> bool:
        return QuranIndex._to_imlai(a) == QuranIndex._to_imlai(b)

    def test_hamza_seat_is_not_a_mistake(self):
        """Whisper places the hamza seat unreliably."""
        self.assertTrue(self.same("إُولَئِكَ", "أُولَٰئِكَ"))

    def test_doubled_alef_is_not_a_mistake(self):
        """أَأَنذَرْتَهُمْ and أَنذَرْتَهُمْ are the same word."""
        self.assertTrue(self.same("أَنْذَرْتَهُمْ", "أَأَنذَرْتَهُمْ"))
        # The alignment layer must agree, or the two never get paired up
        self.assertEqual(normalize("أَنْذَرْتَهُمْ"), normalize("أَأَنذَرْتَهُمْ"))

    def test_final_vowel_is_waqf_not_a_mistake(self):
        """Stopping on a word drops its case ending — correct tajweed."""
        self.assertTrue(self.same("يَوْمِ", "يَوْمَ"))
        self.assertTrue(self.same("عَلَيْهِمَ", "عَلَيْهِمْ"))

    def test_tanween_is_waqf_too(self):
        """Tanween was kept on the grounds that it is a letter's worth of
        sound rather than a vowel mark. True mid-phrase; not true at a stop,
        which is where it matters — دَيْنٍ stopped on is pronounced دَيْنْ.

        The old rule forgave a case ending written as a short vowel and
        charged the same case ending written as tanween. 4:12 ends three of
        its clauses on أَوْ دَيْنٍ, every one of them a natural stop, and all
        three were painted red in
        logs/hifz-20260920-133028.log for correct recitation.
        """
        self.assertTrue(self.same("دَيْنْ", "دَيْنٍ"))
        self.assertTrue(self.same("دَيْنِ", "دَيْنٍ"))

    def test_what_forgiving_tanween_costs_and_what_it_does_not(self):
        """Stated rather than discovered later — and it is narrower than the
        rule it replaced assumed.

        Only the two letterless tanween are given away: `عَلِيمٌ` and `عَلِيمٍ`
        now read alike, so a nominative recited as a genitive is not reported.
        The accusative is not, because it is written with an alef — a letter,
        which survives every rule here. So `عَلِيمًا` for `عَلِيمٌ`, the ending
        swap a hafiz actually makes between `وَكَانَ اللَّهُ عَلِيمًا حَكِيمًا` and
        `وَاللَّهُ عَلِيمٌ حَكِيمٌ`, is still caught.

        And letters still decide everything else: حَكِيمٌ for حَلِيمٌ is one
        letter and is reported, which is what this session was testing.
        """
        self.assertTrue(self.same("عَلِيمٌ", "عَلِيمٍ"))     # given away
        self.assertFalse(self.same("عَلِيمًا", "عَلِيمٌ"))   # kept: the alef
        self.assertFalse(self.same("حَكِيمٌ", "حَلِيمٌ"))    # kept: a letter

    def test_shadda_does_not_block_the_sequence_rules(self):
        """78:35 is spelled لَّا — lam, fathah, SHADDA, alef.

        The shadda sits between the fathah and the alef, so a rule looking
        for "fathah followed by alef" never fired while it was still there.
        Shadda is discarded either way, so it has to go first. 28% of Quran
        words carry one, so the ordering matters everywhere.
        """
        self.assertTrue(self.same("لَا", "لَّا"))

    def test_every_shadda_word_matches_its_plain_spelling(self):
        """Whisper usually omits the shadda; that must never be a mistake."""
        index = QuranIndex()
        shadda = "\u0651"
        bad = [
            w for _, w, *_ in index._flat
            if shadda in w
            and QuranIndex._to_imlai(w.replace(shadda, "")) != QuranIndex._to_imlai(w)
        ]
        self.assertEqual(bad, [], f"{len(bad)} words fail without their shadda")

    def test_real_substitutions_are_still_mistakes(self):
        """The tolerances above must not swallow an actual wrong word."""
        self.assertFalse(self.same("فَلَهُمْ", "وَلَهُمْ"))    # و → ف
        self.assertFalse(self.same("أَظِيمٍ", "عَظِيمٍ"))      # ع → أ
        self.assertFalse(self.same("غِشَابَةٌ", "غِشَاوَةٌ"))   # و → ب
        self.assertFalse(self.same("أَلِيمٌ", "عَظِيمٌ"))


class TrackingAnchorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = QuranIndex()

    def test_anchors_on_longest_run_not_first_word(self):
        """83:14 and 83:18 both open with كَلَّا.

        Anchoring on the first matching word let that one shared word drag
        the whole alignment onto the wrong ayah, so every following word was
        compared against the wrong reference and painted red.
        """
        match = self.index.track("كلا ان كتاب الابرار لفي عليين", 83, 15, 0)
        self.assertIsNotNone(match)
        self.assertEqual((match.surah_id, match.ayah_id), (83, 18))

    def test_out_of_reach_match_is_refused_not_guessed(self):
        """When the real ayah is beyond the window, refuse rather than
        anchor on a shared opening word and mis-align everything after it."""
        self.assertIsNone(
            self.index.track("كلا ان كتاب الابرار لفي عليين", 83, 14, 0)
        )


class WrongWordNotASkipTests(unittest.TestCase):
    """A wrong word that exists further on must not be read as a skip.

    The aligner will walk past any number of reference words to reach one
    that matches. In ordinary prose that is right. In the Quran, where a
    small vocabulary repeats, the word a reciter gets wrong is very often a
    word that occurs again a line or two down — so the aligner would rather
    jump to it than call it a mistake, and takes the pointer with it.
    """

    @classmethod
    def setUpClass(cls):
        cls.index = QuranIndex()

    def test_a_word_from_the_next_ayah_is_charged_where_it_was_said(self):
        """74:22 ثُمَّ عَبَسَ وَبَسَرَ, 74:23 ثُمَّ أَدْبَرَ وَاسْتَكْبَرَ.

        Reciting "ثم عبس واستكبر" used to step over وَبَسَرَ, ثُمَّ and أَدْبَرَ
        to land on وَاسْتَكْبَرَ: the one real mistake scored correct, three
        untouched words scored as skipped, and the pointer left an ayah ahead
        of the reciter, where nothing they said next could match.
        """
        match = self.index.track("ثُمَّ عَبَسَ وَاسْتَكْبَرَ", 74, 21, 1)
        self.assertIsNotNone(match)
        heard = [w for w in match.words if w.recited]
        self.assertEqual(len(heard), 3, "three words were recited")

        last = heard[-1]
        self.assertEqual((last.surah_id, last.ayah_id, last.reference_index),
                         (74, 22, 2),
                         "the pointer jumped to the next ayah")
        self.assertEqual(last.reference, "وَبَسَرَ")
        self.assertFalse(last.is_correct, "the mistake was scored correct")

        self.assertNotIn(
            (74, 23), {(w.surah_id, w.ayah_id) for w in match.words},
            "74:23 was dragged in by a word recited in 74:22")

    def test_the_same_phrase_recited_correctly_is_still_correct(self):
        match = self.index.track("ثُمَّ عَبَسَ وَبَسَرَ", 74, 21, 1)
        self.assertIsNotNone(match)
        self.assertTrue(all(w.is_correct for w in match.words if w.recited))
        self.assertEqual([w.reference_index for w in match.words], [0, 1, 2])

    def test_a_real_skip_is_still_believed(self):
        """Jumping 74:22 -> 74:24 and reciting on must not be rewritten as
        three mistakes. The evidence is the resumption: several reference
        words in a row line up after the gap, which coincidence does not do.
        """
        match = self.index.track(
            "ثُمَّ عَبَسَ وَبَسَرَ فَقَالَ إِنْ هَٰذَا إِلَّا سِحْرٌ", 74, 22, 0)
        self.assertIsNotNone(match)
        scored = {(w.ayah_id, w.reference_index): w for w in match.words
                  if w.recited}
        self.assertIn((24, 0), scored,
                      "the reciter's resumption in 74:24 was not followed")
        self.assertTrue(scored[(24, 0)].is_correct)

    def test_dropping_a_single_word_is_still_a_skip(self):
        """A run of one skipped word is always believed — dropping a word is
        the commonest thing a reciter does, and the alignment barely moves."""
        # 1:2 الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ, with رَبِّ left out.
        match = self.index.track("الْحَمْدُ لِلَّهِ الْعَالَمِينَ", 1, 1, 3)
        self.assertIsNotNone(match)
        last = [w for w in match.words if w.recited][-1]
        self.assertEqual(last.reference, "الْعَالَمِينَ")
        self.assertTrue(last.is_correct)


class JumpMustBePaidForTests(unittest.TestCase):
    """A forward jump is a claim that the reciter left one place and arrived
    at another, and it has to be paid for in the same coin a skipped run is:
    reference words that line up consecutively.

    Both cases below are taken from session logs, not invented. Both moved
    the pointer past where the reciter was, uncovered words he had not yet
    recited and tinted them skipped, and then matched nothing he said until
    the miss timer gave up and fell back to discovery.
    """

    @classmethod
    def setUpClass(cls):
        cls.index = QuranIndex()

    def test_one_repeated_word_cannot_move_the_pointer(self):
        """logs/hifz-20260920-105448.log at 175.9s, the last line of page 80.

        4:19 says أَن twice — إِلَّا أَن يَأْتِينَ at word 17 and فَعَسَىٰ أَن
        تَكْرَهُوا at word 26. Reciting the first, that single word carried the
        position to the second: four words gap-filled, 4:19:25 reported
        missed, and twenty-one failed matches after it.
        """
        match = self.index.track("إِلَّا أَنْ يَأْتِينَ", 4, 19, 20)
        self.assertIsNotNone(match, "the words were recited and must be scored")
        self.assertEqual(match.start_offset, 16,
                         "anchored on the far أَن instead of the near one")
        self.assertFalse([w for w in match.words if w.is_gap_filled],
                         "nothing was skipped — the reciter had not moved")

    def test_a_noisy_overlap_does_not_anchor_on_a_lone_word_ahead(self):
        # The five-mistake 4:12 recording, 43.77s: this window still contains
        # 4:12:58 أَوْ and :60 فَلِكُلِّ. Choosing :67 مِنْ instead moves the
        # pointer six words ahead; the next window takes it to :79, and the
        # rest of the ayah turns red before it has even been recited.
        match = self.index.track(
            "أَوْ أَخُمْ أَوْ أُخْتُمْ فَلِكُلِّ وَاهِدٍ مِنْ مَسْكُونٍ", 4, 12, 62)
        self.assertIsNotNone(match)
        placed = {w.reference_index: w for w in match.words if w.is_correct}
        self.assertIn(60, placed)
        self.assertLessEqual(max(w.reference_index for w in match.words
                                 if w.recited and w.reference_index is not None), 63)

    def test_a_common_phrase_further_on_cannot_take_the_position(self):
        """logs/hifz-20260920-105210.log at 45.5s, recorded in
        logs/session-20260920-105359/.

        Reciting 4:15's ...أَوْ يَجْعَلَ اللَّهُ, the model returned
        أَيِّجْ عَلَى اللَّهِ. عَلَى اللَّهِ is also 4:17:2-3, so two words
        fourteen ahead took the pointer into the ayah after next, gap-filling
        everything between.
        """
        match = self.index.track(
            "حَتَّى يَتَوَفَّىهُنَّ الْمَوْتَ أَيِّجْ عَلَى اللَّهِ", 4, 15, 19)
        if match is not None:
            self.assertEqual(match.ayah_id, 15,
                             "two coincidental words moved the position")

    def test_the_mutashabih_slip_is_scored_where_it_was_said(self):
        """Reciting 4:15 and sliding into 4:16 — فَإِن تَابَا وَأَصْلَحَا in
        place of لَهُنَّ سَبِيلًا — is the mistake this app most needs to catch.
        It must read as a wrong word where the reciter was, not as a jump to
        where the words belong.
        """
        match = self.index.track(
            "أَوْ يَجْعَلَ اللَّهُ فَإِن تَابَا وَأَصْلَحَا", 4, 15, 17)
        self.assertIsNotNone(match)
        self.assertEqual((match.surah_id, match.ayah_id, match.start_offset),
                         (4, 15, 17))

    def test_a_skip_no_anchor_can_account_for_is_refused(self):
        """83:13 straight to 83:18 is twenty-five words. Past TRACKING_MAX_GAP
        that is not a skip but a different position, and discovery — which
        checks that a phrase is unique before believing it — is the only thing
        entitled to say so. The old code moved there silently and, because the
        gap was too big to fill, reported nothing skipped at all.

        What happens instead is that the words are scored where the reciter
        was, the chunks that follow match nothing, and the miss timer hands
        the position to discovery — which is the only route by which a jump
        of that size is allowed to happen.
        """
        match = self.index.track("كَلَّا إِنَّ كِتَابَ الْأَبْرَارِ", 83, 13, 6)
        self.assertNotEqual(getattr(match, "ayah_id", None), 18,
                            "twenty-five words were skipped without evidence")


class EchoedWordsTests(unittest.TestCase):
    """The rule ECHO_LOOKBACK serves: the model repeating itself.

    Windows overlap by nearly their whole length, so at a window tail the
    model re-emits text it has already produced. The constant's comment has
    described this case since it was written and nothing tested it, so the
    rule could be changed in either direction without anything noticing.
    """

    @classmethod
    def setUpClass(cls):
        cls.index = QuranIndex()

    def _compare(self, trans: str, surah: int, ayah: int, word_index: int):
        """Compare `trans` against the words *after* (surah, ayah, word_index).

        Goes through `_compare_words` rather than `track()` because that is
        where the rule lives: the anchor rules refuse this transcription
        before the comparison is ever reached, so a test through `track()`
        would assert the wrong guard and pass whatever the echo rule did.
        """
        pos = self.index._find_context_pos(surah, ayah, word_index)
        ref = [self.index._flat[i][1:] for i in range(pos, pos + 8)]
        preceding = [self.index._flat[i][0]
                     for i in range(max(0, pos - ECHO_LOOKBACK), pos)]
        return self.index._compare_words(split_words(trans), ref, preceding)

    def test_a_repeated_run_is_not_charged_against_what_comes_next(self):
        """23:7 ends الْعَادُونَ and the next window came back
        "الْعَادُونَ فَمَنِ ابْتَغَى" — 23:7's own opening again. Paired off
        positionally that echo condemned two words of 23:8 and dragged the
        pointer past the other three.
        """
        words = self._compare("الْعَادُونَ فَمَنِ ابْتَغَىٰ", 23, 7, 6)
        charged = [w for w in words if w.recited and not w.is_correct]
        self.assertEqual(charged, [], "an echo was charged as a wrong word")

    def test_a_lone_repeated_word_is_still_a_mistake(self):
        """The other half of the rule, and the one it used to get wrong.

        4:11 reads فَلِأُمِّهِ الثُّلُثُ, and السُّدُسُ — the word a hafiz is most
        likely to put there — occurs twelve words earlier in the same ayah.
        Treating every word seen recently as an echo meant a sixth recited
        where the Quran says a third was reported as nothing at all.

        13.9% of all 77,432 word positions in the Quran repeat a word from
        the previous 25, so this is not a corner: it is most of the book.
        """
        words = self._compare(
            "أَبَوَاهُ فَلِأُمِّهِ السُّدُسُ فَإِن كَانَ", 4, 11, 38)
        said = {w.reference_index: w for w in words if w.recited}
        self.assertIn(41, said, "the wrong word was never reported")
        self.assertFalse(said[41].is_correct)
        self.assertEqual(normalize(said[41].recited), "السدس")


class SlidIntoTests(unittest.TestCase):
    """Naming the ayah a reciter slid into — and not naming one otherwise."""

    @classmethod
    def setUpClass(cls):
        cls.index = QuranIndex()

    def test_a_slide_names_the_ayah_the_words_belong_to(self):
        """12:59 and 12:70 open with the same three words and then fork. The
        reciter did not get five words wrong; he went to 12:70."""
        match = self.index.track(
            "وَلَمَّا جَهَّزَهُم بِجَهَازِهِمْ جَعَلَ السِّقَايَةَ فِي رَحْلِ أَخِيهِ",
            12, 58, 8)
        self.assertEqual(match.slid_into, (12, 70))

    def test_a_run_repeated_inside_the_same_ayah_is_not_a_slide(self):
        """logs/hifz-20260920-133028.log at 53.8s, reciting the end of 4:12.

        The model returned `مِنْ مَسْمُنٍ فَإِنْ كَانُوا أَكْثَرَ` — and
        فَإِن كَانُوا أَكْثَرَ really is 4:12:64-66, twenty words back inside the
        ayah being recited. 4:12 is 88 words that say مِن بَعْدِ وَصِيَّةٍ three
        times and بِهَا أَوْ دَيْنٍ three times, so a mis-heard run finds itself
        a few words along without anyone having gone anywhere.

        "You slid into 4:12" while reciting 4:12 is noise dressed as a
        diagnosis, and this is the ayah where a hafiz can least afford it.
        """
        text = "مِنْ مَسْمُنٍ فَإِنْ كَانُوا أَكْثَرَ"
        # Tracking now refuses this stale pointer: one مِنْ is no evidence
        # for placing five words here. Exercise the diagnosis independently
        # so its same-ayah guard remains covered even after that repair.
        self.assertIsNone(self.index.track(text, 4, 12, 85))
        from src.core.arabic import split_words
        match = self.index._build_match(self.index._pos_map[(4, 12, 83)],
                                       split_words(text))
        self.assertIsNotNone(match)
        self.assertIsNone(match.slid_into)


class MatchForModeTests(unittest.TestCase):
    """The seam between the dispatcher and the index.

    Every other test in this file calls `discover()` or `track()` directly.
    That is why a whole search path could sit unreachable for months: the
    dispatcher refused the chunk before the index ever saw it, and nothing
    tested the two together. The live app and the benchmark both go through
    `match_for_mode`, so this is the only place that covers what they do.
    """

    @classmethod
    def setUpClass(cls):
        cls.index = QuranIndex()

    def _discover(self, text: str):
        from src.core.matching import match_for_mode
        return match_for_mode(self.index, text, "discovery", (None, None, None))

    def test_a_one_word_ayah_reaches_the_index(self):
        """Tier G found 23 of 30 muqatta'at cases scoring LOST with zero
        words shown, while Whisper was transcribing يس and طه perfectly. The
        two-word discovery floor was refusing them before `discover()` ran,
        so DISCOVERY_SOLO_AYAH was a setting connected to nothing — and the
        logs had been saying "SKIPPED (only 1 word(s), need 2)" 111 times."""
        for word, expected in (("يس", (36, 1)), ("طه", (20, 1)),
                               ("المص", (7, 1)), ("كهيعص", (19, 1)),
                               ("عسق", (42, 2)), ("والعصر", (103, 1))):
            with self.subTest(word=word):
                decision = self._discover(word)
                self.assertTrue(decision.attempted,
                                "refused before the index was consulted")
                self.assertIsNotNone(decision.match)
                self.assertEqual(
                    (decision.match.surah_id, decision.match.ayah_id), expected)

    def test_an_ambiguous_muqattaat_is_still_refused(self):
        """الم opens six surahs and normalization merges it with the أَلَمْ of
        أَلَمْ تَرَ, so hearing it really does not say where you are. The floor
        dropping for solo ayahs must not turn into the floor dropping."""
        for word in ("الم", "حم", "طسم", "الر"):
            with self.subTest(word=word):
                self.assertIsNone(self._discover(word).match)

    def test_an_ordinary_single_word_is_still_refused(self):
        """قل opens 173 ayahs. One ordinary word places nothing, and letting
        it through is how a session jumps to the wrong surah."""
        for word in ("قل", "الله", "ان"):
            with self.subTest(word=word):
                decision = self._discover(word)
                self.assertFalse(decision.attempted)
                self.assertIsNone(decision.match)

    def test_two_words_still_go_through_the_normal_path(self):
        decision = self._discover("الله الصمد")
        self.assertTrue(decision.attempted)
        self.assertEqual(
            (decision.match.surah_id, decision.match.ayah_id), (112, 2))

    def test_the_index_agrees_with_itself_about_solo_ayahs(self):
        """`is_solo_ayah` gates the dispatcher and `discover` acts on it. If
        they disagreed, a word would be let through and then dropped."""
        for word in ("يس", "طه", "والعصر", "مدهامتان"):
            with self.subTest(word=word):
                self.assertTrue(self.index.is_solo_ayah(word))
                self.assertIsNotNone(self.index.discover(word))
        for word in ("الم", "قل", "حم"):
            with self.subTest(word=word):
                self.assertFalse(self.index.is_solo_ayah(word))


if __name__ == "__main__":
    unittest.main()
