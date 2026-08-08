import * as ocrService from "./src/services/ocr/passportOcrService";
import * as mrzParser from "./src/utils/mrzParser";
import * as imagePreproc from "./src/services/ocr/imagePreprocessing";
import * as ocrWorkerService from "./src/services/ocr/ocrWorkerService";

// We will mock the dependencies and call processPassportOcr
const originalParseTd3Mrz = mrzParser.parseTd3Mrz;
const originalCreateChnRecoveryCrops = imagePreproc.createChnRecoveryCrops;

let mockMrzReturn: any = null;
let mockRecognizeReturn: string = "";
let mockRecoveryResult: string = "";

(mrzParser as any).parseTd3Mrz = () => mockMrzReturn;
(imagePreproc as any).createChnRecoveryCrops = async () => ({
  labelAndDateBlob: new Blob(),
  redChannelLabelAndDateBlob: new Blob(),
  narrowRowBlob: new Blob(),
  redChannelNarrowRowBlob: new Blob(),
});
(imagePreproc as any).preprocessImage = async () => ({ preprocessedBlob: new Blob() });

(ocrWorkerService as any).OcrSession = class {
  async init() {}
  async getParameters() { return {}; }
  async setParameters() {}
  async recognize(blob: any) {
    // If it's a recovery crop, return the recovery mock
    if (blob && blob.size === 0) {
      return mockRecoveryResult;
    }
    return mockRecognizeReturn;
  }
  async terminate() {}
}

async function runTest(name: string, mrz: any, ocrText: string, recText: string) {
  mockMrzReturn = mrz;
  mockRecognizeReturn = ocrText;
  mockRecoveryResult = recText;
  
  const res = await ocrService.processPassportOcr(new File([], "test.jpg"));
  return res.ocrDiagnostic;
}

async function main() {
  let passed = 0;
  let failed = 0;

  function assert(cond: boolean, msg: string) {
    if (cond) { passed++; console.log("[PASS]", msg); }
    else { failed++; console.log("[FAIL]", msg); }
  }

  // 1. Nepal uses global primary result, skips CHN recovery
  const d1 = await runTest(
    "Nepal",
    { isValid: true, nationality: "NPL", birthDate: "1978-06-20", passportExpiryDate: "2025-07-29" },
    "Date of Issue\n30 JUL 2015",
    ""
  );
  assert(d1.primarySucceeded === true, "Nepal uses the global primary result.");
  assert(d1.primaryValue === "2015-07-30", "Nepal extracted correct date.");
  assert(d1.recoveryRequested === false, "Successful global primary skips CHN recovery.");

  // 2. Failed NPL primary does not request CHN recovery
  const d2 = await runTest(
    "Failed NPL",
    { isValid: true, nationality: "NPL", birthDate: "1978-06-20", passportExpiryDate: "2025-07-29" },
    "Garbage",
    ""
  );
  assert(d2.primarySucceeded === false, "Failed NPL primary fails.");
  assert(d2.recoveryRequested === false, "Failed NPL primary does not request CHN recovery.");

  // 3. Failed CHN primary requests CHN recovery
  const d3 = await runTest(
    "Failed CHN",
    { isValid: true, nationality: "CHN", birthDate: "1980-01-01", passportExpiryDate: "2030-01-01" },
    "Garbage",
    "签发日期 Date of issue\n18 JAN 2019"
  );
  assert(d3.primarySucceeded === false, "Failed CHN primary fails.");
  assert(d3.recoveryRequested === true, "Failed CHN primary requests CHN recovery.");
  assert(d3.bestRecovery?.value === "2019-01-18", "CHN primary still uses existing recovery.");

  console.log(`Passed: ${passed}, Failed: ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(console.error);
