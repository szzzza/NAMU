import re

with open('/app/applet/src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# Replace processImage block using regex
old_pattern = re.compile(r'const processImage = async \(\) => \{\s+try \{\s+const perspectiveResult = await correctResidenceCardPerspective\(selectedImage\);\s+if \(!active\) return;\s+let finalBlob: Blob = selectedImage;\s+let isCropped = false;\s+let isFallback = false;\s+if \(perspectiveResult\.status === \'corrected\' && perspectiveResult\.rectifiedBlob\) \{\s+finalBlob = perspectiveResult\.rectifiedBlob;\s+isCropped = true;\s+\} else \{\s+isFallback = true;\s+const detectResult = await detectAndCropCard\(selectedImage, side === "back"\);\s+if \(!active\) return;\s+finalBlob = detectResult\.blob;\s+isCropped = detectResult\.isCropped;\s+\}')

new_block = """const processImage = async () => {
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

if old_pattern.search(content):
    content = old_pattern.sub(new_block, content)
    with open('/app/applet/src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx', 'w', encoding='utf-8') as f:
        f.write(content)
    print("Replaced processImage successfully.")
else:
    print("Could not find processImage block to replace.")
