import { PdfTemplateMapping } from "../../types/pdfMapping";

export const warrantMapping: PdfTemplateMapping = {
  templateKey: "warrant",
  version: 1,
  fields: [
    // --- IMMIGRATION WARRANT (isImmigration = true) ---
    { id: "imm_delegatorName1", fieldKey: "imm_delegatorName1", pageIndex: 0, x: 220, y: 690, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegatorName2", fieldKey: "imm_delegatorName2", pageIndex: 0, x: 490, y: 690, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_alienRegNumber", fieldKey: "imm_alienRegNumber", pageIndex: 0, x: 220, y: 663, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegatorPhone", fieldKey: "imm_delegatorPhone", pageIndex: 0, x: 450, y: 663, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegatorAddress", fieldKey: "imm_delegatorAddress", pageIndex: 0, x: 300, y: 638, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegateeName1", fieldKey: "imm_delegateeName1", pageIndex: 0, x: 220, y: 608, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegateeName2", fieldKey: "imm_delegateeName2", pageIndex: 0, x: 490, y: 608, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegateeBirthDate", fieldKey: "imm_delegateeBirthDate", pageIndex: 0, x: 220, y: 582, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegateePhone", fieldKey: "imm_delegateePhone", pageIndex: 0, x: 450, y: 582, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegateeAddress", fieldKey: "imm_delegateeAddress", pageIndex: 0, x: 300, y: 555, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_relationToDelegator", fieldKey: "imm_relationToDelegator", pageIndex: 0, x: 220, y: 530, fontSize: 11, enabled: true, align: "center" },
    {
      id: "imm_immigrationMatters",
      fieldKey: "imm_immigrationMatters",
      type: "text-array",
      pageIndex: 0,
      x: 120,
      y: 490,
      fontSize: 10,
      enabled: true,
      lineHeight: 16
    },
    { id: "imm_warrantYear", fieldKey: "imm_warrantYear", pageIndex: 0, x: 280, y: 246, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_warrantMonth", fieldKey: "imm_warrantMonth", pageIndex: 0, x: 360, y: 246, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_warrantDay", fieldKey: "imm_warrantDay", pageIndex: 0, x: 415, y: 246, fontSize: 11, enabled: true, align: "center" },
    { id: "imm_delegatorName_bottom", fieldKey: "imm_delegatorName_bottom", pageIndex: 0, x: 390, y: 215, fontSize: 12, enabled: true, align: "center" },

    // --- STANDARD WARRANT (isImmigration = false) ---
    { id: "std_delegatorName", fieldKey: "std_delegatorName", pageIndex: 0, x: 144, y: 680, fontSize: 11, enabled: true },
    { id: "std_delegatorBirthDate", fieldKey: "std_delegatorBirthDate", pageIndex: 0, x: 420, y: 680, fontSize: 11, enabled: true },
    { id: "std_delegatorAddress_single", fieldKey: "std_delegatorAddress_single", pageIndex: 0, x: 144, y: 645, fontSize: 11, enabled: true },
    { id: "std_delegatorAddress_multi", fieldKey: "std_delegatorAddress_multi", type: "text-array", pageIndex: 0, x: 144, y: 650, fontSize: 11, enabled: true, lineHeight: 14 },
    { id: "std_delegatorPhone", fieldKey: "std_delegatorPhone", pageIndex: 0, x: 420, y: 640, fontSize: 11, enabled: true },
    
    { id: "std_delegateeName", fieldKey: "std_delegateeName", pageIndex: 0, x: 144, y: 600, fontSize: 11, enabled: true },
    { id: "std_delegateeBirthDate", fieldKey: "std_delegateeBirthDate", pageIndex: 0, x: 420, y: 600, fontSize: 11, enabled: true },
    { id: "std_relationToDelegator", fieldKey: "std_relationToDelegator", pageIndex: 0, x: 144, y: 556, fontSize: 11, enabled: true },
    { id: "std_delegateeAddress_single", fieldKey: "std_delegateeAddress_single", pageIndex: 0, x: 144, y: 520, fontSize: 11, enabled: true },
    { id: "std_delegateeAddress_multi", fieldKey: "std_delegateeAddress_multi", type: "text-array", pageIndex: 0, x: 144, y: 526, fontSize: 11, enabled: true, lineHeight: 14 },
    { id: "std_delegateePhone", fieldKey: "std_delegateePhone", pageIndex: 0, x: 420, y: 556, fontSize: 11, enabled: true },
    
    {
      id: "std_delegatedMatters",
      fieldKey: "std_delegatedMatters",
      type: "table",
      pageIndex: 0,
      x: 0,
      y: 460,
      fontSize: 11,
      enabled: true,
      rowSpacing: 24,
      tableColumns: [
        { key: "index", x: 114 },
        { key: "title", x: 130, maxWidthChars: 19, lineHeight: 18 },
        { key: "quantity", x: 352 },
        { key: "usage", x: 398 }
      ]
    },

    { id: "std_warrantYear", fieldKey: "std_warrantYear", pageIndex: 0, x: 342, y: 282, fontSize: 12, enabled: true },
    { id: "std_warrantMonth", fieldKey: "std_warrantMonth", pageIndex: 0, x: 394, y: 282, fontSize: 12, enabled: true },
    { id: "std_warrantDay", fieldKey: "std_warrantDay", pageIndex: 0, x: 428, y: 282, fontSize: 12, enabled: true },
    { id: "std_delegatorName_bottom", fieldKey: "std_delegatorName_bottom", pageIndex: 0, x: 330, y: 250, fontSize: 12, enabled: true }
  ]
};
