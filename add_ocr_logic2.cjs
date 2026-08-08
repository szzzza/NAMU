const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const funcTarget = `const handleSelectCandidate = (candidate: any) => {`;
const funcImpl = `const handleStartPassportOcr = async () => {
    if (!passportFile) return;

    if (passportFile.type === "application/pdf") {
      alert(
        "PDF 형식의 문서는 자동 인식이 지원되지 않습니다.\\n\\n선명한 이미지 파일(JPG, JPEG, PNG, WEBP)을 업로드하신 후 자동 인식을 실행해 주세요."
      );
      return;
    }

    const controller = new AbortController();
    setOcrAbortController(controller);
    setIsOcrAnalyzing(true);
    setOcrProgress(0.05);
    setOcrStep("문서 원본 이미지 로딩 중...");

    try {
      const result = await processPassportOcr(passportFile, (stepText, progressVal) => {
        setOcrStep(stepText);
        setOcrProgress(progressVal);
      }, controller.signal);

      setIsOcrAnalyzing(false);
      setOcrAbortController(null);

      if (result.ocrStatus === "failed") {
        alert(
          result.validationErrors?.[0] ||
            "여권 정보를 정확히 인식하지 못했습니다. 원본 문서를 확인하거나 직접 입력해 주세요."
        );
        return;
      }

      setOcrResult(result);
      setShowOcrReview(true);
    } catch (err) {
      if (err instanceof Error && err.message === "OCR cancelled") {
        console.log("OCR was cancelled by user.");
        return;
      }
      setIsOcrAnalyzing(false);
      setOcrAbortController(null);
      console.error("OCR Error:", err);
      alert(
        err instanceof Error
          ? err.message
          : "여권 정보를 정확히 인식하지 못했습니다. 원본 문서를 확인하거나 직접 입력해 주세요."
      );
    }
  };

  const handleSelectCandidate = (candidate: any) => {`;

if (content.includes(funcTarget)) {
  content = content.replace(funcTarget, funcImpl);
  fs.writeFileSync(file, content);
  console.log("Successfully injected handleStartPassportOcr.");
} else {
  console.log("Target string not found in the file.");
}
