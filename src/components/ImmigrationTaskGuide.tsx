import React, { useState, useMemo, useEffect } from "react";
import {
  Globe,
  Info,
  FileText,
  CheckCircle2,
  ChevronDown,
  Download,
  X,
  ClipboardPlus,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { ChecklistItem, ImmigrationTaskDraft, UserProfile } from "../types";
import { useData } from "../contexts/DataContext";
import SearchableSelect from "./SearchableSelect";
import {
  cn,
  buildHierarchy,
  formatVisaInfoModal,
  formatVisaCardContent,
} from "../lib/utils";
import DetailDescriptionRenderer from "./DetailDescriptionRenderer";
import { getDriveFileStreamUrl } from "../services/googleApiService";
import { downloadAuthenticatedDriveFile } from "../utils/apiAuthClient";
import { openDocumentListPreview } from "../utils/documentPreviewSort";
import {
  calculateActiveGroupIds,
  checkVisibility,
  findChecklistWithFallback as findChecklistWithFallbackUtil,
  resolveChecklistWithMeta,
  isTargetVisaTaskContent,
  resolveChecklistVisaCode,
  getRequirementPath,
  buildImmigrationTaskDraft,
} from "../utils/checklistUtils";
import DocumentViewerModal from "./DocumentViewerModal";
import { can, canAccessNavItem, RolePermissionsMap } from "../utils/menuPermissionUtils";
import { usePointsCalculators } from "../hooks/usePointsCalculators";
import {
  findPointsCalculatorsForTask,
  PointsCalculatorMatch,
} from "../utils/pointsEngine";
import PointsCalculatorModal, {
  PointsCalculatorTrigger,
} from "./PointsCalculatorModal";

interface ImmigrationTaskGuideProps {
  profile: UserProfile;
  rolePermissionsMap?: RolePermissionsMap;
  onRegisterTask?: (draft: ImmigrationTaskDraft) => void;
}

export default function ImmigrationTaskGuide({
  profile,
  rolePermissionsMap,
  onRegisterTask,
}: ImmigrationTaskGuideProps) {
  const { visaTypes, visaTaskContents, taskChecklists, templates } = useData();
  const { calculators: pointsCalculators } = usePointsCalculators();
  const canUsePointsCalc = canAccessNavItem(
    profile,
    "immigration-tasks-points-calculator",
    rolePermissionsMap,
  );
  const canExportTemplate = can(profile, "immigration-tasks", "export", { rolePermissionsMap });
  const canCreateTask = can(profile, "task-list", "create", { rolePermissionsMap });
  const [activePointsMatch, setActivePointsMatch] =
    useState<PointsCalculatorMatch | null>(null);

  const [visaType, setVisaType] = useState<string>("");
  const [taskContent, setTaskContent] = useState<string>("");
  const [targetVisaType, setTargetVisaType] = useState<string>("");
  const [selectedDescriptionModal, setSelectedDescriptionModal] = useState<{
    title: string;
    content: string;
  } | null>(null);

  const [checkedReqIds, setCheckedReqIds] = useState<string[]>([]);
  const [checkedDocIds, setCheckedDocIds] = useState<string[]>([]);
  const [expandedReqGroups, setExpandedReqGroups] = useState<Set<string>>(
    new Set(),
  );
  const [selectedTemplate, setSelectedTemplate] = useState<any>(null);

  const allTaskContents = useMemo(() => {
    return Array.from(
      new Set([
        ...visaTaskContents.map((v) => v.content),
        ...taskChecklists.map((c) => c.taskContent),
      ]),
    )
      .filter(Boolean)
      .sort();
  }, [visaTaskContents, taskChecklists]);

  const findChecklistWithFallback = (
    content: string,
    visaCode: string | undefined,
  ) =>
    findChecklistWithFallbackUtil(taskChecklists, content, visaCode, visaTypes);

  const isVisaChange = isTargetVisaTaskContent(taskContent);
  const activeVisaCode = resolveChecklistVisaCode(
    taskContent,
    visaType,
    targetVisaType,
  );
  const matchedResolution = useMemo(
    () =>
      resolveChecklistWithMeta(
        taskChecklists,
        taskContent,
        activeVisaCode,
        visaTypes,
      ),
    [taskChecklists, taskContent, activeVisaCode, visaTypes],
  );
  const matchedChecklist = matchedResolution.checklist;
  const matchedChecklistId = matchedChecklist?.id || "";

  const selectedVisaObj = visaTypes.find((v) => v.code === visaType);
  const targetVisaObj = visaTypes.find((v) => v.code === targetVisaType);

  const reqs = matchedChecklist?.requirements || [];
  const rawDocs = matchedChecklist?.requiredDocuments || [];

  // Reset selection when the matched checklist itself changes
  useEffect(() => {
    setCheckedReqIds([]);
    setCheckedDocIds([]);
    setExpandedReqGroups(new Set());
  }, [matchedChecklistId]);

  const activeGroupIds = useMemo(() => {
    return calculateActiveGroupIds(reqs, checkedReqIds);
  }, [reqs, checkedReqIds]);

  const docs = useMemo(() => {
    return rawDocs.filter((doc: any) =>
      checkVisibility(doc.requiredIfGroupId, activeGroupIds),
    );
  }, [rawDocs, activeGroupIds]);

  const isFallbackMatch = matchedResolution.isFallback;

  const toggleRequirement = (reqId: string, groupId?: string) => {
    if (groupId) {
      setExpandedReqGroups((prev) => {
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
    }
    setCheckedReqIds((prev) => {
      let next = [...prev];
      if (groupId) {
        if (!groupId.startsWith("+")) {
          const groupReqs = reqs.filter((r) => r.groupId === groupId);
          next = next.filter((id) => !groupReqs.find((r) => r.id === id));
        }
      }
      if (prev.includes(reqId)) {
        return next.filter((id) => id !== reqId);
      } else {
        return [...next, reqId];
      }
    });
  };

  const toggleDocument = (docId: string, groupId?: string) => {
    if (groupId) {
      setExpandedReqGroups((prev) => {
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
    }
    setCheckedDocIds((prev) => {
      let next = [...prev];
      if (groupId) {
        if (!groupId.startsWith("+")) {
          const groupDocs = docs.filter((d) => d.groupId === groupId);
          next = next.filter((id) => !groupDocs.find((d) => d.id === id));
        }
      }
      if (prev.includes(docId)) {
        return next.filter((id) => id !== docId);
      } else {
        return [...next, docId];
      }
    });
  };

  const handleRegisterTaskFromLookup = () => {
    if (!canCreateTask) {
      window.alert("업무 등록 권한이 없습니다.");
      return;
    }
    if (!matchedChecklist || !onRegisterTask) return;
    const draft = buildImmigrationTaskDraft({
      checklist: matchedChecklist,
      visaType,
      targetVisaType,
      taskContent,
      checkedReqIds,
    });
    onRegisterTask(draft);
  };

  const getResolvedTemplateId = (item: {
    text: string;
    templateId?: string;
  }) => {
    let resolvedId = item.templateId;

    if (resolvedId && !templates.find((t) => t.id === resolvedId)) {
      const matchedTemplate = templates.find(
        (t) => t.name === item.text || t.fileName === item.text,
      );
      if (matchedTemplate) {
        return matchedTemplate.id;
      }
      return undefined;
    }

    if (!resolvedId) {
      const matchedTemplate = templates.find(
        (t) => t.name === item.text || t.fileName === item.text,
      );
      if (matchedTemplate) {
        return matchedTemplate.id;
      }
    }

    return resolvedId;
  };

  const downloadTemplate = (templateId: string) => {
    if (!canExportTemplate) {
      window.alert("서식 다운로드 권한이 없습니다.");
      return;
    }
    const template = templates.find((t) => t.id === templateId);
    if (!template) {
      window.alert("서식 파일을 찾을 수 없습니다.");
      return;
    }

    if (template.files && template.files.length > 0) {
      const downloadableFiles = template.files.filter(
        (f: any) =>
          f.useFor === "both" ||
          f.useFor === "download" ||
          f.useFor === "download_1" ||
          f.useFor === "download_2",
      );
      const download1File = downloadableFiles.find(
        (f: any) => f.useFor === "download_1",
      );
      const download2File = downloadableFiles.find(
        (f: any) => f.useFor === "download_2",
      );
      const docFile = downloadableFiles.find(
        (f: any) => f.fileCategory === "hwp" || f.fileCategory === "word",
      );

      const fileToDownload =
        download1File ||
        download2File ||
        docFile ||
        downloadableFiles[0] ||
        template.files[0];

      if (fileToDownload.driveFileId) {
        downloadAuthenticatedDriveFile(
          fileToDownload.driveFileId,
          fileToDownload.fileName,
          fileToDownload.webViewLink
        ).catch((err) => console.error("[ImmigrationTaskGuide] download failed:", err));
        return;
      } else if (fileToDownload.fileData) {
        const link = document.createElement("a");
        link.href = fileToDownload.fileData;
        link.download = fileToDownload.fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }
    } else if (template.fileData) {
      const link = document.createElement("a");
      link.href = template.fileData;
      link.download = template.fileName || template.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    window.alert("다운로드할 파일 데이터가 없습니다.");
  };

  const renderDocTypeBadges = (item: ChecklistItem) => {
    if (!item.isWrittenDoc && !item.isAttachedDoc) return null;
    return (
      <span className="inline-flex items-center gap-1 ml-1.5 align-middle">
        {item.isWrittenDoc && (
          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-50 text-blue-600 border border-blue-200/70 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800/60">
            작성서류
          </span>
        )}
        {item.isAttachedDoc && (
          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-600 border border-emerald-200/70 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800/60">
            첨부서류
          </span>
        )}
      </span>
    );
  };

  const renderItemText = (item: any) => {
    const resolvedTemplateId = getResolvedTemplateId(item);
    const linkedTemplate = resolvedTemplateId
      ? templates.find((t) => t.id === resolvedTemplateId)
      : null;
    const previewFile =
      linkedTemplate?.files?.find(
        (f: any) => f.useFor === "preview" || f.useFor === "both",
      ) || linkedTemplate?.files?.[0];
    const previewUrl = previewFile?.fileData || linkedTemplate?.fileData;

    const hoverClass = linkedTemplate
      ? "cursor-pointer transition-colors hover:text-black hover:font-bold dark:hover:text-white"
      : "";

    return (
      <span className="flex-1 whitespace-pre-wrap min-w-0">
        <span className="inline">
          <span
            className={cn(
              "relative",
              item.isMandatory
                ? "font-medium text-xs text-neutral-900 dark:text-neutral-100"
                : "font-medium text-xs text-neutral-600 dark:text-neutral-400",
              hoverClass,
            )}
            title={linkedTemplate ? "서식 미리보기" : ""}
            onClick={(e) => {
              e.stopPropagation();
              if (linkedTemplate) {
                const rawFiles = (linkedTemplate.files || []).filter(
                  (f: any) => f?.fileData || f?.driveFileId || f?.webViewLink
                );
                if (rawFiles.length > 0) {
                  const previewItems = rawFiles.map((f: any) => ({
                    driveFileId: f.driveFileId || undefined,
                    url: f.fileData || f.webViewLink || undefined,
                    name: f.fileName || linkedTemplate.fileName || linkedTemplate.name,
                    mimeType: f.mimeType || linkedTemplate.mimeType,
                    downloadOnly: f.useFor === "download",
                    allowDownload: f.useFor !== "preview",
                  }));
                  const clickedIdx = Math.max(
                    0,
                    rawFiles.findIndex((f: any) => f === previewFile)
                  );
                  openDocumentListPreview(previewItems, clickedIdx);
                } else if (previewUrl || linkedTemplate.driveFileId) {
                  openDocumentListPreview(
                    [
                      {
                        driveFileId: previewFile?.driveFileId || linkedTemplate.driveFileId,
                        url: previewUrl,
                        name:
                          previewFile?.fileName ||
                          linkedTemplate.fileName ||
                          linkedTemplate.name,
                        mimeType: previewFile?.mimeType || linkedTemplate.mimeType,
                        downloadOnly: previewFile?.useFor === "download",
                        allowDownload: previewFile?.useFor !== "preview",
                      },
                    ],
                    0
                  );
                } else {
                  setSelectedTemplate(linkedTemplate);
                }
              }
            }}
          >
            {item.text
              .split(/\\n|\n/)
              .map((line: string, i: number, arr: string[]) => (
                <React.Fragment
                  key={item.id ? `ln-${item.id}-${i}` : `ln-${i}`}
                >
                  {line}
                  {i < arr.length - 1 && <br />}
                </React.Fragment>
              ))}
          </span>
          {renderDocTypeBadges(item)}
          {item.description && (
            <span title="설명 보기">
              <Info
                size={14}
                className="inline-block ml-1 text-blue-500 cursor-pointer opacity-70 hover:opacity-100 transition-opacity"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedDescriptionModal({
                    title: item.text,
                    content: item.description,
                  });
                }}
              />
            </span>
          )}
        </span>
      </span>
    );
  };

  const renderExtendedChecklistForGuide = () => {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-5 bg-neutral-50 dark:bg-neutral-800/50 rounded-2xl border border-neutral-100 dark:border-neutral-800">
        {reqs && reqs.length > 0 && (
          <div className="space-y-4">
            <h4 className="text-sm font-bold text-neutral-800 dark:text-neutral-300 flex items-center gap-2">
              <CheckCircle2 size={16} className="text-neutral-400" /> 요건
            </h4>

            {/* Mandatory Requirements */}
            {reqs.some((r) => r.isMandatory) && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold text-red-500 dark:text-red-400 uppercase tracking-wider">
                  필수 요건
                </div>
                <ul className="space-y-1.5">
                  {(() => {
                    const renderedGroups = new Set<string>();
                    const sortedRequirements = buildHierarchy(reqs || []);
                    return (
                      <>
                        {sortedRequirements.map((req: any, rIdx: number) => {
                          if (!req.isMandatory) return null;
                          if (
                            !checkVisibility(
                              req.requiredIfGroupId,
                              activeGroupIds,
                            )
                          )
                            return null;

                          if (req.groupId) {
                            if (renderedGroups.has(req.groupId)) return null;
                            renderedGroups.add(req.groupId);
                            const groupItems = (reqs || []).filter(
                              (r) =>
                                r.groupId === req.groupId &&
                                r.isMandatory &&
                                checkVisibility(
                                  r.requiredIfGroupId,
                                  activeGroupIds,
                                ),
                            );
                            if (groupItems.length === 0) return null;
                            const isGroupChecked = groupItems.some((item) =>
                              checkedReqIds.includes(item.id),
                            );
                            const isAccordion = !req.groupId?.startsWith("+");
                            const isExpanded = isAccordion
                              ? expandedReqGroups.has(req.groupId) ||
                                !isGroupChecked
                              : true;
                            return (
                              <li
                                key={
                                  req.groupId
                                    ? `m-grp-req-${req.groupId}-${rIdx}`
                                    : `m-grp-req-${rIdx}`
                                }
                                className={cn(
                                  "p-2 rounded-lg border space-y-1.5",
                                  req.groupId?.startsWith("+")
                                    ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/30"
                                    : "bg-purple-50/50 dark:bg-purple-900/10 border-purple-100/50 dark:border-purple-900/30",
                                )}
                              >
                                <div
                                  className={cn(
                                    "text-[9px] font-bold mb-1 w-full text-left flex items-center justify-between",
                                    isAccordion && "cursor-pointer",
                                    req.groupId?.startsWith("+")
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-purple-600 dark:text-purple-400",
                                  )}
                                  onClick={() => {
                                    if (isAccordion)
                                      setExpandedReqGroups((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(req.groupId!))
                                          next.delete(req.groupId!);
                                        else next.add(req.groupId!);
                                        return next;
                                      });
                                  }}
                                >
                                  <div className="flex items-center gap-1 flex-1">
                                    <Info size={10} />{" "}
                                    {req.groupId?.startsWith("+")
                                      ? req.groupId.substring(1)
                                      : `다음 중 하나 필수 (${req.groupId})`}
                                  </div>
                                  {isAccordion && (
                                    <ChevronDown
                                      size={12}
                                      className={cn(
                                        "transition-transform duration-200",
                                        isExpanded && "rotate-180",
                                      )}
                                    />
                                  )}
                                </div>
                                <div className="space-y-1.5">
                                  {groupItems
                                    .filter(
                                      (item) =>
                                        isExpanded ||
                                        checkedReqIds.includes(item.id),
                                    )
                                    .map((groupReq, gIdx) => (
                                      <div
                                        key={
                                          groupReq.id
                                            ? `m-greq-${groupReq.id}-${gIdx}`
                                            : `m-greq-${gIdx}`
                                        }
                                        className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checkedReqIds.includes(
                                            groupReq.id,
                                          )}
                                          onChange={() =>
                                            toggleRequirement(
                                              groupReq.id,
                                              req.groupId,
                                            )
                                          }
                                          className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        {renderItemText(groupReq)}

                                        {canExportTemplate && getResolvedTemplateId(groupReq) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              downloadTemplate(
                                                getResolvedTemplateId(
                                                  groupReq,
                                                )!,
                                              );
                                            }}
                                            className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors shrink-0"
                                            title="서식 다운로드"
                                          >
                                            <Download size={14} />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                </div>
                              </li>
                            );
                          } else {
                            if (req.isHeader) {
                              const pathText = getRequirementPath(
                                req.requiredIfGroupId,
                              );
                              return (
                                <li
                                  key={
                                    req.id
                                      ? `m-hdr-${req.id}-${rIdx}`
                                      : `m-hdr-${rIdx}`
                                  }
                                  className="w-full pt-4 pb-1.5 mt-3 border-b border-neutral-200/60 dark:border-neutral-800/60 list-none"
                                >
                                  <div className="flex flex-col gap-0.5">
                                    <div className="flex items-center gap-2 font-bold text-neutral-800 dark:text-neutral-100 text-[11px]">
                                      <div className="w-1.5 h-3.5 bg-blue-500 dark:bg-blue-600 rounded-sm shrink-0" />
                                      <span>{req.text}</span>
                                    </div>
                                    {pathText && (
                                      <div className="text-[10px] text-neutral-400 dark:text-neutral-500 font-medium pl-3.5">
                                        {pathText}
                                      </div>
                                    )}
                                  </div>
                                </li>
                              );
                            }
                            return (
                              <li
                                key={
                                  req.id
                                    ? `m-req-${req.id}-${rIdx}`
                                    : `m-req-${rIdx}`
                                }
                                className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300"
                              >
                                <input
                                  type="checkbox"
                                  checked={checkedReqIds.includes(req.id)}
                                  onChange={() => toggleRequirement(req.id)}
                                  className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                />
                                {renderItemText(req)}
                                {canExportTemplate && getResolvedTemplateId(req) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      downloadTemplate(
                                        getResolvedTemplateId(req)!,
                                      );
                                    }}
                                    className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors shrink-0"
                                    title="서식 다운로드"
                                  >
                                    <Download size={14} />
                                  </button>
                                )}
                              </li>
                            );
                          }
                        })}
                      </>
                    );
                  })()}
                </ul>
              </div>
            )}

            {/* Secondary Requirements */}
            {reqs.some((r) => !r.isMandatory) && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                  선택 요건
                </div>
                <ul className="space-y-1.5">
                  {(() => {
                    const renderedGroups = new Set<string>();
                    const sortedRequirements = buildHierarchy(reqs || []);
                    return (
                      <>
                        {sortedRequirements.map((req: any, rIdx: number) => {
                          if (req.isMandatory) return null;
                          if (
                            !checkVisibility(
                              req.requiredIfGroupId,
                              activeGroupIds,
                            )
                          )
                            return null;

                          if (req.groupId) {
                            if (renderedGroups.has(req.groupId)) return null;
                            renderedGroups.add(req.groupId);
                            const groupItems = (reqs || []).filter(
                              (r) =>
                                r.groupId === req.groupId &&
                                !r.isMandatory &&
                                checkVisibility(
                                  r.requiredIfGroupId,
                                  activeGroupIds,
                                ),
                            );
                            if (groupItems.length === 0) return null;
                            const isGroupChecked = groupItems.some((item) =>
                              checkedReqIds.includes(item.id),
                            );
                            const isAccordion = !req.groupId?.startsWith("+");
                            const isExpanded = isAccordion
                              ? expandedReqGroups.has(req.groupId) ||
                                !isGroupChecked
                              : true;
                            return (
                              <li
                                key={
                                  req.groupId
                                    ? `o-grp-req-${req.groupId}-${rIdx}`
                                    : `o-grp-req-${rIdx}`
                                }
                                className={cn(
                                  "p-2 rounded-lg border space-y-1.5",
                                  req.groupId?.startsWith("+")
                                    ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/30"
                                    : "bg-neutral-50/50 dark:bg-neutral-900/10 border-neutral-200 dark:border-neutral-800",
                                )}
                              >
                                <div
                                  className={cn(
                                    "text-[9px] font-bold mb-1 w-full text-left flex items-center justify-between",
                                    isAccordion && "cursor-pointer",
                                    req.groupId?.startsWith("+")
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-neutral-500 dark:text-neutral-400",
                                  )}
                                  onClick={() => {
                                    if (isAccordion)
                                      setExpandedReqGroups((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(req.groupId!))
                                          next.delete(req.groupId!);
                                        else next.add(req.groupId!);
                                        return next;
                                      });
                                  }}
                                >
                                  <div className="flex items-center gap-1 flex-1">
                                    <Info size={10} />{" "}
                                    {req.groupId?.startsWith("+")
                                      ? `모두 선택 (${req.groupId.substring(1)})`
                                      : `다음 중 하나 선택 (${req.groupId})`}
                                  </div>
                                  {isAccordion && (
                                    <ChevronDown
                                      size={12}
                                      className={cn(
                                        "transition-transform duration-200",
                                        isExpanded && "rotate-180",
                                      )}
                                    />
                                  )}
                                </div>
                                <div className="space-y-1.5">
                                  {groupItems
                                    .filter(
                                      (item) =>
                                        isExpanded ||
                                        checkedReqIds.includes(item.id),
                                    )
                                    .map((groupReq, gIdx) => (
                                      <div
                                        key={
                                          groupReq.id
                                            ? `o-greq-${groupReq.id}-${gIdx}`
                                            : `o-greq-${gIdx}`
                                        }
                                        className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checkedReqIds.includes(
                                            groupReq.id,
                                          )}
                                          onChange={() =>
                                            toggleRequirement(
                                              groupReq.id,
                                              req.groupId,
                                            )
                                          }
                                          className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        {renderItemText(groupReq)}
                                        {canExportTemplate && getResolvedTemplateId(groupReq) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              downloadTemplate(
                                                getResolvedTemplateId(
                                                  groupReq,
                                                )!,
                                              );
                                            }}
                                            className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors shrink-0"
                                            title="서식 다운로드"
                                          >
                                            <Download size={14} />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                </div>
                              </li>
                            );
                          } else {
                            if (req.isHeader) {
                              const pathText = getRequirementPath(
                                req.requiredIfGroupId,
                              );
                              return (
                                <li
                                  key={
                                    req.id
                                      ? `o-hdr-${req.id}-${rIdx}`
                                      : `o-hdr-${rIdx}`
                                  }
                                  className="w-full pt-4 pb-1.5 mt-3 border-b border-neutral-200/60 dark:border-neutral-800/60 list-none"
                                >
                                  <div className="flex flex-col gap-0.5">
                                    <div className="flex items-center gap-2 font-bold text-neutral-800 dark:text-neutral-100 text-[11px]">
                                      <div className="w-1.5 h-3.5 bg-blue-500 dark:bg-blue-600 rounded-sm shrink-0" />
                                      <span>{req.text}</span>
                                    </div>
                                    {pathText && (
                                      <div className="text-[10px] text-neutral-400 dark:text-neutral-500 font-medium pl-3.5">
                                        {pathText}
                                      </div>
                                    )}
                                  </div>
                                </li>
                              );
                            }
                            return (
                              <li
                                key={
                                  req.id
                                    ? `o-req-${req.id}-${rIdx}`
                                    : `o-req-${rIdx}`
                                }
                                className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                              >
                                <input
                                  type="checkbox"
                                  checked={checkedReqIds.includes(req.id)}
                                  onChange={() => toggleRequirement(req.id)}
                                  className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                />
                                {renderItemText(req)}
                                {canExportTemplate && getResolvedTemplateId(req) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      downloadTemplate(
                                        getResolvedTemplateId(req)!,
                                      );
                                    }}
                                    className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors shrink-0"
                                    title="서식 다운로드"
                                  >
                                    <Download size={14} />
                                  </button>
                                )}
                              </li>
                            );
                          }
                        })}
                      </>
                    );
                  })()}
                </ul>
              </div>
            )}
          </div>
        )}

        {docs && docs.length > 0 && (
          <div className="space-y-4">
            <h4 className="text-sm font-bold text-neutral-800 dark:text-neutral-300 flex items-center gap-2">
              <FileText size={16} className="text-neutral-400" /> 제출서류
            </h4>

            {/* Mandatory Documents */}
            {docs.some((d) => d.isMandatory) && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold text-red-500 dark:text-red-400 uppercase tracking-wider">
                  필수 서류
                </div>
                <ul className="space-y-1.5">
                  {(() => {
                    const renderedGroups = new Set<string>();
                    const sortedDocsList = buildHierarchy(docs || []);
                    return (
                      <>
                        {sortedDocsList.map((docItem: any, dIdx: number) => {
                          if (!docItem.isMandatory) return null;

                          if (docItem.groupId) {
                            if (renderedGroups.has(docItem.groupId))
                              return null;
                            renderedGroups.add(docItem.groupId);
                            const groupItems = (docs || []).filter(
                              (d) =>
                                d.groupId === docItem.groupId && d.isMandatory,
                            );
                            if (groupItems.length === 0) return null;
                            const isGroupChecked = groupItems.some((item) =>
                              checkedDocIds.includes(item.id),
                            );
                            const isAccordion =
                              !docItem.groupId?.startsWith("+");
                            const isExpanded = isAccordion
                              ? expandedReqGroups.has(docItem.groupId) ||
                                !isGroupChecked
                              : true;
                            return (
                              <li
                                key={
                                  docItem.groupId
                                    ? `m-grp-doc-${docItem.groupId}-${dIdx}`
                                    : `m-grp-doc-${dIdx}`
                                }
                                className={cn(
                                  "p-2 rounded-lg border space-y-1.5",
                                  docItem.groupId?.startsWith("+")
                                    ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/30"
                                    : "bg-purple-50/50 dark:bg-purple-900/10 border-purple-100/50 dark:border-purple-900/30",
                                )}
                              >
                                <div
                                  className={cn(
                                    "text-[9px] font-bold mb-1 w-full text-left flex items-center justify-between",
                                    isAccordion && "cursor-pointer",
                                    docItem.groupId?.startsWith("+")
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-purple-600 dark:text-purple-400",
                                  )}
                                  onClick={() => {
                                    if (isAccordion)
                                      setExpandedReqGroups((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(docItem.groupId!))
                                          next.delete(docItem.groupId!);
                                        else next.add(docItem.groupId!);
                                        return next;
                                      });
                                  }}
                                >
                                  <div className="flex items-center gap-1 flex-1">
                                    <Info size={10} />{" "}
                                    {docItem.groupId?.startsWith("+")
                                      ? docItem.groupId.substring(1)
                                      : `다음 중 하나 필수 (${docItem.groupId})`}
                                  </div>
                                  {isAccordion && (
                                    <ChevronDown
                                      size={12}
                                      className={cn(
                                        "transition-transform duration-200",
                                        isExpanded && "rotate-180",
                                      )}
                                    />
                                  )}
                                </div>
                                <div className="space-y-1.5">
                                  {groupItems
                                    .filter(
                                      (item) =>
                                        isExpanded ||
                                        checkedDocIds.includes(item.id),
                                    )
                                    .map((groupDoc, gIdx) => (
                                      <div
                                        key={
                                          groupDoc.id
                                            ? `m-gdoc-${groupDoc.id}-${gIdx}`
                                            : `m-gdoc-${gIdx}`
                                        }
                                        className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checkedDocIds.includes(
                                            groupDoc.id,
                                          )}
                                          onChange={() =>
                                            toggleDocument(
                                              groupDoc.id,
                                              docItem.groupId,
                                            )
                                          }
                                          className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        {renderItemText(groupDoc)}
                                        {canExportTemplate && getResolvedTemplateId(groupDoc) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              downloadTemplate(
                                                getResolvedTemplateId(
                                                  groupDoc,
                                                )!,
                                              );
                                            }}
                                            className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors shrink-0"
                                            title="서식 다운로드"
                                          >
                                            <Download size={14} />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                </div>
                              </li>
                            );
                          } else {
                            return (
                              <li
                                key={
                                  docItem.id
                                    ? `m-doc-${docItem.id}-${dIdx}`
                                    : `m-doc-${dIdx}`
                                }
                                className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300"
                              >
                                <input
                                  type="checkbox"
                                  checked={checkedDocIds.includes(docItem.id)}
                                  onChange={() => toggleDocument(docItem.id)}
                                  className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                />
                                {renderItemText(docItem)}
                                {canExportTemplate && getResolvedTemplateId(docItem) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      downloadTemplate(
                                        getResolvedTemplateId(docItem)!,
                                      );
                                    }}
                                    className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors shrink-0"
                                    title="서식 다운로드"
                                  >
                                    <Download size={14} />
                                  </button>
                                )}
                              </li>
                            );
                          }
                        })}
                      </>
                    );
                  })()}
                </ul>
              </div>
            )}

            {/* Secondary Documents */}
            {docs.some((d) => !d.isMandatory) && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                  선택 서류
                </div>
                <ul className="space-y-1.5">
                  {(() => {
                    const renderedGroups = new Set<string>();
                    const sortedDocsList = buildHierarchy(docs || []);
                    return (
                      <>
                        {sortedDocsList.map((docItem: any, dIdx: number) => {
                          if (docItem.isMandatory) return null;

                          if (docItem.groupId) {
                            if (renderedGroups.has(docItem.groupId))
                              return null;
                            renderedGroups.add(docItem.groupId);
                            const groupItems = (docs || []).filter(
                              (d) =>
                                d.groupId === docItem.groupId && !d.isMandatory,
                            );
                            if (groupItems.length === 0) return null;
                            const isGroupChecked = groupItems.some((item) =>
                              checkedDocIds.includes(item.id),
                            );
                            const isAccordion =
                              !docItem.groupId?.startsWith("+");
                            const isExpanded = isAccordion
                              ? expandedReqGroups.has(docItem.groupId) ||
                                !isGroupChecked
                              : true;
                            return (
                              <li
                                key={
                                  docItem.groupId
                                    ? `o-grp-doc-${docItem.groupId}-${dIdx}`
                                    : `o-grp-doc-${dIdx}`
                                }
                                className={cn(
                                  "p-2 rounded-lg border space-y-1.5",
                                  docItem.groupId?.startsWith("+")
                                    ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/30"
                                    : "bg-neutral-50/50 dark:bg-neutral-900/10 border-neutral-200 dark:border-neutral-800",
                                )}
                              >
                                <div
                                  className={cn(
                                    "text-[9px] font-bold mb-1 w-full text-left flex items-center justify-between",
                                    isAccordion && "cursor-pointer",
                                    docItem.groupId?.startsWith("+")
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-neutral-500 dark:text-neutral-400",
                                  )}
                                  onClick={() => {
                                    if (isAccordion)
                                      setExpandedReqGroups((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(docItem.groupId!))
                                          next.delete(docItem.groupId!);
                                        else next.add(docItem.groupId!);
                                        return next;
                                      });
                                  }}
                                >
                                  <div className="flex items-center gap-1 flex-1">
                                    <Info size={10} />{" "}
                                    {docItem.groupId?.startsWith("+")
                                      ? `모두 선택 (${docItem.groupId.substring(1)})`
                                      : `다음 중 하나 선택 (${docItem.groupId})`}
                                  </div>
                                  {isAccordion && (
                                    <ChevronDown
                                      size={12}
                                      className={cn(
                                        "transition-transform duration-200",
                                        isExpanded && "rotate-180",
                                      )}
                                    />
                                  )}
                                </div>
                                <div className="space-y-1.5">
                                  {groupItems
                                    .filter(
                                      (item) =>
                                        isExpanded ||
                                        checkedDocIds.includes(item.id),
                                    )
                                    .map((groupDoc, gIdx) => (
                                      <div
                                        key={
                                          groupDoc.id
                                            ? `o-gdoc-${groupDoc.id}-${gIdx}`
                                            : `o-gdoc-${gIdx}`
                                        }
                                        className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checkedDocIds.includes(
                                            groupDoc.id,
                                          )}
                                          onChange={() =>
                                            toggleDocument(
                                              groupDoc.id,
                                              docItem.groupId,
                                            )
                                          }
                                          className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        {renderItemText(groupDoc)}
                                        {canExportTemplate && getResolvedTemplateId(groupDoc) && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              downloadTemplate(
                                                getResolvedTemplateId(
                                                  groupDoc,
                                                )!,
                                              );
                                            }}
                                            className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors shrink-0"
                                            title="서식 다운로드"
                                          >
                                            <Download size={14} />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                </div>
                              </li>
                            );
                          } else {
                            return (
                              <li
                                key={
                                  docItem.id
                                    ? `o-doc-${docItem.id}-${dIdx}`
                                    : `o-doc-${dIdx}`
                                }
                                className="flex items-center gap-2.5 text-xs text-neutral-600 dark:text-neutral-400"
                              >
                                <input
                                  type="checkbox"
                                  checked={checkedDocIds.includes(docItem.id)}
                                  onChange={() => toggleDocument(docItem.id)}
                                  className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                />
                                {renderItemText(docItem)}
                                {canExportTemplate && getResolvedTemplateId(docItem) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      downloadTemplate(
                                        getResolvedTemplateId(docItem)!,
                                      );
                                    }}
                                    className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded transition-colors shrink-0"
                                    title="서식 다운로드"
                                  >
                                    <Download size={14} />
                                  </button>
                                )}
                              </li>
                            );
                          }
                        })}
                      </>
                    );
                  })()}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 rounded-2xl flex items-center justify-center">
          <Globe className="w-6 h-6 text-blue-600 dark:text-blue-400" />
        </div>
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-neutral-900 dark:text-white">
            출입국 업무 조회
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            체류자격과 업무내용에 따른 요건 및 제출서류를 빠르게 확인합니다.
          </p>
        </div>
      </div>

      {/* Visa & Task Selection Card */}
      <div className="bg-white dark:bg-neutral-800 rounded-2xl p-6 shadow-sm border border-neutral-200 dark:border-neutral-700 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">
              체류자격 (VISA)
            </label>
            <SearchableSelect
              options={visaTypes.map((v) => ({
                value: v.code,
                label: v.name,
                description: v.description,
              }))}
              value={visaType}
              onChange={(val) => {
                if (val === visaType) return;
                setVisaType(val);
              }}
              placeholder="체류자격 검색 또는 입력"
              prioritizeMatches
              commitOnSelect
            />
            {selectedVisaObj && (
              <div className="mt-2 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                      {selectedVisaObj.name || "직접 입력한 체류자격"}
                    </p>
                    {(selectedVisaObj.activityScope ||
                      selectedVisaObj.applicablePersons ||
                      selectedVisaObj.description) && (
                      <span title="설명 보기">
                        <Info
                          size={14}
                          className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity"
                          onClick={() =>
                            setSelectedDescriptionModal({
                              title: selectedVisaObj.name,
                              content: formatVisaInfoModal(selectedVisaObj),
                            })
                          }
                        />
                      </span>
                    )}
                  </div>
                  {selectedVisaObj.stayType && (
                    <div className="flex gap-1">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400">
                        {selectedVisaObj.stayType === "short" ? "단기" : "장기"}
                      </span>
                    </div>
                  )}
                </div>
                {formatVisaCardContent(selectedVisaObj) && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50">
                    <DetailDescriptionRenderer
                      content={formatVisaCardContent(selectedVisaObj)}
                      compact
                      className="text-amber-700 dark:text-amber-400 prose-strong:text-current"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <div
            className={cn(
              "space-y-1.5",
              isVisaChange ? "md:col-span-1" : "md:col-span-2",
            )}
          >
            <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 uppercase ml-1">
              업무 내용
            </label>
            <SearchableSelect
              options={allTaskContents
                .filter((content) => {
                  if (isTargetVisaTaskContent(content)) {
                    return taskChecklists.some(
                      (c) => c.taskContent === content,
                    );
                  }
                  const checklist = findChecklistWithFallback(
                    content,
                    visaType,
                  );
                  return !!checklist;
                })
                .map((content) => ({ value: content, label: content }))}
              value={taskContent}
              onChange={setTaskContent}
              placeholder="업무 내용을 선택하세요"
            />
          </div>

          {isVisaChange && (
            <>
              <div className="space-y-1.5 md:col-span-1">
                <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 uppercase ml-1">
                  희망 체류자격
                </label>
                <SearchableSelect
                  options={visaTypes.map((v) => ({
                    value: v.code,
                    label: v.name,
                    description: v.description,
                  }))}
                  value={targetVisaType}
                  onChange={(val) => {
                    if (val === targetVisaType) return;
                    setTargetVisaType(val);
                  }}
                  placeholder="체류자격 검색 또는 입력"
                  prioritizeMatches
                  commitOnSelect
                />
              </div>
              {targetVisaObj && (
                <div className="md:col-span-2 mt-2 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                        {targetVisaObj.name || "직접 입력한 체류자격"}
                      </p>
                      {(targetVisaObj.activityScope ||
                        targetVisaObj.applicablePersons ||
                        targetVisaObj.description) && (
                        <span title="설명 보기">
                          <Info
                            size={14}
                            className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity"
                            onClick={() =>
                              setSelectedDescriptionModal({
                                title: targetVisaObj.name,
                                content: formatVisaInfoModal(targetVisaObj),
                              })
                            }
                          />
                        </span>
                      )}
                    </div>
                    {targetVisaObj.stayType && (
                      <div className="flex gap-1">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400">
                          {targetVisaObj.stayType === "short" ? "단기" : "장기"}
                        </span>
                      </div>
                    )}
                  </div>
                  {formatVisaCardContent(targetVisaObj) && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50">
                      <DetailDescriptionRenderer
                        content={formatVisaCardContent(targetVisaObj)}
                        compact
                        className="text-amber-700 dark:text-amber-400 prose-strong:text-current"
                      />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Checklist Content */}
      <div className="space-y-4">
        {!matchedChecklist ? (
          matchedResolution.status === "fallback_blocked" ? (
            <div className="bg-amber-50/70 dark:bg-amber-950/20 rounded-2xl p-10 shadow-sm border border-amber-200 dark:border-amber-800/50 flex flex-col items-center justify-center text-center">
              <div className="w-14 h-14 bg-amber-100 dark:bg-amber-900/40 rounded-full flex items-center justify-center mb-4">
                <Info className="w-7 h-7 text-amber-600 dark:text-amber-400" />
              </div>
              <h3 className="text-base font-bold text-amber-900 dark:text-amber-200 mb-2">
                상위 체크리스트 적용 제외 업무입니다
              </h3>
              <p className="text-sm text-amber-800/90 dark:text-amber-300/90 max-w-xl leading-relaxed [word-break:keep-all]">
                선택하신 체류자격(
                <span className="font-bold">
                  {matchedResolution.requestedVisaCode}
                </span>
                )은 <span className="font-bold">{taskContent}</span> 업무에 대해
                상위 체류자격 체크리스트를 자동 적용하지 않도록 설정되어 있습니다.
                개별 체크리스트 등록 여부 또는 신청 가능 여부를 확인해 주세요.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-neutral-800 rounded-2xl p-12 shadow-sm border border-neutral-200 dark:border-neutral-700 flex flex-col items-center justify-center text-center">
              <div className="w-16 h-16 bg-neutral-100 dark:bg-neutral-900 rounded-full flex items-center justify-center mb-4">
                <Info className="w-8 h-8 text-neutral-400" />
              </div>
              <h3 className="text-lg font-bold text-neutral-900 dark:text-white mb-2">
                {taskContent && activeVisaCode
                  ? "등록된 체크리스트가 없습니다"
                  : "선택된 체크리스트가 없습니다"}
              </h3>
              <p className="text-neutral-500 dark:text-neutral-400 [word-break:keep-all]">
                {taskContent && activeVisaCode
                  ? `선택하신 체류자격(${activeVisaCode})의 '${taskContent}' 업무에 등록된 요건 및 제출서류가 없습니다.`
                  : "상단에서 체류자격과 업무 내용을 선택하시면 해당 업무의 요건과 제출서류를 확인할 수 있습니다."}
              </p>
              {canUsePointsCalc && (() => {
                const guideMatches = findPointsCalculatorsForTask(
                  pointsCalculators,
                  taskContent,
                  activeVisaCode,
                );
                if (guideMatches.length === 0) return null;
                return (
                  <div className="mt-4">
                    <PointsCalculatorTrigger
                      matches={guideMatches}
                      variant="button"
                      onSelect={(match) => setActivePointsMatch(match)}
                    />
                  </div>
                );
              })()}
            </div>
          )
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                {isFallbackMatch && (
                  <div className="inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-900/30 dark:text-amber-200 dark:border-amber-800/60">
                    <span>
                      선택 체류자격:{" "}
                      <strong className="font-bold">
                        {matchedResolution.requestedVisaCode}
                      </strong>
                    </span>
                    <span className="text-amber-400 dark:text-amber-600">|</span>
                    <span>
                      적용 기준:{" "}
                      <strong className="font-bold">
                        {matchedResolution.appliedVisaCode} 공통 체크리스트
                      </strong>
                    </span>
                  </div>
                )}
                {checkedReqIds.length > 0 && (
                  <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                    선택 요건 {checkedReqIds.length}건
                  </span>
                )}
              </div>
              <div className="ml-auto flex items-center gap-2">
                {canUsePointsCalc && (() => {
                  const guideMatches = findPointsCalculatorsForTask(
                    pointsCalculators,
                    taskContent,
                    activeVisaCode,
                  );
                  if (guideMatches.length === 0) return null;
                  return (
                    <PointsCalculatorTrigger
                      matches={guideMatches}
                      variant="icon"
                      onSelect={(match) => setActivePointsMatch(match)}
                    />
                  );
                })()}
                {onRegisterTask && canCreateTask && (
                  <button
                    type="button"
                    onClick={handleRegisterTaskFromLookup}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all bg-blue-600 hover:bg-blue-700 text-white shadow-sm cursor-pointer active:scale-[0.99]"
                  >
                    <ClipboardPlus size={15} />
                    <span>선택 내용으로 업무등록</span>
                  </button>
                )}
              </div>
            </div>
            {renderExtendedChecklistForGuide()}
          </>
        )}
      </div>

      <PointsCalculatorModal
        isOpen={Boolean(activePointsMatch)}
        onClose={() => setActivePointsMatch(null)}
        calculator={activePointsMatch?.calculator || null}
        initialSwitches={activePointsMatch?.switchOn}
        profile={profile}
      />

      {selectedDescriptionModal && (
        <AnimatePresence>
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
            >
              <div className="p-4 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-3">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white [word-break:keep-all]">
                  {selectedDescriptionModal.title}
                </h3>
                <button
                  onClick={() => setSelectedDescriptionModal(null)}
                  className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors shrink-0"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar">
                <DetailDescriptionRenderer
                  content={selectedDescriptionModal.content}
                />
              </div>
            </motion.div>
          </div>
        </AnimatePresence>
      )}

      {selectedTemplate && (
        <DocumentViewerModal
          files={
            selectedTemplate.files && selectedTemplate.files.length > 0
              ? selectedTemplate.files.map((f: any) => ({
                  ...f,
                  name: f.fileName || selectedTemplate.name,
                  data: f.fileData,
                }))
              : [
                  {
                    ...selectedTemplate,
                    name: selectedTemplate.fileName || selectedTemplate.name,
                  },
                ]
          }
          onClose={() => setSelectedTemplate(null)}
        />
      )}
    </div>
  );
}
