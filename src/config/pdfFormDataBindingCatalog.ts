import { getPdfFieldMetadata } from "./pdfFieldMetadata";

export interface PdfFormDataBindingDefinition {
  key: string;
  labelKo: string;
  shortLabelKo?: string;
  descriptionKo: string;
  sourcePathKo: string;
  categoryKo: string;
  sampleValue?: string;
  valueType: "text" | "boolean" | "list";
  defaultMappingType: string;
  supportedMappingTypes: string[];
}

// 1. Static keys used in standard warrant (warrant_general)
const warrantGeneralKeys = [
  "std_delegatorName",
  "std_delegatorName_bottom",
  "std_delegatorBirthDate",
  "std_delegatorAddress_multi",
  "std_delegatorAddress_single",
  "std_delegatorPhone",
  "std_delegateeName",
  "std_delegateeBirthDate",
  "std_relationToDelegator",
  "std_delegateeAddress_multi",
  "std_delegateeAddress_single",
  "std_delegateePhone",
  "std_delegatedMatters",
  "std_warrantYear",
  "std_warrantMonth",
  "std_warrantDay"
];

// 2. Static keys used in immigration warrant (warrant_immigration)
const warrantImmigrationKeys = [
  "imm_delegatorName1",
  "imm_delegatorName2",
  "imm_delegatorName_bottom",
  "imm_alienRegNumber",
  "imm_delegatorPhone",
  "imm_delegatorAddress",
  "imm_delegateeName1",
  "imm_delegateeName2",
  "imm_delegateeBirthDate",
  "imm_delegateePhone",
  "imm_delegateeAddress",
  "imm_relationToDelegator",
  "imm_immigrationMatters",
  "imm_warrantYear",
  "imm_warrantMonth",
  "imm_warrantDay"
];

// 3. Static keys used in agency confirmation
const agencyConfirmationKeys = [
  "foreignerName",
  "foreignerBirthDate",
  "foreignerPassportNo",
  "foreignerAlienRegNo",
  "foreignerPhone",
  "foreignerVisaStatus",
  "tasksStr"
];

// 4. Static keys used in delegation contract
const delegationContractKeys = [
  "gapRepresentative_erase1",
  "gapRepresentative",
  "gapName_withRep",
  "gapName_erase1_noRep",
  "gapName_erase2_noRep",
  "gapName_noRep",
  "eulRepresentative",
  "article1",
  "amountStr",
  "payDateStr",
  "article14",
  "contractYear",
  "contractMonth",
  "contractDay",
  "gapName_sign_withRep",
  "gapRepresentative_sign",
  "gapName_erase_sign_noRep",
  "gapName_sign_noRep",
  "gapAddress",
  "eulName_sign_withRep",
  "eulRepresentative_sign",
  "eulName_erase_sign_noRep",
  "eulName_sign_noRep",
  "eulAddress"
];

// 5. Static keys used in residence provider
const residenceProviderKeys = [
  "foreignerName",
  "foreignerRegistrationNumber",
  "name",
  "nationality",
  "contact",
  "registrationNumber",
  "gender_male",
  "gender_female",
  "relationshipText",
  "ownershipType_self",
  "ownershipType_rent",
  "ownershipType_other",
  "ownershipTypeOtherText",
  "housingType_house",
  "housingType_dormitory",
  "housingType_lodging",
  "housingType_other",
  "housingTypeOtherText",
  "pDate_year",
  "pDate_month",
  "pDate_day",
  "bDate_year",
  "bDate_month",
  "bDate_day",
  "signature_name",
  "confirmation_name"
];

// 6. Static keys used in integrated application
const integratedApplicationKeysBase = [
  "surname",
  "givenNames",
  "birthYear",
  "birthMonth",
  "birthDay",
  "appDate",
  "gender_male",
  "gender_female",
  "nationality",
  "nationality_multiline",
  "passportNumber",
  "passportIssueDate",
  "passportExpiryDate",
  "address",
  "address_multiline",
  "address_fallback",
  "mobilePhoneNumber",
  "phoneNumber",
  "homeCountryAddress",
  "homeCountryAddress_multiline",
  "homeCountryAddress_fallback",
  "homeCountryPhone",
  "homeCountryPhone_multiline",
  "annualIncome",
  "job",
  "reentryDate",
  "email",
  "bankAccountStr",
  "fullName",
  "adminSurname",
  "adminGivenNames",
  "adminFullName",
  "preschool",
  "elementary",
  "middle",
  "high",
  "schoolType_in",
  "schoolType_out",
  "schoolName_1line",
  "schoolName_l1",
  "schoolName_l2",
  "schoolPhone_1line",
  "schoolPhone_l1",
  "schoolPhone_l2",
  "currentWorkplaceName_1line",
  "currentWorkplaceName_l1",
  "currentWorkplaceName_l2",
  "currentWorkplaceRegNum_1line",
  "currentWorkplaceRegNum_l1",
  "currentWorkplaceRegNum_l2",
  "currentWorkplacePhone_1line",
  "currentWorkplacePhone_l1",
  "currentWorkplacePhone_l2",
  "plannedWorkplaceName_1line",
  "plannedWorkplaceName_l1",
  "plannedWorkplaceName_l2",
  "plannedWorkplaceRegNum_1line",
  "plannedWorkplaceRegNum_l1",
  "plannedWorkplaceRegNum_l2",
  "plannedWorkplacePhone_1line",
  "plannedWorkplacePhone_l1",
  "plannedWorkplacePhone_l2",
  "appType_1",
  "appType_2",
  "appType_3",
  "appType_4",
  "appType_5",
  "appType_6",
  "appType_7",
  "appType_8",
  "appType_9",
  "appType_10",
  "targetVisaType_4_1",
  "targetVisaType_4_2",
  "targetVisaType_5_1",
  "targetVisaType_5_2",
  "targetVisaType_6_1",
  "targetVisaType_6_2"
];

// Insert alienReg_0 to alienReg_12 programmatically to avoid code length issues
const integratedApplicationKeys = [
  ...integratedApplicationKeysBase.slice(0, 10),
  ...Array.from({ length: 13 }, (_, i) => `alienReg_${i}`),
  ...integratedApplicationKeysBase.slice(10)
];

// 7. Static keys used in Job Seeker Checklist (job_seeker_checklist)
const jobSeekerChecklistKeys = [
  // 상단 관리 및 신체조건
  "fillDate",
  "managementNo",
  "height",
  "bodyHeight",
  "weight",
  "bodyWeight",
  
  // 기본 인적사항
  "name",
  "nameKor",
  "fullName",
  "customerName",
  "gender_male",
  "gender_female",
  "birthDate",
  "birthYear",
  "birthMonth",
  "birthDay",
  "registrationNumber",
  "alienRegNo_1",
  "alienRegNo_2",
  "contact",
  "nationality",
  "maritalStatus",
  "maritalStatus_single",
  "maritalStatus_married",
  "visaType",
  "desiredVisaType",
  "educationLevel",
  "educationLevel_high",
  "educationLevel_associate",
  "educationLevel_bachelor",
  "educationLevel_master",
  "educationLevel_doctor",
  "schoolName",
  "residencePeriod",
  "visaExpiryDate",
  "jobSeekExpiryDate",
  "hasDriverLicense",
  "hasDriverLicense_yes",
  "hasDriverLicense_no",
  "certifications",
  "topikLevel",
  "kiipLevel",
  "koreanEvaluation",
  "koreanEvaluation_high",
  "koreanEvaluation_mid",
  "koreanEvaluation_low",
  "address",
  "detailedResidence",
  "postalCode",

  // 직전 근무처
  "currentWorkplace",
  "currentManager",
  "currentJobDescription",
  "currentWorkplaceContact",
  "workPeriod",
  "currentSalary",
  "currentWorkplaceAddress",
  "currentWorkplaceDetailAddress",
  "reasonForLeaving",

  // 이전 근무처
  "prevCompany2_name",
  "prevCompany2_ceo",
  "prevCompany2_job",
  "prevCompany2_phone",
  "prevCompany2_period",
  "prevCompany2_wage",
  "prevCompany2_location",
  "prevCompany2_detailAddress",
  "prevCompany2_reason",

  // 근무처 희망조건
  "desiredJobNotes",
  "desiredLocation",
  "availableStartDate",
  "desiredSalary",
  "desiredBonus",
  "desiredWorkDaysPerWeek",
  "dayNightShift",
  "dayNightShift_day",
  "dayNightShift_night",
  "dayNightShift_none",
  "shiftWorkPossible",
  "shiftWorkPossible_y",
  "shiftWorkPossible_n",
  "mealsProvided",
  "mealsProvided_breakfast",
  "mealsProvided_lunch",
  "mealsProvided_dinner",
  "dormitoryProvided",
  "dormitoryProvided_yes",
  "dormitoryProvided_no",
  "dormitoryProvided_none",
  "holidays",
  "holidays_sunday",
  "holidays_weeklySaturday",
  "holidays_biweeklySaturday",
  "holidays_holiday",
  "holidays_paid",
  "holidays_unpaid",
  "holidays_otherCheck",
  "holidays_other",

  // 특이사항 및 상담
  "consultationDate",
  "consultant",
  "notes",

  // 전자서명
  "customerSignature",
];

// Specific metadata overrides for fields that need custom labels or missing ones
const customMetadataOverrides: Record<string, Partial<PdfFormDataBindingDefinition>> = {
  customerSignature: {
    labelKo: "고객 전자서명",
    shortLabelKo: "전자서명",
    descriptionKo: "고객이 직접 서명한 전자서명 이미지 (PNG)",
    sourcePathKo: "고객정보 > activeSignature > 전자서명 이미지",
    categoryKo: "전자서명",
    sampleValue: "고객 전자서명 (PNG)",
    defaultMappingType: "IMAGE",
    supportedMappingTypes: ["IMAGE", "image"]
  },
  assigneeStamp: {
    labelKo: "담당 직원 도장",
    shortLabelKo: "담당 도장",
    descriptionKo: "선택된 담당 직원의 도장 이미지 (투명 PNG)",
    sourcePathKo: "직원관리 > staff_stamps > 도장 이미지 (PNG)",
    categoryKo: "도장·서명",
    sampleValue: "담당 직원 도장 (PNG)",
    defaultMappingType: "IMAGE",
    supportedMappingTypes: ["IMAGE", "image"]
  },
  homeCountryAddress_fallback: {
    labelKo: "본국 주소 (대체 레이아웃)",
    descriptionKo: "본국 주소 출력이 길어지는 경우 하단에 보완 출력하는 주소",
    sourcePathKo: "고객정보 > 본국 주소",
    categoryKo: "주소",
    sampleValue: "123 Main Street, New York, NY, USA"
  }
};

// Map template key to its list of fields
// Map template key to its list of fields (all include customerSignature & assigneeStamp)
const templateKeysMap: Record<string, string[]> = {
  warrant_general: [...warrantGeneralKeys, "customerSignature", "assigneeStamp"],
  warrant_immigration: [...warrantImmigrationKeys, "customerSignature", "assigneeStamp"],
  agency_confirmation: [...agencyConfirmationKeys, "customerSignature", "assigneeStamp"],
  delegation_contract: [...delegationContractKeys, "customerSignature", "assigneeStamp"],
  residence_provider: [...residenceProviderKeys, "customerSignature", "assigneeStamp"],
  integrated_application: [...integratedApplicationKeys, "customerSignature", "assigneeStamp"],
  job_seeker_checklist: [...jobSeekerChecklistKeys, "customerSignature", "assigneeStamp"],
};

// Helper to resolve type classification for a binding key
function getBindingTypeInfo(key: string): {
  valueType: "text" | "boolean" | "list";
  defaultMappingType: string;
  supportedMappingTypes: string[];
} {
  // 0. Image / Signature / Staff Stamp fields
  if (
    key === "customerSignature" ||
    key === "assigneeStamp" ||
    key.endsWith("_signature_image") ||
    key === "signature_image"
  ) {
    return {
      valueType: "text",
      defaultMappingType: "IMAGE",
      supportedMappingTypes: ["IMAGE", "image"]
    };
  }

  // 1. Erase fields
  if (key.includes("_erase")) {
    return {
      valueType: "boolean",
      defaultMappingType: "erase",
      supportedMappingTypes: ["erase"]
    };
  }

  // 2. Check fields (Boolean)
  if (
    key.startsWith("gender_") ||
    key.startsWith("ownershipType_") ||
    key.startsWith("housingType_") ||
    key === "preschool" ||
    key === "elementary" ||
    key === "middle" ||
    key === "high" ||
    key.startsWith("schoolType_") ||
    key.startsWith("appType_") ||
    key.startsWith("maritalStatus_") ||
    key.startsWith("educationLevel_") ||
    key.startsWith("hasDriverLicense_") ||
    key.startsWith("koreanEvaluation_") ||
    key.startsWith("dayNightShift_") ||
    key.startsWith("shiftWorkPossible_") ||
    key.startsWith("mealsProvided_") ||
    key.startsWith("dormitoryProvided_") ||
    (key.startsWith("holidays_") && key !== "holidays_other")
  ) {
    return {
      valueType: "boolean",
      defaultMappingType: "check",
      supportedMappingTypes: ["check"]
    };
  }

  // 3. List fields
  if (
    key === "std_delegatedMatters" ||
    key === "imm_immigrationMatters" ||
    key.endsWith("_multiline") ||
    key.endsWith("_multi")
  ) {
    if (key === "std_delegatedMatters") {
      return {
        valueType: "list",
        defaultMappingType: "table",
        supportedMappingTypes: ["table", "text-array", "numbered-list"]
      };
    }
    return {
      valueType: "list",
      defaultMappingType: "text-array",
      supportedMappingTypes: ["text-array"]
    };
  }

  // 4. Default: Text fields
  return {
    valueType: "text",
    defaultMappingType: "text",
    supportedMappingTypes: ["text", "text-array"]
  };
}

// Build the fully serializable catalog
export const pdfFormDataBindingCatalog: Record<string, PdfFormDataBindingDefinition[]> = {};

Object.entries(templateKeysMap).forEach(([templateKey, keys]) => {
  pdfFormDataBindingCatalog[templateKey] = keys.map(key => {
    const meta = getPdfFieldMetadata(templateKey, key);
    const typeInfo = getBindingTypeInfo(key);

    const override = customMetadataOverrides[key];

    return {
      key,
      labelKo: override?.labelKo || meta.labelKo,
      descriptionKo: override?.descriptionKo || meta.descriptionKo,
      sourcePathKo: override?.sourcePathKo || meta.sourcePathKo || "알 수 없음",
      categoryKo: override?.categoryKo || meta.categoryKo || "미분류",
      sampleValue: override?.sampleValue || meta.sampleValue,
      ...typeInfo
    };
  });
});

/**
 * Returns all registered form data bindings for a specific template key.
 * Unknown template keys return an empty array.
 */
export function getPdfFormDataBindings(templateKey?: string): PdfFormDataBindingDefinition[] {
  const normalizedKey = templateKey ? templateKey.trim() : "";
  if (normalizedKey) {
    const direct = pdfFormDataBindingCatalog[normalizedKey];
    if (direct && direct.length > 0) {
      return direct;
    }
    // Check if key or name relates to job seeker checklist
    const lowerKey = normalizedKey.toLowerCase();
    if (
      lowerKey.includes("job_seeker") ||
      lowerKey.includes("checklist") ||
      lowerKey.includes("체크리스트") ||
      lowerKey.includes("구직자")
    ) {
      const checklistBindings = pdfFormDataBindingCatalog["job_seeker_checklist"];
      if (checklistBindings && checklistBindings.length > 0) {
        return checklistBindings;
      }
    }
  }

  // Return unified Korean-labeled generic bindings for custom/non-canonical PDF templates
  if (normalizedKey) {
    const genericKeys: PdfFormDataBindingDefinition[] = [
      // 고객 정보
      { key: "customerName", labelKo: "성명 (대표/영문)", categoryKo: "고객 정보", sourcePathKo: "고객 > 성명", descriptionKo: "고객의 대표 또는 영문 성명", valueType: "text", sampleValue: "HONG GILDONG", supportedMappingTypes: ["text", "text-array"], defaultMappingType: "text" },
      { key: "nameKor", labelKo: "성명 (한글)", categoryKo: "고객 정보", sourcePathKo: "고객 > 한글성명", descriptionKo: "고객의 한글 성명", valueType: "text", sampleValue: "홍길동", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "surname", labelKo: "성 (영문)", categoryKo: "고객 정보", sourcePathKo: "고객 > 성", descriptionKo: "여권 영문 성", valueType: "text", sampleValue: "HONG", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "givenNames", labelKo: "이름 (영문)", categoryKo: "고객 정보", sourcePathKo: "고객 > 이름", descriptionKo: "여권 영문 이름", valueType: "text", sampleValue: "GILDONG", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "birthDate", labelKo: "생년월일", categoryKo: "고객 정보", sourcePathKo: "고객 > 생년월일", descriptionKo: "생년월일 (YYYY. MM. DD)", valueType: "text", sampleValue: "1990. 01. 01", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "birthYear", labelKo: "생년 (YYYY)", categoryKo: "고객 정보", sourcePathKo: "고객 > 생년월일 > 년", descriptionKo: "출생 연도 4자리", valueType: "text", sampleValue: "1990", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "birthMonth", labelKo: "생월 (MM)", categoryKo: "고객 정보", sourcePathKo: "고객 > 생년월일 > 월", descriptionKo: "출생 월 2자리", valueType: "text", sampleValue: "01", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "birthDay", labelKo: "생일 (DD)", categoryKo: "고객 정보", sourcePathKo: "고객 > 생년월일 > 일", descriptionKo: "출생 일 2자리", valueType: "text", sampleValue: "01", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "gender_male", labelKo: "성별 (남 체크)", categoryKo: "체크 표시", sourcePathKo: "고객 > 성별(남)", descriptionKo: "성별이 남성일 때 체크", valueType: "boolean", sampleValue: "✓", supportedMappingTypes: ["check"], defaultMappingType: "check" },
      { key: "gender_female", labelKo: "성별 (여 체크)", categoryKo: "체크 표시", sourcePathKo: "고객 > 성별(여)", descriptionKo: "성별이 여성일 때 체크", valueType: "boolean", sampleValue: "✓", supportedMappingTypes: ["check"], defaultMappingType: "check" },
      { key: "nationality", labelKo: "국적", categoryKo: "고객 정보", sourcePathKo: "고객 > 국적", descriptionKo: "고객 국적", valueType: "text", sampleValue: "베트남", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "registrationNumber", labelKo: "외국인등록번호", categoryKo: "고객 정보", sourcePathKo: "고객 > 외국인등록번호", descriptionKo: "외국인등록번호", valueType: "text", sampleValue: "900101-5123456", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "passportNumber", labelKo: "여권번호", categoryKo: "고객 정보", sourcePathKo: "고객 > 여권번호", descriptionKo: "여권번호", valueType: "text", sampleValue: "M12345678", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "passportIssueDate", labelKo: "여권 발급일", categoryKo: "고객 정보", sourcePathKo: "고객 > 여권발급일", descriptionKo: "여권 발급일", valueType: "text", sampleValue: "2020-01-01", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "passportExpiryDate", labelKo: "여권 만료일", categoryKo: "고객 정보", sourcePathKo: "고객 > 여권만료일", descriptionKo: "여권 만료일", valueType: "text", sampleValue: "2030-01-01", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "contact", labelKo: "연락처 (휴대전화)", categoryKo: "고객 정보", sourcePathKo: "고객 > 연락처", descriptionKo: "고객 휴대전화 번호", valueType: "text", sampleValue: "010-1234-5678", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "email", labelKo: "이메일", categoryKo: "고객 정보", sourcePathKo: "고객 > 이메일", descriptionKo: "고객 이메일 주소", valueType: "text", sampleValue: "user@example.com", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "postalCode", labelKo: "우편번호", categoryKo: "고객 정보", sourcePathKo: "고객 > 우편번호", descriptionKo: "고객 우편번호", valueType: "text", sampleValue: "03123", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "address", labelKo: "대한민국 주소", categoryKo: "고객 정보", sourcePathKo: "고객 > 주소", descriptionKo: "대한민국 체류지 주소", valueType: "text", sampleValue: "서울특별시 종로구 세종대로 1", supportedMappingTypes: ["text", "text-array"], defaultMappingType: "text" },
      { key: "homeCountryAddress", labelKo: "본국 주소", categoryKo: "고객 정보", sourcePathKo: "고객 > 본국주소", descriptionKo: "본국 거주 주소", valueType: "text", sampleValue: "Hanoi, Vietnam", supportedMappingTypes: ["text", "text-array"], defaultMappingType: "text" },
      { key: "homeCountryPhone", labelKo: "본국 전화번호", categoryKo: "고객 정보", sourcePathKo: "고객 > 본국전화번호", descriptionKo: "본국 전화번호", valueType: "text", sampleValue: "+84-12-345-6789", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "visaType", labelKo: "현재 체류자격 (비자)", categoryKo: "고객 정보", sourcePathKo: "고객 > 현재비자", descriptionKo: "현재 보유 비자 코드", valueType: "text", sampleValue: "E-7-1", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "visaExpiryDate", labelKo: "체류기간 만료일", categoryKo: "고객 정보", sourcePathKo: "고객 > 만료일", descriptionKo: "체류기간 만료일", valueType: "text", sampleValue: "2026-12-31", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "job", labelKo: "직업", categoryKo: "고객 정보", sourcePathKo: "고객 > 직업", descriptionKo: "고객 직업", valueType: "text", sampleValue: "회사원", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "annualIncome", labelKo: "연간 소득금액", categoryKo: "고객 정보", sourcePathKo: "고객 > 연소득", descriptionKo: "연간 소득금액", valueType: "text", sampleValue: "35,000,000", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "schoolName", labelKo: "학교명", categoryKo: "고객 정보", sourcePathKo: "업무 > 학교명", descriptionKo: "재학 중인 학교명", valueType: "text", sampleValue: "한국대학교", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "currentWorkplace", labelKo: "현 근무처 (상호)", categoryKo: "고객 정보", sourcePathKo: "고객 > 근무처", descriptionKo: "현재 근무처 상호", valueType: "text", sampleValue: "(주)나무", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "currentWorkplaceRegNum", labelKo: "현 근무처 사업자등록번호", categoryKo: "고객 정보", sourcePathKo: "업무 > 현 근무처 사업자번호", descriptionKo: "현 근무처 사업자등록번호", valueType: "text", sampleValue: "123-45-67890", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "currentWorkplacePhone", labelKo: "현 근무처 전화번호", categoryKo: "고객 정보", sourcePathKo: "업무 > 현 근무처 연락처", descriptionKo: "현 근무처 전화번호", valueType: "text", sampleValue: "02-1234-5678", supportedMappingTypes: ["text"], defaultMappingType: "text" },

      // 업무 정보
      { key: "taskContent", labelKo: "업무 내용 (신청 구분)", categoryKo: "업무 정보", sourcePathKo: "업무 > 업무내용", descriptionKo: "업무 내용 또는 신청 구분", valueType: "text", sampleValue: "체류기간 연장허가", supportedMappingTypes: ["text", "text-array"], defaultMappingType: "text" },
      { key: "targetVisaType", labelKo: "변경/신청 체류자격", categoryKo: "업무 정보", sourcePathKo: "업무 > 목표비자", descriptionKo: "변경 또는 신청 대상 비자", valueType: "text", sampleValue: "F-2-7", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "totalFee", labelKo: "총 수임료 (금액)", categoryKo: "업무 정보", sourcePathKo: "업무 > 총수임료", descriptionKo: "총 수임료", valueType: "text", sampleValue: "500,000", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "contractDate", labelKo: "계약일", categoryKo: "업무 정보", sourcePathKo: "업무 > 계약일", descriptionKo: "계약일", valueType: "text", sampleValue: "2026-01-15", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "stayEndDate", labelKo: "체류만료일 (업무)", categoryKo: "업무 정보", sourcePathKo: "업무 > 체류만료일", descriptionKo: "업무 기준 체류만료일", valueType: "text", sampleValue: "2026-12-31", supportedMappingTypes: ["text"], defaultMappingType: "text" },

      // 담당 행정사
      { key: "delegateeName", labelKo: "담당 행정사 (수임인/대행자) 이름", categoryKo: "담당 행정사", sourcePathKo: "담당 행정사 > 이름", descriptionKo: "선택된 담당 행정사 이름", valueType: "text", sampleValue: "김행정", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "staffName", labelKo: "담당 행정사 성명", categoryKo: "담당 행정사", sourcePathKo: "담당 행정사 > 성명", descriptionKo: "선택된 담당 행정사 성명", valueType: "text", sampleValue: "김행정", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "staffEmail", labelKo: "담당 행정사 이메일", categoryKo: "담당 행정사", sourcePathKo: "담당 행정사 > 이메일", descriptionKo: "선택된 담당 행정사 이메일", valueType: "text", sampleValue: "staff@example.com", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "staffPhone", labelKo: "담당 행정사 연락처", categoryKo: "담당 행정사", sourcePathKo: "담당 행정사 > 연락처", descriptionKo: "선택된 담당 행정사 연락처", valueType: "text", sampleValue: "010-9876-5432", supportedMappingTypes: ["text"], defaultMappingType: "text" },

      // 오늘 날짜
      { key: "todayDate", labelKo: "오늘 날짜 (YYYY-MM-DD)", categoryKo: "날짜", sourcePathKo: "시스템 > 오늘 날짜", descriptionKo: "오늘 날짜 (YYYY-MM-DD)", valueType: "text", sampleValue: "2026-01-15", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "todayDateDot", labelKo: "오늘 날짜 (YYYY. MM. DD.)", categoryKo: "날짜", sourcePathKo: "시스템 > 오늘 날짜", descriptionKo: "오늘 날짜 (YYYY. MM. DD.)", valueType: "text", sampleValue: "2026. 01. 15.", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "todayYear", labelKo: "오늘 연도 (YYYY)", categoryKo: "날짜", sourcePathKo: "시스템 > 오늘 연도", descriptionKo: "오늘 연도 4자리", valueType: "text", sampleValue: "2026", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "todayMonth", labelKo: "오늘 월 (MM)", categoryKo: "날짜", sourcePathKo: "시스템 > 오늘 월", descriptionKo: "오늘 월 2자리", valueType: "text", sampleValue: "01", supportedMappingTypes: ["text"], defaultMappingType: "text" },
      { key: "todayDay", labelKo: "오늘 일 (DD)", categoryKo: "날짜", sourcePathKo: "시스템 > 오늘 일", descriptionKo: "오늘 일 2자리", valueType: "text", sampleValue: "15", supportedMappingTypes: ["text"], defaultMappingType: "text" },

      // 서명 · 도장 · 체크 표시
      { key: "customerSignature", labelKo: "고객 전자서명", categoryKo: "서명·도장", sourcePathKo: "고객 > 전자서명 이미지", descriptionKo: "고객의 전자서명 이미지", valueType: "text", sampleValue: "[고객 서명]", supportedMappingTypes: ["IMAGE", "image"], defaultMappingType: "IMAGE" },
      { key: "assigneeStamp", labelKo: "담당 행정사 도장", categoryKo: "서명·도장", sourcePathKo: "담당 행정사 > 도장 이미지", descriptionKo: "선택된 담당 행정사의 도장 이미지", valueType: "text", sampleValue: "[담당자 도장]", supportedMappingTypes: ["IMAGE", "image"], defaultMappingType: "IMAGE" },
    ];
    return genericKeys;
  }

  // Return all known unique bindings when templateKey is empty
  const allBindingsMap = new Map<string, PdfFormDataBindingDefinition>();
  Object.values(pdfFormDataBindingCatalog).forEach((bindings) => {
    bindings.forEach((b) => {
      if (!allBindingsMap.has(b.key)) {
        allBindingsMap.set(b.key, b);
      }
    });
  });
  return Array.from(allBindingsMap.values());
}

/**
 * Returns a specific binding definition for a template key and binding key.
 * Returns undefined if binding key is not found.
 */
export function getPdfFormDataBinding(
  templateKey: string | undefined,
  bindingKey: string | undefined
): PdfFormDataBindingDefinition | undefined {
  if (!bindingKey) return undefined;
  const trimmed = bindingKey.trim();
  const lower = trimmed.toLowerCase();
  if (trimmed.startsWith("custom_input_")) {
    return {
      key: trimmed,
      labelKo: "직접 입력 항목",
      categoryKo: "직접 입력",
      sourcePathKo: "서류 작성 시 직접 입력",
      descriptionKo: "서류 작성 시 직접 입력하여 업무에 저장되는 항목",
      valueType: "text",
      sampleValue: "직접 입력",
      supportedMappingTypes: ["text", "text-array"],
      defaultMappingType: "text",
    };
  }
  if (trimmed.startsWith("custom_check_")) {
    return {
      key: trimmed,
      labelKo: "체크 표시",
      categoryKo: "체크 표시",
      sourcePathKo: "서류 작성 시 체크 선택",
      descriptionKo: "서류 작성 시 체크 여부를 선택하여 업무에 저장되는 항목",
      valueType: "boolean",
      sampleValue: "✓",
      supportedMappingTypes: ["check"],
      defaultMappingType: "check",
    };
  }
  const bindings = getPdfFormDataBindings(templateKey || "");
  return (
    bindings.find(b => b.key === trimmed) ||
    bindings.find(b => b.key.toLowerCase() === lower) ||
    getPdfFormDataBindings("").find(b => b.key === trimmed || b.key.toLowerCase() === lower)
  );
}

/**
 * Checks if a specific mapping type is compatible with a binding's value type.
 * Unknown templates or binding keys return false (except user-defined custom_input_/custom_check_ keys).
 */
export function isBindingTypeCompatible(
  templateKey: string,
  bindingKey: string,
  mappingType: string
): boolean {
  if (!templateKey || !bindingKey || !mappingType) return false;
  if (bindingKey.startsWith("custom_input_")) {
    return ["text", "text-array"].includes(mappingType.trim());
  }
  if (bindingKey.startsWith("custom_check_")) {
    return mappingType.trim() === "check";
  }
  const binding = getPdfFormDataBinding(templateKey, bindingKey);
  if (!binding) return false;
  return binding.supportedMappingTypes.includes(mappingType.trim());
}
