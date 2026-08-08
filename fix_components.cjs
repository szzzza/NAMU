const fs = require('fs');

const passportFile = 'src/components/document-ocr/PassportOcrRegionSettings.tsx';
let passportContent = fs.readFileSync(passportFile, 'utf8');
const pStart = passportContent.indexOf('  return (');
if(pStart !== -1) {
  passportContent = passportContent.slice(0, pStart) + `  return (
    <div className="space-y-6">
      {/* Title & Description */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-bold dark:text-white">여권 OCR 영역 설정</h3>
            <span className={\`px-2.5 py-1 text-xs font-bold rounded-full border \${localDraft ? "bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200/50" : "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border-emerald-200/50"}\`}>
              {localDraft ? "로컬 미리보기 사용 중" : "기본 설정 사용 중"}
            </span>
          </div>
          
          <div className="flex items-center gap-2">
            {localDraft && (
              <button
                type="button"
                onClick={() => setLocalDraft(null)}
                className="px-4 py-2.5 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition flex items-center justify-center gap-1.5"
              >
                <RotateCw size={14} />
                기본값으로 되돌리기
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsEditorOpen(true)}
              className="px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition shrink-0 flex items-center justify-center gap-1.5 shadow-md shadow-blue-100 dark:shadow-none"
            >
              <Settings size={14} />
              영역 설정
            </button>
          </div>
        </div>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          여권 문자 인식에 사용되는 기본 영역을 확인하고 관리합니다. 실제 크롭 기준 좌표를 확인하고 시뮬레이션용 이미지를 불러와 드래그 및 정밀 세부 조정할 수 있습니다.
        </p>
      </div>

      {localDraft && (
        <div className="flex items-start gap-3 p-4 border rounded-2xl bg-amber-50 dark:bg-amber-950/20 border-amber-200/50 dark:border-amber-900/50 text-amber-800 dark:text-amber-300">
          <Info className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <p className="text-xs leading-relaxed">
            <strong>주의:</strong> 현재 표시된 좌표는 브라우저 로컬 미리보기 전용입니다. <strong>실제 여권 OCR 작업은 계속 기본 설정을 사용합니다.</strong>
          </p>
        </div>
      )}

      {/* Interactive OCR Region Editor Modal */}
      {isEditorOpen && (
        <PassportOcrRegionEditor
          isOpen={isEditorOpen}
          onClose={() => setIsEditorOpen(false)}
          initialDraft={localDraft}
          onSave={(draft) => setLocalDraft(draft)}
        />
      )}
    </div>
  );
}
`;
  fs.writeFileSync(passportFile, passportContent, 'utf8');
}


const residenceFile = 'src/components/document-ocr/ResidenceCardOcrRegionSettings.tsx';
let residenceContent = fs.readFileSync(residenceFile, 'utf8');
const rStart = residenceContent.indexOf('  return (');
if(rStart !== -1) {
  residenceContent = residenceContent.slice(0, rStart) + `  return (
    <div className="space-y-6 mt-12">
      {/* Title & Description */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-bold dark:text-white">등록증 OCR 영역 설정</h3>
            <span className={\`px-2.5 py-1 text-xs font-bold rounded-full border \${hasLocalSettings ? "bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200/50" : "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border-emerald-200/50"}\`}>
              {hasLocalSettings ? "사용자 설정 사용 중" : "기본 설정 사용 중"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {hasLocalSettings && (
              <button
                type="button"
                onClick={handleClear}
                className="px-4 py-2.5 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition flex items-center justify-center gap-1.5"
              >
                <RotateCw size={14} />
                기본값 복원
              </button>
            )}
            
            <button
              type="button"
              onClick={() => setIsEditorOpen(true)}
              className="px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition shrink-0 flex items-center justify-center gap-1.5 shadow-md"
            >
              <Settings size={14} />
              영역 편집
            </button>
          </div>
        </div>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          외국인등록증, 거소신고증, 영주증의 앞/뒷면 OCR 인식 영역을 설정합니다.
        </p>
      </div>

      <div className="flex gap-4">
        <select 
          value={docType} 
          onChange={(e) => setDocType(e.target.value as ResidenceDocumentType)}
          className="p-2 border rounded bg-white dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 text-sm"
        >
          <option value="registration">외국인등록증</option>
          <option value="residence">거소신고증</option>
          <option value="permanent">영주증</option>
        </select>

        <select 
          value={side} 
          onChange={(e) => setSide(e.target.value as ResidenceDocumentSide)}
          className="p-2 border rounded bg-white dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 text-sm"
        >
          <option value="front">앞면</option>
          <option value="back">뒷면</option>
        </select>
      </div>

      {isEditorOpen && (
        <ResidenceCardOcrRegionEditor
          isOpen={isEditorOpen}
          onClose={() => setIsEditorOpen(false)}
          docType={docType}
          side={side}
          initialRegions={regions}
          onSave={(newRegions) => {
            saveResidenceRegions(docType, side, newRegions);
            setRenderTrigger(v => v + 1);
            setIsEditorOpen(false);
          }}
        />
      )}
    </div>
  );
}
`;
  fs.writeFileSync(residenceFile, residenceContent, 'utf8');
}

console.log("Done");
