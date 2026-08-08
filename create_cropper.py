import os

content = """import { ResidenceDocumentType, ResidenceDocumentSide, getResidenceRegions } from "../../config/residenceCardOcrRegions";

export interface FieldCropResult {
  fieldName: string;
  blob: Blob;
  rect: { x: number; y: number; width: number; height: number };
}

export async function cropResidenceCardFields(
  normalizedImage: Blob,
  docType: ResidenceDocumentType,
  side: ResidenceDocumentSide
): Promise<FieldCropResult[]> {
  const regions = getResidenceRegions(docType, side);
  
  const imgUrl = URL.createObjectURL(normalizedImage);
  const img = new Image();
  
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Failed to load normalized image for field cropping"));
    img.src = imgUrl;
  });
  URL.revokeObjectURL(imgUrl);

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to get 2d context for cropping");

  const results: FieldCropResult[] = [];

  for (const region of regions) {
    // Convert normalized coordinates to actual image pixels
    let px = Math.round(region.x * img.width);
    let py = Math.round(region.y * img.height);
    let pw = Math.round(region.width * img.width);
    let ph = Math.round(region.height * img.height);

    // Clamp every crop rectangle inside the image
    if (px < 0) px = 0;
    if (py < 0) py = 0;
    if (px + pw > img.width) pw = img.width - px;
    if (py + ph > img.height) ph = img.height - py;

    if (pw <= 0 || ph <= 0) continue;

    canvas.width = pw;
    canvas.height = ph;
    
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(img, px, py, pw, ph, 0, 0, pw, ph);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error(`Failed to create blob for field ${region.field}`));
      }, "image/png", 1.0);
    });

    results.push({
      fieldName: region.field,
      blob,
      rect: { x: px, y: py, width: pw, height: ph }
    });
  }

  return results;
}
"""

with open('/app/applet/src/services/ocr/residenceCardFieldCropper.ts', 'w', encoding='utf-8') as f:
    f.write(content)
print("Done.")
