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

  // Return all known unique bindings for custom or empty templates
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
  const bindings = getPdfFormDataBindings(templateKey || "");
  return (
    bindings.find(b => b.key === trimmed) ||
    bindings.find(b => b.key.toLowerCase() === lower) ||
    getPdfFormDataBindings("").find(b => b.key === trimmed || b.key.toLowerCase() === lower)
  );
}

/**
 * Checks if a specific mapping type is compatible with a binding's value type.
 * Unknown templates or binding keys return false.
 */
export function isBindingTypeCompatible(
  templateKey: string,
  bindingKey: string,
  mappingType: string
): boolean {
  if (!templateKey || !bindingKey || !mappingType) return false;
  const binding = getPdfFormDataBinding(templateKey, bindingKey);
  if (!binding) return false;
  return binding.supportedMappingTypes.includes(mappingType.trim());
}
