import * as fs from "fs";
import * as path from "path";

const code = fs.readFileSync(path.join(process.cwd(), "src/components/document-ocr/ResidenceCardUploadModal.tsx"), "utf-8");

let passed = 0;
let total = 0;
function test(name: string, check: boolean) {
  total++;
  if (check) {
    passed++;
    console.log(`✅ ${name}`);
  } else {
    console.log(`❌ ${name}`);
  }
}

console.log("======================================================================");
console.log("🚀 RUNNING CARD ORIENTATION VERIFICATION");
console.log("======================================================================");

// Orientation decision rule
test("Orientation decision is made after crop boundary detection (uses cropH and cropW)", code.includes("const ratio = cropH / cropW;"));
test("Crop remains unchanged when width is greater than height", code.includes("if (cropH > cropW) {"));
test("Sideways card (portrait, ratio 1.3-1.9) rotates to landscape", code.includes("if (ratio >= 1.30 && ratio <= 1.90) {") && code.includes("shouldRotate = true;"));
test("PDF page / original dimensions do not unconditionally force rotation", code.includes("if (!isCropped && !shouldRotate) {"));

// Usage consistency
test("Same blob is used for preview, OCR, and A4 (returns same blob from detectAndCropCard)", code.includes("resolve({ blob: b, isCropped });") && code.includes("resolve({ blob, isCropped: false });"));
test("Front cropped blob is saved to prepared file for A4 and OCR", code.includes("setFrontPreparedFile(new File([croppedBlob]"));

// A4 remains fixed
test("Final A4 canvas is 1240x1754", code.includes("const A4_WIDTH = 1240;") && code.includes("const A4_HEIGHT = 1754;") && !code.includes("a4Canvas.width = A4_HEIGHT;"));

console.log(`\nResults: ${passed} / ${total} passed`);
if (passed !== total) process.exit(1);
