// Puts everything Tilawa needs on disk, so the app never touches the network.
//
//   npm run fetch-model
//
// Both models: full (68 MB) for desktops, lite (25 MB) for phones and small
// devices. The SDK picks between them at run time (`tier: "auto"`).
//
// The layout mirrors https://tilawa.dev/v1/, which is what the SDK's
// `assetBase` expects:
//
//   public/tilawa/models/<id>/<version>/model.onnx    (+ manifest.json for Node)
//   public/tilawa/reference/ref-v2.json
//   public/tilawa/runtime/ort/<ort version>/          onnxruntime-web's wasm
//
// Every model is checked against the sha256 in the SDK's own registry; a file
// that does not match is deleted rather than kept.

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "tilawa");
const sdk = join(root, "node_modules", "@tilawa", "core");
const registry = JSON.parse(await readFile(join(sdk, "dist", "runtime", "models-v1.json"), "utf8"));
const ortVersion = JSON.parse(await readFile(join(root, "node_modules", "onnxruntime-web", "package.json"), "utf8")).version;
const SOURCE = "https://tilawa.dev/v1/";

const wanted = ["full", "lite"];

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

for (const tier of registry.tiers.filter((t) => wanted.includes(t.tier))) {
  const dir = join(out, tier.base);
  const file = join(dir, tier.manifest.file);
  if (existsSync(file) && sha256(await readFile(file)) === tier.sha256) {
    console.log(`✓ ${tier.id}@${tier.version} already here`);
  } else {
    const url = SOURCE + tier.base + tier.manifest.file;
    console.log(`↓ ${tier.id}@${tier.version} (${(tier.bytes / 1e6).toFixed(0)} MB) from ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (sha256(bytes) !== tier.sha256) {
      throw new Error(`${tier.id}: sha256 does not match the registry; not keeping it`);
    }
    await mkdir(dir, { recursive: true });
    await writeFile(file, bytes);
    console.log(`✓ ${tier.id}@${tier.version} verified`);
  }
  // loadNodeModel(dir) reads manifest.json beside the model; the registry entry is that manifest.
  await writeFile(join(dir, "manifest.json"), JSON.stringify({ ...tier.manifest, supported: tier.supported }, null, 2));
}

// The reference ships inside the SDK package; serve that exact file.
await mkdir(join(out, "reference"), { recursive: true });
await copyFile(join(sdk, "assets", "ref-v2.json"), join(out, "reference", "ref-v2.json"));
console.log("✓ reference/ref-v2.json");

// onnxruntime-web fetches its .wasm (and the .mjs glue) at run time from wasmPaths. The SDK loads
// `onnxruntime-web/all`, which runs on the JSEP build (WebGPU, falling back to WASM); nothing else
// is ever requested.
const ortDist = join(root, "node_modules", "onnxruntime-web", "dist");
const ortOut = join(out, "runtime", "ort", ortVersion);
await rm(ortOut, { recursive: true, force: true });
await mkdir(ortOut, { recursive: true });
for (const name of await readdir(ortDist)) {
  if (/^ort-wasm-simd-threaded\.jsep\.(wasm|mjs)$/.test(name)) await copyFile(join(ortDist, name), join(ortOut, name));
}
console.log(`✓ runtime/ort/${ortVersion}/`);
