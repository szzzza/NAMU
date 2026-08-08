import sys

def main():
    file_path = "src/components/document-ocr/OcrReviewModal.tsx"
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    # Replacements
    target_1 = 'className="relative w-full max-w-2xl bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden my-8"'
    replacement_1 = 'className="relative flex flex-col w-full max-w-2xl max-h-[90vh] bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden my-4"'
    
    target_2 = '<div className="p-6 max-h-[70vh] overflow-y-auto space-y-4">'
    replacement_2 = '<div className="p-6 flex-1 min-h-0 overflow-y-auto space-y-4">'
    
    target_3 = '''              {isAdmin && (
                <div className="mt-6 border border-neutral-200 dark:border-neutral-700 rounded-lg p-4 bg-neutral-50 dark:bg-neutral-800/50">
                  <h3 className="text-sm font-medium text-neutral-900 dark:text-white mb-2 flex items-center justify-between">
                    <span>발급일 OCR 진단 보기 ({diagnostic?.buildInfo?.buildId || BUILD_INFO.buildId})</span>
                    {diagnostic && (
                      <button 
                        type="button"
                        className="text-xs px-2 py-1 bg-neutral-200 dark:bg-neutral-700 rounded hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors"
                        onClick={() => {
                          if(diagnostic.passes) {
                            diagnostic.passes.forEach((p: any) => {
                              if(p.previewUrl) URL.revokeObjectURL(p.previewUrl);
                            });
                          }
                          // Can't delete prop directly
                          // Force update using a dummy state or just alert
                          alert("진단 정보가 지워졌습니다. 모달을 닫고 다시 열면 반영됩니다.");
                        }}
                      >
                        OCR 진단 정보 지우기
                      </button>
                    )}
                  </h3>
                  
                  {!diagnostic ? (
                    ocrStatus ? (
                      <div className="text-sm text-red-500 flex flex-col gap-1">
                        <p>OCR 처리는 완료되었지만 진단 정보 전달에 실패했습니다.</p>
                        <code className="text-[10px] bg-red-50 dark:bg-red-900/20 px-1 py-0.5 rounded w-fit">DIAGNOSTIC_PROPAGATION_MISSING</code>
                      </div>
                    ) : (
                      <p className="text-sm text-neutral-500">발급일 OCR 진단 정보가 생성되지 않았습니다.</p>
                    )
                  ) : (
                    <>
                      <pre className="text-xs text-neutral-600 dark:text-neutral-300 overflow-x-auto whitespace-pre-wrap max-h-60 overflow-y-auto">
                        {JSON.stringify(diagnostic, (key, value) => {
                          if(key === 'previewUrl' && value) return '[Preview URL Generated]';
                          return value;
                        }, 2)}
                      </pre>
                      {diagnostic.passes && (
                        <div className="mt-4 grid grid-cols-2 gap-2">
                          {diagnostic.passes.map((p: any, i: number) => (
                            p.previewUrl ? (
                              <div key={i} className="flex flex-col gap-1 border p-2 bg-white dark:bg-neutral-900">
                                <span className="text-[10px] text-neutral-500">{p.sourceMeta}</span>
                                <img src={p.previewUrl} alt="crop" className="max-w-full h-auto border" />
                              </div>
                            ) : null
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}'''
              
    replacement_3 = '''              {isAdmin && (
                <details className="mt-6 border border-neutral-200 dark:border-neutral-700 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 group">
                  <summary className="text-sm font-medium text-neutral-900 dark:text-white p-4 cursor-pointer flex items-center justify-between select-none">
                    <span>발급일 OCR 진단 보기 ({diagnostic?.buildInfo?.buildId || BUILD_INFO.buildId})</span>
                    {diagnostic && (
                      <button 
                        type="button"
                        className="text-xs px-2 py-1 bg-neutral-200 dark:bg-neutral-700 rounded hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors"
                        onClick={(e) => {
                          e.preventDefault();
                          if(diagnostic.passes) {
                            diagnostic.passes.forEach((p: any) => {
                              if(p.previewUrl) URL.revokeObjectURL(p.previewUrl);
                            });
                          }
                          // Can't delete prop directly
                          // Force update using a dummy state or just alert
                          alert("진단 정보가 지워졌습니다. 모달을 닫고 다시 열면 반영됩니다.");
                        }}
                      >
                        OCR 진단 정보 지우기
                      </button>
                    )}
                  </summary>
                  
                  <div className="p-4 pt-0 border-t border-neutral-200 dark:border-neutral-700">
                    {!diagnostic ? (
                      ocrStatus ? (
                        <div className="text-sm text-red-500 flex flex-col gap-1">
                          <p>OCR 처리는 완료되었지만 진단 정보 전달에 실패했습니다.</p>
                          <code className="text-[10px] bg-red-50 dark:bg-red-900/20 px-1 py-0.5 rounded w-fit">DIAGNOSTIC_PROPAGATION_MISSING</code>
                        </div>
                      ) : (
                        <p className="text-sm text-neutral-500">발급일 OCR 진단 정보가 생성되지 않았습니다.</p>
                      )
                    ) : (
                      <>
                        <pre className="text-xs text-neutral-600 dark:text-neutral-300 overflow-x-auto whitespace-pre-wrap max-h-60 overflow-y-auto">
                          {JSON.stringify(diagnostic, (key, value) => {
                            if(key === 'previewUrl' && value) return '[Preview URL Generated]';
                            return value;
                          }, 2)}
                        </pre>
                        {diagnostic.passes && (
                          <div className="mt-4 grid grid-cols-2 gap-2">
                            {diagnostic.passes.map((p: any, i: number) => (
                              p.previewUrl ? (
                                <div key={i} className="flex flex-col gap-1 border p-2 bg-white dark:bg-neutral-900">
                                  <span className="text-[10px] text-neutral-500">{p.sourceMeta}</span>
                                  <img src={p.previewUrl} alt="crop" className="max-w-full h-auto border" />
                                </div>
                              ) : null
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </details>
              )}'''

    if target_1 in content:
        content = content.replace(target_1, replacement_1)
        print("Replaced target 1")
    else:
        print("Target 1 not found")
        
    if target_2 in content:
        content = content.replace(target_2, replacement_2)
        print("Replaced target 2")
    else:
        print("Target 2 not found")
        
    if target_3 in content:
        content = content.replace(target_3, replacement_3)
        print("Replaced target 3")
    else:
        print("Target 3 not found")

    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)

if __name__ == "__main__":
    main()
