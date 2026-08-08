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
console.log("🚀 RUNNING COMPOSITE SAVE VERIFICATION");
console.log("======================================================================");

test("detectAndCropCard helper exists", code.includes("async function detectAndCropCard("));
test("composeA4 helper exists", code.includes("async function composeA4("));
test("composeA4 canvas width is 1240", code.includes("A4_WIDTH = 1240"));
test("composeA4 canvas height is 1754", code.includes("A4_HEIGHT = 1754"));
test("final composed file MIME type is image/jpeg", code.includes('type: "image/jpeg"'));
test("final filename pattern is residence-card-composition.jpg", code.includes('"residence-card-composition.jpg"'));
test("handleSelectionSave uses composeA4", code.includes("composeA4(resolvedFront, resolvedBack)"));
test("handleSelectionSave passes finalFile as front, null as back", code.includes("onSave(cardType, finalFile, null, false, null)"));
test("handleReviewSave uses composeA4", code.includes("composeA4(resolvedFront, resolvedBack)"));
test("handleReviewSave passes finalFile as front, null as back", code.includes("onSave(cardType, finalFile, null, true, reviewedFields)"));
test("PDF conversion failure prevents save (catch block preserved)", code.includes('catch (err: any) {') && code.includes('alert(err.message || "PDF 페이지를 PNG로 변환하지 못했습니다.");'));

console.log(`\nResults: ${passed} / ${total} passed`);
if (passed !== total) process.exit(1);
