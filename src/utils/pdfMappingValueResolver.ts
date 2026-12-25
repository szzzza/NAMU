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
 * Formats combined birth date strings (e.g. "1990-01-01", "1990.01.01", "19900101", "1990. 01. 01.", "1990년 1월 1일")
 * into the standard PDF display format "1990. 01. 01".
 * Leaves incomplete or non-date strings unchanged.
 */
export function formatBirthDateForPdf(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  const str = String(raw).trim();
  if (!str) return "";

  // Match YYYY[-./년] M[M][-./월] D[D][./일] with optional whitespace
  const sepMatch = str.match(
    /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*[.일]?\s*$/
  );
  if (sepMatch) {
    const [, y, m, d] = sepMatch;
    const monthNum = Number(m);
    const dayNum = Number(d);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${y}. ${String(monthNum).padStart(2, "0")}. ${String(dayNum).padStart(2, "0")}`;
    }
  }

  // Match compact 8-digit YYYYMMDD
  const compactMatch = str.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactMatch) {
    const [, y, m, d] = compactMatch;
    const monthNum = Number(m);
    const dayNum = Number(d);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${y}. ${String(monthNum).padStart(2, "0")}. ${String(dayNum).padStart(2, "0")}`;
    }
  }

  return str;
}

/**
 * Returns true if the mapping represents a single combined birth date field
 * (and NOT separate year/month/day boxes or alien registration number front digits).
 */
export function isCombinedBirthDateMapping(mapping: PdfFieldMapping): boolean {
  if (!mapping) return false;
  const rawMapping = mapping as any;
  const directKeys = [
    mapping.bindingKey,
    mapping.fieldKey,
    rawMapping.sourceField,
    rawMapping.sourcePath,
    mapping.id,
  ]
    .filter(Boolean)
    .map((k) => String(k).trim());

  const labels = [
    rawMapping.label,
    rawMapping.labelKo,
    rawMapping.shortLabelKo,
  ]
    .filter(Boolean)
    .map((l) => String(l).trim());

  // Never treat split year/month/day fields or registration number fields as combined birth dates
  const isSplitOrReg = directKeys.some((k) => {
    const lower = k.toLowerCase();
    return (
      lower.endsWith("year") ||
      lower.endsWith("month") ||
      lower.endsWith("day") ||
      lower.includes("birth_year") ||
      lower.includes("birth_month") ||
      lower.includes("birth_day") ||
      lower.includes("alienreg") ||
      lower.includes("registration") ||
      lower.startsWith("rrn") ||
      lower.startsWith("arc")
    );
  });
  if (isSplitOrReg) return false;

  if (
    directKeys.some((k) => {
      const lower = k.toLowerCase();
      return lower.includes("birthdate") || lower.includes("birth_date");
    })
  ) {
    return true;
  }

  if (
    labels.some((l) => {
      const compact = l.replace(/\s+/g, "");
      return compact === "생년월일" || compact.endsWith("생년월일");
    })
  ) {
    return true;
  }

  return false;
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
        // If mapping already has an explicit bindingKey, do NOT fall back to arbitrary substring matches!
        if (mapping.bindingKey && mapping.bindingKey !== key) {
          continue;
        }

        // Parse format: custom_${templateKey}_${bindingKey}_${uniqueId}
        const match = key.match(/^custom_[^_]+_(.+)_[^_]+$/);
        if (match && match[1]) {
          const candidateKey = match[1];
          if (fieldValues[candidateKey] !== undefined && fieldValues[candidateKey] !== null && fieldValues[candidateKey] !== "") {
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
      rawVal = rawVal.filter((v) => v !== undefined && v !== null).map((v) => String(v)).join("\n");
    }
    if (typeof rawVal === "string" && isCombinedBirthDateMapping(mapping)) {
      rawVal = formatBirthDateForPdf(rawVal);
    }
  }

  return rawVal;
}
