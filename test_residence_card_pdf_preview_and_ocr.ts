import * as fs from "fs";
import * as path from "path";
import * as assert from "assert";

// ANSI colors for beautiful CLI output
const colors = {
  reset: "\x1b[0m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  cyan: "\x1b[36m",
  yellow: "\x1b[33m",
  magenta: "\x1b[35m",
  bold: "\x1b[1m"
};

console.log(`${colors.bold}${colors.magenta}======================================================================`);
console.log(`🚀 RUNNING AUTOMATED VERIFICATION SUITE FOR RECOVERY STAGE R1-U1-FIX5`);
console.log(`======================================================================${colors.reset}\n`);

let passedTests = 0;
let failedTests = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passedTests++;
    console.log(`  ✅ ${colors.green}PASS:${colors.reset} ${name}`);
  } catch (err: any) {
    failedTests++;
    console.error(`  ❌ ${colors.red}FAIL:${colors.reset} ${name}`);
    console.error(`     ${colors.yellow}Reason:${colors.reset} ${err.message || err}\n`);
  }
}

const modalPath = path.join(process.cwd(), "src/components/document-ocr/ResidenceCardUploadModal.tsx");
assert.ok(fs.existsSync(modalPath), "ResidenceCardUploadModal.tsx should exist");
const code = fs.readFileSync(modalPath, "utf-8");

async function main() {
  // 1. PDF Pipeline: renderPdfPageToBlob
  await runTest("PDF render conversion helper is implemented", () => {
    assert.ok(code.includes("async function renderPdfPageToBlob"), "renderPdfPageToBlob helper must be defined");
    assert.ok(code.includes("pdfjsLib.getDocument"), "pdfjsLib.getDocument must be used to load PDF bytes");
    assert.ok(code.includes("canvas.getContext(\"2d\")"), "canvas.getContext('2d') must be used to render the viewport");
    assert.ok(code.includes("canvas.toBlob"), "canvas.toBlob must be used to output standard PNG images");
  });

  // 2. State definitions for PDF support
  await runTest("PDF page and state hooks are correctly declared", () => {
    assert.ok(code.includes("const [frontPdfPage, setFrontPdfPage] = useState<number>(1);"), "frontPdfPage hook must be declared");
    assert.ok(code.includes("const [frontPdfPageCount, setFrontPdfPageCount] = useState<number>(0);"), "frontPdfPageCount hook must be declared");
    assert.ok(code.includes("const [frontPdfLoading, setFrontPdfLoading] = useState<boolean>(false);"), "frontPdfLoading hook must be declared");
    assert.ok(code.includes("const [frontPdfError, setFrontPdfError] = useState<string | null>(null);"), "frontPdfError hook must be declared");
    assert.ok(code.includes("const [frontPreparedFile, setFrontPreparedFile] = useState<File | null>(null);"), "frontPreparedFile hook must be declared");
    
    assert.ok(code.includes("const [backPdfPage, setBackPdfPage] = useState<number>(1);"), "backPdfPage hook must be declared");
    assert.ok(code.includes("const [backPdfPageCount, setBackPdfPageCount] = useState<number>(0);"), "backPdfPageCount hook must be declared");
    assert.ok(code.includes("const [backPdfLoading, setBackPdfLoading] = useState<boolean>(false);"), "backPdfLoading hook must be declared");
    assert.ok(code.includes("const [backPdfError, setBackPdfError] = useState<string | null>(null);"), "backPdfError hook must be declared");
    assert.ok(code.includes("const [backPreparedFile, setBackPreparedFile] = useState<File | null>(null);"), "backPreparedFile hook must be declared");
  });

  // 3. Status mapping contains all required states
  await runTest("Status mapping handles preparing and not_started correctly", () => {
    assert.ok(code.includes("status === \"preparing\""), "preparing status displaying logic must exist");
    assert.ok(code.includes("status === \"not_started\""), "not_started status displaying logic must exist");
    assert.ok(code.includes("PDF 페이지를 준비하고 있습니다."), "PDF loading helper label must be rendered");
  });

  // 4. File selection resets PDF-specific states and invalidates OCR draft values
  await runTest("Selecting new files clears PDF states and resets OCR fields", () => {
    // Front card select reset
    assert.ok(code.includes("setFrontPdfPage(1)"), "front file selection resets page index to 1");
    assert.ok(code.includes("setFrontPdfPageCount(0)"), "front file selection resets page count to 0");
    assert.ok(code.includes("setFrontPdfError(null)"), "front file selection resets error state");
    assert.ok(code.includes("setFrontPdfLoading(false)"), "front file selection resets loading indicator");
    assert.ok(code.includes("setFrontPreparedFile(null)"), "front file selection resets prepared file draft");
    
    // Front card select resets OCR fields to blank and clears edits
    assert.ok(code.includes("customerName: \"\""), "front file selection clears draft customerName");
    assert.ok(code.includes("customerBirthDate: \"\""), "front file selection clears draft customerBirthDate");
    assert.ok(code.includes("setUserEditedKeys({})"), "front file selection resets manual edits tracking");
  });

  // 5. Changing page resets status to not_started, clears old fields but preserves the original file reference
  await runTest("Changing PDF page invalidates previous recognition and clears state but keeps original file", () => {
    assert.ok(code.includes("setFrontPdfPage(val)"), "onChange handler must update current front page");
    assert.ok(code.includes("setFrontStatus(\"not_started\")"), "onChange handler must reset status to not_started");
    assert.ok(code.includes("setReviewedFields(prev => ({"), "onChange handler must reset reviewed fields");
    assert.ok(code.includes("setUserEditedKeys({})"), "onChange handler must clear manual edits state");
  });

  // 6. Explicit '인식' (Recognize) button acts as a trigger
  await runTest("Explicit 인식 button acts as a trigger and processes the prepared image", () => {
    // Must trigger rendering/OCR on click rather than on file drop/select
    assert.ok(code.includes("onClick={() => handleOcrClick(false)}"), "Explicit 인식 click handler must trigger OCR");
    assert.ok(code.includes(".endsWith(\".pdf\")") || code.includes("application/pdf"), "Check if file is PDF");
    assert.ok(code.includes("renderPdfPageToBlob"), "Render the PDF to blob on OCR trigger");
    assert.ok(code.includes("frontPreparedFile") || code.includes("frontFile"), "Uses original raw file or prepared file");
  });

  // 7. Session/cancellation support prevents race conditions
  await runTest("Race condition protection is implemented via unique session ref", () => {
    assert.ok(code.includes("currentOcrSessionRef.current"), "OCR session reference must be checked and set");
  });

  // 8. Explicit '저장' (Save) button saves original files without automatic OCR
  await runTest("Clicking 저장 without recognition saves the original files untouched", () => {
    assert.ok(code.includes("onClick={handleSelectionSave}"), "Clicking save runs handleSelectionSave");
    assert.ok(code.includes("handleSelectionSave"), "handleSelectionSave function is implemented");
    assert.ok(code.includes("onSave(cardType, frontFile, backFile"), "Selection save calls onSave prop with raw original files");
  });

  console.log(`\n${colors.bold}${colors.magenta}======================================================================`);
  console.log(`📊 VERIFICATION REPORT:`);
  console.log(`   Passed tests: ${colors.green}${passedTests}${colors.reset}`);
  console.log(`   Failed tests: ${colors.red}${failedTests}${colors.reset}`);
  console.log(`======================================================================${colors.reset}\n`);

  if (failedTests > 0) {
    process.exit(1);
  } else {
    console.log(`🎉 ${colors.bold}${colors.green}ALL VERIFICATION CHECKS SUCCESSFULLY PASSED!${colors.reset}`);
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("Fatal error during verification:", err);
  process.exit(1);
});
