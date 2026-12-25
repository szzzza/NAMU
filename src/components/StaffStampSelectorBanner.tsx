import React, { useMemo } from "react";
import { AlertCircle, CheckCircle2, FileText, Lock, Stamp, User } from "lucide-react";
import { UserProfile } from "../types";
import {
  STAMP_NONE_VALUE,
  StaffStampMap,
  canSelectAnyStaffStamp,
  resolveStampOwnerName,
} from "../services/staffStampService";

interface StaffStampSelectorBannerProps {
  hasStampField: boolean;
  profile?: UserProfile | null;
  users: UserProfile[];
  stamps: StaffStampMap;
  selectedOwnerUid: string;
  onChangeOwnerUid: (nextOwnerUid: string) => void;
  defaultAssigneeUid?: string | null;
  defaultAssigneeName?: string | null;
  isLoading?: boolean;
  /** Set/list of staff UIDs that have an individual pre-printed PDF registered for the current template(s). */
  staffPdfUids?: Set<string> | string[];
  /** Whether the currently selected staff uses an individual pre-printed PDF. */
  hasCustomPdfForSelected?: boolean;
  /** Optional override text for PDF status badge (e.g., "개별 서식 2/3건" in batch mode). */
  pdfStatusLabel?: string;
  isLoadingPdf?: boolean;
  className?: string;
}

export const StaffStampSelectorBanner: React.FC<StaffStampSelectorBannerProps> = ({
  hasStampField,
  profile,
  users,
  stamps,
  selectedOwnerUid,
  onChangeOwnerUid,
  defaultAssigneeUid,
  defaultAssigneeName,
  isLoading = false,
  staffPdfUids,
  hasCustomPdfForSelected,
  pdfStatusLabel,
  isLoadingPdf = false,
  className = "",
}) => {
  const canSelect = canSelectAnyStaffStamp(profile?.role);

  const pdfUidSet = useMemo(() => {
    if (!staffPdfUids) return new Set<string>();
    return staffPdfUids instanceof Set ? staffPdfUids : new Set(staffPdfUids);
  }, [staffPdfUids]);

  const selectedIsNone =
    canSelect && (!selectedOwnerUid || selectedOwnerUid === STAMP_NONE_VALUE);
  const selectedStamp = selectedIsNone ? null : stamps[selectedOwnerUid] || null;
  const hasRegisteredStamp = !!selectedStamp?.imageDataUrl;

  const effectiveHasCustomPdf = useMemo(() => {
    if (selectedIsNone) return false;
    if (typeof hasCustomPdfForSelected === "boolean") return hasCustomPdfForSelected;
    if (!selectedOwnerUid) return false;
    return pdfUidSet.has(selectedOwnerUid);
  }, [selectedIsNone, hasCustomPdfForSelected, selectedOwnerUid, pdfUidSet]);

  const selectedOwnerName = useMemo(() => {
    if (selectedIsNone) return "";
    return (
      resolveStampOwnerName({
        ownerUid: selectedOwnerUid,
        users,
        profile,
        task: {
          assignedStaffId: defaultAssigneeUid || undefined,
          assignedStaffName: defaultAssigneeName || undefined,
        },
      }) || "선택된 행정사"
    );
  }, [selectedIsNone, selectedOwnerUid, users, profile, defaultAssigneeUid, defaultAssigneeName]);

  // All staff members (for manager/admin dropdown) merged with any stamp/PDF UIDs
  const staffOptions = useMemo(() => {
    const uidSet = new Set<string>();
    (users || []).forEach((u) => {
      if (u?.uid) uidSet.add(u.uid);
    });
    Object.keys(stamps || {}).forEach((uid) => {
      if (uid) uidSet.add(uid);
    });
    pdfUidSet.forEach((uid) => {
      if (uid) uidSet.add(uid);
    });
    if (selectedOwnerUid && selectedOwnerUid !== STAMP_NONE_VALUE) {
      uidSet.add(selectedOwnerUid);
    }
    const defUid = (defaultAssigneeUid || "").trim();
    if (defUid) uidSet.add(defUid);
    if (profile?.uid) uidSet.add(profile.uid);

    const items = Array.from(uidSet).map((uid) => {
      const name =
        resolveStampOwnerName({
          ownerUid: uid,
          users,
          profile,
          task: {
            assignedStaffId: defaultAssigneeUid || undefined,
            assignedStaffName: defaultAssigneeName || undefined,
          },
        }) || uid;
      return {
        uid,
        name,
        hasStamp: !!stamps?.[uid]?.imageDataUrl,
        hasPdf: pdfUidSet.has(uid),
      };
    });

    items.sort((a, b) => a.name.localeCompare(b.name, "ko"));
    return items;
  }, [users, stamps, pdfUidSet, selectedOwnerUid, defaultAssigneeUid, defaultAssigneeName, profile]);

  const cardToneClass = selectedIsNone
    ? "bg-neutral-50 dark:bg-neutral-800/50 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300"
    : effectiveHasCustomPdf
      ? "bg-blue-50/70 dark:bg-blue-950/25 border-blue-200 dark:border-blue-900/50 text-blue-950 dark:text-blue-100"
      : hasStampField && hasRegisteredStamp
        ? "bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-200"
        : hasStampField && !hasRegisteredStamp
          ? "bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300"
          : "bg-neutral-50 dark:bg-neutral-800/50 border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200";

  const showStampMissing = hasStampField && !selectedIsNone && !isLoading && !hasRegisteredStamp;

  const formatOptionLabel = (opt: {
    name: string;
    hasStamp: boolean;
    hasPdf: boolean;
  }) => {
    const tags: string[] = [];
    if (opt.hasPdf) tags.push("개별서식");
    if (hasStampField && opt.hasStamp) tags.push("도장");
    return tags.length > 0 ? `${opt.name} (${tags.join("·")})` : opt.name;
  };

  const resolvedPdfBadgeText = pdfStatusLabel
    ? pdfStatusLabel
    : effectiveHasCustomPdf
      ? "개별 서식 사용"
      : "공통 서식 사용";

  const busy = isLoading || isLoadingPdf;

  return (
    <div className={`p-3.5 rounded-xl border text-xs transition-all ${cardToneClass} ${className}`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Preview thumbnail or icon */}
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 overflow-hidden border ${
              selectedIsNone
                ? "bg-neutral-100 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-400"
                : hasStampField && hasRegisteredStamp
                  ? "bg-white border-emerald-200 dark:border-emerald-800"
                  : effectiveHasCustomPdf
                    ? "bg-white dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400"
                    : hasStampField
                      ? "bg-amber-100 dark:bg-amber-900/40 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400"
                      : "bg-white dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-500"
            }`}
            style={
              hasStampField && hasRegisteredStamp
                ? {
                    backgroundImage:
                      "linear-gradient(45deg, #f3f4f6 25%, transparent 25%), linear-gradient(-45deg, #f3f4f6 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f3f4f6 75%), linear-gradient(-45deg, transparent 75%, #f3f4f6 75%)",
                    backgroundSize: "8px 8px",
                    backgroundPosition: "0 0, 0 4px, 4px -4px, -4px 0",
                  }
                : undefined
            }
          >
            {hasStampField && hasRegisteredStamp && selectedStamp?.imageDataUrl ? (
              <img
                src={selectedStamp.imageDataUrl}
                alt={`${selectedOwnerName} 도장`}
                className="w-full h-full object-contain p-0.5"
              />
            ) : effectiveHasCustomPdf ? (
              <FileText size={16} />
            ) : hasStampField ? (
              <Stamp size={16} />
            ) : (
              <User size={16} />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-xs">담당 행정사</span>
              {busy ? (
                <span className="text-[11px] text-neutral-500">불러오는 중...</span>
              ) : (
                <>
                  {!selectedIsNone && (
                    <span className="text-[11px] font-bold">{selectedOwnerName}</span>
                  )}

                  {/* Individual vs Common PDF badge */}
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded-md ${
                      effectiveHasCustomPdf
                        ? "bg-blue-100/90 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300"
                        : "bg-neutral-200/70 dark:bg-neutral-700/70 text-neutral-600 dark:text-neutral-300"
                    }`}
                  >
                    <FileText size={11} />
                    {resolvedPdfBadgeText}
                  </span>

                  {/* Stamp status badge only when template includes a stamp coordinate */}
                  {hasStampField &&
                    (selectedIsNone ? (
                      <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        · 도장 없음
                      </span>
                    ) : hasRegisteredStamp ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 size={12} />
                        도장 적용
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        <AlertCircle size={12} />
                        등록된 도장이 없습니다
                      </span>
                    ))}
                </>
              )}
            </div>

            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
              {selectedIsNone
                ? hasStampField
                  ? "공통 서식을 사용하며 도장 위치는 빈칸으로 출력됩니다."
                  : "공통 서식을 사용합니다."
                : effectiveHasCustomPdf
                  ? showStampMissing
                    ? "개별 서식을 사용합니다(사무소·행정사 정보 미덧쓰기). 도장은 미등록으로 빈칸 유지됩니다."
                    : "개별 서식을 사용하며 인쇄된 사무소·행정사 정보는 덧쓰지 않습니다."
                  : hasStampField
                    ? showStampMissing
                      ? `공통 서식을 사용합니다. ${selectedOwnerName}의 도장이 등록되어 있지 않아 빈칸으로 유지됩니다.`
                      : canSelect
                        ? "공통 서식을 사용하며 선택한 담당 행정사의 이름·도장이 적용됩니다."
                        : "사원 계정은 본인 개별 서식(없으면 공통 서식)과 도장이 자동 적용됩니다."
                    : canSelect
                      ? "공통 서식을 사용합니다. 개별 서식이 등록된 행정사를 고르면 자동 전환됩니다."
                      : "사원 계정은 본인 개별 서식이 있으면 자동으로 적용됩니다."}
            </p>
          </div>
        </div>

        {/* Role-gated unified control */}
        {canSelect ? (
          <select
            value={selectedIsNone ? STAMP_NONE_VALUE : selectedOwnerUid}
            onChange={(e) => onChangeOwnerUid(e.target.value)}
            disabled={busy}
            aria-label="담당 행정사 선택"
            className="h-8 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-100 text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer shrink-0 disabled:opacity-50"
          >
            <option value={STAMP_NONE_VALUE}>
              {hasStampField ? "선택 안 함 (공통 서식·도장 없음)" : "선택 안 함 (공통 서식)"}
            </option>
            {staffOptions.map((opt) => (
              <option key={opt.uid} value={opt.uid}>
                {formatOptionLabel(opt)}
              </option>
            ))}
          </select>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 shrink-0">
            <Lock size={12} />
            본인 고정
          </span>
        )}
      </div>
    </div>
  );
};
