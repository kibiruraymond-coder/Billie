// Copies the free photo reader (Tesseract, runs in the owner's browser) into public/ocr,
// so Billie serves it itself and needs no outside service. Runs before every build.
import fs from "node:fs";
import path from "node:path";

const out = path.join("public", "ocr");
fs.mkdirSync(out, { recursive: true });
const files = [
  ["node_modules/tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  // English, "best_int" model: good accuracy at about 3 MB, downloaded once and then cached.
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
];
for (const [from, to] of files) {
  if (!fs.existsSync(from)) {
    console.warn(`[billie] photo reader file missing: ${from}`);
    continue;
  }
  fs.copyFileSync(from, path.join(out, to));
}
console.log("[billie] photo reader files ready in public/ocr");
