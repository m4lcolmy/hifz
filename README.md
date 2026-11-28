# Hifz

A desktop app for practising Quran memorisation. You recite from memory;
[Tilawa](https://tilawa.dev) listens, follows you word by word, and the app
shows on a real Mushaf page which words you said, which you got wrong and
which you skipped.

Everything runs on your machine. No audio leaves it.

![Al-Hujurat 49:13 recited with one wrong word: the recited ayah is shown, the wrong word is marked red, and the rest of the page is still hidden](docs/screenshot.png)

## What it is

A web app in a desktop window. The app itself is a page written in
TypeScript, HTML and CSS; [Electron](https://www.electronjs.org) gives it a
window of its own, the microphone and an icon in the applications menu.

- **Language:** TypeScript, built with Vite. No Python any more.
- **Listening:** Tilawa's model runs inside the page with ONNX Runtime
  (WebAssembly). Its files ship with the app, so it works offline.
- **The page:** the 604 pages of the Madinah Mushaf, drawn from the QCF4
  fonts in which every word is one glyph.
- **Same code everywhere:** it also runs in a browser (`npm run dev`), and the
  plan is to put the same build on Android and iPhone.

## The page

Words start hidden and appear as you recite them. **Correct recitation is not
marked**: a word you got right simply appears in the Mushaf's ink. Only the
exceptions carry a colour:

- **red** — a wrong word
- **amber** — a word you left out, or a passage you skipped
- **a red point** before a word — you added a word there

The ayah markers, the surah title and the bismillah are always shown, so the
shape of the page is there before you start.

## Where you are reciting

The app opens on Al-Fatiha with no place chosen. Press the microphone and
recite from anywhere: once Tilawa is sure where you are, the place appears in
the bottom-left corner and the page follows you.

**After that the app does not move you somewhere else on its own.** If you
start reciting a different passage, the page stays where it was and a small
note says *"You seem to be reciting Yusuf 12:70 — Go there"*. To change place:

- click the place in the bottom-left corner (or press **Ctrl+G**) and pick a
  surah and ayah — typing `2:255`, `baqara 255` or `yasin` goes straight there;
- or press **↺** to forget the place and let the app find it again.

Choosing the place first also helps with openings that occur in many places —
a basmala, or a phrase repeated across surahs.

When you stop and start again, the page starts clean and the ayahs you just
recited stay the place: recite them once more, or carry on from where you
stopped.

**Space** starts and stops listening. While you are not reciting, the arrow
keys turn the page.

## Running it

You need Node.js 20.12 or newer.

```bash
npm install
npm run fetch-model     # Tilawa's models (93 MB), checked against their sha256
./run.sh                # builds if needed, then opens the app
```

On Ubuntu 23.10 and newer, Electron's sandbox needs a one-time permission
(the same kind VS Code and Chrome install for themselves). Without it the app
aborts with *"The SUID sandbox helper binary was found, but is not configured
correctly"*:

```bash
sudo packaging/allow-sandbox.sh
```

`./run.sh` does the first two steps by itself if they have not been done, so
it is also what the desktop entry runs. To put Hifz in the applications menu:

```bash
cp packaging/hifz.desktop ~/.local/share/applications/
```

(`Exec=` in that file is an absolute path to this checkout; edit it if the
project lives somewhere else.)

Opened from the menu, there is no terminal to print to, so `run.sh` writes to
`~/.cache/hifz/launch.log` and shows a notification if it cannot start. It
uses your nvm Node when the system's is older than 20, as Ubuntu's is.

The same app runs in a browser, which is the quickest way to work on it:

```bash
npm run dev             # http://localhost:5173
```

## How it works

```
microphone → Tilawa (listener → tracker → checker) → src/recitation.ts → the Mushaf page
```

Tilawa's listener is a streaming Zipformer model that hears phonemes, not
text, every 40 ms. Its tracker places those phonemes in the Quran, and its
checker decides when a word was wrong, left out, added or skipped. The app
takes Tilawa's judgement as it is and adds one thing, in
[src/recitation.ts](src/recitation.ts): which of Tilawa's positions belong on
the page. That is where the "does not move you" rule lives, along with
ignoring the half-second leaps Tilawa's tracker makes to similar phrases.

The desktop computer runs the `full` model (68 MB); a phone or a device with
under 4 GB of memory gets `lite` (25 MB). Tilawa picks.

### What Tilawa is for

Tilawa's V1 model judges *words*: wrong, omitted, added, skipped. It does not
judge letters, harakat or tajweed, so a ف said for a و is not something it
looks for. What it catches on the recordings here, and how quiet it stays on
learners' voices, is in [MEASUREMENTS.md](MEASUREMENTS.md).

## Phones

The app is plain web code with no desktop-only parts: Electron
([electron/main.cjs](electron/main.cjs)) only gives it a window and a
microphone permission. The plan for Android and iPhone is to wrap the same
build with Capacitor. Two things are still to be found out there: Tilawa's
own speed and memory on phones have not been measured yet, and whether
onnxruntime can use more than one thread inside the iPhone's WebView.

## Testing

```bash
npm test                # unit tests: the place rule, and that Tilawa and the Mushaf count words alike
npm run typecheck
npm run eval            # replays tests/records through Tilawa and the page
npm run eval -- --placed           # the same, with the place chosen first
npm run eval -- --lite             # the phone model
```

`tests/records/` holds hand-made recordings with deliberate mistakes; what
each contains is in [tests/records/expectations.json](tests/records/expectations.json).
In development, a recording can be played through the real page from the
browser console:

```js
await hifz.replay("tests/records/surah hujurat 13 mistake in (و انثا).flac")
```

## Layout

```
src/
  main.ts          the window: page, bar, keyboard
  recitation.ts    Tilawa's events → what each word shows; the place rule
  listener.ts      loading Tilawa from local files, and the microphone
  mushaf.ts        drawing a page from the QCF4 glyph fonts
  picker.ts        choosing a surah and ayah
  quran.ts         surahs, ayahs, words and pages
public/qcf/        the Mushaf: 604 pages of glyph data, and the fonts
public/tilawa/     Tilawa's models and runtime (downloaded, not committed)
electron/          the desktop window
scripts/           fetch-model, build-index, eval-recordings
tests/             unit tests and recordings
```

## Credits

- Recitation engine: [Tilawa](https://github.com/yazinsai/tilawa) — code MIT,
  listener model CC BY 4.0. Credit: Tilawa (tilawa.dev), trained on tlog
  (Tarteel, CC-BY) and Quranic Universal Ayahs (QUD Technologies, CC-BY),
  distilled from `obadx/muaalem-model-v3_2` (MIT), using the
  `quran-transcript` phoneme inventory (MIT); Quran text from Tanzil. Full
  notices in `node_modules/@tilawa/core/NOTICE.md`.
- Mushaf glyphs: the QCF4 fonts of the King Fahd Glorious Quran Printing
  Complex.
