import sys

with open("src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx", "r") as f:
    content = f.read()

target1 = """              {!imageUrl ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs"
                >
                  <Upload size={14} />
                  등록증 이미지 선택
                </button>
              ) : ("""

replacement1 = """              {!selectedImage ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs"
                >
                  <Upload size={14} />
                  등록증 이미지 선택
                </button>
              ) : ("""

target2 = """                      <p className="text-[10px] text-neutral-400 font-mono">
                        {imageDimensions ? `${imageDimensions.width} × ${imageDimensions.height} px` : "로딩 중..."}
                      </p>
                    </div>"""

replacement2 = """                      <p className="text-[10px] text-neutral-400 font-mono flex items-center gap-2">
                        {processingStatus === "processing" ? "처리 중..." : imageDimensions ? `${imageDimensions.width} × ${imageDimensions.height} px` : "크기 계산 중..."}
                        {processingStatus === "corrected" && <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-700 rounded-sm">원근 보정 완료</span>}
                        {processingStatus === "fallback" && <span className="px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded-sm">자동 크롭 완료</span>}
                        {processingStatus === "failed" && <span className="px-1.5 py-0.5 bg-rose-100 text-rose-700 rounded-sm">등록증 영역 인식 실패</span>}
                      </p>
                    </div>"""

target3 = """              ) : (
                <div className="flex flex-col items-center justify-center space-y-2 text-neutral-400 p-6 text-center">
                  <ImageIcon size={36} className="text-neutral-300 dark:text-neutral-700" />
                  <p className="text-xs font-bold">등록된 이미지가 없습니다.</p>
                  <p className="text-[10px] text-neutral-400">상단의 "등록증 이미지 선택" 버튼을 눌러 테스트용 이미지를 등록해 주세요.</p>
                </div>
              )}"""

replacement3 = """              ) : processingStatus === "processing" ? (
                <div className="flex flex-col items-center justify-center space-y-2 text-neutral-400 p-6 text-center">
                  <p className="text-xs font-bold">처리 중...</p>
                </div>
              ) : processingStatus === "failed" ? (
                <div className="flex flex-col items-center justify-center space-y-2 text-rose-500 p-6 text-center">
                  <p className="text-xs font-bold">등록증 영역 인식 실패</p>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center space-y-2 text-neutral-400 p-6 text-center">
                  <ImageIcon size={36} className="text-neutral-300 dark:text-neutral-700" />
                  <p className="text-xs font-bold">등록된 이미지가 없습니다.</p>
                  <p className="text-[10px] text-neutral-400">상단의 "등록증 이미지 선택" 버튼을 눌러 테스트용 이미지를 등록해 주세요.</p>
                </div>
              )}"""

if target1 in content:
    content = content.replace(target1, replacement1)
else:
    print("Target 1 not found")

if target2 in content:
    content = content.replace(target2, replacement2)
else:
    print("Target 2 not found")
    
if target3 in content:
    content = content.replace(target3, replacement3)
else:
    print("Target 3 not found")

with open("src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx", "w") as f:
    f.write(content)
print("UI updated!")
