// One Mushaf page, drawn from the QCF4 glyph fonts: every word is a single
// pre-drawn glyph, so a page is fifteen lines of single characters.
//
// Words start hidden and appear as they are recited. A correctly recited word
// carries no colour: it simply appears in the Mushaf's ink. Only the exceptions
// are coloured — red for a wrong word, amber for one omitted or skipped. The
// ayah markers, the surah banner and the bismillah are always shown: they are
// the shape of the page, and hiding them tells the reciter nothing.

import { surah, type WordRef } from "./quran.ts";
import type { WordState } from "./recitation.ts";

interface QcfWord {
  code: number;
  font: string;
  text: string;
  type: "word" | "end" | "quarter" | "surah_header" | "bismillah";
  verse_key?: string;
  position?: number;
  sura?: number;
}

interface QcfPage {
  page: number;
  font: string;
  surahs: { id: number; name: string; name_arabic: string }[];
  lines: { line: number; words: QcfWord[] }[];
}

const LINES = 15;
const loadedFonts = new Map<string, Promise<void>>();
const pages = new Map<number, Promise<QcfPage>>();

function fontFile(family: string): string {
  return family === "QCF4_QBSML" ? "QCF4_QBSML.ttf" : `${family}_W.ttf`;
}

function loadFont(family: string): Promise<void> {
  let p = loadedFonts.get(family);
  if (!p) {
    const face = new FontFace(family, `url(${new URL(`qcf/fonts/${fontFile(family)}`, document.baseURI)})`);
    p = face.load().then((f) => void document.fonts.add(f));
    loadedFonts.set(family, p);
  }
  return p;
}

function fetchPage(n: number): Promise<QcfPage> {
  let p = pages.get(n);
  if (!p) {
    p = fetch(new URL(`qcf/pages/${String(n).padStart(3, "0")}.json`, document.baseURI)).then((r) => {
      if (!r.ok) throw new Error(`page ${n}: HTTP ${r.status}`);
      return r.json();
    });
    pages.set(n, p);
  }
  return p;
}

/** Fetch a page and its fonts ahead of time, so turning to it is instant. */
export function prefetch(n: number): void {
  if (n < 1 || n > 604) return;
  fetchPage(n)
    .then((page) => Promise.all([...new Set(page.lines.flatMap((l) => l.words.map((w) => w.font)))].map(loadFont)))
    .catch(() => {});
}

export class MushafView {
  readonly root: HTMLElement;
  private sheet: HTMLElement;
  private words = new Map<string, HTMLElement>();
  private pageNo = 0;
  private serial = 0;
  /** Width of the page's widest line at a 100px font size, for fitting it to the sheet. */
  private widest = 1;
  private resize = new ResizeObserver(() => this.fit());

  constructor(root: HTMLElement) {
    this.root = root;
    this.sheet = document.createElement("article");
    this.sheet.className = "sheet";
    root.append(this.sheet);
    this.resize.observe(root);
  }

  get page(): number {
    return this.pageNo;
  }

  async show(n: number): Promise<void> {
    if (n === this.pageNo) return;
    const serial = ++this.serial;
    const page = await fetchPage(n);
    await Promise.all([...new Set(page.lines.flatMap((l) => l.words.map((w) => w.font)))].map(loadFont));
    if (serial !== this.serial) return; // a later page was asked for meanwhile
    this.pageNo = n;
    this.render(page);
    prefetch(n + 1);
    prefetch(n - 1);
  }

  /** Paint every word on the page from the recitation's state. */
  paint(state: (w: WordRef) => WordState | undefined): void {
    for (const [k, el] of this.words) {
      const [surah, ayah, word] = k.split(":").map(Number);
      const s = state({ surah, ayah, word });
      el.classList.toggle("hidden", !s?.shown);
      el.classList.toggle("wrong", s?.mark === "wrong");
      el.classList.toggle("missed", s?.mark === "omitted" || s?.mark === "skipped");
      el.classList.toggle("added", s?.added === true);
    }
  }

  private render(page: QcfPage): void {
    this.words.clear();
    const body = document.createElement("div");
    body.className = "lines";
    body.style.setProperty("--first", String(Math.min(...page.lines.map((l) => l.line))));
    const used = page.lines.length;
    // Pages 1 and 2 have eight lines, set in the middle of the page.
    body.classList.toggle("short", used < LINES);

    for (const { line, words } of page.lines) {
      const row = document.createElement("div");
      row.className = "line";
      row.style.gridRow = String(used < LINES ? line + Math.floor((LINES - used) / 2) : line);

      if (words.length === 1 && words[0].type === "surah_header") {
        // Drawn, not set as text: see drawBanners().
        row.classList.add("banner");
        const title = document.createElement("canvas");
        title.className = "title";
        title.dataset.font = words[0].font;
        title.dataset.char = String.fromCharCode(words[0].code);
        title.setAttribute("role", "img");
        if (words[0].sura) title.setAttribute("aria-label", `سورة ${surah(words[0].sura).arabic}`);
        row.append(title);
        body.append(row);
        continue;
      }

      for (const w of words) {
        const el = document.createElement("span");
        el.style.fontFamily = w.font;
        el.textContent = String.fromCharCode(w.code);
        // The sajda mark is a glyph on the line, not a word: Tilawa does not count it.
        const scored = w.type === "word" && w.verse_key && w.position && !w.text.startsWith("#");
        if (scored) {
          const k = `${w.verse_key}:${w.position}`;
          el.className = "w hidden";
          el.dataset.key = k;
          this.words.set(k, el);
        } else {
          el.className = w.type === "end" ? "mark" : w.type === "quarter" ? "mark quarter" : "ink";
        }
        row.append(el);
      }
      body.append(row);
    }

    this.sheet.replaceChildren(body);
    this.sheet.dataset.page = String(page.page);
    this.measure();
    this.fit();
  }

  private measure(): void {
    this.sheet.style.setProperty("--qcf", "100px");
    // Summed rather than read off the row: a centred row overflowing both ways
    // reports only one side of the overflow in scrollWidth.
    let widest = 1;
    for (const row of this.sheet.querySelectorAll<HTMLElement>(".line:not(.banner)")) {
      const glyphs = [...row.children] as HTMLElement[];
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const width = glyphs.reduce((sum, g) => sum + g.getBoundingClientRect().width, 0) + gap * Math.max(0, glyphs.length - 1);
      widest = Math.max(widest, width);
    }
    this.widest = widest;
  }

  /** Size the sheet to the space available and the glyphs to the sheet. */
  private fit(): void {
    const box = this.root.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const ratio = 1 / 1.45; // a Madinah Mushaf page
    const pad = Math.min(box.width, box.height) < 520 ? 8 : 24;
    let h = box.height - 2 * pad;
    let w = h * ratio;
    if (w > box.width - 2 * pad) {
      w = box.width - 2 * pad;
      h = w / ratio;
    }
    this.sheet.style.width = `${w}px`;
    this.sheet.style.height = `${h}px`;
    const content = w * 0.86;
    this.sheet.style.setProperty("--qcf", `${(100 * content) / this.widest}px`);
    this.drawBanners();
  }

  /**
   * The surah title, centred inside its frame by where its ink falls.
   *
   * The QBSML title glyphs overshoot their own em box — the name stands taller
   * than the font says and sits off its centre — so a title sized and placed as
   * text stuck out of the top and bottom of the frame. Drawn on a canvas, the
   * glyph's real ink box is known (measureText's actualBoundingBox) and can be
   * scaled to two thirds of the frame and centred on it.
   */
  private drawBanners(): void {
    const dpr = window.devicePixelRatio || 1;
    for (const c of this.sheet.querySelectorAll<HTMLCanvasElement>("canvas.title")) {
      const { width, height } = c.getBoundingClientRect();
      if (!width || !height) continue;
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
      const ctx = c.getContext("2d");
      if (!ctx) continue;
      const text = c.dataset.char ?? "";
      const family = `"${c.dataset.font}"`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `100px ${family}`;
      const at100 = ctx.measureText(text);
      const inkW = at100.actualBoundingBoxLeft + at100.actualBoundingBoxRight;
      const inkH = at100.actualBoundingBoxAscent + at100.actualBoundingBoxDescent;
      if (!inkW || !inkH) continue;
      const size = 100 * Math.min((height * 0.66) / inkH, (width * 0.8) / inkW);
      ctx.font = `${size}px ${family}`;
      const m = ctx.measureText(text);
      ctx.fillStyle = getComputedStyle(c).color;
      ctx.fillText(
        text,
        width / 2 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2,
        height / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
      );
    }
  }
}
