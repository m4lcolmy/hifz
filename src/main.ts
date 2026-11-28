// The window: a Mushaf page above, a bar below.
//
//   left   where you are reciting (the place picker) and "start again"
//   centre listen / stop
//   right  what the app is doing
//
// The app opens on Al-Fatiha with no place chosen. Reciting finds the place by
// itself; after that it is kept until you choose another one or start again.

import "./styles.css";
import { Listener } from "./listener.ts";
import { MushafView } from "./mushaf.ts";
import { PlacePicker } from "./picker.ts";
import { PAGE_COUNT, label, pageOf, surah } from "./quran.ts";
import { Recitation } from "./recitation.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const view = new MushafView($("stage"));
const recitation = new Recitation();
const listener = new Listener();
const listenBtn = $<HTMLButtonElement>("listen");
const placeBtn = $<HTMLButtonElement>("place");
const placeLabel = $("place-label");
const status = $("status");
const dot = $("dot");
const toast = $("toast");

/** The surah the place button names when nothing has been heard yet. */
let browsing = { surah: 1, ayah: 1 };
let dismissed: string | null = null;
let error: string | null = null;
let loading: string | null = "Loading…";
let busy = false;

const picker = new PlacePicker($("picker"), placeBtn, (s, a) => void choosePlace(s, a));

// ── Rendering ────────────────────────────────────────────────────────

function render(): void {
  const where = recitation.position;
  const phase = recitation.phase;

  if (where) browsing = { surah: where.surah, ayah: where.ayah };
  placeLabel.textContent =
    phase === "searching" ? `${surah(browsing.surah).name}` : label(browsing.surah, browsing.ayah);
  placeBtn.classList.toggle("chosen", phase !== "searching");

  let text: string;
  let state: "idle" | "live" | "busy" | "error";
  if (error) [text, state] = [error, "error"];
  else if (loading) [text, state] = [loading, "busy"];
  else if (!listener.listening) [text, state] = ["Ready", "idle"];
  else if (phase === "searching") [text, state] = ["Listening for your place…", "busy"];
  else if (phase === "placed") [text, state] = [`Waiting for ${label(browsing.surah, browsing.ayah)}`, "live"];
  else [text, state] = [label(browsing.surah, browsing.ayah), "live"];
  status.textContent = text;
  status.title = listener.model;
  status.dataset.state = state;
  dot.dataset.state = state;

  listenBtn.disabled = !listener.ready || busy;
  listenBtn.classList.toggle("on", listener.listening);
  listenBtn.title = listener.listening ? "Stop (Space)" : "Start listening (Space)";

  const away = recitation.elsewhere;
  const awayKey = away ? `${away.surah}:${away.ayah}` : null;
  if (away && awayKey !== dismissed) {
    toast.hidden = false;
    toast.innerHTML = `<span></span><button type="button" class="go">Go there</button><button type="button" class="x" aria-label="Dismiss">✕</button>`;
    toast.querySelector("span")!.textContent = `You seem to be reciting ${label(away.surah, away.ayah)}`;
    toast.querySelector(".go")!.addEventListener("click", () => recitation.moveToElsewhere());
    toast.querySelector(".x")!.addEventListener("click", () => {
      dismissed = awayKey;
      render();
    });
  } else {
    toast.hidden = true;
  }

  // Follow the reciter onto the next page, and paint whatever page is up.
  if (where) {
    const p = pageOf(where.surah, where.ayah);
    if (p !== view.page) void view.show(p).then(paint);
  }
  paint();
}

function paint(): void {
  view.paint((w) => recitation.state(w));
}

recitation.subscribe(render);

// ── Actions ──────────────────────────────────────────────────────────

async function toggleListening(): Promise<void> {
  if (busy || !listener.ready) return;
  busy = true;
  error = null;
  try {
    if (listener.listening) {
      await listener.stop();
    } else {
      // A finished take starts clean, keeping the place if one was chosen.
      if (recitation.phase === "following") recitation.placeAt(browsing.surah, browsing.ayah);
      else if (recitation.phase === "searching") recitation.reset();
      await listener.start((e) => recitation.handle(e));
    }
  } catch (e) {
    error = micMessage(e);
  } finally {
    busy = false;
    render();
  }
}

async function choosePlace(s: number, a: number): Promise<void> {
  const wasListening = listener.listening;
  if (wasListening) await listener.stop();
  recitation.placeAt(s, a);
  dismissed = null;
  await view.show(pageOf(s, a));
  render();
  if (wasListening) await toggleListening();
}

async function startAgain(): Promise<void> {
  const wasListening = listener.listening;
  if (wasListening) await listener.stop();
  recitation.reset();
  dismissed = null;
  render();
  if (wasListening) await toggleListening();
}

function micMessage(e: unknown): string {
  const reason = (e as { reason?: string })?.reason;
  if (reason === "denied") return "Microphone permission denied";
  if (reason === "unavailable") return "No microphone found";
  if (reason === "insecure-context") return "Microphone needs https or localhost";
  return e instanceof Error ? e.message : String(e);
}

function turnPage(delta: number): void {
  if (listener.listening) return; // while reciting, the page follows the reciter
  const next = Math.max(1, Math.min(PAGE_COUNT, view.page + delta));
  void view.show(next).then(paint);
}

listenBtn.addEventListener("click", () => void toggleListening());
placeBtn.addEventListener("click", () => picker.toggle(browsing.surah));
$("restart").addEventListener("click", () => void startAgain());

document.addEventListener("keydown", (e) => {
  if (picker.isOpen || (e.target as HTMLElement).closest("input, textarea")) return;
  if (e.key === " " && !e.repeat) {
    e.preventDefault();
    void toggleListening();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
    e.preventDefault();
    picker.show(browsing.surah);
  } else if (e.key === "ArrowLeft") turnPage(+1); // a Mushaf opens right to left
  else if (e.key === "ArrowRight") turnPage(-1);
});

// In development, `await hifz.replay("tests/records/surah kawthar 1.flac")`
// runs a recording through the real page, as if it had been recited.
if (import.meta.env.DEV) {
  Object.assign(window, {
    hifz: {
      recitation,
      async replay(url: string, place?: [number, number]) {
        const bytes = await (await fetch(new URL(url, document.baseURI))).arrayBuffer();
        const ctx = new AudioContext();
        const audio = await ctx.decodeAudioData(bytes);
        await ctx.close();
        if (place) recitation.placeAt(...place);
        else recitation.reset();
        const t0 = performance.now();
        await listener.replay(audio.getChannelData(0), audio.sampleRate, (e) => recitation.handle(e));
        return { seconds: audio.duration, ms: Math.round(performance.now() - t0), model: listener.model, mistakes: recitation.mistakes() };
      },
    },
  });
}

// ── Start ────────────────────────────────────────────────────────────

render();
void view.show(1).then(paint);
listener
  .load((p) => {
    loading =
      p.stage === "model"
        ? `Loading model ${Math.round(p.fraction * 100)}%`
        : p.stage === "warmup"
          ? "Starting the model…"
          : "Loading Quran reference…";
    render();
  })
  .then(() => {
    loading = null;
    render();
  })
  .catch((e: unknown) => {
    loading = null;
    error = `Could not load Tilawa: ${e instanceof Error ? e.message : String(e)}`;
    console.error(e);
    render();
  });
