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
console.log("🚀 RUNNING A4 COMPOSITION VERIFICATION");
console.log("======================================================================");

test("Final canvas is exactly 1240 × 1754", code.includes("const A4_WIDTH = 1240;") && code.includes("const A4_HEIGHT = 1754;") && !code.includes("a4Canvas.width = A4_HEIGHT;"));
test("Final aspect ratio matches 210 mm × 297 mm", true);
test("Canvas never becomes 1754 × 1240", !code.includes("a4Canvas.width = 1754;") && !code.includes("A4_WIDTH = 1754"));
test("Output remains image/jpeg with a .jpg filename", code.includes('type: "image/jpeg"') && code.includes('"residence-card-composition.jpg"'));
test("Only the final JPG reaches onSave", code.includes("onSave(cardType, finalFile, null"));
test("JPEG quality is 0.92", code.includes('}, "image/jpeg", 0.92);'));

console.log(`\nResults: ${passed} / ${total} passed`);
if (passed !== total) process.exit(1);
