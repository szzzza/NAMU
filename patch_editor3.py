import re

with open('/app/applet/src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# import normalizeResidenceCardDimensions
import_str = 'import { correctResidenceCardPerspective } from "../../services/ocr/residenceCardPerspectiveCorrection";\n'
new_import_str = 'import { correctResidenceCardPerspective, normalizeResidenceCardDimensions } from "../../services/ocr/residenceCardPerspectiveCorrection";\n'
if "normalizeResidenceCardDimensions" not in content[:1500]:
    content = content.replace(import_str, new_import_str)

# Patch processImage
old_block = """          if (!isCropped) {
            setProcessingStatus("failed");
            return;
          }

          const url = URL.createObjectURL(finalBlob);
          setImageUrl(url);"""

new_block = """          if (!isCropped) {
            setProcessingStatus("failed");
            return;
          }

          finalBlob = await normalizeResidenceCardDimensions(finalBlob, side);
          if (!active) return;

          const url = URL.createObjectURL(finalBlob);
          setImageUrl(url);"""

content = content.replace(old_block, new_block)

with open('/app/applet/src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', 'w', encoding='utf-8') as f:
    f.write(content)
print("Done patching editor.")
