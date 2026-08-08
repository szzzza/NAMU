import re

with open('/app/applet/src/components/document-ocr/ResidenceCardUploadModal.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# import normalizeResidenceCardDimensions
import_str = 'import { correctResidenceCardPerspective } from "../../services/ocr/residenceCardPerspectiveCorrection";\n'
new_import_str = 'import { correctResidenceCardPerspective, normalizeResidenceCardDimensions } from "../../services/ocr/residenceCardPerspectiveCorrection";\n'
if "normalizeResidenceCardDimensions" not in content[:1000]:
    content = content.replace(import_str, new_import_str)

# Patch front processFile
front_old = """        if (!isCropped) {
          setFrontCropStatus("failed");
          setFrontPdfError("등록증 영역 인식 실패");
          setFrontPreview(null);
          setFrontPreparedFile(null);
          return;
        }

        createdUrl = URL.createObjectURL(finalBlob);
        setFrontPreview(createdUrl);
        setFrontPreparedFile(new File([finalBlob], `${baseName}_cropped.jpg`, { type: "image/jpeg" }));"""

front_new = """        if (!isCropped) {
          setFrontCropStatus("failed");
          setFrontPdfError("등록증 영역 인식 실패");
          setFrontPreview(null);
          setFrontPreparedFile(null);
          return;
        }

        finalBlob = await normalizeResidenceCardDimensions(finalBlob, "front");
        if (!active) return;

        createdUrl = URL.createObjectURL(finalBlob);
        setFrontPreview(createdUrl);
        setFrontPreparedFile(new File([finalBlob], `${baseName}_cropped.png`, { type: "image/png" }));"""

content = content.replace(front_old, front_new)

# Patch back processFile
back_old = """        if (!isCropped) {
          setBackCropStatus("failed");
          setBackPdfError("등록증 영역 인식 실패");
          setBackPreview(null);
          setBackPreparedFile(null);
          return;
        }

        createdUrl = URL.createObjectURL(finalBlob);
        setBackPreview(createdUrl);
        setBackPreparedFile(new File([finalBlob], `${baseName}_cropped.jpg`, { type: "image/jpeg" }));"""

back_new = """        if (!isCropped) {
          setBackCropStatus("failed");
          setBackPdfError("등록증 영역 인식 실패");
          setBackPreview(null);
          setBackPreparedFile(null);
          return;
        }

        finalBlob = await normalizeResidenceCardDimensions(finalBlob, "back");
        if (!active) return;

        createdUrl = URL.createObjectURL(finalBlob);
        setBackPreview(createdUrl);
        setBackPreparedFile(new File([finalBlob], `${baseName}_cropped.png`, { type: "image/png" }));"""

content = content.replace(back_old, back_new)

with open('/app/applet/src/components/document-ocr/ResidenceCardUploadModal.tsx', 'w', encoding='utf-8') as f:
    f.write(content)
print("Done patching modal.")
