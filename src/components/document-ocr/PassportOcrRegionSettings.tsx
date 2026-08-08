import React, { useState } from "react";
import { getPassportOcrRegion } from "../../config/passportOcrRegionRegistry";
import { PassportOcrRegionKey } from "../../types/passportOcrRegions";
import { PassportOcrRegionEditor } from "./PassportOcrRegionEditor";
import { Settings, Info, RotateCw } from "lucide-react";

export function PassportOcrRegionSettings() {
  const [localDraft, setLocalDraft] = useState<Record<PassportOcrRegionKey, { x: number; y: number; width: number; height: number }> | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  const regions: { key: PassportOcrRegionKey; label: string; desc: string }[] = [
    {
      key: "mrz",
      label: "MRZ 영역",
      desc: "여권 하단의 기계판독역(Machine Readable Zone) 인식 영역",
    },
    {
      key: "labelAndDate",
      label: "발급일자 영역",
      desc: "여권 상단 또는 중단에 위치한 발급일자(Issue Date) 인식 영역",
    },
    {
      key: "narrowRow",
      label: "중국 여권 발급일자 좁은 영역",
      desc: "중국 여권의 발급일자 및 주변부를 정밀 탐색하기 위한 좁은 감지 영역",
    },
    {
      key: "expanded",
      label: "중국 여권 발급일자 확장 영역",
      desc: "중국 여권의 비전 분석 보정 및 노이즈 필터링을 위한 확장 보완 영역",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Title & Description */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-bold dark:text-white">여권 OCR 영역 설정</h3>
            <span className={`px-2.5 py-1 text-xs font-bold rounded-full border ${localDraft ? "bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200/50" : "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border-emerald-200/50"}`}>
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
