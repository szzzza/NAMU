export type OcrRegion = {
  field: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ResidenceDocumentType = "registration" | "residence" | "permanent";
export type ResidenceDocumentSide = "front" | "back";
export type ResidenceLayoutVersion = "legacy" | "modern";

export const DEFAULT_RESIDENCE_FRONT_REGIONS: OcrRegion[] = [
  { field: "alienRegistrationNumber", x: 0.08, y: 0.20, width: 0.55, height: 0.08 },
  { field: "fullName", x: 0.08, y: 0.32, width: 0.55, height: 0.08 },
  { field: "nationality", x: 0.08, y: 0.45, width: 0.3, height: 0.08 },
  { field: "gender", x: 0.45, y: 0.45, width: 0.15, height: 0.08 },
  { field: "statusOfStay", x: 0.08, y: 0.55, width: 0.3, height: 0.08 },
  { field: "issueDate", x: 0.08, y: 0.85, width: 0.4, height: 0.08 },
];

export const DEFAULT_RESIDENCE_BACK_REGIONS: OcrRegion[] = [
  { field: "stayPeriodTable", x: 0.05, y: 0.15, width: 0.9, height: 0.35 },
  { field: "addressHistoryTable", x: 0.05, y: 0.55, width: 0.9, height: 0.4 },
];

export const getResidenceRegions = (
  docType: ResidenceDocumentType,
  arg2: ResidenceDocumentSide | ResidenceLayoutVersion,
  arg3?: ResidenceDocumentSide | ResidenceLayoutVersion
): OcrRegion[] => {
  let side: ResidenceDocumentSide = "front";
  let layoutVersion: ResidenceLayoutVersion = "legacy";

  if (arg2 === "front" || arg2 === "back") {
    side = arg2;
    if (arg3 === "legacy" || arg3 === "modern") {
      layoutVersion = arg3;
    }
  } else if (arg2 === "legacy" || arg2 === "modern") {
    layoutVersion = arg2;
    if (arg3 === "front" || arg3 === "back") {
      side = arg3;
    }
  }

  try {
    const newKey = `residence_ocr_regions_${docType}_${layoutVersion}_${side}`;
    let saved = localStorage.getItem(newKey);
    if (saved) {
      return JSON.parse(saved);
    }
    if (layoutVersion === "legacy") {
      const oldKey = `residence_ocr_regions_${docType}_${side}`;
      saved = localStorage.getItem(oldKey);
      if (saved) {
        return JSON.parse(saved);
      }
    }
  } catch (e) {
    // ignore
  }
  return side === "front" ? DEFAULT_RESIDENCE_FRONT_REGIONS : DEFAULT_RESIDENCE_BACK_REGIONS;
};

export const saveResidenceRegions = (
  docType: ResidenceDocumentType,
  side: ResidenceDocumentSide,
  regions: OcrRegion[],
  layoutVersion: ResidenceLayoutVersion = "legacy"
) => {
  const newKey = `residence_ocr_regions_${docType}_${layoutVersion}_${side}`;
  localStorage.setItem(newKey, JSON.stringify(regions));
};

export const clearResidenceRegions = (
  docType: ResidenceDocumentType,
  side: ResidenceDocumentSide,
  layoutVersion: ResidenceLayoutVersion = "legacy"
) => {
  const newKey = `residence_ocr_regions_${docType}_${layoutVersion}_${side}`;
  localStorage.removeItem(newKey);
  if (layoutVersion === "legacy") {
    localStorage.removeItem(`residence_ocr_regions_${docType}_${side}`);
  }
};
