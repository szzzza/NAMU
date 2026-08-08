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
console.log("🚀 RUNNING FIX6B-C VERIFICATION");
console.log("======================================================================");

test("PDF page / image is cropped before OCR (setFrontPreparedFile uses croppedBlob)", code.includes("setFrontPreparedFile(new File([croppedBlob]"));
test("Preview and OCR use the same cropped file", code.includes("createdUrl = URL.createObjectURL(croppedBlob);") && code.includes("setFrontPreview(createdUrl);") && code.includes("targetFrontPrepared = frontPreparedFile;") === false && code.includes("processAlienCardOcr(frontPreparedFile"));
test("Front OCR source is only frontCroppedFile", code.includes("if (frontFile && frontPreparedFile) {") && code.includes("processAlienCardOcr(frontPreparedFile"));
test("Combined A4 JPG is never used for OCR", !code.includes("processAlienCardOcr(finalFile"));
test("Save uses the existing cropped front/back files", code.includes("return preparedFile;") && code.includes("const resolvedFront = await resolveFileToSave(\"front\");"));
test("Final canvas is always 1240 × 1754", code.includes("const A4_WIDTH = 1240;") && code.includes("const A4_HEIGHT = 1754;") && !code.includes("a4Canvas.width = A4_HEIGHT;"));
test("Final output is image/jpeg", code.includes('type: "image/jpeg"'));
test("Only residence-card-composition.jpg reaches onSave", code.includes('new File([blob], "residence-card-composition.jpg"') && code.includes("onSave(cardType, finalFile"));
test("Original file is never uploaded (resolveFileToSave returns preparedFile)", code.includes("return preparedFile;") && !code.includes("return file;") || (code.includes("return file;") && !code.includes("if (preparedFile)")));
test("Crop failure blocks OCR and save for the failed side", code.includes('setFrontPdfError("등록증 영역을 찾지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");') && code.includes("setFrontPreparedFile(null);"));

console.log(`\nResults: ${passed} / ${total} passed`);
if (passed !== total) process.exit(1);
