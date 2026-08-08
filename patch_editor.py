import re

with open('/app/applet/src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# Add import for renderPdfPageToBlob
import_str = 'import { detectAndCropCard } from "./ResidenceCardUploadModal";\n'
new_import_str = 'import { detectAndCropCard, renderPdfPageToBlob } from "./ResidenceCardUploadModal";\n'
content = content.replace(import_str, new_import_str)

# Update handleFileChange
old_file_change = """const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
      if (validTypes.includes(f.type)) {
        setSelectedImage(f);
      } else {
        alert("PNG, JPG, JPEG, WEBP 이미지만 지원합니다.");
      }"""

new_file_change = """const validTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp", "application/pdf"];
      if (validTypes.includes(f.type) || f.name.toLowerCase().endsWith(".pdf")) {
        setSelectedImage(f);
      } else {
        alert("PNG, JPG, JPEG, WEBP, PDF 파일만 지원합니다.");
      }"""
content = content.replace(old_file_change, new_file_change)

# Update processImage
old_process_image = """      const processImage = async () => {
        try {
          const perspectiveResult = await correctResidenceCardPerspective(selectedImage);
          if (!active) return;
          
          let finalBlob: Blob = selectedImage;
          let isCropped = false;
          let isFallback = false;
          if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
            finalBlob = perspectiveResult.rectifiedBlob;
            isCropped = true;
          } else {
            isFallback = true;
            const detectResult = await detectAndCropCard(selectedImage, side === "back");
            if (!active) return;
            finalBlob = detectResult.blob;
            isCropped = detectResult.isCropped;
          }"""

new_process_image = """      const processImage = async () => {
        try {
          let imageToProcess: Blob = selectedImage;
          if (selectedImage.type === "application/pdf" || selectedImage.name.toLowerCase().endsWith(".pdf")) {
            const pdfResult = await renderPdfPageToBlob(selectedImage, 1);
            if (!active) return;
            imageToProcess = pdfResult.blob;
          }

          const perspectiveResult = await correctResidenceCardPerspective(imageToProcess);
          if (!active) return;
          
          let finalBlob: Blob = imageToProcess;
          let isCropped = false;
          let isFallback = false;
          if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
            finalBlob = perspectiveResult.rectifiedBlob;
            isCropped = true;
          } else {
            isFallback = true;
            const detectResult = await detectAndCropCard(imageToProcess, side === "back");
            if (!active) return;
            finalBlob = detectResult.blob;
            isCropped = detectResult.isCropped;
          }"""
content = content.replace(old_process_image, new_process_image)

with open('/app/applet/src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', 'w', encoding='utf-8') as f:
    f.write(content)
print("Done patching.")
