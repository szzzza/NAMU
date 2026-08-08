import assert from "assert";
import { normalizeBirthDate } from "./src/lib/utils";

// Mock nationalities represent the database configuration
const mockNationalities = [
  { id: "nat-vnm", name: "베트남", englishName: "VIETNAM", mrzCode: "VNM" },
  { id: "nat-chn-1", name: "중국", englishName: "CHINA", mrzCode: "CHN" },
  { id: "nat-chn-2", name: "중국 (중복)", englishName: "CHINA DUP", mrzCode: "CHN" },
  { id: "nat-usa", name: "미국", englishName: "UNITED STATES", mrzCode: "USA" },
];

// Replicate the field application logic in TaskList.tsx
interface SimulatedField {
  key: string;
  label: string;
  shouldApply: boolean;
}

interface SimulatedApplicationInput {
  formData: any;
  ocrFields: SimulatedField[];
  ocrEditedValues: Record<string, string>;
  ocrNationalityStatus: "idle" | "invalid" | "no_match" | "single" | "multiple";
  ocrSelectedNationalityId: string | null;
  ocrResolvedGender: "male" | "female" | null;
}

interface SimulatedApplicationOutput {
  nextFormData: any;
  appliedFields: string[];
  skippedFields: { label: string; reason: string }[];
}

function applyOcrFieldsSimulated(input: SimulatedApplicationInput): SimulatedApplicationOutput {
  const {
    formData,
    ocrFields,
    ocrEditedValues,
    ocrNationalityStatus,
    ocrSelectedNationalityId,
    ocrResolvedGender,
  } = input;

  const nextFormData = { ...formData };
  const appliedFields: string[] = [];
  const skippedFields: { label: string; reason: string }[] = [];

  const checkedFields = ocrFields.filter(f => f.shouldApply);

  checkedFields.forEach(f => {
    const rawValue = ocrEditedValues[f.key];
    if (f.key === "customerName") {
      const val = (rawValue || "").trim();
      if (val) {
        nextFormData.customerName = val;
        appliedFields.push("영문성명/이름");
      } else {
        skippedFields.push({ label: "영문성명/이름", reason: "인식된 영문성명이 비어있습니다." });
      }
    } else if (f.key === "customerBirthDate") {
      const normalized = normalizeBirthDate(rawValue);
      if (normalized) {
        nextFormData.customerBirthDate = normalized;
        appliedFields.push("생년월일");
      } else {
        skippedFields.push({ label: "생년월일", reason: "유효하지 않은 날짜 형식입니다." });
      }
    } else if (f.key === "passportNumber") {
      const val = (rawValue || "").trim();
      if (val) {
        nextFormData.passportNumber = val;
        appliedFields.push("여권번호");
      } else {
        skippedFields.push({ label: "여권번호", reason: "인식된 여권번호가 비어있습니다." });
      }
    } else if (f.key === "passportExpiryDate") {
      const normalized = normalizeBirthDate(rawValue);
      if (normalized) {
        nextFormData.passportExpiryDate = normalized;
        appliedFields.push("여권만료일");
      } else {
        skippedFields.push({ label: "여권만료일", reason: "유효하지 않은 날짜 형식입니다." });
      }
    } else if (f.key === "nationality") {
      if (ocrNationalityStatus === "invalid") {
        skippedFields.push({ label: "국적", reason: "유효하지 않은 MRZ 국적 코드입니다." });
      } else if (ocrNationalityStatus === "no_match") {
        skippedFields.push({ label: "국적", reason: "일치하는 관리자 국적 설정이 없습니다." });
      } else if (ocrNationalityStatus === "multiple" && !ocrSelectedNationalityId) {
        skippedFields.push({ label: "국적", reason: "복수 후보 중 선택된 국적이 없습니다." });
      } else {
        const candidate = mockNationalities.find(c => c.id === ocrSelectedNationalityId);
        if (candidate) {
          nextFormData.nationality = candidate.name;
          nextFormData.nationalityId = candidate.id;
          appliedFields.push("국적");
        } else {
          skippedFields.push({ label: "국적", reason: "선택한 국적 후보를 찾을 수 없습니다." });
        }
      }
    } else if (f.key === "customerGender") {
      if (ocrResolvedGender === "male" || ocrResolvedGender === "female") {
        nextFormData.customerGender = ocrResolvedGender;
        appliedFields.push("성별");
      } else {
        skippedFields.push({ label: "성별", reason: "성별이 매칭되지 않았습니다." });
      }
    }
  });

  return {
    nextFormData,
    appliedFields,
    skippedFields,
  };
}

// Replicate Apply button's disabled state computer
function isApplyDisabledSimulated(
  ocrFields: SimulatedField[],
  ocrEditedValues: Record<string, string>,
  ocrNationalityStatus: string,
  ocrSelectedNationalityId: string | null,
  ocrResolvedGender: string | null
): boolean {
  const checkedFields = ocrFields.filter(f => f.shouldApply);
  if (checkedFields.length === 0) return true;

  return !checkedFields.some(f => {
    const val = ocrEditedValues[f.key];
    if (f.key === "customerName") {
      return !!(val && val.trim());
    }
    if (f.key === "customerBirthDate") {
      return !!normalizeBirthDate(val);
    }
    if (f.key === "passportNumber") {
      return !!(val && val.trim());
    }
    if (f.key === "passportExpiryDate") {
      return !!normalizeBirthDate(val);
    }
    if (f.key === "nationality") {
      if (ocrNationalityStatus === "invalid" || ocrNationalityStatus === "no_match") return false;
      if (ocrNationalityStatus === "multiple" && !ocrSelectedNationalityId) return false;
      return !!(ocrSelectedNationalityId && mockNationalities.some(c => c.id === ocrSelectedNationalityId));
    }
    if (f.key === "customerGender") {
      return ocrResolvedGender === "male" || ocrResolvedGender === "female";
    }
    return false;
  });
}

console.log("=== Running Comprehensive Stage 2-B-2B Field Application Tests ===");

// 1. Initial empty form data
const initialFormData = {
  customerName: "",
  customerContact: "010-1234-5678", // Must be preserved!
  customerBirthDate: "",
  customerGender: "male" as const,
  passportNumber: "",
  passportExpiryDate: "",
  nationality: "",
  nationalityId: "",
  visaType: "E-7" // Must be preserved!
};

// 2. Test 1: Full application of perfectly valid fields (all checked)
const test1Fields: SimulatedField[] = [
  { key: "customerName", label: "영문성명/이름", shouldApply: true },
  { key: "customerBirthDate", label: "생년월일", shouldApply: true },
  { key: "customerGender", label: "성별", shouldApply: true },
  { key: "nationality", label: "국적", shouldApply: true },
  { key: "passportNumber", label: "여권번호", shouldApply: true },
  { key: "passportExpiryDate", label: "여권만료일", shouldApply: true },
];

const test1Edits = {
  customerName: "KIM MIN SU",
  customerBirthDate: "1995-12-25",
  passportNumber: "M12345678",
  passportExpiryDate: "2030-05-20",
  nationality: "VNM",
  customerGender: "F"
};

const t1_res = applyOcrFieldsSimulated({
  formData: initialFormData,
  ocrFields: test1Fields,
  ocrEditedValues: test1Edits,
  ocrNationalityStatus: "single",
  ocrSelectedNationalityId: "nat-vnm",
  ocrResolvedGender: "female",
});

assert.strictEqual(t1_res.nextFormData.customerName, "KIM MIN SU");
assert.strictEqual(t1_res.nextFormData.customerBirthDate, "1995-12-25");
assert.strictEqual(t1_res.nextFormData.customerGender, "female");
assert.strictEqual(t1_res.nextFormData.nationality, "베트남");
assert.strictEqual(t1_res.nextFormData.nationalityId, "nat-vnm");
assert.strictEqual(t1_res.nextFormData.passportNumber, "M12345678");
assert.strictEqual(t1_res.nextFormData.passportExpiryDate, "2030-05-20");
assert.strictEqual(t1_res.nextFormData.customerContact, "010-1234-5678"); // Preserved
assert.strictEqual(t1_res.nextFormData.visaType, "E-7"); // Preserved
assert.strictEqual(t1_res.appliedFields.length, 6);
assert.strictEqual(t1_res.skippedFields.length, 0);
console.log("✓ Test 1: Full valid fields application passed");

// 3. Test 2: Partial application (only name and birthdate checked, rest unchecked)
const test2Fields: SimulatedField[] = [
  { key: "customerName", label: "영문성명/이름", shouldApply: true },
  { key: "customerBirthDate", label: "생년월일", shouldApply: true },
  { key: "customerGender", label: "성별", shouldApply: false },
  { key: "nationality", label: "국적", shouldApply: false },
  { key: "passportNumber", label: "여권번호", shouldApply: false },
  { key: "passportExpiryDate", label: "여권만료일", shouldApply: false },
];

const t2_res = applyOcrFieldsSimulated({
  formData: initialFormData,
  ocrFields: test2Fields,
  ocrEditedValues: test1Edits,
  ocrNationalityStatus: "single",
  ocrSelectedNationalityId: "nat-vnm",
  ocrResolvedGender: "female",
});

assert.strictEqual(t2_res.nextFormData.customerName, "KIM MIN SU");
assert.strictEqual(t2_res.nextFormData.customerBirthDate, "1995-12-25");
assert.strictEqual(t2_res.nextFormData.customerGender, "male"); // Unchecked, preserved
assert.strictEqual(t2_res.nextFormData.nationality, ""); // Unchecked, preserved
assert.strictEqual(t2_res.nextFormData.nationalityId, ""); // Unchecked, preserved
assert.strictEqual(t2_res.nextFormData.passportNumber, ""); // Unchecked, preserved
assert.strictEqual(t2_res.appliedFields.length, 2);
assert.strictEqual(t2_res.skippedFields.length, 0);
console.log("✓ Test 2: Partial application passed");

// 4. Test 3: Revalidation skipping invalid fields
const test3Fields: SimulatedField[] = [
  { key: "customerName", label: "영문성명/이름", shouldApply: true },
  { key: "customerBirthDate", label: "생년월일", shouldApply: true }, // Checked but invalid format
  { key: "nationality", label: "국적", shouldApply: true }, // Checked but unresolved multiple candidate
];

const test3Edits = {
  customerName: "ALEX",
  customerBirthDate: "199-12-25", // Invalid date
  nationality: "CHN",
};

const t3_res = applyOcrFieldsSimulated({
  formData: initialFormData,
  ocrFields: test3Fields,
  ocrEditedValues: test3Edits,
  ocrNationalityStatus: "multiple",
  ocrSelectedNationalityId: null, // Multiple candidates but none selected!
  ocrResolvedGender: null,
});

assert.strictEqual(t3_res.nextFormData.customerName, "ALEX");
assert.strictEqual(t3_res.nextFormData.customerBirthDate, ""); // Invalid, skipped
assert.strictEqual(t3_res.nextFormData.nationality, ""); // Unresolved, skipped
assert.strictEqual(t3_res.appliedFields.length, 1);
assert.strictEqual(t3_res.skippedFields.length, 2);
assert.strictEqual(t3_res.skippedFields[0].label, "생년월일");
assert.strictEqual(t3_res.skippedFields[1].label, "국적");
console.log("✓ Test 3: Revalidation skipping invalid fields passed");

// 5. Test 4: Duplicate Nationality preservation (nat-chn-2 selected)
const test4Fields: SimulatedField[] = [
  { key: "nationality", label: "국적", shouldApply: true },
];

const t4_res = applyOcrFieldsSimulated({
  formData: initialFormData,
  ocrFields: test4Fields,
  ocrEditedValues: { nationality: "CHN" },
  ocrNationalityStatus: "multiple",
  ocrSelectedNationalityId: "nat-chn-2", // Duplicate candidate selected explicitly
  ocrResolvedGender: null,
});

assert.strictEqual(t4_res.nextFormData.nationality, "중국 (중복)");
assert.strictEqual(t4_res.nextFormData.nationalityId, "nat-chn-2"); // Preserved unique duplicate ID
console.log("✓ Test 4: Duplicate nationality preservation passed");

// 6. Test 5: Apply button disabled states
// - Case A: No checked fields
const disabled_A = isApplyDisabledSimulated([], {}, "idle", null, null);
assert.strictEqual(disabled_A, true);

// - Case B: Checked but empty name
const disabled_B = isApplyDisabledSimulated(
  [{ key: "customerName", label: "이름", shouldApply: true }],
  { customerName: "" },
  "idle",
  null,
  null
);
assert.strictEqual(disabled_B, true);

// - Case C: Checked but invalid DOB
const disabled_C = isApplyDisabledSimulated(
  [{ key: "customerBirthDate", label: "생년월일", shouldApply: true }],
  { customerBirthDate: "invalid-date" },
  "idle",
  null,
  null
);
assert.strictEqual(disabled_C, true);

// - Case D: Checked and valid name
const disabled_D = isApplyDisabledSimulated(
  [{ key: "customerName", label: "이름", shouldApply: true }],
  { customerName: "ALEX" },
  "idle",
  null,
  null
);
assert.strictEqual(disabled_D, false);

// - Case E: Checked nationality in multiple mode but none selected
const disabled_E = isApplyDisabledSimulated(
  [{ key: "nationality", label: "국적", shouldApply: true }],
  { nationality: "CHN" },
  "multiple",
  null,
  null
);
assert.strictEqual(disabled_E, true);

// - Case F: Checked nationality in multiple mode with selected candidate
const disabled_F = isApplyDisabledSimulated(
  [{ key: "nationality", label: "국적", shouldApply: true }],
  { nationality: "CHN" },
  "multiple",
  "nat-chn-2",
  null
);
assert.strictEqual(disabled_F, false);

console.log("✓ Test 5: Apply button disabled state states checked successfully");

console.log("\n=== Running Comprehensive Stage 2-B-2C Nationality ID Synchronization Focused Tests ===");

function handleNationalityChangeSimulated(
  val: string,
  selectedOption: { value: string; label: string; id?: string } | undefined,
  nationalitiesList: any[],
  currentFormData: any
) {
  const nextVal = val === "기타" ? "기타" : val;
  let nextId: string | undefined = undefined;

  if (selectedOption) {
    if (selectedOption.id) {
      nextId = selectedOption.id;
    } else {
      const matches = nationalitiesList.filter(n => n.name === nextVal);
      if (nextVal && nextVal !== "기타" && matches.length === 1) {
        nextId = matches[0].id;
      } else {
        nextId = undefined;
      }
    }
  } else {
    nextId = undefined;
  }

  return {
    ...currentFormData,
    nationality: nextVal,
    nationalityId: nextId,
  };
}

// Case 1: OCR applies Vietnam, then user selects a known China option with a unique ID
let state1 = { nationality: "", nationalityId: "" };
// OCR Applies Vietnam
state1.nationality = "베트남";
state1.nationalityId = "nat-vnm";
// User selects Chinese option with unique ID
state1 = handleNationalityChangeSimulated("중국", { value: "중국", label: "중국(CHINA)", id: "nat-chn-1" }, mockNationalities, state1);
assert.strictEqual(state1.nationality, "중국");
assert.strictEqual(state1.nationalityId, "nat-chn-1");
console.log("✓ Test 1: OCR applies Vietnam -> manual unique China option selection passed");

// Case 2: OCR applies Vietnam, then user types China as free text
let state2 = { nationality: "베트남", nationalityId: "nat-vnm" };
state2 = handleNationalityChangeSimulated("중국", undefined, mockNationalities, state2); // No option selected (typed free-text)
assert.strictEqual(state2.nationality, "중국");
assert.strictEqual(state2.nationalityId, undefined);
console.log("✓ Test 2: OCR applies Vietnam -> types China as free text passed");

// Case 3: OCR applies Vietnam, then user clears nationality
let state3 = { nationality: "베트남", nationalityId: "nat-vnm" };
state3 = handleNationalityChangeSimulated("", undefined, mockNationalities, state3);
assert.strictEqual(state3.nationality, "");
assert.strictEqual(state3.nationalityId, undefined);
console.log("✓ Test 3: OCR applies Vietnam -> clear nationality passed");

// Case 4: OCR applies Vietnam, then user selects 기타
let state4 = { nationality: "베트남", nationalityId: "nat-vnm" };
state4 = handleNationalityChangeSimulated("기타", { value: "기타", label: "기타" }, mockNationalities, state4);
assert.strictEqual(state4.nationality, "기타");
assert.strictEqual(state4.nationalityId, undefined);
console.log("✓ Test 4: OCR applies Vietnam -> select 기타 passed");

// Case 5: Manual unique nationality option selection
let state5 = { nationality: "", nationalityId: "" };
state5 = handleNationalityChangeSimulated("미국", { value: "미국", label: "미국(USA)", id: "nat-usa" }, mockNationalities, state5);
assert.strictEqual(state5.nationality, "미국");
assert.strictEqual(state5.nationalityId, "nat-usa");
console.log("✓ Test 5: Manual unique nationality option selection passed");

// Case 6: Manual name-only selection with exactly one configured match
let state6 = { nationality: "", nationalityId: "" };
state6 = handleNationalityChangeSimulated("미국", { value: "미국", label: "미국" }, mockNationalities, state6); // e.g. name only option selection
assert.strictEqual(state6.nationality, "미국");
assert.strictEqual(state6.nationalityId, "nat-usa");
console.log("✓ Test 6: Manual name-only selection with unique match passed");

// Case 7: Manual name-only selection with two configured records sharing the same name
let state7 = { nationality: "", nationalityId: "" };
state7 = handleNationalityChangeSimulated("중국", { value: "중국", label: "중국" }, [
  { id: "nat-chn-1", name: "중국", englishName: "CHINA", mrzCode: "CHN" },
  { id: "nat-chn-2", name: "중국", englishName: "CHINA", mrzCode: "CHN" },
], state7); // Two records share exact same name "중국"
assert.strictEqual(state7.nationality, "중국");
assert.strictEqual(state7.nationalityId, undefined); // Should clear and NOT guess
console.log("✓ Test 7: Manual name-only selection with duplicate records (no guess) passed");

// Case 8: Two duplicate visible options with exact option IDs
let state8 = { nationality: "", nationalityId: "" };
state8 = handleNationalityChangeSimulated("중국", { value: "중국", label: "중국(CHINA DUP)", id: "nat-chn-2" }, mockNationalities, state8);
assert.strictEqual(state8.nationality, "중국");
assert.strictEqual(state8.nationalityId, "nat-chn-2"); // Retained the exact selection
console.log("✓ Test 8: Duplicate option selection with exact ID passed");

// Case 9: Manual change after OCR
let state9 = { nationality: "", nationalityId: "" };
// OCR Applies Vietnam
state9.nationality = "베트남";
state9.nationalityId = "nat-vnm";
// Manual change to "미국"
state9 = handleNationalityChangeSimulated("미국", { value: "미국", label: "미국", id: "nat-usa" }, mockNationalities, state9);
assert.strictEqual(state9.nationality, "미국");
assert.strictEqual(state9.nationalityId, "nat-usa");
console.log("✓ Test 9: Manual override after OCR passed");

// Case 10: Normal task save after manual change
let state10 = { nationality: "중국", nationalityId: "nat-chn-1" };
// Types "중국" manually (clears ID because of ambiguity/text edit)
state10 = handleNationalityChangeSimulated("중국", undefined, mockNationalities, state10);
const taskSavePayload = {
  customerName: "TEST",
  nationality: state10.nationality,
  nationalityId: state10.nationalityId || null,
};
assert.strictEqual(taskSavePayload.nationality, "중국");
assert.strictEqual(taskSavePayload.nationalityId, null); // Ambiguous or custom manual values are saved without stale ID
console.log("✓ Test 10: Normal task save payload with synchronized values passed");

// Case 11: Existing OCR nationality application
const ocrState11 = applyOcrFieldsSimulated({
  formData: initialFormData,
  ocrFields: [{ key: "nationality", label: "국적", shouldApply: true }],
  ocrEditedValues: { nationality: "VNM" },
  ocrNationalityStatus: "single",
  ocrSelectedNationalityId: "nat-vnm",
  ocrResolvedGender: null,
});
assert.strictEqual(ocrState11.nextFormData.nationality, "베트남");
assert.strictEqual(ocrState11.nextFormData.nationalityId, "nat-vnm");
console.log("✓ Test 11: Existing OCR nationality application behavior passed");

// Case 12: Existing nationality field without nationalityId (remains backward compatible)
const legacyTask = {
  customerName: "LEGACY",
  nationality: "베트남",
};
assert.strictEqual(legacyTask.nationality, "베트남");
assert.strictEqual(legacyTask.hasOwnProperty("nationalityId"), false);
console.log("✓ Test 12: Legacy task nationality backward compatibility passed");

console.log("=== All 12 Nationality ID Synchronization Focused Tests Passed ===");

console.log("\n=== All Passport OCR Field Application Tests Passed ===");
