// The page's one rule on top of Tilawa: once a place is known, the app does
// not move the reciter somewhere else on its own.

import type { CheckerEvent, PositionCandidate, PositionEvent, TrackerState, WordRef } from "@tilawa/core";
import { describe, expect, it } from "vitest";
import { Recitation } from "../src/recitation.ts";

const w = (surah: number, ayah: number, word: number): WordRef => ({ surah, ayah, word });

function cand(word: WordRef, start: WordRef = word): PositionCandidate {
  return { word, span: { start, end: word }, confidence: 0.9, cost: 0, per: 0 };
}

function pos(timeMs: number, state: TrackerState, ...observed: PositionCandidate[]): PositionEvent {
  return { type: "position", v: 1, timeMs, referenceVersion: "ref-v2", expected: null, observed, state };
}

function check(id: string, state: CheckerEvent["state"], errorClass: CheckerEvent["errorClass"], location: WordRef): CheckerEvent {
  return { type: "checker", v: 1, id, timeMs: 0, state, errorClass, location, confidence: 0.9 };
}

/** Recite words one by one through Tilawa's locked position events. */
function recite(r: Recitation, from: WordRef, to: number, t0 = 1000, state: TrackerState = "locked"): number {
  let t = t0;
  for (let word = from.word; word <= to; word++) {
    r.handle(pos(t, state, cand(w(from.surah, from.ayah, word), from)));
    t += 400;
  }
  return t;
}

describe("finding the place", () => {
  it("waits for a lock: an ambiguous phrase names no place", () => {
    const r = new Recitation();
    r.handle(pos(500, "ambiguous", cand(w(2, 1, 1)), cand(w(3, 1, 1))));
    expect(r.phase).toBe("searching");
    expect(r.shownCount()).toBe(0);
  });

  it("locks where Tilawa locks, and shows what it heard", () => {
    const r = new Recitation();
    r.handle(pos(900, "locked", cand(w(2, 6, 4), w(2, 6, 1))));
    expect(r.phase).toBe("following");
    expect(r.position).toEqual(w(2, 6, 4));
    expect(r.shownCount()).toBe(4);
  });

  it("backfills the words heard before the lock: Al-Fatiha's basmala fits every surah", () => {
    const r = new Recitation();
    r.handle(pos(900, "ambiguous", cand(w(1, 1, 4), w(1, 1, 1)), cand(w(27, 30, 7), w(27, 30, 4))));
    r.handle(pos(4000, "ambiguous", cand(w(1, 2, 1))));
    r.handle(pos(5900, "locked", cand(w(1, 2, 4), w(1, 2, 1))));
    for (let word = 1; word <= 4; word++) expect(r.state(w(1, 1, word))?.shown).toBe(true);
    expect(r.state(w(27, 30, 4))?.shown).toBeFalsy();
  });
});

describe("keeping the place", () => {
  it("follows the reciter word by word and onto the next ayah", () => {
    const r = new Recitation();
    let t = recite(r, w(74, 8, 1), 4);
    t = recite(r, w(74, 9, 1), 4, t);
    expect(r.position).toEqual(w(74, 9, 4));
    expect(r.shownCount()).toBe(4 + 4);
  });

  it("never jumps to another surah on its own, and offers it instead", () => {
    const r = new Recitation();
    let t = recite(r, w(74, 8, 1), 4);
    for (let i = 0; i < 12; i++, t += 400) r.handle(pos(t, "locked", cand(w(12, 70, 1 + i))));
    expect(r.position).toEqual(w(74, 8, 4));
    expect(r.state(w(12, 70, 1))).toBeUndefined();
    expect(r.elsewhere?.surah).toBe(12);
  });

  it("does not mention a place Tilawa only visited for a moment", () => {
    const r = new Recitation();
    let t = recite(r, w(74, 8, 1), 4);
    r.handle(pos(t, "locked", cand(w(12, 70, 1))));
    r.handle(pos(t + 500, "locked", cand(w(12, 70, 2))));
    recite(r, w(74, 9, 1), 3, t + 900);
    expect(r.elsewhere).toBeNull();
    expect(r.position).toEqual(w(74, 9, 3));
  });

  it("moves there when the reciter accepts", () => {
    const r = new Recitation();
    let t = recite(r, w(74, 8, 1), 4);
    for (let i = 0; i < 12; i++, t += 400) r.handle(pos(t, "locked", cand(w(12, 70, 1 + i))));
    r.moveToElsewhere();
    expect(r.position?.surah).toBe(12);
    recite(r, w(12, 70, 13), 15, t);
    expect(r.state(w(12, 70, 14))?.shown).toBe(true);
  });

  it("ignores a short leap to a similar phrase inside the place", () => {
    // 4:12 with swapped fawasil: Tilawa visited 4:14:11 for half a second.
    const r = new Recitation();
    const t = recite(r, w(4, 12, 1), 50);
    r.handle(pos(t, "locked", cand(w(4, 14, 11))));
    r.handle(pos(t + 500, "locked", cand(w(4, 14, 12), w(4, 14, 11))));
    recite(r, w(4, 12, 51), 53, t + 900);
    expect(r.state(w(4, 14, 11))).toBeUndefined();
    expect(r.position).toEqual(w(4, 12, 53));
  });

  it("follows a real skip once Tilawa holds the new spot", () => {
    // 83:14 to 83:18 is a skip the reciter made: Tilawa reports it, and the page follows.
    const r = new Recitation();
    const t = recite(r, w(83, 13, 1), 7);
    recite(r, w(83, 18, 1), 5, t);
    expect(r.position).toEqual(w(83, 18, 5));
    expect(r.state(w(83, 15, 1))?.shown).toBeFalsy();
  });
});

describe("a chosen place", () => {
  it("takes Tilawa's second guess when it is the one at the chosen place", () => {
    const r = new Recitation();
    r.placeAt(4, 11);
    expect(r.phase).toBe("placed");
    r.handle(pos(2000, "ambiguous", cand(w(4, 176, 5)), cand(w(4, 11, 5), w(4, 11, 3))));
    expect(r.position).toEqual(w(4, 11, 5));
    expect(r.state(w(4, 11, 3))?.shown).toBe(true);
  });

  it("does not take the isti'adha for Al-Falaq when Al-Kafirun was chosen", () => {
    const r = new Recitation();
    r.placeAt(109, 1);
    r.handle(pos(3000, "acquiring", cand(w(113, 1, 2))));
    expect(r.phase).toBe("placed");
    r.handle(pos(9000, "ambiguous", cand(w(109, 1, 2), w(109, 1, 1))));
    expect(r.position).toEqual(w(109, 1, 2));
  });

  it("does not start behind the chosen ayah", () => {
    const r = new Recitation();
    r.placeAt(86, 11);
    r.handle(pos(1000, "ambiguous", cand(w(86, 1, 1))));
    expect(r.phase).toBe("placed");
  });
});

describe("mistakes", () => {
  it("paints a confirmed wrong word, and takes it back on a self-correction", () => {
    const r = new Recitation();
    recite(r, w(49, 13, 1), 9);
    r.handle(check("a", "suspected", "wrong_word", w(49, 13, 7)));
    expect(r.state(w(49, 13, 7))?.mark).toBeUndefined();
    r.handle(check("a", "confirmed", "wrong_word", w(49, 13, 7)));
    expect(r.state(w(49, 13, 7))?.mark).toBe("wrong");
    r.handle(check("a", "resolved", "wrong_word", w(49, 13, 7)));
    expect(r.state(w(49, 13, 7))?.mark).toBeUndefined();
  });

  it("shows an omitted word, marked", () => {
    const r = new Recitation();
    recite(r, w(97, 1, 1), 3);
    r.handle(check("o", "confirmed", "omitted_word", w(97, 1, 4)));
    expect(r.state(w(97, 1, 4))).toMatchObject({ shown: true, mark: "omitted" });
  });

  it("marks a skipped passage from where Tilawa says it began to where the reciter resumed", () => {
    const r = new Recitation();
    const t = recite(r, w(83, 13, 1), 7);
    recite(r, w(83, 18, 1), 5, t);
    r.handle(check("s", "confirmed", "skipped_passage", w(83, 14, 1)));
    expect(r.state(w(83, 14, 1))?.mark).toBe("skipped");
    expect(r.state(w(83, 17, 1))?.mark).toBe("skipped");
    expect(r.state(w(83, 18, 1))?.mark).toBeUndefined();
  });

  it("marks an added word on the word after it", () => {
    const r = new Recitation();
    recite(r, w(108, 1, 1), 3);
    r.handle(check("x", "confirmed", "added_word", w(108, 1, 2)));
    expect(r.state(w(108, 1, 2))?.added).toBe(true);
    expect(r.mistakes()).toEqual([{ word: w(108, 1, 2), mark: "added" }]);
  });

  it("ignores a mistake Tilawa found somewhere the page is not following", () => {
    const r = new Recitation();
    recite(r, w(74, 8, 1), 4);
    r.handle(check("far", "confirmed", "wrong_word", w(12, 70, 3)));
    expect(r.mistakes()).toEqual([]);
  });

  it("starts clean when the reciter starts again", () => {
    const r = new Recitation();
    recite(r, w(49, 13, 1), 9);
    r.handle(check("a", "confirmed", "wrong_word", w(49, 13, 7)));
    r.reset();
    expect(r.phase).toBe("searching");
    expect(r.mistakes()).toEqual([]);
    expect(r.shownCount()).toBe(0);
  });

  it("keeps a mistake found elsewhere for when the reciter goes there", () => {
    const r = new Recitation();
    let t = recite(r, w(74, 8, 1), 4);
    for (let i = 0; i < 12; i++, t += 400) r.handle(pos(t, "locked", cand(w(12, 70, 1 + i))));
    r.handle(check("far", "confirmed", "omitted_word", w(12, 70, 3)));
    expect(r.mistakes()).toEqual([]);
    r.moveToElsewhere();
    expect(r.mistakes()).toEqual([{ word: w(12, 70, 3), mark: "omitted" }]);
  });
});

describe("the next take", () => {
  it("follows a reciter who goes over the same ayahs again", () => {
    const r = new Recitation();
    let t = recite(r, w(83, 1, 1), 2);
    for (let a = 2; a <= 6; a++) t = recite(r, w(83, a, 1), 4, t);
    r.nextTake();
    expect(r.phase).toBe("placed");
    expect(r.shownCount()).toBe(0);
    // From the top again, with a word left out.
    t = recite(r, w(83, 1, 1), 2);
    t = recite(r, w(83, 2, 1), 4, t);
    r.handle(check("o", "confirmed", "omitted_word", w(83, 2, 3)));
    expect(r.phase).toBe("following");
    expect(r.state(w(83, 1, 1))?.shown).toBe(true);
    expect(r.mistakes()).toEqual([{ word: w(83, 2, 3), mark: "omitted" }]);
  });

  it("follows a reciter who carries on from where they stopped", () => {
    const r = new Recitation();
    let t = recite(r, w(74, 8, 1), 4);
    t = recite(r, w(74, 9, 1), 4, t);
    r.nextTake();
    recite(r, w(74, 10, 1), 3);
    expect(r.position).toEqual(w(74, 10, 3));
    expect(r.state(w(74, 8, 1))?.shown).toBeFalsy();
  });

  it("keeps a chosen place that was never recited", () => {
    const r = new Recitation();
    r.placeAt(109, 1);
    r.nextTake();
    expect(r.phase).toBe("placed");
    expect(r.position).toEqual(w(109, 1, 1));
  });

  it("keeps listening for a place when none was found", () => {
    const r = new Recitation();
    r.nextTake();
    expect(r.phase).toBe("searching");
  });
});
