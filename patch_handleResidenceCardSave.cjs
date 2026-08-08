const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const anchor = `  const handleStartPassportOcr = async () => {`;
const insert = `  const handleResidenceCardSave = async (
    cardType: "alien_registration_card_blue" | "overseas_korean_resident_card_yellow" | "permanent_resident_card_green",
    frontFile: File | null,
    backFile: File | null,
    performOcr: boolean
  ) => {
    setShowResidenceCardModal(false);

    let uploadedFrontId: string | null = null;
    let uploadedBackId: string | null = null;
    
    setIsUploading(true);
    setUploadProgress(0);
    
    // Upload files
    try {
      if (frontFile) {
        const id = await uploadAsLatestDocument(frontFile, "alien_registration_card", "외국인등록증_앞면");
        uploadedFrontId = id;
      }
      if (backFile) {
        const id = await uploadAsLatestDocument(backFile, "alien_registration_card", "외국인등록증_뒷면");
        uploadedBackId = id;
      }
    } catch (e) {
      console.error(e);
      setToast({ message: "파일 저장 실패", type: "error" });
      setIsUploading(false);
      return;
    }
    
    setIsUploading(false);

    if (!performOcr || !frontFile) {
      setToast({ message: "파일만 저장되었습니다.", type: "success" });
      return;
    }
    
    // OCR on Front File
    const controller = new AbortController();
    setOcrAbortController(controller);
    setIsOcrAnalyzing(true);
    setOcrProgress(0.05);
    setOcrStep("문서 원본 이미지 로딩 중...");

    await new Promise(resolve => setTimeout(resolve, 50));

    try {
      const result = await processAlienCardOcr(frontFile, (stepText, progressVal) => {
        setOcrStep(stepText);
        setOcrProgress(progressVal);
      });

      setIsOcrAnalyzing(false);
      setOcrAbortController(null);

      if (result.ocrStatus === "failed") {
        setToast({ message: "파일 저장 완료 · 인식 실패", type: "error" });
        alert(
          result.validationErrors?.[0] ||
            "외국인등록증 정보를 정확히 인식하지 못했습니다. 파일은 정상적으로 저장되었습니다."
        );
        return;
      }

      clearOcrTemporaryState();
      setOcrResult(result);

      if (result.ocrData) {
        const reviews = compareCustomerAndOcr(formData, result.ocrData, false); // false for ARC
        setOcrFields(reviews);
        setOcrEditedValues({});
        setShowOcrReview(true);
        if (result.ocrStatus === "needs_review") {
          setToast({ message: "파일 저장 완료 · 일부 항목 확인 필요", type: "warning" });
        } else {
          setToast({ message: "파일 저장 완료 · 인식 성공", type: "success" });
        }
      }
    } catch (error) {
      console.error(error);
      setIsOcrAnalyzing(false);
      setOcrAbortController(null);
      setToast({ message: "파일 저장 완료 · 인식 실패", type: "error" });
      alert("OCR 분석 중 오류가 발생했습니다. 파일은 저장되었습니다.");
    }
  };

`;

content = content.replace(anchor, insert + anchor);
fs.writeFileSync(file, content);
console.log("Patched handleResidenceCardSave");
