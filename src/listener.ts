// Tilawa, loaded from files that ship with the app, and the microphone.
//
// Nothing is fetched from tilawa.dev: `public/tilawa/` mirrors its layout
// (scripts/fetch-model.mjs fills it) and is served next to the page. The SDK
// checks every model against the sha256 in its own registry.

import { memoryStorage, type EngineEvent, type LoadStage, type TilawaSession } from "@tilawa/core";
import { createTilawa, prepareMicrophone, type Microphone, type Tilawa } from "@tilawa/core/web";

export interface Loading {
  stage: LoadStage;
  fraction: number;
}

export class Listener {
  private tilawa: Tilawa | null = null;
  private session: TilawaSession | null = null;
  private mic: Microphone | null = null;

  get ready(): boolean {
    return this.tilawa !== null;
  }

  get listening(): boolean {
    return this.mic !== null;
  }

  /** Which model is running, for the status line's tooltip. */
  get model(): string {
    const m = this.tilawa?.model;
    return m ? `${m.id}@${m.version} (${m.tier}, ${m.backend})` : "";
  }

  async load(onProgress: (p: Loading) => void): Promise<void> {
    this.tilawa = await createTilawa({
      assetBase: new URL("tilawa/", document.baseURI).href,
      // The files are local: caching them a second time in the Cache API buys nothing.
      storage: memoryStorage(),
      // Full on a desktop; lite on a phone without WebGPU or a device under 4 GB.
      tier: "auto",
      onProgress: (p) => onProgress({ stage: p.stage, fraction: p.fraction }),
    });
  }

  /**
   * Must be called from inside the click that starts listening: Safari on iOS
   * only lets audio start during a user gesture.
   */
  async start(onEvent: (e: EngineEvent) => void, onLevel?: (db: number) => void): Promise<void> {
    if (!this.tilawa) throw new Error("Tilawa is not loaded yet");
    const prepared = prepareMicrophone();
    // Always free recitation: the app decides which of Tilawa's places count (src/recitation.ts).
    const session = this.tilawa.startFreeRecitation();
    session.subscribe(onEvent);
    try {
      this.mic = await this.tilawa.listen(session, { prepared, onLevel });
      this.session = session;
    } catch (e) {
      session.dispose();
      throw e;
    }
  }

  /** Feed a recording through a fresh session instead of the microphone (development, tests). */
  async replay(samples: Float32Array, sampleRate: number, onEvent: (e: EngineEvent) => void): Promise<void> {
    if (!this.tilawa) throw new Error("Tilawa is not loaded yet");
    const session = this.tilawa.startFreeRecitation();
    session.subscribe(onEvent);
    const chunk = Math.round(sampleRate * 0.3);
    for (let i = 0; i < samples.length; i += chunk) void session.pushAudio(samples.subarray(i, i + chunk), sampleRate);
    await session.end();
    session.dispose();
  }

  /** Stop the microphone and let Tilawa decide every mistake still open. */
  async stop(): Promise<void> {
    const mic = this.mic;
    const session = this.session;
    this.mic = null;
    this.session = null;
    if (mic) await mic.stop();
    session?.dispose();
  }
}
