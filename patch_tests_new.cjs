const fs = require('fs');
let content = fs.readFileSync('test_passport_issue_date_ocr.ts', 'utf8');

// We will append the new tests to the end.
const newTests = `
console.log("\\n=== Running Overlap & Exact Year Tests ===");

// 1. 18 1//JAN 2019 -> only candidate: 2019-01-18
assert.strictEqual(extractStrictChnRecoveryCandidate("18 1//JAN 2019", "1985-03-20", "2029-01-17"), "2019-01-18", "1. 18 1//JAN 2019 overlap resolution");

// 4. 18 1//JAN 2O19 -> accepted as 2019-01-18
assert.strictEqual(extractStrictChnRecoveryCandidate("18 1//JAN 2O19", "1985-03-20", "2029-01-17"), "2019-01-18", "4. 18 1//JAN 2O19 exact length correction");

// 5. 18 1//JAN 201 -> rejected
assert.strictEqual(extractStrictChnRecoveryCandidate("18 1//JAN 201", "1985-03-20", "2029-01-17"), null, "5. 18 1//JAN 201 rejected");

// 6. 18 1//JAN 02019 -> rejected
assert.strictEqual(extractStrictChnRecoveryCandidate("18 1//JAN 02019", "1985-03-20", "2029-01-17"), null, "6. 18 1//JAN 02019 rejected");

// 7. 18 1//JAN 20190 -> rejected
assert.strictEqual(extractStrictChnRecoveryCandidate("18 1//JAN 20190", "1985-03-20", "2029-01-17"), null, "7. 18 1//JAN 20190 rejected");

// 8. Production fragment
assert.strictEqual(extractStrictChnRecoveryCandidate("S571 Date of dinth ESE 20 MAR 1985 BHU Dae of ase 18 1//JAN 2019 HEMT Dare of ergy", "1985-03-20", "2029-01-17"), "2019-01-18", "8. Production fragment");

console.log("✓ All Overlap & Exact Year Tests Passed!");
`;

fs.writeFileSync('test_passport_issue_date_ocr.ts', content + newTests);
console.log("Added new tests");
