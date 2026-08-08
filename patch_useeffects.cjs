const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardUploadModal.tsx';
let code = fs.readFileSync(file, 'utf8');

const startMarker = "// Handle front file preview and prepared image representation";
const endMarker = "  useEffect(() => {\n    if (isOpen) {";

const startIndex = code.indexOf(startMarker);
const endIndex = code.indexOf(endMarker);

if (startIndex === -1 || endIndex === -1) {
  console.error("Markers not found");
  process.exit(1);
}

const newUseEffects = `// Handle front file preview and prepared image representation
  useEffect(() => {
    if (!frontFile) {
      setFrontPreview(null);
      setFrontPreparedFile(null);
      setFrontCropStatus("idle");
      return;
    }
    let active = true;
    let createdUrl: string | null = null;

    const processFile = async (blob: Blob, baseName: string) => {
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
    };

    if (frontFile.type === "application/pdf" || frontFile.name.toLowerCase().endsWith(".pdf")) {
      setFrontPdfLoading(true);
      setFrontPdfError(null);
      const render = async () => {
        try {
          const { blob } = await renderPdfPageToBlob(frontFile, frontPdfPage);
          if (!active) return;
          await processFile(blob, \`front_page_\${frontPdfPage}\`);
        } catch (err) {
          console.error("Failed to render front PDF page:", err);
          if (active) {
            setFrontPdfError("PDF 페이지를 불러오지 못했습니다.");
            setFrontPreview(null);
            setFrontPreparedFile(null);
            setFrontPdfLoading(false);
            setFrontCropStatus("failed");
          }
        }
      };
      render();
    } else {
      processFile(frontFile, frontFile.name.replace(/\\.[^/.]+$/, ""));
    }

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [frontFile, frontPdfPage]);

  // Handle back file preview and prepared image representation
  useEffect(() => {
    if (!backFile) {
      setBackPreview(null);
      setBackPreparedFile(null);
      setBackCropStatus("idle");
      return;
    }
    let active = true;
    let createdUrl: string | null = null;

    const processFile = async (blob: Blob, baseName: string) => {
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
    };

    if (backFile.type === "application/pdf" || backFile.name.toLowerCase().endsWith(".pdf")) {
      setBackPdfLoading(true);
      setBackPdfError(null);
      const render = async () => {
        try {
          const { blob } = await renderPdfPageToBlob(backFile, backPdfPage);
          if (!active) return;
          await processFile(blob, \`back_page_\${backPdfPage}\`);
        } catch (err) {
          console.error("Failed to render back PDF page:", err);
          if (active) {
            setBackPdfError("PDF 페이지를 불러오지 못했습니다.");
            setBackPreview(null);
            setBackPreparedFile(null);
            setBackPdfLoading(false);
            setBackCropStatus("failed");
          }
        }
      };
      render();
    } else {
      processFile(backFile, backFile.name.replace(/\\.[^/.]+$/, ""));
    }

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [backFile, backPdfPage]);

`;

code = code.substring(0, startIndex) + newUseEffects + code.substring(endIndex);
fs.writeFileSync(file, code);
