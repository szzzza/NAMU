import re

with open('/app/applet/src/services/ocr/residenceCardPerspectiveCorrection.ts', 'r', encoding='utf-8') as f:
    content = f.read()

func = """
export async function normalizeResidenceCardDimensions(blob: Blob, side: "front" | "back"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let targetW = 1200;
      let targetH = 756;
      if (side === "back" && img.height > img.width) {
        targetW = 756;
        targetH = 1200;
      } else if (side === "front" && img.height > img.width) {
         // Just in case, though front should be landscape
         targetW = 756;
         targetH = 1200;
      }
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("No 2d context"));
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, targetW, targetH);
      
      // We want to preserve orientation, but force exact dimensions, so we draw across the entire canvas
      ctx.drawImage(img, 0, 0, targetW, targetH);
      
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("toBlob failed"));
      }, "image/png", 1.0);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image for normalization"));
    };
    img.src = url;
  });
}
"""

if "normalizeResidenceCardDimensions" not in content:
    content += "\n" + func
    with open('/app/applet/src/services/ocr/residenceCardPerspectiveCorrection.ts', 'w', encoding='utf-8') as f:
        f.write(content)
    print("Added normalization function.")
else:
    print("Function already exists.")
