import { extractGlobalEnglishIssueDate } from "./src/utils/passportIssueDateExtractor";

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string) {
  if (condition) {
    passed++;
    console.log(`[PASS] ${testName}`);
  } else {
    failed++;
    console.log(`[FAIL] ${testName}`);
  }
}

// Nepal case
const nepalText = `Date of Issue\n30 JUL 2015`;
const nepalRes = extractGlobalEnglishIssueDate(nepalText, "1978-06-20", "2025-07-29");
console.log("Nepal result:", nepalRes);
assert(nepalRes.value === "2015-07-30" && nepalRes.confidence === "high", "Nepal case");

// 1. Date of Issue 30 JUL 2015
const t1 = extractGlobalEnglishIssueDate(`Date of Issue 30 JUL 2015`);
assert(t1.value === "2015-07-30" && t1.confidence === "high", "1. Date of Issue 30 JUL 2015");

// 2. Issue Date 30/07/2015
const t2 = extractGlobalEnglishIssueDate(`Issue Date 30/07/2015`);
assert(t2.value === "2015-07-30" && t2.confidence === "high", "2. Issue Date 30/07/2015");

// 3. Date Issued 2015-07-30
const t3 = extractGlobalEnglishIssueDate(`Date Issued 2015-07-30`);
assert(t3.value === "2015-07-30" && t3.confidence === "high", "3. Date Issued 2015-07-30");

// 4. Birth date rejection
const t4 = extractGlobalEnglishIssueDate(`Date of Issue\n2015-07-30`, "2015-07-30", "2025-07-30");
assert(t4.value === "", "4. Birth date rejection");

// 5. Expiry date rejection
const t5 = extractGlobalEnglishIssueDate(`Date of Issue\n2025-07-30`, "2015-07-30", "2025-07-30");
assert(t5.value === "", "5. Expiry date rejection");

// 6. Three-digit year rejection
const t6 = extractGlobalEnglishIssueDate(`Date of Issue\n30 JUL 201`);
assert(t6.value === "", "6. Three-digit year rejection");

// 7. Five-digit year rejection
const t7 = extractGlobalEnglishIssueDate(`Date of Issue\n30 JUL 02015`);
assert(t7.value === "", "7. Five-digit year rejection");

// 8. Ambiguous candidates return no value
const t8 = extractGlobalEnglishIssueDate(`Date of Issue 30 JUL 2015 30 JUL 2016`);
assert(t8.value === "", "8. Ambiguous candidates return no value");

// 9. Unlabeled date returns no value
const t9 = extractGlobalEnglishIssueDate(`30 JUL 2015`);
assert(t9.value === "", "9. Unlabeled date returns no value");

console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
process.exit(failed > 0 ? 1 : 0);
