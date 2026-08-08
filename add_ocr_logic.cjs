const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

// Add imports
const imports = `import { processPassportOcr } from "../services/ocr/passportOcrService";
import { OcrProgressModal } from "./document-ocr/OcrProgressModal";
import { OcrReviewModal } from "./document-ocr/OcrReviewModal";\n`;

if (!content.includes('import { processPassportOcr }')) {
  content = content.replace('import React,', imports + 'import React,');
}

// Add state variables
const stateTarget = `const [passportFile, setPassportFile] = useState<File | null>(null);`;
const stateVars = `const [passportFile, setPassportFile] = useState<File | null>(null);
  const [isOcrAnalyzing, setIsOcrAnalyzing] = useState(false);
  const [ocrStep, setOcrStep] = useState("");
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrResult, setOcrResult] = useState<any>(null);
  const [showOcrReview, setShowOcrReview] = useState(false);
  const [ocrAbortController, setOcrAbortController] = useState<AbortController | null>(null);`;

content = content.replace(stateTarget, stateVars);

// Add the processing function
const funcTarget = `const handleSelectCandidate = (cand: CustomerCandidate) => {`;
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

  const handleSelectCandidate = (cand: CustomerCandidate) => {`;

content = content.replace(funcTarget, funcImpl);

// Replace passport file card
const cardTarget = `{passportFile && (
                              <div className="flex items-center justify-between p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-sm">
                                <div className="flex items-center gap-2 overflow-hidden">
                                  <FileText size={14} className="text-blue-500 shrink-0" />
                                  <span className="text-xs text-neutral-700 dark:text-neutral-200 truncate max-w-[200px] font-medium">
                                    여권: {passportFile.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => document.getElementById("passport-upload-input")?.click()}
                                    className="text-[11px] font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
                                  >
                                    변경
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPassportFile(null)}
                                    className="text-[11px] font-bold text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 transition-colors"
                                  >
                                    삭제
                                  </button>
                                </div>
                              </div>
                            )}`;

const cardReplacement = `{passportFile && (
                              <div className="flex flex-col gap-1.5">
                                <div className="flex items-center justify-between p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-sm">
                                  <div className="flex items-center gap-2 overflow-hidden">
                                    <FileText size={14} className="text-blue-500 shrink-0" />
                                    <span className="text-xs text-neutral-700 dark:text-neutral-200 truncate max-w-[200px] font-medium">
                                      여권: {passportFile.name}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={handleStartPassportOcr}
                                      className="text-[11px] font-bold text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300 transition-colors bg-emerald-50 dark:bg-emerald-950/30 px-2 py-1 rounded"
                                    >
                                      {ocrResult ? "다시 분석" : "여권 분석"}
                                    </button>
                                    {ocrResult && (
                                      <button
                                        type="button"
                                        onClick={() => setShowOcrReview(true)}
                                        className="text-[11px] font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors bg-blue-50 dark:bg-blue-950/30 px-2 py-1 rounded"
                                      >
                                        결과 보기
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => document.getElementById("passport-upload-input")?.click()}
                                      className="text-[11px] font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
                                    >
                                      변경
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPassportFile(null);
                                        setOcrResult(null);
                                        setShowOcrReview(false);
                                      }}
                                      className="text-[11px] font-bold text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 transition-colors"
                                    >
                                      삭제
                                    </button>
                                  </div>
                                </div>
                                <p className="text-[10px] text-neutral-500 ml-1">
                                  여권 이미지는 브라우저 안에서만 분석되며 외부 OCR 서버로 전송되지 않습니다.
                                </p>
                              </div>
                            )}`;

content = content.replace(cardTarget, cardReplacement);

// Add modals before final form closure
const modalTarget = `      {showShareModal && (`;
const modalReplacement = `      <OcrProgressModal
        isOpen={isOcrAnalyzing}
        step={ocrStep}
        progress={ocrProgress}
        onCancel={() => {
          if (ocrAbortController) ocrAbortController.abort();
          setIsOcrAnalyzing(false);
          setOcrAbortController(null);
        }}
        documentType="passport"
      />

      {showOcrReview && ocrResult && (
        <OcrReviewModal
          isOpen={showOcrReview}
          onClose={() => setShowOcrReview(false)}
          documentType="passport"
          ocrStatus={ocrResult.ocrStatus || ""}
          ocrData={ocrResult.ocrData}
          customerData={formData}
          onApply={() => {
            alert("검토한 여권 정보를 업무 입력칸에 반영하는 기능은 다음 단계에서 지원됩니다.");
          }}
        />
      )}

      {showShareModal && (`;

content = content.replace(modalTarget, modalReplacement);

// Handle file change (clear OCR result on change)
const fileChangeTarget = `                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              setPassportFile(e.target.files[0]);
                            }
                            e.target.value = "";
                          }}`;
const fileChangeReplacement = `                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              setPassportFile(e.target.files[0]);
                              setOcrResult(null);
                              setShowOcrReview(false);
                            }
                            e.target.value = "";
                          }}`;
content = content.replace(fileChangeTarget, fileChangeReplacement);

fs.writeFileSync(file, content);
console.log("Applied OCR logic");
