import React, { useMemo } from "react";
import { Stamp, AlertCircle, CheckCircle2, Lock } from "lucide-react";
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
  className = "",
}) => {
  const canSelect = canSelectAnyStaffStamp(profile?.role);

  const selectedIsNone =
    canSelect && (!selectedOwnerUid || selectedOwnerUid === STAMP_NONE_VALUE);
  const selectedStamp = selectedIsNone ? null : stamps[selectedOwnerUid] || null;
  const hasRegistered = !!selectedStamp?.imageDataUrl;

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
      }) || "선택된 직원"
    );
  }, [selectedIsNone, selectedOwnerUid, users, profile, defaultAssigneeUid, defaultAssigneeName]);

  // Registered stamp options for manager/admin dropdown
  const registeredOptions = useMemo(() => {
    const items = Object.keys(stamps).map((uid) => {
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
      return { uid, name, hasStamp: true };
    });

    items.sort((a, b) => a.name.localeCompare(b.name, "ko"));

    // Keep the currently selected owner or default assignee visible if unregistered
    const extraUids = new Set<string>();
    if (selectedOwnerUid && selectedOwnerUid !== STAMP_NONE_VALUE && !stamps[selectedOwnerUid]) {
      extraUids.add(selectedOwnerUid);
    }
    const defUid = (defaultAssigneeUid || "").trim();
    if (defUid && !stamps[defUid]) {
      extraUids.add(defUid);
    }
    if (profile?.uid && !stamps[profile.uid]) {
      extraUids.add(profile.uid);
    }

    const extras = Array.from(extraUids).map((uid) => {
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
      return { uid, name, hasStamp: false };
    });

    return [...items, ...extras];
  }, [stamps, users, profile, defaultAssigneeUid, defaultAssigneeName, selectedOwnerUid]);

  if (!hasStampField) return null;

  return (
    <div
      className={`p-3.5 rounded-xl border text-xs transition-all ${
        selectedIsNone
          ? "bg-neutral-50 dark:bg-neutral-800/50 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300"
          : hasRegistered
            ? "bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-200"
            : "bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300"
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Preview thumbnail or icon */}
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 overflow-hidden border ${
              selectedIsNone
                ? "bg-neutral-100 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-400"
                : hasRegistered
                  ? "bg-white border-emerald-200 dark:border-emerald-800"
                  : "bg-amber-100 dark:bg-amber-900/40 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400"
            }`}
            style={
              hasRegistered
                ? {
                    backgroundImage:
                      "linear-gradient(45deg, #f3f4f6 25%, transparent 25%), linear-gradient(-45deg, #f3f4f6 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f3f4f6 75%), linear-gradient(-45deg, transparent 75%, #f3f4f6 75%)",
                    backgroundSize: "8px 8px",
                    backgroundPosition: "0 0, 0 4px, 4px -4px, -4px 0",
                  }
                : undefined
            }
          >
            {hasRegistered && selectedStamp?.imageDataUrl ? (
              <img
                src={selectedStamp.imageDataUrl}
                alt={`${selectedOwnerName} 도장`}
                className="w-full h-full object-contain p-0.5"
              />
            ) : (
              <Stamp size={16} />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-xs">담당 직원 도장</span>
              {isLoading ? (
                <span className="text-[11px] text-neutral-500">불러오는 중...</span>
              ) : selectedIsNone ? (
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  (도장 없음 · 빈칸)
                </span>
              ) : hasRegistered ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 size={13} />
                  <span>{selectedOwnerName}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                  <AlertCircle size={13} />
                  <span>등록된 도장이 없습니다</span>
                </span>
              )}
            </div>

            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
              {selectedIsNone
                ? "서식의 도장 위치는 빈칸으로 출력됩니다."
                : hasRegistered
                  ? canSelect
                    ? "선택한 도장 주인의 이름으로 수임인·대행자 이름이 맞춰집니다."
                    : "사원 계정은 본인 도장이 자동으로 적용됩니다."
                  : `${selectedOwnerName}의 도장이 등록되어 있지 않아 빈칸으로 유지됩니다.`}
            </p>
          </div>
        </div>

        {/* Role-gated control */}
        {canSelect ? (
          <select
            value={selectedIsNone ? STAMP_NONE_VALUE : selectedOwnerUid}
            onChange={(e) => onChangeOwnerUid(e.target.value)}
            disabled={isLoading}
            aria-label="담당 직원 도장 선택"
            className="h-8 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-100 text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer shrink-0 disabled:opacity-50"
          >
            <option value={STAMP_NONE_VALUE}>도장 없음</option>
            {registeredOptions.map((opt) => (
              <option key={opt.uid} value={opt.uid}>
                {opt.hasStamp ? opt.name : `${opt.name} (도장 미등록)`}
              </option>
            ))}
          </select>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 shrink-0">
            <Lock size={12} />
            본인 도장 고정
          </span>
        )}
      </div>
    </div>
  );
};
