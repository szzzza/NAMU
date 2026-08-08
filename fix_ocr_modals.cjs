const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target = `      <AnimatePresence>
        {toast && (`;

const replacement = `      <OcrProgressModal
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

      <AnimatePresence>
        {toast && (`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(file, content);
  console.log("Successfully injected OCR modals.");
} else {
  console.log("Target string not found in the file.");
}
