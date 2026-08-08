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
console.log("🚀 RUNNING FIX6B-A VERIFICATION");
console.log("======================================================================");

test("detectAndCropCard signature returns { blob: Blob; isCropped: boolean }", code.includes("async function detectAndCropCard(blob: Blob): Promise<{ blob: Blob; isCropped: boolean }>"));
test("Crop status state exists", code.includes("const [frontCropStatus, setFrontCropStatus] = useState") && code.includes("const [backCropStatus, setBackCropStatus] = useState"));
test("Crop status fallback message exists", code.includes("등록증 영역을 정확히 찾지 못했습니다. 원본 이미지로 인식합니다."));
test("Crop status success message exists", code.includes("등록증 영역 자동 크롭 완료"));
test("File change invalidates crop state", code.includes('setFrontCropStatus("idle")'));

const composeA4Body = code.split('async function composeA4')[1].split('export function ResidenceCardUploadModal')[0];
test("composeA4 uses cropped blobs directly (no second crop)", !composeA4Body.includes('detectAndCropCard'));

test("resolveFileToSave returns prepared (cropped) file", code.includes("const preparedFile = side === \"front\" ? frontPreparedFile : backPreparedFile;") && code.includes("if (preparedFile) {"));
test("PDF render calls detectAndCropCard", code.includes("processFile(blob"));
test("Image input calls detectAndCropCard", code.includes("processFile(frontFile") || code.includes("processFile(backFile"));

console.log(`\nResults: ${passed} / ${total} passed`);
if (passed !== total) process.exit(1);
