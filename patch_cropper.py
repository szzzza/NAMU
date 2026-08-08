import re

with open('/app/applet/src/services/ocr/residenceCardFieldCropper.ts', 'r', encoding='utf-8') as f:
    content = f.read()

old_sig = """export async function cropResidenceCardFields(
  normalizedImage: Blob,
  docType: ResidenceDocumentType,
  side: ResidenceDocumentSide
): Promise<FieldCropResult[]> {
  const regions = getResidenceRegions(docType, side);"""

new_sig = """import { OcrRegion } from "../../config/residenceCardOcrRegions";

export async function cropResidenceCardFields(
  normalizedImage: Blob,
  docType: ResidenceDocumentType,
  side: ResidenceDocumentSide,
  customRegions?: OcrRegion[]
): Promise<FieldCropResult[]> {
  const regions = customRegions || getResidenceRegions(docType, side);"""

content = content.replace(old_sig, new_sig)

with open('/app/applet/src/services/ocr/residenceCardFieldCropper.ts', 'w', encoding='utf-8') as f:
    f.write(content)
