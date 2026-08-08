const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardUploadModal.tsx';
let code = fs.readFileSync(file, 'utf8');

// We need to replace the processFile definition in both front and back.
// For front:
code = code.replace(/    const processFile = async \(blob: Blob, baseName: string\) => \{[\s\S]*?if \(!active\) return;\s+createdUrl = URL\.createObjectURL\(croppedBlob\);\s+setFrontPreview\(createdUrl\);\s+setFrontPreparedFile\(new File\(\[croppedBlob\], \`\$\{baseName\}_cropped\.jpg\`, \{ type: "image\/jpeg" \}\)\);\s+setFrontCropStatus\(isCropped \? "success" : "fallback"\);\s+setFrontPdfError\(null\);\s+\} catch \(err\) \{[\s\S]*?\} finally \{[\s\S]*?\}\s+\};/, `    const processFile = async (blob: Blob, baseName: string) => {
      setFrontCropStatus("loading");
      try {
        const { blob: croppedBlob, isCropped } = await detectAndCropCard(blob);
        if (!active) return;
        
        if (!isCropped) {
          setFrontCropStatus("failed");
          setFrontPdfError("등록증 영역을 찾지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setFrontPreview(null);
          setFrontPreparedFile(null);
          return;
        }

        createdUrl = URL.createObjectURL(croppedBlob);
        setFrontPreview(createdUrl);
        setFrontPreparedFile(new File([croppedBlob], \`\${baseName}_cropped.jpg\`, { type: "image/jpeg" }));
        setFrontCropStatus("success");
        setFrontPdfError(null);
      } catch (err) {
        console.error("Failed to process front image:", err);
        if (active) {
          setFrontCropStatus("failed");
          setFrontPdfError("등록증 영역을 찾지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setFrontPreview(null);
          setFrontPreparedFile(null);
        }
      } finally {
        if (active) {
          setFrontPdfLoading(false);
        }
      }
    };`);

// For back:
code = code.replace(/    const processFile = async \(blob: Blob, baseName: string\) => \{[\s\S]*?if \(!active\) return;\s+createdUrl = URL\.createObjectURL\(croppedBlob\);\s+setBackPreview\(createdUrl\);\s+setBackPreparedFile\(new File\(\[croppedBlob\], \`\$\{baseName\}_cropped\.jpg\`, \{ type: "image\/jpeg" \}\)\);\s+setBackCropStatus\(isCropped \? "success" : "fallback"\);\s+setBackPdfError\(null\);\s+\} catch \(err\) \{[\s\S]*?\} finally \{[\s\S]*?\}\s+\};/, `    const processFile = async (blob: Blob, baseName: string) => {
      setBackCropStatus("loading");
      try {
        const { blob: croppedBlob, isCropped } = await detectAndCropCard(blob);
        if (!active) return;
        
        if (!isCropped) {
          setBackCropStatus("failed");
          setBackPdfError("등록증 영역을 찾지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setBackPreview(null);
          setBackPreparedFile(null);
          return;
        }

        createdUrl = URL.createObjectURL(croppedBlob);
        setBackPreview(createdUrl);
        setBackPreparedFile(new File([croppedBlob], \`\${baseName}_cropped.jpg\`, { type: "image/jpeg" }));
        setBackCropStatus("success");
        setBackPdfError(null);
      } catch (err) {
        console.error("Failed to process back image:", err);
        if (active) {
          setBackCropStatus("failed");
          setBackPdfError("등록증 영역을 찾지 못했습니다. 다른 파일을 선택하거나 다시 시도해 주세요.");
          setBackPreview(null);
          setBackPreparedFile(null);
        }
      } finally {
        if (active) {
          setBackPdfLoading(false);
        }
      }
    };`);

fs.writeFileSync(file, code);
