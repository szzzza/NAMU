import React, { useState } from "react";
import { WorkChecklistOcrSettings } from "./WorkChecklistOcrSettings";
import { PassportOcrRegionSettings } from "./PassportOcrRegionSettings";
import { ResidenceCardOcrRegionSettings } from "./ResidenceCardOcrRegionSettings";
import { Sparkles, FileText, CreditCard, Shield, Lock, ChevronDown, ChevronUp } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "../../lib/utils";
import { UserProfile } from "../../types";

interface DocumentRecognitionSettingsProps {
  profile: UserProfile;
}

export type DocumentTypeOption = "workChecklist" | "passport" | "residenceCard";

export function DocumentRecognitionSettings({ profile }: DocumentRecognitionSettingsProps) {
  // Store expanded state for each accordion item (default workChecklist open)
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    workChecklist: true,
    passport: false,
    residenceCard: false,
  });

  const toggleSection = (id: string) => {
    setExpandedSections(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  // Strict Admin Guard
  if (profile.role !== "admin") {
    return (
      <div className="flex flex-col items-center justify-center p-20 text-center space-y-4 bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800">
        <div className="p-6 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-full">
          <Lock size={48} />
        </div>
        <h3 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">
          접근 권한이 없습니다.
        </h3>
        <p className="text-neutral-500 dark:text-neutral-400">
          문서 인식 설정 페이지는 최고관리자(Admin)만 접근 및 수정할 수 있습니다.
        </p>
      </div>
    );
  }

  const ocrSettingItems = [
    {
      id: "workChecklist",
      label: "업무 체크리스트",
      desc: "출입국(VISA), 인허가, 기업인증, 토지보상 등 빈 체크리스트 양식의 업무 필드별 좌표 지정 (Firestore 공용 설정)",
      icon: FileText,
      component: <WorkChecklistOcrSettings userEmail={profile.email} />
    },
    {
      id: "passport",
      label: "여권 (MRZ/발급일)",
      desc: "여권 기계판독역(MRZ) 및 발급일자 영역 좌표 관리",
      icon: Shield,
      component: <PassportOcrRegionSettings />
    },
    {
      id: "residenceCard",
      label: "외국인등록증 / 영주증",
      desc: "외국인등록증, 영주증, 외국국적동포 국내거소신고증 영역 좌표 관리",
      icon: CreditCard,
      component: <ResidenceCardOcrRegionSettings />
    }
  ];

  return (
    <div className="space-y-4">
      {ocrSettingItems.map((item) => {
        const Icon = item.icon;
        const isExpanded = !!expandedSections[item.id];

        return (
          <div
            key={item.id}
            className="bg-white dark:bg-neutral-900 rounded-2xl sm:rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden transition-all"
          >
            {/* Accordion Header Button */}
            <button
              type="button"
              onClick={() => toggleSection(item.id)}
              className="w-full flex items-center justify-between p-5 sm:p-6 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors text-left cursor-pointer select-none"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className={cn(
                  "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors",
                  isExpanded
                    ? "bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400"
                    : "bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400"
                )}>
                  <Icon size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white truncate">
                    {item.label}
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
                    {item.desc}
                  </p>
                </div>
              </div>
              <div className="pl-3 shrink-0">
                <ChevronDown
                  size={20}
                  className={cn(
                    "text-neutral-400 transition-transform duration-200",
                    isExpanded && "rotate-180 text-neutral-600 dark:text-neutral-200"
                  )}
                />
              </div>
            </button>

            {/* Accordion Content Body */}
            <AnimatePresence initial={false}>
              {isExpanded && (
                <motion.div
                  key="content"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="border-t border-neutral-100 dark:border-neutral-800 overflow-hidden"
                >
                  <div className="p-6 sm:p-8 bg-neutral-50/40 dark:bg-neutral-900/40">
                    {item.component}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

