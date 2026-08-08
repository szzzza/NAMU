import { PdfTemplateMapping } from "../../types/pdfMapping";

export const residenceProviderMapping: PdfTemplateMapping = {
  templateKey: "residenceProvider",
  version: 1,
  fields: [
    { id: "foreignerName", fieldKey: "foreignerName", pageIndex: 0, x: 220, y: 725, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "foreignerRegistrationNumber", fieldKey: "foreignerRegistrationNumber", pageIndex: 0, x: 444, y: 725, fontSize: 11, enabled: true, align: "center", type: "text" },
    
    { id: "name", fieldKey: "name", pageIndex: 0, x: 220, y: 680, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "nationality", fieldKey: "nationality", pageIndex: 0, x: 204, y: 656, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "contact", fieldKey: "contact", pageIndex: 0, x: 460, y: 680, fontSize: 10, enabled: true, align: "center", type: "text" },
    { id: "registrationNumber", fieldKey: "registrationNumber", pageIndex: 0, x: 444, y: 656, fontSize: 11, enabled: true, align: "center", type: "text" },

    { id: "gender_male", fieldKey: "gender_male", pageIndex: 0, x: 300, y: 655, fontSize: 11, enabled: true, type: "check" },
    { id: "gender_female", fieldKey: "gender_female", pageIndex: 0, x: 335, y: 655, fontSize: 11, enabled: true, type: "check" },

    { id: "relationshipText", fieldKey: "relationshipText", pageIndex: 0, x: 250, y: 630, fontSize: 11, enabled: true, align: "center", type: "text" },

    { id: "ownershipType_self", fieldKey: "ownershipType_self", pageIndex: 0, x: 188, y: 590, fontSize: 11, enabled: true, type: "check" },
    { id: "ownershipType_rent", fieldKey: "ownershipType_rent", pageIndex: 0, x: 255, y: 590, fontSize: 11, enabled: true, type: "check" },
    { id: "ownershipType_other", fieldKey: "ownershipType_other", pageIndex: 0, x: 310, y: 590, fontSize: 11, enabled: true, type: "check" },
    { id: "ownershipTypeOtherText", fieldKey: "ownershipTypeOtherText", pageIndex: 0, x: 380, y: 590, fontSize: 11, enabled: true, type: "text" },

    { id: "housingType_house", fieldKey: "housingType_house", pageIndex: 0, x: 188, y: 563, fontSize: 11, enabled: true, type: "check" },
    { id: "housingType_dormitory", fieldKey: "housingType_dormitory", pageIndex: 0, x: 282, y: 563, fontSize: 11, enabled: true, type: "check" },
    { id: "housingType_lodging", fieldKey: "housingType_lodging", pageIndex: 0, x: 365, y: 563, fontSize: 11, enabled: true, type: "check" },
    { id: "housingType_other", fieldKey: "housingType_other", pageIndex: 0, x: 432, y: 563, fontSize: 11, enabled: true, type: "check" },
    { id: "housingTypeOtherText", fieldKey: "housingTypeOtherText", pageIndex: 0, x: 480, y: 563, fontSize: 11, enabled: true, type: "text" },

    { id: "pDate_year", fieldKey: "pDate_year", pageIndex: 0, x: 210, y: 508, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "pDate_month", fieldKey: "pDate_month", pageIndex: 0, x: 270, y: 508, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "pDate_day", fieldKey: "pDate_day", pageIndex: 0, x: 305, y: 508, fontSize: 11, enabled: true, align: "center", type: "text" },

    { id: "bDate_year", fieldKey: "bDate_year", pageIndex: 0, x: 240, y: 290, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "bDate_month", fieldKey: "bDate_month", pageIndex: 0, x: 310, y: 290, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "bDate_day", fieldKey: "bDate_day", pageIndex: 0, x: 360, y: 290, fontSize: 11, enabled: true, align: "center", type: "text" },

    { id: "signature_name", fieldKey: "signature_name", pageIndex: 0, x: 380, y: 252, fontSize: 11, enabled: true, align: "center", type: "text" },
    { id: "confirmation_name", fieldKey: "confirmation_name", pageIndex: 0, x: 280, y: 155, fontSize: 11, enabled: true, align: "center", type: "text" },
  ]
};
