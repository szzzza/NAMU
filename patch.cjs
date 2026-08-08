const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardUploadModal.tsx';
let code = fs.readFileSync(file, 'utf8');

const regex = /const cropW = maxX - minX;\s+const cropH = maxY - minY;\s+const cropCanvas = document\.createElement\("canvas"\);\s+const cropCtx = cropCanvas\.getContext\("2d"\)!;\s+if \(cropH > cropW\) \{[\s\S]*?\}, "image\/jpeg", 0\.95\);/m;

const newLogic = `const cropW = maxX - minX;
      const cropH = maxY - minY;

      let shouldRotate = false;
      if (cropH > cropW) {
        const ratio = cropH / cropW;
        if (ratio >= 1.30 && ratio <= 1.90) {
          shouldRotate = true;
        }
      }

      if (!isCropped && !shouldRotate) {
        return resolve({ blob, isCropped: false });
      }

      const cropCanvas = document.createElement("canvas");
      const cropCtx = cropCanvas.getContext("2d")!;

      if (shouldRotate) {
        cropCanvas.width = cropH;
        cropCanvas.height = cropW;
        cropCtx.translate(cropH / 2, cropW / 2);
        cropCtx.rotate(-Math.PI / 2);
        cropCtx.drawImage(canvas, minX, minY, cropW, cropH, -cropW / 2, -cropH / 2, cropW, cropH);
      } else {
        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
        cropCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
      }

      cropCanvas.toBlob((b) => {
        if (b) resolve({ blob: b, isCropped });
        else reject(new Error("Failed to create blob from crop"));
      }, "image/jpeg", 0.95);`;

code = code.replace(regex, newLogic);
fs.writeFileSync(file, code);
