import React, { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Loader2, RefreshCw, Trash2, Upload, User } from "lucide-react";
import { UserProfile } from "../types";
import {
  StaffTemplatePdfMap,
  deleteStaffTemplatePdf,
  listStaffTemplatePdfs,
  saveStaffTemplatePdf,
} from "../services/staffTemplatePdfService";

interface StaffTemplatePdfManagerProps {
  templateDocId?: string | null;
  templateCategory: string;
  templateName: string;
  profile: UserProfile;
  users: UserProfile[];
  onToast?: (msg: string, type: "success" | "error") => void;
}

export const StaffTemplatePdfManager: React.FC<StaffTemplatePdfManagerProps> = ({
  templateDocId,
  templateCategory,
  templateName,
  profile,
  users,
  onToast,
}) => {
  const [staffPdfs, setStaffPdfs] = useState<StaffTemplatePdfMap>({});
  const [isLoading, setIsLoading] = useState(false);
  const [selectedStaffUid, setSelectedStaffUid] = useState("");
  const [uploadingUid, setUploadingUid] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetUidRef = useRef<string | null>(null);

  const isAdmin = profile?.role === "admin";

  const sortedUsers = useMemo(() => {
    const list = (users || []).filter((u) => !!u?.uid);
    return [...list].sort((a, b) => {
      const nameA = (a.displayName || a.email || a.uid).trim();
      const nameB = (b.displayName || b.email || b.uid).trim();
      return nameA.localeCompare(nameB, "ko");
    });
  }, [users]);

  const getUserDisplayName = (uid: string, fallbackName?: string) => {
    const found = sortedUsers.find((u) => u.uid === uid);
    return (found?.displayName || found?.email || fallbackName || uid).trim();
  };

  useEffect(() => {
    if (!isAdmin || !templateDocId) {
      setStaffPdfs({});
      return;
    }
    let active = true;
    setIsLoading(true);
    setErrorMsg(null);
    listStaffTemplatePdfs(templateDocId, {
      knownTemplateDocId: templateDocId,
      bypassCache: true,
    })
      .then((map) => {
        if (active) setStaffPdfs(map);
      })
      .catch((err) => {
        console.warn("[StaffTemplatePdfManager] load failed:", err);
        if (active) setErrorMsg("개별 서식 목록을 불러오지 못했습니다.");
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAdmin, templateDocId]);

  useEffect(() => {
    if (!selectedStaffUid && sortedUsers.length > 0) {
      setSelectedStaffUid(sortedUsers[0].uid);
    }
  }, [sortedUsers, selectedStaffUid]);

  if (!isAdmin) return null;

  const registeredEntries = Object.values(staffPdfs).sort((a, b) => {
    const nameA = getUserDisplayName(a.staffUid, a.staffName);
    const nameB = getUserDisplayName(b.staffUid, b.staffName);
    return nameA.localeCompare(nameB, "ko");
  });

  const handleUploadForUid = async (targetUid: string, file: File | null) => {
    if (!templateDocId || !targetUid || !file) return;
    const isPdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      const msg = "PDF 파일(.pdf)만 등록할 수 있습니다.";
      setErrorMsg(msg);
      onToast?.(msg, "error");
      return;
    }

    setUploadingUid(targetUid);
    setUploadProgress(0);
    setErrorMsg(null);
    try {
      const existing = staffPdfs[targetUid];
      const staffName = getUserDisplayName(targetUid, existing?.staffName);
      const saved = await saveStaffTemplatePdf({
        templateDocId,
        templateCategory,
        templateName: templateName || "Template",
        staffUid: targetUid,
        staffName,
        file,
        updatedBy: profile.uid,
        updatedByName: profile.displayName || profile.email || "",
        previousDriveFileId: existing?.driveFileId,
        onProgress: (p) => setUploadProgress(p),
      });
      setStaffPdfs((prev) => ({ ...prev, [targetUid]: saved }));
      onToast?.(
        `${staffName}의 개별 작성용 PDF가 ${existing ? "교체" : "등록"}되었습니다.`,
        "success"
      );
    } catch (err: any) {
      const msg = err?.message || "개별 작성용 PDF 업로드에 실패했습니다.";
      setErrorMsg(msg);
      onToast?.(msg, "error");
    } finally {
      setUploadingUid(null);
      setUploadProgress(0);
    }
  };

  const handleDelete = async (staffUid: string) => {
    if (!templateDocId) return;
    const existing = staffPdfs[staffUid];
    if (!existing) return;
    const staffName = getUserDisplayName(staffUid, existing.staffName);

    setDeletingUid(staffUid);
    setErrorMsg(null);
    try {
      await deleteStaffTemplatePdf({
        templateDocId,
        staffUid,
        driveFileId: existing.driveFileId,
      });
      setStaffPdfs((prev) => {
        const next = { ...prev };
        delete next[staffUid];
        return next;
      });
      onToast?.(`${staffName}의 개별 작성용 PDF가 삭제되었습니다.`, "success");
    } catch (err: any) {
      const msg = err?.message || "개별 작성용 PDF 삭제에 실패했습니다.";
      setErrorMsg(msg);
      onToast?.(msg, "error");
    } finally {
      setDeletingUid(null);
    }
  };

  const isBusy = !!uploadingUid || !!deletingUid;

  return (
    <div className="border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-3 bg-neutral-50/40 dark:bg-neutral-800/20">
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-sm dark:text-neutral-200">
            5. 담당 행정사별 개별 작성용 PDF
          </span>
          {isLoading && (
            <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500">
              <Loader2 size={12} className="animate-spin" /> 불러오는 중...
            </span>
          )}
        </div>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
          이미 사무소명·행정사 이름이 인쇄된 PDF를 등록하면 선택 시 해당 정보는 덧쓰지 않습니다. 좌표는 공통 서식과 함께 씁니다.
        </p>
      </div>

      {!templateDocId ? (
        <div className="rounded-lg border border-dashed border-neutral-300 dark:border-neutral-700 px-3 py-3 text-xs text-neutral-500 dark:text-neutral-400">
          서식을 먼저 저장한 뒤 담당 행정사별 개별 작성용 PDF를 등록할 수 있습니다.
        </div>
      ) : (
        <>
          {/* Upload / Replace picker */}
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={selectedStaffUid}
              onChange={(e) => setSelectedStaffUid(e.target.value)}
              disabled={isBusy || sortedUsers.length === 0}
              aria-label="개별 작성용 PDF 등록할 행정사 선택"
              className="flex-1 h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-medium text-neutral-800 dark:text-neutral-100 outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
            >
              {sortedUsers.length === 0 ? (
                <option value="">등록된 직원 없음</option>
              ) : (
                sortedUsers.map((u) => {
                  const hasPdf = !!staffPdfs[u.uid];
                  const label = (u.displayName || u.email || u.uid).trim();
                  return (
                    <option key={u.uid} value={u.uid}>
                      {hasPdf ? `${label} (등록됨)` : label}
                    </option>
                  );
                })
              )}
            </select>

            <button
              type="button"
              disabled={isBusy || !selectedStaffUid}
              onClick={() => fileInputRef.current?.click()}
              title={
                selectedStaffUid && staffPdfs[selectedStaffUid]
                  ? "선택 직원 PDF 교체"
                  : "개별 PDF 등록"
              }
              aria-label={
                selectedStaffUid && staffPdfs[selectedStaffUid]
                  ? "선택 직원 PDF 교체"
                  : "개별 PDF 등록"
              }
              className="flex items-center justify-center p-2 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              <Upload size={18} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                e.target.value = "";
                if (file && selectedStaffUid) {
                  void handleUploadForUid(selectedStaffUid, file);
                }
              }}
            />
            <input
              ref={replaceInputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                const targetUid = replaceTargetUidRef.current;
                replaceTargetUidRef.current = null;
                e.target.value = "";
                if (file && targetUid) {
                  void handleUploadForUid(targetUid, file);
                }
              }}
            />
          </div>

          {uploadingUid && (
            <div className="space-y-1 p-2.5 bg-blue-50/60 dark:bg-blue-900/15 border border-blue-100 dark:border-blue-900/40 rounded-lg">
              <div className="flex justify-between text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                <span>
                  {getUserDisplayName(uploadingUid)} 개별 PDF 업로드 중...
                </span>
                <span>{Math.round(uploadProgress)}%</span>
              </div>
              <div className="w-full h-1.5 bg-blue-100 dark:bg-blue-900/50 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">
              {errorMsg}
            </p>
          )}

          {/* Registered list */}
          {registeredEntries.length === 0 ? (
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 py-2 text-center">
              등록된 개별 작성용 PDF가 없습니다.
            </p>
          ) : (
            <div className="space-y-2 pt-1">
              {registeredEntries.map((entry) => {
                const staffName = getUserDisplayName(entry.staffUid, entry.staffName);
                const isDeletingThis = deletingUid === entry.staffUid;
                const isUploadingThis = uploadingUid === entry.staffUid;
                return (
                  <div
                    key={entry.staffUid}
                    className="flex items-center justify-between gap-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText size={15} className="text-blue-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-800 dark:text-neutral-100">
                          <User size={12} className="text-neutral-400 shrink-0" />
                          <span className="truncate">{staffName}</span>
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                          {entry.fileName}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          replaceTargetUidRef.current = entry.staffUid;
                          replaceInputRef.current?.click();
                        }}
                        className="px-2 py-1 rounded-md text-[11px] font-semibold border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        {isUploadingThis ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <RefreshCw size={12} />
                        )}
                        교체
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(entry.staffUid)}
                        className="px-2 py-1 rounded-md text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        {isDeletingThis ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Trash2 size={12} />
                        )}
                        삭제
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
