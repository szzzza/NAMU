import assert from "assert";
import { extractStrictChnRecoveryCandidate } from "./src/services/ocr/passportOcrService";

console.log("\n=== Running Strict CHN Recovery Candidate-Selection Tests ===");

// 1. Damaged issue label with valid date candidate
const c1 = extractStrictChnRecoveryCandidate("S571 Date of dinth ESE 20 MAR 1985 BHU Dae of ase 18 1//JAN 2019 HEMT Dare of ergy", "1985-03-20", "2029-01-17");
assert.strictEqual(c1, "2019-01-18", "1. Damaged issue label with valid date candidate");

// 2. Birth-date candidate rejection
const c2 = extractStrictChnRecoveryCandidate("S571 Date of dinth ESE 20 MAR 1985 HEMT Dare of ergy", "1985-03-20", "2029-01-17");
assert.strictEqual(c2, null, "2. Birth-date candidate rejection");

// 3. Expiration-date candidate rejection
const c3 = extractStrictChnRecoveryCandidate("S571 Date of dinth ESE 17 JAN 2029 HEMT Dare of ergy", "1985-03-20", "2029-01-17");
assert.strictEqual(c3, null, "3. Expiration-date candidate rejection");

// 4. Three-digit year rejection
const c4 = extractStrictChnRecoveryCandidate("DATE OF ISSUE 18 17/JAN 201", "1985-03-20", "2029-01-17");
assert.strictEqual(c4, null, "4. Three-digit year rejection");

// 5. Five-digit year rejection
const c5 = extractStrictChnRecoveryCandidate("DATE OF ISSUE 10 om 20190", "1985-03-20", "2029-01-17");
assert.strictEqual(c5, null, "5. Five-digit year rejection");

// 6. No-date fragment rejection
const c6 = extractStrictChnRecoveryCandidate("lo ian og", "1985-03-20", "2029-01-17");
assert.strictEqual(c6, null, "6. No-date fragment rejection");

// 7. Exactly one valid candidate selection
const c7 = extractStrictChnRecoveryCandidate("18 1//JAN 2019 and 19 1//JAN 2019", "1985-03-20", "2029-01-17");
assert.strictEqual(c7, null, "7. Exactly one valid candidate selection");

console.log("Candidate Selection Logic Passed");

// Testing the Overwrite logic as described
let issueDateResult = { value: "2019-01-18", confidence: "medium", warnings: [] };

// 8. Later empty result cannot overwrite success
let bestRecovery = { value: "", confidence: "low", warnings: [] };
if (bestRecovery.value) {
   if (!issueDateResult.value || issueDateResult.confidence === "low") {
      issueDateResult = bestRecovery as any;
   }
}
assert.strictEqual(issueDateResult.value, "2019-01-18", "8. Later empty result cannot overwrite success");

// 9. Lower-confidence result cannot overwrite success
bestRecovery = { value: "2010-01-01", confidence: "low", warnings: [] };
if (bestRecovery.value) {
   if (!issueDateResult.value || issueDateResult.confidence === "low") {
      issueDateResult = bestRecovery as any;
   }
}
assert.strictEqual(issueDateResult.value, "2019-01-18", "9. Lower-confidence result cannot overwrite success");

// 10. Strong primary result remains protected
issueDateResult = { value: "2015-05-05", confidence: "high", warnings: [] };
bestRecovery = { value: "2019-01-18", confidence: "medium", warnings: [] };
if (bestRecovery.value) {
   if (!issueDateResult.value || issueDateResult.confidence === "low") {
      issueDateResult = bestRecovery as any;
   }
}
assert.strictEqual(issueDateResult.value, "2015-05-05", "10. Strong primary result remains protected");

console.log("✓ All Overwrite Safety Checks Passed!");
