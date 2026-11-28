// Choosing where to recite: a search box over the 114 surahs, then the ayahs
// of the one picked. Typing "2:255", "baqara 255" or "yasin" goes straight there.

import { ayahCount, search, surah, type SearchHit } from "./quran.ts";

export class PlacePicker {
  private readonly el: HTMLElement;
  private readonly anchor: HTMLElement;
  private readonly onPick: (surah: number, ayah: number) => void;
  private input!: HTMLInputElement;
  private list!: HTMLElement;
  private hits: SearchHit[] = [];
  private active = 0;
  private open = false;

  constructor(el: HTMLElement, anchor: HTMLElement, onPick: (surah: number, ayah: number) => void) {
    this.el = el;
    this.anchor = anchor;
    this.onPick = onPick;
    document.addEventListener("pointerdown", (e) => {
      if (this.open && !this.el.contains(e.target as Node) && !this.anchor.contains(e.target as Node)) this.close();
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(current: number): void {
    if (this.open) this.close();
    else this.show(current);
  }

  show(current: number): void {
    this.open = true;
    this.el.hidden = false;
    this.anchor.setAttribute("aria-expanded", "true");
    this.surahView(current);
  }

  close(): void {
    this.open = false;
    this.el.hidden = true;
    this.anchor.setAttribute("aria-expanded", "false");
    this.anchor.focus();
  }

  private surahView(current: number): void {
    this.el.innerHTML = `
      <div class="picker-head">
        <input class="search" type="search" placeholder="Surah, or 2:255" aria-label="Search surahs" autocomplete="off" spellcheck="false" />
      </div>
      <ul class="surahs" role="listbox"></ul>`;
    this.input = this.el.querySelector("input")!;
    this.list = this.el.querySelector("ul")!;
    this.input.addEventListener("input", () => this.filter());
    this.input.addEventListener("keydown", (e) => this.key(e));
    this.filter();
    const at = this.hits.findIndex((h) => h.surah === current);
    this.setActive(at < 0 ? 0 : at, "center");
    this.input.focus();
  }

  private filter(): void {
    this.hits = search(this.input.value);
    this.list.replaceChildren(
      ...this.hits.map((h, i) => {
        const s = surah(h.surah);
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.dataset.i = String(i);
        li.innerHTML = `<span class="num"></span><span class="name"></span><span class="ar" dir="rtl" lang="ar"></span><span class="count"></span>`;
        li.querySelector(".num")!.textContent = String(s.id);
        li.querySelector(".name")!.textContent = h.ayah ? `${s.name} · ${h.ayah}` : s.name;
        li.querySelector(".ar")!.textContent = s.arabic;
        li.querySelector(".count")!.textContent = h.ayah ? "" : `${s.words.length}`;
        li.addEventListener("click", () => this.choose(i, true));
        li.addEventListener("pointermove", () => this.setActive(i));
        return li;
      }),
    );
    if (this.hits.length === 0) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "No surah by that name";
      this.list.append(li);
    }
    this.setActive(0);
  }

  private setActive(i: number, block: ScrollLogicalPosition = "nearest"): void {
    this.active = Math.max(0, Math.min(this.hits.length - 1, i));
    for (const li of this.list.querySelectorAll("li")) li.classList.toggle("active", li.dataset.i === String(this.active));
    this.list.querySelector(".active")?.scrollIntoView({ block });
  }

  private key(e: KeyboardEvent): void {
    if (e.key === "ArrowDown") this.setActive(this.active + 1);
    else if (e.key === "ArrowUp") this.setActive(this.active - 1);
    else if (e.key === "Enter") this.choose(this.active, false);
    else if (e.key === "Escape") this.close();
    else return;
    e.preventDefault();
  }

  /** An ayah named in the search goes straight there; a surah opens its ayahs. */
  private choose(i: number, clicked: boolean): void {
    const h = this.hits[i];
    if (!h) return;
    if (h.ayah) return this.pick(h.surah, h.ayah);
    if (!clicked && ayahCount(h.surah) === 1) return this.pick(h.surah, 1);
    this.ayahView(h.surah);
  }

  private ayahView(id: number): void {
    const s = surah(id);
    this.el.innerHTML = `
      <div class="picker-head ayah-head">
        <button class="back" type="button" aria-label="All surahs"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
        <span class="name"></span><span class="ar" dir="rtl" lang="ar"></span>
      </div>
      <div class="ayahs" role="grid"></div>`;
    this.el.querySelector(".ayah-head .name")!.textContent = `${s.id}. ${s.name}`;
    this.el.querySelector(".ayah-head .ar")!.textContent = s.arabic;
    this.el.querySelector(".back")!.addEventListener("click", () => this.surahView(id));
    const grid = this.el.querySelector(".ayahs")!;
    for (let a = 1; a <= s.words.length; a++) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = String(a);
      b.addEventListener("click", () => this.pick(id, a));
      grid.append(b);
    }
    const first = grid.querySelector("button") as HTMLButtonElement;
    first.focus();
    grid.addEventListener("keydown", (e) => {
      const ke = e as KeyboardEvent;
      const buttons = [...grid.querySelectorAll("button")];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const cols = Math.round(grid.clientWidth / (buttons[0]?.offsetWidth || 1)) || 8;
      const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[ke.key];
      if (move !== undefined) {
        buttons[Math.max(0, Math.min(buttons.length - 1, at + move))]?.focus();
        ke.preventDefault();
      } else if (ke.key === "Escape" || ke.key === "Backspace") {
        this.surahView(id);
        ke.preventDefault();
      }
    });
  }

  private pick(s: number, a: number): void {
    this.close();
    this.onPick(s, a);
  }
}

