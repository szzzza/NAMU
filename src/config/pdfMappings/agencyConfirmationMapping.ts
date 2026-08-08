import { PdfTemplateMapping } from "../../types/pdfMapping";

export const agencyConfirmationMapping: PdfTemplateMapping = {
  templateKey: "agencyConfirmation",
  version: 1,
  fields: [
    { id: "foreignerName", fieldKey: "foreignerName", pageIndex: 0, x: 50, y: 800, fontSize: 12, enabled: true },
    { id: "foreignerBirthDate", fieldKey: "foreignerBirthDate", pageIndex: 0, x: 50, y: 780, fontSize: 12, enabled: true },
    { id: "foreignerPassportNo", fieldKey: "foreignerPassportNo", pageIndex: 0, x: 50, y: 760, fontSize: 12, enabled: true },
    { id: "foreignerAlienRegNo", fieldKey: "foreignerAlienRegNo", pageIndex: 0, x: 50, y: 740, fontSize: 12, enabled: true },
    { id: "foreignerPhone", fieldKey: "foreignerPhone", pageIndex: 0, x: 50, y: 720, fontSize: 12, enabled: true },
    { id: "foreignerVisaStatus", fieldKey: "foreignerVisaStatus", pageIndex: 0, x: 50, y: 700, fontSize: 12, enabled: true },
    { id: "tasksStr", fieldKey: "tasksStr", pageIndex: 0, x: 50, y: 680, fontSize: 12, enabled: true },
  ]
};
