import React, { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Users, Building2, Briefcase, Phone } from "lucide-react";
import { cn, formatDate } from "../lib/utils";
import { normalizeVisaType } from "../utils/visaNormalizer";
import {
  JobSeekerTypeItem,
  StatusMappingItem,
  getCachedStatusConfig,
} from "../services/jobSeekerStatusMappingService";
import { getJobSeekerStatusBadgeColor } from "../utils/statusColors";
import { useFullStatusConfig } from "../hooks/useFullStatusConfig";

export interface JobSeekerListCardData {
  id?: string;
  customerId?: string;
  managementNo?: string;
  status?: string;
  targetJobCompany?: string;
  nameKor?: string;
  name?: string;
  taskContent?: string;
  nationality?: string;
  visaType?: string;
  desiredVisaType?: string;
  jobSeekExpiryDate?: string;
  desiredJobNotes?: string;
  contact?: string;
  registrationNumber?: string;
  profilePhotoUrl?: string;
  photoUrl?: string;
  profilePhotoFileId?: string;
  [key: string]: any;
}

export const getSeekerStatus = (s?: Partial<JobSeekerListCardData> | null): string => {
  if (!s) return "등록";
  const st = (s.status || "").trim();
  if (!st || st === "진행 중") return st === "진행 중" ? "진행" : "등록";
  return st;
};

/**
 * 구직자 상태 뱃지 색상 반환 (관리자 설정 매핑 기준, 공통 STATUS_COLORS 사용)
 * - 상태 항목에 개별 저장된 color보다 관리자 설정의 업무 상태 매핑 색상이 항상 우선합니다.
 * - 매핑이 없는 상태는 회색을 반환합니다.
 */
export const getSeekerStatusBadgeStyle = (
  status: string,
  mappingsOrTypes?: StatusMappingItem[] | JobSeekerTypeItem[] | null,
  seekerTypes?: JobSeekerTypeItem[] | null,
) => {
  const isMappingsArray =
    Array.isArray(mappingsOrTypes) &&
    mappingsOrTypes.length > 0 &&
    "seekerStatuses" in mappingsOrTypes[0];

  const cachedConfig = getCachedStatusConfig();
  const resolvedMappings = isMappingsArray
    ? (mappingsOrTypes as StatusMappingItem[])
    : cachedConfig.mappings;
  const resolvedSeekerTypes =
    seekerTypes ||
    (!isMappingsArray && Array.isArray(mappingsOrTypes)
      ? (mappingsOrTypes as JobSeekerTypeItem[])
      : cachedConfig.seekerTypes);

  return getJobSeekerStatusBadgeColor(
    status,
    resolvedMappings,
    resolvedSeekerTypes,
    { withBorder: true },
  );
};

export interface JobSeekerListCardProps {
  seeker: JobSeekerListCardData;
  customers?: any[];
  tasks?: any[];
  visaTypes?: any[];
  seekerTypeItems?: JobSeekerTypeItem[];
  statusMappings?: StatusMappingItem[];
  index?: number;
  onClick?: () => void;
  onPhotoPreview?: (data: {
    url: string;
    title: string;
    subtitle: string;
  }) => void;
  rightActions?: React.ReactNode;
  topBadges?: React.ReactNode;
  overlay?: React.ReactNode;
  className?: string;
}

export default function JobSeekerListCard({
  seeker,
  customers = [],
  tasks = [],
  visaTypes = [],
  seekerTypeItems = [],
  statusMappings,
  index = 0,
  onClick,
  onPhotoPreview,
  rightActions,
  topBadges,
  overlay,
  className,
}: JobSeekerListCardProps) {
  const liveStatusConfig = useFullStatusConfig();
  const effectiveMappings = statusMappings ?? liveStatusConfig.mappings;
  const effectiveSeekerTypes =
    seekerTypeItems.length > 0 ? seekerTypeItems : liveStatusConfig.seekerTypes;
  const matchedCustomer = (customers || []).find(
    (c: any) =>
      (seeker.customerId && c.id === seeker.customerId) ||
      (seeker.name && c.name?.trim() === seeker.name.trim()) ||
      (seeker.registrationNumber &&
        c.registrationNumber === seeker.registrationNumber),
  );
  const matchedTaskWithPhoto = (tasks || []).find(
    (t: any) =>
      ((seeker.id &&
        (t.jobSeekerId === seeker.id || t.foreignJobSeekerId === seeker.id)) ||
        (seeker.customerId && t.customerId === seeker.customerId) ||
        (seeker.managementNo && t.managementNo === seeker.managementNo)) &&
      (t.customerPhotoUrl || t.photoUrl),
  ) as any;

  const candidatePhotoUrl =
    matchedCustomer?.profilePhotoUrl ||
    matchedCustomer?.photoUrl ||
    (matchedCustomer as any)?.profilePhotoFileId ||
    seeker.profilePhotoUrl ||
    seeker.photoUrl ||
    seeker.profilePhotoFileId ||
    matchedTaskWithPhoto?.customerPhotoUrl ||
    matchedTaskWithPhoto?.photoUrl ||
    "";

  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
  }, [candidatePhotoUrl]);

  const hasValidPhoto = !!candidatePhotoUrl && !photoFailed;
  const seekerStatus = getSeekerStatus(seeker);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: (index % 15) * 0.05 }}
      onClick={onClick}
      className={cn(
        "bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 md:p-5 hover:shadow-md transition-all grid grid-cols-1 md:grid-cols-12 items-center gap-4 cursor-pointer relative",
        className,
      )}
    >
      {overlay}

      {/* 1. 좌측: 프로필사진/아이콘 + 인적사항/기본정보 (4컬럼으로 확보하여 영문명 잘림 방지) */}
      <div className="md:col-span-4 flex items-center gap-3 min-w-0">
        {hasValidPhoto ? (
          <div className="w-11 h-11 rounded-lg overflow-hidden shrink-0 border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 shadow-sm flex items-center justify-center">
            <img
              src={candidatePhotoUrl}
              alt={seeker.nameKor || seeker.name || "프로필 사진"}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover select-none"
              onError={() => {
                setPhotoFailed(true);
              }}
            />
          </div>
        ) : (
          <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-lg hidden sm:block shrink-0">
            <Users size={20} />
          </div>
        )}
        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
          {/* 1. 관리번호 + 상태 뱃지 + 연동 구직회사 뱃지 + 추가 뱃지 */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-mono text-neutral-400 dark:text-neutral-500">
              {seeker.managementNo || "관리번호 미발급"}
            </span>
            <span
              className={cn(
                "text-[11px] font-bold px-2 py-0.5 rounded-md border inline-flex items-center shadow-xs select-none",
                getJobSeekerStatusBadgeColor(
                  seekerStatus,
                  effectiveMappings,
                  effectiveSeekerTypes,
                  { withBorder: true },
                ),
              )}
            >
              {seekerStatus}
            </span>
            {seeker.targetJobCompany && (
              <span
                className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 inline-flex items-center gap-1 shadow-2xs select-none truncate max-w-[200px]"
                title={`연동된 구직회사: ${seeker.targetJobCompany}`}
              >
                <Building2
                  size={11}
                  className="shrink-0 text-emerald-600 dark:text-emerald-400"
                />
                <span className="truncate">{seeker.targetJobCompany}</span>
              </span>
            )}
            {topBadges}
          </div>

          {/* 2. 이름: 한글(영문) - truncate로 인한 잘림 방지 및 화면 크기 대응 반응형 래핑 */}
          <div className="min-w-0">
            <span
              role={hasValidPhoto && onPhotoPreview ? "button" : undefined}
              tabIndex={hasValidPhoto && onPhotoPreview ? 0 : undefined}
              onClick={
                hasValidPhoto && onPhotoPreview
                  ? (e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onPhotoPreview({
                        url: candidatePhotoUrl,
                        title:
                          seeker.nameKor ||
                          seeker.name ||
                          "구직자 프로필 사진",
                        subtitle:
                          `${seeker.nationality || ""} ${seeker.visaType ? `(${seeker.visaType})` : ""}`.trim(),
                      });
                    }
                  : undefined
              }
              onKeyDown={
                hasValidPhoto && onPhotoPreview
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        onPhotoPreview({
                          url: candidatePhotoUrl,
                          title:
                            seeker.nameKor ||
                            seeker.name ||
                            "구직자 프로필 사진",
                          subtitle:
                            `${seeker.nationality || ""} ${seeker.visaType ? `(${seeker.visaType})` : ""}`.trim(),
                        });
                      }
                    }
                  : undefined
              }
              className={cn(
                "inline-flex w-fit max-w-full flex-wrap items-baseline gap-x-1.5 leading-snug min-w-0",
                hasValidPhoto && onPhotoPreview && "cursor-pointer group/name",
              )}
              title={
                hasValidPhoto && onPhotoPreview
                  ? "프로필 사진 미리보기"
                  : seeker.nameKor &&
                      seeker.name &&
                      seeker.name.trim() !== seeker.nameKor.trim()
                    ? `${seeker.nameKor.trim()} (${seeker.name.trim()})`
                    : seeker.nameKor?.trim() || seeker.name || "성명 미입력"
              }
            >
              <h3 className="text-base md:text-lg font-bold text-neutral-900 dark:text-white shrink-0">
                {seeker.nameKor?.trim() || seeker.name || "성명 미입력"}
              </h3>
              {seeker.nameKor &&
                seeker.name &&
                seeker.name.trim() !== seeker.nameKor.trim() && (
                  <span className="text-xs md:text-sm font-normal text-neutral-400 dark:text-neutral-500 break-words">
                    ({seeker.name.trim()})
                  </span>
                )}
            </span>
          </div>

          {/* 3. 업무내용 */}
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {seeker.taskContent ||
              (seeker.desiredVisaType ? "체류자격 변경허가" : "체류자격 변경허가")}
          </p>

          {/* 4. 국적 | 현재 체류자격 ➡️ 희망 체류자격 */}
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {seeker.nationality || "미지정"} |{" "}
            {normalizeVisaType(seeker.visaType, visaTypes) || "미지정"}
            {seeker.desiredVisaType
              ? ` ➡️ ${normalizeVisaType(seeker.desiredVisaType, visaTypes)}`
              : ""}
          </p>
        </div>
      </div>

      {/* 2. 구직만료일 (2컬럼, 왼쪽 정렬 텍스트만) */}
      <div className="md:col-span-2 flex items-center justify-start">
        {seeker.jobSeekExpiryDate ? (
          <div className="flex flex-col items-start leading-tight">
            <span className="text-xs text-neutral-400 dark:text-neutral-500">
              구직만료
            </span>
            <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200 mt-0.5">
              {formatDate(seeker.jobSeekExpiryDate)}
            </span>
          </div>
        ) : (
          <span className="text-xs text-neutral-300 dark:text-neutral-700">
            -
          </span>
        )}
      </div>

      {/* 3. 희망 직무/조건 특이사항 (3컬럼, 줄바꿈 최대 2줄 + 가방 아이콘 높이 중앙 정렬) */}
      <div className="md:col-span-3 flex items-center justify-start min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 max-w-full text-sm">
          <Briefcase
            size={16}
            className="text-neutral-400 shrink-0 self-center"
          />
          <strong
            className="text-neutral-900 dark:text-neutral-200 line-clamp-2 break-keep leading-snug"
            title={seeker.desiredJobNotes || "미지정"}
          >
            {seeker.desiredJobNotes || "미지정"}
          </strong>
        </div>
      </div>

      {/* 4. 전화번호 (2컬럼) */}
      <div className="md:col-span-2 flex items-center justify-start text-sm text-neutral-600 dark:text-neutral-300">
        <div className="flex items-center gap-2 shrink-0">
          <Phone size={15} className="text-neutral-400 shrink-0" />
          <span>{seeker.contact || "미입력"}</span>
        </div>
      </div>

      {/* 5. 제일 오른쪽 아이콘 칸 (1컬럼) */}
      <div className="md:col-span-1 flex items-center justify-end gap-1">
        {rightActions}
      </div>
    </motion.div>
  );
}
