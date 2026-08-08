import { findNationalityByMrzCode, resolveGenderFromMrz } from "./src/lib/utils";
import assert from "assert";

const mockNationalities = [
  { id: "id_china", name: "중국", englishName: "China", mrzCode: "CHN" },
  { id: "id_vietnam", name: "베트남", englishName: "Vietnam", mrzCode: "VNM" },
  { id: "id_korea", name: "대한민국", englishName: "Korea", mrzCode: "KOR" },
  { id: "id_no_mrz", name: "미설정국가", englishName: "No MRZ" }, // missing mrzCode
];

const mockNationalitiesWithDuplicates = [
  ...mockNationalities,
  { id: "id_china_dup", name: "중국2", englishName: "China duplicate", mrzCode: "CHN" },
];

console.log("=== Running MRZ Nationality and Gender Matching Tests ===");

// 1. CHN exact match
const match1 = findNationalityByMrzCode("CHN", mockNationalities);
assert.strictEqual(match1?.id, "id_china");
assert.strictEqual(match1?.name, "중국");
console.log("✓ CHN exact match passed");

// 2. Lowercase normalization
const match2 = findNationalityByMrzCode("chn", mockNationalities);
assert.strictEqual(match2?.id, "id_china");
console.log("✓ Lowercase normalization passed");

// 3. Whitespace normalization
const match3 = findNationalityByMrzCode("  CHN  ", mockNationalities);
assert.strictEqual(match3?.id, "id_china");
console.log("✓ Whitespace normalization passed");

// 4. Invalid 3CH
const match4 = findNationalityByMrzCode("3CH", mockNationalities);
assert.strictEqual(match4, null);
console.log("✓ Invalid 3CH passed");

// 5. Invalid CN
const match5 = findNationalityByMrzCode("CN", mockNationalities);
assert.strictEqual(match5, null);
console.log("✓ Invalid CN passed");

// 6. Missing mapping
const match6 = findNationalityByMrzCode(undefined, mockNationalities);
assert.strictEqual(match6, null);
console.log("✓ Missing mapping passed");

// 7. Unknown code
const match7 = findNationalityByMrzCode("XXX", mockNationalities);
assert.strictEqual(match7, null);
console.log("✓ Unknown code passed");

// 8. Duplicate mapping
const match8 = findNationalityByMrzCode("CHN", mockNationalitiesWithDuplicates);
assert.strictEqual(match8, null);
console.log("✓ Duplicate mapping passed");

// 9. Existing nationality ID returned
assert.ok(match1 && match1.id === "id_china");
console.log("✓ Existing nationality ID returned passed");


// Gender tests
// 1. M mapping
assert.strictEqual(resolveGenderFromMrz("M"), "male");
console.log("✓ M mapping passed");

// 2. F mapping
assert.strictEqual(resolveGenderFromMrz("F"), "female");
console.log("✓ F mapping passed");

// 3. male mapping (valid normalized male maps only when supported)
assert.strictEqual(resolveGenderFromMrz("male"), "male");
console.log("✓ male mapping passed");

// 4. female mapping (valid normalized female maps only when supported)
assert.strictEqual(resolveGenderFromMrz("female"), "female");
console.log("✓ female mapping passed");

// 5. < handling
assert.strictEqual(resolveGenderFromMrz("<"), null);
console.log("✓ < handling passed");

// 6. other handling
assert.strictEqual(resolveGenderFromMrz("other"), null);
console.log("✓ other handling passed");

// 7. Empty and malformed values return null
assert.strictEqual(resolveGenderFromMrz(""), null);
assert.strictEqual(resolveGenderFromMrz(null), null);
assert.strictEqual(resolveGenderFromMrz("UNKNOWN"), null);
console.log("✓ Empty and malformed values return null passed");

// 8. No default fallback
assert.strictEqual(resolveGenderFromMrz("XYZ"), null);
console.log("✓ No default fallback passed");

console.log("=== All MRZ Matching Tests Completed Successfully ===");
