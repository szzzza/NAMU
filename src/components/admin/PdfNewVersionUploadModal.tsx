import React, { useState, useRef } from "react";
import { X, Upload, FileText, AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import {
  uploadNewTemplateVersion,
  confirmVersionMapping,
  activateTemplateVersion
} from "../../services/pdfTemplateMappingService";
import { PdfSourceInfo, PdfPageDimension, PdfTemplateVersion } from "../../types/pdfMapping";
import { auth } from "../../firebase";

interface PdfNewVersionUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  templateKey: string;
  templateName: string;
  onSuccess: (newVersion: PdfTemplateVersion) => void;
}

export default function PdfNewVersionUploadModal({
  isOpen,
  onClose,
  templateKey,
  templateName,
  onSuccess,
}: PdfNewVersionUploadModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [memo, setMemo] = useState<string>("");
  const [changeSummary, setChangeSummary] = useState<string>("");
  const [autoActivate, setAutoActivate] = useState<boolean>(true);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pageInfo, setPageInfo] = useState<{ pageCount: number; dimensions: PdfPageDimension[] } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!selected.name.toLowerCase().endsWith(".pdf") && selected.type !== "application/pdf") {
      setErrorMsg("PDF 파일(.pdf)만 업로드할 수 있습니다.");
      return;
    }

    setErrorMsg(null);
    setFile(selected);

    try {
      const buffer = await selected.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
      const numPages = pdf.numPages;
      const dimensions: PdfPageDimension[] = [];

      for (let i = 1; i <= numPages; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 1.0 });
        dimensions.push({
          pageIndex: i - 1,
          width: viewport.width,
          height: viewport.height,
          rotation: viewport.rotation,
        });
      }

      setPageInfo({ pageCount: numPages, dimensions });
    } catch (err: any) {
      console.error("PDF 분석 실패:", err);
      setErrorMsg("PDF 페이지 분석 실패: 파일이 손상되었거나 유효하지 않습니다.");
    }
  };

  const handleUpload = async () => {
    if (!file || !pageInfo) {
      setErrorMsg("업로드할 PDF 파일을 선택해 주세요.");
      return;
    }

    setIsUploading(true);
    setErrorMsg(null);

    try {
      // Convert file to Base64 data URL for durable storage / preview
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const user = auth.currentUser;
      const now = new Date().toISOString();

      const pdfSource: PdfSourceInfo = {
        fileType: "data_url",
        fileName: file.name,
        fileData: dataUrl,
        pageCount: pageInfo.pageCount,
        pageDimensions: pageInfo.dimensions,
        fileSize: file.size,
        uploadedAt: now,
        uploadedBy: user?.uid || "admin",
        uploadedByName: user?.displayName || "관리자",
      };

      const result = await uploadNewTemplateVersion(templateKey, pdfSource, {
        memo: memo.trim() || `새 서식 파일 업로드 (${file.name})`,
        changeSummary: changeSummary.trim() || undefined,
        currentUser: user ? { uid: user.uid, displayName: user.displayName || undefined } : undefined,
      });

      if (!result.success || !result.newVersion) {
        throw new Error(result.error || "새 버전 업로드에 실패했습니다.");
      }

      if (autoActivate) {
        const userParam = user ? { uid: user.uid, displayName: user.displayName || undefined } : undefined;
        await confirmVersionMapping(templateKey, result.newVersion.id, userParam);
        await activateTemplateVersion(templateKey, result.newVersion.id, userParam);
      }

      onSuccess(result.newVersion);
      onClose();
    } catch (err: any) {
      console.error("새 버전 업로드 오류:", err);
      setErrorMsg(err.message || String(err));
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-lg bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50 dark:bg-neutral-900/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-blue-100 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-xl">
              <Upload size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">새 PDF 서식 버전 업로드</h3>
              <p className="text-xs text-neutral-500">{templateName}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-200/50 dark:hover:bg-neutral-800"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-5 text-xs">
          {/* File Picker */}
          <div className="space-y-2">
            <label className="block font-bold text-neutral-700 dark:text-neutral-300">
              PDF 파일 선택 <span className="text-red-500">*</span>
            </label>
            <input
              type="file"
              ref={fileInputRef}
              accept=".pdf,application/pdf"
              onChange={handleFileChange}
              className="hidden"
            />
            <div
              onClick={() => fileInputRef.current?.click()}
              className="p-6 border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-blue-500 dark:hover:border-blue-500 rounded-xl flex flex-col items-center justify-center gap-2 bg-neutral-50/50 dark:bg-neutral-850 cursor-pointer transition-colors text-center"
            >
              <FileText size={28} className="text-neutral-400 dark:text-neutral-500" />
              {file ? (
                <div>
                  <p className="font-bold text-neutral-800 dark:text-neutral-200">{file.name}</p>
                  <p className="text-[11px] text-neutral-500">
                    {(file.size / 1024).toFixed(1)} KB • {pageInfo?.pageCount || 1} 페이지
                  </p>
                </div>
              ) : (
                <div>
                  <p className="font-medium text-neutral-700 dark:text-neutral-300">
                    클릭하여 컴퓨터에서 새 PDF 서식 파일을 선택하세요
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-0.5">또는 파일을 여기에 끌어다 놓으세요</p>
                </div>
              )}
            </div>
          </div>

          {/* Auto Activate Option Toggle */}
          <div className="p-3 bg-blue-50/70 dark:bg-blue-950/30 rounded-xl border border-blue-200/60 dark:border-blue-900/40">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoActivate}
                onChange={(e) => setAutoActivate(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-800"
              />
              <div>
                <span className="font-bold text-blue-900 dark:text-blue-200">
                  업로드 후 즉시 활성 서식으로 적용 (추천)
                </span>
                <p className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">
                  체크 시 새로 업로드한 PDF가 즉시 최신 활성 서식으로 반영되어 출력 및 자동 작성에 바로 사용됩니다.
                </p>
              </div>
            </label>
          </div>

          {/* Policy Information Note */}
          <div className="p-3 bg-neutral-50 dark:bg-neutral-800/50 rounded-xl border border-neutral-200 dark:border-neutral-700 text-[11px] text-neutral-600 dark:text-neutral-400 space-y-1">
            <p className="font-bold flex items-center gap-1.5 text-neutral-800 dark:text-neutral-200">
              <CheckCircle2 size={13} className="text-blue-600" />
              서식 버전 관리 안내:
            </p>
            <ul className="list-disc list-inside space-y-0.5 text-neutral-500 dark:text-neutral-400">
              <li>기존 버전의 좌표 매핑 항목이 자동으로 복사되어 계승됩니다.</li>
              <li>체크 해제 시 '매핑 확인 필요' 상태로 등록되며 기존 서식이 유효하게 유지됩니다.</li>
            </ul>
          </div>

          {/* Memo Input */}
          <div className="space-y-1.5">
            <label className="block font-bold text-neutral-700 dark:text-neutral-300">버전 메모 / 사유</label>
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 2026년 개정 서식 반영"
              className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-500 dark:text-neutral-100"
            />
          </div>

          {/* Change Summary */}
          <div className="space-y-1.5">
            <label className="block font-bold text-neutral-700 dark:text-neutral-300">변경 내용 요약 (선택)</label>
            <textarea
              value={changeSummary}
              onChange={(e) => setChangeSummary(e.target.value)}
              placeholder="서식 개정 내용이나 변경 사항을 입력하세요."
              rows={2}
              className="w-full px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-500 dark:text-neutral-100 resize-none"
            />
          </div>

          {errorMsg && (
            <div className="p-3 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400 rounded-xl border border-red-200 dark:border-red-900/30 flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-end gap-2 bg-neutral-50 dark:bg-neutral-900/50">
          <button
            onClick={onClose}
            disabled={isUploading}
            className="px-4 py-2 text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200/60 dark:hover:bg-neutral-800 rounded-xl transition-colors"
          >
            취소
          </button>
          <button
            onClick={handleUpload}
            disabled={!file || isUploading}
            className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm disabled:opacity-50 transition-colors"
          >
            {isUploading ? (
              <>
                <RefreshCw size={14} className="animate-spin" />
                업로드 및 새 버전 생성 중...
              </>
            ) : (
              <>
                <Upload size={14} />
                새 버전 등록
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
