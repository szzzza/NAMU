import React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Loader2, X } from "lucide-react";

interface OcrProgressModalProps {
  isOpen: boolean;
  step: string;
  progress: number; // 0 to 1
  onCancel: () => void;
  documentType: "passport" | "alien_registration_card";
  errorMessage?: string;
}

export const OcrProgressModal: React.FC<OcrProgressModalProps> = ({
  isOpen,
  step,
  progress,
  onCancel,
  documentType,
  errorMessage,
}) => {
  if (!isOpen) return null;

  const docTypeName = documentType === "passport" ? "여권" : "외국인등록증";

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="relative w-full max-w-md p-6 bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden"
        >
          {/* Top border progress bar */}
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gray-100 dark:bg-gray-700">
            <motion.div
              className={`h-full ${errorMessage ? "bg-red-500" : "bg-blue-600 dark:bg-blue-400"}`}
              initial={{ width: "0%" }}
              animate={{ width: `${progress * 100}%` }}
              transition={{ ease: "easeInOut", duration: 0.3 }}
            />
          </div>

          <div className="flex justify-between items-start mb-4 mt-2">
            <div>
              <h3 className="font-sans text-lg font-semibold text-gray-900 dark:text-gray-100">
                {docTypeName} 정보 자동 분석 중
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                브라우저 기반의 안전한 OCR 엔진을 사용해 분석합니다.
              </p>
            </div>
            <button
              onClick={onCancel}
              className="p-1 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              title="취소"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex flex-col items-center justify-center py-8">
            <div className="relative flex items-center justify-center mb-4">
              <Loader2 className={`w-12 h-12 animate-spin ${errorMessage ? "text-red-500" : "text-blue-600 dark:text-blue-400"}`} />
              <div className="absolute font-mono text-xs font-semibold text-gray-700 dark:text-gray-300">
                {Math.round(progress * 100)}%
              </div>
            </div>

            <p className="font-sans text-sm font-medium text-gray-800 dark:text-gray-200 text-center animate-pulse">
              {step || "분석을 준비하고 있습니다..."}
            </p>
            
            {errorMessage && (
              <div className="mt-4 p-3 bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-sm rounded-lg text-center font-medium w-full border border-red-200 dark:border-red-800/50">
                {errorMessage}
              </div>
            )}
          </div>

          <div className="bg-blue-50 dark:bg-blue-900/30 p-3 rounded-xl border border-blue-100 dark:border-blue-900/50 mb-6">
            <ul className="text-xs text-blue-800 dark:text-blue-300 space-y-1">
              <li className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                정부 기관 제출용 보안이 유지됩니다.
              </li>
              <li className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                원본 이미지는 외부 AI 서버로 전송되지 않습니다.
              </li>
            </ul>
          </div>

          <div className="flex justify-end">
            <button
              onClick={onCancel}
              className="px-4 py-2 font-sans text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl transition-colors"
            >
              분석 취소
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
