const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target = `                                  <div className="flex items-center gap-2 shrink-0">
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
                                    )}`;

const replacement = `                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={isOcrAnalyzing}
                                      onClick={handleStartPassportOcr}
                                      className={\`text-[11px] font-bold transition-colors px-2 py-1 rounded \${
                                        isOcrAnalyzing
                                          ? "text-neutral-400 bg-neutral-100 dark:text-neutral-500 dark:bg-neutral-800 cursor-not-allowed"
                                          : "text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"
                                      }\`}
                                    >
                                      {isOcrAnalyzing ? "분석 중" : ocrResult ? "다시 분석" : "여권 분석"}
                                    </button>
                                    {ocrResult && (
                                      <button
                                        type="button"
                                        disabled={isOcrAnalyzing}
                                        onClick={() => setShowOcrReview(true)}
                                        className={\`text-[11px] font-bold transition-colors px-2 py-1 rounded \${
                                          isOcrAnalyzing
                                            ? "text-neutral-400 bg-neutral-100 dark:text-neutral-500 dark:bg-neutral-800 cursor-not-allowed"
                                            : "text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 bg-blue-50 dark:bg-blue-950/30"
                                        }\`}
                                      >
                                        결과 보기
                                      </button>
                                    )}`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(file, content);
  console.log("Successfully updated OCR buttons for analyzing state.");
} else {
  console.log("Target string not found in the file.");
}
