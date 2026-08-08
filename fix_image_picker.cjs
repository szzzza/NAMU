const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardOcrRegionEditor.tsx';
let content = fs.readFileSync(file, 'utf8');

const oldBlock = `            <div className="flex items-center justify-between bg-neutral-50 dark:bg-neutral-800/50 p-3 rounded-2xl border border-neutral-100 dark:border-neutral-800/80">
              <div className="text-sm font-bold text-neutral-700 dark:text-neutral-300 pl-2">레퍼런스 이미지 업로드 (브라우저 임시)</div>
              <div>
                <input type="file" accept="image/png, image/jpeg, image/jpg, image/webp" ref={fileInputRef} onChange={handleFileChange} className="hidden" />
                <button onClick={() => fileInputRef.current?.click()} className="flex items-center gap-1.5 px-4 py-2 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 text-xs font-bold transition">
                  <Upload size={14} /> 이미지 선택
                </button>
              </div>
            </div>`;

const newBlock = `            {/* Notice */}
            <div className="flex items-start gap-2.5 p-3.5 bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30 rounded-2xl">
              <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-blue-800 dark:text-blue-300 leading-relaxed">
                이 좌표는 현재 브라우저 화면에서만 유지되며 실제 등록증 OCR에는 적용되지 않습니다.
              </p>
            </div>

            {/* Local Image Picker */}
            <div className="flex items-center gap-3">
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/png, image/jpeg, image/webp"
                onChange={handleFileChange}
              />
              {!imageUrl ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs"
                >
                  <Upload size={14} />
                  등록증 이미지 선택
                </button>
              ) : (
                <div className="flex items-center justify-between w-full bg-neutral-50 dark:bg-neutral-800/40 p-3 rounded-2xl border border-neutral-100 dark:border-neutral-800/60">
                  <div className="flex items-center gap-2 min-w-0">
                    <ImageIcon className="w-4 h-4 text-neutral-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate dark:text-neutral-200">{selectedImage?.name}</p>
                      <p className="text-[10px] text-neutral-400 font-mono">
                        {imageDimensions ? \`\${imageDimensions.width} × \${imageDimensions.height} px\` : "로딩 중..."}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 text-xs font-semibold text-neutral-600 bg-white border border-neutral-200 rounded-lg hover:bg-neutral-50 transition"
                    >
                      이미지 변경
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedImage(null)}
                      className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-lg transition"
                      title="이미지 제거"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>`;

if (content.includes(oldBlock)) {
  content = content.replace(oldBlock, newBlock);
  fs.writeFileSync(file, content, 'utf8');
  console.log('Replaced block successfully');
} else {
  console.log('Could not find block');
}
