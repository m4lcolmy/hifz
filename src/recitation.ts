// What the page should show, from what Tilawa hears.
//
// Tilawa does the listening, the following and the judging. This module only
// decides which of its events belong on the page, and holds the one rule the
// app adds on top: **once the app knows where you are, it does not move you
// somewhere else on its own.** Tilawa's free-recitation tracker will follow a
// reciter anywhere in the Quran; here a position counts only if it is near the
// place already established. Going further than that is shown as a suggestion
// ("you seem to be at Yusuf 12:70") that the reciter accepts or ignores.
//
// No DOM here, so the same code runs in the app, in the tests and in the
// recording benchmark (scripts/eval-recordings.mjs).

import type { CheckerEvent, EngineEvent, PositionCandidate, PositionEvent } from "@tilawa/core";
import { WORD_COUNT, fromGlobal, globalIndex, wordsIn, type WordRef } from "./quran.ts";

/** Why a word carries a colour. A correctly recited word carries none. */
export type Mark = "wrong" | "omitted" | "skipped";

export interface WordState {
  /** Heard, or shown because a mistake points at it. */
  shown: boolean;
  mark?: Mark;
  /** Tilawa heard a word inserted just before this one. */
  added?: boolean;
}

export type Phase =
  /** No place yet: waiting for Tilawa to lock onto one. */
  | "searching"
  /** The reciter chose a place and has not been heard there yet. */
  | "placed"
  /** Following the reciter. */
  | "following";

export interface Limits {
  /** How far back a position may be and still count as the same place: re-reading an ayah is normal. */
  back: number;
  /** How far ahead: a skip of a few ayahs is a mistake Tilawa reports, not a new place. */
  ahead: number;
  /** A move of up to this many words is the reciter carrying on, and is followed at once. */
  step: number;
  /**
   * A longer move inside the place is followed only once Tilawa has stayed there this long. Its
   * tracker can leap to a similar phrase for half a second and come back: on 4:12 with two fawasil
   * swapped it visited 4:14:11 and 4:11:53 and returned each time.
   */
  moveMs: number;
  /** How long Tilawa must hold another place before the app mentions it. */
  elsewhereMs: number;
}

export const DEFAULT_LIMITS: Limits = { back: 60, ahead: 150, step: 4, moveMs: 1200, elsewhereMs: 3000 };

interface Applied {
  words: number[];
  kind: "mark" | "added";
}

export class Recitation {
  readonly limits: Limits;
  /** Global index of the word the reciter last recited; null while searching. */
  private anchor: number | null = null;
  private heard = false;
  /**
   * Before anything is heard at a place: the words the first one may be in. A place chosen from the
   * menu is one ayah; a new take is the stretch the last take covered, since a reciter either goes
   * over it again or carries on from where they stopped.
   */
  private range: { from: number; to: number } | null = null;
  /** The first word heard in this take: where the next take's range begins. */
  private firstHeard: number | null = null;
  /** Mistakes Tilawa confirmed while the page was following another place, kept for "Go there". */
  private readonly unplaced = new Map<string, CheckerEvent>();
  private readonly words = new Map<number, WordState>();
  private readonly applied = new Map<string, Applied>();
  private away: { at: WordRef; since: number } | null = null;
  private pending: { from: number; last: number; since: number } | null = null;
  /** Candidates heard while searching, newest last: what the first lock is backfilled from. */
  private history: PositionCandidate[][] = [];
  private suggestion: WordRef | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(limits: Partial<Limits> = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
  }

  // ── What the page reads ──────────────────────────────────────────────

  get phase(): Phase {
    if (this.anchor === null) return "searching";
    return this.heard ? "following" : "placed";
  }

  /** Where the reciter is (or was put); null while searching. */
  get position(): WordRef | null {
    if (this.anchor === null) return null;
    return fromGlobal(Math.max(0, Math.min(WORD_COUNT - 1, this.heard ? this.anchor : this.anchor + 1)));
  }

  /** Somewhere else Tilawa has been hearing for a while; null when there is nowhere. */
  get elsewhere(): WordRef | null {
    return this.suggestion;
  }

  state(w: WordRef): WordState | undefined {
    return this.words.get(globalIndex(w));
  }

  /** Mistakes as they stand, in Mushaf order. */
  mistakes(): { word: WordRef; mark: Mark | "added" }[] {
    return [...this.words.entries()]
      .sort(([a], [b]) => a - b)
      .flatMap(([g, s]) => [
        ...(s.added ? [{ word: fromGlobal(g), mark: "added" as const }] : []),
        ...(s.mark ? [{ word: fromGlobal(g), mark: s.mark }] : []),
      ]);
  }

  shownCount(): number {
    let n = 0;
    for (const s of this.words.values()) if (s.shown) n++;
    return n;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ── What the reciter does ────────────────────────────────────────────

  /** Start over at a place the reciter chose: an ayah, or ayahs up to `toAyah`. */
  placeAt(surah: number, ayah: number, toAyah = ayah): void {
    this.clear();
    this.placeRange(globalIndex({ surah, ayah, word: 1 }), globalIndex({ surah, ayah: toAyah, word: wordsIn(surah, toAyah) }));
    this.emit();
  }

  /**
   * A new take. The page starts clean; the place carries over as the stretch the last take
   * covered, from the ayah it began at to the ayah it reached, so going over the same ayahs again
   * and carrying on from where the reciter stopped are both followed. With no place yet, keep
   * listening for one.
   */
  nextTake(): void {
    if (this.anchor === null) return this.reset();
    if (!this.heard || this.firstHeard === null) {
      const range = this.range;
      this.clear();
      if (range) this.placeRange(range.from, range.to);
      return this.emit();
    }
    const first = fromGlobal(this.firstHeard);
    const last = fromGlobal(this.anchor);
    this.clear();
    this.placeRange(globalIndex({ ...first, word: 1 }), globalIndex({ ...last, word: wordsIn(last.surah, last.ayah) }));
    this.emit();
  }

  /** Start over with no place: the next lock Tilawa reports becomes the place. */
  reset(): void {
    this.clear();
    this.emit();
  }

  /** Accept the suggestion: follow the reciter where Tilawa hears them. */
  moveToElsewhere(): void {
    if (!this.suggestion) return;
    this.anchor = globalIndex(this.suggestion);
    this.heard = true;
    this.firstHeard = this.anchor;
    this.range = null;
    this.away = null;
    this.suggestion = null;
    // What Tilawa found there while the page was elsewhere belongs on the page now.
    const kept = [...this.unplaced.values()];
    this.unplaced.clear();
    for (const e of kept) this.onChecker(e);
    this.emit();
  }

  // ── What Tilawa says ─────────────────────────────────────────────────

  handle(event: EngineEvent): void {
    const changed =
      event.type === "position" ? this.onPosition(event) : event.type === "checker" ? this.onChecker(event) : false;
    if (changed) this.emit();
  }

  private onPosition(e: PositionEvent): boolean {
    if (e.observed.length === 0) return false;

    if (this.anchor === null) {
      // Only a lock names a place. "ambiguous" means the phrase occurs in more
      // than one, and guessing between them is the mistake this rule prevents.
      if (e.state !== "locked") {
        this.history.push(e.observed);
        if (this.history.length > 40) this.history.shift();
        return false;
      }
      const top = e.observed[0];
      this.anchor = globalIndex(top.word);
      this.heard = true;
      const from = this.backfill(globalIndex(top.span.start));
      this.firstHeard = Math.min(from, this.anchor);
      this.reveal(from, this.anchor);
      this.history = [];
      return true;
    }

    // The best-ranked candidate near the place. With a place chosen, Tilawa's
    // second guess at an ambiguous phrase is often the right one for us.
    const near = e.observed.find((c) => (this.heard ? this.isNear(globalIndex(c.word)) : this.fitsStart(c)));
    if (near) {
      this.away = null;
      const hadSuggestion = this.suggestion !== null;
      this.suggestion = null;
      return this.follow(near, e.timeMs) || hadSuggestion;
    }

    // Somewhere else. Say so once Tilawa has held it long enough to mean it.
    this.pending = null;
    if (e.state !== "locked") return false;
    const there = e.observed[0].word;
    if (!this.away || Math.abs(globalIndex(there) - globalIndex(this.away.at)) > this.limits.back) {
      this.away = { at: there, since: e.timeMs };
    } else {
      this.away.at = there;
    }
    if (e.timeMs - this.away.since >= this.limits.elsewhereMs) {
      this.suggestion = there;
      return true;
    }
    return false;
  }

  private onChecker(e: CheckerEvent): boolean {
    if (e.state === "suspected") return false;
    if (e.state === "resolved" || e.state === "uncertain") {
      this.unplaced.delete(e.id);
      return this.withdraw(e.id);
    }
    // Confirmed. Only for the place being followed: a mistake Tilawa judged
    // while following the reciter somewhere else is not about this page, but
    // it is kept in case the reciter goes there.
    const g = globalIndex(e.location);
    if (!this.words.has(g) && !(this.anchor !== null && this.isNear(g))) {
      this.unplaced.set(e.id, e);
      return false;
    }

    switch (e.errorClass) {
      case "wrong_word":
        return this.apply(e.id, [g], "wrong");
      case "omitted_word":
        return this.apply(e.id, [g], "omitted");
      case "skipped_passage":
        return this.apply(e.id, this.skippedFrom(g), "skipped");
      case "added_word":
        return this.applyAdded(e.id, g);
      default:
        return false; // pronunciation classes: not supported by the V1 model
    }
  }

  // ── Bookkeeping ──────────────────────────────────────────────────────

  /** Move along with the reciter inside the place. Returns whether the page changed. */
  private follow(c: PositionCandidate, timeMs: number): boolean {
    const anchor = this.anchor as number;
    const g = globalIndex(c.word);
    const spanStart = Math.min(g, Math.max(globalIndex(c.span.start), g - this.limits.back));

    // First words at a chosen place: whatever Tilawa heard there is shown.
    if (!this.heard) {
      const from = Math.max(spanStart, this.range?.from ?? anchor + 1);
      this.reveal(from, g);
      this.anchor = g;
      this.heard = true;
      this.firstHeard = Math.min(from, g);
      return true;
    }

    const d = g - anchor;
    if (d >= -this.limits.step && d <= this.limits.step) {
      this.pending = null;
      if (d <= 0) return false;
      this.reveal(anchor + 1, g);
      this.anchor = g;
      return true;
    }

    // A longer move: a skip, a re-read, or the tracker trying a similar phrase.
    const p = this.pending;
    if (p && g >= p.last - 1 && g <= p.last + this.limits.step) p.last = Math.max(p.last, g);
    else this.pending = { from: spanStart, last: g, since: timeMs };
    const held = this.pending as { from: number; last: number; since: number };
    if (timeMs - held.since < this.limits.moveMs) return false;
    this.reveal(held.from, held.last);
    this.anchor = held.last;
    this.pending = null;
    return true;
  }

  /**
   * Before Tilawa locks, it offers the phrase heard so far as several places at once. The one that
   * ends where the lock begins was the right one, so its words are shown too: a reciter who opened
   * Al-Fatiha with the basmala sees it, although 1:1 alone fits every surah.
   */
  private backfill(start: number): number {
    let from = start;
    for (let hop = 0; hop < 10; hop++) {
      let found: PositionCandidate | undefined;
      for (let i = this.history.length - 1; i >= 0 && !found; i--) {
        found = this.history[i].find((c) => {
          const end = globalIndex(c.word);
          return end >= from - 2 && end < from;
        });
      }
      if (!found) break;
      from = Math.min(from, globalIndex(found.span.start));
    }
    return from;
  }

  /**
   * At a chosen place, before anything has been heard there, only the chosen ayahs will do. The
   * place's neighbourhood is too wide a net for the first words: an isti'adha before Al-Kafirun
   * fits 113:1 four surahs on, and a short ayah of At-Tariq fits its own first ayah.
   */
  private fitsStart(c: PositionCandidate): boolean {
    const range = this.range as { from: number; to: number };
    const g = globalIndex(c.word);
    return g >= range.from && g <= range.to + this.limits.step;
  }

  private placeRange(from: number, to: number): void {
    this.anchor = from - 1;
    this.range = { from, to };
  }

  private isNear(g: number): boolean {
    const d = g - (this.anchor as number);
    return d >= -this.limits.back && d <= this.limits.ahead;
  }

  private reveal(from: number, to: number): void {
    for (let g = Math.max(0, from); g <= to; g++) this.at(g).shown = true;
  }

  private at(g: number): WordState {
    let s = this.words.get(g);
    if (!s) this.words.set(g, (s = { shown: false }));
    return s;
  }

  /**
   * A skipped passage runs from the word Tilawa names, through the words never heard after it, to
   * the word the reciter resumed at. Tilawa names where the skip began in its own reading, which
   * can be a word or two before the gap on the page.
   */
  private skippedFrom(g: number): number[] {
    const shown = (w: number) => this.words.get(w)?.shown === true;
    const out: number[] = [];
    let w = g;
    while (shown(w) && out.length < this.limits.step) out.push(w++);
    const gapStart = w;
    while (!shown(w) && w - gapStart < this.limits.ahead && w < WORD_COUNT) out.push(w++);
    // Nothing was heard after the gap: it is a skip only Tilawa can see the end of.
    if (w - gapStart >= this.limits.ahead || w >= WORD_COUNT) return [g];
    return out;
  }

  private apply(id: string, words: number[], mark: Mark): boolean {
    this.withdraw(id);
    for (const g of words) {
      const s = this.at(g);
      s.shown = true;
      s.mark = mark;
    }
    this.applied.set(id, { words, kind: "mark" });
    return true;
  }

  private applyAdded(id: string, g: number): boolean {
    this.withdraw(id);
    const s = this.at(g);
    s.added = true;
    this.applied.set(id, { words: [g], kind: "added" });
    return true;
  }

  /** A self-correction, or audio too unclear to judge: take the colour back off. */
  private withdraw(id: string): boolean {
    const done = this.applied.get(id);
    if (!done) return false;
    this.applied.delete(id);
    for (const g of done.words) {
      const s = this.words.get(g);
      if (!s) continue;
      if (done.kind === "added") s.added = false;
      else s.mark = undefined;
    }
    return true;
  }

  private clear(): void {
    this.anchor = null;
    this.heard = false;
    this.range = null;
    this.firstHeard = null;
    this.unplaced.clear();
    this.words.clear();
    this.applied.clear();
    this.away = null;
    this.suggestion = null;
    this.pending = null;
    this.history = [];
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
