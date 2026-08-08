import { PdfTemplateMapping } from "../../types/pdfMapping";

export const delegationContractMapping: PdfTemplateMapping = {
  templateKey: "delegationContract",
  version: 1,
  fields: [
    { id: "gapRepresentative_erase1", fieldKey: "gapRepresentative_erase1", pageIndex: 0, x: 216, y: 722, fontSize: 11, enabled: true, type: "erase", eraseRect: { width: 115, height: 13 } },
    { id: "gapRepresentative", fieldKey: "gapRepresentative", pageIndex: 0, x: 273.5, y: 723.5, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "gapName_withRep", fieldKey: "gapName_withRep", pageIndex: 0, x: 161, y: 723.5, fontSize: 11, enabled: true, align: "center", type: "text" },

    { id: "gapName_erase1_noRep", fieldKey: "gapName_erase1_noRep", pageIndex: 0, x: 216, y: 722, fontSize: 11, enabled: true, type: "erase", eraseRect: { width: 31, height: 13 } },
    { id: "gapName_erase2_noRep", fieldKey: "gapName_erase2_noRep", pageIndex: 0, x: 324, y: 722, fontSize: 11, enabled: true, type: "erase", eraseRect: { width: 6.5, height: 13 } },
    { id: "gapName_noRep", fieldKey: "gapName_noRep", pageIndex: 0, x: 210, y: 723.5, fontSize: 11, enabled: true, align: "center", type: "text" },

    { id: "eulRepresentative", fieldKey: "eulRepresentative", pageIndex: 0, x: 455, y: 723.5, fontSize: 11, enabled: true, align: "center", type: "text" },
    
    { id: "article1", fieldKey: "article1", pageIndex: 0, x: 170, y: 646.3, fontSize: 10, enabled: true, type: "text" },
    { id: "amountStr", fieldKey: "amountStr", pageIndex: 0, x: 170, y: 613.7, fontSize: 10, enabled: true, type: "text" },
    { id: "payDateStr", fieldKey: "payDateStr", pageIndex: 0, x: 170, y: 581.1, fontSize: 10, enabled: true, type: "text" },

    { id: "article14", fieldKey: "article14", pageIndex: 1, x: 49, y: 499.4, fontSize: 10, enabled: true, type: "numbered-list", maxWidth: 450, lineHeight: 16 },
    
    { id: "contractYear", fieldKey: "contractYear", pageIndex: 1, x: 235, y: 179.3, fontSize: 10, enabled: true, type: "text" },
    { id: "contractMonth", fieldKey: "contractMonth", pageIndex: 1, x: 295, y: 179.3, fontSize: 10, enabled: true, type: "text" },
    { id: "contractDay", fieldKey: "contractDay", pageIndex: 1, x: 335, y: 179.3, fontSize: 10, enabled: true, type: "text" },

    { id: "gapName_sign_withRep", fieldKey: "gapName_sign_withRep", pageIndex: 1, x: 107, y: 79.4, fontSize: 9, enabled: true, type: "text" },
    { id: "gapRepresentative_sign", fieldKey: "gapRepresentative_sign", pageIndex: 1, x: 107, y: 46.2, fontSize: 9, enabled: true, type: "text" },

    { id: "gapName_erase_sign_noRep", fieldKey: "gapName_erase_sign_noRep", pageIndex: 1, x: 62, y: 78, fontSize: 9, enabled: true, type: "erase", eraseRect: { width: 45, height: 12 } },
    { id: "gapName_sign_noRep", fieldKey: "gapName_sign_noRep", pageIndex: 1, x: 107, y: 46.2, fontSize: 9, enabled: true, type: "text" },

    { id: "gapAddress", fieldKey: "gapAddress", pageIndex: 1, x: 107, y: 63.2, fontSize: 9, enabled: true, type: "text", maxWidth: 190, lineHeight: 11, wrapOffsetY: 5 },

    { id: "eulName_sign_withRep", fieldKey: "eulName_sign_withRep", pageIndex: 1, x: 377, y: 79.4, fontSize: 9, enabled: true, type: "text" },
    { id: "eulRepresentative_sign", fieldKey: "eulRepresentative_sign", pageIndex: 1, x: 377, y: 46.2, fontSize: 9, enabled: true, type: "text" },

    { id: "eulName_erase_sign_noRep", fieldKey: "eulName_erase_sign_noRep", pageIndex: 1, x: 332, y: 78, fontSize: 9, enabled: true, type: "erase", eraseRect: { width: 45, height: 12 } },
    { id: "eulName_sign_noRep", fieldKey: "eulName_sign_noRep", pageIndex: 1, x: 377, y: 46.2, fontSize: 9, enabled: true, type: "text" },

    { id: "eulAddress", fieldKey: "eulAddress", pageIndex: 1, x: 377, y: 63.2, fontSize: 9, enabled: true, type: "text", maxWidth: 190, lineHeight: 11, wrapOffsetY: 5 },
  ]
};
