import { PdfFieldMapping } from "../types/pdfMapping";

/**
 * Normalizes an unknown nationality input (string, object, nested property, array) into a clean string.
 */
export function normalizeCanonicalNationality(raw: any): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "number") return String(raw).trim();
  if (Array.isArray(raw)) {
    return raw
      .map((item) => normalizeCanonicalNationality(item))
      .filter(Boolean)
      .join(", ")
      .trim();
  }
  if (typeof raw === "object") {
    const candidate =
      raw.name ||
      raw.nameKo ||
      raw.label ||
      raw.labelKo ||
      raw.koreanName ||
      raw.countryName ||
      raw.nationality ||
      raw.nationalityName ||
      raw.nation ||
      raw.nationName ||
      raw.value ||
      raw.country ||
      raw.englishName ||
      "";
    if (typeof candidate === "string") return candidate.trim();
    if (candidate && typeof candidate === "object") {
      return normalizeCanonicalNationality(candidate);
    }
    return String(candidate || "").trim();
  }
  return String(raw).trim();
}

/**
 * Known aliases for form data bindings
 */
const BINDING_ALIASES: Record<string, string[]> = {
  nationality: [
    "nationality",
    "nationality_multiline",
    "country",
    "countryName",
    "nationalityName",
    "nation",
    "nationName",
    "foreignerNationality",
    "applicantNationality",
    "jobSeekerNationality",
    "customerNationality",
    "providerNationality",
    "imm_nationality",
    "std_nationality"
  ],
  nationality_multiline: [
    "nationality_multiline",
    "nationality",
    "country",
    "countryName",
    "nationalityName",
    "nation",
    "nationName",
    "foreignerNationality",
    "applicantNationality",
    "jobSeekerNationality",
    "customerNationality",
    "providerNationality",
    "imm_nationality",
    "std_nationality"
  ],
  country: [
    "country",
    "countryName",
    "nationality",
    "nationality_multiline",
    "nationalityName",
    "nation",
    "nationName",
    "foreignerNationality",
    "applicantNationality",
    "jobSeekerNationality"
  ],
  nation: [
    "nation",
    "nationName",
    "nationality",
    "nationality_multiline",
    "country",
    "countryName",
    "foreignerNationality"
  ],
  foreignerNationality: [
    "foreignerNationality",
    "nationality",
    "nationality_multiline",
    "country",
    "countryName",
    "nationalityName",
    "nation",
    "applicantNationality"
  ],
  providerNationality: [
    "providerNationality",
    "nationality",
    "nationality_multiline",
    "country",
    "countryName",
    "nation"
  ],
  name: ["name", "fullName", "customerName", "jobSeekerName", "applicantName", "foreignerName", "name_combined", "delegatorName"],
  fullName: ["fullName", "name", "customerName", "jobSeekerName", "applicantName", "foreignerName", "name_combined"],
  customerName: ["customerName", "fullName", "name", "jobSeekerName", "applicantName", "foreignerName"],
  foreignerName: ["foreignerName", "name", "fullName", "customerName", "jobSeekerName"],
  registrationNumber: ["registrationNumber", "alienRegistrationNumber", "alienRegNo", "alienRegNo_1", "alienRegNo_2", "rrn"],
  contact: ["contact", "phone", "phoneNumber", "cellPhone", "mobile", "currentWorkplaceContact"],
  address: ["address", "address_multiline", "fullAddress", "residenceAddress", "detailedResidence", "roadAddress"],
  address_multiline: ["address_multiline", "address", "fullAddress", "residenceAddress", "detailedResidence"],
};

const NATIONALITY_KEYS = [
  "nationality",
  "nationality_multiline",
  "country",
  "countryName",
  "nationalityName",
  "nation",
  "nationName",
  "foreignerNationality",
  "applicantNationality",
  "jobSeekerNationality",
  "customerNationality",
  "providerNationality",
  "imm_nationality",
  "std_nationality",
];

export function resolvePdfMappingValue(
  mapping: PdfFieldMapping,
  fieldValues: Record<string, any>
): any {
  if (!mapping || !fieldValues) return undefined;

  let rawVal: any;

  // 1. Identify if this mapping targets nationality
  const rawMapping = mapping as any;
  const directKeys = [
    mapping.bindingKey,
    mapping.fieldKey,
    rawMapping.sourceField,
    rawMapping.sourcePath,
    mapping.id,
  ].filter(Boolean) as string[];

  const labels = [
    rawMapping.label,
    rawMapping.labelKo,
    rawMapping.shortLabelKo,
    rawMapping.name,
    rawMapping.title,
  ].filter(Boolean) as string[];

  const isNationalityTarget =
    directKeys.some((k) => {
      const lower = k.toLowerCase();
      return lower.includes("nation") || lower.includes("country") || lower.includes("국적") || lower.includes("국가");
    }) ||
    labels.some((l) => {
      const lower = l.toLowerCase();
      return lower.includes("국적") || lower.includes("국가") || lower.includes("nation") || lower.includes("country");
    });

  // 2. Canonical bindingKey prioritized search
  // Priority: bindingKey -> fieldKey -> sourceField -> id
  for (const key of directKeys) {
    if (fieldValues[key] !== undefined && fieldValues[key] !== null && fieldValues[key] !== "") {
      rawVal = fieldValues[key];
      break;
    }
  }

  // 3. Alias resolution
  if (rawVal === undefined || rawVal === null || rawVal === "") {
    for (const key of directKeys) {
      const aliases = BINDING_ALIASES[key];
      if (aliases) {
        for (const alias of aliases) {
          if (fieldValues[alias] !== undefined && fieldValues[alias] !== null && fieldValues[alias] !== "") {
            rawVal = fieldValues[alias];
            break;
          }
        }
      }
      if (rawVal !== undefined && rawVal !== null && rawVal !== "") break;
    }
  }

  // 4. Fallback heuristic: check if custom fieldKey or id embeds a known binding key or alias
  if (rawVal === undefined || rawVal === null || rawVal === "") {
    for (const key of [mapping.fieldKey, mapping.id].filter(Boolean) as string[]) {
      if (key.startsWith("custom_")) {
        const parts = key.split("_");
        // Check all sub-slices of parts to handle templateKeys with underscores
        for (let i = 1; i < parts.length - 1; i++) {
          for (let j = i + 1; j <= parts.length - 1; j++) {
            const candidateKey = parts.slice(i, j).join("_");
            if (candidateKey && fieldValues[candidateKey] !== undefined && fieldValues[candidateKey] !== null && fieldValues[candidateKey] !== "") {
              rawVal = fieldValues[candidateKey];
              break;
            }
            const aliases = BINDING_ALIASES[candidateKey];
            if (aliases) {
              for (const alias of aliases) {
                if (fieldValues[alias] !== undefined && fieldValues[alias] !== null && fieldValues[alias] !== "") {
                  rawVal = fieldValues[alias];
                  break;
                }
              }
            }
            if (rawVal !== undefined && rawVal !== null && rawVal !== "") break;
          }
          if (rawVal !== undefined && rawVal !== null && rawVal !== "") break;
        }
      }
      if (rawVal !== undefined && rawVal !== null && rawVal !== "") break;
    }
  }

  // 5. Special nationality exhaustive lookup
  if ((rawVal === undefined || rawVal === null || rawVal === "") && isNationalityTarget) {
    for (const key of NATIONALITY_KEYS) {
      if (fieldValues[key] !== undefined && fieldValues[key] !== null && fieldValues[key] !== "") {
        rawVal = fieldValues[key];
        break;
      }
    }

    // Also check nested objects if present in fieldValues
    if (rawVal === undefined || rawVal === null || rawVal === "") {
      const nestedSources = [
        fieldValues.jobSeeker,
        fieldValues.customer,
        fieldValues._linkedCustomer,
        fieldValues.jobSearchInfo,
        fieldValues.task,
      ].filter(Boolean);

      for (const source of nestedSources) {
        if (typeof source === "object") {
          for (const key of NATIONALITY_KEYS) {
            if (source[key] !== undefined && source[key] !== null && source[key] !== "") {
              rawVal = source[key];
              break;
            }
          }
          if (rawVal !== undefined && rawVal !== null && rawVal !== "") break;
        }
      }
    }
  }

  if (rawVal === undefined || rawVal === null) {
    return undefined;
  }

  // 6. Safe Normalization (Object to clean display string)
  if (isNationalityTarget) {
    rawVal = normalizeCanonicalNationality(rawVal);
    if (!rawVal) return undefined;
  } else if (typeof rawVal === "object" && rawVal !== null && !Array.isArray(rawVal)) {
    rawVal = rawVal.name || rawVal.label || rawVal.value || rawVal.title || rawVal.nameKo || String(rawVal);
  }

  // 7. Check type mapping handling
  if (mapping.type === "check") {
    if (mapping.checkConditionValue !== undefined && mapping.checkConditionValue !== "") {
      const targetVal = String(mapping.checkConditionValue).trim();
      if (typeof rawVal === "boolean") {
        return rawVal;
      }
      if (typeof rawVal === "string") {
        return (
          rawVal.trim() === targetVal ||
          rawVal.trim().toLowerCase() === targetVal.toLowerCase()
        );
      }
      if (Array.isArray(rawVal)) {
        return rawVal.some((item) => String(item).trim() === targetVal);
      }
      return String(rawVal) === targetVal;
    }

    if (typeof rawVal === "boolean") return rawVal;
    if (typeof rawVal === "string") {
      const lower = rawVal.trim().toLowerCase();
      return (
        lower === "true" ||
        lower === "y" ||
        lower === "yes" ||
        lower === "1" ||
        lower === "v" ||
        lower === "o" ||
        lower === "체크"
      );
    }
    return Boolean(rawVal);
  }

  // 8. Array vs String type compatibility handling
  if (mapping.type === "text-array" || mapping.type === "numbered-list") {
    if (!Array.isArray(rawVal)) {
      if (typeof rawVal === "string" && rawVal.includes("\n")) {
        return rawVal.split("\n");
      }
      return [String(rawVal)];
    }
    return rawVal;
  }

  if (mapping.type === "text" || !mapping.type) {
    if (Array.isArray(rawVal)) {
      return rawVal.filter((v) => v !== undefined && v !== null).map((v) => String(v)).join("\n");
    }
  }

  return rawVal;
}
