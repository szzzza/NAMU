import * as fs from "fs";
import * as path from "path";
import * as assert from "assert";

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
console.log("🚀 RUNNING A4 COMPOSITION VERIFICATION");
console.log("======================================================================");

test("Canvas is always 1240 × 1754 (Portrait)", code.includes("const A4_WIDTH = 1240;") && code.includes("const A4_HEIGHT = 1754;") && !code.includes("a4Canvas.width = A4_HEIGHT;"));
test("Canvas never becomes 1754 × 1240", !code.includes("a4Canvas.width = 1754;") && !code.includes("A4_WIDTH = 1754"));
test("Final file is image/jpeg", code.includes('type: "image/jpeg"'));
test("Final filename ends in .jpg", code.includes('"residence-card-composition.jpg"'));
test("Only the final JPG reaches onSave", code.includes("onSave(cardType, finalFile, null"));
test("JPEG quality is 0.92", code.includes('}, "image/jpeg", 0.92);'));
test("Front crop is upper-center (targetY is SLOT_HEIGHT / 2)", code.includes('drawCentered(frontImg, SLOT_HEIGHT / 2'));
test("Back crop is lower-center (targetY is SLOT_HEIGHT + SLOT_HEIGHT / 2)", code.includes('drawCentered(backImg, SLOT_HEIGHT + SLOT_HEIGHT / 2'));
test("Single-side output remains portrait and centered (targetY is A4_HEIGHT / 2)", code.includes('drawCentered(frontImg, A4_HEIGHT / 2') && code.includes('drawCentered(backImg, A4_HEIGHT / 2'));

console.log(`\nResults: ${passed} / ${total} passed`);
if (passed !== total) process.exit(1);
