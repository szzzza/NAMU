import React, { useState, useEffect, useMemo, useRef } from "react";
import { AdminPointsCalculatorSettings } from "./AdminPointsCalculatorSettings";
import AdminJobSeekerStatusMappingSettings from "./AdminJobSeekerStatusMappingSettings";
import AdminFinanceCategoriesSettings from "./AdminFinanceCategoriesSettings";
import { DocumentRecognitionSettings } from "./document-ocr/DocumentRecognitionSettings";
import { PassportOcrRegionSettings } from "./document-ocr/PassportOcrRegionSettings";
import { ResidenceCardOcrRegionSettings } from "./document-ocr/ResidenceCardOcrRegionSettings";
import { AdminCustomerMergePanel } from "./AdminCustomerMergePanel";
import { AdminCustomerNameSyncModal } from "./AdminCustomerNameSyncModal";
import { StaffTemplatePdfManager } from "./StaffTemplatePdfManager";
import EApplicationRulesSection from "./admin/EApplicationRulesSection";
import {
  getTemplateAutoFillStatus,
  invalidateStaffPdfPresenceCache,
  loadStaffPdfTemplateIdSet,
} from "../utils/templateAutoFillUtils";
import {
  extractExcelDocId,
  lookupExistingCustomerInFirestore,
  lookupTaskBySerialNumberInFirestore,
} from "../services/customerLookupService";
import {
  uploadFileToDrive,
  deleteFileFromDrive,
  fetchTemplatesFromDrive,
  uploadTemplateToDrive,
  deleteFolderFromDrive,
  deleteRootDriveFolder,
  extractDriveImageIds,
  cleanupMarkdownImages,
  getDriveFileStreamUrl,
} from "../services/googleApiService";
import { downloadAuthenticatedDriveFile, openAuthenticatedDriveFile } from "../utils/apiAuthClient";
import { openDocumentListPreview } from "../utils/documentPreviewSort";
import {
  collection,
  onSnapshot,
  updateDoc,
  doc,
  deleteDoc,
  query,
  orderBy,
  where,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  limit,
  writeBatch,
} from "firebase/firestore";
import {
  backfillCustomerProfilePhotos,
  ProfilePhotoMigrationResult,
} from "../services/profilePhotoMigrationService";
import {
  Settings,
  Camera,
  UserPlus,
  Shield,
  Trash2,
  Edit2,
  CheckCircle2,
  X,
  Save,
  Lock,
  Eye,
  UserCheck,
  MoreVertical,
  Phone,
  MapPin,
  Search,
  FileText,
  Download,
  ArrowLeft,
  ArrowRight,
  Users,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  Plus,
  Calendar,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  Upload,
  GripVertical,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  Info,
  Cloud,
  RotateCw,
  Sparkles,
  Calculator,
  Layers,
  Star,
  Building2,
  CreditCard,
  Stamp,
} from "lucide-react";
import {
  getStaffStamp,
  saveStaffStamp,
  deleteStaffStamp,
  StaffStampRecord,
  isStampAdminRole,
} from "../services/staffStampService";
import { syncTaskDefaultTemplate } from "../services/taskTemplateDefaultService";
import { motion, AnimatePresence } from "motion/react";
import DaumPostcodeEmbed from "react-daum-postcode";
import * as XLSX from "xlsx";
import DatePicker from "react-datepicker";
import { format } from "date-fns";
import "react-datepicker/dist/react-datepicker.css";
import MarkdownInput from "./MarkdownInput";
import { ko } from "date-fns/locale";
import { db, auth, handleFirestoreError, OperationType } from "../firebase";
import {
  MENU_PERMISSION_TREE,
  RolePermissionSettings,
  getDefaultRolePermissionsMap,
  getDefaultRolePermissionSettings,
  normalizeRolePermissionSettings,
  normalizeMenuPermissionsForSave,
  mergeUserPermissionsForRoleUpdate,
} from "../utils/menuPermissionUtils";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  rectSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useData } from "../contexts/DataContext";
import { firestoreReadManager } from "../services/firestoreReadManager";
import { isTestAccountUser } from "../utils/testAccount";
import {
  UserProfile,
  UserRole,
  UserPermissions,
  VisaType,
  TaskChecklist,
  ChecklistItem,
  VisaTaskContent,
  Nationality,
  GniSetting,
  PointsCalculatorV2,
} from "../types";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import DetailDescriptionRenderer from "./DetailDescriptionRenderer";
import { exportRequirementsToExcel } from "../services/requirementsExcelService";
import { RequirementsExcelImportModal } from "./RequirementsExcelImportModal";
import {
  detectBlockedChecklistConflicts,
  normalizeVisaCode,
  normalizeVisaCodeKey,
  parseBlockedTaskContents,
  validateVisaParentRelation,
} from "../utils/visaHierarchyUtils";
import {
  VISA_EXCEL_COLUMN_DEFS,
  VisaColumnMapping,
  VisaImportMode,
  VisaImportPreviewResult,
  buildVisaImportPreview,
  formatVisaTypesForExcelExport,
  getAutoVisaColumnMapping,
} from "../utils/visaImportUtils";
import {
  cn,
  parseDate,
  formatPhoneNumber,
  formatDate,
  formatDateTime,
  escapeMarkdownLists,
  stripMarkdown,
  formatVisaInfoModal,
  formatVisaCardContent,
} from "../lib/utils";
import ConfirmModal from "./ConfirmModal";
import Toast from "./Toast";
import SearchableSelect from "./SearchableSelect";
import RequirementGroupSelect from "./RequirementGroupSelect";
import { pdfTemplateRegistry } from "../config/pdfTemplateRegistry";
import { Sliders, Loader2 } from "lucide-react";
import AdminJobSeekerTemplateSetting from "./AdminJobSeekerTemplateSetting";
import PdfCoordinateEditorModal from "./admin/PdfCoordinateEditorModal";
import { invalidateProductionPdfMappingCache } from "../services/pdfTemplateMappingService";

const VISA_TASK_CONTENTS = [
  "외국인 등록 (Alien Registration)",
  "등록사항 변경신고 (Report of Changes in Registered Information)",
  "등록증 재발급 (Re-issuance of Registration Card)",
  "체류자격 변경허가 (Change of Status of Residence)",
  "체류자격 부여 (Granting Status of Residence)",
  "체류기간 연장허가 (Extension of Stay)",
  "체류자격 외 활동허가 (Permission for Activities outside Status of Residence)",
  "근무처변경·추가 (Change or Addition of Workplace)",
  "재입국 허가(단수, 복수) (Re-entry Permit (Single, Multiple))",
] as const;

interface AdminSettingsProps {
  profile: UserProfile;
  initialTab?: "users" | "visa" | "templates" | "dashboard" | "backup" | "ocr" | "merge" | "data";
}


const normalizeAndSplitDocuments = (items: any[]): ChecklistItem[] => {
  const normalized = normalizeChecklistItems(items);
  const splitDocs: ChecklistItem[] = [];
  
  normalized.forEach((doc) => {
    if (!doc.requiredIfGroupId) {
      splitDocs.push(doc);
      return;
    }
    
    const parts = doc.requiredIfGroupId.split("@").map(p => p.trim()).filter(Boolean);
    const positiveParts = parts.filter(p => !p.startsWith("-"));
    const negativeParts = parts.filter(p => p.startsWith("-"));
    
    if (positiveParts.length <= 1) {
      splitDocs.push(doc);
    } else {
      positiveParts.forEach((pos, idx) => {
        splitDocs.push({
          ...doc,
          id: idx === 0 ? doc.id : `doc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          requiredIfGroupId: [pos, ...negativeParts].join(" @ ")
        });
      });
    }
  });
  
  return splitDocs;
};
const normalizeChecklistItems = (items: any[]): ChecklistItem[] => {
  if (!items) return [];
  return items.map((item, idx) => {
    if (typeof item === "string") {
      return {
        id: `legacy_${idx}_${Date.now()}`,
        text: item,
        isMandatory: true,
      };
    }
    return item;
  });
};

const normalizeGroupIdPath = (path: string): string => {
  if (!path) return "";
  return path
    .split("@")
    .map((orPart) =>
      orPart
        .split("&")
        .map((andPart) => andPart.trim())
        .filter(Boolean)
        .join("&"),
    )
    .map((orPart) => orPart.trim())
    .filter(Boolean)
    .join("@");
};

const getPositiveGroupIdPath = (path: string): string => {
  if (!path) return "";
  const parts = path.split("@").map((p) => p.trim()).filter(Boolean);
  const positiveParts = parts.filter((p) => !p.startsWith("-"));
  return normalizeGroupIdPath(positiveParts.join("@"));
};

const getFullPath = (item: any) => {
  const parent = getPositiveGroupIdPath(item.requiredIfGroupId || "");
  const text = (item.text || "").trim();
  return parent ? `${parent}&${text}` : text;
};

const sortRequirementsTree = (items: any[]): any[] => {
  const result: any[] = [];
  const visited = new Set<string>();

  const getChildren = (parentPath: string) => {
    const normParentPath = normalizeGroupIdPath(parentPath);
    return items.filter((item) => {
      const parentStr = getPositiveGroupIdPath(item.requiredIfGroupId || "");
      if (!parentStr) return false;
      const parts = parentStr.split("@").map((p) => normalizeGroupIdPath(p)).filter(Boolean);
      return parts.includes(normParentPath);
    });
  };

  const visit = (item: any) => {
    if (visited.has(item.id)) return;
    visited.add(item.id);
    result.push(item);

    const itemPath = getFullPath(item);
    const children = getChildren(itemPath);
    children.forEach((child) => visit(child));
  };

  // Find root nodes
  const roots = items.filter((item) => {
    const parentStr = getPositiveGroupIdPath(item.requiredIfGroupId || "");
    if (!parentStr) return true;
    const parts = parentStr.split("@").map((p) => normalizeGroupIdPath(p)).filter(Boolean);
    const hasExistingParent = items.some((p) =>
      parts.includes(getFullPath(p))
    );
    return !hasExistingParent;
  });

  // Visit roots in their current relative order
  roots.forEach((root) => visit(root));

  // Visit remaining missed items
  items.forEach((item) => {
    if (!visited.has(item.id)) {
      visit(item);
    }
  });

  return result;
};

const sortRequiredDocuments = (documents: any[], requirements: any[]): any[] => {
  const fullGroupOrder: string[] = [];
  requirements.forEach((item) => {
    const text = (item.text || "").trim();
    const parent = getPositiveGroupIdPath(item.requiredIfGroupId || "");
    const fullText = parent ? `${parent}&${text}` : text;
    const normFullText = normalizeGroupIdPath(fullText);
    if (!fullGroupOrder.includes(normFullText)) {
      fullGroupOrder.push(normFullText);
    }
  });

  const getDocGroupIndex = (requiredIfGroupId: string) => {
    const normRequiredIfGroupId = getPositiveGroupIdPath(requiredIfGroupId || "");
    if (!normRequiredIfGroupId) return -1; // "공통" (-1) comes first

    const parts = normRequiredIfGroupId.split("@").map((p) => normalizeGroupIdPath(p)).filter(Boolean);
    let minIndex = Infinity;

    parts.forEach((p) => {
      const idx = fullGroupOrder.indexOf(p);
      if (idx !== -1 && idx < minIndex) {
        minIndex = idx;
      }
    });

    return minIndex === Infinity ? 999999 : minIndex;
  };

  const sorted = [...documents].sort((a, b) => {
    const groupA = getPositiveGroupIdPath(a.requiredIfGroupId || "");
    const groupB = getPositiveGroupIdPath(b.requiredIfGroupId || "");

    const idxA = getDocGroupIndex(groupA);
    const idxB = getDocGroupIndex(groupB);

    if (idxA !== idxB) {
      return idxA - idxB;
    }

    return documents.indexOf(a) - documents.indexOf(b);
  });

  return sorted;
};

const SortableItem = ({
  id,
  text,
  description,
  isMandatory,
  groupId,
  requiredIfGroupId,
  templateId,
  templates,
  reqOptions,
  onRemove,
  onToggleMandatory,
  onEdit,
  type = "document",
  category,
  title,
  disableDrag = false,
  isHeader = false,
  isWrittenDoc = false,
  isAttachedDoc = false,
  isEditable = true,
  isRemovable,
  isCollapsed = false,
  onToggleCollapse,
}: {
  id: string;
  text: string;
  description?: string;
  isMandatory: boolean;
  groupId?: string;
  requiredIfGroupId?: string;
  templateId?: string;
  templates?: any[];
  reqOptions?: { value: string; label: string; parent?: string }[];
  onRemove: () => void;
  onToggleMandatory: () => void;
  onEdit: (
    newText: string,
    newDescription: string,
    newGroupId?: string,
    newRequiredIfGroupId?: string,
    newTemplateId?: string,
    newIsHeader?: boolean,
    newIsWrittenDoc?: boolean,
    newIsAttachedDoc?: boolean,
  ) => void;
  type?: "requirement" | "document";
  category?: string;
  title?: string;
  key?: React.Key;
  disableDrag?: boolean;
  isHeader?: boolean;
  isWrittenDoc?: boolean;
  isAttachedDoc?: boolean;
  isEditable?: boolean;
  isRemovable?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}) => {
  const actualIsRemovable = isRemovable !== undefined ? isRemovable : isEditable;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: id || "unknown" });

  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(text);
  const [editDescription, setEditDescription] = useState(description || "");
  const [editGroupId, setEditGroupId] = useState(groupId || "");
  const [editRequiredIfGroupId, setEditRequiredIfGroupId] = useState(
    requiredIfGroupId || "",
  );
  const [editTemplateId, setEditTemplateId] = useState(templateId || "");
  const [editIsHeader, setEditIsHeader] = useState(isHeader || false);
  const [editIsWrittenDoc, setEditIsWrittenDoc] = useState(isWrittenDoc || false);
  const [editIsAttachedDoc, setEditIsAttachedDoc] = useState(isAttachedDoc || false);

  useEffect(() => {
    setEditText(text);
    setEditDescription(description || "");
    setEditGroupId(groupId || "");
    setEditRequiredIfGroupId(requiredIfGroupId || "");
    setEditTemplateId(templateId || "");
    setEditIsHeader(isHeader || false);
    setEditIsWrittenDoc(isWrittenDoc || false);
    setEditIsAttachedDoc(isAttachedDoc || false);
  }, [isEditing, text, description, groupId, requiredIfGroupId, templateId, isHeader, isWrittenDoc, isAttachedDoc]);

  if (!id) return null;

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 10 : 0,
    opacity: isDragging ? 0.5 : 1,
  };

  const handleSave = () => {
    onEdit(
      editText,
      editDescription,
      editGroupId || undefined,
      editRequiredIfGroupId || undefined,
      editTemplateId || undefined,
      editIsHeader,
      editIsWrittenDoc,
      editIsAttachedDoc,
    );
    setIsEditing(false);
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex flex-col gap-2 p-3 rounded-xl border transition-colors",
        isHeader
          ? "bg-neutral-100/40 dark:bg-neutral-900/30 border-neutral-200/50 dark:border-neutral-800/50 border-l-4 border-l-blue-500"
          : "bg-neutral-50 dark:bg-neutral-800/50 border-neutral-100 dark:border-neutral-800"
      )}
    >
      <div className="flex items-center gap-3">
        {isHeader && onToggleCollapse && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse();
            }}
            className="p-1 hover:bg-neutral-200/80 dark:hover:bg-neutral-800/80 rounded text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200 transition-colors shrink-0 flex items-center justify-center"
            title={isCollapsed ? "펼치기" : "접기"}
          >
            {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
          </button>
        )}
        {!disableDrag ? (
          <div
            {...attributes}
            {...listeners}
            className="cursor-grab active:cursor-grabbing text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
          >
            <GripVertical size={16} />
          </div>
        ) : (
          !isHeader && <div className="w-4" />
        )}
        <div className="flex-1 min-w-0">
          {isEditing ? (
            <div className="space-y-2">
              <MarkdownInput
                value={editText}
                onChange={(val) => setEditText(val)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    handleSave();
                  }
                }}
                className="w-full bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-600 rounded-lg focus-within:ring-2 focus-within:ring-blue-500"
                inputClassName="text-sm px-3 pt-2.5 pb-2 pr-[40px]"
                minHeight="40px"
                onClick={(e) => e.stopPropagation()}
                hideToolbar={true}
              />
              <div className="flex gap-2">
                <MarkdownInput
                  value={editDescription}
                  onChange={(val) => setEditDescription(val)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      handleSave();
                    }
                  }}
                  placeholder="설명 (마우스 호버 시 표시) - 저장은 Enter"
                  className="flex-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-600 rounded-lg focus-within:ring-2 focus-within:ring-blue-500"
                  minHeight="60px"
                  onClick={(e) => e.stopPropagation()}
                  title={title}
                  previewTitle={text}
                  paths={
                    title ? ["설정관리", "요건 및 제출서류", title] : undefined
                  }
                />
                <div className="w-32 space-y-2">
                  <div className="space-y-1">
                    <label className="text-[10px] text-neutral-500 font-bold">
                      택일 ID
                    </label>
                    <input
                      type="text"
                      value={editGroupId}
                      onChange={(e) => {
                        setEditGroupId(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          handleSave();
                        }
                      }}
                      placeholder="택일ID"
                      className="w-full p-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-600 rounded-lg text-[10px] dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-neutral-500 font-bold">
                      요건ID
                    </label>
                    <RequirementGroupSelect
                      value={editRequiredIfGroupId}
                      onChange={(val) => setEditRequiredIfGroupId(val)}
                      options={reqOptions || []}
                      onEnter={handleSave}
                      placeholder="상위조건(&은 AND, @는 OR, -는 제외)"
                    />
                  </div>
                  <div
                    className="space-y-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label className="text-[10px] text-neutral-500 font-bold">
                      서식 파일 연동
                    </label>
                    <SearchableSelect
                      options={[
                        { value: "", label: "서식 없음" },
                        ...(templates
                          ?.filter(
                            (t) => t.category === category || !t.category,
                          )
                          .map((t) => ({ value: t.id, label: t.name })) || []),
                      ]}
                      value={editTemplateId}
                      onEnter={handleSave}
                      onChange={(val) => {
                        setEditTemplateId(val);
                        if (val && templates) {
                          const template = templates.find((t) => t.id === val);
                          if (template) setEditText(template.name);
                        }
                      }}
                      placeholder="서식 검색 또는 선택"
                      inputClassName="w-full p-1.5 pr-8 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-600 rounded-lg text-[10px] focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>
              <div
                className="flex flex-wrap gap-2 mt-1"
                onClick={(e) => e.stopPropagation()}
              >
                <label
                  className={cn(
                    "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                    editIsHeader
                      ? "bg-blue-50/70 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                      : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  )}
                >
                  <input
                    type="checkbox"
                    checked={editIsHeader}
                    onChange={(e) => setEditIsHeader(e.target.checked)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setEditIsHeader(!editIsHeader);
                      }
                    }}
                    className="rounded border-neutral-300 dark:border-neutral-700 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                  />
                  <span>구분 제목</span>
                </label>
                <label
                  className={cn(
                    "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                    editIsWrittenDoc
                      ? "bg-teal-50/70 dark:bg-teal-950/30 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800"
                      : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  )}
                >
                  <input
                    type="checkbox"
                    checked={editIsWrittenDoc}
                    onChange={(e) => setEditIsWrittenDoc(e.target.checked)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setEditIsWrittenDoc(!editIsWrittenDoc);
                      }
                    }}
                    className="rounded border-neutral-300 dark:border-neutral-700 text-teal-600 focus:ring-teal-500 w-3.5 h-3.5"
                  />
                  <span>작성서류</span>
                </label>
                <label
                  className={cn(
                    "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                    editIsAttachedDoc
                      ? "bg-amber-50/70 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                      : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  )}
                >
                  <input
                    type="checkbox"
                    checked={editIsAttachedDoc}
                    onChange={(e) => setEditIsAttachedDoc(e.target.checked)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setEditIsAttachedDoc(!editIsAttachedDoc);
                      }
                    }}
                    className="rounded border-neutral-300 dark:border-neutral-700 text-amber-600 focus:ring-amber-500 w-3.5 h-3.5"
                  />
                  <span>첨부서류</span>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsEditing(false);
                  }}
                  className="text-[10px] text-neutral-500 hover:text-neutral-700"
                >
                  취소
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSave();
                  }}
                  className="text-[10px] text-blue-600 font-bold hover:text-blue-700"
                >
                  저장
                </button>
              </div>
            </div>
          ) : (
            <div
              onClick={() => { if (isEditable) setIsEditing(true); }}
              className={cn("group flex-1 min-w-0 w-full mb-1", isEditable ? "cursor-pointer" : "cursor-default")}
            >
              <div className="flex flex-col items-start gap-2 min-w-0 w-full">
                <div
                  className="text-sm dark:text-white group-hover:text-blue-600 dark:hover:text-blue-400 mt-1 min-w-0 w-full prose prose-sm dark:prose-invert max-w-none line-clamp-2 prose-p:my-0 prose-headings:my-0 prose-ul:my-0 prose-ol:my-0 prose-li:my-0 leading-snug cursor-pointer"
                  title={stripMarkdown(text)}
                >
                  {isHeader ? (
                    <span className="flex items-center gap-2 font-bold text-neutral-800 dark:text-neutral-100 text-xs tracking-tight">
                      <span className="w-1.5 h-3.5 bg-blue-500 dark:bg-blue-600 rounded-sm inline-block shrink-0" />
                      <span>{text}</span>
                    </span>
                  ) : templateId ? (
                    <span>{text}</span>
                  ) : (
                    <Markdown
                      remarkPlugins={[
                        [remarkGfm, { singleTilde: false }],
                        remarkBreaks,
                      ]}
                      components={{
                        a: ({ node, ...props }) => (
                          <span
                            className="text-gray-500 dark:text-gray-400 font-bold no-underline pointer-events-none"
                            {...props}
                          />
                        ),
                      }}
                    >
                      {escapeMarkdownLists(text)}
                    </Markdown>
                  )}
                </div>
                <div className="flex flex-wrap gap-1 shrink-0 max-w-full">
                  {requiredIfGroupId && (
                    <span className="text-[9px] bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded font-bold break-all whitespace-normal">
                      요건: {requiredIfGroupId}
                    </span>
                  )}
                  {groupId && (
                    <span
                      className={cn(
                        "text-[9px] px-1.5 py-0.5 rounded font-bold break-all whitespace-normal",
                        groupId.startsWith("+")
                          ? "bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400"
                          : "bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400",
                      )}
                    >
                      {groupId.startsWith("+")
                        ? `모두 충족: ${groupId.substring(1)}`
                        : `택일: ${groupId}`}
                    </span>
                  )}
                  {isWrittenDoc && (
                    <span className="text-[9px] bg-teal-100 dark:bg-teal-900/40 text-teal-600 dark:text-teal-400 px-1.5 py-0.5 rounded font-bold break-all whitespace-normal">
                      작성서류
                    </span>
                  )}
                  {isAttachedDoc && (
                    <span className="text-[9px] bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded font-bold break-all whitespace-normal">
                      첨부서류
                    </span>
                  )}
                  {templateId &&
                    (() => {
                      const template = templates?.find(
                        (t) => t.id === templateId,
                      );
                      return (
                        <span
                          title={template?.name || "연동된 서식"}
                          className="text-[9px] bg-emerald-100 dark:bg-emerald-900/40 text-emerald-500 dark:text-emerald-400 px-1.5 py-0.5 rounded font-bold flex items-center gap-1 max-w-[120px]"
                        >
                          <Download size={8} className="shrink-0" />
                          <span className="truncate">
                            {template?.name || "서식 연동됨"}
                          </span>
                        </span>
                      );
                    })()}
                </div>
              </div>
              {description && (
                <div
                  className="text-[11px] text-neutral-400 dark:text-neutral-500 line-clamp-2 leading-relaxed cursor-help mt-1.5 break-all"
                  title={stripMarkdown(description)}
                >
                  {stripMarkdown(description)}
                </div>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (isEditable) onToggleMandatory();
          }}
          className={cn(
            "text-[10px] px-2 py-0.5 rounded-full font-bold transition-colors shrink-0",
            !isEditable && "opacity-50",
            isMandatory
              ? "bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400"
              : "bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400",
          )}
        >
          {isMandatory ? "필수" : "선택"}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (actualIsRemovable) onRemove();
          }}
          className={cn("p-1.5 text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors shrink-0", !actualIsRemovable && "opacity-50")}
        >
          <X size={14} />
        </button>
      </div>
    </li>
  );
};

const SortableChecklistItem = ({
  checklist,
  handleOpenChecklistModal,
  visaTypes,
  setDeleteChecklistConfirmId,
}: any) => {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: checklist?.id || "unknown" });
  const style = { transform: CSS.Transform.toString(transform), transition };

  if (!checklist) return null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center justify-between p-4 bg-white dark:bg-neutral-800 rounded-xl border border-neutral-100 dark:border-neutral-700 shadow-sm hover:border-blue-300 transition-colors"
    >
      <div
        {...attributes}
        {...listeners}
        className="cursor-grab active:cursor-grabbing text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 mr-2"
      >
        <GripVertical size={16} />
      </div>
      <div
        className="flex-1 min-w-0 mr-4 cursor-pointer"
        onClick={() => handleOpenChecklistModal(checklist)}
      >
        <div className="flex items-center gap-2">
          <h4 className="font-bold text-md dark:text-white">
            {checklist.visaCode}
          </h4>
          {(() => {
            const selectedVisa = visaTypes.find(
              (v) => v.code === checklist.visaCode,
            );
            return selectedVisa ? (
              <span
                className={cn(
                  "text-[10px] font-bold px-2 py-0.5 rounded-full",
                  selectedVisa.stayType === "short"
                    ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                    : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                )}
              >
                {selectedVisa.stayType === "short" ? "단기" : "장기"}
              </span>
            ) : null;
          })()}
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
          {stripMarkdown(
            visaTypes.find((v) => v.code === checklist.visaCode)?.description ||
              "",
          )}
        </p>
      </div>
      <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={() => handleOpenChecklistModal(checklist)}
          className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg text-neutral-500 dark:text-neutral-300"
        >
          <Edit2 size={16} />
        </button>
        <button
          onClick={() => setDeleteChecklistConfirmId(checklist.id)}
          className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg text-red-500"
        >
          <Trash2 size={16} />
        </button>
      </div>
    </div>
  );
};

const SortableTemplateItem = ({
  template,
  handleOpenTemplateModal,
  setDeleteTemplateConfirmId,
  downloadTemplate,
  onOpenCoordinateEditor,
  hasStaffPdf,
  onToast,
}: any) => {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: template.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: transform ? 999 : undefined,
  };

  const registryEntry = pdfTemplateRegistry.find(
    (entry) =>
      (template.templateKey && entry.templateKey === template.templateKey) ||
      (template.id && entry.templateKey === template.id) ||
      (template.fileName && entry.pdfPath.toLowerCase().endsWith("/" + template.fileName.toLowerCase().trim()))
  );

  const effectiveKey = template.templateKey || registryEntry?.templateKey || template.id;
  const pdfFile =
    template.files?.find((f: any) => f.fileCategory === "write_pdf") ||
    template.files?.find((f: any) => f.fileCategory === "pdf");
  const pdfPath = registryEntry?.pdfPath || template.fileName || `${effectiveKey}.pdf`;
  const autoFillStatus = getTemplateAutoFillStatus(template, {
    isCanonical: !!registryEntry,
    hasStaffPdf: !!hasStaffPdf,
  });

  const handleOpenCoords = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (autoFillStatus === "needs_pdf") {
      onToast?.("PDF를 올려주세요", "error");
      return;
    }
    onOpenCoordinateEditor({
      templateKey: effectiveKey,
      displayName: template.name || registryEntry?.displayName || "서식",
      templateName: template.name || registryEntry?.displayName || "서식",
      category: template.category || registryEntry?.category || "출입국(VISA)",
      pdfPath: pdfPath,
      pageCount: registryEntry?.pageCount || 1,
      fields: registryEntry?.mapping?.fields || [],
      mapping: registryEntry?.mapping || {
        templateKey: effectiveKey,
        templateName: template.name || "서식",
        version: "v1.0",
        fields: [],
      },
      files: template.files || [],
      id: template.id,
      templateId: template.id,
      fileName: pdfFile?.fileName || template.fileName,
      fileData: pdfFile?.fileData || template.fileData,
      driveFileId: pdfFile?.driveFileId || template.driveFileId,
      driveFolderId: pdfFile?.driveFolderId || template.driveFolderId,
    });
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="group flex flex-col p-6 bg-neutral-50 dark:bg-neutral-800 rounded-3xl border border-neutral-100 dark:border-neutral-700 hover:border-blue-200 dark:hover:border-blue-900 transition-colors relative"
    >
      <div className="relative z-10 flex items-start justify-between mb-4">
        <div className="flex items-center gap-2">
          <div
            {...attributes}
            {...listeners}
            className="cursor-grab active:cursor-grabbing text-neutral-300 dark:text-neutral-600 group-hover:text-blue-500 transition-colors p-1 -ml-1"
          >
            <GripVertical size={20} />
          </div>
          <div className="p-3 bg-white dark:bg-neutral-900 rounded-2xl shadow-sm pointer-events-none">
            <FileText size={24} className="text-blue-600 dark:text-blue-400" />
          </div>
        </div>
        <div className="flex items-center gap-1 relative z-20">
          <button
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              handleOpenTemplateModal(template);
            }}
            className="w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-blue-600 hover:bg-white dark:hover:bg-neutral-700 rounded-lg transition-all duration-150"
            title="서식 수정"
            aria-label="서식 수정"
          >
            <Edit2 size={16} />
          </button>

          <button
            onClick={handleOpenCoords}
            className="w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-blue-600 hover:bg-white dark:hover:bg-neutral-700 rounded-lg transition-all duration-150"
            title="좌표 편집"
            aria-label="좌표 편집"
          >
            <Sliders size={16} />
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setDeleteTemplateConfirmId(template.id);
            }}
            className="w-9 h-9 flex items-center justify-center text-neutral-400 hover:text-red-600 hover:bg-white dark:hover:bg-neutral-700 rounded-lg transition-all duration-150"
            title="서식 삭제"
            aria-label="서식 삭제"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      <h4 className="font-bold dark:text-white mb-1 relative z-10">
        {template.name}
      </h4>
      <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-2 truncate relative z-10">
        {template.fileName}
      </p>

      {/* Linked Task & Default Template Badges */}
      {(template.linkedTaskContent || template.isDefault) && (
        <div className="flex flex-wrap items-center gap-1.5 mb-2.5 relative z-10">
          {template.linkedTaskContent && (
            <span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 text-[11px] font-semibold rounded-md border border-blue-200/60 dark:border-blue-800/40">
              연동: {template.linkedTaskContent}
            </span>
          )}
          {template.isDefault && (
            <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[11px] font-bold rounded-md border border-amber-200/60 dark:border-amber-800/40 flex items-center gap-1">
              <Star size={11} className="fill-amber-500 text-amber-500" />
              기본 서식
            </span>
          )}
        </div>
      )}
      
      {/* File status indicators */}
      <div className="mb-4 relative z-10 flex flex-col gap-1 text-[11px] text-neutral-400 dark:text-neutral-500 border-t border-neutral-100 dark:border-neutral-700/50 pt-2 font-mono">
        <div className="flex justify-between items-center">
          <span>제공 서식:</span>
          <div className="flex gap-1.5 font-sans">
            {template.files?.some((f: any) => f.fileCategory === "pdf") && (
              <span className="px-1 py-0.5 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 rounded text-[9px] font-bold">PDF</span>
            )}
            {template.files?.some((f: any) => f.fileCategory === "hwp") && (
              <span className="px-1 py-0.5 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded text-[9px] font-bold">HWP</span>
            )}
            {template.files?.some((f: any) => f.fileCategory === "word") && (
              <span className="px-1 py-0.5 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 rounded text-[9px] font-bold">Word</span>
            )}
            {(!template.files || !template.files.some((f: any) => ["pdf", "hwp", "word"].includes(f.fileCategory))) && (
              <span>없음</span>
            )}
          </div>
        </div>
        <div className="flex justify-between items-center mt-0.5">
          <span>작성용 PDF:</span>
          {template.files?.some((f: any) => f.fileCategory === "write_pdf") ? (
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">있음</span>
          ) : (
            <span className="text-neutral-400 dark:text-neutral-500">기본/일반 PDF</span>
          )}
        </div>
      </div>

      {template.needsCoordinateReview && (
        <div className="mb-3 relative z-10 px-3 py-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl text-[11px] font-semibold text-amber-800 dark:text-amber-200">
          서식이 교체되었습니다. 좌표를 확인해주세요
        </div>
      )}

      {autoFillStatus === "needs_pdf" && (
        <div className="mb-3 relative z-10 px-3 py-2 bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
          PDF를 올려주세요
        </div>
      )}

      {autoFillStatus === "needs_coords" && !template.needsCoordinateReview && (
        <div className="mb-3 relative z-10 px-3 py-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl text-[11px] font-semibold text-amber-800 dark:text-amber-200">
          좌표 설정 필요
        </div>
      )}

      <div className="mt-auto relative z-10 flex flex-col gap-2 w-full">
        {(() => {
          const sortedTemplateFiles = (template.files || [])
            .filter((f: any) => f.fileCategory !== "write_pdf")
            .sort((a: any, b: any) => {
              const order = { pdf: 1, hwp: 2, word: 3 };
              return (
                (order[a.fileCategory as keyof typeof order] || 99) -
                (order[b.fileCategory as keyof typeof order] || 99)
              );
            });
          if (sortedTemplateFiles.length === 0) {
            return (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  downloadTemplate(template);
                }}
                title="다운로드"
                aria-label="다운로드"
                className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
              >
                <Download size={20} />
              </button>
            );
          }
          const previewItems = sortedTemplateFiles.map((f: any) => ({
            driveFileId: f.driveFileId || template.driveFileId,
            url: f.fileData,
            name: f.fileName || template.fileName || template.name,
            mimeType: f.mimeType || template.mimeType,
            downloadOnly: f.useFor === "download",
            allowDownload: f.useFor !== "preview",
          }));
          return (
            <div className="flex gap-2 w-full">
              {sortedTemplateFiles.map((file: any, index: number) => {
                let label = "다운로드";
                let iconColor = "text-neutral-500";
                if (file.fileCategory === "pdf") {
                  label = "PDF";
                  iconColor = "text-red-500";
                } else if (file.fileCategory === "hwp") {
                  label = "HWP";
                  iconColor = "text-blue-500";
                } else if (file.fileCategory === "word") {
                  label = "Word";
                  iconColor = "text-blue-600";
                }

                return (
                  <button
                    key={index}
                    onClick={(e) => {
                      e.stopPropagation();
                      const validEntries = previewItems
                        .map((item, idx) => ({ item, idx }))
                        .filter(({ item }) => item.driveFileId || item.url);
                      const targetPos = validEntries.findIndex(({ idx }) => idx === index);
                      openDocumentListPreview(
                        validEntries.map(({ item }) => item),
                        targetPos >= 0 ? targetPos : 0
                      );
                    }}
                    className="flex-1 flex flex-col items-center justify-center gap-1 py-2 bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 text-xs font-bold rounded-xl border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
                    title={`${label} 다운로드`}
                  >
                    <FileText size={16} className={iconColor} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          );
        })()}
      </div>
    </div>
  );
};

const SortableTaskContentItem = ({
  taskContent,
  category,
  taskChecklists,
  expanded,
  toggleSection,
  handleOpenChecklistModal,
  visaTypes,
  taskChecklistOrder,
  handleDragEndChecklist,
  setDeleteChecklistConfirmId,
  sensors,
}: any) => {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: taskContent || "unknown" });
  const style = { transform: CSS.Transform.toString(transform), transition };

  if (!taskContent) return null;

  const checklists = taskChecklists.filter(
    (c) =>
      (c.visaCode?.split("-")[0]?.trim() || "기타") === category &&
      c.taskContent === taskContent,
  );
  const sortedChecklists = (taskChecklistOrder[taskContent] || [])
    .map((id) => checklists.find((c) => c.id === id))
    .filter(Boolean)
    .concat(
      checklists.filter(
        (c) => !(taskChecklistOrder[taskContent] || []).includes(c.id),
      ),
    );

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="border border-neutral-100 dark:border-neutral-800 rounded-xl overflow-hidden bg-white dark:bg-neutral-900"
    >
      <div className="flex items-center">
        <div
          {...attributes}
          {...listeners}
          className="p-3 cursor-grab active:cursor-grabbing text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
        >
          <GripVertical size={16} />
        </div>
        <button
          onClick={toggleSection}
          className="flex-1 flex items-center justify-between p-3 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left"
        >
          <h5 className="font-bold text-md dark:text-white">{taskContent}</h5>
          <div className="flex items-center gap-3">
            {(() => {
              let max = 0;
              sortedChecklists.forEach((c: any) => {
                const dt = new Date(c.updatedAt || c.createdAt || 0).getTime();
                if (dt > max) max = dt;
              });
              if (max === 0) return null;
              const d = new Date(max);
              const formatted = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
              return <span className="text-[10px] text-neutral-400 font-normal">{formatted}</span>;
            })()}
            {expanded ? <ChevronUp size={16} className="text-neutral-500" /> : <ChevronDown size={16} className="text-neutral-500" />}
          </div>
        </button>
      </div>
      {expanded && (
        <div className="p-3 space-y-2 border-t border-neutral-100 dark:border-neutral-800">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={(event) => handleDragEndChecklist(event, taskContent)}
          >
            <SortableContext
              items={sortedChecklists.map((c) => c.id)}
              strategy={verticalListSortingStrategy}
            >
              {sortedChecklists.map((checklist) => (
                <SortableChecklistItem
                  key={checklist.id}
                  checklist={checklist}
                  handleOpenChecklistModal={handleOpenChecklistModal}
                  visaTypes={visaTypes}
                  setDeleteChecklistConfirmId={setDeleteChecklistConfirmId}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}
    </div>
  );
};

const SortableVisaTaskContentItem = ({
  item,
  onEdit,
  onDelete,
}: {
  item: VisaTaskContent;
  onEdit: (item?: VisaTaskContent) => void;
  onDelete: (id: string) => void;
  key?: string;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: item.id });
  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-3 p-3 bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-800 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors group"
    >
      <div
        {...attributes}
        {...listeners}
        className="cursor-grab active:cursor-grabbing text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
      >
        <GripVertical size={16} />
      </div>
      <div className="flex-1 min-w-0 flex items-center gap-2">
        <p className="text-sm font-medium dark:text-white truncate">
          {item.content}
        </p>
        {(item.defaultTemplateName || item.defaultTemplateId) && (
          <span className="px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-md border border-amber-200/80 dark:border-amber-800/60 flex items-center gap-1 shrink-0">
            <Star size={10} className="fill-amber-500 text-amber-500" />
            기본 서식: {item.defaultTemplateName || item.defaultTemplateId}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <button
          onClick={() => onEdit(item)}
          className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors"
        >
          <Edit2 size={14} />
        </button>
        <button
          onClick={() => onDelete(item.id)}
          className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
};

export default function AdminSettings({ profile, initialTab }: AdminSettingsProps) {
  const {
    allUsers: users,
    visaTypes,
    setVisaTypes,
    reloadVisaTypes,
    nationalities,
    setNationalities,
    reloadNationalities,
    visaTaskContents: contextVisaTaskContents,
    taskChecklists,
    reloadTaskChecklists,
    templates,
    reloadTemplates,
    setTemplates,
    categoryTaskOrder: contextCategoryTaskOrder,
    taskChecklistOrder: contextTaskChecklistOrder,
    badgeDescriptions,
  } = useData();

  const [visaTaskContents, setVisaTaskContents] = useState<VisaTaskContent[]>(
    [],
  );
  const [categoryTaskOrder, setCategoryTaskOrder] = useState<
    Record<string, string[]>
  >({});
  const [taskChecklistOrder, setTaskChecklistOrder] = useState<
    Record<string, string[]>
  >({});
  const [templateOrder, setTemplateOrder] = useState<Record<string, string[]>>(
    {},
  );
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [selectedDescriptionModal, setSelectedDescriptionModal] = useState<{
    title: string;
    content: string;
  } | null>(null);
  const [editorTemplateEntry, setEditorTemplateEntry] = useState<any | null>(null);
  const [staffPdfTemplateIds, setStaffPdfTemplateIds] = useState<Set<string>>(new Set());
  const [staffPdfPresenceVersion, setStaffPdfPresenceVersion] = useState(0);

  useEffect(() => {
    if (contextVisaTaskContents)
      setVisaTaskContents(
        [...contextVisaTaskContents].sort(
          (a, b) => (a.order || 0) - (b.order || 0),
        ),
      );
  }, [contextVisaTaskContents]);

  useEffect(() => {
    const fetchGni = async () => {
      try {
        const docSnap = await getDoc(doc(db, "settings", "gniSetting"));
        if (docSnap.exists()) {
          setGniSetting(docSnap.data() as GniSetting);
        }
      } catch (e) {
        // ignore
      }
    };
    fetchGni();
  }, []);

  useEffect(() => {
    if (contextCategoryTaskOrder)
      setCategoryTaskOrder(contextCategoryTaskOrder);
  }, [contextCategoryTaskOrder]);

  useEffect(() => {
    if (contextTaskChecklistOrder)
      setTaskChecklistOrder(contextTaskChecklistOrder);
  }, [contextTaskChecklistOrder]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [staffStampRecord, setStaffStampRecord] =
    useState<StaffStampRecord | null>(null);
  const [isLoadingStaffStamp, setIsLoadingStaffStamp] = useState(false);
  const [isSavingStaffStamp, setIsSavingStaffStamp] = useState(false);
  const [staffStampError, setStaffStampError] = useState<string | null>(null);
  const [isDeleteStampConfirmOpen, setIsDeleteStampConfirmOpen] =
    useState(false);
  const staffStampInputRef = useRef<HTMLInputElement | null>(null);
  const [isRoleSettingsModalOpen, setIsRoleSettingsModalOpen] = useState(false);
  const [isMigratingPhotos, setIsMigratingPhotos] = useState(false);
  const [isPhotoMigrationConfirmOpen, setIsPhotoMigrationConfirmOpen] =
    useState(false);
  const [photoMigrationProgress, setPhotoMigrationProgress] = useState("");
  const [photoMigrationResult, setPhotoMigrationResult] =
    useState<ProfilePhotoMigrationResult | null>(null);

  const loadSelectedStaffStamp = async (uid: string) => {
    if (!isStampAdminRole(profile.role) || !uid) {
      setStaffStampRecord(null);
      setStaffStampError(null);
      return;
    }
    setIsLoadingStaffStamp(true);
    setStaffStampError(null);
    try {
      const record = await getStaffStamp(uid);
      setStaffStampRecord(record);
    } catch (err) {
      console.error("Failed to load staff stamp:", err);
      setStaffStampRecord(null);
      setStaffStampError("도장 정보를 불러오지 못했습니다.");
    } finally {
      setIsLoadingStaffStamp(false);
    }
  };

  const handleStaffStampFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selectedUser?.uid || !isStampAdminRole(profile.role)) return;
    setIsSavingStaffStamp(true);
    setStaffStampError(null);
    try {
      const saved = await saveStaffStamp({
        uid: selectedUser.uid,
        file,
        adminProfile: profile,
      });
      setStaffStampRecord(saved);
      setToast({
        message: `${selectedUser.displayName || "직원"}의 도장이 저장되었습니다.`,
        type: "success",
      });
    } catch (err: any) {
      const msg = err?.message || "도장 이미지 저장 중 오류가 발생했습니다.";
      setStaffStampError(msg);
      setToast({ message: msg, type: "error" });
    } finally {
      setIsSavingStaffStamp(false);
    }
  };

  const handleConfirmDeleteStaffStamp = async () => {
    if (!selectedUser?.uid || !isStampAdminRole(profile.role)) return;
    setIsSavingStaffStamp(true);
    setStaffStampError(null);
    try {
      await deleteStaffStamp({
        uid: selectedUser.uid,
        adminProfile: profile,
      });
      setStaffStampRecord(null);
      setIsDeleteStampConfirmOpen(false);
      setToast({
        message: `${selectedUser.displayName || "직원"}의 도장이 삭제되었습니다.`,
        type: "success",
      });
    } catch (err: any) {
      const msg = err?.message || "도장 삭제 중 오류가 발생했습니다.";
      setStaffStampError(msg);
      setToast({ message: msg, type: "error" });
    } finally {
      setIsSavingStaffStamp(false);
    }
  };

  const handleRunProfilePhotoMigration = () => {
    if (isMigratingPhotos) return;
    setIsPhotoMigrationConfirmOpen(true);
  };

  const handleConfirmProfilePhotoMigration = async () => {
    if (isMigratingPhotos) return;
    setIsPhotoMigrationConfirmOpen(false);
    setPhotoMigrationResult(null);
    setPhotoMigrationProgress("업무 파일 목록을 불러오는 중...");
    setIsMigratingPhotos(true);
    try {
      const res = await backfillCustomerProfilePhotos((progress) => {
        setPhotoMigrationProgress(progress.stage);
      });
      setPhotoMigrationResult(res);
    } catch (e: any) {
      setPhotoMigrationResult({
        totalTaskFilesScanned: 0,
        profileFilesFound: 0,
        customersUpdated: 0,
        jobSeekersUpdated: 0,
        errors: [e?.message || "동기화 중 알 수 없는 오류가 발생했습니다."],
      });
    } finally {
      setIsMigratingPhotos(false);
      setPhotoMigrationProgress("");
    }
  };
  const [selectedRoleSetting, setSelectedRoleSetting] = useState<
    "admin" | "manager" | "employee"
  >("employee");
  const [rolePermissions, setRolePermissions] = useState<
    Record<UserRole, RolePermissionSettings>
  >(() => getDefaultRolePermissionsMap());
  const [roleSettingsFormData, setRoleSettingsFormData] =
    useState<RolePermissionSettings>(() =>
      getDefaultRolePermissionSettings("employee"),
    );

  useEffect(() => {
    const fetchRolePermissions = async () => {
      try {
        const docSnap = await getDoc(doc(db, "settings", "rolePermissions"));
        const rawData = docSnap.exists() ? (docSnap.data() || {}) : {};
        const normalizedMap: Record<UserRole, RolePermissionSettings> = {
          admin: normalizeRolePermissionSettings("admin", rawData.admin),
          manager: normalizeRolePermissionSettings("manager", rawData.manager),
          employee: normalizeRolePermissionSettings("employee", rawData.employee),
        };
        setRolePermissions(normalizedMap);
        setRoleSettingsFormData(normalizedMap[selectedRoleSetting]);
      } catch (e) {
        setRoleSettingsFormData((prev) =>
          normalizeRolePermissionSettings(
            selectedRoleSetting,
            rolePermissions[selectedRoleSetting] || prev,
          ),
        );
      }
    };
    fetchRolePermissions();
  }, [selectedRoleSetting, isRoleSettingsModalOpen]);
  const [activeTab, setActiveTab] = useState<
    "users" | "visa" | "templates" | "dashboard" | "backup" | "ocr" | "merge" | "data"
  >(initialTab || "users");
  const [isDataMergeOpen, setIsDataMergeOpen] = useState(false);
  const [isCustomerNameSyncOpen, setIsCustomerNameSyncOpen] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      setIsDataMergeOpen(false);
    }
  }, [initialTab]);

  type ExcelRestoreAction = "create" | "update" | "duplicate_suspect";
  interface ExcelRestoreItem {
    sheet: "Customers" | "Tasks";
    action: ExcelRestoreAction;
    targetId?: string;
    label: string;
    reason?: string;
    payload: Record<string, any>;
  }
  interface ExcelRestorePlan {
    fileName: string;
    customers: ExcelRestoreItem[];
    tasks: ExcelRestoreItem[];
  }
  const [excelRestorePlan, setExcelRestorePlan] = useState<ExcelRestorePlan | null>(null);
  const [isAnalyzingExcelRestore, setIsAnalyzingExcelRestore] = useState(false);
  const [isExecutingExcelRestore, setIsExecutingExcelRestore] = useState(false);
  const [updateDuplicateSuspects, setUpdateDuplicateSuspects] = useState(true);
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);

  const [isVisaModalOpen, setIsVisaModalOpen] = useState(false);
  const [isVisaTaskContentModalOpen, setIsVisaTaskContentModalOpen] =
    useState(false);
  const [visaTaskContentFormData, setVisaTaskContentFormData] = useState({
    content: "",
    defaultTemplateId: "",
  });
  const [selectedVisaTaskContent, setSelectedVisaTaskContent] =
    useState<VisaTaskContent | null>(null);
  const [deleteVisaTaskContentConfirmId, setDeleteVisaTaskContentConfirmId] =
    useState<string | null>(null);
  const [selectedVisa, setSelectedVisa] = useState<VisaType | null>(null);
  const [visaFormData, setVisaFormData] = useState<Partial<VisaType>>({
    code: "",
    category: "",
    name: "",
    stayPeriod: "",
    activityScope: "",
    applicablePersons: "",
    description: "",
    stayType: "long",
    parentCode: "",
    checklistFallbackBlockedTaskContents: [],
  });
  const [visaParentExplicitlyEdited, setVisaParentExplicitlyEdited] =
    useState(false);
  const [visaModalConflictConfirmed, setVisaModalConflictConfirmed] =
    useState(false);

  const [gniSetting, setGniSetting] = useState<Partial<GniSetting>>({
    amount: 0,
    startDate: "",
    endDate: "",
  });
  const [isSavingGni, setIsSavingGni] = useState(false);

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteVisaConfirmId, setDeleteVisaConfirmId] = useState<string | null>(
    null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [saveConfirm, setSaveConfirm] = useState(false);
  const [saveVisaConfirm, setSaveVisaConfirm] = useState(false);

  const [isClearingData, setIsClearingData] = useState(false);
  const [isClearDataConfirmOpen, setIsClearDataConfirmOpen] = useState(false);
  const [clearDataAlertMessage, setClearDataAlertMessage] = useState<
    string | null
  >(null);

  const [isNationalityModalOpen, setIsNationalityModalOpen] = useState(false);
  const [selectedNationality, setSelectedNationality] =
    useState<Nationality | null>(null);
  const [nationalityFormData, setNationalityFormData] = useState<
    Partial<Nationality>
  >({ name: "" });
  const [deleteNationalityConfirmId, setDeleteNationalityConfirmId] = useState<
    string | null
  >(null);
  const [saveNationalityConfirm, setSaveNationalityConfirm] = useState(false);

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error" | "info";
  } | null>(null);

  // Import State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importTarget, setImportTarget] = useState<
    "visaTypes" | "visaTaskContents" | "taskChecklists" | "nationalities" | null
  >(null);
  const [importData, setImportData] = useState<any[]>([]);
  const [importColumns, setImportColumns] = useState<string[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({
    code: "",
    category: "",
    name: "",
    stayPeriod: "",
    description: "",
    stayType: "",
    mrzCode: "",
  });
  const [importMode, setImportMode] = useState<"append" | "overwrite">(
    "append",
  );
  const [visaImportMode, setVisaImportMode] =
    useState<VisaImportMode>("safe_merge");
  const [visaImportPreview, setVisaImportPreview] =
    useState<VisaImportPreviewResult | null>(null);
  const [visaPreviewFilter, setVisaPreviewFilter] = useState<
    "all" | "new" | "update" | "unchanged" | "issues" | "warnings"
  >("all");
  const [visaImportConflictConfirmed, setVisaImportConflictConfirmed] =
    useState(false);
  const [visaImportResult, setVisaImportResult] = useState<{
    mode: VisaImportMode;
    newSaved: number;
    updatedSaved: number;
    unchangedSkipped: number;
    keptExistingCount: number;
    failedRows: { rowNumber: number; code: string; error: string }[];
  } | null>(null);
  const [visaRefreshState, setVisaRefreshState] = useState<
    "idle" | "loading" | "success" | "failed"
  >("idle");
  const [visaRefreshError, setVisaRefreshError] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importStep, setImportStep] = useState<"map" | "preview" | "result">("map");
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [previewFilter, setPreviewFilter] = useState<"all" | "ready" | "ready_duplicate" | "ready_without_mrz" | "skip_duplicate" | "blocking_error">("all");
  const [importSummary, setImportSummary] = useState<{
    totalRows: number;
    validRows: number;
    readyDuplicateRows: number;
    readyWithoutMrzRows: number;
    invalidRows: number;
    duplicateRows: number;
    importedRows: number;
    skippedRows: number;
  } | null>(null);
  const [importResult, setImportResult] = useState<{
    importedWithMrz: number;
    importedWithoutMrz: number;
    updated: number;
    duplicateSkipped: number;
    invalidSkipped: number;
    failures: { rowNumber: number; error: string }[];
    totalCompleted: number;
    manualCorrectionRows: number[];
    importedNormal?: number;
    importedDuplicate?: number;
    duplicateCandidateRows?: {
      rowNumber: number;
      name: string;
      englishName: string;
      mrzCode: string;
      dupType: string;
      matchingDb: string[];
    }[];
  } | null>(null);
  const [isDeletingVisaData, setIsDeletingVisaData] = useState(false);
  const [deleteVisaDataConfirm, setDeleteVisaDataConfirm] = useState(false);

  // Task Checklist State
  const [isChecklistModalOpen, setIsChecklistModalOpen] = useState(false);
  const [collapsedReqHeaders, setCollapsedReqHeaders] = useState<Set<string>>(new Set());
  const [collapsedDocHeaders, setCollapsedDocHeaders] = useState<Set<string>>(new Set());
  const [collapsedDocGroups, setCollapsedDocGroups] = useState<Set<string>>(new Set());
  const [isChecklistFullscreen, setIsChecklistFullscreen] = useState(false);
  const [selectedChecklist, setSelectedChecklist] =
    useState<TaskChecklist | null>(null);
  const [checklistFilterRequirementId, setChecklistFilterRequirementId] = useState<string>("all");
  const [checklistFormData, setChecklistFormData] = useState<
    Partial<TaskChecklist>
  >({
    taskContent: "",
    visaCode: "",
    requirements: [],
    requiredDocuments: [],
    maxExtensionPeriod: "",
    defaultFee: undefined,
  });
  const [deleteChecklistConfirmId, setDeleteChecklistConfirmId] = useState<
    string | null
  >(null);
  const [deleteAllChecklistsConfirm, setDeleteAllChecklistsConfirm] =
    useState(false);
  const [saveChecklistConfirm, setSaveChecklistConfirm] = useState(false);
  const [restoreChecklistsConfirm, setRestoreChecklistsConfirm] =
    useState(false);
  const [saveChecklistsBackupConfirm, setSaveChecklistsBackupConfirm] =
    useState(false);
  const [isRequirementsExcelImportOpen, setIsRequirementsExcelImportOpen] =
    useState(false);
  const [newRequirement, setNewRequirement] = useState("");
  const [newRequirementDescription, setNewRequirementDescription] =
    useState("");
  const [newRequirementMandatory, setNewRequirementMandatory] = useState(true);
  const [newRequirementTemplateId, setNewRequirementTemplateId] = useState("");
  const [newRequirementGroupId, setNewRequirementGroupId] = useState("");
  const [newRequirementRequiredIfGroupId, setNewRequirementRequiredIfGroupId] =
    useState("");
  const [newRequirementIsHeader, setNewRequirementIsHeader] = useState(false);
  const [newRequirementIsWritten, setNewRequirementIsWritten] = useState(false);
  const [newRequirementIsAttached, setNewRequirementIsAttached] = useState(false);
  const [newDocument, setNewDocument] = useState("");
  const [newDocumentDescription, setNewDocumentDescription] = useState("");
  const [newDocumentMandatory, setNewDocumentMandatory] = useState(true);
  const [newDocumentTemplateId, setNewDocumentTemplateId] = useState("");
  const [newDocumentGroupId, setNewDocumentGroupId] = useState("");
  const [newDocumentRequiredIfGroupId, setNewDocumentRequiredIfGroupId] =
    useState("");
  const [newDocumentIsHeader, setNewDocumentIsHeader] = useState(false);
  const [newDocumentIsWritten, setNewDocumentIsWritten] = useState(false);
  const [newDocumentIsAttached, setNewDocumentIsAttached] = useState(false);

  // Points Calculator V2 metadata (loaded from Firestore by AdminPointsCalculatorSettings)
  const [pointsCalculatorsMeta, setPointsCalculatorsMeta] = useState<PointsCalculatorV2[]>([]);
  const [selectedNewHighRiskNationality, setSelectedNewHighRiskNationality] =
    useState("");
  const [
    selectedNewTuberculosisRiskNationality,
    setSelectedNewTuberculosisRiskNationality,
  ] = useState("");
  const [selectedNewApostilleNationality, setSelectedNewApostilleNationality] = useState("");
  const [editingBadgeKey, setEditingBadgeKey] = useState<string | null>(null);
  const [badgeDescriptionText, setBadgeDescriptionText] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState<any | null>(null);
  const [deletedDriveFileIds, setDeletedDriveFileIds] = useState<string[]>([]);
  const [uploadedDriveFileIds, setUploadedDriveFileIds] = useState<string[]>(
    [],
  );
  const [templateFormData, setTemplateFormData] = useState({
    name: "",
    templateKey: "",
    fileName: "",
    fileData: "",
    fileType: "",
    category: "출입국(VISA)",
    linkedTaskContent: "",
    isDefault: false,
    driveFileId: undefined as string | undefined,
    driveFolderId: undefined as string | undefined,
    files: [] as Array<{
      fileName: string;
      fileData: string;
      fileType: string;
      driveFileId?: string;
      driveFolderId?: string;
      useFor?: "preview" | "download" | "download_1" | "download_2" | "both";
      fileCategory?: "pdf" | "hwp" | "word" | "write_pdf";
    }>,
  });
  const [deleteTemplateConfirmId, setDeleteTemplateConfirmId] = useState<
    string | null
  >(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isRefreshingTemplates, setIsRefreshingTemplates] = useState(false);
  const [driveTemplates, setDriveTemplates] = useState<any[]>([]);
  const [isDraggingTemplate, setIsDraggingTemplate] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const uploadAbortControllerRef = useRef<AbortController | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  const [dashboardSettings, setDashboardSettings] = useState<any>({
    companyName: typeof window !== "undefined" ? (localStorage.getItem("cached_company_name") || "NAMU") : "NAMU",
    visaExpiryMonths: 3,
    deadlineDays: 3,
    snsDays: 7,
    hikoreaShortcuts: [
      {
        id: "1",
        title: "전자민원",
        url: "https://www.hikorea.go.kr/cvlappl/CvlapplStep1.pt",
      },
      {
        id: "2",
        title: "방문예약",
        url: "https://www.hikorea.go.kr/resv/ResvIntroR.pt",
      },
    ],
  });
  const [isSavingDashboard, setIsSavingDashboard] = useState(false);

  // HiKorea Shortcut States & Functions
  const [newShortcutTitle, setNewShortcutTitle] = useState("");
  const [newShortcutUrl, setNewShortcutUrl] = useState("");
  const [editingShortcutId, setEditingShortcutId] = useState<string | null>(
    null,
  );
  const [draggedShortcutIndex, setDraggedShortcutIndex] = useState<
    number | null
  >(null);

  const handleAddOrUpdateShortcut = () => {
    if (!newShortcutTitle.trim() || !newShortcutUrl.trim()) {
      setToast({
        message: "제목과 연결 주소(URL)를 모두 입력해주세요.",
        type: "error",
      });
      return;
    }

    let url = newShortcutUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      url = "https://" + url;
    }

    const currentShortcuts = dashboardSettings.hikoreaShortcuts
      ? [...dashboardSettings.hikoreaShortcuts]
      : [];

    if (editingShortcutId) {
      // Edit
      const updated = currentShortcuts.map((s: any) =>
        s.id === editingShortcutId
          ? { ...s, title: newShortcutTitle.trim(), url }
          : s,
      );
      setDashboardSettings((prev: any) => ({
        ...prev,
        hikoreaShortcuts: updated,
      }));
      setEditingShortcutId(null);
      setToast({ message: "바로가기 항목이 수정되었습니다.", type: "success" });
    } else {
      // Add
      const newShortcut = {
        id: Date.now().toString(),
        title: newShortcutTitle.trim(),
        url,
      };
      setDashboardSettings((prev: any) => ({
        ...prev,
        hikoreaShortcuts: [...currentShortcuts, newShortcut],
      }));
      setToast({
        message: "새로운 바로가기 항목이 추가되었습니다.",
        type: "success",
      });
    }

    setNewShortcutTitle("");
    setNewShortcutUrl("");
  };

  const handleEditShortcutClick = (shortcut: {
    id: string;
    title: string;
    url: string;
  }) => {
    setEditingShortcutId(shortcut.id);
    setNewShortcutTitle(shortcut.title);
    setNewShortcutUrl(shortcut.url);
  };

  const handleCancelEditShortcut = () => {
    setEditingShortcutId(null);
    setNewShortcutTitle("");
    setNewShortcutUrl("");
  };

  const handleRemoveShortcut = (id: string) => {
    const updated = (dashboardSettings.hikoreaShortcuts || []).filter(
      (s: any) => s.id !== id,
    );
    setDashboardSettings((prev: any) => ({
      ...prev,
      hikoreaShortcuts: updated,
    }));
    setToast({ message: "바로가기 항목이 삭제되었습니다.", type: "success" });
    if (editingShortcutId === id) {
      handleCancelEditShortcut();
    }
  };

  const handleMoveShortcut = (index: number, direction: "up" | "down") => {
    const shortcuts = dashboardSettings.hikoreaShortcuts
      ? [...dashboardSettings.hikoreaShortcuts]
      : [];
    if (direction === "up" && index > 0) {
      const temp = shortcuts[index];
      shortcuts[index] = shortcuts[index - 1];
      shortcuts[index - 1] = temp;
    } else if (direction === "down" && index < shortcuts.length - 1) {
      const temp = shortcuts[index];
      shortcuts[index] = shortcuts[index + 1];
      shortcuts[index + 1] = temp;
    }
    setDashboardSettings((prev: any) => ({
      ...prev,
      hikoreaShortcuts: shortcuts,
    }));
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedShortcutIndex(index);
    e.dataTransfer.setData("text/plain", index.toString());
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedShortcutIndex === null || draggedShortcutIndex === targetIndex)
      return;

    const shortcuts = dashboardSettings.hikoreaShortcuts
      ? [...dashboardSettings.hikoreaShortcuts]
      : [];
    const draggedItem = shortcuts[draggedShortcutIndex];

    shortcuts.splice(draggedShortcutIndex, 1);
    shortcuts.splice(targetIndex, 0, draggedItem);

    setDashboardSettings((prev: any) => ({
      ...prev,
      hikoreaShortcuts: shortcuts,
    }));
    setDraggedShortcutIndex(null);
  };

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const docSnap = await getDoc(doc(db, "admin_settings", "dashboard"));
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data.companyName) {
            try {
              localStorage.setItem("cached_company_name", data.companyName);
            } catch {}
          }
          setDashboardSettings({
            companyName: data.companyName ?? (typeof window !== "undefined" ? localStorage.getItem("cached_company_name") : null) ?? "NAMU",
            visaExpiryMonths: data.visaExpiryMonths ?? 3,
            deadlineDays: data.deadlineDays ?? 3,
            snsDays: data.snsDays ?? 7,
            hikoreaShortcuts: data.hikoreaShortcuts || [
              {
                id: "1",
                title: "전자민원",
                url: "https://www.hikorea.go.kr/cvlappl/CvlapplStep1.pt",
              },
              {
                id: "2",
                title: "방문예약",
                url: "https://www.hikorea.go.kr/resv/ResvIntroR.pt",
              },
            ],
          });
        }
      } catch (e) {
        // ignore
      }
    };
    fetchDashboard();
  }, []);

  const handleSaveDashboardSettings = async () => {
    setIsSavingDashboard(true);
    try {
      if (dashboardSettings.companyName) {
        try {
          localStorage.setItem("cached_company_name", dashboardSettings.companyName);
        } catch {}
      }
      await setDoc(doc(db, "admin_settings", "dashboard"), dashboardSettings, {
        merge: true,
      });
      setToast({ message: "대시보드 설정이 저장되었습니다.", type: "success" });
    } catch (error) {
      console.error(error);
      setToast({ message: "저장 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsSavingDashboard(false);
    }
  };

  const stripExcelIdFields = (row: Record<string, any>): Record<string, any> => {
    const copy: Record<string, any> = {};
    for (const [key, value] of Object.entries(row || {})) {
      if (key === "__docId" || key === "docId" || key === "id") continue;
      if (value !== undefined) {
        copy[key] = value;
      }
    }
    return copy;
  };

  const handleAdminExcelUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsAnalyzingExcelRestore(true);
      setToast({ message: "엑셀 파일 분석 및 중복 확인 중...", type: "info" });
      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
          const bstr = evt.target?.result;
          const wb = XLSX.read(bstr, { type: "binary" });

          const customersWS = wb.Sheets["Customers"];
          const tasksWS = wb.Sheets["Tasks"];

          const analyzedCustomers: ExcelRestoreItem[] = [];
          const analyzedTasks: ExcelRestoreItem[] = [];

          if (customersWS) {
            const customersData = XLSX.utils.sheet_to_json<Record<string, any>>(customersWS);
            for (const row of customersData) {
              const excelDocId = extractExcelDocId(row);
              const payload = stripExcelIdFields(row);
              const label = String(payload.nameKor || payload.name || excelDocId || "(이름 없음)");

              if (excelDocId) {
                const existingSnap = await getDoc(doc(db, "customers", excelDocId));
                if (existingSnap.exists()) {
                  analyzedCustomers.push({
                    sheet: "Customers",
                    action: "update",
                    targetId: excelDocId,
                    label,
                    reason: "문서 ID 일치",
                    payload,
                  });
                } else {
                  analyzedCustomers.push({
                    sheet: "Customers",
                    action: "create",
                    targetId: excelDocId,
                    label,
                    reason: "신규 문서 ID",
                    payload,
                  });
                }
              } else {
                // Legacy Excel file without doc ID: direct Firestore duplicate check (fail-closed)
                const matched = await lookupExistingCustomerInFirestore({
                  name: payload.name,
                  nameKor: payload.nameKor,
                  registrationNumber: payload.registrationNumber,
                  passportNumber: payload.passportNumber,
                  birthDate: payload.birthDate,
                  contact: payload.contact,
                  email: payload.email,
                });
                if (matched) {
                  analyzedCustomers.push({
                    sheet: "Customers",
                    action: "duplicate_suspect",
                    targetId: matched.id,
                    label,
                    reason: `기존 고객 일치 (${matched.nameKor || matched.name || matched.id})`,
                    payload,
                  });
                } else {
                  analyzedCustomers.push({
                    sheet: "Customers",
                    action: "create",
                    label,
                    payload,
                  });
                }
              }
            }
          }

          if (tasksWS) {
            const tasksData = XLSX.utils.sheet_to_json<Record<string, any>>(tasksWS);
            for (const row of tasksData) {
              const excelDocId = extractExcelDocId(row);
              const payload = stripExcelIdFields(row);
              const label = String(
                payload.serialNumber || payload.customerName || excelDocId || "(업무)"
              );

              if (excelDocId) {
                const existingSnap = await getDoc(doc(db, "tasks", excelDocId));
                if (existingSnap.exists()) {
                  analyzedTasks.push({
                    sheet: "Tasks",
                    action: "update",
                    targetId: excelDocId,
                    label,
                    reason: "문서 ID 일치",
                    payload,
                  });
                } else {
                  analyzedTasks.push({
                    sheet: "Tasks",
                    action: "create",
                    targetId: excelDocId,
                    label,
                    reason: "신규 문서 ID",
                    payload,
                  });
                }
              } else {
                // Legacy Excel file without doc ID: match by serialNumber
                const matchedTask = await lookupTaskBySerialNumberInFirestore(
                  payload.serialNumber
                );
                if (matchedTask) {
                  analyzedTasks.push({
                    sheet: "Tasks",
                    action: "duplicate_suspect",
                    targetId: matchedTask.id,
                    label,
                    reason: `관리번호 일치 (${matchedTask.serialNumber || matchedTask.id})`,
                    payload,
                  });
                } else {
                  analyzedTasks.push({
                    sheet: "Tasks",
                    action: "create",
                    label,
                    payload,
                  });
                }
              }
            }
          }

          if (analyzedCustomers.length === 0 && analyzedTasks.length === 0) {
            setToast({
              message: "복원할 Customers 또는 Tasks 시트 데이터가 없습니다.",
              type: "info",
            });
            return;
          }

          setUpdateDuplicateSuspects(true);
          setExcelRestorePlan({
            fileName: file.name,
            customers: analyzedCustomers,
            tasks: analyzedTasks,
          });
          setToast(null);
        } catch (error: any) {
          console.error("엑셀 파싱/분석 오류:", error);
          setToast({
            message: error?.message || "엑셀 파일 분석 중 오류가 발생했습니다.",
            type: "error",
          });
        } finally {
          setIsAnalyzingExcelRestore(false);
          if (backupFileInputRef.current) backupFileInputRef.current.value = "";
        }
      };
      reader.onerror = () => {
        setIsAnalyzingExcelRestore(false);
        if (backupFileInputRef.current) backupFileInputRef.current.value = "";
        setToast({
          message: "엑셀 파일을 읽는 중 오류가 발생했습니다.",
          type: "error",
        });
      };
      reader.readAsBinaryString(file);
    } catch (error: any) {
      setIsAnalyzingExcelRestore(false);
      console.error("엑셀 업로드 준비 오류:", error);
      setToast({
        message: error?.message || "엑셀 파일을 읽는 중 오류가 발생했습니다.",
        type: "error",
      });
    }
  };

  const executeExcelRestorePlan = async () => {
    if (!excelRestorePlan) return;
    setIsExecutingExcelRestore(true);
    try {
      let createdCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;

      const processItems = async (colName: "customers" | "tasks", items: ExcelRestoreItem[]) => {
        for (const item of items) {
          if (item.action === "update" && item.targetId) {
            await setDoc(doc(db, colName, item.targetId), item.payload, { merge: true });
            updatedCount++;
          } else if (item.action === "duplicate_suspect") {
            if (updateDuplicateSuspects && item.targetId) {
              await setDoc(doc(db, colName, item.targetId), item.payload, { merge: true });
              updatedCount++;
            } else {
              skippedCount++;
            }
          } else if (item.targetId) {
            await setDoc(doc(db, colName, item.targetId), item.payload, { merge: true });
            createdCount++;
          } else {
            await addDoc(collection(db, colName), item.payload);
            createdCount++;
          }
        }
      };

      await processItems("customers", excelRestorePlan.customers);
      await processItems("tasks", excelRestorePlan.tasks);

      setExcelRestorePlan(null);
      setToast({
        message: `엑셀 복원 완료 (추가 ${createdCount}건, 갱신 ${updatedCount}건${skippedCount > 0 ? `, 건너뜀 ${skippedCount}건` : ""})`,
        type: "success",
      });
    } catch (error: any) {
      console.error("엑셀 복원 실행 오류:", error);
      setToast({
        message: `엑셀 복원 중 오류가 발생했습니다: ${error?.message || error}`,
        type: "error",
      });
    } finally {
      setIsExecutingExcelRestore(false);
    }
  };

  const cancelUpload = () => {
    if (uploadAbortControllerRef.current) {
      uploadAbortControllerRef.current.abort();
      uploadAbortControllerRef.current = null;
      setIsUploading(false);
      setUploadProgress(0);
      setToast({ message: "업로드가 취소되었습니다.", type: "info" });
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  // Expanded Sections State
  const [expandedSections, setExpandedSections] = useState<
    Record<string, boolean>
  >({
    immigration: false,
    visaTypes: false,
    checklists: false,
    templates: false,
    dashboardSettingsCard: true,
    hikoreaShortcutsCard: true,
    jobSeekerStatusMapping: true,
    jobSeekerTemplateSetting: true,
    taskStatusesManagement: true,
  });

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  // Form State
  const [formData, setFormData] = useState<Partial<UserProfile>>({
    role: "employee",
    displayName: "",
    email: "",
    contact: "",
    birthDate: "",
    joinDate: "",
    bankName: "",
    accountNumber: "",
    address: "",
    permissions: {
      customers: "read",
      tasks: "read",
      sns: "read",
      tasksViewMode: "own",
      customersViewMode: "own",
      calendarViewMode: "own",
    },
  });

  const [sortConfig, setSortConfig] = useState<{
    key: keyof UserProfile;
    direction: "asc" | "desc";
  } | null>(null);

  const sortedUsers = useMemo(() => {
    if (!sortConfig) return users;
    return [...users].sort((a, b) => {
      const aValue = a[sortConfig.key] || "";
      const bValue = b[sortConfig.key] || "";
      if (aValue < bValue) return sortConfig.direction === "asc" ? -1 : 1;
      if (aValue > bValue) return sortConfig.direction === "asc" ? 1 : -1;
      return 0;
    });
  }, [users, sortConfig]);

  const handleSort = (key: keyof UserProfile) => {
    setSortConfig((prev) => {
      if (prev?.key === key) {
        return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
      }
      return { key, direction: "asc" };
    });
  };

  const loadDriveTemplates = async () => {
    if (profile.role !== "admin") return;
    setIsRefreshingTemplates(true);
    try {
      const data = await fetchTemplatesFromDrive();
      setDriveTemplates(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Error fetching drive templates:", error);
      setToast({
        message: "서식 목록을 불러오는 중 오류가 발생했습니다.",
        type: "error",
      });
    } finally {
      setIsRefreshingTemplates(false);
    }
  };

  useEffect(() => {
    if (activeTab === "templates") {
      loadDriveTemplates();
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "templates") return;
    const ids = (templates || []).map((t: any) => t?.id).filter(Boolean) as string[];
    if (ids.length === 0) return;
    let cancelled = false;
    loadStaffPdfTemplateIdSet(ids, { forceRefresh: staffPdfPresenceVersion > 0 }).then((set) => {
      if (!cancelled) setStaffPdfTemplateIds(set);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, templates, staffPdfPresenceVersion]);

  const allTemplatesList = useMemo(() => {
    const canonicalKeys = [
      "warrant_general",
      "warrant_immigration",
      "agency_confirmation",
      "delegation_contract",
      "residence_provider",
      "integrated_application",
    ];

    const canonicalGroups: Record<string, any[]> = {
      warrant_general: [],
      warrant_immigration: [],
      agency_confirmation: [],
      delegation_contract: [],
      residence_provider: [],
      integrated_application: [],
    };
    const legacyTemplates: any[] = [];

    const resolveToTemplateKey = (docItem: any): string | null => {
      if (docItem.templateKey) {
        const k = docItem.templateKey.trim();
        if (canonicalKeys.includes(k)) return k;
      }
      
      const idLower = (docItem.id || "").toLowerCase().trim();
      if (canonicalKeys.includes(idLower)) return idLower;

      // Helper to extract clean strings and base names
      const getCleanNameAndBase = (nameStr: string) => {
        const trimmed = (nameStr || "").trim();
        const lower = trimmed.toLowerCase();
        const extensions = [".pdf", ".hwp", ".hwpx", ".doc", ".docx"];
        let base = trimmed;
        for (const ext of extensions) {
          if (lower.endsWith(ext)) {
            base = trimmed.slice(0, trimmed.length - ext.length).trim();
            break;
          }
        }
        return {
          original: trimmed,
          base: base,
          cleanBase: base.replace(/\s+/g, "").toLowerCase()
        };
      };

      const getFileNames = (): string[] => {
        const names: string[] = [];
        if (docItem.fileName) names.push(docItem.fileName.toLowerCase().trim());
        if (docItem.name) {
          const lowerName = docItem.name.toLowerCase().trim();
          if (
            lowerName.endsWith(".pdf") ||
            lowerName.endsWith(".hwp") ||
            lowerName.endsWith(".hwpx") ||
            lowerName.endsWith(".doc") ||
            lowerName.endsWith(".docx")
          ) {
            names.push(lowerName);
          }
        }
        if (docItem.files && Array.isArray(docItem.files)) {
          docItem.files.forEach((f: any) => {
            if (f && f.fileName) names.push(f.fileName.toLowerCase().trim());
          });
        }
        return names;
      };

      const fileNames = getFileNames();
      for (const fn of fileNames) {
        if (fn === "warrant.pdf") return "warrant_general";
        if (fn === "warrant_immigration.pdf" || fn === "위임장(출입국).pdf" || fn === "위임장(출입국).hwpx") return "warrant_immigration";
        if (fn === "agency certificate.pdf" || fn === "대행업무수행확인서.pdf" || fn === "대행업무 수행확인서.pdf" || fn === "대행업무 수행확인서.hwp" || fn === "대행업무수행확인서.hwp") return "agency_confirmation";
        if (fn === "mandate.pdf") return "delegation_contract";
        if (fn === "confirmation_of_residence.pdf" || fn === "거주숙소제공확인서.pdf" || fn === "거주·숙소제공확인서.pdf") return "residence_provider";
        if (fn === "application.pdf" || fn === "통합신청서.pdf" || fn === "통합신청서(신고서).pdf" || fn === "통합신청서(신고서).hwp") return "integrated_application";
      }

      const { cleanBase: cleanName } = getCleanNameAndBase(docItem.name || "");
      if (cleanName === "일반위임장" || cleanName === "위임장(일반)") return "warrant_general";
      if (
        cleanName === "출입국민원대행위임장" || 
        cleanName === "출입국위임장" || 
        cleanName === "위임장(출입국)" ||
        cleanName === "출입국민원대행위임장(출입국)"
      ) return "warrant_immigration";
      if (
        cleanName === "대행업무확인서" || 
        cleanName === "대행업무수행확인서" || 
        cleanName === "대행업무수행확인"
      ) return "agency_confirmation";
      if (cleanName === "위임계약서") return "delegation_contract";
      if (
        cleanName === "거주숙소제공확인서" || 
        cleanName === "거주·숙소제공확인서" || 
        cleanName === "거주숙소제공확인" || 
        cleanName === "거주·숙소제공확인"
      ) return "residence_provider";
      if (
        cleanName === "통합신청서" || 
        cleanName === "통합신청서(신고서)"
      ) return "integrated_application";

      return null;
    };

    const extractFilesFromDoc = (docItem: any): any[] => {
      const files: any[] = [];
      if (docItem.files && Array.isArray(docItem.files)) {
        docItem.files.forEach((f) => {
          if (f) files.push(f);
        });
      }
      if (docItem.driveFileId || docItem.fileName || docItem.fileData) {
        const fn = (docItem.fileName || docItem.name || "").trim();
        const fd = docItem.fileData || "";
        const ft = docItem.fileType || "";
        const fid = docItem.driveFileId || docItem.id || "";
        const ffolder = docItem.driveFolderId || "";
        
        if (fn || fid) {
          const fnLower = fn.toLowerCase();
          let fileCategory = docItem.fileCategory;
          if (!fileCategory) {
            if (fnLower.endsWith(".pdf")) {
              if (fnLower.includes("write_pdf") || fnLower.includes("작성용") || docItem.id === "write_pdf") {
                fileCategory = "write_pdf";
              } else {
                fileCategory = "pdf";
              }
            } else if (fnLower.endsWith(".hwp") || fnLower.endsWith(".hwpx")) {
              fileCategory = "hwp";
            } else if (fnLower.endsWith(".doc") || fnLower.endsWith(".docx")) {
              fileCategory = "word";
            } else {
              fileCategory = "pdf";
            }
          }
          files.push({
            fileName: fn,
            fileData: fd,
            fileType: ft,
            driveFileId: fid,
            driveFolderId: ffolder,
            useFor: docItem.useFor || "both",
            fileCategory: fileCategory
          });
        }
      }
      return files;
    };

    templates.forEach((t) => {
      const key = resolveToTemplateKey(t);
      if (key) {
        canonicalGroups[key].push({ ...t, isFirestoreRecord: true });
      } else {
        legacyTemplates.push({ ...t, isFirestoreRecord: true });
      }
    });

    const unassociatedDriveTemplates: any[] = [];
    driveTemplates.forEach((dt) => {
      const key = resolveToTemplateKey(dt);
      if (key) {
        canonicalGroups[key].push({ ...dt, isDriveRecord: true });
      } else {
        unassociatedDriveTemplates.push(dt);
      }
    });

    const chooseCanonicalFirestoreDoc = (docsList: any[]) => {
      return [...docsList].sort((a, b) => {
        const hasKeyA = !!a.templateKey;
        const hasKeyB = !!b.templateKey;
        if (hasKeyA !== hasKeyB) return hasKeyA ? -1 : 1;

        const getFileCount = (item: any) => {
          const files = extractFilesFromDoc(item);
          return files.filter((f: any) => f.fileCategory).length;
        };
        const countA = getFileCount(a);
        const countB = getFileCount(b);
        if (countA !== countB) return countB - countA;

        const dateA = a.updatedAt || a.createdAt || "";
        const dateB = b.updatedAt || b.createdAt || "";
        if (dateA !== dateB) return dateB.localeCompare(dateA);

        return (a.id || "").localeCompare(b.id || "");
      })[0];
    };

    const list: any[] = [...legacyTemplates];

    Object.entries(canonicalGroups).forEach(([key, groupDocs]) => {
      if (groupDocs.length > 0) {
        const firestoreDocs = groupDocs.filter((d) => d.isFirestoreRecord);
        const canonicalDoc = firestoreDocs.length > 0 ? chooseCanonicalFirestoreDoc(firestoreDocs) : null;

        const mergedFiles: any[] = [];
        const slots: Array<"pdf" | "hwp" | "word" | "write_pdf"> = ["pdf", "hwp", "word", "write_pdf"];

        slots.forEach((slotCategory) => {
          const candidates: any[] = [];
          groupDocs.forEach((docItem) => {
            const hasExplicitKey = docItem.templateKey === key;
            const updatedAt = docItem.updatedAt || docItem.createdAt || "";
            const recordId = docItem.id || "";
            
            const extracted = extractFilesFromDoc(docItem);
            extracted.forEach((file) => {
              if (file && file.fileCategory === slotCategory) {
                candidates.push({
                  file,
                  hasExplicitKey,
                  updatedAt,
                  recordId
                });
              }
            });
          });

          if (candidates.length > 0) {
            candidates.sort((a, b) => {
              if (a.hasExplicitKey !== b.hasExplicitKey) {
                return a.hasExplicitKey ? -1 : 1;
              }
              if (a.updatedAt !== b.updatedAt) {
                return b.updatedAt.localeCompare(a.updatedAt);
              }
              return a.recordId.localeCompare(b.recordId);
            });

            const selected = candidates[0].file;
            mergedFiles.push(selected);

            if (candidates.length > 1) {
              console.warn(
                `[Template Merge] Duplicate files in slot '${slotCategory}' for canonical '${key}'. Selected: ${selected.fileName} from record ${candidates[0].recordId}. Skipped:`,
                candidates.slice(1).map((c) => `${c.file.fileName} (from ${c.recordId})`)
              );
            }
          }
        });

        // Merge non-slot files
        groupDocs.forEach((docItem) => {
          const extracted = extractFilesFromDoc(docItem);
          extracted.forEach((file) => {
            if (file && file.fileCategory && !slots.includes(file.fileCategory as any)) {
              if (!mergedFiles.some((f) => f.fileName === file.fileName || f.driveFileId === file.driveFileId)) {
                mergedFiles.push(file);
              }
            }
          });
        });

        const regEntry = pdfTemplateRegistry.find((r) => r.templateKey === key);
        const registryName = regEntry?.displayName || key;

        let resolvedName = registryName;
        if (canonicalDoc) {
          if (canonicalDoc.name && canonicalDoc.name.trim() !== "") {
            resolvedName = canonicalDoc.name.trim();
          } else if (canonicalDoc.displayName && canonicalDoc.displayName.trim() !== "") {
            resolvedName = canonicalDoc.displayName.trim();
          } else if (canonicalDoc.displayNameOverride && canonicalDoc.displayNameOverride.trim() !== "") {
            resolvedName = canonicalDoc.displayNameOverride.trim();
          }
        }

        const mergedCard = {
          ...(canonicalDoc || {}),
          id: canonicalDoc ? canonicalDoc.id : key,
          name: resolvedName,
          files: mergedFiles,
          templateKey: key,
        };
        list.push(mergedCard);
      }
    });

    unassociatedDriveTemplates.forEach((dt) => {
      const normalize = (s: string) =>
        (s || "").replace(/\s+/g, "").toLowerCase();
      const dtBaseName = dt.name ? dt.name.replace(/\.[^/.]+$/, "") : "";
      const normDtBaseName = normalize(dtBaseName);

      const associatedCard = list.find((ft) => {
        const ftBaseName = ft.fileName
          ? ft.fileName.replace(/\.[^/.]+$/, "")
          : "";
        const normFtBaseName = normalize(ftBaseName);
        const normFtName = normalize(ft.name);

        return (
          ft.driveFileId === dt.driveFileId ||
          ft.driveFileId === dt.id ||
          ft.fileName === dt.name ||
          ft.name === dt.name ||
          (normFtBaseName &&
            normDtBaseName &&
            normFtBaseName === normDtBaseName) ||
          (normFtName && normDtBaseName && normFtName === normDtBaseName) ||
          ft.files?.some(
            (f: any) =>
              f.driveFileId === dt.driveFileId ||
              f.driveFileId === dt.id ||
              f.fileName === dt.name ||
              (f.fileName &&
                normDtBaseName &&
                normalize(f.fileName.replace(/\.[^/.]+$/, "")) ===
                  normDtBaseName),
          )
        );
      });

      if (associatedCard) {
        if (!associatedCard.files) {
          associatedCard.files = [];
        }
        const extracted = extractFilesFromDoc(dt);
        extracted.forEach((file) => {
          if (!associatedCard.files.some((f: any) => f.fileName === file.fileName || f.driveFileId === file.driveFileId)) {
            associatedCard.files.push(file);
          }
        });
      } else {
        list.push(dt);
      }
    });

    // Sort by order and then creation date
    list.sort((a, b) => {
      if ((a.order || 0) !== (b.order || 0)) {
        return (a.order || 0) - (b.order || 0);
      }
      return (a.createdAt || "").localeCompare(b.createdAt || "");
    });

    return list;
  }, [driveTemplates, templates]);

  const handleSaveGni = async () => {
    if (!gniSetting.amount || !gniSetting.startDate || !gniSetting.endDate) {
      setToast({ message: "모든 항목을 입력해주세요.", type: "error" });
      return;
    }
    setIsSavingGni(true);
    try {
      await setDoc(doc(db, "settings", "gniSetting"), {
        amount: gniSetting.amount,
        startDate: gniSetting.startDate,
        endDate: gniSetting.endDate,
      });
      setToast({ message: "GNI 설정이 저장되었습니다.", type: "success" });
    } catch (error) {
      console.error("Error saving GNI:", error);
      setToast({ message: "GNI 설정 저장에 실패했습니다.", type: "error" });
    } finally {
      setIsSavingGni(false);
    }
  };

  const handleOpenVisaTaskContentModal = (item?: VisaTaskContent) => {
    if (item) {
      setSelectedVisaTaskContent(item);
      setVisaTaskContentFormData({
        content: item.content,
        defaultTemplateId: item.defaultTemplateId || "",
      });
    } else {
      setSelectedVisaTaskContent(null);
      setVisaTaskContentFormData({
        content: "",
        defaultTemplateId: "",
      });
    }
    setIsVisaTaskContentModalOpen(true);
  };

  const handleSaveVisaTaskContent = async () => {
    if (!visaTaskContentFormData.content.trim()) {
      setToast({ message: "업무 내용을 입력해주세요.", type: "error" });
      return;
    }

    setIsSaving(true);
    try {
      const targetTmpl = visaTaskContentFormData.defaultTemplateId
        ? allTemplatesList.find(
            (t) =>
              t.id === visaTaskContentFormData.defaultTemplateId ||
              t.templateKey === visaTaskContentFormData.defaultTemplateId
          ) ||
          pdfTemplateRegistry.find(
            (r) => r.templateKey === visaTaskContentFormData.defaultTemplateId
          )
        : null;

      const defaultTemplateId = visaTaskContentFormData.defaultTemplateId || "";
      const defaultTemplateKey = targetTmpl?.templateKey || defaultTemplateId;
      const defaultTemplateName =
        targetTmpl?.name || (targetTmpl as any)?.titleKo || (targetTmpl as any)?.displayName || "";

      if (selectedVisaTaskContent) {
        await updateDoc(
          doc(db, "visa_task_contents", selectedVisaTaskContent.id),
          {
            content: visaTaskContentFormData.content.trim(),
            defaultTemplateId,
            defaultTemplateKey,
            defaultTemplateName,
          },
        );

        if (defaultTemplateId) {
          await syncTaskDefaultTemplate({
            taskContent: visaTaskContentFormData.content.trim(),
            templateId: defaultTemplateId,
            templateKey: defaultTemplateKey,
            templateName: defaultTemplateName,
            isDefault: true,
            userProfile: profile,
            visaTaskContents: visaTaskContents || []
          });
        }

        setToast({ message: "업무 내용이 수정되었습니다.", type: "success" });
      } else {
        const nextOrder =
          visaTaskContents.length > 0
            ? Math.max(...visaTaskContents.map((c) => c.order)) + 1
            : 0;
        await addDoc(collection(db, "visa_task_contents"), {
          content: visaTaskContentFormData.content.trim(),
          order: nextOrder,
          defaultTemplateId,
          defaultTemplateKey,
          defaultTemplateName,
        });

        if (defaultTemplateId) {
          await syncTaskDefaultTemplate({
            taskContent: visaTaskContentFormData.content.trim(),
            templateId: defaultTemplateId,
            templateKey: defaultTemplateKey,
            templateName: defaultTemplateName,
            isDefault: true,
            userProfile: profile,
            visaTaskContents: visaTaskContents || []
          });
        }

        setToast({
          message: "신규 업무 내용이 등록되었습니다.",
          type: "success",
        });
      }
      setIsVisaTaskContentModalOpen(false);
    } catch (error) {
      console.error("Error saving visa task content:", error);
      setToast({ message: "저장 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteVisaTaskContent = async (id: string) => {
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, "visa_task_contents", id));
      setToast({ message: "업무 내용이 삭제되었습니다.", type: "success" });
      setDeleteVisaTaskContentConfirmId(null);
    } catch (error) {
      console.error("Error deleting visa task content:", error);
      setToast({ message: "삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleReorderVisaTaskContents = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = visaTaskContents.findIndex((c) => c.id === active.id);
      const newIndex = visaTaskContents.findIndex((c) => c.id === over.id);
      const newItems = arrayMove(visaTaskContents, oldIndex, newIndex);

      setVisaTaskContents(newItems);

      try {
        const batch = newItems.map((item: VisaTaskContent, index) =>
          updateDoc(doc(db, "visa_task_contents", item.id), { order: index }),
        );
        await Promise.all(batch);
      } catch (error) {
        console.error("Error reordering visa task contents:", error);
        setToast({
          message: "순서 변경 중 오류가 발생했습니다.",
          type: "error",
        });
      }
    }
  };

  const handleOpenVisaModal = (visa?: VisaType) => {
    setVisaParentExplicitlyEdited(false);
    setVisaModalConflictConfirmed(false);
    if (visa) {
      setSelectedVisa(visa);
      setVisaFormData({
        code: visa.code,
        category: visa.category,
        name: visa.name,
        stayPeriod: visa.stayPeriod || "",
        activityScope: visa.activityScope || "",
        applicablePersons: visa.applicablePersons || "",
        description: visa.description,
        stayType: visa.stayType || "long",
        parentCode: visa.parentCode || "",
        checklistFallbackBlockedTaskContents:
          parseBlockedTaskContents(visa.checklistFallbackBlockedTaskContents),
      });
    } else {
      setSelectedVisa(null);
      setVisaFormData({
        code: "",
        category: "",
        name: "",
        stayPeriod: "",
        activityScope: "",
        applicablePersons: "",
        description: "",
        stayType: "long",
        parentCode: "",
        checklistFallbackBlockedTaskContents: [],
      });
    }
    setIsVisaModalOpen(true);
  };

  const availableTaskContentsForVisaModal = useMemo(() => {
    const set = new Set<string>();
    visaTaskContents.forEach((v) => {
      if (v.content?.trim()) set.add(v.content.trim());
    });
    taskChecklists.forEach((c) => {
      if (c.taskContent?.trim()) set.add(c.taskContent.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ko"));
  }, [visaTaskContents, taskChecklists]);

  const visaModalValidation = useMemo(() => {
    const code = normalizeVisaCode(visaFormData.code);
    const codeKey = normalizeVisaCodeKey(code);
    const parentCode = normalizeVisaCode(visaFormData.parentCode);
    const blocked = parseBlockedTaskContents(
      visaFormData.checklistFallbackBlockedTaskContents,
    );

    const duplicateVisa = codeKey
      ? visaTypes.find(
          (v) =>
            v.id !== selectedVisa?.id && normalizeVisaCodeKey(v.code) === codeKey,
        )
      : undefined;

    const parentCheck = validateVisaParentRelation({
      code,
      parentCode,
      visaTypes,
      editingVisaId: selectedVisa?.id,
    });

    const conflicts = code
      ? detectBlockedChecklistConflicts({
          visaCode: code,
          blockedTaskContents: blocked,
          taskChecklists,
        })
      : [];

    const blockingError = duplicateVisa
      ? `동일한 신약호('${duplicateVisa.code}')가 이미 등록되어 있습니다.`
      : !parentCheck.valid
        ? parentCheck.message || "잘못된 상위 체류자격 설정입니다."
        : null;

    return {
      blockingError,
      conflicts,
    };
  }, [
    visaFormData.code,
    visaFormData.parentCode,
    visaFormData.checklistFallbackBlockedTaskContents,
    visaTypes,
    selectedVisa,
    taskChecklists,
  ]);

  const handleOpenNationalityModal = (nationality?: Nationality) => {
    if (nationality) {
      setSelectedNationality(nationality);
      setNationalityFormData({
        name: nationality.name,
        englishName: nationality.englishName,
        mrzCode: nationality.mrzCode,
      });
    } else {
      setSelectedNationality(null);
      setNationalityFormData({ name: "", englishName: "", mrzCode: "" });
    }
    setIsNationalityModalOpen(true);
  };

  const handleExcelDownload = async () => {
    try {
      setToast({ message: "엑셀 다운로드 준비 중...", type: "info" });
      // Fetch data (include Firestore document ID so restores update instead of duplicating)
      const customersSnap = await getDocs(collection(db, "customers"));
      const customersData = customersSnap.docs.map((d) => ({ __docId: d.id, ...d.data() }));
      const tasksSnap = await getDocs(collection(db, "tasks"));
      const tasksData = tasksSnap.docs.map((d) => ({ __docId: d.id, ...d.data() }));

      const wb = XLSX.utils.book_new();

      // Customers
      const customersWS = XLSX.utils.json_to_sheet(customersData);
      XLSX.utils.book_append_sheet(wb, customersWS, "Customers");

      // Tasks
      const tasksWS = XLSX.utils.json_to_sheet(tasksData);
      XLSX.utils.book_append_sheet(wb, tasksWS, "Tasks");

      XLSX.writeFile(
        wb,
        `NAMU_Backup_${format(new Date(), "yyyyMMdd_HHmm")}.xlsx`,
      );
      setToast({ message: "엑셀 다운로드가 시작되었습니다.", type: "success" });
    } catch (error) {
      console.error("엑셀 다운로드 오류:", error);
      setToast({ message: "엑셀 다운로드 실패", type: "error" });
    }
  };
  const handleVisaTaskContentDownload = () => {
    try {
      setToast({ message: "엑셀 다운로드 준비 중...", type: "info" });
      const wb = XLSX.utils.book_new();

      const exportData = visaTaskContents.map((v) => ({
        업무내용: v.content,
      }));

      const ws = XLSX.utils.json_to_sheet(exportData);
      XLSX.utils.book_append_sheet(wb, ws, "업무내용");

      XLSX.writeFile(
        wb,
        `NAMU_업무내용설정_${format(new Date(), "yyyyMMdd_HHmm")}.xlsx`,
      );
      setToast({ message: "엑셀 다운로드가 완료되었습니다.", type: "success" });
    } catch (error) {
      console.error("엑셀 다운로드 오류:", error);
      setToast({ message: "엑셀 다운로드 실패", type: "error" });
    }
  };

  const handleBackup = async () => {
    try {
      const collections = [
        "users",
        "customers",
        "tasks",
        "sns_posts",
        "visa_types",
        "task_checklists",
        "consultation_logs",
        "task_processing_logs",
        "notifications",
      ];
      const backupData: Record<string, any[]> = {};

      for (const col of collections) {
        const snap = await getDocs(collection(db, col));
        backupData[col] = snap.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
      }

      const blob = new Blob([JSON.stringify(backupData)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `NAMU_Backup_${format(new Date(), "yyyyMMdd_HHmm")}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setToast({ message: "백업 파일이 다운로드되었습니다.", type: "success" });
    } catch (error) {
      console.error("백업 오류:", error);
      setToast({ message: "백업 실패", type: "error" });
    }
  };

  const handleRestore = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const backupData = JSON.parse(e.target?.result as string);
        if (!backupData || typeof backupData !== "object") {
          throw new Error("Invalid backup data");
        }

        for (const col in backupData) {
          if (!Array.isArray(backupData[col])) continue;
          for (const docData of backupData[col]) {
            if (!docData || typeof docData !== "object" || !docData.id)
              continue;
            const { id, ...data } = docData;
            await setDoc(doc(db, col, id), data);
          }
        }
        setToast({ message: "데이터가 복원되었습니다.", type: "success" });
      } catch (error) {
        console.error("Restore error:", error);
        setToast({ message: "복원 중 오류가 발생했습니다.", type: "error" });
      }
    };
    reader.readAsText(file);
  };

  const handleSaveVisa = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const normalizedCode = normalizeVisaCode(visaFormData.code);
    if (!normalizedCode) {
      setToast({ message: "신약호를 입력해주세요.", type: "error" });
      return;
    }

    if (visaModalValidation.blockingError) {
      setToast({
        message: visaModalValidation.blockingError,
        type: "error",
      });
      return;
    }

    if (
      visaModalValidation.conflicts.length > 0 &&
      !visaModalConflictConfirmed
    ) {
      setToast({
        message:
          "상위 체크리스트 적용 제외 업무와 개별 체크리스트 충돌 경고를 확인하고 체크해주세요.",
        type: "error",
      });
      return;
    }

    if (!saveVisaConfirm) {
      setSaveVisaConfirm(true);
      return;
    }

    const normalizedParentCode = normalizeVisaCode(visaFormData.parentCode);
    const normalizedBlockedTasks = parseBlockedTaskContents(
      visaFormData.checklistFallbackBlockedTaskContents,
    );
    const nowIso = new Date().toISOString();

    const payload: Partial<VisaType> = {
      code: normalizedCode,
      category: String(visaFormData.category || "").trim(),
      name: String(visaFormData.name || "").trim(),
      stayPeriod: String(visaFormData.stayPeriod || "").trim(),
      activityScope: visaFormData.activityScope || "",
      applicablePersons: visaFormData.applicablePersons || "",
      description: visaFormData.description || "",
      stayType: visaFormData.stayType || "long",
      checklistFallbackBlockedTaskContents: normalizedBlockedTasks,
      updatedAt: nowIso,
    };

    if (
      normalizedParentCode ||
      visaParentExplicitlyEdited ||
      selectedVisa?.parentCode !== undefined
    ) {
      payload.parentCode = normalizedParentCode;
    }

    setIsSaving(true);
    try {
      if (selectedVisa) {
        const oldImageIds = extractDriveImageIds(
          selectedVisa.description || "",
        );
        const newImageIds = extractDriveImageIds(
          payload.description || "",
        );
        const deletedImageIds = oldImageIds.filter(
          (id) => !newImageIds.includes(id),
        );
        if (deletedImageIds.length > 0) {
          const folderPaths = ["설정관리", "체류자격", selectedVisa.name];
          cleanupMarkdownImages(
            deletedImageIds,
            selectedVisa.name,
            folderPaths,
          ).catch(console.error);
        }

        const updatedVisa: VisaType = {
          ...selectedVisa,
          ...payload,
          id: selectedVisa.id,
        } as VisaType;

        // 1. 즉시 로컬 state 및 로컬스토리지 캐시 동기화 (화면 즉시 반영)
        setVisaTypes((prev) => {
          const next = prev.map((v) =>
            v.id === selectedVisa.id ? updatedVisa : v,
          );
          try {
            localStorage.setItem("cached_visa_types", JSON.stringify(next));
          } catch (e) {}
          return next;
        });

        // 2. Firestore 저장
        await updateDoc(doc(db, "visa_types", selectedVisa.id), payload);

        // 3. 캐시 무효화 및 서버 동기화
        firestoreReadManager.invalidate("master:visa_types");
        firestoreReadManager.notifyDocChanged(
          "visa_types",
          selectedVisa.id,
          updatedVisa,
        );
        reloadVisaTypes().catch(console.error);

        setToast({
          message: "체류자격 정보가 수정되었습니다.",
          type: "success",
        });
      } else {
        const createPayload = {
          ...payload,
          createdAt: nowIso,
        };
        const docRef = await addDoc(collection(db, "visa_types"), createPayload);
        const newVisa: VisaType = {
          ...createPayload,
          id: docRef.id,
        } as VisaType;

        setVisaTypes((prev) => {
          const next = [...prev, newVisa];
          try {
            localStorage.setItem("cached_visa_types", JSON.stringify(next));
          } catch (e) {}
          return next;
        });

        firestoreReadManager.invalidate("master:visa_types");
        firestoreReadManager.notifyDocChanged("visa_types", docRef.id, newVisa);
        reloadVisaTypes().catch(console.error);

        setToast({
          message: "신규 체류자격이 등록되었습니다.",
          type: "success",
        });
      }
      setSelectedVisa(null);
      setIsVisaModalOpen(false);
      setSaveVisaConfirm(false);
    } catch (error) {
      console.error("Error saving visa:", error);
      setToast({ message: "저장 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteVisa = async (id: string) => {
    setIsDeleting(true);
    try {
      const visaToDel = visaTypes.find((v) => v.id === id);
      if (visaToDel) {
        const imageIds = extractDriveImageIds(visaToDel.description || "");
        if (imageIds.length > 0) {
          const folderPaths = ["설정관리", "체류자격", visaToDel.name];
          cleanupMarkdownImages(imageIds, visaToDel.name, folderPaths).catch(
            console.error,
          );
        }
      }

      setVisaTypes((prev) => {
        const next = prev.filter((v) => v.id !== id);
        try {
          localStorage.setItem("cached_visa_types", JSON.stringify(next));
        } catch (e) {}
        return next;
      });

      await deleteDoc(doc(db, "visa_types", id));
      firestoreReadManager.invalidate("master:visa_types");
      firestoreReadManager.notifyDocChanged("visa_types", id, undefined);
      reloadVisaTypes().catch(console.error);

      setToast({ message: "체류자격이 삭제되었습니다.", type: "success" });
      setDeleteVisaConfirmId(null);
    } catch (error) {
      console.error("Error deleting visa:", error);
      setToast({ message: "삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const getMrzValidationError = (code: string | undefined | null) => {
    if (!code) return null;
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length === 0) return null;
    if (!/^[A-Z]{3}$/.test(trimmed)) {
      return "MRZ 코드는 영문 대문자 3자리여야 합니다. (예: KOR)";
    }
    return null;
  };

  const getMrzWarning = (code: string | undefined | null) => {
    if (!code) return null;
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length === 0) return null;
    if (!/^[A-Z]{3}$/.test(trimmed)) return null;

    const duplicates = nationalities.filter(
      (n) => n.mrzCode === trimmed && n.id !== selectedNationality?.id
    );
    if (duplicates.length > 0) {
      const names = duplicates.map(n => `'${n.name}'`).join(", ");
      return `주의: 이 MRZ 코드는 이미 다른 국적(${names})에 사용 중입니다. 동일한 MRZ 코드를 사용하는 국적이 있으면 여권 OCR 시 후보 중에서 선택하게 됩니다.`;
    }
    return null;
  };

  const handleSaveNationality = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const name = (nationalityFormData.name || "").trim();
    if (!name) {
      setToast({ message: "국적명을 입력해주세요.", type: "error" });
      setSaveNationalityConfirm(false);
      return;
    }

    const mrzCode = (nationalityFormData.mrzCode || "").trim().toUpperCase();
    const mrzErr = getMrzValidationError(mrzCode);
    if (mrzErr) {
      setToast({ message: mrzErr, type: "error" });
      setSaveNationalityConfirm(false);
      return;
    }

    if (!saveNationalityConfirm) {
      setSaveNationalityConfirm(true);
      return;
    }

    setIsSaving(true);
    try {
      const saveData = {
        name,
        englishName: (nationalityFormData.englishName || "").trim(),
        mrzCode: mrzCode || "",
      };

      if (selectedNationality) {
        const updatedNat: Nationality = {
          ...selectedNationality,
          ...saveData,
        };

        setNationalities((prev) => {
          const next = prev.map((n) => (n.id === selectedNationality.id ? updatedNat : n));
          try {
            localStorage.setItem("cached_nationalities", JSON.stringify(next));
          } catch (e) {}
          return next;
        });

        await updateDoc(
          doc(db, "nationalities", selectedNationality.id),
          saveData,
        );

        firestoreReadManager.invalidate("master:nationalities");
        firestoreReadManager.notifyDocChanged("nationalities", selectedNationality.id, updatedNat);
        reloadNationalities().catch(console.error);

        setToast({ message: "국적 정보가 수정되었습니다.", type: "success" });
      } else {
        const docRef = await addDoc(collection(db, "nationalities"), {
          ...saveData,
          createdAt: new Date().toISOString(),
        });
        const newNat: Nationality = {
          ...saveData,
          id: docRef.id,
        };

        setNationalities((prev) => {
          const next = [...prev, newNat].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));
          try {
            localStorage.setItem("cached_nationalities", JSON.stringify(next));
          } catch (e) {}
          return next;
        });

        firestoreReadManager.invalidate("master:nationalities");
        firestoreReadManager.notifyDocChanged("nationalities", docRef.id, newNat);
        reloadNationalities().catch(console.error);

        setToast({ message: "신규 국적이 등록되었습니다.", type: "success" });
      }
      setSelectedNationality(null);
      setIsNationalityModalOpen(false);
      setSaveNationalityConfirm(false);
    } catch (error) {
      console.error("Error saving nationality:", error);
      setToast({ message: "저장 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteNationality = async (id: string) => {
    setIsDeleting(true);
    try {
      setNationalities((prev) => {
        const next = prev.filter((n) => n.id !== id);
        try {
          localStorage.setItem("cached_nationalities", JSON.stringify(next));
        } catch (e) {}
        return next;
      });

      await deleteDoc(doc(db, "nationalities", id));
      firestoreReadManager.invalidate("master:nationalities");
      firestoreReadManager.notifyDocChanged("nationalities", id, undefined);
      reloadNationalities().catch(console.error);

      setToast({ message: "국적이 삭제되었습니다.", type: "success" });
      setDeleteNationalityConfirmId(null);
    } catch (error) {
      console.error("Error deleting nationality:", error);
      setToast({ message: "삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveBadgeDescription = async () => {
    if (!editingBadgeKey) return;
    try {
      await setDoc(doc(db, "settings", "badgeDescriptions"), {
        [editingBadgeKey]: badgeDescriptionText
      }, { merge: true });
      setToast({ message: "설명글이 저장되었습니다.", type: "success" });
      setEditingBadgeKey(null);
    } catch (error) {
      console.error("Error saving badge description:", error);
      setToast({ message: "설명글 저장에 실패했습니다.", type: "error" });
    }
  };

  const handleToggleHighRisk = async (id: string, isHighRisk: boolean) => {
    try {
      if (isHighRisk) {
        setSelectedNewHighRiskNationality("");
      }
      await setDoc(doc(db, "nationalities", id), { isHighRisk }, { merge: true });
      setToast({
        message: isHighRisk
          ? "불법체류 다발국가로 추가되었습니다."
          : "불법체류 다발국가에서 제외되었습니다.",
        type: "success",
      });
    } catch (error) {
      console.error("Error toggling high risk:", error);
      setToast({ message: "처리 중 오류가 발생했습니다.", type: "error" });
    }
  };

  const handleToggleTuberculosisRisk = async (
    id: string,
    isTuberculosisRisk: boolean,
  ) => {
    try {
      if (isTuberculosisRisk) {
        setSelectedNewTuberculosisRiskNationality("");
      }
      await setDoc(doc(db, "nationalities", id), { isTuberculosisRisk }, { merge: true });
      setToast({
        message: isTuberculosisRisk
          ? "결핵진단서 국가로 추가되었습니다."
          : "결핵진단서 국가에서 제외되었습니다.",
        type: "success",
      });
    } catch (error) {
      console.error("Error toggling tuberculosis risk:", error);
      setToast({ message: "처리 중 오류가 발생했습니다.", type: "error" });
    }
  };

  const handleToggleApostille = async (
    id: string,
    isApostille: boolean,
  ) => {
    try {
      if (isApostille) {
        setSelectedNewApostilleNationality("");
      }
      await setDoc(doc(db, "nationalities", id), { isApostille }, { merge: true });
      setToast({
        message: isApostille
          ? "아포스티유 국가로 추가되었습니다."
          : "아포스티유 국가에서 제외되었습니다.",
        type: "success",
      });
    } catch (error) {
      console.error("Error toggling apostille:", error);
      setToast({ message: "처리 중 오류가 발생했습니다.", type: "error" });
    }
  };

  const formatWithCommas = (num: number | undefined | null) => {
    if (num === undefined || num === null || isNaN(num)) return "";
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  };

  const handleOpenChecklistModal = (checklist?: TaskChecklist) => {
    setChecklistFilterRequirementId("all");
    if (checklist) {
      setSelectedChecklist(checklist);
      setChecklistFormData({
        taskContent: checklist.taskContent,
        visaCode: checklist.visaCode || "",
        requirements: normalizeChecklistItems(checklist.requirements),
        requiredDocuments: normalizeAndSplitDocuments(checklist.requiredDocuments),
        maxExtensionPeriod: checklist.maxExtensionPeriod || "",
        defaultFee: checklist.defaultFee,
      });
    } else {
      setSelectedChecklist(null);
      setChecklistFormData({
        taskContent: "",
        visaCode: "",
        requirements: [],
        requiredDocuments: [],
        maxExtensionPeriod: "",
        defaultFee: undefined,
      });
    }
    setNewRequirement("");
    setNewRequirementDescription("");
    setNewRequirementTemplateId("");
    setNewRequirementGroupId("");
    setNewRequirementRequiredIfGroupId("");
    setNewRequirementIsHeader(false);
    setNewRequirementIsWritten(false);
    setNewRequirementIsAttached(false);
    setNewDocument("");
    setNewDocumentDescription("");
    setNewDocumentTemplateId("");
    setNewDocumentGroupId("");
    setNewDocumentRequiredIfGroupId("");
    setNewDocumentIsHeader(false);
    setNewDocumentIsWritten(false);
    setNewDocumentIsAttached(false);
    setCollapsedReqHeaders(new Set());
    setCollapsedDocHeaders(new Set());
    setCollapsedDocGroups(new Set());
    setIsChecklistModalOpen(true);
  };

  const getFilterPathStr = () => {
    if (checklistFilterRequirementId !== "all") {
      const reqsArray = checklistFormData.requirements || [];
      const selectedFilterReq = reqsArray.find(r => r.id === checklistFilterRequirementId);
      if (selectedFilterReq) {
        return getFullPath(selectedFilterReq);
      }
    }
    return "";
  };

  const handleAddRequirement = () => {
    if (!newRequirement.trim()) return;

    let defaultRequiredIfGroupId = newRequirementRequiredIfGroupId.trim();
    if (!defaultRequiredIfGroupId) {
      defaultRequiredIfGroupId = getFilterPathStr();
    }

    const newItem: ChecklistItem = {
      id: `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      text: newRequirement.trim(),
      description: newRequirementDescription.trim(),
      isMandatory: newRequirementMandatory,
      groupId: newRequirementGroupId.trim() || undefined,
      requiredIfGroupId: defaultRequiredIfGroupId || undefined,
      templateId: newRequirementTemplateId || undefined,
      isHeader: newRequirementIsHeader,
      isWrittenDoc: newRequirementIsWritten,
      isAttachedDoc: newRequirementIsAttached,
    };
    setChecklistFormData((prev) => {
      const requirements = [...(prev.requirements || []), newItem];
      const sortedRequirements = sortRequirementsTree(requirements);
      const sortedDocuments = sortRequiredDocuments(prev.requiredDocuments || [], sortedRequirements);
      return {
        ...prev,
        requirements: sortedRequirements,
        requiredDocuments: sortedDocuments,
      };
    });
    setNewRequirement("");
    setNewRequirementDescription("");
    setNewRequirementTemplateId("");
    setNewRequirementGroupId("");
    setNewRequirementRequiredIfGroupId("");
    setNewRequirementIsHeader(false);
    setNewRequirementIsWritten(false);
    setNewRequirementIsAttached(false);
  };

  const handleRemoveRequirement = (
    id: string,
    group?: string,
    isCommonInGroup?: boolean,
  ) => {
    setChecklistFormData((prev) => {
      const requirements = prev.requirements || [];
      const documents = prev.requiredDocuments || [];

      if (isCommonInGroup && group && group !== "공통") {
        return {
          ...prev,
          requirements: requirements.map((item) => {
            if (item.id === id) {
              const explicitGroups = item.requiredIfGroupId
                ? item.requiredIfGroupId
                    .split("@")
                    .map((g) => g.trim())
                    .filter(Boolean)
                : [];
              if (!explicitGroups.includes(`-${group}`)) {
                explicitGroups.push(`-${group}`);
              }
              return { ...item, requiredIfGroupId: explicitGroups.join("@") };
            }
            return item;
          }),
        };
      }

      const targetReq = requirements.find((r) => r.id === id);
      if (!targetReq) {
        return {
          ...prev,
          requirements: requirements.filter((item) => item.id !== id),
        };
      }

      const targetPath = getFullPath(targetReq);

      const isDescendantOrEqual = (pathStr: string, parentPathStr: string): boolean => {
        const normParent = normalizeGroupIdPath(parentPathStr || "");
        const normPath = normalizeGroupIdPath(pathStr || "");
        if (!normParent || !normPath) return false;
        if (normParent === normPath) return true;

        const pSegs = normParent.split("&").map(s => s.trim()).filter(Boolean);
        const cSegs = normPath.split("&").map(s => s.trim()).filter(Boolean);

        if (cSegs.length < pSegs.length) return false;
        for (let i = 0; i < pSegs.length; i++) {
          if (cSegs[i] !== pSegs[i]) return false;
        }
        return true;
      };

      const reqsToKeep = requirements.filter((req) => {
        const reqPath = getFullPath(req);
        return !isDescendantOrEqual(reqPath, targetPath);
      });

      const docsToKeep = documents.filter((doc) => {
        const explicitParts = (doc.requiredIfGroupId || "")
          .split("@")
          .map((p) => p.trim())
          .filter(Boolean);
        const positivePaths = explicitParts.filter((p) => !p.startsWith("-"));

        if (positivePaths.length === 0) return true;

        const isLinkedToTarget = positivePaths.some((p) => isDescendantOrEqual(p, targetPath));
        return !isLinkedToTarget;
      });

      return {
        ...prev,
        requirements: reqsToKeep,
        requiredDocuments: docsToKeep,
      };
    });
  };

  const handleToggleRequirementMandatory = (id: string) => {
    setChecklistFormData((prev) => ({
      ...prev,
      requirements: (prev.requirements || []).map((item) =>
        item.id === id ? { ...item, isMandatory: !item.isMandatory } : item,
      ),
    }));
  };

  const handleEditRequirement = (
    id: string,
    newText: string,
    newDescription: string,
    newGroupId?: string,
    newRequiredIfGroupId?: string,
    newTemplateId?: string,
    newIsHeader?: boolean,
    newIsWrittenDoc?: boolean,
    newIsAttachedDoc?: boolean,
  ) => {
    setChecklistFormData((prev) => {
      const oldReq = (prev.requirements || []).find((r) => r.id === id);
      const oldText = oldReq ? oldReq.text : "";
      const oldRequiredIf = oldReq ? (oldReq.requiredIfGroupId || "") : "";
      const oldFullPath = oldRequiredIf ? `${oldRequiredIf}&${oldText}` : oldText;

      const newRequiredIf = newRequiredIfGroupId || "";
      const newFullPath = newRequiredIf ? `${newRequiredIf}&${newText}` : newText;

      const syncPath = (val: string) => {
        if (!val || !oldFullPath || !oldFullPath.trim()) return val;
        if (oldFullPath.trim() === newFullPath.trim()) return val;

        const orGroups = val.split("@");
        const updatedOrGroups = orGroups.map((group) => {
          const groupParts = group.split("&").map((s) => s.trim()).filter(Boolean);
          const oldParts = oldFullPath.split("&").map((s) => s.trim()).filter(Boolean);
          const newParts = newFullPath.split("&").map((s) => s.trim()).filter(Boolean);

          let i = 0;
          while (i <= groupParts.length - oldParts.length) {
            let match = true;
            for (let j = 0; j < oldParts.length; j++) {
              if (groupParts[i + j] !== oldParts[j]) {
                match = false;
                break;
              }
            }
            if (match) {
              groupParts.splice(i, oldParts.length, ...newParts);
              i += newParts.length;
            } else {
              i++;
            }
          }
          return groupParts.join("&");
        });
        return updatedOrGroups.join("@");
      };

      const updatedRequirements = (prev.requirements || []).map((item) => {
        if (item.id === id) {
          return {
            ...item,
            text: newText,
            description: newDescription || "",
            groupId: newGroupId || "",
            requiredIfGroupId: newRequiredIfGroupId || "",
            templateId: newTemplateId || "",
            isHeader: newIsHeader,
            isWrittenDoc: newIsWrittenDoc,
            isAttachedDoc: newIsAttachedDoc,
          };
        } else {
          return {
            ...item,
            requiredIfGroupId: item.requiredIfGroupId
              ? syncPath(item.requiredIfGroupId)
              : "",
          };
        }
      });

      const updatedDocuments = (prev.requiredDocuments || []).map((item) => {
        return {
          ...item,
          requiredIfGroupId: item.requiredIfGroupId
            ? syncPath(item.requiredIfGroupId)
            : "",
        };
      });

      const sortedRequirements = sortRequirementsTree(updatedRequirements);
      const sortedDocuments = sortRequiredDocuments(updatedDocuments, sortedRequirements);

      return {
        ...prev,
        requirements: sortedRequirements,
        requiredDocuments: sortedDocuments,
      };
    });
  };

  const handleEditDocument = (
    id: string,
    newText: string,
    newDescription: string,
    newGroupId?: string,
    newRequiredIfGroupId?: string,
    newTemplateId?: string,
    newIsHeader?: boolean,
    newIsWrittenDoc?: boolean,
    newIsAttachedDoc?: boolean,
  ) => {
    setChecklistFormData((prev) => {
      const requirements = prev.requirements || [];
      
      let updatedDocuments: any[] = [];
      (prev.requiredDocuments || []).forEach((item) => {
        if (item.id === id) {
          const parts = (newRequiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
          const positiveParts = parts.filter(p => !p.startsWith("-"));
          const negativeParts = parts.filter(p => p.startsWith("-"));
          
          if (positiveParts.length <= 1) {
            updatedDocuments.push({
              ...item,
              text: newText,
              description: newDescription || "",
              groupId: newGroupId || "",
              requiredIfGroupId: newRequiredIfGroupId || "",
              templateId: newTemplateId || "",
              isHeader: newIsHeader,
              isWrittenDoc: newIsWrittenDoc,
              isAttachedDoc: newIsAttachedDoc,
            });
          } else {
            positiveParts.forEach((pos, idx) => {
              updatedDocuments.push({
                ...item,
                id: idx === 0 ? item.id : `doc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                text: newText,
                description: newDescription || "",
                groupId: newGroupId || "",
                requiredIfGroupId: [pos, ...negativeParts].join(" @ "),
                templateId: newTemplateId || "",
                isHeader: newIsHeader,
                isWrittenDoc: newIsWrittenDoc,
                isAttachedDoc: newIsAttachedDoc,
              });
            });
          }
        } else {
          updatedDocuments.push(item);
        }
      });
      const sortedDocuments = sortRequiredDocuments(updatedDocuments, requirements);
      return {
        ...prev,
        requiredDocuments: sortedDocuments,
      };
    });
  };

  const handleAddDocument = () => {
    if (!newDocument.trim()) return;

    let defaultRequiredIfGroupId = newDocumentRequiredIfGroupId.trim();
    if (!defaultRequiredIfGroupId) {
      defaultRequiredIfGroupId = getFilterPathStr();
    }

    const newItem: ChecklistItem = {
      id: `doc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      text: newDocument.trim(),
      description: newDocumentDescription.trim(),
      isMandatory: newDocumentMandatory,
      groupId: newDocumentGroupId.trim() || undefined,
      requiredIfGroupId: defaultRequiredIfGroupId || undefined,
      templateId: newDocumentTemplateId || undefined,
      isHeader: newDocumentIsHeader,
      isWrittenDoc: newDocumentIsWritten,
      isAttachedDoc: newDocumentIsAttached,
    };
    setChecklistFormData((prev) => {
      const requirements = prev.requirements || [];
      
      const parts = (newItem.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
      const positiveParts = parts.filter(p => !p.startsWith("-"));
      const negativeParts = parts.filter(p => p.startsWith("-"));
      
      const newItems: any[] = [];
      if (positiveParts.length <= 1) {
        newItems.push(newItem);
      } else {
        positiveParts.forEach((pos, idx) => {
          newItems.push({
            ...newItem,
            id: idx === 0 ? newItem.id : `doc_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            requiredIfGroupId: [pos, ...negativeParts].join(" @ ")
          });
        });
      }

      const documents = [...(prev.requiredDocuments || []), ...newItems];
      const sortedDocuments = sortRequiredDocuments(documents, requirements);
      return {
        ...prev,
        requiredDocuments: sortedDocuments,
      };
    });
    setNewDocument("");
    setNewDocumentDescription("");
    setNewDocumentTemplateId("");
    setNewDocumentGroupId("");
    setNewDocumentRequiredIfGroupId("");
    setNewDocumentIsHeader(false);
    setNewDocumentIsWritten(false);
    setNewDocumentIsAttached(false);
  };

  const handleDragEndTaskContent = async (
    event: DragEndEvent,
    category: string,
  ) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const allTaskContents = Array.from(
      new Set(
        taskChecklists
          .filter(
            (c) => (c.visaCode?.split("-")[0]?.trim() || "기타") === category,
          )
          .map((c) => c.taskContent || "기타"),
      ),
    ).sort();

    const currentOrder = (categoryTaskOrder[category] || [])
      .filter((tc) => allTaskContents.includes(tc))
      .concat(
        allTaskContents.filter(
          (tc) => !(categoryTaskOrder[category] || []).includes(tc),
        ),
      );

    const oldIndex = currentOrder.indexOf(active.id as string);
    const newIndex = currentOrder.indexOf(over.id as string);

    if (oldIndex === -1 || newIndex === -1) return;

    const newOrder = arrayMove(currentOrder, oldIndex, newIndex);
    const updatedCategoryTaskOrder = {
      ...(categoryTaskOrder || {}),
      [category]: newOrder || [],
    };

    setCategoryTaskOrder(updatedCategoryTaskOrder);

    try {
      // Remove any undefined values and ensure it's a plain object
      const cleanCategoryTaskOrder = JSON.parse(
        JSON.stringify(updatedCategoryTaskOrder),
      );
      await setDoc(
        doc(db, "settings", "checklistOrders"),
        { categoryTaskOrder: cleanCategoryTaskOrder },
        { merge: true },
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        "settings/checklistOrders",
      );
    }
  };

  const handleDragEndChecklist = async (
    event: DragEndEvent,
    taskContent: string,
  ) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const checklists = taskChecklists.filter(
      (c) => c.taskContent === taskContent,
    );
    const allChecklistIds = checklists.map((c) => c.id);

    const currentOrder = (taskChecklistOrder[taskContent] || [])
      .filter((id) => allChecklistIds.includes(id))
      .concat(
        allChecklistIds.filter(
          (id) => !(taskChecklistOrder[taskContent] || []).includes(id),
        ),
      );

    const oldIndex = currentOrder.indexOf(active.id as string);
    const newIndex = currentOrder.indexOf(over.id as string);

    if (oldIndex === -1 || newIndex === -1) return;

    const newOrder = arrayMove(currentOrder, oldIndex, newIndex);
    const updatedTaskChecklistOrder = {
      ...(taskChecklistOrder || {}),
      [taskContent]: newOrder || [],
    };

    setTaskChecklistOrder(updatedTaskChecklistOrder);

    try {
      // Remove any undefined values and ensure it's a plain object
      const cleanTaskChecklistOrder = JSON.parse(
        JSON.stringify(updatedTaskChecklistOrder),
      );
      await setDoc(
        doc(db, "settings", "checklistOrders"),
        { taskChecklistOrder: cleanTaskChecklistOrder },
        { merge: true },
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        "settings/checklistOrders",
      );
    }
  };

  const handleRemoveDocument = (
    id: string,
    group?: string,
    isCommonInGroup?: boolean,
  ) => {
    setChecklistFormData((prev) => {
      const documents = prev.requiredDocuments || [];

      if (group && group !== "공통") {
        const targetDoc = documents.find((item) => item.id === id);
        if (targetDoc) {
          const explicitGroups = targetDoc.requiredIfGroupId
            ? targetDoc.requiredIfGroupId
                .split("@")
                .map((g) => g.trim())
                .filter(Boolean)
            : [];
          const positiveGroups = explicitGroups.filter((g) => !g.startsWith("-"));
          const isGroupSpecific = positiveGroups.length > 0;
          const positiveGroupsWithoutCurrent = positiveGroups.filter((g) => g !== group && !g.startsWith(`${group}&`));

          if (isGroupSpecific && positiveGroupsWithoutCurrent.length === 0) {
            return {
              ...prev,
              requiredDocuments: documents.filter((item) => item.id !== id),
            };
          }
        }

        return {
          ...prev,
          requiredDocuments: documents.map((item) => {
            if (item.id === id) {
              const explicitGroups = item.requiredIfGroupId
                ? item.requiredIfGroupId
                    .split("@")
                    .map((g) => g.trim())
                    .filter(Boolean)
                : [];
              if (!explicitGroups.includes(`-${group}`)) {
                explicitGroups.push(`-${group}`);
              }
              // Also ensure we remove any positive references to this group if they existed
              const positiveGroups = explicitGroups.filter(g => !g.startsWith("-") && g !== group && !g.startsWith(`${group}&`));
              return { ...item, requiredIfGroupId: [...positiveGroups, ...explicitGroups.filter(g => g.startsWith("-"))].join("@") };
            }
            return item;
          }),
        };
      }

      return {
        ...prev,
        requiredDocuments: documents.filter((item) => item.id !== id),
      };
    });
  };

  const handleToggleDocumentMandatory = (id: string) => {
    setChecklistFormData((prev) => ({
      ...prev,
      requiredDocuments: (prev.requiredDocuments || []).map((item) =>
        item.id === id ? { ...item, isMandatory: !item.isMandatory } : item,
      ),
    }));
  };

  const handleDragEndRequirements = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      if (
        String(active.id).includes("__common") ||
        String(active.id).includes("__ancestor") ||
        String(over.id).includes("__common") ||
        String(over.id).includes("__ancestor")
      ) {
        return;
      }
      setChecklistFormData((prev) => {
        const requirements = prev.requirements || [];
        const documents = prev.requiredDocuments || [];
        const activeBaseId = String(active.id).split("__g__")[0];
        const overBaseId = String(over.id).split("__g__")[0];

        const oldIndex = requirements.findIndex(
          (item) => item.id === activeBaseId,
        );
        const newIndex = requirements.findIndex(
          (item) => item.id === overBaseId,
        );

        if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex)
          return prev;

        const movedRequirements = arrayMove(requirements, oldIndex, newIndex);
        const sortedRequirements = sortRequirementsTree(movedRequirements);
        const sortedDocuments = sortRequiredDocuments(documents, sortedRequirements);

        return {
          ...prev,
          requirements: sortedRequirements,
          requiredDocuments: sortedDocuments,
        };
      });
    }
  };

  const handleDragEndTemplate = async (
    event: DragEndEvent,
    category: string,
    categoryTemplates: any[],
  ) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = categoryTemplates.findIndex(
      (item) => item.id === active.id,
    );
    const newIndex = categoryTemplates.findIndex((item) => item.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const newOrder = arrayMove(categoryTemplates, oldIndex, newIndex);

    // Update local optimistic state
    setTemplateOrder((prev) => ({
      ...prev,
      [category]: newOrder.map((t) => t.id),
    }));

    // Create a batch write to update all affected templates
    const batch = writeBatch(db);
    newOrder.forEach((template, index) => {
      const templateRef = doc(db, "document_templates", template.id);
      batch.set(templateRef, { ...template, order: index }, { merge: true });
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, "document_templates");
    }
  };

  const handleDragEndDocuments = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      if (
        String(active.id).includes("__common") ||
        String(active.id).includes("__ancestor") ||
        String(over.id).includes("__common") ||
        String(over.id).includes("__ancestor")
      ) {
        return; // Disable dragging or dropping over common/ancestor elements from within a specific group
      }
      setChecklistFormData((prev) => {
        const requirements = prev.requirements || [];
        const documents = prev.requiredDocuments || [];
        const activeBaseId = String(active.id).split("__g__")[0];
        const overBaseId = String(over.id).split("__g__")[0];

        const oldIndex = documents.findIndex(
          (item) => item.id === activeBaseId,
        );
        const newIndex = documents.findIndex((item) => item.id === overBaseId);

        if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex)
          return prev;

        const movedDocuments = arrayMove(documents, oldIndex, newIndex);
        const sortedDocuments = sortRequiredDocuments(movedDocuments, requirements);

        return {
          ...prev,
          requiredDocuments: sortedDocuments,
        };
      });
    }
  };

  const handleSaveChecklist = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!saveChecklistConfirm) {
      setSaveChecklistConfirm(true);
      return;
    }

    // Check for duplicates
    const isDuplicate = taskChecklists.some(
      (checklist) =>
        checklist.taskContent === checklistFormData.taskContent &&
        checklist.visaCode === checklistFormData.visaCode &&
        checklist.id !== selectedChecklist?.id, // Exclude the current one if editing
    );

    if (isDuplicate) {
      setToast({
        message: "이미 등록된 업무내용과 체류자격 조합입니다.",
        type: "error",
      });
      setIsSaving(false);
      setSaveChecklistConfirm(false);
      return;
    }

    setIsSaving(true);
    try {
      const getBaseGroup = (g: string) => {
        const parts = g
          .split("&")
          .map((s) => s.trim())
          .filter(Boolean);
        const pos = parts.filter((p) => !p.startsWith("-"));
        return pos.length > 0 ? pos[0] : parts.length > 0 ? parts[0] : g;
      };

      const groupOrder: string[] = [];
      (checklistFormData.requirements || []).forEach((item) => {
        if (!item || !item.id) return;
        const full = (item.text || "").trim();
        if (!groupOrder.includes(full)) {
          groupOrder.push(full);
        }
      });

      const sortedDocs = [...(checklistFormData.requiredDocuments || [])].sort(
        (a, b) => {
          const getPrimaryGroup = (doc: any) => {
            if (!doc || !doc.requiredIfGroupId) return "공통";
            const explicitGroups = doc.requiredIfGroupId
              .split("@")
              .map((g: string) => g.trim())
              .filter(Boolean);
            const positiveGroups = explicitGroups.filter(
              (g: string) => !g.startsWith("-"),
            );
            if (positiveGroups.length === 0) return "공통";

            positiveGroups.sort((gA: string, gB: string) => {
              const baseA = getBaseGroup(gA);
              const baseB = getBaseGroup(gB);
              const iA = groupOrder.indexOf(baseA);
              const iB = groupOrder.indexOf(baseB);
              if (iA !== -1 && iB !== -1) {
                if (iA !== iB) return iA - iB;
                if (!gA.includes("&") && gB.includes("&")) return -1;
                if (gA.includes("&") && !gB.includes("&")) return 1;
                return gA.localeCompare(gB);
              }
              if (iA !== -1) return -1;
              if (iB !== -1) return 1;
              return gA.localeCompare(gB);
            });
            return positiveGroups[0];
          };

          const groupA = getPrimaryGroup(a);
          const groupB = getPrimaryGroup(b);

          if (groupA === groupB) return 0;
          if (groupA === "공통") return -1;
          if (groupB === "공통") return 1;

          const baseA = getBaseGroup(groupA);
          const baseB = getBaseGroup(groupB);
          const idxA = groupOrder.indexOf(baseA);
          const idxB = groupOrder.indexOf(baseB);

          if (idxA !== -1 && idxB !== -1) {
            if (idxA !== idxB) return idxA - idxB;
            if (!groupA.includes("&") && groupB.includes("&")) return -1;
            if (groupA.includes("&") && !groupB.includes("&")) return 1;
            return groupA.localeCompare(groupB);
          }
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
          return groupA.localeCompare(groupB);
        },
      );

      const cleanData = JSON.parse(
        JSON.stringify({
          ...checklistFormData,
          requiredDocuments: sortedDocs,
          updatedAt: selectedChecklist ? new Date().toISOString() : undefined,
          createdAt: selectedChecklist ? undefined : new Date().toISOString(),
        }),
      );

      if (selectedChecklist) {
        const oldImageIds = [
          ...(selectedChecklist.requirements || []).map((r) =>
            extractDriveImageIds(r?.description || ""),
          ),
          ...(selectedChecklist.requiredDocuments || []).map((d) =>
            extractDriveImageIds(d?.description || ""),
          ),
        ].flat();

        const newImageIds = [
          ...(cleanData.requirements || []).map((r: any) =>
            extractDriveImageIds(r?.description || ""),
          ),
          ...(cleanData.requiredDocuments || []).map((d: any) =>
            extractDriveImageIds(d?.description || ""),
          ),
        ].flat();

        const deletedImageIds = oldImageIds.filter(
          (id) => !newImageIds.includes(id),
        );
        if (deletedImageIds.length > 0) {
          const checklistTitle = `${cleanData.taskContent}_${cleanData.visaCode}`;
          const folderPaths = ["설정관리", "요건 및 제출서류", checklistTitle];
          cleanupMarkdownImages(
            deletedImageIds,
            checklistTitle,
            folderPaths,
          ).catch(console.error);
        }

        await updateDoc(
          doc(db, "task_checklists", selectedChecklist.id),
          cleanData,
        );
        reloadTaskChecklists().catch(console.error);
        setToast({ message: "체크리스트가 수정되었습니다.", type: "success" });
      } else {
        await addDoc(collection(db, "task_checklists"), cleanData);
        reloadTaskChecklists().catch(console.error);
        setToast({
          message: "신규 체크리스트가 등록되었습니다.",
          type: "success",
        });
      }
      setIsChecklistModalOpen(false);
      setSaveChecklistConfirm(false);
    } catch (error) {
      console.error("Error saving checklist:", error);
      setToast({ message: "저장 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteChecklist = async (id: string) => {
    setIsDeleting(true);
    try {
      const checklistToDel = taskChecklists.find((c) => c.id === id);
      if (checklistToDel) {
        const imageIds = [
          ...(checklistToDel.requirements || []).map((r) =>
            extractDriveImageIds(r?.description || ""),
          ),
          ...(checklistToDel.requiredDocuments || []).map((d) =>
            extractDriveImageIds(d?.description || ""),
          ),
        ].flat();
        if (imageIds.length > 0) {
          const title = `${checklistToDel.taskContent}_${checklistToDel.visaCode}`;
          const folderPaths = ["설정관리", "요건 및 제출서류", title];
          cleanupMarkdownImages(imageIds, title, folderPaths).catch(
            console.error,
          );
        }
      }

      await deleteDoc(doc(db, "task_checklists", id));
      reloadTaskChecklists().catch(console.error);
      setToast({ message: "체크리스트가 삭제되었습니다.", type: "success" });
      setDeleteChecklistConfirmId(null);
    } catch (error) {
      console.error("Error deleting checklist:", error);
      setToast({ message: "삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteAllChecklists = async () => {
    setIsDeleting(true);
    try {
      const deletePromises = taskChecklists.map((checklist) =>
        deleteDoc(doc(db, "task_checklists", checklist.id)),
      );
      await Promise.allSettled(deletePromises);
      reloadTaskChecklists().catch(console.error);
      setToast({
        message: "모든 체크리스트가 삭제되었습니다.",
        type: "success",
      });
      setDeleteAllChecklistsConfirm(false);
    } catch (error) {
      console.error("Error deleting all checklists:", error);
      setToast({ message: "삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveChecklistsBackup = async () => {
    setIsDeleting(true);
    try {
      // 1. Delete all existing backup items in the subcollection 'items'
      const backupCollectionRef = collection(db, "admin_settings", "task_checklists_backup", "items");
      const existingBackupDocs = await getDocs(backupCollectionRef);
      
      const deleteChunks = [];
      const existingDocsArray = existingBackupDocs.docs;
      for (let i = 0; i < existingDocsArray.length; i += 400) {
        const batch = writeBatch(db);
        const chunk = existingDocsArray.slice(i, i + 400);
        chunk.forEach((d) => batch.delete(d.ref));
        deleteChunks.push(batch.commit());
      }
      await Promise.all(deleteChunks);

      // 2. Save new backup items in chunks of 400 to 'items' subcollection
      const backupData = taskChecklists;
      const saveChunks = [];
      for (let i = 0; i < backupData.length; i += 400) {
        const batch = writeBatch(db);
        const chunk = backupData.slice(i, i + 400);
        chunk.forEach((item) => {
          // Use item.id as doc ID to preserve mapping and keep it unique
          const docRef = doc(backupCollectionRef, item.id);
          batch.set(docRef, item);
        });
        saveChunks.push(batch.commit());
      }
      await Promise.all(saveChunks);

      // 3. Save the master backup doc with the metadata and mark as subcollection backup
      await setDoc(doc(db, "admin_settings", "task_checklists_backup"), {
        updatedAt: new Date().toISOString(),
        count: taskChecklists.length,
        isSubcollectionBackup: true,
      });

      setToast({
        message:
          "현재 요건 및 제출서류 데이터가 기본값(백업)으로 저장되었습니다.",
        type: "success",
      });
      setSaveChecklistsBackupConfirm(false);
    } catch (error) {
      console.error("Error saving backup:", error);
      setToast({
        message: "기본값 저장 중 오류가 발생했습니다.",
        type: "error",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreChecklistsBackup = async () => {
    setIsDeleting(true);
    try {
      const backupDoc = await getDoc(
        doc(db, "admin_settings", "task_checklists_backup"),
      );
      if (backupDoc.exists()) {
        const isSubcollection = backupDoc.data().isSubcollectionBackup === true;
        let backupData: any[] = [];

        if (isSubcollection) {
          // Fetch from subcollection
          const backupCollectionRef = collection(db, "admin_settings", "task_checklists_backup", "items");
          const querySnapshot = await getDocs(backupCollectionRef);
          backupData = querySnapshot.docs.map(doc => doc.data());
        } else {
          // Fallback to old format
          backupData = backupDoc.data().data || [];
        }

        if (backupData.length > 0) {
          // Delete existing checklists in batches
          const deleteChunks = [];
          for (let i = 0; i < taskChecklists.length; i += 400) {
            const batch = writeBatch(db);
            const chunk = taskChecklists.slice(i, i + 400);
            chunk.forEach((checklist) => {
              batch.delete(doc(db, "task_checklists", checklist.id));
            });
            deleteChunks.push(batch.commit());
          }
          await Promise.all(deleteChunks);

          // Restore from backup in batches
          const restoreChunks = [];
          for (let i = 0; i < backupData.length; i += 400) {
            const batch = writeBatch(db);
            const chunk = backupData.slice(i, i + 400);
            chunk.forEach((item: any) => {
              const newRef = doc(collection(db, "task_checklists"));
              const { id, ...rest } = item; // remove old id
              
              batch.set(newRef, {
                ...rest,
                createdAt: rest.createdAt || backupDoc.data().updatedAt || new Date().toISOString(),
                updatedAt: rest.updatedAt || backupDoc.data().updatedAt || new Date().toISOString(),
              });
            });
            restoreChunks.push(batch.commit());
          }
          await Promise.all(restoreChunks);

          setToast({
            message: "저장된 기본값으로 복원되었습니다.",
            type: "success",
          });
        } else {
          setToast({
            message: "저장된 기본값 데이터가 비어있습니다.",
            type: "error",
          });
        }
      } else {
        setToast({
          message: "저장된 기본값 데이터가 없습니다.",
          type: "error",
        });
      }
      setRestoreChecklistsConfirm(false);
    } catch (error) {
      console.error("Error restoring backup:", error);
      setToast({
        message: "기본값 복원 중 오류가 발생했습니다.",
        type: "error",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenModal = (user?: UserProfile) => {
    if (user) {
      const userRole: UserRole = user.role || "employee";
      const roleDefaults = normalizeRolePermissionSettings(
        userRole,
        rolePermissions[userRole],
      );
      setSelectedUser(user);
      setFormData({
        ...user,
        bankName: user.bankName || "",
        accountNumber: user.accountNumber || "",
        permissions: {
          ...user.permissions,
          tasksViewMode:
            user.permissions?.tasksViewMode || roleDefaults.tasksViewMode || "all",
          customersViewMode:
            user.permissions?.customersViewMode ||
            roleDefaults.customersViewMode ||
            "all",
          calendarViewMode:
            user.permissions?.calendarViewMode ||
            roleDefaults.calendarViewMode ||
            "all",
          menus: normalizeMenuPermissionsForSave(
            user.permissions?.menus,
            userRole,
            roleDefaults.menus,
          ),
          dashboardCards: {
            ...(roleDefaults.dashboardCards || {}),
            ...(user.permissions?.dashboardCards || {}),
          },
        },
      });
    } else {
      const employeeDefaults = normalizeRolePermissionSettings(
        "employee",
        rolePermissions["employee"],
      );
      setSelectedUser(null);
      setFormData({
        role: "employee",
        displayName: "",
        email: "",
        contact: "",
        zipCode: "",
        address: "",
        detailAddress: "",
        bankName: "",
        accountNumber: "",
        permissions: {
          customers: "read",
          tasks: "read",
          sns: "read",
          tasksViewMode: employeeDefaults.tasksViewMode || "own",
          customersViewMode: employeeDefaults.customersViewMode || "own",
          calendarViewMode: employeeDefaults.calendarViewMode || "own",
          menus: normalizeMenuPermissionsForSave(
            employeeDefaults.menus,
            "employee",
          ),
          dashboardCards: { ...(employeeDefaults.dashboardCards || {}) },
        },
      });
    }
    setStaffStampRecord(null);
    setStaffStampError(null);
    setIsDeleteStampConfirmOpen(false);
    if (user?.uid && isStampAdminRole(profile.role)) {
      void loadSelectedStaffStamp(user.uid);
    }
    setIsModalOpen(true);
  };

  const handleContactChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const formatted = formatPhoneNumber(e.target.value);
    setFormData({ ...formData, contact: formatted });
  };

  const handleAddressComplete = (data: any) => {
    setFormData({
      ...formData,
      zipCode: data.zonecode,
      address: data.address,
    });
    setIsPostcodeOpen(false);
  };

  const handleSaveRoleSettings = async () => {
    try {
      const existingRoleData = rolePermissions[selectedRoleSetting] || {};
      const normalizedMenus = normalizeMenuPermissionsForSave(
        roleSettingsFormData.menus,
        selectedRoleSetting,
        existingRoleData.menus,
      );
      const normalizedRolePayload: RolePermissionSettings = {
        ...existingRoleData,
        ...roleSettingsFormData,
        menus: normalizedMenus,
        dashboardCards: {
          ...(existingRoleData.dashboardCards || {}),
          ...(roleSettingsFormData.dashboardCards || {}),
        },
      };

      await setDoc(
        doc(db, "settings", "rolePermissions"),
        {
          [selectedRoleSetting]: normalizedRolePayload,
        },
        { merge: true },
      );

      setRolePermissions((prev) => ({
        ...prev,
        [selectedRoleSetting]: normalizedRolePayload,
      }));
      setRoleSettingsFormData(normalizedRolePayload);

      const usersQuery = query(
        collection(db, "users"),
        where("role", "==", selectedRoleSetting),
      );
      const usersSnap = await getDocs(usersQuery);

      const updateResults = await Promise.allSettled(
        usersSnap.docs.map((userDoc) => {
          const userData = userDoc.data();
          const mergedPermissions = mergeUserPermissionsForRoleUpdate(
            userData.permissions,
            normalizedRolePayload,
            selectedRoleSetting,
          );
          return updateDoc(userDoc.ref, {
            permissions: mergedPermissions,
          });
        }),
      );

      const failedUpdates = updateResults.filter(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );

      if (failedUpdates.length > 0) {
        failedUpdates.forEach((failed) => {
          handleFirestoreError(failed.reason, OperationType.UPDATE, "users");
        });
        const succeededCount = usersSnap.docs.length - failedUpdates.length;
        setToast({
          message: `역할 설정은 저장되었으나, 사용자 권한 동기화 중 일부 실패했습니다. (성공 ${succeededCount}건 / 실패 ${failedUpdates.length}건)`,
          type: "error",
        });
        return;
      }

      setToast({ message: "권한 설정이 저장되었습니다.", type: "success" });
      setIsRoleSettingsModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, "settings");
      setToast({ message: "권한 설정 저장에 실패했습니다.", type: "error" });
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!saveConfirm) {
      setSaveConfirm(true);
      return;
    }

    if (isSaving) return;
    setIsSaving(true);

    try {
      const dataToSave: any = {
        role: formData.role,
        displayName: formData.displayName,
        email: (formData.email || '').toLowerCase().trim(),
        contact: formData.contact,
        birthDate: formData.birthDate,
        joinDate: formData.joinDate,
        bankName: formData.bankName || '',
        accountNumber: formData.accountNumber || '',
        zipCode: formData.zipCode,
        address: formData.address,
        detailAddress: formData.detailAddress,
        permissions: formData.permissions,
        status: formData.status || "approved",
        approved: true,
      };

      if (profile.role === "admin") {
        dataToSave.baseSalary = formData.baseSalary;
        dataToSave.incentivePercentage = formData.incentivePercentage;
        dataToSave.distributionRate = formData.distributionRate;
      }

      const data = JSON.parse(JSON.stringify(dataToSave));

      if (selectedUser) {
        await updateDoc(doc(db, "users", selectedUser.uid), data);
        setToast({ message: "직원 정보가 수정되었습니다.", type: "success" });
      } else {
        // Create new user document (Note: actual auth creation requires Firebase Auth)
        // For now, we create a placeholder document that will link when they sign in
        const newUid = `user_${Date.now()}`;
        await setDoc(doc(db, "users", newUid), { ...data, uid: newUid, status: "approved", approved: true });
        setToast({ message: "신규 직원이 등록되었습니다. 이제 해당 구글 계정으로 로그인 시 즉시 접속됩니다.", type: "success" });
      }
      setIsModalOpen(false);
      setSaveConfirm(false);
    } catch (error) {
      console.error("Error saving user:", error);
      setToast({ message: "저장 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteUser = async (uid: string) => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, "users", uid));
      setDeleteConfirmId(null);
      setToast({ message: "직원이 삭제되었습니다.", type: "success" });
    } catch (error) {
      console.error("Error deleting user:", error);
      setToast({ message: "삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const [togglingTestAccountUid, setTogglingTestAccountUid] = useState<string | null>(null);

  const handleToggleTestAccount = async (targetUser: UserProfile) => {
    if (profile.role !== "admin") return;
    if (togglingTestAccountUid === targetUser.uid) return;
    const nextValue = !isTestAccountUser(targetUser);
    setTogglingTestAccountUid(targetUser.uid);
    try {
      await updateDoc(doc(db, "users", targetUser.uid), {
        isTestAccount: nextValue,
      });
      setToast({
        message: nextValue
          ? `${targetUser.displayName || targetUser.email} 계정을 테스트 계정으로 지정했습니다.`
          : `${targetUser.displayName || targetUser.email} 계정의 테스트 계정 지정을 해제했습니다.`,
        type: "success",
      });
    } catch (error) {
      console.error("Error toggling test account:", error);
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
      setToast({ message: "테스트 계정 설정 저장 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setTogglingTestAccountUid(null);
    }
  };

  const handleClearTestData = async () => {
    setIsClearingData(true);
    setIsClearDataConfirmOpen(false);
    try {
      // 1. Authoritative backend server wipe using Firebase Admin SDK
      try {
        const token = await auth.currentUser?.getIdToken();
        if (token) {
          const res = await fetch("/api/admin/clear-test-data", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
          });
          if (res.ok) {
            const data = await res.json();
            console.log("[Clear Data] Server wipe successful:", data);
          }
        }
      } catch (srvErr) {
        console.warn("[Clear Data] Server wipe call encountered error, proceeding with client verification:", srvErr);
      }

      // 2. Client-side sweep (secondary verification to ensure local caches and listeners clear)
      const collectionsToClear = [
        "tasks",
        "customers",
        "foreign_job_seekers",
        "customer_documents",
        "notifications",
        "sns_posts",
        "announcements",
        "consultation_logs",
        "task_processing_logs",
        "guide_posts",
        "task_transfer_requests",
        "task_files",
        "counters",
        "deletion_operations",
      ];

      // Explicitly excluding 'settings', 'visa_types', 'visa_task_contents', 'task_checklists', 'document_templates'
      // as requested by the user to preserve configuration data.

      for (const collectionName of collectionsToClear) {
        try {
          const q = query(collection(db, collectionName));
          const snap = await getDocs(q);
          const deletePromises = snap.docs.map((document) =>
            deleteDoc(doc(db, collectionName, document.id)),
          );
          await Promise.allSettled(deletePromises);
        } catch (err) {
          console.error(`Error clearing ${collectionName}:`, err);
        }
      }

      // Delete the entire NAMU_Uploads folder
      try {
        await deleteRootDriveFolder();
      } catch (err) {
        console.error("Error deleting root drive folder:", err);
      }

      setClearDataAlertMessage(
        "데이터가 초기화되었습니다. (파일 포함)",
      );
    } catch (error) {
      console.error("Error clearing data:", error);
      setClearDataAlertMessage("데이터 초기화 중 오류가 발생했습니다.");
    } finally {
      setIsClearingData(false);
    }
  };

  const handleDeleteAllVisaData = async () => {
    setIsDeletingVisaData(true);
    setDeleteVisaDataConfirm(false);
    try {
      const q = query(collection(db, "visa_types"));
      const snap = await getDocs(q);
      for (const docRef of snap.docs) {
        await deleteDoc(doc(db, "visa_types", docRef.id));
      }
      setToast({
        message: "모든 체류자격 데이터가 삭제되었습니다.",
        type: "success",
      });
    } catch (error) {
      console.error("Error deleting visa data:", error);
      setToast({
        message: "데이터 삭제 중 오류가 발생했습니다.",
        type: "error",
      });
    } finally {
      setIsDeletingVisaData(false);
    }
  };

  const handleFileImport = (
    e: React.ChangeEvent<HTMLInputElement>,
    target:
      | "visaTypes"
      | "visaTaskContents"
      | "taskChecklists"
      | "nationalities",
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const data = event.target?.result;
      const workbook = XLSX.read(data, { type: "binary" });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const json = XLSX.utils.sheet_to_json(sheet);

      if (json.length > 0) {
        setImportData(json);
        setImportColumns(Object.keys(json[0] as object));
        setImportTarget(target);
        setImportStep("map");
        setPreviewRows([]);
        setImportSummary(null);

        // Set default mappings based on target
        if (target === "visaTypes") {
          const headers = Object.keys(json[0] as object);
          setVisaImportMode("safe_merge");
          setVisaImportPreview(null);
          setVisaPreviewFilter("all");
          setVisaImportConflictConfirmed(false);
          setVisaImportResult(null);
          setVisaRefreshState("idle");
          setVisaRefreshError("");
          setColumnMapping({
            ...getAutoVisaColumnMapping(headers),
          });
        } else if (target === "visaTaskContents") {
          setColumnMapping({
            content: "업무내용",
          });
        } else if (target === "nationalities") {
          const headers = Object.keys(json[0] as object);
          
          const findUnambiguousMatch = (headersList: string[], candidates: string[]) => {
            const lowerCandidates = candidates.map(c => c.toLowerCase());
            const matches = headersList.filter(h => lowerCandidates.includes(h.trim().toLowerCase()));
            if (matches.length === 1) {
              return matches[0];
            }
            return "";
          };

          const suggestedName = findUnambiguousMatch(headers, ["국적명", "국가명"]);
          const suggestedEnglishName = findUnambiguousMatch(headers, ["영문명", "englishName", "English Name", "Nationality"]);
          const suggestedMrzCode = findUnambiguousMatch(headers, ["MRZ", "MRZ 코드", "MRZ Code", "ICAO Code", "국가코드", "MRZ코드"]);

          setColumnMapping({
            name: suggestedName,
            englishName: suggestedEnglishName,
            mrzCode: suggestedMrzCode,
          });
        } else if (target === "taskChecklists") {
          const headers = Object.keys(json[0] as object);

          const findMatch = (headersList: string[], candidates: string[]) => {
            const lowerCandidates = candidates.map(c => c.toLowerCase());
            let match = headersList.find(h => lowerCandidates.includes(h.trim().toLowerCase()));
            if (match) return match;
            match = headersList.find(h => {
              const hLower = h.toLowerCase();
              return candidates.some(c => hLower.includes(c.toLowerCase()));
            });
            return match || "";
          };

          const suggestedCategory = findMatch(headers, ["카테고리", "카테고리ID", "category", "Category", "categoryId"]);
          const suggestedTaskContent = findMatch(headers, ["업무내용", "요건명", "taskContent", "Task Content", "업무", "Task", "requirementName"]);
          const suggestedVisaCode = findMatch(headers, ["체류자격코드", "택일값", "visaCode", "Visa Code", "체류자격", "비자코드", "visa_code", "optionValue"]);
          const suggestedRequirements = findMatch(headers, ["요건목록", "요건명", "requirements", "Requirements", "요건", "requirementName"]);
          const suggestedRequiredDocuments = findMatch(headers, ["제출서류목록", "제출서류명", "requiredDocuments", "Required Documents", "제출서류", "서류목록", "documentName"]);
          const suggestedMaxExtensionPeriod = findMatch(headers, ["최대연장기간", "maxExtensionPeriod", "Max Extension Period", "연장기간"]);
          const suggestedDefaultFee = findMatch(headers, ["기본수임료", "defaultFee", "Default Fee", "수임료"]);

          setColumnMapping({
            category: suggestedCategory || (headers.includes("카테고리") ? "카테고리" : headers.includes("카테고리ID") ? "카테고리ID" : ""),
            taskContent: suggestedTaskContent || (headers.includes("업무내용") ? "업무내용" : headers.includes("요건명") ? "요건명" : ""),
            visaCode: suggestedVisaCode || (headers.includes("체류자격코드") ? "체류자격코드" : ""),
            requirements: suggestedRequirements || (headers.includes("요건목록") ? "요건목록" : ""),
            requiredDocuments: suggestedRequiredDocuments || (headers.includes("제출서류목록") ? "제출서류목록" : ""),
            maxExtensionPeriod: suggestedMaxExtensionPeriod || (headers.includes("최대연장기간") ? "최대연장기간" : ""),
            defaultFee: suggestedDefaultFee || (headers.includes("기본수임료") ? "기본수임료" : ""),
          });
        }

        setIsImportModalOpen(true);
      }
    };
    reader.readAsBinaryString(file);
    // Reset input
    e.target.value = "";
  };

  const handleExport = (
    target:
      | "visaTypes"
      | "visaTaskContents"
      | "taskChecklists"
      | "nationalities",
  ) => {
    let data: any[] = [];
    let filename = "";

    if (target === "visaTypes") {
      data = formatVisaTypesForExcelExport(visaTypes);
      filename = `체류자격_설정_${format(new Date(), "yyyyMMdd")}.xlsx`;
    } else if (target === "nationalities") {
      data = nationalities.map((n) => ({
        국적명: n.name,
        영문명: n.englishName || "",
        MRZ코드: n.mrzCode || "",
      }));
      filename = `국적명_설정_${format(new Date(), "yyyyMMdd")}.xlsx`;
    } else if (target === "visaTaskContents") {
      data = visaTaskContents.map((v) => ({
        업무내용: v.content,
      }));
      filename = `업무내용_설정_${format(new Date(), "yyyyMMdd")}.xlsx`;
    } else if (target === "taskChecklists") {
      data = taskChecklists.map((v) => {
        const formatItem = (r: ChecklistItem): string => {
          let tags = "";
          if (r.isHeader) {
            tags += "[구분]";
          }
          if (r.requiredIfGroupId) {
            tags += `[요건:${r.requiredIfGroupId}]`;
          }
          if (r.groupId) {
            if (r.groupId.startsWith("+")) {
              tags += `[모두충족:${r.groupId.substring(1)}]`;
            } else {
              tags += `[택일:${r.groupId}]`;
            }
          }
          if (r.isWrittenDoc) {
            tags += "[작성서류]";
          }
          if (r.isAttachedDoc) {
            tags += "[첨부서류]";
          }
          if (r.templateId) {
            tags += `[서식:${r.templateId}]`;
          }
          
          let line = tags ? `${tags} ${r.text}` : r.text;
          if (r.description) {
            line = `${line} (${r.description})`;
          }
          if (r.isMandatory) {
            line = `${line} [필수]`;
          }
          return line;
        };

        return {
          카테고리: v.category || "출입국(VISA)",
          업무내용: v.taskContent,
          체류자격코드: v.visaCode || "",
          요건목록: (v.requirements || []).map(formatItem).join("\n"),
          제출서류목록: (v.requiredDocuments || []).map(formatItem).join("\n"),
          최대연장기간: v.maxExtensionPeriod || "",
          기본수임료: v.defaultFee || 0,
        };
      });
      filename = `요건_및_제출서류_설정_${format(new Date(), "yyyyMMdd")}.xlsx`;
    }

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
    XLSX.writeFile(wb, filename);
    setToast({ message: "파일이 다운로드되었습니다.", type: "success" });
  };

  const handleOpenTemplateModal = (template?: any) => {
    setUploadedDriveFileIds([]);
    if (template) {
      setSelectedTemplate(template);
      setTemplateFormData({
        name: template.name,
        templateKey: template.templateKey || "",
        fileName: template.fileName || "",
        fileData: template.fileData || "",
        fileType: template.fileType || "",
        category: template.category || "출입국(VISA)",
        linkedTaskContent: template.linkedTaskContent || "",
        isDefault: !!template.isDefault,
        driveFileId: template.driveFileId,
        driveFolderId: template.driveFolderId,
        files:
          template.files ||
          (template.fileData
            ? [
                {
                  fileName: template.fileName,
                  fileData: template.fileData,
                  fileType: template.fileType,
                  driveFileId: template.driveFileId,
                  driveFolderId: template.driveFolderId,
                },
              ]
            : []),
      });
    } else {
      setSelectedTemplate(null);
      setTemplateFormData({
        name: "",
        templateKey: "",
        fileName: "",
        fileData: "",
        fileType: "",
        category: "출입국(VISA)",
        linkedTaskContent: "",
        isDefault: false,
        driveFileId: undefined,
        driveFolderId: undefined,
        files: [],
      });
    }
    setIsTemplateModalOpen(true);
  };

  const handleCloseTemplateModal = async () => {
    setIsTemplateModalOpen(false);
    for (const fileId of uploadedDriveFileIds) {
      try {
        await deleteFileFromDrive(fileId);
      } catch (e) {}
    }
    setUploadedDriveFileIds([]);
    if (selectedTemplate?.id) {
      invalidateStaffPdfPresenceCache(selectedTemplate.id);
    } else {
      invalidateStaffPdfPresenceCache();
    }
    setStaffPdfPresenceVersion((v) => v + 1);
  };

  const handleRemoveTemplateFileItem = async (index: number) => {
    const fileToRemove = templateFormData.files[index];
    if (
      fileToRemove.driveFileId &&
      uploadedDriveFileIds.includes(fileToRemove.driveFileId)
    ) {
      try {
        await deleteFileFromDrive(fileToRemove.driveFileId);
      } catch (e) {}
      setUploadedDriveFileIds((prev) =>
        prev.filter((id) => id !== fileToRemove.driveFileId),
      );
    }

    const newFiles = [...templateFormData.files];
    newFiles.splice(index, 1);

    setTemplateFormData({
      ...templateFormData,
      files: newFiles,
      fileName: newFiles.length > 0 ? newFiles[0].fileName : "",
      fileData: newFiles.length > 0 ? newFiles[0].fileData : "",
      fileType: newFiles.length > 0 ? newFiles[0].fileType : "",
      driveFileId: newFiles.length > 0 ? newFiles[0].driveFileId : undefined,
      driveFolderId:
        newFiles.length > 0 ? newFiles[0].driveFolderId : undefined,
    });
  };

  const handleRemoveTemplateFile = async () => {
    if (
      templateFormData.driveFileId &&
      uploadedDriveFileIds.includes(templateFormData.driveFileId)
    ) {
      try {
        await deleteFileFromDrive(templateFormData.driveFileId);
      } catch (e) {}
      setUploadedDriveFileIds((prev) =>
        prev.filter((id) => id !== templateFormData.driveFileId),
      );
    }
    setTemplateFormData({
      ...templateFormData,
      fileName: "",
      fileData: "",
      fileType: "",
      driveFileId: undefined,
      driveFolderId: undefined,
    });
  };

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement> | React.DragEvent,
    fileCategory: "pdf" | "hwp" | "word" | "write_pdf",
  ) => {
    let file: File | undefined;
    if ("target" in e && e.target instanceof HTMLInputElement) {
      file = e.target.files?.[0];
    } else if ("dataTransfer" in e) {
      e.preventDefault();
      setIsDraggingTemplate(false);
      file = e.dataTransfer.files?.[0];
    }

    if (!file) return;

    let templateName = templateFormData.name;
    if (!templateName || !templateName.trim()) {
      templateName =
        file.name.substring(0, file.name.lastIndexOf(".")) || file.name;
      setTemplateFormData((prev: any) => ({ ...prev, name: templateName }));
    }

    // Size limit check
    const MAX_SIZE = 1000 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setToast({
        message: `파일 크기가 너무 큽니다. (최대 1GB 지원. 현재: ${(file.size / (1024 * 1024)).toFixed(1)}MB)`,
        type: "error",
      });
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    const abortController = new AbortController();
    uploadAbortControllerRef.current = abortController;
    try {
      const driveFile = await uploadTemplateToDrive(
        file,
        templateFormData.category,
        templateName || "Untitled Template",
        (progress) => setUploadProgress(progress),
        abortController.signal,
      );

      setUploadedDriveFileIds((prev) => [...prev, driveFile.id]);

      setTemplateFormData((prev: any) => {
        const updatedFiles = [...(prev.files || [])];
        const existingIdx = updatedFiles.findIndex(
          (f: any) => f.fileCategory === fileCategory,
        );

        const fileData = {
          fileName: file.name,
          fileType: file.type,
          fileData: driveFile.id ? `/api/drive-action?action=GET_IMAGE&fileId=${driveFile.id}` : (driveFile.webViewLink || ""),
          driveFileId: driveFile.id,
          driveFolderId: driveFile.folderId,
          fileCategory,
        };

        if (existingIdx >= 0) {
          updatedFiles[existingIdx] = {
            ...updatedFiles[existingIdx],
            ...fileData,
          };
        } else {
          updatedFiles.push(fileData);
        }

        return {
          ...prev,
          name: prev.name || templateName,
          files: updatedFiles,
          // Legacy fallback
          fileName: updatedFiles.length > 0 ? updatedFiles[0].fileName : "",
          fileType: updatedFiles.length > 0 ? updatedFiles[0].fileType : "",
          fileData: updatedFiles.length > 0 ? updatedFiles[0].fileData : "",
          driveFileId:
            updatedFiles.length > 0 ? updatedFiles[0].driveFileId : "",
          driveFolderId:
            updatedFiles.length > 0 ? updatedFiles[0].driveFolderId : "",
        };
      });

      setToast({
        message: "서식이 업로드되었습니다.",
        type: "success",
      });
    } catch (error: any) {
      if (error.message === "Upload cancelled") {
        return;
      }
      console.error("Error uploading template:", error);
      setToast({
        message: `서식 업로드 실패: ${error.message}`,
        type: "error",
      });
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDragOverTemplate = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingTemplate(true);
  };

  const handleDragLeaveTemplate = () => {
    setIsDraggingTemplate(false);
  };

  const handleSaveTemplate = async () => {
    if (!templateFormData.name || templateFormData.files.length === 0) {
      setToast({
        message: "서식 이름과 파일을 모두 입력해주세요.",
        type: "error",
      });
      return;
    }

    setIsSaving(true);
    try {
      const data = {
        ...templateFormData,
        templateKey: templateFormData.templateKey || selectedTemplate?.templateKey || "",
        updatedAt: new Date().toISOString(),
      };

      let savedTemplateId = selectedTemplate?.id || "";
      if (selectedTemplate) {
        const existingDriveIds = selectedTemplate.files
          ? selectedTemplate.files
              .map((f: any) => f.driveFileId)
              .filter(Boolean)
          : selectedTemplate.driveFileId
            ? [selectedTemplate.driveFileId]
            : [];

        const currentDriveIds = templateFormData.files
          .map((f) => f.driveFileId)
          .filter(Boolean);

        for (const oldId of existingDriveIds) {
          if (!currentDriveIds.includes(oldId)) {
            try {
              await deleteFileFromDrive(oldId);
            } catch (e) {}
          }
        }
        const pickEffectivePdf = (filesList: any[] | undefined, fallbackDoc?: any) => {
          const list = Array.isArray(filesList) ? filesList : [];
          const isPdf = (f: any) => {
            if (!f || (f.fileCategory !== "write_pdf" && f.fileCategory !== "pdf")) return false;
            const name = String(f.fileName || "").trim().toLowerCase();
            if (name && name.includes(".") && !name.endsWith(".pdf")) return false;
            return !!(f.driveFileId || f.fileData);
          };
          const found =
            list.find((f: any) => f.fileCategory === "write_pdf" && isPdf(f)) ||
            list.find((f: any) => f.fileCategory === "pdf" && isPdf(f));
          if (found) {
            return {
              category: found.fileCategory,
              driveFileId: found.driveFileId || "",
              fileData: found.fileData ? `${found.fileData.length}:${found.fileData.slice(0, 64)}` : "",
              fileName: found.fileName || "",
            };
          }
          if (list.length === 0 && fallbackDoc && (fallbackDoc.driveFileId || fallbackDoc.fileData)) {
            return {
              category: "legacy",
              driveFileId: fallbackDoc.driveFileId || "",
              fileData: fallbackDoc.fileData ? `${fallbackDoc.fileData.length}:${fallbackDoc.fileData.slice(0, 64)}` : "",
              fileName: fallbackDoc.fileName || "",
            };
          }
          return null;
        };

        const prevPdf = pickEffectivePdf(selectedTemplate.files, selectedTemplate);
        const nextPdf = pickEffectivePdf(templateFormData.files);
        const pdfReplaced = JSON.stringify(prevPdf) !== JSON.stringify(nextPdf) && nextPdf !== null;

        const dataToSave: any = {
          ...data,
          ...(pdfReplaced
            ? {
                needsCoordinateReview: true,
                templateReplacedAt: new Date().toISOString(),
              }
            : {}),
        };

        await setDoc(doc(db, "document_templates", selectedTemplate.id), dataToSave, {
          merge: true,
        });

        invalidateProductionPdfMappingCache(selectedTemplate.id);
        if (data.templateKey && data.templateKey !== selectedTemplate.id) {
          invalidateProductionPdfMappingCache(data.templateKey);
        }
        if (selectedTemplate.templateKey && selectedTemplate.templateKey !== selectedTemplate.id) {
          invalidateProductionPdfMappingCache(selectedTemplate.templateKey);
        }
        savedTemplateId = selectedTemplate.id;
        setToast({
          message: pdfReplaced
            ? "서식이 교체되었습니다. 좌표를 확인해주세요"
            : "서식이 수정되었습니다.",
          type: "success",
        });
      } else {
        const categoryTemplates = allTemplatesList.filter(
          (t) =>
            t.category === templateFormData.category ||
            (!t.category && templateFormData.category === "출입국(VISA)") ||
            (t.category &&
              ![
                "출입국(VISA)",
                "인허가",
                "기업인증",
                "토지보상",
                "기타",
              ].includes(t.category) &&
              templateFormData.category === "기타"),
        );
        const maxOrder = categoryTemplates.reduce(
          (max, t) => Math.max(max, t.order || 0),
          0,
        );
        const newDocRef = await addDoc(collection(db, "document_templates"), {
          ...data,
          order: categoryTemplates.length > 0 ? maxOrder + 1 : 0,
          createdAt: new Date().toISOString(),
        });
        savedTemplateId = newDocRef.id;
        setToast({ message: "신규 서식이 등록되었습니다.", type: "success" });
      }

      // Sync default template status to task config and remove duplicate defaults for the same task
      if (templateFormData.linkedTaskContent) {
        await syncTaskDefaultTemplate({
          taskContent: templateFormData.linkedTaskContent,
          templateId: savedTemplateId,
          templateKey: data.templateKey || savedTemplateId,
          templateName: data.name,
          isDefault: !!templateFormData.isDefault,
          userProfile: profile,
          visaTaskContents: visaTaskContents || []
        });
      }

      const currentDriveIds = templateFormData.files
        .map((f) => f.driveFileId)
        .filter(Boolean);
      const filesToDelete = uploadedDriveFileIds.filter(
        (id) => !currentDriveIds.includes(id),
      );
      for (const fileId of filesToDelete) {
        try {
          await deleteFileFromDrive(fileId);
        } catch (e) {}
      }
      setUploadedDriveFileIds([]);
      setIsTemplateModalOpen(false);
      loadDriveTemplates();
    } catch (error) {
      console.error("Error saving template:", error);
      setToast({ message: "저장 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    setIsDeleting(true);
    try {
      const template =
        allTemplatesList.find((t: any) => t.id === id) ||
        driveTemplates.find((t: any) => t.id === id) ||
        (await getDoc(doc(db, "document_templates", id))).data();

      // Optimistically remove from state so the card disappears immediately
      const matchIds = new Set<string>();
      matchIds.add(id);
      if (template?.id) matchIds.add(template.id);
      if (template?.driveFileId) matchIds.add(template.driveFileId);
      if (template?.files && Array.isArray(template.files)) {
        template.files.forEach((f: any) => {
          if (f.driveFileId) matchIds.add(f.driveFileId);
        });
      }

      setTemplates((prev: any[]) =>
        prev.filter((t: any) => !matchIds.has(t.id) && !matchIds.has(t.driveFileId))
      );
      setDriveTemplates((prev: any[]) =>
        prev.filter((dt: any) => !matchIds.has(dt.id) && !matchIds.has(dt.driveFileId))
      );

      if (template) {
        try {
          if (template.files && template.files.length > 0) {
            for (const f of template.files) {
              if (f.driveFileId) {
                try {
                  await deleteFileFromDrive(f.driveFileId);
                } catch (e) {
                  console.error("Failed to delete file from Drive:", f.driveFileId, e);
                }
              }
            }
          }
          if (template.driveFileId) {
            try {
              await deleteFileFromDrive(template.driveFileId);
            } catch (e) {
              console.error("Failed to delete driveFileId from Drive:", template.driveFileId, e);
            }
          } else if (template.id && driveTemplates.some((dt: any) => dt.id === template.id)) {
            try {
              await deleteFileFromDrive(template.id);
            } catch (e) {
              console.error("Failed to delete template.id from Drive:", template.id, e);
            }
          }
        } catch (driveErr) {
          console.error("Failed to delete from Drive:", driveErr);
        }
      }

      await deleteDoc(doc(db, "document_templates", id));
      if (template?.id && template.id !== id) {
        try {
          await deleteDoc(doc(db, "document_templates", template.id));
        } catch (e) {}
      }

      setToast({ message: "서식이 삭제되었습니다.", type: "success" });
      setDeleteTemplateConfirmId(null);
      if (reloadTemplates) {
        await reloadTemplates();
      }
      loadDriveTemplates();
    } catch (error) {
      console.error("Error deleting template:", error);
      setToast({ message: "삭제 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsDeleting(false);
    }
  };

  const downloadTemplate = (template: any) => {
    if (template.files && template.files.length > 0) {
      const downloadableFiles = template.files.filter(
        (f: any) =>
          f.fileCategory !== "write_pdf" &&
          (f.useFor === "both" ||
            f.useFor === "download" ||
            f.useFor === "download_1" ||
            f.useFor === "download_2"),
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
        downloadAuthenticatedDriveFile(fileToDownload.driveFileId, fileToDownload.fileName, fileToDownload.webViewLink)
          .catch((err) => console.error("[AdminSettings] template download failed:", err));
        return;
      } else if (
        fileToDownload.fileData &&
        fileToDownload.fileData.startsWith("http")
      ) {
        openAuthenticatedDriveFile(fileToDownload.fileData, undefined, {
          name: fileToDownload.fileName || template.name,
          mimeType: fileToDownload.mimeType,
        });
        return;
      } else if (fileToDownload.fileData) {
        const link = document.createElement("a");
        link.href = fileToDownload.fileData;
        link.download = fileToDownload.fileName;
        link.click();
        return;
      }
    }

    if (template.driveFileId) {
      downloadAuthenticatedDriveFile(template.driveFileId, template.fileName, template.webViewLink)
        .catch((err) => console.error("[AdminSettings] template download failed:", err));
      return;
    }

    if (template.fileData && template.fileData.startsWith("http")) {
      openAuthenticatedDriveFile(template.fileData, undefined, {
        name: template.fileName || template.name,
        mimeType: template.mimeType,
      });
      return;
    }

    if (template.fileData) {
      const link = document.createElement("a");
      link.href = template.fileData;
      link.download = template.fileName;
      link.click();
    }
  };
  const getDuplicateColumnsError = () => {
    if (importTarget !== "nationalities") return null;
    const selected: string[] = [];
    if (columnMapping.name) selected.push(columnMapping.name);
    if (columnMapping.englishName) selected.push(columnMapping.englishName);
    if (columnMapping.mrzCode) selected.push(columnMapping.mrzCode);
    
    const unique = new Set(selected);
    if (unique.size !== selected.length) {
      return "동일한 열을 두 개 이상의 항목에 중복 매핑할 수 없습니다.";
    }
    return null;
  };

  const handleGoToPreview = () => {
    const dupErr = getDuplicateColumnsError();
    if (dupErr) {
      setToast({ message: dupErr, type: "error" });
      return;
    }
    if (!columnMapping.name) {
      setToast({ message: "국적명 열을 선택해주세요.", type: "error" });
      return;
    }

    const rows: any[] = [];
    let validCount = 0;
    let readyDuplicateCount = 0;
    let readyWithoutMrzCount = 0;
    let invalidCount = 0;

    importData.forEach((row, index) => {
      const rowNum = index + 1;
      const name = String(row[columnMapping.name] || "").trim();
      
      const englishName = columnMapping.englishName
        ? String(row[columnMapping.englishName] || "").trim()
        : "";
      
      const rawMrz = columnMapping.mrzCode
        ? String(row[columnMapping.mrzCode] || "").trim()
        : "";
      
      const mrzCode = rawMrz.trim().toUpperCase();

      let status: "ready" | "ready_duplicate" | "ready_without_mrz" | "blocking_error" = "ready";
      let message = "가져오기 가능";
      let field = "";
      let actionLabel = "가져오기";
      let preservedMrz = "";
      
      let dupType = "";
      let matchingRows: number[] = [];
      let matchingDb: string[] = [];
      let plannedAction = "";

      if (!name) {
        status = "blocking_error";
        field = "국적명";
        message = "필수 항목인 국적명이 비어 있습니다.";
        actionLabel = "오류 제외 (가져오기 스킵)";
        invalidCount++;
      } else {
        const lowerName = name.toLowerCase();
        const lowerEng = englishName.toLowerCase();

        const isMrzProvided = !!rawMrz.trim();
        const isMrzValid = isMrzProvided ? /^[A-Z]{3}$/.test(mrzCode) : false;

        // Find matches in the existing database nationalities
        const matchingDbNats = nationalities.filter((dbNat) => {
          const dbName = dbNat.name.trim().toLowerCase();
          const dbEng = (dbNat.englishName || "").trim().toLowerCase();
          const dbMrz = (dbNat.mrzCode || "").trim().toUpperCase();
          const dbMrzValid = dbMrz ? /^[A-Z]{3}$/.test(dbMrz) : false;

          const matchK = dbName === lowerName;
          const matchE = !!lowerEng && !!dbEng && dbEng === lowerEng;
          const matchM = isMrzValid && dbMrzValid && dbMrz === mrzCode;

          return matchK || matchE || matchM;
        });

        // Search for duplicates in the imported file itself
        let isFileDup = false;
        let isNameFileDup = false;
        let isEngFileDup = false;
        let isMrzFileDup = false;
        let isExactFileDup = false;

        importData.forEach((otherRow, otherIndex) => {
          const otherRowNum = otherIndex + 1;
          if (otherRowNum === rowNum) return;

          const oName = String(otherRow[columnMapping.name] || "").trim();
          const oEng = columnMapping.englishName ? String(otherRow[columnMapping.englishName] || "").trim() : "";
          const oRawMrz = columnMapping.mrzCode ? String(otherRow[columnMapping.mrzCode] || "").trim() : "";
          const oMrz = oRawMrz.trim().toUpperCase();
          const oMrzValid = oMrz ? /^[A-Z]{3}$/.test(oMrz) : false;

          if (!oName) return;

          const matchK = oName.toLowerCase() === lowerName;
          const matchE = !!lowerEng && !!oEng && oEng.toLowerCase() === lowerEng;
          const matchM = isMrzValid && oMrzValid && oMrz === mrzCode;

          if (matchK || matchE || matchM) {
            matchingRows.push(otherRowNum);
            isFileDup = true;
            if (matchK) isNameFileDup = true;
            if (matchE) isEngFileDup = true;
            if (matchM) isMrzFileDup = true;
            
            const exactName = matchK;
            const exactEng = (!lowerEng && !oEng) || matchE;
            const exactMrz = (!mrzCode && !oMrz) || matchM;
            if (exactName && exactEng && exactMrz) {
              isExactFileDup = true;
            }
          }
        });

        // Add matching database records descriptions
        matchingDbNats.forEach((dbNat) => {
          matchingDb.push(`${dbNat.name} (${dbNat.englishName || "N/A"})${dbNat.mrzCode ? ` [${dbNat.mrzCode}]` : ""}`);
        });

        let targetDbId = "";
        let actionType: "create" | "update" = "create";

        if (importMode === "overwrite") {
          if (matchingDbNats.length === 1) {
            // A. Exactly one deterministic existing target
            const targetDbNat = matchingDbNats[0];
            const targetValidMrz = (targetDbNat.mrzCode && /^[A-Z]{3}$/.test(targetDbNat.mrzCode.trim().toUpperCase()))
              ? targetDbNat.mrzCode.trim().toUpperCase()
              : "";

            status = "ready";
            actionType = "update";
            targetDbId = targetDbNat.id;

            if (isMrzProvided && isMrzValid) {
              preservedMrz = mrzCode;
              message = "기존 레코드 정보를 새 값으로 업데이트합니다.";
              actionLabel = "기존 레코드 업데이트";
              validCount++;
            } else if (isMrzProvided && !isMrzValid) {
              // B. Incoming invalid MRZ code
              preservedMrz = targetValidMrz;
              message = targetValidMrz 
                ? `업로드된 MRZ 코드 '${rawMrz}' 형식이 올바르지 않아 기존에 등록된 올바른 MRZ 코드 '${targetValidMrz}'를 그대로 유지합니다. 입력한 MRZ 값은 무시됩니다.`
                : `업로드된 MRZ 코드 '${rawMrz}' 형식이 올바르지 않고 기존 레코드에도 올바른 MRZ 코드가 없어 미설정으로 업데이트합니다.`;
              actionLabel = "기존 MRZ 유지하며 업데이트";
              validCount++;
            } else {
              // C. Incoming blank MRZ code
              preservedMrz = targetValidMrz;
              message = targetValidMrz 
                ? `업로드된 MRZ 코드가 비어 있어 기존에 등록된 올바른 MRZ 코드 '${targetValidMrz}'를 그대로 유지합니다.`
                : "업로드된 MRZ 코드가 비어 있고 기존 레코드에도 MRZ 코드가 없어 미설정으로 업데이트합니다.";
              actionLabel = "기존 MRZ 유지하며 업데이트";
              validCount++;
            }
          } else if (matchingDbNats.length > 1) {
            // C. Multiple possible existing targets
            status = "ready_duplicate";
            dupType = "복수 매칭";
            plannedAction = "중복 후보로 별도 저장됩니다. 기존 후보들은 모두 그대로 안전하게 보존됩니다.";
            message = `일치하는 기존 데이터가 여러 개 존재하여, 기존 레코드를 손상시키지 않기 위해 새로운 중복 후보로 별도 저장합니다.`;
            actionLabel = "중복 후보로 가져오기";
            readyDuplicateCount++;
            preservedMrz = isMrzProvided && isMrzValid ? mrzCode : "";
          } else {
            // B. No existing target
            targetDbId = "";
            actionType = "create";

            if (isMrzProvided && isMrzValid) {
              status = "ready";
              preservedMrz = mrzCode;
              message = "새로운 국적 레코드를 등록합니다.";
              actionLabel = "가져오기";
              validCount++;
            } else if (isMrzProvided && !isMrzValid) {
              // D. New record with invalid MRZ code
              status = "ready_without_mrz";
              preservedMrz = "";
              message = "MRZ 코드 형식 오류 — 국적은 신규 저장되며 MRZ 코드는 미설정으로 처리됩니다.";
              actionLabel = "MRZ 코드 제외하고 가져오기";
              readyWithoutMrzCount++;
            } else {
              status = "ready";
              preservedMrz = "";
              message = "MRZ 코드가 없는 새로운 국적 레코드를 등록합니다.";
              actionLabel = "가져오기";
              validCount++;
            }
          }
        } else {
          // APPEND MODE
          if (isMrzProvided && !isMrzValid) {
            const matchedDbNatsByName = nationalities.filter(n => n.name.trim().toLowerCase() === lowerName);
            if (matchedDbNatsByName.length === 1 && matchedDbNatsByName[0].mrzCode && /^[A-Z]{3}$/.test(matchedDbNatsByName[0].mrzCode.trim().toUpperCase())) {
              status = "ready";
              preservedMrz = matchedDbNatsByName[0].mrzCode.trim().toUpperCase();
              field = "MRZ 코드";
              message = `업로드된 MRZ 코드 '${mrzCode}' 형식이 올바르지 않아 기존에 등록된 올바른 MRZ 코드 '${matchedDbNatsByName[0].mrzCode}'를 그대로 유지합니다. 입력한 MRZ 값은 무시됩니다.`;
              actionLabel = "기존 MRZ 유지하며 가져오기";
              validCount++;
            } else {
              status = "ready_without_mrz";
              field = "MRZ 코드";
              message = "MRZ 코드 형식 오류 — 국적은 저장되며 MRZ 코드는 미설정으로 처리됩니다.";
              actionLabel = "MRZ 코드 제외하고 가져오기";
              readyWithoutMrzCount++;
            }
          } else {
            const hasDbMatch = matchingDbNats.length > 0;
            if (hasDbMatch || isFileDup) {
              status = "ready_duplicate";
              actionLabel = "중복 후보로 가져오기";
              readyDuplicateCount++;

              const isNameDup = matchingDbNats.some(n => n.name.trim().toLowerCase() === lowerName) || isNameFileDup;
              const isEngDup = matchingDbNats.some(n => (n.englishName || "").trim().toLowerCase() === lowerEng) || isEngFileDup;
              const isMrzDup = matchingDbNats.some(n => (n.mrzCode || "").trim().toUpperCase() === mrzCode) || isMrzFileDup;
              const isExactDup = (matchingDbNats.some(n => n.name.trim().toLowerCase() === lowerName && (n.englishName || "").trim().toLowerCase() === lowerEng && (n.mrzCode || "").trim().toUpperCase() === mrzCode)) || isExactFileDup;

              if (isExactDup) {
                dupType = "완전 동일 행";
              } else {
                const activeCount = (isNameDup ? 1 : 0) + (isEngDup ? 1 : 0) + (isMrzDup ? 1 : 0);
                if (activeCount > 1) {
                  dupType = "복수 중복";
                } else if (isNameDup) {
                  dupType = "국적명 중복";
                } else if (isEngDup) {
                  dupType = "영문명 중복";
                } else if (isMrzDup) {
                  dupType = "MRZ 코드 중복";
                }
              }
              plannedAction = "중복 후보로 별도 저장됩니다. 여권 OCR에서 여러 후보가 검색되면 사용자가 선택합니다.";
              
              const dupParts: string[] = [];
              if (isNameDup) dupParts.push("국적명");
              if (isEngDup) dupParts.push("영문명");
              if (isMrzDup) dupParts.push("MRZ 코드");
              message = `동일한 ${dupParts.join(", ")}을(를) 사용하는 국적이 있습니다. ${plannedAction}`;
              preservedMrz = isMrzProvided && isMrzValid ? mrzCode : "";
            } else {
              status = "ready";
              actionLabel = "가져오기";
              validCount++;
              preservedMrz = isMrzProvided && isMrzValid ? mrzCode : "";
            }
          }
        }

        rows.push({
          rowNumber: rowNum,
          name,
          englishName,
          mrzCode: preservedMrz || (status !== "ready_without_mrz" ? mrzCode : ""),
          originalMrzCode: rawMrz,
          status,
          message,
          field,
          actionLabel,
          dupType,
          matchingRows,
          matchingDb,
          plannedAction,
          targetDbId,
          actionType,
        });
      }
    });

    setPreviewRows(rows);
    setPreviewFilter("all");
    setImportResult(null);
    setImportSummary({
      totalRows: importData.length,
      validRows: validCount,
      readyDuplicateRows: readyDuplicateCount,
      readyWithoutMrzRows: readyWithoutMrzCount,
      invalidRows: invalidCount,
      duplicateRows: readyDuplicateCount,
      importedRows: 0,
      skippedRows: invalidCount,
    });
    setImportStep("preview");
  };

  const handleGoToVisaPreview = (overrideMode?: VisaImportMode) => {
    if (!columnMapping.code) {
      setToast({ message: "신약호 열을 선택해주세요.", type: "error" });
      return;
    }
    const modeToUse = overrideMode || visaImportMode;
    const mapping: VisaColumnMapping = {
      code: columnMapping.code || "",
      category: columnMapping.category || "",
      stayType: columnMapping.stayType || "",
      name: columnMapping.name || "",
      stayPeriod: columnMapping.stayPeriod || "",
      description: columnMapping.description || "",
      parentCode: columnMapping.parentCode || "",
      checklistFallbackBlockedTaskContents:
        columnMapping.checklistFallbackBlockedTaskContents || "",
      activityScope: columnMapping.activityScope || "",
      applicablePersons: columnMapping.applicablePersons || "",
    };
    const preview = buildVisaImportPreview({
      rawRows: importData,
      columnMapping: mapping,
      mode: modeToUse,
      existingVisaTypes: visaTypes,
      taskChecklists,
    });
    setVisaImportPreview(preview);
    setVisaPreviewFilter("all");
    setVisaImportConflictConfirmed(false);
    setImportStep("preview");
  };

  const handleRetryVisaRefresh = async () => {
    setVisaRefreshState("loading");
    setVisaRefreshError("");
    try {
      firestoreReadManager.invalidate("master:visa_types");
      await reloadVisaTypes({ throwOnError: true });
      setVisaRefreshState("success");
      setToast({
        message: "체류자격 목록이 최신 데이터로 새로고침되었습니다.",
        type: "success",
      });
    } catch (refreshErr: any) {
      console.error("체류자격 새로고침 재시도 오류:", refreshErr);
      setVisaRefreshState("failed");
      setVisaRefreshError(
        refreshErr?.message ||
          "목록 새로고침에 실패했습니다. 네트워크 상태를 확인 후 다시 시도해주세요.",
      );
      setToast({
        message: "목록 새로고침에 실패했습니다.",
        type: "error",
      });
    }
  };

  const handleProcessImport = async () => {
    if (isImporting || !importTarget) return;

    // Validate mapping based on target
    if (importTarget === "visaTypes") {
      if (!columnMapping.code) {
        setToast({ message: "신약호 열을 선택해주세요.", type: "error" });
        return;
      }
      if (!visaImportPreview) {
        handleGoToVisaPreview();
        return;
      }
      if (visaImportPreview.hasBlockingIssues) {
        setToast({
          message:
            "중복 신약호 또는 잘못된 상위 체류자격 설정이 있어 저장할 수 없습니다. 엑셀 데이터를 먼저 수정해주세요.",
          type: "error",
        });
        return;
      }
      if (visaImportPreview.hasWarnings && !visaImportConflictConfirmed) {
        setToast({
          message: "주의 사항을 확인한 후 체크박스를 선택해주세요.",
          type: "error",
        });
        return;
      }

      setIsImporting(true);
      setImportProgress(0);
      setVisaRefreshState("idle");
      setVisaRefreshError("");

      let newSaved = 0;
      let updatedSaved = 0;
      let unchangedSkipped = 0;
      const failedRows: { rowNumber: number; code: string; error: string }[] = [];

      try {
        const rowsToProcess = visaImportPreview.rows;
        const total = Math.max(rowsToProcess.length, 1);
        const nowIso = new Date().toISOString();

        for (let i = 0; i < rowsToProcess.length; i++) {
          const row = rowsToProcess[i];
          setImportProgress(Math.min(100, Math.round(((i + 1) / total) * 100)));
          if (i % 5 === 0) {
            await new Promise((r) => setTimeout(r, 0));
          }

          if (row.status === "unchanged") {
            unchangedSkipped++;
            continue;
          }

          if (row.status === "update" && row.existingDocId && row.writePayload) {
            try {
              await setDoc(
                doc(db, "visa_types", row.existingDocId),
                {
                  ...row.writePayload,
                  updatedAt: nowIso,
                },
                { merge: true },
              );
              updatedSaved++;
            } catch (err: any) {
              failedRows.push({
                rowNumber: row.rowNumber,
                code: row.code,
                error: err?.message || String(err),
              });
            }
          } else if (row.status === "new" && row.writePayload) {
            try {
              await addDoc(collection(db, "visa_types"), {
                ...row.writePayload,
                createdAt: nowIso,
                updatedAt: nowIso,
              });
              newSaved++;
            } catch (err: any) {
              failedRows.push({
                rowNumber: row.rowNumber,
                code: row.code,
                error: err?.message || String(err),
              });
            }
          }
        }

        setVisaImportResult({
          mode: visaImportPreview.mode,
          newSaved,
          updatedSaved,
          unchangedSkipped,
          keptExistingCount: visaImportPreview.summary.keptExistingCount,
          failedRows,
        });
        setImportStep("result");

        // Separate refresh step from Firestore save so refresh failure never triggers re-save
        setVisaRefreshState("loading");
        try {
          firestoreReadManager.invalidate("master:visa_types");
          await reloadVisaTypes({ throwOnError: true });
          setVisaRefreshState("success");
          setToast({
            message:
              failedRows.length > 0
                ? `체류자격 저장 완료 (신규 ${newSaved}건, 수정 ${updatedSaved}건, 실패 ${failedRows.length}건)`
                : `체류자격 안전 반영 완료 (신규 ${newSaved}건, 수정 ${updatedSaved}건, 변경없음 ${unchangedSkipped}건)`,
            type: failedRows.length > 0 ? "info" : "success",
          });
        } catch (refreshErr: any) {
          console.error("체류자격 저장 후 목록 새로고침 실패:", refreshErr);
          setVisaRefreshState("failed");
          setVisaRefreshError(
            refreshErr?.message ||
              "저장은 완료되었으나 화면 목록 새로고침에 실패했습니다.",
          );
          setToast({
            message:
              "Firestore 저장은 완료되었으나 화면 새로고침에 실패했습니다. 새로고침만 다시 시도해주세요.",
            type: "info",
          });
        }
      } catch (error) {
        console.error("Error importing visa types:", error);
        setToast({
          message: "체류자격 가져오기 중 오류가 발생했습니다.",
          type: "error",
        });
      } finally {
        setIsImporting(false);
      }
      return;
    }
    if (importTarget === "visaTaskContents" && !columnMapping.content) {
      setToast({ message: "업무내용 열을 선택해주세요.", type: "error" });
      return;
    }
    if (importTarget === "nationalities" && !columnMapping.name) {
      setToast({ message: "국적명 열을 선택해주세요.", type: "error" });
      return;
    }
    if (
      importTarget === "taskChecklists" &&
      (!columnMapping.taskContent || !columnMapping.visaCode)
    ) {
      setToast({
        message: "업무내용과 체류자격코드 열을 선택해주세요.",
        type: "error",
      });
      return;
    }

    if (importTarget === "nationalities") {
      setIsImporting(true);
      try {
        let importedNormalCount = 0;
        let importedDuplicateCount = 0;
        let importedWithoutMrzCount = 0;
        let updatedCount = 0;
        let invalidSkippedCount = 0;
        let firestoreFailures: { rowNumber: number; error: string }[] = [];
        let manualCorrectionRows: number[] = [];
        let duplicateCandidateRows: any[] = [];

        const importedNamesSet = new Set<string>();

        const q = query(collection(db, "nationalities"));
        const snap = await getDocs(q);
        const currentDbNationalities = snap.docs.map(d => ({ id: d.id, ...d.data() } as any));

        // Redefined Overwrite progress phases:
        // 0% to 10%: preparing and validating the write plan
        setImportProgress(0);
        await new Promise(r => setTimeout(r, 50));
        setImportProgress(5);
        await new Promise(r => setTimeout(r, 50));
        setImportProgress(10);
 
         let index = 0;
         const total = previewRows.length;
 
         for (const row of previewRows) {
           index++;
           const calculatedProgress = 10 + Math.round((index / total) * 90);
           setImportProgress(Math.min(100, calculatedProgress));
 
           // Responsive UI Yielding: yield to event loop every 5 rows to allow browser/paint updates without blocking
           if (index % 5 === 0) {
             await new Promise(r => setTimeout(r, 0));
           }
 
           if (row.status === "blocking_error") {
             invalidSkippedCount++;
             continue;
           }
 
           if (row.status === "ready_without_mrz") {
             manualCorrectionRows.push(row.rowNumber);
           }
 
           if (row.status === "ready_duplicate") {
             duplicateCandidateRows.push({
               rowNumber: row.rowNumber,
               name: row.name,
               englishName: row.englishName,
               mrzCode: row.mrzCode || "",
               dupType: row.dupType || "중복",
               matchingDb: row.matchingDb || [],
             });
           }
 
           const lowerName = row.name.trim().toLowerCase();
           importedNamesSet.add(lowerName);
 
           try {
             if (row.actionType === "update" && row.targetDbId) {
               // A. Exactly one deterministic existing target: Update that record, preserve ID, merge-safe update
               await setDoc(doc(db, "nationalities", row.targetDbId), {
                 name: row.name,
                 englishName: row.englishName,
                 mrzCode: row.mrzCode || "",
                 updatedAt: new Date().toISOString(),
               }, { merge: true });
               updatedCount++;
             } else {
               // B. Create a new nationality record
               await addDoc(collection(db, "nationalities"), {
                 name: row.name,
                 englishName: row.englishName,
                 mrzCode: row.status === "ready_without_mrz" ? "" : (row.mrzCode || ""),
                 createdAt: new Date().toISOString(),
               });
 
               if (row.status === "ready_duplicate") {
                 importedDuplicateCount++;
               } else if (row.status === "ready_without_mrz") {
                 importedWithoutMrzCount++;
               } else {
                 importedNormalCount++;
               }
             }
           } catch (err: any) {
             console.error("Firestore write failure for row:", row.rowNumber, err);
             firestoreFailures.push({
               rowNumber: row.rowNumber,
               error: err.message || String(err),
             });
           }
         }

        const totalCompletedVal = importedNormalCount + importedDuplicateCount + importedWithoutMrzCount + updatedCount;

        setImportResult({
          importedNormal: importedNormalCount,
          importedDuplicate: importedDuplicateCount,
          importedWithoutMrz: importedWithoutMrzCount,
          updated: updatedCount,
          invalidSkipped: invalidSkippedCount,
          failures: firestoreFailures,
          totalCompleted: totalCompletedVal,
          manualCorrectionRows,
          duplicateCandidateRows,
          importedWithMrz: importedNormalCount + importedDuplicateCount,
          importedWithoutMrzCount: importedWithoutMrzCount,
          duplicateSkipped: 0,
        } as any);

        setToast({
          message: `가져오기 처리가 완료되었습니다. (성공: ${totalCompletedVal}개)`,
          type: firestoreFailures.length > 0 ? "info" : "success"
        });

        setImportStep("result");
      } catch (error) {
        console.error("Error importing nationalities:", error);
        setToast({ message: "가져오기 중 오류가 발생했습니다.", type: "error" });
      } finally {
        setIsImporting(false);
      }
      return;
    }

    setIsImporting(true);
    try {
      const collectionName =
        importTarget === "visaTaskContents"
          ? "visa_task_contents"
          : "task_checklists";

      if (importMode === "overwrite") {
        const q = query(collection(db, collectionName));
        const snap = await getDocs(q);
        let delIndex = 0;
        const delTotal = snap.docs.length;
        setImportProgress(0);
        for (const docRef of snap.docs) {
          await deleteDoc(doc(db, collectionName, docRef.id));
          delIndex++;
          setImportProgress(Math.min(99, Math.round((delIndex / delTotal) * 20)));
          await new Promise(r => setTimeout(r, 2));
        }
      }

      let index = 0;
      const total = importData.length;
      setImportProgress(importMode === "overwrite" ? 20 : 0);

      for (const row of importData) {
        index++;
        const calculatedProgress = importMode === "overwrite"
          ? 20 + Math.round((index / total) * 80)
          : Math.round((index / total) * 100);
        setImportProgress(Math.min(100, calculatedProgress));
        await new Promise(r => setTimeout(r, 5));

        if (importTarget === "visaTaskContents") {
          const content = String(row[columnMapping.content] || "").trim();
          if (content) {
            await addDoc(collection(db, "visa_task_contents"), {
              content,
              order: visaTaskContents.length + 1,
              createdAt: new Date().toISOString(),
            });
          }
        } else if (importTarget === "taskChecklists") {
          const taskContent = String(
            row[columnMapping.taskContent] || "",
          ).trim();
          const visaCode = String(row[columnMapping.visaCode] || "").trim();
          const category = String(row[columnMapping.category] || "출입국(VISA)").trim();
          const maxExtensionPeriod = String(row[columnMapping.maxExtensionPeriod] || "").trim();
          const defaultFeeVal = row[columnMapping.defaultFee];
          const defaultFee = defaultFeeVal !== undefined && defaultFeeVal !== "" ? Number(defaultFeeVal) : undefined;

          if (taskContent) {
            // Parse requirements and documents from string
            const parseSingleLine = (lineStr: string, idx: number): ChecklistItem => {
              let text = lineStr.trim();

              let isHeader = false;
              let isMandatory = false;
              let isWrittenDoc = false;
              let isAttachedDoc = false;
              let groupId: string | undefined = undefined;
              let requiredIfGroupId: string | undefined = undefined;
              let templateId: string | undefined = undefined;
              let description: string | undefined = undefined;

              // 1. [구분] 또는 [헤더]
              if (/\[(?:구분|헤더)\]/.test(text)) {
                isHeader = true;
                text = text.replace(/\[(?:구분|헤더)\]/g, "").trim();
              }

              // 2. [필수]
              if (/\[필수\]/.test(text)) {
                isMandatory = true;
                text = text.replace(/\[필수\]/g, "").trim();
              }

              // 3. [작성서류]
              if (/\[작성서류\]/.test(text)) {
                isWrittenDoc = true;
                text = text.replace(/\[작성서류\]/g, "").trim();
              }

              // 4. [첨부서류]
              if (/\[첨부서류\]/.test(text)) {
                isAttachedDoc = true;
                text = text.replace(/\[첨부서류\]/g, "").trim();
              }

              // 5. [요건:그룹ID]
              const reqMatch = text.match(/\[요건:([^\]]+)\]/);
              if (reqMatch) {
                requiredIfGroupId = reqMatch[1];
                text = text.replace(/\[요건:[^\]]+\]/g, "").trim();
              }

              // 6. [택일:그룹ID] or [모두충족:그룹ID] or [그룹:그룹ID]
              const groupMatch = text.match(/\[(?:택일|그룹|모두충족):([^\]]+)\]/);
              if (groupMatch) {
                const matchedTag = groupMatch[0];
                const rawId = groupMatch[1];
                if (matchedTag.includes("모두충족")) {
                  groupId = "+" + rawId;
                } else {
                  groupId = rawId;
                }
                text = text.replace(/\[(?:택일|그룹|모두충족):[^\]]+\]/g, "").trim();
              }

              // 7. [서식:서식ID]
              const templateMatch = text.match(/\[서식:([^\]]+)\]/);
              if (templateMatch) {
                templateId = templateMatch[1];
                text = text.replace(/\[서식:[^\]]+\]/g, "").trim();
              }

              // 8. (설명)
              const descMatch = text.match(/\(([^)]+)\)$/);
              if (descMatch) {
                description = descMatch[1];
                text = text.substring(0, text.lastIndexOf(descMatch[0])).trim();
              } else {
                const generalDescMatch = text.match(/\(([^)]+)\)/);
                if (generalDescMatch) {
                  description = generalDescMatch[1];
                  text = text.replace(generalDescMatch[0], "").trim();
                }
              }

              text = text.replace(/\s+/g, " ").trim();

              const item: ChecklistItem = {
                id: `import_${idx}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                text,
                isMandatory,
              };
              if (isHeader) item.isHeader = true;
              if (isWrittenDoc) item.isWrittenDoc = true;
              if (isAttachedDoc) item.isAttachedDoc = true;
              if (groupId) item.groupId = groupId;
              if (requiredIfGroupId) item.requiredIfGroupId = requiredIfGroupId;
              if (templateId) item.templateId = templateId;
              if (description) item.description = description;

              return item;
            };

            const parseItems = (str: string): ChecklistItem[] => {
              if (!str) return [];
              return str
                .split("\n")
                .map(line => line.trim())
                .filter(Boolean)
                .map((line, idx) => parseSingleLine(line, idx));
            };

            const checklistData = JSON.parse(
              JSON.stringify({
                category,
                taskContent,
                visaCode,
                requirements: parseItems(
                  String(row[columnMapping.requirements] || ""),
                ),
                requiredDocuments: parseItems(
                  String(row[columnMapping.requiredDocuments] || ""),
                ),
                maxExtensionPeriod,
                defaultFee,
                createdAt: new Date().toISOString(),
              })
            );
            await addDoc(collection(db, "task_checklists"), checklistData);
          }
        }
      }

      if (importTarget === "taskChecklists") {
        reloadTaskChecklists().catch(console.error);
      }

      setToast({
        message: "데이터가 성공적으로 임포트되었습니다.",
        type: "success",
      });
      setIsImportModalOpen(false);
      setImportData([]);
      setImportMode("append");
      setImportTarget(null);
    } catch (error) {
      console.error("Error importing data:", error);
      setToast({ message: "임포트 중 오류가 발생했습니다.", type: "error" });
    } finally {
      setIsImporting(false);
    }
  };

  if (profile.role !== "admin") {
    return (
      <div className="flex flex-col items-center justify-center p-20 text-center space-y-4">
        <div className="p-6 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-full">
          <Lock size={48} />
        </div>
        <h3 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">
          접근 권한이 없습니다.
        </h3>
        <p className="text-neutral-500 dark:text-neutral-400">
          이 페이지는 최고관리자만 접근할 수 있습니다.
        </p>
      </div>
    );
  }

  const sectionTitle =
    activeTab === "users"
      ? "직원관리"
      : activeTab === "visa"
        ? "업무설정"
        : activeTab === "templates"
          ? "서식관리"
          : activeTab === "dashboard"
            ? "대시보드 관리"
            : activeTab === "ocr"
              ? "문서인식"
              : "데이터 관리";

  return (
    <div className="space-y-8">
      <input
        type="file"
        ref={backupFileInputRef}
        className="hidden"
        accept=".xlsx"
        onChange={handleAdminExcelUpload}
      />

      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-neutral-900 dark:text-white">
          {sectionTitle}
        </h2>
      </div>

      {activeTab === "users" && (
        <div className="bg-white dark:bg-neutral-900 p-8 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <div>
              <div className="flex items-center gap-3">
                <h3 className="text-xl font-bold dark:text-white">
                  직원 및 권한 관리
                </h3>
              </div>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                직원 등록 및 시스템 접근 권한을 설정합니다.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {profile.role === "admin" && (
                <button
                  onClick={() => setIsRoleSettingsModalOpen(true)}
                  className="flex items-center gap-2 bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300 px-4 py-2 rounded-xl font-bold hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                >
                  권한별 설정
                </button>
              )}
              <button
                type="button"
                onClick={() => handleOpenModal()}
                title="직원 등록"
                aria-label="직원 등록"
                className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <Plus size={20} />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-neutral-100 dark:border-neutral-800">
                  <th className="py-4 px-4 text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                    직원명
                  </th>
                  <th className="py-4 px-4 text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                    연락처
                  </th>
                  <th
                    className="py-4 px-4 text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider cursor-pointer hover:text-blue-600 transition-colors"
                    onClick={() => handleSort("joinDate")}
                  >
                    <div className="flex items-center gap-1">
                      입사일자
                      {sortConfig?.key === "joinDate" ? (
                        sortConfig.direction === "asc" ? (
                          <ChevronUp size={14} />
                        ) : (
                          <ChevronDown size={14} />
                        )
                      ) : (
                        <ChevronDown
                          size={14}
                          className="opacity-0 group-hover:opacity-100"
                        />
                      )}
                    </div>
                  </th>
                  <th className="py-4 px-4 text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                    권한
                  </th>
                  <th className="py-4 px-4 text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider">
                    테스트 계정
                  </th>
                  <th className="py-4 px-4 text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider text-right">
                    관리
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-50 dark:divide-neutral-800">
                {sortedUsers.map((user, uIdx) => {
                  const isTest = isTestAccountUser(user);
                  const isToggling = togglingTestAccountUid === user.uid;
                  return (
                  <tr
                    key={user.uid ? `usr-${user.uid}-${uIdx}` : `usr-${uIdx}`}
                    className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 transition-colors group"
                  >
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center text-blue-600 dark:text-blue-400 font-bold text-xs overflow-hidden">
                          {user.photoURL ? (
                            <img
                              src={user.photoURL || undefined}
                              alt={user.displayName}
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : user.displayName ? (
                            user.displayName[0]
                          ) : (
                            "?"
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-sm dark:text-white">
                              {user.displayName || "이름 없음"}
                            </span>
                            {isTest && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                                테스트
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-neutral-500 dark:text-neutral-400">
                            {user.email}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-4 text-sm text-neutral-500 dark:text-neutral-400">
                      {user.contact || "-"}
                    </td>
                    <td className="py-4 px-4 text-sm text-neutral-500 dark:text-neutral-400 font-mono">
                      {user.joinDate || "-"}
                    </td>
                    <td className="py-4 px-4">
                      <span
                        className={cn(
                          "text-[10px] px-2 py-0.5 rounded-full font-bold",
                          user.role === "admin"
                            ? "bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-400"
                            : user.role === "manager"
                              ? "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400"
                              : "bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-400",
                        )}
                      >
                        {user.role === "admin"
                          ? "Admin"
                          : user.role === "manager"
                            ? "관리자"
                            : "사원"}
                      </span>
                    </td>
                    <td className="py-4 px-4">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isTest}
                        aria-label={`${user.displayName || user.email} 테스트 계정 토글`}
                        disabled={profile.role !== "admin" || isToggling}
                        onClick={() => handleToggleTestAccount(user)}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none",
                          isTest
                            ? "bg-neutral-600 dark:bg-neutral-400"
                            : "bg-neutral-200 dark:bg-neutral-700",
                          profile.role !== "admin" || isToggling
                            ? "opacity-50 cursor-not-allowed"
                            : "cursor-pointer",
                        )}
                        title={
                          profile.role === "admin"
                            ? isTest
                              ? "테스트 계정 해제"
                              : "테스트 계정으로 설정"
                            : "관리자만 변경할 수 있습니다"
                        }
                      >
                        <span
                          className={cn(
                            "inline-block h-3.5 w-3.5 transform rounded-full bg-white dark:bg-neutral-900 transition-transform shadow-sm",
                            isTest ? "translate-x-4" : "translate-x-1",
                          )}
                        />
                      </button>
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => handleOpenModal(user)}
                          className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors"
                        >
                          <Edit2 size={16} />
                        </button>
                        {user.uid !== profile.uid && (
                          <button
                            onClick={() => setDeleteConfirmId(user.uid)}
                            className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === "ocr" && (
        <DocumentRecognitionSettings profile={profile} />
      )}

      {activeTab === "merge" && profile.role === "admin" && (
        <AdminCustomerMergePanel profile={profile} setToast={setToast} />
      )}

      {activeTab === "data" && (
        isDataMergeOpen && profile.role === "admin" ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setIsDataMergeOpen(false)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-sm font-bold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <ArrowLeft size={16} />
              데이터 관리로 돌아가기
            </button>
            <AdminCustomerMergePanel profile={profile} setToast={setToast} />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Group 1: 엑셀 내려받기 / 엑셀 가져오기 */}
            <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm divide-y divide-neutral-100 dark:divide-neutral-800 overflow-hidden">
              <button
                type="button"
                onClick={handleExcelDownload}
                className="w-full px-6 py-5 flex items-center gap-4 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer"
              >
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Download size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-neutral-900 dark:text-white">
                    엑셀 내려받기
                  </div>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                    고객과 업무 데이터를 문서 ID가 포함된 엑셀(.xlsx) 백업 파일로 내려받습니다.
                  </p>
                </div>
                <ChevronRight size={18} className="text-neutral-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => backupFileInputRef.current?.click()}
                disabled={isAnalyzingExcelRestore}
                className="w-full px-6 py-5 flex items-center gap-4 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="w-11 h-11 rounded-2xl bg-sky-50 text-sky-600 dark:bg-sky-900/20 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <Upload size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-neutral-900 dark:text-white">
                    엑셀 가져오기
                  </div>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                    {isAnalyzingExcelRestore
                      ? "엑셀 파일의 고객·업무 시트를 분석하고 있습니다..."
                      : "백업 엑셀(.xlsx)의 고객·업무 시트를 분석하고 중복을 확인한 뒤 복원합니다."}
                  </p>
                </div>
                <ChevronRight size={18} className="text-neutral-400 shrink-0" />
              </button>
            </div>

            {/* Group 2: 중복 고객 합치기 / 고객 이름 맞추기 / 프로필 사진 동기화 */}
            <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm divide-y divide-neutral-100 dark:divide-neutral-800 overflow-hidden">
              {profile.role === "admin" && (
                <button
                  type="button"
                  onClick={() => setIsDataMergeOpen(true)}
                  className="w-full px-6 py-5 flex items-center gap-4 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Users size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-neutral-900 dark:text-white">
                      중복 고객 합치기
                    </div>
                    <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                      등록번호·여권번호·이름+연락처가 같은 중복 고객을 찾아 백업 후 하나로 합칩니다.
                    </p>
                  </div>
                  <ChevronRight size={18} className="text-neutral-400 shrink-0" />
                </button>
              )}

              {profile.role === "admin" && (
                <button
                  type="button"
                  onClick={() => setIsCustomerNameSyncOpen(true)}
                  className="w-full px-6 py-5 flex items-center gap-4 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-900/20 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <UserCheck size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-neutral-900 dark:text-white">
                      고객 이름 맞추기
                    </div>
                    <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                      고객 이름과 최근 수정 업무의 이름이 다른 항목을 미리 확인하고 선택한 고객만 맞춥니다.
                    </p>
                  </div>
                  <ChevronRight size={18} className="text-neutral-400 shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={handleRunProfilePhotoMigration}
                disabled={isMigratingPhotos}
                className="w-full px-6 py-5 flex items-center gap-4 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-900/20 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Camera size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-neutral-900 dark:text-white">
                    프로필 사진 동기화
                  </div>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                    {isMigratingPhotos
                      ? photoMigrationProgress ||
                        "기존 업무 파일의 프로필 사진을 동기화하고 있습니다..."
                      : "기존 업무 파일에 저장된 프로필 사진을 고객과 구직자 문서에 일괄 반영합니다."}
                  </p>
                </div>
                {isMigratingPhotos ? (
                  <RotateCw
                    size={18}
                    className="text-amber-500 animate-spin shrink-0"
                  />
                ) : (
                  <ChevronRight
                    size={18}
                    className="text-neutral-400 shrink-0"
                  />
                )}
              </button>
            </div>

            {/* Group 3: 데이터 초기화 (빨간 글씨로 분리) */}
            <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-red-200/80 dark:border-red-900/50 shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setIsClearDataConfirmOpen(true)}
                disabled={isClearingData}
                className="w-full px-6 py-5 flex items-center gap-4 text-left hover:bg-red-50/50 dark:hover:bg-red-950/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400 flex items-center justify-center shrink-0">
                  <Trash2 size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-red-600 dark:text-red-400">
                    데이터 초기화
                  </div>
                  <p className="text-sm text-red-500/90 dark:text-red-400/80 mt-0.5 truncate">
                    {isClearingData
                      ? "운영 데이터를 초기화하고 있습니다..."
                      : "설정·체류자격·체크리스트·서식을 제외한 고객·업무·구직자·첨부파일 기록을 모두 삭제합니다."}
                  </p>
                </div>
                <ChevronRight size={18} className="text-red-400 shrink-0" />
              </button>
            </div>
          </div>
        )
      )}

      {activeTab === "templates" && (
        <div className="bg-white dark:bg-neutral-900 p-8 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h3 className="text-xl font-bold dark:text-white">서식관리</h3>
              <p className="text-sm text-neutral-500 dark:text-neutral-400"></p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleOpenTemplateModal()}
                className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none"
                title="추가"
              >
                <Plus size={20} />
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {["출입국(VISA)", "인허가", "기업인증", "토지보상", "기타"].map(
              (category, catIdx) => {
                let categoryTemplates = allTemplatesList.filter((t) => {
                  if (category === "출입국(VISA)") {
                    return t.category === category || !t.category;
                  }
                  if (category === "기타") {
                    return (
                      t.category === category ||
                      (t.category &&
                        ![
                          "출입국(VISA)",
                          "인허가",
                          "기업인증",
                          "토지보상",
                          "기타",
                        ].includes(t.category))
                    );
                  }
                  return t.category === category;
                });

                if (templateOrder[category]) {
                  const orderedIds = templateOrder[category];
                  categoryTemplates = orderedIds
                    .map((id) => categoryTemplates.find((t) => t.id === id))
                    .filter(Boolean)
                    .concat(
                      categoryTemplates.filter(
                        (t) => !orderedIds.includes(t.id),
                      ),
                    );
                }
                const isExpanded = expandedSections[`template_${category}`];
                return (
                  <div
                    key={`tmpl-cat-${category}-${catIdx}`}
                    className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden"
                  >
                    <button
                      onClick={() => toggleSection(`template_${category}`)}
                      className="w-full flex items-center justify-between p-6 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <h4 className="text-lg font-bold dark:text-white">
                          {category}
                        </h4>
                        <span className="px-2.5 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 text-xs font-bold rounded-full">
                          {categoryTemplates.length}
                        </span>
                      </div>
                      {isExpanded ? (
                        <ChevronUp size={20} className="text-neutral-400" />
                      ) : (
                        <ChevronDown size={20} className="text-neutral-400" />
                      )}
                    </button>

                    <AnimatePresence>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="border-t border-neutral-100 dark:border-neutral-800"
                        >
                          <div className="p-6">
                            <DndContext
                              sensors={sensors}
                              collisionDetection={closestCenter}
                              onDragEnd={(event) =>
                                handleDragEndTemplate(
                                  event,
                                  category,
                                  categoryTemplates,
                                )
                              }
                            >
                              <SortableContext
                                items={categoryTemplates.map((t) => t.id)}
                                strategy={rectSortingStrategy}
                              >
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                  {categoryTemplates.map((template) => (
                                    <SortableTemplateItem
                                      key={template.id}
                                      template={template}
                                      handleOpenTemplateModal={
                                        handleOpenTemplateModal
                                      }
                                      setDeleteTemplateConfirmId={
                                        setDeleteTemplateConfirmId
                                      }
                                      downloadTemplate={downloadTemplate}
                                      hasStaffPdf={staffPdfTemplateIds.has(template.id)}
                                      onToast={(message: string, type?: any) =>
                                        setToast({ message, type: type || "info" })
                                      }
                                      onOpenCoordinateEditor={(entry: any) => {
                                        setEditorTemplateEntry(entry);
                                      }}
                                    />
                                  ))}
                                  {categoryTemplates.length === 0 && (
                                    <div className="col-span-full py-10 text-center text-neutral-400 border-2 border-dashed border-neutral-200 dark:border-neutral-800 rounded-3xl">
                                      <p>등록된 서식이 없습니다.</p>
                                    </div>
                                  )}
                                </div>
                              </SortableContext>
                            </DndContext>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              },
            )}
          </div>
        </div>
      )}

      {activeTab === "dashboard" && (
        <div className="space-y-6">
          {/* Card 1: 대시보드 설정 */}
          <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
            <div
              onClick={() => toggleSection("dashboardSettingsCard")}
              className="w-full flex items-center justify-between p-6 bg-neutral-50 dark:bg-neutral-800/50 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left cursor-pointer"
            >
              <div>
                <h3 className="text-lg font-bold dark:text-white">
                  대시보드 설정
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  대시보드 및 시스템의 전반적인 설정을 변경합니다.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSaveDashboardSettings();
                  }}
                  disabled={isSavingDashboard}
                  title="저장"
                  className="p-2.5 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors text-xs disabled:opacity-50 flex items-center justify-center shrink-0"
                >
                  {isSavingDashboard ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Save size={16} />
                  )}
                </button>
                {expandedSections["dashboardSettingsCard"] ? (
                  <ChevronUp size={20} className="text-neutral-400" />
                ) : (
                  <ChevronDown size={20} className="text-neutral-400" />
                )}
              </div>
            </div>

            {expandedSections["dashboardSettingsCard"] && (
              <div className="p-6 border-t border-neutral-200 dark:border-neutral-800 space-y-6 max-w-2xl">
                <div className="grid grid-cols-[200px_1fr] items-center gap-4 py-4 border-b border-neutral-100 dark:border-neutral-800">
                  <div>
                    <label className="font-bold text-neutral-800 dark:text-neutral-200 text-sm">
                      회사 로고명 (상단 타이틀)
                    </label>
                    <p className="text-xs text-neutral-500">
                      사이드바 좌측 상단에 표시되는 이름
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={dashboardSettings.companyName || ""}
                      placeholder="회사 로고명 입력"
                      onChange={(e) =>
                        setDashboardSettings((prev) => ({
                          ...prev,
                          companyName: e.target.value,
                        }))
                      }
                      className="w-full max-w-sm p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-[200px_1fr] items-center gap-4 py-4 border-b border-neutral-100 dark:border-neutral-800">
                  <div>
                    <label className="font-bold text-neutral-800 dark:text-neutral-200 text-sm">
                      체류자격 만료
                    </label>
                    <p className="text-xs text-neutral-500">
                      지정된 개월 이내 만료 예정 알림
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max="12"
                      value={dashboardSettings.visaExpiryMonths}
                      onChange={(e) =>
                        setDashboardSettings((prev) => ({
                          ...prev,
                          visaExpiryMonths: Number(e.target.value),
                        }))
                      }
                      className="w-24 p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-right text-sm"
                    />
                    <span className="text-xs text-neutral-500">
                      개월 전부터
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[200px_1fr] items-center gap-4 py-4 border-b border-neutral-100 dark:border-neutral-800">
                  <div>
                    <label className="font-bold text-neutral-800 dark:text-neutral-200 text-sm">
                      업무 제출 마감일
                    </label>
                    <p className="text-xs text-neutral-500">
                      지정된 일수 이내 제출 기한 알림
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={dashboardSettings.deadlineDays}
                      onChange={(e) =>
                        setDashboardSettings((prev) => ({
                          ...prev,
                          deadlineDays: Number(e.target.value),
                        }))
                      }
                      className="w-24 p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-right text-sm"
                    />
                    <span className="text-xs text-neutral-500">일 전부터</span>
                  </div>
                </div>

                <div className="grid grid-cols-[200px_1fr] items-center gap-4 py-4">
                  <div>
                    <label className="font-bold text-neutral-800 dark:text-neutral-200 text-sm">
                      SNS 업로드
                    </label>
                    <p className="text-xs text-neutral-500">
                      지정된 일수 이내 업로드 예정 알림
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={dashboardSettings.snsDays}
                      onChange={(e) =>
                        setDashboardSettings((prev) => ({
                          ...prev,
                          snsDays: Number(e.target.value),
                        }))
                      }
                      className="w-24 p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-right text-sm"
                    />
                    <span className="text-xs text-neutral-500">일 전부터</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Card 2: 하이코리아 바로가기 설정 */}
          <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
            <div
              onClick={() => toggleSection("hikoreaShortcutsCard")}
              className="w-full flex items-center justify-between p-6 bg-neutral-50 dark:bg-neutral-800/50 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left cursor-pointer"
            >
              <div>
                <h3 className="text-lg font-bold dark:text-white">
                  하이코리아 바로가기 설정
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  대시보드 공지사항 상단에 노출되는 바로가기(하이퍼링크)
                  항목들을 추가하거나 수정하고, 순서를 변경합니다.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSaveDashboardSettings();
                  }}
                  disabled={isSavingDashboard}
                  title="저장"
                  className="p-2.5 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors text-xs disabled:opacity-50 flex items-center justify-center shrink-0"
                >
                  {isSavingDashboard ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Save size={16} />
                  )}
                </button>
                {expandedSections["hikoreaShortcutsCard"] ? (
                  <ChevronUp size={20} className="text-neutral-400" />
                ) : (
                  <ChevronDown size={20} className="text-neutral-400" />
                )}
              </div>
            </div>

            {expandedSections["hikoreaShortcutsCard"] && (
              <div className="p-6 border-t border-neutral-200 dark:border-neutral-800 space-y-6">
                {/* Add/Edit Form */}
                <div className="bg-neutral-50 dark:bg-neutral-800/20 border border-neutral-200 dark:border-neutral-800/80 rounded-2xl p-5">
                  <h4 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 mb-4 flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span>
                    {editingShortcutId
                      ? "바로가기 항목 수정"
                      : "새 바로가기 항목 추가"}
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1.5">
                        바로가기 이름
                      </label>
                      <input
                        type="text"
                        placeholder="예: 전자민원, 방문예약"
                        value={newShortcutTitle}
                        onChange={(e) => setNewShortcutTitle(e.target.value)}
                        className="w-full p-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1.5">
                        연결 주소 (URL)
                      </label>
                      <input
                        type="text"
                        placeholder="예: https://www.hikorea.go.kr/..."
                        value={newShortcutUrl}
                        onChange={(e) => setNewShortcutUrl(e.target.value)}
                        className="w-full p-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 mt-4">
                    {editingShortcutId && (
                      <button
                        onClick={handleCancelEditShortcut}
                        className="px-4 py-2 bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 font-bold rounded-xl text-xs transition-colors"
                      >
                        취소
                      </button>
                    )}
                    <button
                      onClick={handleAddOrUpdateShortcut}
                      title={editingShortcutId ? "수정 완료" : "추가하기"}
                      className="p-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition-colors shadow-xs flex items-center justify-center shrink-0"
                    >
                      {editingShortcutId ? <Save size={16} /> : <Plus size={16} />}
                    </button>
                  </div>
                </div>

                {/* Shortcuts List */}
                <div className="space-y-2">
                  <span className="text-xs font-bold text-neutral-400 dark:text-neutral-500 block mb-2">
                    목록 (드래그하여 순서 변경 가능)
                  </span>
                  {!dashboardSettings.hikoreaShortcuts ||
                  dashboardSettings.hikoreaShortcuts.length === 0 ? (
                    <div className="text-center py-8 bg-neutral-50 dark:bg-neutral-800/10 rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 text-sm text-neutral-400 dark:text-neutral-500">
                      등록된 바로가기 항목이 없습니다.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {dashboardSettings.hikoreaShortcuts.map(
                        (shortcut: any, index: number) => (
                          <div
                            key={shortcut.id ? `hk-sc-${shortcut.id}-${index}` : `hk-sc-${index}`}
                            draggable
                            onDragStart={(e) => handleDragStart(e, index)}
                            onDragOver={(e) => handleDragOver(e, index)}
                            onDrop={(e) => handleDrop(e, index)}
                            className="flex items-center justify-between p-3.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl hover:border-blue-200 dark:hover:border-blue-800 hover:shadow-xs transition-all cursor-move group"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {/* Drag handle icon */}
                              <div className="text-neutral-350 dark:text-neutral-600 group-hover:text-blue-500 transition-colors">
                                <GripVertical size={16} />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                                  {shortcut.title}
                                </p>
                                <a
                                  href={shortcut.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs text-blue-500 dark:text-blue-400 hover:underline truncate block"
                                >
                                  {shortcut.url}
                                </a>
                              </div>
                            </div>

                            <div className="flex items-center gap-1">
                              {/* Move up / down buttons */}
                              <button
                                onClick={() => handleMoveShortcut(index, "up")}
                                disabled={index === 0}
                                className="p-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-700 disabled:opacity-30 rounded-lg transition-colors"
                                title="위로 이동"
                              >
                                <ChevronUp size={14} />
                              </button>
                              <button
                                onClick={() =>
                                  handleMoveShortcut(index, "down")
                                }
                                disabled={
                                  index ===
                                  dashboardSettings.hikoreaShortcuts.length - 1
                                }
                                className="p-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-700 disabled:opacity-30 rounded-lg transition-colors"
                                title="아래로 이동"
                              >
                                <ChevronDown size={14} />
                              </button>

                              <button
                                onClick={() =>
                                  handleEditShortcutClick(shortcut)
                                }
                                className="ml-1 p-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-400 hover:text-blue-600 rounded-lg transition-colors"
                                title="수정"
                              >
                                <Edit2 size={14} />
                              </button>
                              <button
                                onClick={() =>
                                  handleRemoveShortcut(shortcut.id)
                                }
                                className="p-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-400 hover:text-rose-600 rounded-lg transition-colors"
                                title="삭제"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ),
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "visa" && (
        <div className="space-y-6">
          {["출입국(VISA)", "인허가", "기업인증", "토지보상", "기타"].map(
            (mainCategory, mIdx) => (
              <div
                key={`main-cat-${mainCategory}-${mIdx}`}
                className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden"
              >
                <button
                  onClick={() => toggleSection(`work_cat_${mainCategory}`)}
                  className="w-full flex items-center justify-between p-6 bg-neutral-50 dark:bg-neutral-800/50 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <h2 className="text-xl font-bold dark:text-white">
                      {mainCategory}
                    </h2>
                  </div>
                  {expandedSections[`work_cat_${mainCategory}`] ? (
                    <ChevronUp size={24} className="text-neutral-400" />
                  ) : (
                    <ChevronDown size={24} className="text-neutral-400" />
                  )}
                </button>

                {expandedSections[`work_cat_${mainCategory}`] && (
                  <div className="p-6 space-y-8">
                    {mainCategory === "출입국(VISA)" ? (
                      <>
                        {/* 체류자격(VISA) 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("visaTypes")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  체류자격(VISA) 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  업무 등록 시 선택 가능한 체류자격 목록과
                                  설명을 관리합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["visaTypes"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["visaTypes"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <div className="flex justify-end gap-3 mb-6">
                                <button
                                  onClick={() => handleExport("visaTypes")}
                                  title="엑셀 다운로드"
                                  className="bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 p-3 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors flex items-center justify-center shrink-0"
                                >
                                  <Download size={20} />
                                </button>
                                <label
                                  title="엑셀/CSV 임포트"
                                  className="bg-sky-50 text-sky-500 dark:bg-sky-900/20 dark:text-sky-400 p-3 rounded-xl hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors flex items-center justify-center cursor-pointer shrink-0"
                                >
                                  <Upload size={20} />
                                  <input
                                    type="file"
                                    accept=".csv,.xlsx,.xls"
                                    onChange={(e) =>
                                      handleFileImport(e, "visaTypes")
                                    }
                                    className="hidden"
                                  />
                                </label>
                                <button
                                  onClick={() => handleOpenVisaModal()}
                                  title="체류자격 추가"
                                  className="bg-blue-600 text-white p-3 rounded-xl hover:bg-blue-700 transition-colors flex items-center justify-center shadow-sm shadow-blue-200 dark:shadow-none"
                                >
                                  <Plus size={20} />
                                </button>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className="border-b border-neutral-100 dark:border-neutral-800">
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap text-center">
                                        신약호
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap text-center">
                                        분류
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider text-center whitespace-nowrap">
                                        유형
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        체류자격명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider text-center whitespace-nowrap">
                                        1회에 부여할 수 있는 체류기간 상한
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        설명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider text-right whitespace-nowrap">
                                        관리
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-neutral-50 dark:divide-neutral-800">
                                    {visaTypes.map((visa, vIdx) => (
                                      <tr
                                        key={visa.id ? `visa-${visa.id}-${vIdx}` : `visa-${vIdx}`}
                                        className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 transition-colors group"
                                      >
                                        <td className="py-5 px-4 whitespace-nowrap text-center">
                                          <div className="flex flex-col items-center gap-1">
                                            <span className="font-bold text-sm dark:text-white">
                                              {visa.code}
                                            </span>
                                            {(visa.parentCode ||
                                              (visa.checklistFallbackBlockedTaskContents &&
                                                visa.checklistFallbackBlockedTaskContents.length > 0)) && (
                                              <div className="flex flex-wrap items-center justify-center gap-1">
                                                {visa.parentCode && (
                                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400">
                                                    상위: {visa.parentCode}
                                                  </span>
                                                )}
                                                {visa.checklistFallbackBlockedTaskContents &&
                                                  visa.checklistFallbackBlockedTaskContents.length > 0 && (
                                                    <span
                                                      className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                                      title={`상위 체크리스트 적용 제외 업무: ${visa.checklistFallbackBlockedTaskContents.join(", ")}`}
                                                    >
                                                      제외 {visa.checklistFallbackBlockedTaskContents.length}
                                                    </span>
                                                  )}
                                              </div>
                                            )}
                                          </div>
                                        </td>
                                        <td className="py-5 px-4 text-sm text-neutral-500 dark:text-neutral-400 whitespace-nowrap text-center">
                                          {visa.category}
                                        </td>
                                        <td className="py-5 px-4 text-center">
                                          <span
                                            className={cn(
                                              "inline-block px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap",
                                              visa.stayType === "short"
                                                ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                                : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                                            )}
                                          >
                                            {visa.stayType === "short"
                                              ? "단기"
                                              : "장기"}
                                          </span>
                                        </td>
                                        <td className="py-5 px-4 text-sm font-medium dark:text-white whitespace-nowrap">
                                          {visa.name}
                                        </td>
                                        <td className="py-5 px-4 text-sm text-neutral-500 dark:text-neutral-400 text-center whitespace-nowrap">
                                          {visa.stayPeriod || "-"}
                                        </td>
                                        <td
                                          className="py-5 px-4 text-sm text-neutral-500 dark:text-neutral-400 max-w-[200px] truncate cursor-help"
                                          title={stripMarkdown(
                                            visa.description,
                                          )}
                                        >
                                          {stripMarkdown(visa.description)}
                                        </td>

                                        <td className="py-5 px-4 text-right">
                                          <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <button
                                              onClick={() =>
                                                handleOpenVisaModal(visa)
                                              }
                                              className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors"
                                            >
                                              <Edit2 size={16} />
                                            </button>
                                            <button
                                              onClick={() =>
                                                setDeleteVisaConfirmId(visa.id)
                                              }
                                              className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
                                            >
                                              <Trash2 size={16} />
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    ))}
                                    {visaTypes.length === 0 && (
                                      <tr>
                                        <td
                                          colSpan={7}
                                          className="py-12 text-center text-neutral-500 dark:text-neutral-400"
                                        >
                                          등록된 체류자격이 없습니다.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 국적(Nationality) 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("nationalities")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  국적 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  업무 등록 시 선택 가능한 국적 목록을
                                  관리합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["nationalities"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["nationalities"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <div className="flex justify-end gap-3 mb-6">
                                <button
                                  onClick={() => handleExport("nationalities")}
                                  title="엑셀 다운로드"
                                  className="bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 p-3 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors flex items-center justify-center shrink-0"
                                >
                                  <Download size={20} />
                                </button>
                                <label
                                  title="엑셀/CSV 임포트"
                                  className="bg-sky-50 text-sky-500 dark:bg-sky-900/20 dark:text-sky-400 p-3 rounded-xl hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors flex items-center justify-center cursor-pointer shrink-0"
                                >
                                  <Upload size={20} />
                                  <input
                                    type="file"
                                    accept=".csv,.xlsx,.xls"
                                    onChange={(e) =>
                                      handleFileImport(e, "nationalities")
                                    }
                                    className="hidden"
                                  />
                                </label>
                                <button
                                  onClick={() => handleOpenNationalityModal()}
                                  title="국적 추가"
                                  className="bg-blue-600 text-white p-3 rounded-xl hover:bg-blue-700 transition-colors flex items-center justify-center shadow-sm shadow-blue-200 dark:shadow-none"
                                >
                                  <Plus size={20} />
                                </button>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className="border-b border-neutral-100 dark:border-neutral-800">
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        국적명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        영문명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        MRZ 코드
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider text-right whitespace-nowrap">
                                        관리
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-neutral-50 dark:divide-neutral-800">
                                    {nationalities.map((nationality, nIdx) => (
                                      <tr
                                        key={nationality.id ? `nat-all-${nationality.id}-${nIdx}` : `nat-all-${nIdx}`}
                                        className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 transition-colors group"
                                      >
                                        <td className="py-5 px-4 text-sm font-medium dark:text-white whitespace-nowrap">
                                          {nationality.name}
                                        </td>
                                        <td className="py-5 px-4 text-sm font-medium dark:text-white whitespace-nowrap">
                                          {nationality.englishName}
                                        </td>
                                        <td className="py-5 px-4 text-sm font-medium dark:text-white whitespace-nowrap">
                                          {nationality.mrzCode || <span className="text-neutral-400 italic">미설정</span>}
                                        </td>
                                        <td className="py-5 px-4 text-right">
                                          <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <button
                                              onClick={() =>
                                                handleOpenNationalityModal(
                                                  nationality,
                                                )
                                              }
                                              className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors"
                                            >
                                              <Edit2 size={16} />
                                            </button>
                                            <button
                                              onClick={() =>
                                                setDeleteNationalityConfirmId(
                                                  nationality.id,
                                                )
                                              }
                                              className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
                                            >
                                              <Trash2 size={16} />
                                            </button>
                                          </div>
                                        </td>
                                      </tr>
                                    ))}
                                    {nationalities.length === 0 && (
                                      <tr>
                                        <td
                                          colSpan={4}
                                          className="py-12 text-center text-neutral-500 dark:text-neutral-400"
                                        >
                                          등록된 국적이 없습니다.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 불법체류 다발국가 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden mt-4">
                          <button
                            onClick={() => toggleSection("highRiskCountries")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  불법체류 다발국가 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  국적 설정에 등록된 국가 중 불법체류 다발국가를
                                  지정합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["highRiskCountries"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["highRiskCountries"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <div className="flex justify-between items-center mb-6">
                                <div className="flex items-center gap-2">
                                  <div className="text-sm font-bold text-neutral-500 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700">
                                    {
                                      nationalities.filter((n) => n.isHighRisk)
                                        .length
                                    }
                                    개
                                  </div>
                                  <button
                                    onClick={() => {
                                      setEditingBadgeKey("highRiskDescription");
                                      setBadgeDescriptionText(badgeDescriptions["highRiskDescription"] || "");
                                    }}
                                    className="p-1.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-md transition-colors"
                                    title="설명글 수정"
                                  >
                                    <Edit2 size={16} />
                                  </button>
                                </div>
                                <div className="flex justify-end gap-3">
                                  <div className="w-64">
                                    <SearchableSelect
                                      options={nationalities
                                        .filter((n) => !n.isHighRisk)
                                        .map((n) => ({
                                          value: n.id,
                                          label: `${n.name}${n.englishName ? ` (${n.englishName})` : ""}`,
                                        }))}
                                      value={selectedNewHighRiskNationality}
                                      onChange={(val) =>
                                        setSelectedNewHighRiskNationality(val)
                                      }
                                      placeholder="국적 검색 또는 선택..."
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      selectedNewHighRiskNationality &&
                                      handleToggleHighRisk(
                                        selectedNewHighRiskNationality,
                                        true,
                                      )
                                    }
                                    disabled={!selectedNewHighRiskNationality}
                                    title="추가"
                                    aria-label="추가"
                                    className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                                  >
                                    <Plus size={20} />
                                  </button>
                                </div>
                              </div>

                              <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className="bg-neutral-50 dark:bg-neutral-800/50 border-b border-neutral-200 dark:border-neutral-800">
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        국적명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        영문명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap w-24">
                                        관리
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                                    {nationalities
                                      .filter((n) => n.isHighRisk)
                                      .map((nationality, nIdx) => (
                                        <tr
                                          key={nationality.id ? `nat-hr-${nationality.id}-${nIdx}` : `nat-hr-${nIdx}`}
                                          className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 transition-colors"
                                        >
                                          <td className="py-4 px-4 font-bold text-neutral-900 dark:text-white min-w-[150px]">
                                            {nationality.name}
                                          </td>
                                          <td className="py-4 px-4 text-neutral-500 dark:text-neutral-400 min-w-[200px]">
                                            {nationality.englishName}
                                          </td>
                                          <td className="py-4 px-4">
                                            <div className="flex items-center gap-1">
                                              <button
                                                onClick={() =>
                                                  handleToggleHighRisk(
                                                    nationality.id,
                                                    false,
                                                  )
                                                }
                                                className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
                                                title="불법체류 다발국가 지정 해제"
                                              >
                                                <Trash2 size={16} />
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                      ))}
                                    {nationalities.filter((n) => n.isHighRisk)
                                      .length === 0 && (
                                      <tr>
                                        <td
                                          colSpan={3}
                                          className="py-12 text-center text-neutral-500 dark:text-neutral-400"
                                        >
                                          등록된 불법체류 다발국가가 없습니다.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 결핵진단서 국가 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden mt-4">
                          <button
                            onClick={() =>
                              toggleSection("tuberculosisRiskCountries")
                            }
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  결핵진단서 국가 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  국적 설정에 등록된 국가 중 결핵진단서 의무
                                  제출 국가를 지정합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["tuberculosisRiskCountries"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["tuberculosisRiskCountries"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <div className="flex justify-between items-center mb-6">
                                <div className="flex items-center gap-2">
                                  <div className="text-sm font-bold text-neutral-500 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700">
                                    {
                                      nationalities.filter(
                                        (n) => n.isTuberculosisRisk,
                                      ).length
                                    }
                                    개
                                  </div>
                                  <button
                                    onClick={() => {
                                      setEditingBadgeKey("tuberculosisDescription");
                                      setBadgeDescriptionText(badgeDescriptions["tuberculosisDescription"] || "");
                                    }}
                                    className="p-1.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-md transition-colors"
                                    title="설명글 수정"
                                  >
                                    <Edit2 size={16} />
                                  </button>
                                </div>
                                <div className="flex justify-end gap-3">
                                  <div className="w-64">
                                    <SearchableSelect
                                      options={nationalities
                                        .filter((n) => !n.isTuberculosisRisk)
                                        .map((n) => ({
                                          value: n.id,
                                          label: `${n.name}${n.englishName ? ` (${n.englishName})` : ""}`,
                                        }))}
                                      value={
                                        selectedNewTuberculosisRiskNationality
                                      }
                                      onChange={(val) =>
                                        setSelectedNewTuberculosisRiskNationality(
                                          val,
                                        )
                                      }
                                      placeholder="국적 검색 또는 선택..."
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      selectedNewTuberculosisRiskNationality &&
                                      handleToggleTuberculosisRisk(
                                        selectedNewTuberculosisRiskNationality,
                                        true,
                                      )
                                    }
                                    disabled={
                                      !selectedNewTuberculosisRiskNationality
                                    }
                                    title="추가"
                                    aria-label="추가"
                                    className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                                  >
                                    <Plus size={20} />
                                  </button>
                                </div>
                              </div>

                              <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className="bg-neutral-50 dark:bg-neutral-800/50 border-b border-neutral-200 dark:border-neutral-800">
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        국적명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        영문명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap w-24">
                                        관리
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                                    {nationalities
                                      .filter((n) => n.isTuberculosisRisk)
                                      .map((nationality, nIdx) => (
                                        <tr
                                          key={nationality.id ? `nat-tb-${nationality.id}-${nIdx}` : `nat-tb-${nIdx}`}
                                          className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 transition-colors"
                                        >
                                          <td className="py-4 px-4 font-bold text-neutral-900 dark:text-white min-w-[150px]">
                                            {nationality.name}
                                          </td>
                                          <td className="py-4 px-4 text-neutral-500 dark:text-neutral-400 min-w-[200px]">
                                            {nationality.englishName}
                                          </td>
                                          <td className="py-4 px-4">
                                            <div className="flex items-center gap-1">
                                              <button
                                                onClick={() =>
                                                  handleToggleTuberculosisRisk(
                                                    nationality.id,
                                                    false,
                                                  )
                                                }
                                                className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
                                                title="결핵진단서 국가 지정 해제"
                                              >
                                                <Trash2 size={16} />
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                      ))}
                                    {nationalities.filter(
                                      (n) => n.isTuberculosisRisk,
                                    ).length === 0 && (
                                      <tr>
                                        <td
                                          colSpan={3}
                                          className="py-12 text-center text-neutral-500 dark:text-neutral-400"
                                        >
                                          등록된 결핵진단서 국가가 없습니다.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 아포스티유 국가 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden mt-4">
                          <button
                            onClick={() => toggleSection("apostilleCountries")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  아포스티유 국가 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  국적 설정에 등록된 국가 중 아포스티유 협약 가입국을 지정합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["apostilleCountries"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["apostilleCountries"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <div className="flex justify-between items-center mb-6">
                                <div className="flex items-center gap-2">
                                  <div className="text-sm font-bold text-neutral-500 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700">
                                    {
                                      nationalities.filter((n) => n.isApostille)
                                        .length
                                    }
                                    개
                                  </div>
                                  <button
                                    onClick={() => {
                                      setEditingBadgeKey("apostilleDescription");
                                      setBadgeDescriptionText(badgeDescriptions["apostilleDescription"] || "");
                                    }}
                                    className="p-1.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-md transition-colors"
                                    title="설명글 수정"
                                  >
                                    <Edit2 size={16} />
                                  </button>
                                </div>
                                <div className="flex justify-end gap-3">
                                  <div className="w-64">
                                    <SearchableSelect
                                      options={nationalities
                                        .filter((n) => !n.isApostille)
                                        .map((n) => ({
                                          value: n.id,
                                          label: `${n.name}${n.englishName ? ` (${n.englishName})` : ""}`,
                                        }))}
                                      value={selectedNewApostilleNationality}
                                      onChange={(val) =>
                                        setSelectedNewApostilleNationality(val)
                                      }
                                      placeholder="국적 검색 또는 선택..."
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      selectedNewApostilleNationality &&
                                      handleToggleApostille(
                                        selectedNewApostilleNationality,
                                        true,
                                      )
                                    }
                                    disabled={!selectedNewApostilleNationality}
                                    title="추가"
                                    aria-label="추가"
                                    className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                                  >
                                    <Plus size={20} />
                                  </button>
                                </div>
                              </div>

                              <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className="bg-neutral-50 dark:bg-neutral-800/50 border-b border-neutral-200 dark:border-neutral-800">
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        국적명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">
                                        영문명
                                      </th>
                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap w-24">
                                        관리
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                                    {nationalities
                                      .filter((n) => n.isApostille)
                                      .map((nationality, nIdx) => (
                                        <tr
                                          key={nationality.id ? `nat-apo-${nationality.id}-${nIdx}` : `nat-apo-${nIdx}`}
                                          className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 transition-colors"
                                        >
                                          <td className="py-4 px-4 font-bold text-neutral-900 dark:text-white min-w-[150px]">
                                            {nationality.name}
                                          </td>
                                          <td className="py-4 px-4 text-neutral-500 dark:text-neutral-400 min-w-[200px]">
                                            {nationality.englishName}
                                          </td>
                                          <td className="py-4 px-4">
                                            <div className="flex items-center gap-1">
                                              <button
                                                onClick={() =>
                                                  handleToggleApostille(
                                                    nationality.id,
                                                    false,
                                                  )
                                                }
                                                className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
                                                title="아포스티유 국가 지정 해제"
                                              >
                                                <Trash2 size={16} />
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                      ))}
                                    {nationalities.filter((n) => n.isApostille)
                                      .length === 0 && (
                                      <tr>
                                        <td
                                          colSpan={3}
                                          className="py-12 text-center text-neutral-500 dark:text-neutral-400"
                                        >
                                          등록된 아포스티유 국가가 없습니다.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 1인당 국민총소득(GNI) 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("gniSettings")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  1인당 국민총소득(GNI) 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  체류자격 부여 및 변경 시 적용되는 GNI 기준을
                                  관리합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["gniSettings"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["gniSettings"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <div className="flex justify-end mb-6">
                                <button
                                  onClick={handleSaveGni}
                                  disabled={isSavingGni}
                                  className="px-6 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50"
                                >
                                  {isSavingGni ? "저장 중..." : "저장"}
                                </button>
                              </div>

                              <div className="space-y-6 max-w-3xl">
                                <div className="grid grid-cols-[200px_1fr] items-center gap-4 py-4 border-b border-neutral-100 dark:border-neutral-800">
                                  <div>
                                    <label className="font-bold text-neutral-800 dark:text-neutral-200">
                                      적용 GNI
                                    </label>
                                    <p className="text-xs text-neutral-500">
                                      단위: 만원
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={
                                        gniSetting.amount
                                          ? gniSetting.amount.toLocaleString()
                                          : ""
                                      }
                                      onChange={(e) => {
                                        const val = Number(
                                          e.target.value.replace(/,/g, ""),
                                        );
                                        if (!isNaN(val)) {
                                          setGniSetting({
                                            ...gniSetting,
                                            amount: val,
                                          });
                                        }
                                      }}
                                      className="w-48 p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg text-right outline-none focus:border-blue-500"
                                      placeholder="숫자 입력"
                                    />
                                    <span className="text-neutral-500">
                                      만원
                                    </span>
                                  </div>
                                </div>

                                <div className="grid grid-cols-[200px_1fr] items-center gap-4 py-4 border-b border-neutral-100 dark:border-neutral-800">
                                  <div>
                                    <label className="font-bold text-neutral-800 dark:text-neutral-200">
                                      적용 기간
                                    </label>
                                    <p className="text-xs text-neutral-500">
                                      시작 ~ 종료
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-4">
                                    <DatePicker
                                      selected={parseDate(gniSetting.startDate)}
                                      onChange={(date) =>
                                        setGniSetting({
                                          ...gniSetting,
                                          startDate: date
                                            ? format(date, "yyyy-MM-dd")
                                            : "",
                                        })
                                      }
                                      dateFormat="yyyy-MM-dd"
                                      locale={ko}
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      placeholderText="시작 날짜"
                                      className="w-36 p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg outline-none focus:border-blue-500"
                                    />
                                    <span className="text-neutral-500">~</span>
                                    <DatePicker
                                      selected={parseDate(gniSetting.endDate)}
                                      onChange={(date) =>
                                        setGniSetting({
                                          ...gniSetting,
                                          endDate: date
                                            ? format(date, "yyyy-MM-dd")
                                            : "",
                                        })
                                      }
                                      dateFormat="yyyy-MM-dd"
                                      locale={ko}
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      minDate={parseDate(gniSetting.startDate)}
                                      placeholderText="종료 날짜"
                                      className="w-36 p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg outline-none focus:border-blue-500"
                                    />
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 업무내용 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("visaTaskContents")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  업무내용 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  출입국(VISA) 업무 등록 시 선택 가능한 업무
                                  내용 목록을 관리합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["visaTaskContents"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["visaTaskContents"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <div className="flex justify-end gap-2 mb-6">
                                <button
                                  onClick={handleVisaTaskContentDownload}
                                  title="엑셀 다운로드"
                                  className="bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 p-2.5 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors flex items-center justify-center shrink-0"
                                >
                                  <Download size={20} />
                                </button>
                                <label
                                  title="엑셀/CSV 임포트"
                                  className="bg-sky-50 text-sky-500 dark:bg-sky-900/20 dark:text-sky-400 p-2.5 rounded-xl hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors flex items-center justify-center cursor-pointer shrink-0"
                                >
                                  <Upload size={20} />
                                  <input
                                    type="file"
                                    accept=".csv,.xlsx,.xls"
                                    onChange={(e) =>
                                      handleFileImport(e, "visaTaskContents")
                                    }
                                    className="hidden"
                                  />
                                </label>
                                <button
                                  onClick={() =>
                                    handleOpenVisaTaskContentModal()
                                  }
                                  title="등록"
                                  className="p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm shadow-blue-200 dark:shadow-none"
                                >
                                  <Plus size={20} />
                                </button>
                              </div>

                              <div className="space-y-2">
                                <DndContext
                                  sensors={sensors}
                                  collisionDetection={closestCenter}
                                  onDragEnd={handleReorderVisaTaskContents}
                                >
                                  <SortableContext
                                    items={visaTaskContents.map((c) => c.id)}
                                    strategy={verticalListSortingStrategy}
                                  >
                                    {visaTaskContents.map((item) => (
                                      <SortableVisaTaskContentItem
                                        key={item.id}
                                        item={item}
                                        onEdit={handleOpenVisaTaskContentModal}
                                        onDelete={(id: string) =>
                                          setDeleteVisaTaskContentConfirmId(id)
                                        }
                                      />
                                    ))}
                                  </SortableContext>
                                </DndContext>
                                {visaTaskContents.length === 0 && (
                                  <div className="text-center py-12 text-neutral-500 dark:text-neutral-400">
                                    등록된 업무 내용이 없습니다.
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 전자민원 조건표 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("eApplicationRules")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  전자민원 조건표
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  업무내용과 현재·희망 체류자격에 따른 하이코리아 전자민원 가능/불가 조건을 관리합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["eApplicationRules"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["eApplicationRules"] && (
                            <EApplicationRulesSection
                              profile={profile}
                              visaTaskContents={visaTaskContents}
                              visaTypes={visaTypes}
                              onToast={setToast}
                            />
                          )}
                        </div>

                        {/* 요건 및 제출서류 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("checklists")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  요건 및 제출서류 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  출입국(VISA) 업무 내용에 따른 필요 서류
                                  체크리스트를 관리합니다.
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              {(() => {
                                let max = 0;
                                taskChecklists.forEach((c) => {
                                  const dt = new Date(c.updatedAt || c.createdAt || 0).getTime();
                                  if (dt > max) max = dt;
                                });
                                if (max === 0) return null;
                                const d = new Date(max);
                                const formatted = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                                return <span className="text-sm text-neutral-400 font-normal">{formatted}</span>;
                              })()}
                              {expandedSections["checklists"] ? (
                                <ChevronUp
                                  size={20}
                                  className="text-neutral-400"
                                />
                              ) : (
                                <ChevronDown
                                  size={20}
                                  className="text-neutral-400"
                                />
                              )}
                            </div>
                          </button>

                          {expandedSections["checklists"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <div className="flex justify-end gap-3 mb-6">
                                <button
                                  onClick={() =>
                                    setRestoreChecklistsConfirm(true)
                                  }
                                  title="저장된 기본값 불러오기"
                                  className="bg-indigo-50 text-indigo-500 dark:bg-indigo-900/20 dark:text-indigo-400 p-3 rounded-xl hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors flex items-center justify-center shrink-0"
                                >
                                  <RotateCw size={20} />
                                </button>
                                <button
                                  onClick={() =>
                                    setSaveChecklistsBackupConfirm(true)
                                  }
                                  title="현재 설정을 기본값으로 저장"
                                  className="bg-indigo-50 text-indigo-500 dark:bg-indigo-900/20 dark:text-indigo-400 p-3 rounded-xl hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors flex items-center justify-center shrink-0"
                                >
                                  <Cloud size={20} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => exportRequirementsToExcel(taskChecklists, templates)}
                                  title="Excel 내보내기 (NAMU 요건 및 제출서류 규격)"
                                  aria-label="Excel 내보내기 (NAMU 요건 및 제출서류 규격)"
                                  className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
                                >
                                  <Download size={20} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIsRequirementsExcelImportOpen(true)}
                                  title="Excel 가져오기 (NAMU 요건 및 제출서류 규격)"
                                  aria-label="Excel 가져오기 (NAMU 요건 및 제출서류 규격)"
                                  className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
                                >
                                  <Upload size={20} />
                                </button>
                                <button
                                  onClick={() => handleOpenChecklistModal()}
                                  title="체크리스트 추가"
                                  className="bg-blue-600 text-white p-3 rounded-xl hover:bg-blue-700 transition-colors flex items-center justify-center shadow-sm shadow-blue-200 dark:shadow-none"
                                >
                                  <Plus size={20} />
                                </button>
                              </div>

                              <div className="space-y-4">
                                {Array.from(
                                  new Set(
                                    taskChecklists.map(
                                      (c) =>
                                        c.visaCode?.split("-")[0]?.trim() ||
                                        "기타",
                                    ),
                                  ),
                                )
                                  .sort()
                                  .map((category: string, catIdx: number) => {
                                    const allTaskContents = Array.from(
                                      new Set(
                                        taskChecklists
                                          .filter(
                                            (c) =>
                                              (c.visaCode
                                                ?.split("-")[0]
                                                ?.trim() || "기타") ===
                                              category,
                                          )
                                          .map((c) => c.taskContent || "기타"),
                                      ),
                                    ).sort();
                                    const sortedTaskContents = (
                                      categoryTaskOrder[category] || []
                                    )
                                      .filter((tc) =>
                                        allTaskContents.includes(tc),
                                      )
                                      .concat(
                                        allTaskContents.filter(
                                          (tc) =>
                                            !(
                                              categoryTaskOrder[category] || []
                                            ).includes(tc),
                                        ),
                                      );

                                    return (
                                      <div
                                        key={`chk-cat-${category}-${catIdx}`}
                                        className="border border-neutral-200 dark:border-neutral-700 rounded-2xl overflow-hidden"
                                      >
                                        <button
                                          onClick={() =>
                                            toggleSection(
                                              `checklist_cat_${category}`,
                                            )
                                          }
                                          className="w-full flex items-center justify-between p-4 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                                        >
                                          <h4 className="font-bold text-lg dark:text-white">
                                            {category}
                                          </h4>
                                          <div className="flex items-center gap-3">
                                            {(() => {
                                              let max = 0;
                                              taskChecklists
                                                .filter((c) => (c.visaCode?.split("-")[0]?.trim() || "기타") === category)
                                                .forEach((c) => {
                                                  const dt = new Date(c.updatedAt || c.createdAt || 0).getTime();
                                                  if (dt > max) max = dt;
                                                });
                                              if (max === 0) return null;
                                              const d = new Date(max);
                                              const formatted = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                                              return <span className="text-xs text-neutral-400 font-normal">{formatted}</span>;
                                            })()}
                                            {expandedSections[
                                              `checklist_cat_${category}`
                                            ] ? (
                                              <ChevronUp size={20} className="text-neutral-500" />
                                            ) : (
                                              <ChevronDown size={20} className="text-neutral-500" />
                                            )}
                                          </div>
                                        </button>
                                        {expandedSections[
                                          `checklist_cat_${category}`
                                        ] && (
                                          <div className="p-4 space-y-4">
                                            <DndContext
                                              sensors={sensors}
                                              collisionDetection={closestCenter}
                                              onDragEnd={(event) =>
                                                handleDragEndTaskContent(
                                                  event,
                                                  category,
                                                )
                                              }
                                            >
                                              <SortableContext
                                                items={sortedTaskContents.filter(
                                                  Boolean,
                                                )}
                                                strategy={
                                                  verticalListSortingStrategy
                                                }
                                              >
                                                {sortedTaskContents
                                                  .filter(Boolean)
                                                  .map((taskContent, tcIdx) => (
                                                    <SortableTaskContentItem
                                                      key={`${category}-${taskContent}-${tcIdx}`}
                                                      taskContent={taskContent}
                                                      category={category}
                                                      taskChecklists={
                                                        taskChecklists
                                                      }
                                                      expanded={
                                                        expandedSections[
                                                          `checklist_task_${category}_${taskContent}`
                                                        ]
                                                      }
                                                      toggleSection={() =>
                                                        toggleSection(
                                                          `checklist_task_${category}_${taskContent}`,
                                                        )
                                                      }
                                                      handleOpenChecklistModal={
                                                        handleOpenChecklistModal
                                                      }
                                                      visaTypes={visaTypes}
                                                      taskChecklistOrder={
                                                        taskChecklistOrder
                                                      }
                                                      handleDragEndChecklist={
                                                        handleDragEndChecklist
                                                      }
                                                      setDeleteChecklistConfirmId={
                                                        setDeleteChecklistConfirmId
                                                      }
                                                      sensors={sensors}
                                                    />
                                                  ))}
                                              </SortableContext>
                                            </DndContext>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                {taskChecklists.length === 0 && (
                                  <div className="text-center py-12 text-neutral-500 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-800/30 rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-700">
                                    등록된 체크리스트가 없습니다.
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* 점수제 계산기 설정 */}
                        <div className="border-none rounded-2xl overflow-hidden mt-4">
                          <button
                            onClick={() => toggleSection("pointsCalculatorSettings")}
                            className="w-full flex items-center justify-between p-5 bg-neutral-100/80 dark:bg-neutral-800/60 hover:bg-neutral-200/60 dark:hover:bg-neutral-800/80 rounded-2xl transition-all text-left cursor-pointer"
                          >
                            <div className="flex flex-col gap-0.5">
                              <h3 className="text-base md:text-lg font-extrabold text-neutral-900 dark:text-white">
                                점수제 계산기 설정
                              </h3>
                              <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 font-normal">
                                점수제 체류자격의 계산기 내용을 관리합니다.
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              {(() => {
                                let max = 0;
                                pointsCalculatorsMeta.forEach((c) => {
                                  const dt = new Date(c.updatedAt || 0).getTime();
                                  if (dt > max) max = dt;
                                });
                                if (max === 0) return null;
                                const d = new Date(max);
                                const formatted = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
                                return <span className="text-xs md:text-sm text-neutral-400 font-normal">{formatted}</span>;
                              })()}
                              {expandedSections["pointsCalculatorSettings"] ? (
                                <ChevronUp
                                  size={20}
                                  className="text-neutral-400"
                                />
                              ) : (
                                <ChevronDown
                                  size={20}
                                  className="text-neutral-400"
                                />
                              )}
                            </div>
                          </button>

                          {expandedSections["pointsCalculatorSettings"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 rounded-2xl mt-2">
                              <AdminPointsCalculatorSettings
                                profile={profile}
                                onCalculatorsLoaded={setPointsCalculatorsMeta}
                                addToast={(t) =>
                                  setToast({
                                    message: t.message,
                                    type:
                                      t.type === "warning"
                                        ? "error"
                                        : t.type || "info",
                                  })
                                }
                              />
                            </div>
                          )}
                        </div>

                        {/* 업무 상태 - 구직외국인 상태 매칭 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("jobSeekerStatusMapping")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  업무 상태 - 구직외국인 상태 매칭 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  업무등록 상태와 구직외국인 등록 상태 간의 매칭 관계를 관리합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["jobSeekerStatusMapping"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["jobSeekerStatusMapping"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <AdminJobSeekerStatusMappingSettings
                                mode="mapping_and_types"
                                onToast={(message, type) =>
                                  setToast({
                                    message,
                                    type:
                                      type === "warning"
                                        ? "error"
                                        : type || "info",
                                  })
                                }
                              />
                            </div>
                          )}
                        </div>

                        {/* 구직외국인 등록 시 서식 자동작성 연계 설정 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("jobSeekerTemplateSetting")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  구직외국인 등록 시 서식 자동작성 연계 설정
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  구직자 등록 완료 시 자동 생성할 서식(예: 구직자 체크리스트)을 지정하고 연동 설정을 관리합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["jobSeekerTemplateSetting"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["jobSeekerTemplateSetting"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <AdminJobSeekerTemplateSetting
                                onToast={(message, type) =>
                                  setToast({
                                    message,
                                    type:
                                      type === "warning"
                                        ? "error"
                                        : type || "info",
                                  })
                                }
                                onOpenCoordinateEditor={(entry: any) => {
                                  setEditorTemplateEntry(entry);
                                }}
                                onNavigateToTab={(tabId) => {
                                  setActiveTab(tabId as any);
                                }}
                              />
                            </div>
                          )}
                        </div>
                      </>
                    ) : mainCategory === "기타" ? (
                      <div className="space-y-6">
                        {/* 업무상태 관리 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("taskStatusesManagement")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  업무상태 관리
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  행정사 업무의 진행 단계 및 업무상태 목록을 등록, 수정, 정렬합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["taskStatusesManagement"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["taskStatusesManagement"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <AdminJobSeekerStatusMappingSettings
                                mode="task_statuses_only"
                                onToast={(message, type) =>
                                  setToast({
                                    message,
                                    type:
                                      type === "warning"
                                        ? "error"
                                        : type || "info",
                                  })
                                }
                              />
                            </div>
                          )}
                        </div>

                        {/* 수입 / 지출 카테고리 관리 */}
                        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <button
                            onClick={() => toggleSection("financeCategoriesManagement")}
                            className="w-full flex items-center justify-between p-4 bg-neutral-50 dark:bg-neutral-800/30 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div>
                                <h3 className="text-lg font-bold dark:text-white text-left">
                                  수입 / 지출 카테고리 관리
                                </h3>
                                <p className="text-sm text-neutral-500 dark:text-neutral-400 text-left">
                                  회계 및 정산 관리에서 사용되는 수입 및 지출 항목(카테고리)을 등록, 수정, 삭제 및 순서를 관리합니다.
                                </p>
                              </div>
                            </div>
                            {expandedSections["financeCategoriesManagement"] ? (
                              <ChevronUp
                                size={20}
                                className="text-neutral-400"
                              />
                            ) : (
                              <ChevronDown
                                size={20}
                                className="text-neutral-400"
                              />
                            )}
                          </button>

                          {expandedSections["financeCategoriesManagement"] && (
                            <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800">
                              <AdminFinanceCategoriesSettings
                                onToast={(message, type) =>
                                  setToast({
                                    message,
                                    type:
                                      type === "warning"
                                        ? "error"
                                        : type || "info",
                                  })
                                }
                                currentUserEmail={profile?.email}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="text-center py-12 text-neutral-500 dark:text-neutral-400">
                        준비 중입니다.
                      </div>
                    )}
                  </div>
                )}
              </div>
            ),
          )}
        </div>
      )}

      {/* Permission Edit Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-bold dark:text-white">
                    {selectedUser
                      ? `${selectedUser.displayName} 정보 수정`
                      : "신규 직원 등록"}
                  </h3>
                  {selectedUser && (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      {selectedUser.email}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                >
                  <X size={20} />
                </button>
              </div>
              <form
                onSubmit={handleSubmit}
                className="p-6 space-y-8 max-h-[80vh] overflow-y-auto"
              >
                {/* Employee Info */}
                <div className="space-y-4">
                  <h4 className="text-sm font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                    <UserCheck size={16} /> 기본 정보
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                        성명
                      </label>
                      <input
                        type="text"
                        required
                        value={formData.displayName || ""}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            displayName: e.target.value,
                          })
                        }
                        className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                        이메일 (로그인용)
                      </label>
                      <input
                        type="email"
                        required
                        value={formData.email || ""}
                        onChange={(e) =>
                          setFormData({ ...formData, email: e.target.value })
                        }
                        className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                        연락처
                      </label>
                      <div className="relative">
                        <Phone
                          size={16}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                        />
                        <input
                          type="text"
                          value={formData.contact || ""}
                          onChange={handleContactChange}
                          className="w-full p-3 pl-10 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                        생년월일
                      </label>
                      <div className="w-full">
                        <DatePicker
                          selected={parseDate(formData.birthDate)}
                          onChange={(date) =>
                            setFormData({
                              ...formData,
                              birthDate: date ? format(date, "yyyy-MM-dd") : "",
                            })
                          }
                          dateFormat="yyyy-MM-dd"
                          locale={ko}
                          showYearDropdown
                          showMonthDropdown
                          dropdownMode="select"
                          yearDropdownItemNumber={100}
                          scrollableYearDropdown
                          className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                          placeholderText="YYYY-MM-DD"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                        입사일자
                      </label>
                      <div className="w-full">
                        <DatePicker
                          selected={parseDate(formData.joinDate)}
                          onChange={(date) =>
                            setFormData({
                              ...formData,
                              joinDate: date ? format(date, "yyyy-MM-dd") : "",
                            })
                          }
                          dateFormat="yyyy-MM-dd"
                          locale={ko}
                          showYearDropdown
                          showMonthDropdown
                          dropdownMode="select"
                          className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                          placeholderText="YYYY-MM-DD"
                        />
                      </div>
                    </div>
                    {profile.role === "admin" && (
                      <>
                        <div>
                          <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                            기본급 (원)
                          </label>
                          <input
                            type="number"
                            value={formData.baseSalary || ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                baseSalary: Number(e.target.value) || 0,
                              })
                            }
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                            placeholder="예: 3000000"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                            인센티브 (%)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            value={formData.incentivePercentage !== undefined && formData.incentivePercentage !== null ? formData.incentivePercentage : ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                incentivePercentage:
                                  e.target.value === "" ? undefined : Number(e.target.value),
                              })
                            }
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                            placeholder="예: 10"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                            배분율 (%)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            max="100"
                            value={formData.distributionRate !== undefined && formData.distributionRate !== null ? formData.distributionRate : ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                distributionRate:
                                  e.target.value === "" ? undefined : Number(e.target.value),
                              })
                            }
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                            placeholder="예: 10.0"
                          />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                        은행명
                      </label>
                      <div className="relative">
                        <Building2
                          size={16}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                        />
                        <input
                          type="text"
                          list="staff-bank-options"
                          value={formData.bankName || ""}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              bankName: e.target.value,
                            })
                          }
                          className="w-full p-3 pl-10 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                          placeholder="예: 신한은행, 국민은행"
                        />
                        <datalist id="staff-bank-options">
                          <option value="신한은행" />
                          <option value="KB국민은행" />
                          <option value="우리은행" />
                          <option value="하나은행" />
                          <option value="NH농협은행" />
                          <option value="IBK기업은행" />
                          <option value="카카오뱅크" />
                          <option value="토스뱅크" />
                          <option value="케이뱅크" />
                          <option value="SC제일은행" />
                          <option value="씨티은행" />
                          <option value="우체국" />
                          <option value="새마을금고" />
                          <option value="신협" />
                          <option value="수협은행" />
                          <option value="부산은행" />
                          <option value="대구은행" />
                          <option value="광주은행" />
                          <option value="경남은행" />
                          <option value="전북은행" />
                          <option value="제주은행" />
                        </datalist>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                        계좌번호
                      </label>
                      <div className="relative">
                        <CreditCard
                          size={16}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                        />
                        <input
                          type="text"
                          value={formData.accountNumber || ""}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              accountNumber: e.target.value,
                            })
                          }
                          className="w-full p-3 pl-10 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                          placeholder="예: 110-123-456789"
                        />
                      </div>
                    </div>
                    <div className="md:col-span-2 space-y-2">
                      <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1">
                        주소
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          readOnly
                          value={formData.zipCode || ""}
                          onClick={() => setIsPostcodeOpen(true)}
                          className="w-32 p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white cursor-pointer text-center"
                          placeholder="우편번호"
                        />
                        <button
                          type="button"
                          onClick={() => setIsPostcodeOpen(true)}
                          className="px-4 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 rounded-xl font-bold text-xs hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors whitespace-nowrap"
                        >
                          주소 검색
                        </button>
                      </div>
                      <div className="relative">
                        <MapPin
                          size={16}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                        />
                        <input
                          type="text"
                          readOnly
                          value={formData.address || ""}
                          onClick={() => setIsPostcodeOpen(true)}
                          className="w-full p-3 pl-10 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white cursor-pointer"
                          placeholder="기본 주소"
                        />
                      </div>
                      <input
                        type="text"
                        value={formData.detailAddress || ""}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            detailAddress: e.target.value,
                          })
                        }
                        className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white"
                        placeholder="상세 주소를 입력하세요"
                      />
                    </div>
                  </div>
                </div>

                {isPostcodeOpen && (
                  <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/50">
                    <div className="bg-white rounded-2xl p-4 w-full max-w-md">
                      <div className="flex justify-between items-center mb-4">
                        <h4 className="font-bold">주소 검색</h4>
                        <button onClick={() => setIsPostcodeOpen(false)}>
                          <X size={20} />
                        </button>
                      </div>
                      <DaumPostcodeEmbed onComplete={handleAddressComplete} />
                    </div>
                  </div>
                )}

                {/* Role Selection */}
                <div className="space-y-3">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                    <Shield size={16} /> 권한 설정
                  </label>
                  <div className="flex gap-2">
                    {(["admin", "manager", "employee"] as UserRole[]).map(
                      (role, rIdx) => (
                        <button
                          key={`role-btn-${role}-${rIdx}`}
                          type="button"
                          onClick={() => {
                            const targetRoleSettings = normalizeRolePermissionSettings(
                              role,
                              rolePermissions[role],
                            );
                            setFormData({
                              ...formData,
                              role,
                              permissions: mergeUserPermissionsForRoleUpdate(
                                formData.permissions,
                                targetRoleSettings,
                                role,
                              ),
                            });
                          }}
                          className={cn(
                            "flex-1 py-3 rounded-xl border-2 font-bold transition-all text-xs",
                            formData.role === role
                              ? role === "admin"
                                ? "border-purple-600 bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400"
                                : role === "manager"
                                  ? "border-amber-600 bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400"
                                  : "border-blue-600 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400"
                              : "border-neutral-100 dark:border-neutral-800 text-neutral-400 dark:text-neutral-500 hover:border-neutral-200 dark:hover:border-neutral-700",
                          )}
                        >
                          {role === "admin"
                            ? "Admin"
                            : role === "manager"
                              ? "관리자"
                              : "사원"}
                        </button>
                      ),
                    )}
                  </div>
                </div>

                {/* Staff Stamp (Admin Only) */}
                {isStampAdminRole(profile.role) && selectedUser?.uid && (
                  <div className="space-y-3 pt-1">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                      <Stamp size={16} /> 직원 도장 (투명 PNG)
                    </label>
                    <div className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50/70 dark:bg-neutral-800/40">
                      <div className="flex items-center gap-4">
                        <div
                          className="w-16 h-16 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white flex items-center justify-center shrink-0 overflow-hidden"
                          style={
                            staffStampRecord?.imageDataUrl
                              ? {
                                  backgroundImage:
                                    "linear-gradient(45deg, #f3f4f6 25%, transparent 25%), linear-gradient(-45deg, #f3f4f6 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #f3f4f6 75%), linear-gradient(-45deg, transparent 75%, #f3f4f6 75%)",
                                  backgroundSize: "10px 10px",
                                  backgroundPosition:
                                    "0 0, 0 5px, 5px -5px, -5px 0",
                                }
                              : undefined
                          }
                        >
                          {isLoadingStaffStamp ? (
                            <span className="text-[10px] text-neutral-400">
                              불러오는 중
                            </span>
                          ) : staffStampRecord?.imageDataUrl ? (
                            <img
                              src={staffStampRecord.imageDataUrl}
                              alt={`${selectedUser.displayName || "직원"} 도장`}
                              className="w-full h-full object-contain p-1"
                            />
                          ) : (
                            <Stamp size={22} className="text-neutral-300" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-2">
                          <div className="text-xs text-neutral-600 dark:text-neutral-300">
                            {isLoadingStaffStamp ? (
                              <span>도장 정보를 불러오는 중...</span>
                            ) : staffStampRecord?.imageDataUrl ? (
                              <div className="space-y-0.5">
                                <p className="font-semibold text-neutral-800 dark:text-neutral-100 truncate">
                                  {staffStampRecord.fileName}
                                </p>
                                <p className="text-[11px] text-neutral-400">
                                  등록됨
                                  {staffStampRecord.width &&
                                  staffStampRecord.height
                                    ? ` · ${staffStampRecord.width}×${staffStampRecord.height}px`
                                    : ""}
                                </p>
                              </div>
                            ) : (
                              <span className="text-neutral-500">
                                등록된 도장이 없습니다.
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            <input
                              ref={staffStampInputRef}
                              type="file"
                              accept="image/png"
                              className="hidden"
                              onChange={handleStaffStampFileChange}
                            />
                            <button
                              type="button"
                              disabled={
                                isSavingStaffStamp || isLoadingStaffStamp
                              }
                              onClick={() =>
                                staffStampInputRef.current?.click()
                              }
                              title={
                                isSavingStaffStamp
                                  ? "처리 중..."
                                  : staffStampRecord
                                    ? "도장 교체"
                                    : "도장 등록"
                              }
                              aria-label={
                                isSavingStaffStamp
                                  ? "처리 중..."
                                  : staffStampRecord
                                    ? "도장 교체"
                                    : "도장 등록"
                              }
                              className="flex items-center justify-center p-2 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                            >
                              {isSavingStaffStamp ? (
                                <Loader2 size={18} className="animate-spin" />
                              ) : (
                                <Upload size={18} />
                              )}
                            </button>
                            {staffStampRecord && (
                              <button
                                type="button"
                                disabled={
                                  isSavingStaffStamp || isLoadingStaffStamp
                                }
                                onClick={() =>
                                  setIsDeleteStampConfirmOpen(true)
                                }
                                className="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/50 text-xs font-bold hover:bg-red-100 dark:hover:bg-red-950/50 transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
                              >
                                <Trash2 size={13} />
                                도장 삭제
                              </button>
                            )}
                          </div>

                          {staffStampError && (
                            <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">
                              {staffStampError}
                            </p>
                          )}
                        </div>
                      </div>
                      <p className="text-[11px] text-neutral-400 mt-2.5">
                        배경이 투명한 PNG 파일만 등록할 수 있으며, 자동완성 서식의 &lsquo;담당 직원 도장&rsquo; 위치에 들어갑니다.
                      </p>
                    </div>
                  </div>
                )}

                <div className="pt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    className="flex-1 bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2"
                  >
                    <Save size={20} />
                    저장
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Role Settings Modal */}
      <AnimatePresence>
        {isRoleSettingsModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-bold dark:text-white">
                    권한별 설정
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    각 역할의 기본 접근 권한을 설정합니다.
                  </p>
                </div>
                <button
                  onClick={() => setIsRoleSettingsModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6 max-h-[50vh] overflow-y-auto pr-1">
                <div>
                  <label className="block text-xs font-bold text-neutral-500 mb-2">
                    권한 (역할)
                  </label>
                  <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl">
                    {["admin", "manager", "employee"].map((role, rIdx) => (
                      <button
                        key={`role-set-btn-${role}-${rIdx}`}
                        type="button"
                        onClick={() =>
                          setSelectedRoleSetting(
                            role as "admin" | "manager" | "employee",
                          )
                        }
                        className={cn(
                          "flex-1 py-1.5 text-[11px] font-bold rounded-lg transition-all",
                          selectedRoleSetting === role
                            ? role === "admin"
                              ? "bg-white dark:bg-neutral-700 text-purple-600 dark:text-purple-400 shadow-sm"
                              : role === "manager"
                                ? "bg-white dark:bg-neutral-700 text-amber-600 dark:text-amber-400 shadow-sm"
                                : "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300",
                        )}
                      >
                        {role === "admin"
                          ? "Admin"
                          : role === "manager"
                            ? "관리자"
                            : "사원"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-500 mb-1">
                      업무목록 보기
                    </label>
                    <select
                      value={roleSettingsFormData.tasksViewMode || "own"}
                      onChange={(e) =>
                        setRoleSettingsFormData({
                          ...roleSettingsFormData,
                          tasksViewMode: e.target.value as "all" | "own",
                        })
                      }
                      className="w-full p-3 text-sm bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    >
                      <option value="all">모든 업무 보기</option>
                      <option value="own">담당 업무만 보기</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-500 mb-1">
                      캘린더 보기
                    </label>
                    <select
                      value={roleSettingsFormData.calendarViewMode || "own"}
                      onChange={(e) =>
                        setRoleSettingsFormData({
                          ...roleSettingsFormData,
                          calendarViewMode: e.target.value as "all" | "own",
                        })
                      }
                      className="w-full p-3 text-sm bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    >
                      <option value="all">모든 일정 보기</option>
                      <option value="own">담당 일정만 보기</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-500 mb-1">
                      고객목록 보기
                    </label>
                    <select
                      value={roleSettingsFormData.customersViewMode || "own"}
                      onChange={(e) =>
                        setRoleSettingsFormData({
                          ...roleSettingsFormData,
                          customersViewMode: e.target.value as "all" | "own",
                        })
                      }
                      className="w-full p-3 text-sm bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    >
                      <option value="all">모든 고객 보기</option>
                      <option value="own">담당 고객만 보기</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="block text-xs font-bold text-neutral-500">
                    메뉴 접근 권한
                  </label>
                  <div className="flex flex-col gap-2 mt-2 max-h-[250px] overflow-y-auto p-2 bg-neutral-50 dark:bg-neutral-800 rounded-xl">
                    {MENU_PERMISSION_TREE.map((menu, mIdx) => (
                      <div key={`menu-perm-${menu.id}-${mIdx}`} className="space-y-1">
                        <label className="flex items-center gap-2 p-2 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg cursor-pointer">
                          <input
                            type="checkbox"
                            checked={
                              roleSettingsFormData.menus?.[menu.id] ?? false
                            }
                            onChange={(e) => {
                              const checked = e.target.checked;
                              const newMenus: Record<string, boolean> = {
                                ...(roleSettingsFormData.menus || {}),
                                [menu.id]: checked,
                              };
                              if (menu.subItems) {
                                menu.subItems.forEach((sub) => {
                                  if (
                                    sub.id === "adminSettings" &&
                                    selectedRoleSetting !== "admin"
                                  ) {
                                    newMenus[sub.id] = false;
                                  } else {
                                    newMenus[sub.id] = checked;
                                  }
                                });
                              }
                              setRoleSettingsFormData({
                                ...roleSettingsFormData,
                                menus: newMenus,
                              });
                            }}
                            className="w-4 h-4 text-blue-600 bg-white border-gray-300 rounded focus:ring-blue-500"
                          />
                          <span className="text-sm font-bold dark:text-neutral-300">
                            {menu.label}
                          </span>
                        </label>
                        {menu.subItems && (
                          <div className="pl-6 flex flex-col gap-1">
                            {menu.subItems.map((sub, sIdx) => {
                              const isAdminOnlyDisabled =
                                sub.id === "adminSettings" &&
                                selectedRoleSetting !== "admin";
                              return (
                                <label
                                  key={`sub-perm-${sub.id}-${sIdx}`}
                                  className={cn(
                                    "flex items-center gap-2 p-1.5 rounded-lg",
                                    isAdminOnlyDisabled
                                      ? "opacity-50 cursor-not-allowed"
                                      : "hover:bg-neutral-100 dark:hover:bg-neutral-700 cursor-pointer",
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={isAdminOnlyDisabled}
                                    checked={
                                      isAdminOnlyDisabled
                                        ? false
                                        : (roleSettingsFormData.menus?.[
                                            sub.id
                                          ] ?? false)
                                    }
                                    onChange={(e) => {
                                      if (isAdminOnlyDisabled) return;
                                      const checked = e.target.checked;
                                      const newMenus: Record<string, boolean> = {
                                        ...(roleSettingsFormData.menus || {}),
                                        [sub.id]: checked,
                                      };
                                      if (checked) {
                                        newMenus[menu.id] = true;
                                      } else {
                                        const hasAnyOtherCheckedSub =
                                          menu.subItems?.some(
                                            (sibling) =>
                                              newMenus[sibling.id] === true,
                                          ) ?? false;
                                        if (!hasAnyOtherCheckedSub) {
                                          newMenus[menu.id] = false;
                                        }
                                      }
                                      setRoleSettingsFormData({
                                        ...roleSettingsFormData,
                                        menus: newMenus,
                                      });
                                    }}
                                    className="w-3.5 h-3.5 text-blue-600 bg-white border-gray-300 rounded focus:ring-blue-500"
                                  />
                                  <span className="text-xs text-neutral-600 dark:text-neutral-400">
                                    {sub.label}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Dashboard Card Exposure Settings */}
                <div className="space-y-3">
                  <label className="block text-xs font-bold text-neutral-500">
                    대시보드 카드 노출 설정
                  </label>
                  <div className="flex flex-col gap-2 mt-2 p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl space-y-1">
                    {[
                      { id: "totalCustomers", label: "전체 고객" },
                      { id: "monthlyCustomers", label: "월간 고객" },
                      { id: "activeTasks", label: "진행 중 업무" },
                      { id: "completedTasks", label: "월간 완료 업무" },
                      { id: "revenue", label: "월간 총 수임료" },
                      { id: "expectedSalary", label: "예상 급여액" }
                    ].map((card, cIdx) => (
                      <label key={`card-perm-${card.id}-${cIdx}`} className="flex items-center gap-2 p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg cursor-pointer">
                        <input
                          type="checkbox"
                          checked={roleSettingsFormData.dashboardCards?.[card.id] ?? false}
                          onChange={(e) => {
                            setRoleSettingsFormData({
                              ...roleSettingsFormData,
                              dashboardCards: {
                                ...(roleSettingsFormData.dashboardCards || {}),
                                [card.id]: e.target.checked
                              }
                            });
                          }}
                          className="w-4 h-4 text-blue-600 bg-white border-gray-300 rounded focus:ring-blue-500"
                        />
                        <span className="text-sm font-bold dark:text-neutral-300">
                          {card.label}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="pt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setIsRoleSettingsModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    취소
                  </button>
                  <button
                    onClick={handleSaveRoleSettings}
                    className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2"
                  >
                    <Save size={20} />
                    저장
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Visa Task Content Modal */}
      <AnimatePresence>
        {isVisaTaskContentModalOpen && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">
                  {selectedVisaTaskContent
                    ? "업무 내용 수정"
                    : "신규 업무 내용 등록"}
                </h3>
                <button
                  onClick={() => setIsVisaTaskContentModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 uppercase ml-1">
                    업무 내용
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="예: 외국인 등록 (Alien Registration)"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    value={visaTaskContentFormData.content}
                    onChange={(e) =>
                      setVisaTaskContentFormData({
                        ...visaTaskContentFormData,
                        content: e.target.value,
                      })
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400 uppercase ml-1">
                    기본 서식 (PDF 자동작성 시 최우선 선택)
                  </label>
                  <select
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                    value={visaTaskContentFormData.defaultTemplateId || ""}
                    onChange={(e) =>
                      setVisaTaskContentFormData({
                        ...visaTaskContentFormData,
                        defaultTemplateId: e.target.value,
                      })
                    }
                  >
                    <option value="">지정 안 함 (기본 우선순위 적용)</option>
                    {allTemplatesList.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name || t.id} ({t.category || "출입국(VISA)"})
                      </option>
                    ))}
                    {pdfTemplateRegistry.map((reg) => (
                      <option key={reg.templateKey} value={reg.templateKey}>
                        {reg.titleKo || reg.displayName} (표준 내장 서식)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex gap-3 pt-4">
                  <button
                    onClick={() => setIsVisaTaskContentModalOpen(false)}
                    className="flex-1 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    취소
                  </button>
                  <button
                    onClick={handleSaveVisaTaskContent}
                    disabled={isSaving}
                    className="flex-1 py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isSaving ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Save size={18} />
                    )}
                    {selectedVisaTaskContent ? "수정 완료" : "등록 완료"}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Visa Task Content Confirmation */}
      <ConfirmModal
        isOpen={!!deleteVisaTaskContentConfirmId}
        onCancel={() => setDeleteVisaTaskContentConfirmId(null)}
        onConfirm={() =>
          deleteVisaTaskContentConfirmId &&
          handleDeleteVisaTaskContent(deleteVisaTaskContentConfirmId)
        }
        title="업무 내용 삭제"
        message="정말로 이 업무 내용을 삭제하시겠습니까? 삭제 후에는 복구할 수 없습니다."
        confirmText="삭제하기"
        type="danger"
        isLoading={isDeleting}
      />

      <AnimatePresence>
        {isVisaModalOpen && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <h3 className="text-xl font-bold dark:text-white">
                  {selectedVisa ? "체류자격 수정" : "체류자격 추가"}
                </h3>
                <button
                  onClick={() => setIsVisaModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                >
                  <X size={20} />
                </button>
              </div>
              <form
                onSubmit={handleSaveVisa}
                className="p-6 space-y-4 overflow-y-auto custom-scrollbar flex-1"
              >
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      신약호
                    </label>
                    <input
                      required
                      type="text"
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      value={visaFormData.code}
                      onChange={(e) =>
                        setVisaFormData({
                          ...visaFormData,
                          code: e.target.value,
                        })
                      }
                      placeholder="예: F-2-R"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      분류
                    </label>
                    <input
                      required
                      type="text"
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      value={visaFormData.category}
                      onChange={(e) =>
                        setVisaFormData({
                          ...visaFormData,
                          category: e.target.value,
                        })
                      }
                      placeholder="예: 거주"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      체류 유형
                    </label>
                    <div className="flex bg-neutral-50 dark:bg-neutral-800 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() =>
                          setVisaFormData({ ...visaFormData, stayType: "long" })
                        }
                        className={cn(
                          "flex-1 py-2 rounded-lg text-xs font-bold transition-all",
                          visaFormData.stayType === "long"
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-neutral-400",
                        )}
                      >
                        장기체류
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setVisaFormData({
                            ...visaFormData,
                            stayType: "short",
                          })
                        }
                        className={cn(
                          "flex-1 py-2 rounded-lg text-xs font-bold transition-all",
                          visaFormData.stayType === "short"
                            ? "bg-white dark:bg-neutral-700 text-amber-600 dark:text-amber-400 shadow-sm"
                            : "text-neutral-400",
                        )}
                      >
                        단기체류
                      </button>
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    체류자격명
                  </label>
                  <input
                    required
                    type="text"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    value={visaFormData.name}
                    onChange={(e) =>
                      setVisaFormData({ ...visaFormData, name: e.target.value })
                    }
                    placeholder="예: 지역특화형 거주(F-2-R)"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    1회에 부여할 수 있는 체류기간 상한
                  </label>
                  <input
                    type="text"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    value={visaFormData.stayPeriod}
                    onChange={(e) =>
                      setVisaFormData({
                        ...visaFormData,
                        stayPeriod: e.target.value,
                      })
                    }
                    placeholder="예: 1년, 2년 등"
                  />
                </div>

                {/* 상위 체류자격 및 체크리스트 대체 조회 제외 설정 */}
                <div className="p-4 bg-neutral-50/80 dark:bg-neutral-800/40 rounded-2xl border border-neutral-100 dark:border-neutral-800 space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                        상위 체류자격 (선택)
                      </label>
                      {visaFormData.parentCode && (
                        <button
                          type="button"
                          onClick={() => {
                            setVisaParentExplicitlyEdited(true);
                            setVisaFormData({ ...visaFormData, parentCode: "" });
                          }}
                          className="text-[11px] font-bold text-neutral-500 hover:text-red-500 transition-colors"
                        >
                          상위 설정 해제
                        </button>
                      )}
                    </div>
                    <SearchableSelect
                      options={visaTypes
                        .filter(
                          (v) =>
                            v.id !== selectedVisa?.id &&
                            normalizeVisaCodeKey(v.code) !==
                              normalizeVisaCodeKey(visaFormData.code),
                        )
                        .map((v) => ({
                          value: v.code,
                          label: `${v.code} (${v.name})`,
                          description: v.category || "",
                        }))}
                      value={visaFormData.parentCode || ""}
                      onChange={(val) => {
                        setVisaParentExplicitlyEdited(true);
                        setVisaFormData({
                          ...visaFormData,
                          parentCode: normalizeVisaCode(val),
                        });
                      }}
                      placeholder="상위 체류자격 선택 (예: E-7-4R → E-7-4)"
                    />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      세부 체류자격에 개별 체크리스트가 없는 경우, 설정된 상위 체류자격의 체크리스트를 다단계로 대체 조회합니다.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                        상위 체크리스트 적용 제외 업무 (선택)
                      </label>
                      {(visaFormData.checklistFallbackBlockedTaskContents?.length || 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setVisaModalConflictConfirmed(false);
                            setVisaFormData({
                              ...visaFormData,
                              checklistFallbackBlockedTaskContents: [],
                            });
                          }}
                          className="text-[11px] font-bold text-neutral-500 hover:text-red-500 transition-colors"
                        >
                          선택 해제 ({visaFormData.checklistFallbackBlockedTaskContents?.length})
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      선택한 업무는 개별 체크리스트가 없을 때 상위 체류자격 체크리스트를 대체 적용하지 않고 &quot;상위 체크리스트 적용 제외&quot;로 표시합니다.
                    </p>
                    <div className="max-h-36 overflow-y-auto custom-scrollbar bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-700 p-2 space-y-1">
                      {availableTaskContentsForVisaModal.length === 0 ? (
                        <div className="text-xs text-neutral-400 py-2 text-center">
                          등록된 업무 내용이 없습니다.
                        </div>
                      ) : (
                        availableTaskContentsForVisaModal.map((taskName) => {
                          const currentBlocked =
                            visaFormData.checklistFallbackBlockedTaskContents || [];
                          const checked = currentBlocked.includes(taskName);
                          return (
                            <label
                              key={`visa-block-task-${taskName}`}
                              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 cursor-pointer text-xs text-neutral-700 dark:text-neutral-200"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setVisaModalConflictConfirmed(false);
                                  const next = e.target.checked
                                    ? [...currentBlocked, taskName]
                                    : currentBlocked.filter((t) => t !== taskName);
                                  setVisaFormData({
                                    ...visaFormData,
                                    checklistFallbackBlockedTaskContents:
                                      parseBlockedTaskContents(next),
                                  });
                                }}
                                className="rounded border-neutral-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span className="truncate">{taskName}</span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {visaModalValidation.blockingError && (
                    <div className="p-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                      <AlertCircle size={16} className="shrink-0 mt-0.5" />
                      <span>{visaModalValidation.blockingError}</span>
                    </div>
                  )}

                  {visaModalValidation.conflicts.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 space-y-2 text-xs text-amber-800 dark:text-amber-300">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-500" />
                        <div>
                          <div className="font-bold">개별 체크리스트와 적용 제외 설정 충돌 감지</div>
                          <p className="mt-0.5 leading-relaxed">
                            다음 업무는 현재 체류자격에 개별 체크리스트가 이미 등록되어 있어 조회 시 개별 체크리스트가 우선 적용됩니다:{" "}
                            <strong>{visaModalValidation.conflicts.join(", ")}</strong>
                          </p>
                        </div>
                      </div>
                      <label className="flex items-center gap-2 pt-1 cursor-pointer font-semibold">
                        <input
                          type="checkbox"
                          checked={visaModalConflictConfirmed}
                          onChange={(e) =>
                            setVisaModalConflictConfirmed(e.target.checked)
                          }
                          className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                        />
                        <span>위 충돌 안내를 확인했으며 설정을 저장합니다.</span>
                      </label>
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    활동범위
                  </label>
                  <MarkdownInput
                    value={visaFormData.activityScope || ""}
                    onChange={(val) =>
                      setVisaFormData({ ...visaFormData, activityScope: val })
                    }
                    placeholder="활동범위를 입력하세요"
                    className="w-full bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-blue-500"
                    minHeight="100px"
                    title={visaFormData.name}
                    paths={
                      visaFormData.name
                        ? ["설정관리", "체류자격", visaFormData.name]
                        : undefined
                    }
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    해당자
                  </label>
                  <MarkdownInput
                    value={visaFormData.applicablePersons || ""}
                    onChange={(val) =>
                      setVisaFormData({
                        ...visaFormData,
                        applicablePersons: val,
                      })
                    }
                    placeholder="해당자를 입력하세요"
                    className="w-full bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-blue-500"
                    minHeight="100px"
                    title={visaFormData.name}
                    paths={
                      visaFormData.name
                        ? ["설정관리", "체류자격", visaFormData.name]
                        : undefined
                    }
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    체류자격 설명
                  </label>
                  <MarkdownInput
                    value={visaFormData.description}
                    onChange={(val) =>
                      setVisaFormData({ ...visaFormData, description: val })
                    }
                    placeholder="체류자격에 대한 상세 설명을 입력하세요"
                    className="w-full bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-blue-500"
                    minHeight="100px"
                    title={visaFormData.name}
                    paths={
                      visaFormData.name
                        ? ["설정관리", "체류자격", visaFormData.name]
                        : undefined
                    }
                  />
                </div>

                <div className="pt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setIsVisaModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={
                      !!visaModalValidation.blockingError ||
                      (visaModalValidation.conflicts.length > 0 &&
                        !visaModalConflictConfirmed)
                    }
                    className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Save size={20} />
                    저장
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={!!deleteTemplateConfirmId}
        title="서식 삭제"
        message="정말 이 서식을 삭제하시겠습니까? 삭제된 데이터는 복구할 수 없습니다."
        confirmText="삭제"
        onConfirm={() =>
          deleteTemplateConfirmId &&
          handleDeleteTemplate(deleteTemplateConfirmId)
        }
        onCancel={() => setDeleteTemplateConfirmId(null)}
        type="danger"
        isLoading={isDeleting}
      />

      <AnimatePresence>
        {isNationalityModalOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">
                  {selectedNationality ? "국적 수정" : "국적 추가"}
                </h3>
                <button
                  onClick={() => setIsNationalityModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                >
                  <X size={20} />
                </button>
              </div>
              <form onSubmit={handleSaveNationality} className="p-6 space-y-4">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      국적명
                    </label>
                    <input
                      required
                      className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white transition-shadow"
                      value={nationalityFormData.name || ""}
                      onChange={(e) =>
                        setNationalityFormData({
                          ...nationalityFormData,
                          name: e.target.value,
                        })
                      }
                      placeholder="예: 대한민국, 미국, 기타 등"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      영문명 (선택)
                    </label>
                    <input
                      className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white transition-shadow"
                      value={nationalityFormData.englishName || ""}
                      onChange={(e) =>
                        setNationalityFormData({
                          ...nationalityFormData,
                          englishName: e.target.value,
                        })
                      }
                      placeholder="예: Republic of Korea, United States"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      MRZ/ICAO 코드 (선택)
                    </label>
                    <input
                      className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white transition-shadow"
                      value={nationalityFormData.mrzCode || ""}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase().replace(/\s/g, "");
                        setNationalityFormData({
                          ...nationalityFormData,
                          mrzCode: val,
                        });
                      }}
                      placeholder="예: KOR, CHN (3자리 영문 대문자)"
                    />
                    {getMrzValidationError(nationalityFormData.mrzCode) && (
                      <p className="text-xs text-red-500 font-medium mt-1">
                        {getMrzValidationError(nationalityFormData.mrzCode)}
                      </p>
                    )}
                    {!getMrzValidationError(nationalityFormData.mrzCode) && getMrzWarning(nationalityFormData.mrzCode) && (
                      <p className="text-xs text-amber-500 font-semibold mt-1">
                        {getMrzWarning(nationalityFormData.mrzCode)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex gap-3 pt-6">
                  <button
                    type="button"
                    onClick={() => setIsNationalityModalOpen(false)}
                    className="flex-1 py-4 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nameVal = (nationalityFormData.name || "").trim();
                      if (!nameVal) {
                        setToast({ message: "국적명을 입력해주세요.", type: "error" });
                        return;
                      }
                      const mrzErr = getMrzValidationError(nationalityFormData.mrzCode);
                      if (mrzErr) {
                        setToast({ message: mrzErr, type: "error" });
                        return;
                      }
                      setSaveNationalityConfirm(true);
                    }}
                    disabled={isSaving || !!getMrzValidationError(nationalityFormData.mrzCode)}
                    className="flex-[2] py-4 bg-blue-600 text-white font-bold rounded-2xl hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isSaving ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <Save size={20} />
                        저장
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={saveNationalityConfirm}
        title="국적 저장"
        message="입력하신 내용으로 국적 정보를 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={() => handleSaveNationality()}
        onCancel={() => setSaveNationalityConfirm(false)}
        type="info"
        isLoading={isSaving}
      />
      <ConfirmModal
        isOpen={!!deleteNationalityConfirmId}
        title="국적 삭제"
        message="정말 이 국적을 삭제하시겠습니까?"
        confirmText="삭제"
        onConfirm={() =>
          deleteNationalityConfirmId &&
          handleDeleteNationality(deleteNationalityConfirmId)
        }
        onCancel={() => setDeleteNationalityConfirmId(null)}
        type="danger"
        isLoading={isDeleting}
      />

      <AnimatePresence>
        {isTemplateModalOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg max-h-[90vh] flex flex-col rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <h3 className="text-xl font-bold dark:text-white">
                  {selectedTemplate ? "서식 수정" : "신규 서식 등록"}
                </h3>
                <button
                  onClick={handleCloseTemplateModal}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6 flex-1 overflow-y-auto">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    카테고리
                  </label>
                  <select
                    className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    value={templateFormData.category}
                    onChange={(e) =>
                      setTemplateFormData({
                        ...templateFormData,
                        category: e.target.value,
                      })
                    }
                  >
                    <option value="출입국(VISA)">출입국(VISA)</option>
                    <option value="인허가">인허가</option>
                    <option value="기업인증">기업인증</option>
                    <option value="토지보상">토지보상</option>
                    <option value="기타">기타</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    서식 이름
                  </label>
                  <input
                    type="text"
                    className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    value={templateFormData.name}
                    onChange={(e) =>
                      setTemplateFormData({
                        ...templateFormData,
                        name: e.target.value,
                      })
                    }
                    placeholder="예: 통합신청서"
                  />
                </div>

                {/* 연동업무 설정 */}
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    연동업무 (선택)
                  </label>
                  <select
                    className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                    value={templateFormData.linkedTaskContent || ""}
                    onChange={(e) =>
                      setTemplateFormData({
                        ...templateFormData,
                        linkedTaskContent: e.target.value,
                        isDefault: e.target.value ? templateFormData.isDefault : false,
                      })
                    }
                  >
                    <option value="">연동 안 함 (공통 서식)</option>
                    <option value="구직자 등록">구직자 등록 (구직외국인 체크리스트)</option>
                    {visaTaskContents && visaTaskContents.map((vt) => (
                      <option key={vt.id} value={vt.content}>
                        {vt.content}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-neutral-400 dark:text-neutral-500">
                    특정 업무 수행 또는 체크리스트 조회 시 연동할 업무를 지정합니다.
                  </p>
                </div>

                {/* 기본 서식 여부 */}
                {templateFormData.linkedTaskContent && (
                  <div className="p-4 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 rounded-2xl">
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={!!templateFormData.isDefault}
                        onChange={(e) =>
                          setTemplateFormData({
                            ...templateFormData,
                            isDefault: e.target.checked,
                          })
                        }
                        className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-800"
                      />
                      <div>
                        <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                          <Star size={14} className="fill-amber-500 text-amber-500" />
                          '{templateFormData.linkedTaskContent}'의 기본 서식으로 지정
                        </span>
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 leading-relaxed">
                          해당 업무에서 PDF 자동작성을 실행할 때 이 서식이 최우선으로 자동 선택됩니다. (업무당 1개만 허용되며, 다른 서식의 기본값은 자동 해제됩니다)
                        </p>
                      </div>
                    </label>
                  </div>
                )}

                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                    파일 업로드
                  </label>
                  <div className="flex flex-col gap-4">
                    <div className="space-y-4">
                      {[
                        { id: "pdf", label: "1. PDF 서식", accept: ".pdf" },
                        {
                          id: "hwp",
                          label: "2. 한글 서식 (hwp/hwpx)",
                          accept: ".hwp,.hwpx",
                        },
                        {
                          id: "word",
                          label: "3. Word 서식",
                          accept: ".doc,.docx",
                        },
                        {
                          id: "write_pdf",
                          label: "4. 작성용 PDF",
                          accept: ".pdf",
                        },
                      ].map((cat, cIdx) => {
                        const fileForCat = templateFormData.files.find(
                          (f) => f.fileCategory === cat.id,
                        );

                        return (
                          <div
                            key={`file-cat-${cat.id}-${cIdx}`}
                            className="border border-neutral-200 dark:border-neutral-700 rounded-xl p-4"
                          >
                            <div className="flex justify-between items-start mb-3">
                              <div className="flex flex-col">
                                <span className="font-semibold text-sm dark:text-neutral-200">
                                  {cat.label}
                                </span>
                                {cat.id === "write_pdf" && (
                                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
                                    도장, 사무소명, 담당자명 등이 미리 작성된 실제 출력용 PDF입니다. 좌표 편집 화면에서는 이 파일을 우선 사용합니다.
                                  </span>
                                )}
                              </div>
                              {fileForCat && !isUploading && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const idx =
                                      templateFormData.files.indexOf(
                                        fileForCat,
                                      );
                                    if (idx >= 0)
                                      handleRemoveTemplateFileItem(idx);
                                  }}
                                  className="text-xs text-red-500 hover:text-red-600 flex items-center gap-1 shrink-0 ml-2 mt-0.5"
                                >
                                  <X size={14} /> 삭제
                                </button>
                              )}
                            </div>

                            {fileForCat ? (
                              <div className="flex items-center justify-between bg-neutral-50 dark:bg-neutral-800 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700/50">
                                <div className="flex items-center gap-2">
                                  <FileText
                                    size={16}
                                    className="text-blue-600 shrink-0"
                                  />
                                  <span className="text-xs font-medium dark:text-white truncate max-w-[150px]">
                                    {fileForCat.fileName}
                                  </span>
                                </div>
                                {cat.id !== "write_pdf" ? (
                                  <select
                                    value={fileForCat.useFor || "both"}
                                    onChange={(e) => {
                                      const newFiles = [
                                        ...templateFormData.files,
                                      ];
                                      const idx = newFiles.findIndex(
                                        (f) => f.fileCategory === cat.id,
                                      );
                                      if (idx >= 0) {
                                        newFiles[idx].useFor = e.target
                                          .value as any;
                                        setTemplateFormData({
                                          ...templateFormData,
                                          files: newFiles,
                                        });
                                      }
                                    }}
                                    className="text-xs p-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-700 dark:text-neutral-300"
                                  >
                                    <option value="both">
                                      기본 (미리보기+다운로드)
                                    </option>
                                    <option value="preview">미리보기 전용</option>
                                    <option value="download_1">다운로드 1</option>
                                    <option value="download_2">다운로드 2</option>
                                  </select>
                                ) : (
                                  <span className="text-[10px] text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-2.5 py-1 rounded-md font-bold">
                                    좌표 편집 전용
                                  </span>
                                )}
                              </div>
                            ) : (
                              <label
                                className={cn(
                                  "flex flex-col items-center justify-center w-full h-24 border-2 border-dashed rounded-lg cursor-pointer transition-all",
                                  isDraggingTemplate
                                    ? "border-blue-500 bg-blue-50 dark:bg-blue-900/20"
                                    : "border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800",
                                  isUploading
                                    ? "opacity-50 pointer-events-none"
                                    : "",
                                )}
                                onDragOver={handleDragOverTemplate}
                                onDragLeave={handleDragLeaveTemplate}
                                onDrop={(e) =>
                                  handleFileUpload(e, cat.id as any)
                                }
                              >
                                <div className="flex flex-col items-center justify-center pt-4 pb-4">
                                  <Upload
                                    size={20}
                                    className="mb-2 text-neutral-400"
                                  />
                                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                                    클릭하거나 드래그하여 업로드
                                  </p>
                                </div>
                                <input
                                  type="file"
                                  className="hidden"
                                  accept={cat.accept}
                                  onChange={(e) =>
                                    handleFileUpload(e, cat.id as any)
                                  }
                                  disabled={isUploading}
                                />
                              </label>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {isUploading && (
                      <div className="space-y-1.5 p-3 bg-blue-50/50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30 rounded-xl mt-2">
                        <div className="flex justify-between text-xs font-semibold text-blue-600 dark:text-blue-400">
                          <span className="flex items-center gap-1">
                            파일 업로드 중...
                            <button
                              type="button"
                              onClick={cancelUpload}
                              className="text-neutral-400 hover:text-red-500 transition-colors ml-1"
                              title="업로드 취소"
                            >
                              <X size={14} />
                            </button>
                          </span>
                          <span>{Math.round(uploadProgress)}%</span>
                        </div>
                        <div className="w-full h-2 bg-blue-100 dark:bg-blue-900/50 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-500 transition-all duration-300 ease-out"
                            style={{ width: `${uploadProgress}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {profile.role === "admin" && (
                      <StaffTemplatePdfManager
                        templateDocId={selectedTemplate?.id || null}
                        templateCategory={templateFormData.category}
                        templateName={templateFormData.name}
                        profile={profile}
                        users={users}
                        onToast={(message, type) => setToast({ message, type })}
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex gap-3 shrink-0">
                <button
                  onClick={handleCloseTemplateModal}
                  className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                >
                  취소
                </button>
                <button
                  onClick={handleSaveTemplate}
                  disabled={isSaving}
                  className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isSaving ? "저장 중..." : "저장"}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={saveConfirm}
        title="직원 정보 저장"
        message="입력하신 내용으로 직원 정보를 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={() => handleSubmit()}
        onCancel={() => setSaveConfirm(false)}
        type="info"
        isLoading={isSaving}
      />

      <ConfirmModal
        isOpen={saveVisaConfirm}
        title="체류자격 저장"
        message="입력하신 내용으로 체류자격 정보를 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={() => handleSaveVisa()}
        onCancel={() => setSaveVisaConfirm(false)}
        type="info"
        isLoading={isSaving}
      />

      <ConfirmModal
        isOpen={!!deleteConfirmId}
        title="직원 삭제"
        message="정말 이 직원을 삭제하시겠습니까? 삭제된 데이터는 복구할 수 없습니다."
        confirmText="삭제"
        onConfirm={() => deleteConfirmId && handleDeleteUser(deleteConfirmId)}
        onCancel={() => setDeleteConfirmId(null)}
        type="danger"
        isLoading={isDeleting}
      />

      <ConfirmModal
        isOpen={isDeleteStampConfirmOpen}
        title="직원 도장 삭제"
        message={`${selectedUser?.displayName || "직원"}의 등록된 도장을 삭제하시겠습니까? 삭제 후 서식의 도장 칸은 빈칸으로 출력됩니다.`}
        confirmText="삭제"
        onConfirm={handleConfirmDeleteStaffStamp}
        onCancel={() => setIsDeleteStampConfirmOpen(false)}
        type="danger"
        isLoading={isSavingStaffStamp}
      />

      <ConfirmModal
        isOpen={!!deleteVisaConfirmId}
        title="체류자격 삭제"
        message="정말 이 체류자격을 삭제하시겠습니까? 삭제된 데이터는 복구할 수 없습니다."
        confirmText="삭제"
        onConfirm={() =>
          deleteVisaConfirmId && handleDeleteVisa(deleteVisaConfirmId)
        }
        onCancel={() => setDeleteVisaConfirmId(null)}
        type="danger"
        isLoading={isDeleting}
      />

      <ConfirmModal
        isOpen={deleteVisaDataConfirm}
        title="체류자격 전체 삭제"
        message="정말 모든 체류자격 데이터를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        onConfirm={handleDeleteAllVisaData}
        onCancel={() => setDeleteVisaDataConfirm(false)}
        type="danger"
        isLoading={isDeletingVisaData}
      />

      <ConfirmModal
        isOpen={isClearDataConfirmOpen}
        title="데이터 초기화"
        message="정말 모든 데이터를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
        confirmText="초기화"
        onConfirm={handleClearTestData}
        onCancel={() => setIsClearDataConfirmOpen(false)}
        type="danger"
        isLoading={isClearingData}
      />

      <ConfirmModal
        isOpen={isPhotoMigrationConfirmOpen}
        title="프로필 사진 동기화"
        message="기존 업무 파일에서 프로필 사진(프로필사진·표준규격사진·증명사진·여권사진)을 찾아 고객과 구직자 문서에 반영합니다. 이미 사진이 있는 경우 더 최신 파일일 때만 업데이트합니다. 진행하시겠습니까?"
        confirmText="동기화"
        cancelText="취소"
        onConfirm={handleConfirmProfilePhotoMigration}
        onCancel={() => {
          if (!isMigratingPhotos) setIsPhotoMigrationConfirmOpen(false);
        }}
        type="info"
        isLoading={isMigratingPhotos}
      />

      <AnimatePresence>
        {isMigratingPhotos && (
          <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 p-8"
            >
              <div className="flex items-start gap-4">
                <div className="p-3 bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 rounded-2xl shrink-0">
                  <RotateCw size={24} className="animate-spin" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-bold dark:text-white">
                    프로필 사진 동기화 진행 중
                  </h3>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1.5">
                    {photoMigrationProgress ||
                      "업무 파일을 검사하고 프로필 사진을 동기화하고 있습니다..."}
                  </p>
                  <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-3">
                    완료될 때까지 잠시만 기다려 주세요.
                  </p>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {photoMigrationResult && (
          <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="px-6 py-5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "p-2.5 rounded-2xl",
                      photoMigrationResult.errors.length > 0
                        ? "bg-amber-50 text-amber-600 dark:bg-amber-900/20 dark:text-amber-400"
                        : "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400",
                    )}
                  >
                    {photoMigrationResult.errors.length > 0 ? (
                      <AlertCircle size={20} />
                    ) : (
                      <CheckCircle2 size={20} />
                    )}
                  </div>
                  <h3 className="text-lg font-bold dark:text-white">
                    프로필 사진 동기화 결과
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPhotoMigrationResult(null)}
                  aria-label="결과창 닫기"
                  className="p-2 rounded-xl text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-100 dark:border-neutral-800">
                    <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      검사한 파일 수
                    </div>
                    <div className="text-xl font-bold text-neutral-900 dark:text-white mt-1">
                      {photoMigrationResult.totalTaskFilesScanned.toLocaleString()}건
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-100 dark:border-neutral-800">
                    <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                      찾은 사진 수
                    </div>
                    <div className="text-xl font-bold text-neutral-900 dark:text-white mt-1">
                      {photoMigrationResult.profileFilesFound.toLocaleString()}건
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/40">
                    <div className="text-xs font-medium text-blue-600 dark:text-blue-400">
                      고객 업데이트
                    </div>
                    <div className="text-lg font-bold text-blue-700 dark:text-blue-300 mt-1">
                      고객 {photoMigrationResult.customersUpdated.toLocaleString()}명 업데이트
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-900/20 border border-indigo-100 dark:border-indigo-900/40">
                    <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                      구직자 업데이트
                    </div>
                    <div className="text-lg font-bold text-indigo-700 dark:text-indigo-300 mt-1">
                      구직자 {photoMigrationResult.jobSeekersUpdated.toLocaleString()}명
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-sm font-bold text-neutral-800 dark:text-neutral-200 mb-2">
                    실패 내용{" "}
                    {photoMigrationResult.errors.length > 0 && (
                      <span className="text-rose-600 dark:text-rose-400">
                        ({photoMigrationResult.errors.length}건)
                      </span>
                    )}
                  </div>
                  {photoMigrationResult.errors.length === 0 ? (
                    <div className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-100 dark:border-neutral-800 text-sm text-neutral-500 dark:text-neutral-400">
                      실패한 항목이 없습니다.
                    </div>
                  ) : (
                    <ul className="max-h-44 overflow-y-auto space-y-1.5 p-3.5 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300">
                      {photoMigrationResult.errors.map((errMsg, idx) => (
                        <li key={idx} className="leading-relaxed break-words">
                          • {errMsg}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="px-6 py-4 bg-neutral-50 dark:bg-neutral-800/40 border-t border-neutral-100 dark:border-neutral-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setPhotoMigrationResult(null)}
                  className="px-6 py-2.5 rounded-xl font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isImportModalOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={cn(
                "bg-white dark:bg-neutral-900 w-full rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 transition-all",
                (importStep === "preview" || importStep === "result") &&
                  importTarget === "visaTypes"
                  ? "max-w-4xl"
                  : importTarget === "visaTypes"
                    ? "max-w-2xl"
                    : (importStep === "preview" || importStep === "result") &&
                        importTarget === "nationalities"
                      ? "max-w-3xl"
                      : "max-w-lg",
              )}
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">
                  {importTarget === "visaTypes"
                    ? `체류자격 데이터 가져오기 ${
                        importStep === "result"
                          ? "(반영 완료)"
                          : importStep === "preview"
                            ? "(저장 전 미리보기 및 검증)"
                            : "(방식 선택 및 열 매핑)"
                      }`
                    : importTarget === "visaTaskContents"
                      ? "업무 내용 데이터 임포트"
                      : importTarget === "nationalities"
                        ? `국적 데이터 임포트 ${
                            importStep === "result"
                              ? "(가져오기 완료)"
                              : importStep === "preview"
                                ? "(미리보기 및 검증)"
                                : "(열 매핑)"
                          }`
                        : "요건 및 제출서류 데이터 임포트"}
                </h3>
                <button
                  onClick={() => setIsImportModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                >
                  <X size={20} />
                </button>
              </div>

              {importTarget === "visaTypes" && importStep === "result" && visaImportResult ? (
                <div className="p-6 space-y-5 flex flex-col max-h-[82vh] overflow-y-auto">
                  <div className="flex flex-col items-center justify-center text-center py-3 space-y-2">
                    {visaImportResult.failedRows.length > 0 ? (
                      <AlertTriangle className="text-amber-500" size={44} />
                    ) : (
                      <CheckCircle2 className="text-emerald-500" size={44} />
                    )}
                    <h4 className="text-lg font-bold dark:text-white">
                      {visaImportResult.failedRows.length > 0
                        ? "일부 항목을 제외하고 저장이 완료되었습니다"
                        : "체류자격 데이터가 안전하게 반영되었습니다"}
                    </h4>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      처리 방식:{" "}
                      <strong>
                        {visaImportResult.mode === "safe_merge"
                          ? "안전 병합 (기존 문서 ID 및 미포함 필드 유지)"
                          : "신규 추가만 (기존 데이터 미변경)"}
                      </strong>
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div className="bg-emerald-50 dark:bg-emerald-950/20 p-3 rounded-2xl text-center border border-emerald-100 dark:border-emerald-900/30">
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">신규 추가</div>
                      <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
                        {visaImportResult.newSaved}
                      </div>
                    </div>
                    <div className="bg-blue-50 dark:bg-blue-950/20 p-3 rounded-2xl text-center border border-blue-100 dark:border-blue-900/30">
                      <div className="text-[11px] text-blue-600 dark:text-blue-400 font-bold">기존 수정</div>
                      <div className="text-xl font-extrabold text-blue-700 dark:text-blue-300 mt-1">
                        {visaImportResult.updatedSaved}
                      </div>
                    </div>
                    <div className="bg-neutral-50 dark:bg-neutral-800/60 p-3 rounded-2xl text-center border border-neutral-200 dark:border-neutral-700">
                      <div className="text-[11px] text-neutral-500 font-bold">변경 없음(생략)</div>
                      <div className="text-xl font-extrabold text-neutral-700 dark:text-neutral-300 mt-1">
                        {visaImportResult.unchangedSkipped}
                      </div>
                    </div>
                    <div className="bg-indigo-50 dark:bg-indigo-950/20 p-3 rounded-2xl text-center border border-indigo-100 dark:border-indigo-900/30">
                      <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold">기존 데이터 유지</div>
                      <div className="text-xl font-extrabold text-indigo-700 dark:text-indigo-300 mt-1">
                        {visaImportResult.keptExistingCount}
                      </div>
                    </div>
                    <div className="bg-red-50 dark:bg-red-950/20 p-3 rounded-2xl text-center border border-red-100 dark:border-red-900/30">
                      <div className="text-[11px] text-red-600 dark:text-red-400 font-bold">저장 실패</div>
                      <div className="text-xl font-extrabold text-red-700 dark:text-red-300 mt-1">
                        {visaImportResult.failedRows.length}
                      </div>
                    </div>
                  </div>

                  {visaRefreshState === "loading" && (
                    <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30 flex items-center gap-2 text-xs text-blue-700 dark:text-blue-300">
                      <RotateCw size={15} className="animate-spin shrink-0" />
                      <span>화면의 체류자격 목록을 최신 상태로 새로고침하는 중입니다...</span>
                    </div>
                  )}

                  {visaRefreshState === "success" && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 size={15} className="shrink-0" />
                      <span>체류자격 목록과 검색 화면이 즉시 최신 데이터로 동기화되었습니다.</span>
                    </div>
                  )}

                  {visaRefreshState === "failed" && (
                    <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 space-y-2.5 text-xs text-amber-800 dark:text-amber-300">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-500" />
                        <div>
                          <div className="font-bold">Firestore 저장은 완료되었으나 화면 새로고침에 실패했습니다</div>
                          <p className="mt-0.5 leading-relaxed">
                            {visaRefreshError || "네트워크 상태를 확인한 뒤 아래 버튼으로 목록 새로고침만 다시 시도해주세요. (데이터가 중복 저장되지 않습니다.)"}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRetryVisaRefresh}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 text-white font-bold hover:bg-amber-700 transition-colors"
                      >
                        <RotateCw size={14} />
                        새로고침만 다시 시도
                      </button>
                    </div>
                  )}

                  {visaImportResult.failedRows.length > 0 && (
                    <div className="p-4 bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 rounded-2xl space-y-2">
                      <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-bold text-xs">
                        <AlertCircle size={16} />
                        <span>저장 실패 항목 ({visaImportResult.failedRows.length}건)</span>
                      </div>
                      <div className="max-h-36 overflow-y-auto divide-y divide-red-100/60 dark:divide-red-900/30 text-xs">
                        {visaImportResult.failedRows.map((fail, idx) => (
                          <div key={`visa-fail-${fail.rowNumber}-${idx}`} className="py-1.5 text-neutral-700 dark:text-neutral-300">
                            <span className="font-bold text-red-600 mr-2">행 {fail.rowNumber} ({fail.code}):</span>
                            {fail.error}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 flex">
                    <button
                      type="button"
                      onClick={() => {
                        setIsImportModalOpen(false);
                        setImportStep("map");
                        setVisaImportPreview(null);
                        setVisaImportResult(null);
                        setImportData([]);
                        setImportTarget(null);
                      }}
                      className="w-full bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 font-bold py-4 rounded-2xl hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors"
                    >
                      확인 및 닫기
                    </button>
                  </div>
                </div>
              ) : importTarget === "visaTypes" && importStep === "preview" && visaImportPreview ? (
                <div className="p-6 space-y-4 flex flex-col max-h-[82vh]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-neutral-500 dark:text-neutral-400">
                      처리 방식:{" "}
                      <strong className="text-neutral-800 dark:text-white">
                        {visaImportPreview.mode === "safe_merge"
                          ? "안전 병합 (기본값)"
                          : "신규 추가만"}
                      </strong>
                      {" · "}
                      카드를 클릭하여 상태별 행을 필터링할 수 있습니다.
                    </div>
                    <div className="flex gap-1 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setVisaImportMode("safe_merge");
                          handleGoToVisaPreview("safe_merge");
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded-lg font-bold transition-colors",
                          visaImportPreview.mode === "safe_merge"
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-neutral-500",
                        )}
                      >
                        안전 병합
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVisaImportMode("add_only");
                          handleGoToVisaPreview("add_only");
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded-lg font-bold transition-colors",
                          visaImportPreview.mode === "add_only"
                            ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-neutral-500",
                        )}
                      >
                        신규 추가만
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                    <button
                      type="button"
                      onClick={() => setVisaPreviewFilter("all")}
                      className={cn(
                        "p-2.5 rounded-xl border transition-all",
                        visaPreviewFilter === "all"
                          ? "bg-neutral-100 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-600"
                          : "bg-neutral-50 dark:bg-neutral-800/40 border-transparent",
                      )}
                    >
                      <div className="text-[10px] text-neutral-500 font-bold">엑셀 전체</div>
                      <div className="text-base font-extrabold dark:text-white">{visaImportPreview.summary.totalRows}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisaPreviewFilter("new")}
                      className={cn(
                        "p-2.5 rounded-xl border transition-all",
                        visaPreviewFilter === "new"
                          ? "bg-emerald-100 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700"
                          : "bg-emerald-50/60 dark:bg-emerald-950/15 border-transparent",
                      )}
                    >
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">신규 추가</div>
                      <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300">{visaImportPreview.summary.newCount}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisaPreviewFilter("update")}
                      className={cn(
                        "p-2.5 rounded-xl border transition-all",
                        visaPreviewFilter === "update"
                          ? "bg-blue-100 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700"
                          : "bg-blue-50/60 dark:bg-blue-950/15 border-transparent",
                      )}
                    >
                      <div className="text-[10px] text-blue-600 dark:text-blue-400 font-bold">기존 수정</div>
                      <div className="text-base font-extrabold text-blue-700 dark:text-blue-300">{visaImportPreview.summary.updateCount}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVisaPreviewFilter("unchanged")}
                      className={cn(
                        "p-2.5 rounded-xl border transition-all",
                        visaPreviewFilter === "unchanged"
                          ? "bg-neutral-200 dark:bg-neutral-700 border-neutral-400"
                          : "bg-neutral-50 dark:bg-neutral-800/40 border-transparent",
                      )}
                    >
                      <div className="text-[10px] text-neutral-500 font-bold">변경 없음</div>
                      <div className="text-base font-extrabold text-neutral-700 dark:text-neutral-300">{visaImportPreview.summary.unchangedCount}</div>
                    </button>
                    <div className="p-2.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/15 border border-transparent">
                      <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">기존 유지(미포함)</div>
                      <div className="text-base font-extrabold text-indigo-700 dark:text-indigo-300">{visaImportPreview.summary.keptExistingCount}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setVisaPreviewFilter("issues")}
                      className={cn(
                        "p-2.5 rounded-xl border transition-all",
                        visaPreviewFilter === "issues"
                          ? "bg-red-100 dark:bg-red-950/40 border-red-300 dark:border-red-700"
                          : "bg-red-50/60 dark:bg-red-950/15 border-transparent",
                      )}
                    >
                      <div className="text-[10px] text-red-600 dark:text-red-400 font-bold">중복·상위·오류</div>
                      <div className="text-base font-extrabold text-red-700 dark:text-red-300">
                        {visaImportPreview.summary.duplicateCount +
                          visaImportPreview.summary.invalidParentCount +
                          visaImportPreview.summary.errorCount}
                      </div>
                    </button>
                  </div>

                  {visaImportPreview.hasBlockingIssues && (
                    <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800/40 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
                      <AlertCircle size={16} className="shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="font-bold">
                          저장이 차단되었습니다 (중복 약호 {visaImportPreview.summary.duplicateCount}건, 잘못된 상위약호 {visaImportPreview.summary.invalidParentCount}건, 오류 {visaImportPreview.summary.errorCount}건)
                        </div>
                        <p className="leading-relaxed">
                          중복 신약호나 잘못된 상위 체류자격(자기참조·미등록 상위·순환참조)은 자동 덮어쓰기나 임의 수정하지 않습니다. 엑셀 파일을 수정한 뒤 다시 업로드해주세요.
                        </p>
                      </div>
                    </div>
                  )}

                  {!visaImportPreview.hasBlockingIssues && visaImportPreview.hasWarnings && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 space-y-2 text-xs text-amber-800 dark:text-amber-300">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-500" />
                        <div>
                          <div className="font-bold">
                            추가 확인이 필요한 항목이 {visaImportPreview.summary.warningCount}건 있습니다
                          </div>
                          <p className="mt-0.5 leading-relaxed">
                            개별 체크리스트와 상위 적용 제외 업무 충돌 또는 기존 상위약호의 명시적 해제 항목을 아래 목록에서 확인해주세요.
                          </p>
                        </div>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer font-semibold">
                        <input
                          type="checkbox"
                          checked={visaImportConflictConfirmed}
                          onChange={(e) => setVisaImportConflictConfirmed(e.target.checked)}
                          className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                        />
                        <span>위 주의 항목을 확인했으며 안전 병합/저장을 진행합니다.</span>
                      </label>
                    </div>
                  )}

                  <div className="border border-neutral-100 dark:border-neutral-800 rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
                    <div className="overflow-x-auto overflow-y-auto max-h-[320px]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-neutral-50 dark:bg-neutral-800/60 sticky top-0 z-10">
                          <tr className="border-b border-neutral-100 dark:border-neutral-800">
                            <th className="py-2.5 px-3 font-bold text-neutral-400 w-12">행</th>
                            <th className="py-2.5 px-3 font-bold text-neutral-400 w-24">신약호</th>
                            <th className="py-2.5 px-3 font-bold text-neutral-400 w-28">상위약호</th>
                            <th className="py-2.5 px-3 font-bold text-neutral-400 w-28">상태</th>
                            <th className="py-2.5 px-3 font-bold text-neutral-400">변경 전/후 및 검증 내용</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                          {visaImportPreview.rows
                            .filter((row) => {
                              if (visaPreviewFilter === "all") return true;
                              if (visaPreviewFilter === "issues") {
                                return (
                                  row.status === "duplicate_code" ||
                                  row.status === "invalid_parent" ||
                                  row.status === "error"
                                );
                              }
                              if (visaPreviewFilter === "warnings") {
                                return row.warnings.length > 0;
                              }
                              return row.status === visaPreviewFilter;
                            })
                            .map((row) => (
                              <tr
                                key={`visa-prev-row-${row.rowNumber}-${row.code}`}
                                className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/40 align-top"
                              >
                                <td className="py-2.5 px-3 text-neutral-500 font-medium">{row.rowNumber}</td>
                                <td className="py-2.5 px-3 font-bold dark:text-white whitespace-nowrap">
                                  {row.code || <span className="text-red-500">비어 있음</span>}
                                  {row.name && (
                                    <div className="text-[10px] font-normal text-neutral-400 truncate max-w-[140px]">
                                      {row.name}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                                  {row.parentCodeDisplay || "-"}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  {row.status === "new" && (
                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                                      신규 추가
                                    </span>
                                  )}
                                  {row.status === "update" && (
                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                                      기존 수정
                                    </span>
                                  )}
                                  {row.status === "unchanged" && (
                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                                      변경 없음
                                    </span>
                                  )}
                                  {row.status === "duplicate_code" && (
                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300">
                                      중복 약호
                                    </span>
                                  )}
                                  {row.status === "invalid_parent" && (
                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300">
                                      잘못된 상위
                                    </span>
                                  )}
                                  {row.status === "error" && (
                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300">
                                      오류
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 space-y-1">
                                  {row.messages.map((msg, mIdx) => (
                                    <div
                                      key={mIdx}
                                      className={cn(
                                        "text-[11px]",
                                        row.status === "duplicate_code" ||
                                          row.status === "invalid_parent" ||
                                          row.status === "error"
                                          ? "text-red-600 dark:text-red-400 font-semibold"
                                          : "text-neutral-600 dark:text-neutral-400",
                                      )}
                                    >
                                      {msg}
                                    </div>
                                  ))}
                                  {row.changes.length > 0 && (
                                    <div className="space-y-1 pt-1">
                                      {row.changes.map((diff, dIdx) => (
                                        <div
                                          key={dIdx}
                                          className="text-[11px] bg-blue-50/60 dark:bg-blue-950/20 px-2 py-1 rounded-lg text-neutral-700 dark:text-neutral-300"
                                        >
                                          <span className="font-bold text-blue-700 dark:text-blue-400 mr-1.5">
                                            [{diff.label}]
                                          </span>
                                          <span className="line-through text-neutral-400 mr-1.5 break-all">
                                            {diff.before.length > 60
                                              ? `${diff.before.slice(0, 60)}...`
                                              : diff.before}
                                          </span>
                                          <span className="text-neutral-400 mr-1.5">→</span>
                                          <span className="font-semibold text-neutral-900 dark:text-white break-all">
                                            {diff.after.length > 60
                                              ? `${diff.after.slice(0, 60)}...`
                                              : diff.after}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  {row.warnings.map((warn, wIdx) => (
                                    <div
                                      key={wIdx}
                                      className="text-[11px] text-amber-700 dark:text-amber-400 font-medium bg-amber-50/70 dark:bg-amber-950/20 px-2 py-1 rounded-lg"
                                    >
                                      주의: {warn}
                                    </div>
                                  ))}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {visaImportPreview.keptExistingCodes.length > 0 && (
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-800/50 px-3 py-2 rounded-xl">
                      엑셀에 포함되지 않은 기존 체류자격{" "}
                      <strong>{visaImportPreview.keptExistingCodes.length}건</strong>은 삭제되지 않고 그대로 유지됩니다.
                    </div>
                  )}

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setImportStep("map")}
                      disabled={isImporting}
                      className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors disabled:opacity-50"
                    >
                      이전
                    </button>
                    <button
                      type="button"
                      onClick={handleProcessImport}
                      disabled={
                        isImporting ||
                        visaImportPreview.hasBlockingIssues ||
                        (visaImportPreview.hasWarnings && !visaImportConflictConfirmed) ||
                        (visaImportPreview.summary.newCount === 0 &&
                          visaImportPreview.summary.updateCount === 0)
                      }
                      className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isImporting
                        ? `반영 중 (${importProgress}%)`
                        : visaImportPreview.mode === "safe_merge"
                          ? `안전 병합 저장 (신규 ${visaImportPreview.summary.newCount} · 수정 ${visaImportPreview.summary.updateCount})`
                          : `신규 체류자격 추가 (${visaImportPreview.summary.newCount}건)`}
                    </button>
                  </div>
                </div>
              ) : importTarget === "nationalities" && importStep === "result" && importResult ? (
                <div className="p-6 space-y-6 flex flex-col max-h-[80vh] overflow-y-auto">
                  <div className="flex flex-col items-center justify-center text-center py-4 space-y-2">
                    <CheckCircle2 className="text-emerald-500" size={48} />
                    <h4 className="text-lg font-bold dark:text-white">가져오기가 완료되었습니다</h4>
                    <p className="text-xs text-neutral-400">데이터베이스에 국적 데이터가 안전하게 처리되었습니다.</p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="bg-emerald-50 dark:bg-emerald-950/20 p-3 rounded-2xl text-center border border-emerald-100/50 dark:border-emerald-900/10">
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">정상 가져오기 성공</div>
                      <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
                        {importResult.importedNormal || 0}
                      </div>
                    </div>
                    <div className="bg-indigo-50 dark:bg-indigo-950/20 p-3 rounded-2xl text-center border border-indigo-100/50 dark:border-indigo-900/10">
                      <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">중복 후보 등록</div>
                      <div className="text-xl font-extrabold text-indigo-700 dark:text-indigo-300 mt-1">
                        {importResult.importedDuplicate || 0}
                      </div>
                    </div>
                    <div className="bg-blue-50 dark:bg-blue-950/20 p-3 rounded-2xl text-center border border-blue-100/50 dark:border-blue-900/10">
                      <div className="text-[10px] text-blue-600 dark:text-blue-400 font-bold">MRZ 미포함 신규 등록</div>
                      <div className="text-xl font-extrabold text-blue-700 dark:text-blue-300 mt-1">
                        {importResult.importedWithoutMrz || 0}
                      </div>
                    </div>
                    <div className="bg-emerald-50/50 dark:bg-emerald-950/10 p-3 rounded-2xl text-center border border-emerald-100/30">
                      <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">기존 레코드 업데이트</div>
                      <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
                        {importResult.updated || 0}
                      </div>
                    </div>
                    <div className="bg-neutral-50 dark:bg-neutral-800/50 p-3 rounded-2xl text-center border border-neutral-100 dark:border-neutral-800">
                      <div className="text-[10px] text-neutral-500 font-bold">총 성공 레코드 수</div>
                      <div className="text-xl font-extrabold text-neutral-700 dark:text-neutral-300 mt-1">
                        {importResult.totalCompleted || 0}
                      </div>
                    </div>
                    <div className="bg-red-50 dark:bg-red-950/20 p-3 rounded-2xl text-center border border-red-100/50 dark:border-red-900/10">
                      <div className="text-[10px] text-red-600 dark:text-red-400 font-bold">오류 제외 수 (스킵)</div>
                      <div className="text-xl font-extrabold text-red-700 dark:text-red-300 mt-1">
                        {importResult.invalidSkipped || 0}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/30 rounded-2xl space-y-1">
                    <div className="text-indigo-700 dark:text-indigo-400 font-bold text-xs">
                      중복 국적 등록 정책 안내
                    </div>
                    <p className="text-[11px] text-neutral-600 dark:text-neutral-400 leading-relaxed">
                      중복 국적은 별도 레코드로 저장되었습니다. 이후 여권 OCR에서 동일한 MRZ 코드의 국적이 여러 개 검색되면 사용자가 후보 중에서 선택하게 됩니다.
                    </p>
                  </div>

                  {importResult.duplicateCandidateRows && importResult.duplicateCandidateRows.length > 0 && (
                    <div className="p-4 bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/30 rounded-2xl space-y-2">
                      <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-400 font-bold text-xs">
                        <AlertTriangle size={16} />
                        <span>가져온 중복 후보 상세 내역 ({importResult.duplicateCandidateRows.length}건)</span>
                      </div>
                      <div className="space-y-1.5 max-h-[120px] overflow-y-auto divide-y divide-indigo-100/50 dark:divide-indigo-950/30 pr-1">
                        {importResult.duplicateCandidateRows.map((dup, idx) => (
                          <div key={idx} className="text-[10px] text-neutral-600 dark:text-neutral-400 pt-1.5 first:pt-0">
                            <span className="font-bold text-indigo-600 mr-1.5">행 {dup.rowNumber}:</span>
                            <span className="font-semibold dark:text-white">{dup.name} ({dup.englishName || "N/A"})</span>
                            <span className="ml-1 px-1 bg-indigo-100 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-200 rounded text-[9px] font-bold">{dup.dupType}</span>
                            {dup.matchingDb && dup.matchingDb.length > 0 && (
                              <div className="text-[9px] text-neutral-400 mt-0.5 truncate">
                                ↳ 매칭 기존 데이터: {dup.matchingDb.join(", ")}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {importResult.manualCorrectionRows.length > 0 && (
                    <div className="p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30 rounded-2xl space-y-2">
                      <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-xs">
                        <AlertTriangle size={16} />
                        <span>수동 보정이 필요한 행 안내 ({importResult.manualCorrectionRows.length}건)</span>
                      </div>
                      <p className="text-[11px] text-neutral-600 dark:text-neutral-400 leading-relaxed">
                        다음 행들은 MRZ 코드 형식 오류가 있어서, 국적명은 저장하고 MRZ 코드는 수동 보정을 위해 공란 처리했습니다. 추후 확인 후 추가해 주세요.
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1 max-h-[80px] overflow-y-auto">
                        {importResult.manualCorrectionRows.map((rowNum, rIdx) => (
                          <span
                            key={`mcr-row-${rowNum}-${rIdx}`}
                            className="bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 px-2 py-0.5 rounded-lg text-xs font-mono font-bold border border-amber-200 dark:border-amber-900/50"
                          >
                            행 {rowNum}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {importResult.failures.length > 0 && (
                    <div className="p-4 bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 rounded-2xl space-y-2 flex-1 min-h-0 overflow-y-auto">
                      <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-bold text-xs">
                        <AlertCircle size={16} />
                        <span>저장 실패 오류 내역 ({importResult.failures.length}건)</span>
                      </div>
                      <div className="divide-y divide-red-100/50 dark:divide-red-950/30">
                        {importResult.failures.map((fail, i) => (
                          <div key={`fail-row-${fail.rowNumber || i}-${i}`} className="py-2 text-[11px] text-neutral-600 dark:text-neutral-400">
                            <span className="font-bold text-red-600 mr-2">행 {fail.rowNumber}:</span>
                            {fail.error}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-4 flex">
                    <button
                      onClick={() => {
                        setIsImportModalOpen(false);
                        setImportStep("map");
                        setImportResult(null);
                      }}
                      className="w-full bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 font-bold py-4 rounded-2xl hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors"
                    >
                      확인 및 닫기
                    </button>
                  </div>
                </div>
              ) : importTarget === "nationalities" && importStep === "preview" ? (
                <div className="p-6 space-y-6 flex flex-col max-h-[80vh]">
                  <div>
                    <h4 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 mb-2">
                      가져오기 요약 (분류별 카드를 클릭하여 행 필터링 가능)
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                      <button
                        type="button"
                        onClick={() => setPreviewFilter("all")}
                        className={cn(
                          "p-2 rounded-xl border transition-all text-center outline-none",
                          previewFilter === "all"
                            ? "bg-neutral-100 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-600 shadow-sm"
                            : "bg-neutral-50 dark:bg-neutral-800/30 border-transparent hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        )}
                      >
                        <div className="text-[10px] text-neutral-400 font-semibold">총 데이터</div>
                        <div className="text-sm font-bold dark:text-white">
                          {importSummary?.totalRows || 0}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewFilter("ready")}
                        className={cn(
                          "p-2 rounded-xl border transition-all text-center outline-none",
                          previewFilter === "ready"
                            ? "bg-emerald-100 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 shadow-sm"
                            : "bg-emerald-50/50 dark:bg-emerald-950/10 border-transparent hover:bg-emerald-50 dark:hover:bg-emerald-950/20"
                        )}
                      >
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">정상 가져오기</div>
                        <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                          {importSummary?.validRows || 0}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewFilter("ready_duplicate")}
                        className={cn(
                          "p-2 rounded-xl border transition-all text-center outline-none",
                          previewFilter === "ready_duplicate"
                            ? "bg-indigo-100 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 shadow-sm"
                            : "bg-indigo-50/50 dark:bg-indigo-950/10 border-transparent hover:bg-indigo-50 dark:hover:bg-indigo-950/20"
                        )}
                      >
                        <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">중복 후보</div>
                        <div className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                          {importSummary?.readyDuplicateRows || 0}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewFilter("ready_without_mrz")}
                        className={cn(
                          "p-2 rounded-xl border transition-all text-center outline-none",
                          previewFilter === "ready_without_mrz"
                            ? "bg-amber-100 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 shadow-sm"
                            : "bg-amber-50/50 dark:bg-amber-950/10 border-transparent hover:bg-amber-50 dark:hover:bg-amber-950/20"
                        )}
                      >
                        <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">MRZ 미설정</div>
                        <div className="text-sm font-bold text-amber-600 dark:text-amber-400">
                          {importSummary?.readyWithoutMrzRows || 0}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewFilter("blocking_error")}
                        className={cn(
                          "p-2 rounded-xl border transition-all text-center outline-none",
                          previewFilter === "blocking_error"
                            ? "bg-red-100 dark:bg-red-950/40 border-red-300 dark:border-red-700 shadow-sm"
                            : "bg-red-50/50 dark:bg-red-950/10 border-transparent hover:bg-red-50 dark:hover:bg-red-950/20"
                        )}
                      >
                        <div className="text-[10px] text-red-600 dark:text-red-400 font-semibold">오류로 제외</div>
                        <div className="text-sm font-bold text-red-600 dark:text-red-400">
                          {importSummary?.invalidRows || 0}
                        </div>
                      </button>
                    </div>
                  </div>

                  {importSummary && ((importSummary.readyDuplicateRows || 0) > 0 || (importSummary.readyWithoutMrzRows || 0) > 0 || (importSummary.invalidRows || 0) > 0) && (
                    <div className="p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/30 rounded-2xl flex items-start gap-3 text-amber-700 dark:text-amber-400 text-xs">
                      <AlertTriangle className="shrink-0 text-amber-500 mt-0.5" size={16} />
                      <div className="space-y-1">
                        <div className="font-bold">임포트 데이터 알림</div>
                        <p className="leading-relaxed">
                          중복 국적 레코드는 <strong>중복 후보</strong> 상태로 모두 저장되며, 여권 OCR 연동 시 다중 후보로 제안됩니다. 필수값(국적명)이 비어 있는 행은 저장 시 제외되며, 잘못된 형식의 MRZ 코드는 <strong>미설정 상태</strong>로 안전하게 저장되어 어드민에서 수동 보정하실 수 있습니다.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="border border-neutral-100 dark:border-neutral-800 rounded-2xl overflow-hidden flex-1 flex flex-col min-h-0">
                    <div className="overflow-x-auto overflow-y-auto max-h-[300px]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-neutral-50 dark:bg-neutral-800/50 sticky top-0">
                          <tr className="border-b border-neutral-100 dark:border-neutral-800">
                            <th className="py-3 px-4 font-bold text-neutral-400 w-12">행</th>
                            <th className="py-3 px-4 font-bold text-neutral-400">국적명</th>
                            <th className="py-3 px-4 font-bold text-neutral-400">영문명</th>
                            <th className="py-3 px-4 font-bold text-neutral-400">입력 MRZ</th>
                            <th className="py-3 px-4 font-bold text-neutral-400">상태 및 임포트 조치</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-50 dark:divide-neutral-800">
                          {previewRows
                            .filter((row) => {
                              if (previewFilter === "all") return true;
                              return row.status === previewFilter;
                            })
                            .map((row, rIdx) => (
                              <tr key={row.rowNumber ? `prev-row-${row.rowNumber}-${rIdx}` : `prev-row-${rIdx}`} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 transition-colors">
                                <td className="py-3 px-4 text-neutral-500 font-medium">{row.rowNumber}</td>
                                <td className="py-3 px-4 font-bold dark:text-white">
                                  {row.name || <span className="text-red-500 font-bold bg-red-100 dark:bg-red-900/30 px-1.5 py-0.5 rounded">비어 있음</span>}
                                </td>
                                <td className="py-3 px-4 dark:text-white">{row.englishName || <span className="text-neutral-400 italic">없음</span>}</td>
                                <td className="py-3 px-4 font-mono dark:text-white">
                                  {row.originalMrzCode ? (
                                    <div className="flex flex-col gap-0.5">
                                      <span className="bg-neutral-100 dark:bg-neutral-800 px-1.5 py-0.5 rounded text-neutral-700 dark:text-neutral-300 font-bold inline-block w-fit">
                                        {row.originalMrzCode}
                                      </span>
                                      {row.mrzCode && row.mrzCode !== row.originalMrzCode && (
                                        <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                                          → 기존 '{row.mrzCode}' 유지
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-neutral-400 italic">비어 있음</span>
                                  )}
                                </td>
                                <td className="py-3 px-4">
                                  <div className="flex flex-col gap-0.5 max-w-[280px]">
                                    <div>
                                      {row.status === "ready" && (
                                        <span className="text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 rounded-lg text-[10px]">
                                          {row.actionLabel}
                                        </span>
                                      )}
                                      {row.status === "ready_duplicate" && (
                                        <span className="text-indigo-600 dark:text-indigo-400 font-bold bg-indigo-50 dark:bg-indigo-950/30 px-2 py-0.5 rounded-lg text-[10px]">
                                          중복 후보 저장 (가져오기)
                                        </span>
                                      )}
                                      {row.status === "ready_without_mrz" && (
                                        <span className="text-amber-600 dark:text-amber-400 font-bold bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 rounded-lg text-[10px]">
                                          {row.actionLabel}
                                        </span>
                                      )}
                                      {row.status === "blocking_error" && (
                                        <span className="text-red-500 dark:text-red-400 font-bold bg-red-50 dark:bg-red-950/30 px-2 py-0.5 rounded-lg text-[10px]">
                                          오류 스킵
                                        </span>
                                      )}
                                    </div>
                                    {row.message && (
                                      <p className={cn(
                                        "text-[10px] leading-tight",
                                        row.status === "ready" ? "text-neutral-500 dark:text-neutral-400" :
                                        row.status === "ready_duplicate" ? "text-indigo-600 dark:text-indigo-400 font-semibold" :
                                        row.status === "ready_without_mrz" ? "text-amber-600 dark:text-amber-400 font-medium" :
                                        "text-red-500 dark:text-red-400 font-semibold"
                                      )}>
                                        {row.message}
                                      </p>
                                    )}
                                    {row.status === "ready_duplicate" && (
                                      <div className="mt-1 text-[9px] text-neutral-500 dark:text-neutral-400 bg-neutral-100/50 dark:bg-neutral-800/50 p-1.5 rounded-lg space-y-0.5">
                                        <div><strong>중복 유형:</strong> {row.dupType}</div>
                                        {row.matchingRows && row.matchingRows.length > 0 && (
                                          <div><strong>파일 내 매칭 행:</strong> 행 {row.matchingRows.join(", ")}</div>
                                        )}
                                        {row.matchingDb && row.matchingDb.length > 0 && (
                                          <div className="truncate"><strong>기존 데이터 매칭:</strong> {row.matchingDb.join(", ")}</div>
                                        )}
                                        <div><strong>조치:</strong> {row.plannedAction}</div>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="pt-4 flex gap-3">
                    <button
                      onClick={() => setImportStep("map")}
                      className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                    >
                      이전
                    </button>
                    <button
                      onClick={handleProcessImport}
                      disabled={isImporting || (
                        (importSummary?.validRows || 0) === 0 && 
                        (importSummary?.readyDuplicateRows || 0) === 0 && 
                        (importSummary?.readyWithoutMrzRows || 0) === 0
                      )}
                      className="flex-[2] bg-emerald-600 text-white font-bold py-4 rounded-2xl hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {isImporting ? `임포트 중 (${importProgress}%)` : "최종 저장"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-6 space-y-6">
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">
                    파일의 각 열이 어떤 정보인지 선택해주세요. (총{" "}
                    {importData.length}개의 데이터)
                  </p>

                  <div className="space-y-4 max-h-[60vh] overflow-y-auto custom-scrollbar pr-1">
                    {importTarget === "visaTypes" ? (
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                          체류자격 데이터 처리 방식
                        </label>
                        <div className="flex p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setVisaImportMode("safe_merge")}
                            className={cn(
                              "flex-1 py-2 text-sm font-bold rounded-lg transition-all",
                              visaImportMode === "safe_merge"
                                ? "bg-white dark:bg-neutral-700 shadow-sm text-blue-600 dark:text-blue-400"
                                : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300",
                            )}
                          >
                            안전 병합 (기본값)
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisaImportMode("add_only")}
                            className={cn(
                              "flex-1 py-2 text-sm font-bold rounded-lg transition-all",
                              visaImportMode === "add_only"
                                ? "bg-white dark:bg-neutral-700 shadow-sm text-blue-600 dark:text-blue-400"
                                : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300",
                            )}
                          >
                            신규 추가만
                          </button>
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                          {visaImportMode === "safe_merge"
                            ? "신약호 기준으로 기존 문서를 ID 그대로 업데이트하며, 변경 없는 항목은 저장을 생략하고 엑셀에 없는 기존 데이터와 미포함 열의 기존 값은 모두 보존합니다."
                            : "기존 신약호는 수정하지 않고, DB에 없는 신규 신약호만 중복 없이 추가합니다."}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                          데이터 처리 방식
                        </label>
                        <div className="flex p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setImportMode("append")}
                            className={cn(
                              "flex-1 py-2 text-sm font-bold rounded-lg transition-all",
                              importMode === "append"
                                ? "bg-white dark:bg-neutral-700 shadow-sm text-blue-600 dark:text-blue-400"
                                : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300",
                            )}
                          >
                            기존 데이터에 추가
                          </button>
                          <button
                            type="button"
                            onClick={() => setImportMode("overwrite")}
                            className={cn(
                              "flex-1 py-2 text-sm font-bold rounded-lg transition-all",
                              importMode === "overwrite"
                                ? "bg-white dark:bg-neutral-700 shadow-sm text-blue-600 dark:text-blue-400"
                                : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300",
                            )}
                          >
                            기존 데이터 삭제 후 덮어쓰기
                          </button>
                        </div>
                      </div>
                    )}

                    {importTarget === "visaTypes" && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {VISA_EXCEL_COLUMN_DEFS.map((colDef) => (
                            <div key={colDef.key} className="space-y-1.5">
                              <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                {colDef.label} {colDef.required ? "(필수)" : "(선택)"}
                              </label>
                              <select
                                className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                                value={columnMapping[colDef.key] || ""}
                                onChange={(e) =>
                                  setColumnMapping({
                                    ...columnMapping,
                                    [colDef.key]: e.target.value,
                                  })
                                }
                              >
                                <option value="">
                                  {colDef.required ? "선택하세요" : "매핑 안 함 (기존 값 유지)"}
                                </option>
                                {importColumns.map((col, idx) => (
                                  <option
                                    key={`import-col-${colDef.key}-${idx}-${col}`}
                                    value={col}
                                  >
                                    {col}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                        <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                          매핑하지 않은 열(기존 엑셀에 없는 열)은 안전 병합 시 기존 DB 값을 그대로 유지합니다.
                          <br />
                          &quot;상위약호&quot; 열이 매핑된 경우 셀이 비어 있거나 &quot;없음&quot;/&quot;-&quot;이면 상위 설정 없음으로 명시 반영되며, &quot;상위 체크리스트 적용 제외 업무&quot;는 줄바꿈(Enter)으로 여러 업무를 구분합니다.
                        </div>
                      </div>
                    )}

                    {importTarget === "nationalities" && (
                      <>
                        <div className="space-y-2">
                          <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                            국적명 (필수)
                          </label>
                          <select
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                            value={columnMapping.name || ""}
                            onChange={(e) =>
                              setColumnMapping({
                                ...columnMapping,
                                name: e.target.value,
                              })
                            }
                          >
                            <option value="">선택하세요</option>
                            {importColumns.map((col, idx) => (
                              <option key={`import-col-natname-${idx}-${col}`} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                            영문명 (선택)
                          </label>
                          <select
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                            value={columnMapping.englishName || ""}
                            onChange={(e) =>
                              setColumnMapping({
                                ...columnMapping,
                                englishName: e.target.value,
                              })
                            }
                          >
                            <option value="">매핑 안 함</option>
                            {importColumns.map((col, idx) => (
                              <option key={`import-col-nateng-${idx}-${col}`} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                            MRZ 코드 (선택)
                          </label>
                          <select
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                            value={columnMapping.mrzCode || ""}
                            onChange={(e) =>
                              setColumnMapping({
                                ...columnMapping,
                                mrzCode: e.target.value,
                              })
                            }
                          >
                            <option value="">매핑 안 함</option>
                            {importColumns.map((col, idx) => (
                              <option key={`import-col-natmrz-${idx}-${col}`} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>

                        {getDuplicateColumnsError() && (
                          <div className="p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-xl text-xs font-medium">
                            {getDuplicateColumnsError()}
                          </div>
                        )}
                      </>
                    )}

                    {importTarget === "visaTaskContents" && (
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                          업무내용 (필수)
                        </label>
                        <select
                          className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                          value={columnMapping.content}
                          onChange={(e) =>
                            setColumnMapping({
                              ...columnMapping,
                              content: e.target.value,
                            })
                          }
                        >
                          <option value="">선택하세요</option>
                          {importColumns.map((col, idx) => (
                            <option key={`import-col-visacontent-${idx}-${col}`} value={col}>
                              {col}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {importTarget === "taskChecklists" && (
                      <>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                              업무내용 (필수)
                            </label>
                            <select
                              className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                              value={columnMapping.taskContent}
                              onChange={(e) =>
                                setColumnMapping({
                                  ...columnMapping,
                                  taskContent: e.target.value,
                                })
                              }
                            >
                              <option value="">매핑 안 함</option>
                              {importColumns.map((col, idx) => (
                                <option key={`import-col-checktask-${idx}-${col}`} value={col}>
                                  {col}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                              체류자격코드 (선택)
                            </label>
                            <select
                              className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                              value={columnMapping.visaCode}
                              onChange={(e) =>
                                setColumnMapping({
                                  ...columnMapping,
                                  visaCode: e.target.value,
                                })
                              }
                            >
                              <option value="">매핑 안 함</option>
                              {importColumns.map((col, idx) => (
                                <option key={`import-col-checkvisa-${idx}-${col}`} value={col}>
                                  {col}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                              카테고리 (선택, 기본값: 출입국(VISA))
                            </label>
                            <select
                              className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                              value={columnMapping.category}
                              onChange={(e) =>
                                setColumnMapping({
                                  ...columnMapping,
                                  category: e.target.value,
                                })
                              }
                            >
                              <option value="">매핑 안 함</option>
                              {importColumns.map((col, idx) => (
                                <option key={`import-col-checkcat-${idx}-${col}`} value={col}>
                                  {col}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                              기본수임료 (선택, 숫자)
                            </label>
                            <select
                              className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                              value={columnMapping.defaultFee}
                              onChange={(e) =>
                                setColumnMapping({
                                  ...columnMapping,
                                  defaultFee: e.target.value,
                                })
                              }
                            >
                              <option value="">매핑 안 함</option>
                              {importColumns.map((col, idx) => (
                                <option key={`import-col-checkfee-${idx}-${col}`} value={col}>
                                  {col}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                              요건목록 (선택)
                            </label>
                            <select
                              className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                              value={columnMapping.requirements}
                              onChange={(e) =>
                                setColumnMapping({
                                  ...columnMapping,
                                  requirements: e.target.value,
                                })
                              }
                            >
                              <option value="">매핑 안 함</option>
                              {importColumns.map((col, idx) => (
                                <option key={`import-col-checkreq-${idx}-${col}`} value={col}>
                                  {col}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-2">
                            <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                              제출서류목록 (선택)
                            </label>
                            <select
                              className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                              value={columnMapping.requiredDocuments}
                              onChange={(e) =>
                                setColumnMapping({
                                  ...columnMapping,
                                  requiredDocuments: e.target.value,
                                })
                              }
                            >
                              <option value="">매핑 안 함</option>
                              {importColumns.map((col, idx) => (
                                <option key={`import-col-checkdoc-${idx}-${col}`} value={col}>
                                  {col}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                            최대연장기간 (선택)
                          </label>
                          <select
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-sm"
                            value={columnMapping.maxExtensionPeriod}
                            onChange={(e) =>
                              setColumnMapping({
                                ...columnMapping,
                                maxExtensionPeriod: e.target.value,
                              })
                            }
                          >
                            <option value="">매핑 안 함</option>
                            {importColumns.map((col, idx) => (
                              <option key={`import-col-checkext-${idx}-${col}`} value={col}>
                                {col}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="pt-4 flex gap-3">
                    <button
                      onClick={() => setIsImportModalOpen(false)}
                      className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                    >
                      취소
                    </button>
                    <button
                      onClick={
                        importTarget === "visaTypes"
                          ? () => handleGoToVisaPreview()
                          : importTarget === "nationalities"
                            ? handleGoToPreview
                            : handleProcessImport
                      }
                      disabled={
                        isImporting ||
                        (importTarget === "visaTypes" && !columnMapping.code) ||
                        (importTarget === "visaTaskContents" &&
                          !columnMapping.content) ||
                        (importTarget === "nationalities" &&
                          (!columnMapping.name || !!getDuplicateColumnsError())) ||
                        (importTarget === "taskChecklists" &&
                          !columnMapping.taskContent)
                      }
                      className="flex-[2] bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 font-bold py-4 rounded-2xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {importTarget === "visaTypes"
                        ? "다음: 미리보기 및 검증"
                        : importTarget === "nationalities"
                          ? "다음"
                          : isImporting
                            ? `임포트 중 (${importProgress}%)`
                            : "시작"}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Checklist Modal */}
      <AnimatePresence>
        {isChecklistModalOpen && (
          <div
            className={cn(
              "fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm",
              isChecklistFullscreen ? "p-0" : "p-4",
            )}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={cn(
                "bg-white dark:bg-neutral-900 shadow-2xl flex flex-col overflow-hidden border border-neutral-200 dark:border-neutral-800",
                isChecklistFullscreen
                  ? "w-full h-full rounded-none"
                  : "w-full max-w-7xl rounded-3xl max-h-[92vh]",
              )}
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between flex-shrink-0">
                <h3 className="text-xl font-bold dark:text-white">
                  {selectedChecklist
                    ? "체크리스트 수정"
                    : "요건 및 제출서류 등록"}
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setIsChecklistFullscreen(!isChecklistFullscreen)
                    }
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                  >
                    {isChecklistFullscreen ? (
                      <Minimize2 size={20} />
                    ) : (
                      <Maximize2 size={20} />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsChecklistModalOpen(false)}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
              <form
                onSubmit={handleSaveChecklist}
                className="p-6 space-y-6 overflow-y-auto"
              >
                <div>
                  <label className="block text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-2">
                    업무 내용
                  </label>
                  <SearchableSelect
                    options={
                      visaTaskContents.length > 0
                        ? visaTaskContents.map((item) => ({
                            value: item.content,
                            label: item.content,
                          }))
                        : VISA_TASK_CONTENTS.map((content) => ({
                            value: content,
                            label: content,
                          }))
                    }
                    value={checklistFormData.taskContent || ""}
                    onChange={(val) =>
                      setChecklistFormData({
                        ...checklistFormData,
                        taskContent: val,
                      })
                    }
                    placeholder="업무 내용 검색 또는 선택"
                  />
                </div>
                {(checklistFormData.taskContent?.includes("체류자격 부여") ||
                  checklistFormData.taskContent?.includes("체류자격 변경") ||
                  checklistFormData.taskContent?.includes(
                    "체류자격 외 활동",
                  )) && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-2">
                        희망 체류자격
                      </label>
                      <SearchableSelect
                        options={visaTypes.map((v) => ({
                          value: v.code,
                          label: v.name,
                          description: v.description,
                        }))}
                        value={checklistFormData.visaCode || ""}
                        onChange={(val) =>
                          setChecklistFormData({
                            ...checklistFormData,
                            visaCode: val,
                          })
                        }
                        placeholder="체류자격 검색 또는 선택"
                        disabled={false}
                      />
                    </div>
                    {checklistFormData.visaCode &&
                      (() => {
                        const selectedVisa = visaTypes.find(
                          (v) => v.code === checklistFormData.visaCode,
                        );
                        return (
                          <div className="p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                                  {selectedVisa?.name || "직접 입력한 체류자격"}
                                </p>
                                {(selectedVisa?.activityScope ||
                                  selectedVisa?.applicablePersons ||
                                  selectedVisa?.description) && (
                                  <span title="설명 보기">
                                    <Info
                                      size={14}
                                      className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity"
                                      onClick={() =>
                                        setSelectedDescriptionModal({
                                          title: selectedVisa.name,
                                          content:
                                            formatVisaInfoModal(selectedVisa),
                                        })
                                      }
                                    />
                                  </span>
                                )}
                              </div>
                              {selectedVisa && (
                                <div className="flex items-center gap-2">
                                  {selectedVisa.stayPeriod && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                                      {selectedVisa.stayPeriod}
                                    </span>
                                  )}
                                  <span
                                    className={cn(
                                      "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                      selectedVisa.stayType === "short"
                                        ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                        : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                                    )}
                                  >
                                    {selectedVisa.stayType === "short"
                                      ? "단기"
                                      : "장기"}
                                  </span>
                                </div>
                              )}
                            </div>
                            {selectedVisa &&
                              formatVisaCardContent(selectedVisa) && (
                                <div className="mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50 text-amber-700 dark:text-amber-400">
                                  <DetailDescriptionRenderer
                                    content={escapeMarkdownLists(
                                      formatVisaCardContent(selectedVisa),
                                    )}
                                    compact
                                    className="text-amber-700 dark:text-amber-400"
                                  />
                                </div>
                              )}
                          </div>
                        );
                      })()}
                  </div>
                )}
                {!checklistFormData.taskContent?.includes("체류자격 부여") &&
                  !checklistFormData.taskContent?.includes("체류자격 변경") &&
                  !checklistFormData.taskContent?.includes(
                    "체류자격 외 활동",
                  ) && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-2">
                          체류자격
                        </label>
                        <SearchableSelect
                          options={visaTypes.map((v) => ({
                            value: v.code,
                            label: v.name,
                            description: v.description,
                          }))}
                          value={checklistFormData.visaCode || ""}
                          onChange={(val) =>
                            setChecklistFormData({
                              ...checklistFormData,
                              visaCode: val,
                            })
                          }
                          placeholder="체류자격 검색 또는 선택"
                          disabled={false}
                        />
                      </div>
                      {checklistFormData.visaCode &&
                        (() => {
                          const selectedVisa = visaTypes.find(
                            (v) => v.code === checklistFormData.visaCode,
                          );
                          return (
                            <div className="p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                                    {selectedVisa?.name ||
                                      "직접 입력한 체류자격"}
                                  </p>
                                  {(selectedVisa?.activityScope ||
                                    selectedVisa?.applicablePersons ||
                                    selectedVisa?.description) && (
                                    <span title="설명 보기">
                                      <Info
                                        size={14}
                                        className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity"
                                        onClick={() =>
                                          setSelectedDescriptionModal({
                                            title: selectedVisa.name,
                                            content:
                                              formatVisaInfoModal(selectedVisa),
                                          })
                                        }
                                      />
                                    </span>
                                  )}
                                </div>
                                {selectedVisa && (
                                  <div className="flex items-center gap-2">
                                    {selectedVisa.stayPeriod && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                                        {selectedVisa.stayPeriod}
                                      </span>
                                    )}
                                    <span
                                      className={cn(
                                        "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                        selectedVisa.stayType === "short"
                                          ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                          : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                                      )}
                                    >
                                      {selectedVisa.stayType === "short"
                                        ? "단기"
                                        : "장기"}
                                    </span>
                                  </div>
                                )}
                              </div>
                              {selectedVisa &&
                                formatVisaCardContent(selectedVisa) && (
                                  <div className="mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50 text-amber-700 dark:text-amber-400">
                                    <DetailDescriptionRenderer
                                      content={escapeMarkdownLists(
                                        formatVisaCardContent(selectedVisa),
                                      )}
                                      compact
                                      className="text-amber-700 dark:text-amber-400"
                                    />
                                  </div>
                                )}
                            </div>
                          );
                        })()}
                    </div>
                  )}
                {checklistFormData.taskContent ===
                  "체류기간 연장허가 (Extension of Stay)" && (
                  <div>
                    <label className="block text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-2">
                      최대 연장기간
                    </label>
                    <input
                      type="text"
                      value={checklistFormData.maxExtensionPeriod || ""}
                      onChange={(e) =>
                        setChecklistFormData({
                          ...checklistFormData,
                          maxExtensionPeriod: e.target.value,
                        })
                      }
                      className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      placeholder="예: 최대 2년, 1회 1년 등"
                    />
                  </div>
                )}

                {(() => {
                  const currentVisaName =
                    visaTypes.find((v) => v.code === checklistFormData.visaCode)
                      ?.name || checklistFormData.visaCode;
                  const checklistTitle =
                    currentVisaName && checklistFormData.taskContent
                      ? `${currentVisaName}_${checklistFormData.taskContent}`
                      : undefined;

                  const getBaseGroupGlobal = (g: string) => {
                  const parts = g
                      .split("&")
                      .map((s) => s.trim())
                      .filter(Boolean);
                    const pos = parts.filter((p) => !p.startsWith("-"));
                    return pos.length > 0
                      ? pos[0]
                      : parts.length > 0
                        ? parts[0]
                        : g;
                  };
                  const reqsArrayGlobal = (
                    checklistFormData.requirements || []
                  ).filter((item) => item && item.id);
                  const docsArrayGlobal = (
                    checklistFormData.requiredDocuments || []
                  ).filter((item) => item && item.id);
                  const selectedFilterReq = reqsArrayGlobal.find(r => r.id === checklistFilterRequirementId);
                  const isFilterActive = checklistFilterRequirementId !== "all" && !!selectedFilterReq;
                  const filterPath = isFilterActive && selectedFilterReq ? getFullPath(selectedFilterReq) : "";
                  const isPathActiveForFilter = (itemPath: string, filterPathStr: string): boolean => {
                    const normItem = normalizeGroupIdPath(itemPath || "");
                    const normFilter = normalizeGroupIdPath(filterPathStr || "");

                    if (!normFilter) return true;
                    if (!normItem) return true;

                    const itemOrBranches = normItem.split("@").map(p => p.trim()).filter(Boolean);
                    const filterOrBranches = normFilter.split("@").map(p => p.trim()).filter(Boolean);

                    for (const itemBranch of itemOrBranches) {
                      if (itemBranch.startsWith("-")) {
                        const negBranch = itemBranch.substring(1).trim();
                        for (const filterBranch of filterOrBranches) {
                          const negSegs = negBranch.split("&").map(s => s.trim()).filter(Boolean);
                          const filterSegs = filterBranch.split("&").map(s => s.trim()).filter(Boolean);
                          let isDescendantOrExact = true;
                          if (negSegs.length <= filterSegs.length) {
                            for (let i = 0; i < negSegs.length; i++) {
                              if (negSegs[i] !== filterSegs[i]) {
                                isDescendantOrExact = false;
                                break;
                              }
                            }
                          } else {
                            isDescendantOrExact = false;
                          }
                          if (isDescendantOrExact) {
                            return false;
                          }
                        }
                      }
                    }

                    const positiveBranches = itemOrBranches.filter(p => !p.startsWith("-"));
                    if (positiveBranches.length === 0) {
                       return true;
                    }

                    for (const itemBranch of positiveBranches) {
                      for (const filterBranch of filterOrBranches) {
                        const itemSegs = itemBranch.split("&").map(s => s.trim()).filter(Boolean);
                        const filterSegs = filterBranch.split("&").map(s => s.trim()).filter(Boolean);

                        let isAncestor = true;
                        if (itemSegs.length <= filterSegs.length) {
                          for (let i = 0; i < itemSegs.length; i++) {
                            if (itemSegs[i] !== filterSegs[i]) {
                              isAncestor = false;
                              break;
                            }
                          }
                        } else {
                          isAncestor = false;
                        }

                        let isDescendant = true;
                        if (itemSegs.length >= filterSegs.length) {
                          for (let i = 0; i < filterSegs.length; i++) {
                            if (itemSegs[i] !== filterSegs[i]) {
                              isDescendant = false;
                              break;
                            }
                          }
                        } else {
                          isDescendant = false;
                        }

                        if (isAncestor || isDescendant) {
                          return true;
                        }
                      }
                    }

                    return false;
                  };

                  const filteredRawReqs = isFilterActive && filterPath
                    ? reqsArrayGlobal.filter(r => isPathActiveForFilter(getFullPath(r), filterPath))
                    : reqsArrayGlobal;

                  const filteredRawDocs = isFilterActive && filterPath
                    ? docsArrayGlobal.filter(d => {
                        const docParentPath = d.requiredIfGroupId || "";
                        if (!docParentPath.trim()) return true; // 공통 제출서류 is always shown
                        return isPathActiveForFilter(docParentPath, filterPath);
                      })
                    : docsArrayGlobal;

                  const activeGroupsSetGlobal = new Set<string>();

                  reqsArrayGlobal.forEach((item) => {
                    const explicitGroups = item.requiredIfGroupId
                      ? item.requiredIfGroupId
                          .split("@")
                          .map((g) => getBaseGroupGlobal(g.trim()))
                          .filter(Boolean)
                      : [];
                    explicitGroups.forEach((g) => activeGroupsSetGlobal.add(g));
                  });

                  docsArrayGlobal.forEach((item) => {
                    const explicitGroups = item.requiredIfGroupId
                      ? item.requiredIfGroupId
                          .split("@")
                          .map((g) => getBaseGroupGlobal(g.trim()))
                          .filter(Boolean)
                      : [];
                    explicitGroups.forEach((g) => activeGroupsSetGlobal.add(g));
                  });

                  const groupOrderFromReqs: string[] = [];
                  const processedGroupsGlobal = new Set<string>();

                  reqsArrayGlobal.forEach((item) => {
                    const itemTextFull = (item.text || "").trim();
                    processedGroupsGlobal.add(itemTextFull);
                    if (!groupOrderFromReqs.includes(itemTextFull)) {
                      groupOrderFromReqs.push(itemTextFull);
                    }
                  });

                  activeGroupsSetGlobal.forEach((g) => {
                    if (
                      !processedGroupsGlobal.has(g) &&
                      !groupOrderFromReqs.includes(g)
                    ) {
                      groupOrderFromReqs.push(g);
                    }
                  });

                  const reqOptions = reqsArrayGlobal.map((item) => {
                    const text = (item.text || "").trim();
                    const parent = item.requiredIfGroupId
                      ? item.requiredIfGroupId.trim()
                      : "";
                    const value = parent ? `${parent}&${text}` : text;
                    return { value, label: text, parent };
                  });

                  const fullGroupOrderFromReqs: string[] = [];
                  reqsArrayGlobal.forEach((item) => {
                    const text = (item.text || "").trim();
                    const parent = item.requiredIfGroupId
                      ? item.requiredIfGroupId.trim()
                      : "";
                    const fullText = parent ? `${parent}&${text}` : text;
                    if (!fullGroupOrderFromReqs.includes(fullText)) {
                      fullGroupOrderFromReqs.push(fullText);
                    }
                  });

                  return (
                    <div className="flex flex-col gap-4 w-full">
                      <div
                        className={cn(
                          "grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-4 bg-neutral-50/50 dark:bg-neutral-900/50 p-4 -mx-4 rounded-2xl border border-neutral-100 dark:border-neutral-800",
                          isChecklistFullscreen && "flex-1",
                        )}
                      >
                        {/* 1. 요건 설명란 및 입력칸 (Column 1 Inputs) */}
                        <div className="space-y-2 mb-3">
                          {/* 1. 구분 제목, 작성서류, 첨부서류 */}
                          <div className="flex flex-wrap gap-2 mb-1.5" onClick={(e) => e.stopPropagation()}>
                            <label
                              className={cn(
                                "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                                newRequirementIsHeader
                                  ? "bg-blue-50/70 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                                  : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={newRequirementIsHeader}
                                onChange={(e) =>
                                  setNewRequirementIsHeader(e.target.checked)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    setNewRequirementIsHeader(!newRequirementIsHeader);
                                  }
                                }}
                                className="rounded border-neutral-300 dark:border-neutral-700 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                              />
                              <span>구분 제목</span>
                            </label>
                            <label
                              className={cn(
                                "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                                newRequirementIsWritten
                                  ? "bg-teal-50/70 dark:bg-teal-950/30 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800"
                                  : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={newRequirementIsWritten}
                                onChange={(e) =>
                                  setNewRequirementIsWritten(e.target.checked)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    setNewRequirementIsWritten(!newRequirementIsWritten);
                                  }
                                }}
                                className="rounded border-neutral-300 dark:border-neutral-700 text-teal-600 focus:ring-teal-500 w-3.5 h-3.5"
                              />
                              <span>작성서류</span>
                            </label>
                            <label
                              className={cn(
                                "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                                newRequirementIsAttached
                                  ? "bg-amber-50/70 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                                  : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={newRequirementIsAttached}
                                onChange={(e) =>
                                  setNewRequirementIsAttached(e.target.checked)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    setNewRequirementIsAttached(!newRequirementIsAttached);
                                  }
                                }}
                                className="rounded border-neutral-300 dark:border-neutral-700 text-amber-600 focus:ring-amber-500 w-3.5 h-3.5"
                              />
                              <span>첨부서류</span>
                            </label>
                          </div>

                          {/* 2. 요건명, 서식 연동, 추가 버튼 */}
                          <div className="grid grid-cols-12 gap-2">
                            <div className="col-span-7">
                              <MarkdownInput
                                value={newRequirement}
                                onChange={(val) => setNewRequirement(val)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    handleAddRequirement();
                                  }
                                }}
                                className="w-full h-[40px] bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus-within:ring-2 focus-within:ring-blue-500"
                                inputClassName="text-sm px-3 pt-[9px] pb-[9px] pr-[40px] h-[40px] min-h-[40px]"
                                minHeight="40px"
                                placeholder="요건명 입력 (저장: Enter)"
                                hideToolbar={true}
                              />
                            </div>
                            <div className="col-span-3">
                              <SearchableSelect
                                options={[
                                  { value: "", label: "서식 없음" },
                                  ...templates
                                    .filter(
                                      (t) =>
                                        t.category ===
                                          (checklistFormData.category ||
                                            "출입국(VISA)") || !t.category,
                                    )
                                    .map((t) => ({
                                      value: t.id,
                                      label: t.name,
                                    })),
                                ]}
                                value={newRequirementTemplateId}
                                onEnter={handleAddRequirement}
                                onChange={(val) => {
                                   setNewRequirementTemplateId(val);
                                   if (val) {
                                     const template = templates.find(
                                       (t) => t.id === val,
                                     );
                                     if (template)
                                       setNewRequirement(template.name);
                                   }
                                }}
                                placeholder="서식 연동"
                                inputClassName="w-full h-[40px] px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 text-sm"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleAddRequirement}
                              title="추가"
                              aria-label="추가"
                              className="col-span-2 w-full h-[40px] flex items-center justify-center bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                            >
                              <Plus size={18} />
                            </button>
                          </div>
                          <div className="flex gap-2">
                            <div className="flex-1">
                              <input
                                type="text"
                                value={newRequirementGroupId}
                                onChange={(e) =>
                                  setNewRequirementGroupId(e.target.value)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleAddRequirement();
                                  }
                                }}
                                className="w-full p-2 bg-neutral-50 dark:bg-neutral-800 border-none rounded-lg focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-[11px]"
                                placeholder="택일ID"
                              />
                            </div>
                            <div className="flex-1">
                              <RequirementGroupSelect
                                value={newRequirementRequiredIfGroupId}
                                onChange={(val) =>
                                  setNewRequirementRequiredIfGroupId(val)
                                }
                                options={reqOptions}
                                onEnter={handleAddRequirement}
                                placeholder="상위조건(&은 AND, @는 OR, -는 제외)"
                              />
                            </div>
                          </div>
                          <MarkdownInput
                            value={newRequirementDescription}
                            onChange={(val) =>
                              setNewRequirementDescription(val)
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.shiftKey) {
                                e.preventDefault();
                                handleAddRequirement();
                              }
                            }}
                            className="w-full bg-neutral-50 dark:bg-neutral-800 border-none rounded-lg focus-within:ring-2 focus-within:ring-blue-500"
                            minHeight="60px"
                            placeholder="요건 설명 (줄바꿈: Enter, 추가: Enter 또는 추가 버튼 클릭)"
                            title={checklistTitle}
                            previewTitle={newRequirement}
                            paths={[
                              "설정관리",
                              "요건 및 제출서류",
                              checklistTitle,
                            ]}
                          />
                        </div>

                        {/* 2. 제출서류 설명란 및 입력칸 (Column 2 Inputs) */}
                        <div className="space-y-2 mb-3">
                          {/* 1. 구분 제목, 작성서류, 첨부서류 */}
                          <div className="flex flex-wrap gap-2 mb-1.5" onClick={(e) => e.stopPropagation()}>
                            <label
                              className={cn(
                                "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                                newDocumentIsHeader
                                  ? "bg-blue-50/70 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                                  : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={newDocumentIsHeader}
                                onChange={(e) =>
                                  setNewDocumentIsHeader(e.target.checked)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    setNewDocumentIsHeader(!newDocumentIsHeader);
                                  }
                                }}
                                className="rounded border-neutral-300 dark:border-neutral-700 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                              />
                              <span>구분 제목</span>
                            </label>
                            <label
                              className={cn(
                                "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                                newDocumentIsWritten
                                  ? "bg-teal-50/70 dark:bg-teal-950/30 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800"
                                  : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={newDocumentIsWritten}
                                onChange={(e) =>
                                  setNewDocumentIsWritten(e.target.checked)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    setNewDocumentIsWritten(!newDocumentIsWritten);
                                  }
                                }}
                                className="rounded border-neutral-300 dark:border-neutral-700 text-teal-600 focus:ring-teal-500 w-3.5 h-3.5"
                              />
                              <span>작성서류</span>
                            </label>
                            <label
                              className={cn(
                                "text-[10px] font-bold flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1 rounded-lg border transition-all duration-200",
                                newDocumentIsAttached
                                  ? "bg-amber-50/70 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                                  : "bg-neutral-50 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={newDocumentIsAttached}
                                onChange={(e) =>
                                  setNewDocumentIsAttached(e.target.checked)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    setNewDocumentIsAttached(!newDocumentIsAttached);
                                  }
                                }}
                                className="rounded border-neutral-300 dark:border-neutral-700 text-amber-600 focus:ring-amber-500 w-3.5 h-3.5"
                              />
                              <span>첨부서류</span>
                            </label>
                          </div>

                          {/* 2. 제출서류명, 서식 연동, 추가 버튼 */}
                          <div className="grid grid-cols-12 gap-2">
                            <div className="col-span-7">
                              <MarkdownInput
                                value={newDocument}
                                onChange={(val) => setNewDocument(val)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    handleAddDocument();
                                  }
                                }}
                                className="w-full h-[40px] bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus-within:ring-2 focus-within:ring-blue-500"
                                inputClassName="text-sm px-3 pt-[9px] pb-[9px] pr-[40px] h-[40px] min-h-[40px]"
                                minHeight="40px"
                                placeholder="서류명 입력 (저장: Enter)"
                                hideToolbar={true}
                              />
                            </div>
                            <div className="col-span-3">
                              <SearchableSelect
                                options={[
                                  { value: "", label: "서식 없음" },
                                  ...templates
                                    .filter(
                                      (t) =>
                                        t.category ===
                                          (checklistFormData.category ||
                                            "출입국(VISA)") || !t.category,
                                    )
                                    .map((t) => ({
                                      value: t.id,
                                      label: t.name,
                                    })),
                                ]}
                                value={newDocumentTemplateId}
                                onEnter={handleAddDocument}
                                onChange={(val) => {
                                   setNewDocumentTemplateId(val);
                                   if (val) {
                                     const template = templates.find(
                                       (t) => t.id === val,
                                     );
                                     if (template)
                                       setNewDocument(template.name);
                                   }
                                }}
                                placeholder="서식 연동"
                                inputClassName="w-full h-[40px] px-3 py-2 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 text-sm"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleAddDocument}
                              title="추가"
                              aria-label="추가"
                              className="col-span-2 w-full h-[40px] flex items-center justify-center bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                            >
                              <Plus size={18} />
                            </button>
                          </div>

                          <div className="flex gap-2">
                            <div className="flex-1">
                              <input
                                type="text"
                                value={newDocumentGroupId}
                                onChange={(e) =>
                                  setNewDocumentGroupId(e.target.value)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleAddDocument();
                                  }
                                }}
                                className="w-full p-2 bg-neutral-50 dark:bg-neutral-800 border-none rounded-lg focus:ring-2 focus:ring-blue-500 outline-none dark:text-white text-[11px]"
                                placeholder="택일ID"
                              />
                            </div>
                            <div className="flex-1">
                              <RequirementGroupSelect
                                value={newDocumentRequiredIfGroupId}
                                onChange={(val) =>
                                  setNewDocumentRequiredIfGroupId(val)
                                }
                                options={reqOptions}
                                onEnter={handleAddDocument}
                                placeholder="상위조건(&은 AND, @는 OR, -는 제외)"
                              />
                            </div>
                          </div>
                          <MarkdownInput
                            value={newDocumentDescription}
                            onChange={(val) =>
                              setNewDocumentDescription(val)
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.shiftKey) {
                                  e.preventDefault();
                                  handleAddDocument();
                              }
                            }}
                            className="w-full bg-neutral-50 dark:bg-neutral-800 border-none rounded-lg focus-within:ring-2 focus-within:ring-blue-500"
                            minHeight="60px"
                            placeholder="서류 설명 (줄바꿈: Enter, 추가: Enter 또는 추가 버튼 클릭)"
                            title={checklistTitle}
                            previewTitle={newDocument}
                            paths={[
                              "설정관리",
                              "요건 및 제출서류",
                              checklistTitle,
                            ]}
                          />
                        </div>

                        {/* 3. 요건 및 제출서류 필터링 드롭다운 (가운데 전체 너비 배치) */}
                        <div className="col-span-1 lg:col-span-2 bg-white dark:bg-neutral-800 p-3 rounded-xl border border-neutral-200/80 dark:border-neutral-700/80 shadow-sm flex flex-col gap-1.5 flex-shrink-0 w-full" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse"></span>
                              <span className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                                요건 및 제출서류
                              </span>
                            </div>
                            {isFilterActive && (
                              <button
                                type="button"
                                onClick={() => setChecklistFilterRequirementId("all")}
                                className="text-[10px] text-blue-600 dark:text-blue-400 font-bold hover:underline"
                              >
                                초기화
                              </button>
                            )}
                          </div>
                          <select
                            value={checklistFilterRequirementId}
                            onChange={(e) => setChecklistFilterRequirementId(e.target.value)}
                            className="w-full text-xs font-semibold bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg p-2 focus:ring-2 focus:ring-blue-500 outline-none text-neutral-800 dark:text-neutral-100 cursor-pointer"
                          >
                            <option value="all">전체보기</option>
                            {sortRequirementsTree(reqsArrayGlobal).map((req, rIdx) => {
                              const parent = normalizeGroupIdPath(req.requiredIfGroupId || "");
                              const depth = parent ? parent.split("@")[0].split("&").filter(Boolean).length : 0;
                              const indent = "\u00A0\u00A0\u00A0\u00A0".repeat(depth);
                              return (
                                <option key={req.id ? `req-opt-${req.id}-${rIdx}` : `req-opt-${rIdx}`} value={req.id}>
                                  {indent}{req.isHeader ? "📁 [구분] " : "📄 "}{req.text}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {/* 4. 요건 목록 리스트 영역 (Column 1 List) */}
                        <div
                          className={cn(
                            "flex flex-col col-span-1",
                            isChecklistFullscreen
                              ? "h-[1200px]"
                              : "h-[700px]",
                          )}
                        >
                          {/* 2. 구분선 (Divider) */}
                          <hr className="border-t border-neutral-200 dark:border-neutral-700 my-4 flex-shrink-0" />

                          {/* 3. 요건 목록 */}
                          <label className="block text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-2 flex-shrink-0">
                            요건 목록
                          </label>

                          <DndContext
                          sensors={sensors}
                          collisionDetection={closestCenter}
                          onDragEnd={handleDragEndRequirements}
                        >
                          {(() => {
                            const getBaseGroup = (g: string) => {
                              const parts = g
                                .split("&")
                                .map((s) => s.trim())
                                .filter(Boolean);
                              const pos = parts.filter(
                                (p) => !p.startsWith("-"),
                              );
                              return pos.length > 0
                                ? pos[0]
                                : parts.length > 0
                                  ? parts[0]
                                  : g;
                            };

                            const formatGroupHeader = (g: string) => {
                              if (!g.includes("&")) return g;
                              const parts = g
                                .split("&")
                                .map((s) => s.trim())
                                .filter(Boolean);
                              if (parts.length > 2) {
                                return parts[parts.length - 1];
                              }
                              if (parts.length > 1) {
                                  if (parts[1].startsWith("-")) return parts[0];
                                  return parts[1];
                              }
                              return parts[0];
                            };

                            const getGroupSubtitle = (g: string) => {
                              if (!g.includes("&")) return "";
                              const parts = g
                                .split("&")
                                .map((s) => s.trim())
                                .filter(Boolean);
                              return parts.join(" > ");
                            };

                            const isSubgroup = (g: string) =>
                              g.includes("&") &&
                              !g.split("&")[1]?.trim().startsWith("-");

                            const groupedRenderItems: any[] = [];
                            const activeGroupsSet = new Set<string>();
                            const rawReqs = filteredRawReqs;
                            const rawDocs = filteredRawDocs;

                            if (isFilterActive && filterPath) {
                              const isDescendantGroupLocal = (child: string, parent: string): boolean => {
                                const cNorm = normalizeGroupIdPath(child);
                                const pNorm = normalizeGroupIdPath(parent);
                                if (!cNorm || !pNorm) return false;
                                
                                const cParts = cNorm.split("&").map(s => s.trim()).filter(Boolean);
                                const pParts = pNorm.split("&").map(s => s.trim()).filter(Boolean);
                                
                                if (cParts.length <= pParts.length) return false;
                                for (let i = 0; i < pParts.length; i++) {
                                  if (cParts[i] !== pParts[i]) return false;
                                }
                                return true;
                              };

                              const sortedReqs = sortRequirementsTree(rawReqs);
                              sortedReqs.forEach((item) => {
                                const explicitParts = (item.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                if (explicitParts.includes(`-${filterPath}`)) {
                                  return;
                                }

                                const itemGroup = normalizeGroupIdPath(item.requiredIfGroupId || "");
                                const isDescendant = isDescendantGroupLocal(itemGroup, filterPath);
                                
                                const assignedGroup = isDescendant ? itemGroup : filterPath;
                                const isCommon = !isDescendant && (normalizeGroupIdPath(itemGroup) !== normalizeGroupIdPath(filterPath));

                                groupedRenderItems.push({
                                  ...item,
                                  _viewId: isCommon 
                                    ? `${item.id}__g__${assignedGroup}__common` 
                                    : `${item.id}__g__${assignedGroup}`,
                                  _group: assignedGroup,
                                  _isParent: false,
                                  _isCommonInGroup: isCommon,
                                });
                              });
                            } else {
                              rawReqs.forEach((item) => {
                                const explicitGroups = item.requiredIfGroupId
                                  ? item.requiredIfGroupId
                                      .split("@")
                                      .map((g) => g.trim())
                                      .filter(g => g && !g.startsWith("-"))
                                      .map((g) => getBaseGroup(g))
                                      .filter(Boolean)
                                  : [];
                                explicitGroups.forEach((g) =>
                                  activeGroupsSet.add(g),
                                );
                              });

                              rawDocs.forEach((item) => {
                                const explicitGroups = item.requiredIfGroupId
                                  ? item.requiredIfGroupId
                                      .split("@")
                                      .map((g) => g.trim())
                                      .filter(g => g && !g.startsWith("-"))
                                      .map((g) => getBaseGroup(g))
                                      .filter(Boolean)
                                  : [];
                                explicitGroups.forEach((g) =>
                                  activeGroupsSet.add(g),
                                );
                              });

                              const processedGroups = new Set<string>();

                              rawReqs.forEach((item) => {
                                const explicitParts = (item.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                const positivePaths = explicitParts.filter(p => !p.startsWith("-"));
                                const hasPositiveRequiredIf = positivePaths.length > 0;
                                if (hasPositiveRequiredIf) {
                                  return;
                                }

                                const itemTextBase = getBaseGroup(
                                  (item.text || "").trim(),
                                );
                                const isParent =
                                  activeGroupsSet.has(itemTextBase);

                                if (isParent) {
                                  processedGroups.add(itemTextBase);
                                  const parentViewItem = {
                                    ...item,
                                    _viewId: `${item.id}__g__${itemTextBase}`,
                                    _group: itemTextBase,
                                    _isParent: true,
                                  };
                                  groupedRenderItems.push(parentViewItem);

                                  const childItems = rawReqs.filter((child) => {
                                    const childExplicitParts = (child.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                    const childPositivePaths = childExplicitParts.filter(p => !p.startsWith("-"));
                                    const childGroups = childPositivePaths
                                      .map((g) => getBaseGroup(g))
                                      .filter(Boolean);
                                    return childGroups.includes(itemTextBase);
                                  });

                                  childItems.forEach((child) => {
                                    groupedRenderItems.push({
                                      ...child,
                                      _viewId: `${child.id}__g__${itemTextBase}`,
                                      _group: itemTextBase,
                                      _isParent: false,
                                    });
                                  });
                                } else {
                                  groupedRenderItems.push({
                                    ...item,
                                    _viewId: `${item.id}__g__공통`,
                                    _group: "공통",
                                    _isParent: false,
                                  });
                                }
                              });

                              activeGroupsSet.forEach((g) => {
                                if (!processedGroups.has(g)) {
                                  const childItems = rawReqs.filter((child) => {
                                    const childExplicitParts = (child.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                    const childPositivePaths = childExplicitParts.filter(p => !p.startsWith("-"));
                                    const childGroups = childPositivePaths
                                      .map((p) => getBaseGroup(p))
                                      .filter(Boolean);
                                    return childGroups.includes(g);
                                  });
                                  childItems.forEach((child) => {
                                    groupedRenderItems.push({
                                      ...child,
                                      _viewId: `${child.id}__g__${g}`,
                                      _group: g,
                                      _isParent: false,
                                    });
                                  });
                                }
                              });
                            }

                            let currentReqHeaderViewId: string | null = null;
                            const reqParentHeaderMap = new Map<string, string>();
                            groupedRenderItems.forEach((item) => {
                              if (item.isHeader) {
                                currentReqHeaderViewId = item._viewId;
                              } else {
                                if (currentReqHeaderViewId) {
                                  reqParentHeaderMap.set(item._viewId, currentReqHeaderViewId);
                                }
                              }
                            });

                            const visibleRenderItems = groupedRenderItems.filter((item) => {
                              if (item.isHeader) return true;
                              const pHeaderViewId = reqParentHeaderMap.get(item._viewId);
                              if (pHeaderViewId && collapsedReqHeaders.has(pHeaderViewId)) {
                                return false;
                              }
                              return true;
                            });

                            return (
                              <SortableContext
                                items={visibleRenderItems.map(
                                  (item) => item._viewId,
                                )}
                                strategy={verticalListSortingStrategy}
                              >
                                <ul className="space-y-2 flex-1 overflow-y-auto pr-2 mb-2 pb-10">
                                  {visibleRenderItems.map((req, index, arr) => {
                                    const prevReq =
                                      index > 0 ? arr[index - 1] : null;
                                    const currentGroup = req._group;
                                    const prevGroup = prevReq
                                      ? prevReq._group
                                      : null;
                                    const showHeader =
                                      currentGroup !== prevGroup;
                                    
                                    const parentPath = normalizeGroupIdPath(req.requiredIfGroupId || "");
                                    const groupPath = normalizeGroupIdPath(req._group || "");
                                    let depth = 0;
                                    if (parentPath && groupPath && parentPath.startsWith(groupPath)) {
                                      const remaining = parentPath.substring(groupPath.length);
                                      depth = remaining.split("&").filter(Boolean).length;
                                    }
                                    const isIndentedChild = isFilterActive 
                                      ? depth > 0 
                                      : (currentGroup !== "공통" && !req._isParent);

                                    return (
                                      <React.Fragment
                                        key={`frag-${req._viewId}`}
                                      >
                                        {showHeader &&
                                          currentGroup !== "공통" && (
                                            <div
                                              className={cn(
                                                "pt-5 pb-2 text-[13px] font-bold text-neutral-800 dark:text-neutral-200 border-b border-neutral-200 dark:border-neutral-700 flex flex-col gap-1",
                                                index > 0 && "mt-4",
                                              )}
                                            >
                                              <div className="flex items-center gap-2">
                                                {isSubgroup(currentGroup) ? (
                                                  <div className="w-1.5 h-3 border-l-2 border-b-2 border-neutral-300 dark:border-neutral-600 rounded-bl mr-1"></div>
                                                ) : (
                                                  <div className="w-1.5 h-4 bg-blue-500 rounded-full"></div>
                                                )}
                                                {formatGroupHeader(currentGroup)}
                                              </div>
                                              {isSubgroup(currentGroup) && (
                                                <div className="text-[10px] text-neutral-400 dark:text-neutral-500 font-normal ml-5">
                                                  {getGroupSubtitle(currentGroup)}
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        <div
                                          className={cn(
                                            "transition-all relative",
                                            index === 0 &&
                                              showHeader &&
                                              currentGroup !== "공통"
                                              ? "mt-2"
                                              : "mt-0",
                                            isIndentedChild ? "ml-6" : "",
                                          )}
                                        >
                                          {isIndentedChild && (
                                            <div className="absolute top-0 left-[-16px] bottom-1/2 w-3 border-l-2 border-b-2 border-neutral-200 dark:border-neutral-700 rounded-bl-lg" />
                                          )}
                                          <SortableItem
                                            key={req._viewId}
                                            id={req._viewId}
                                            text={req.text}
                                            description={req.description}
                                            isMandatory={req.isMandatory}
                                            groupId={req.groupId}
                                            requiredIfGroupId={
                                              req.requiredIfGroupId
                                            }
                                            templateId={req.templateId}
                                            templates={templates}
                                            reqOptions={reqOptions}
                                            disableDrag={req._isCommonInGroup}
                                             isEditable={true}
                                            category={
                                              checklistFormData.category ||
                                              "출입국(VISA)"
                                            }
                                            onRemove={() =>
                                              handleRemoveRequirement(req.id)
                                            }
                                            onToggleMandatory={() =>
                                              handleToggleRequirementMandatory(
                                                req.id,
                                              )
                                            }
                                            onEdit={(
                                              newText,
                                              newDescription,
                                              newGroupId,
                                              newRequiredIfGroupId,
                                              newTemplateId,
                                              newIsHeader,
                                              newIsWrittenDoc,
                                              newIsAttachedDoc,
                                            ) =>
                                              handleEditRequirement(
                                                req.id,
                                                newText,
                                                newDescription,
                                                newGroupId,
                                                newRequiredIfGroupId,
                                                newTemplateId,
                                                newIsHeader,
                                                newIsWrittenDoc,
                                                newIsAttachedDoc,
                                              )
                                            }
                                            type="requirement"
                                            title={checklistTitle}
                                            isHeader={req.isHeader}
                                            isWrittenDoc={req.isWrittenDoc}
                                            isAttachedDoc={req.isAttachedDoc}
                                            isCollapsed={collapsedReqHeaders.has(req._viewId)}
                                            onToggleCollapse={() => {
                                              setCollapsedReqHeaders((prev) => {
                                                const next = new Set(prev);
                                                if (next.has(req._viewId)) {
                                                  next.delete(req._viewId);
                                                } else {
                                                  next.add(req._viewId);
                                                }
                                                return next;
                                              });
                                            }}
                                          />
                                        </div>
                                      </React.Fragment>
                                    );
                                  })}
                                  {(checklistFormData.requirements || [])
                                    .length === 0 && (
                                    <li className="text-center py-4 text-sm text-neutral-400">
                                      등록된 요건이 없습니다.
                                    </li>
                                  )}
                                </ul>
                              </SortableContext>
                            );
                          })()}
                        </DndContext>
                      </div>

                      {/* 5. 제출서류 목록 리스트 영역 (Column 2 List) */}
                      <div
                        className={cn(
                          "flex flex-col col-span-1",
                          isChecklistFullscreen
                            ? "h-[1200px]"
                            : "h-[700px]",
                        )}
                      >

                        {/* 2. 구분선 (Divider) */}
                        <hr className="border-t border-neutral-200 dark:border-neutral-700 my-4 flex-shrink-0" />

                        {/* 3. 제출서류 목록 */}
                        <label className="block text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-2 flex-shrink-0">
                          제출서류 목록
                        </label>

                        {/* Documents List DND Context */}
                        <DndContext
                          sensors={sensors}
                          collisionDetection={closestCenter}
                          onDragEnd={handleDragEndDocuments}
                        >
                          {(() => {
                            const getBaseGroup = (g: string) => {
                              const parts = g
                                .split("&")
                                .map((s) => s.trim())
                                .filter(Boolean);
                              const pos = parts.filter(
                                (p) => !p.startsWith("-"),
                              );
                              return pos.length > 0
                                ? pos[0]
                                : parts.length > 0
                                  ? parts[0]
                                  : g;
                            };

                            const formatGroupHeader = (g: string) => {
                              if (!g.includes("&")) return g;
                              const parts = g
                                .split("&")
                                .map((s) => s.trim())
                                .filter(Boolean);
                              if (parts.length > 2) {
                                return parts[parts.length - 1];
                              }
                              if (parts.length > 1) {
                                  if (parts[1].startsWith("-")) return parts[0];
                                  return parts[1];
                              }
                              return parts[0];
                            };

                            const getGroupSubtitle = (g: string) => {
                              if (!g.includes("&")) return "";
                              const parts = g
                                .split("&")
                                .map((s) => s.trim())
                                .filter(Boolean);
                              return parts.join(" > ");
                            };

                            const isSubgroup = (g: string) =>
                              g.includes("&") &&
                              !g.split("&")[1]?.trim().startsWith("-");

                            const groupedRenderDocs: any[] = [];
                            const rawDocs = sortRequiredDocuments(filteredRawDocs, reqsArrayGlobal);

                            if (isFilterActive && filterPath) {
                              const isDescendantGroupLocal = (child: string, parent: string): boolean => {
                                const cNorm = normalizeGroupIdPath(child);
                                const pNorm = normalizeGroupIdPath(parent);
                                if (!cNorm || !pNorm) return false;
                                
                                const cParts = cNorm.split("&").map(s => s.trim()).filter(Boolean);
                                const pParts = pNorm.split("&").map(s => s.trim()).filter(Boolean);
                                
                                if (cParts.length <= pParts.length) return false;
                                for (let i = 0; i < pParts.length; i++) {
                                  if (cParts[i] !== pParts[i]) return false;
                                }
                                return true;
                              };

                              rawDocs.forEach((item) => {
                                const explicitParts = (item.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                if (explicitParts.includes(`-${filterPath}`)) {
                                  return;
                                }

                                const itemGroup = normalizeGroupIdPath(item.requiredIfGroupId || "");
                                const isDescendant = isDescendantGroupLocal(itemGroup, filterPath);
                                
                                const assignedGroup = isDescendant ? itemGroup : filterPath;
                                const isCommon = !isDescendant && (normalizeGroupIdPath(itemGroup) !== normalizeGroupIdPath(filterPath));

                                groupedRenderDocs.push({
                                  ...item,
                                  _viewId: isCommon 
                                    ? `${item.id}__g__${assignedGroup}__common` 
                                    : `${item.id}__g__${assignedGroup}`,
                                  _group: assignedGroup,
                                  _isParent: false,
                                  _isCommonInGroup: isCommon,
                                });
                              });
                            } else {
                              // We are in "전체보기" mode (isFilterActive is false)
                              const getHeaderReqForPath = (path: string): any | null => {
                                const normPath = normalizeGroupIdPath(path || "");
                                if (!normPath) return null;
                                const req = reqsArrayGlobal.find(r => normalizeGroupIdPath(getFullPath(r)) === normPath);
                                if (req && req.isHeader) return req;
                                return null;
                              };

                              const hasHeaderAncestor = (path: string): boolean => {
                                const normPath = normalizeGroupIdPath(path || "");
                                if (!normPath) return false;
                                const segments = normPath.split("&").map(s => s.trim()).filter(Boolean);
                                for (let i = 1; i < segments.length; i++) {
                                  const ancestorPath = segments.slice(0, i).join("&");
                                  const ancestorReq = reqsArrayGlobal.find(r => normalizeGroupIdPath(getFullPath(r)) === normalizeGroupIdPath(ancestorPath));
                                  if (ancestorReq && ancestorReq.isHeader) {
                                    return true;
                                  }
                                }
                                return false;
                              };

                              const isAncestorPath = (ancestorPath: string, fullPath: string): boolean => {
                                const normAncestor = normalizeGroupIdPath(ancestorPath || "");
                                const normFull = normalizeGroupIdPath(fullPath || "");
                                if (!normAncestor || !normFull) return false;
                                if (normAncestor === normFull) return false;
                                
                                const aSegs = normAncestor.split("&").map(s => s.trim()).filter(Boolean);
                                const fSegs = normFull.split("&").map(s => s.trim()).filter(Boolean);
                                
                                if (aSegs.length >= fSegs.length) return false;
                                for (let i = 0; i < aSegs.length; i++) {
                                  if (aSegs[i] !== fSegs[i]) return false;
                                }
                                return true;
                              };

                              // First, display all "공통" (Common) documents
                              const commonDocs = rawDocs.filter(d => {
                                const explicitParts = (d.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                const positivePaths = explicitParts.filter(p => !p.startsWith("-"));
                                return positivePaths.length === 0;
                              });
                              commonDocs.forEach(d => {
                                groupedRenderDocs.push({
                                  ...d,
                                  _viewId: `${d.id}__g__공통`,
                                  _group: "공통",
                                  _isParent: false,
                                  _isCommonInGroup: false,
                                });
                              });

                              // Then, iterate through requirements in tree order
                              const sortedReqs = sortRequirementsTree(reqsArrayGlobal);
                              sortedReqs.forEach((req) => {
                                const reqPath = getFullPath(req);
                                const isHeader = !!req.isHeader;
                                const isSubHeader = hasHeaderAncestor(reqPath);

                                if (isHeader) {
                                  // This is a "구분 제목"
                                  // Documents in this group: Common + Ancestor documents + its own documents
                                  const groupDocs = rawDocs.filter(d => {
                                    const explicitParts = (d.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                    if (explicitParts.includes(`-${reqPath}`)) return false;

                                    const positivePaths = explicitParts.filter(p => !p.startsWith("-"));
                                    if (positivePaths.length === 0) {
                                      return true; // Common
                                    }
                                    
                                    return positivePaths.some(p => {
                                      const normP = normalizeGroupIdPath(p);
                                      const normReqPath = normalizeGroupIdPath(reqPath);
                                      return normP === normReqPath || isAncestorPath(normP, reqPath);
                                    });
                                  });

                                  groupDocs.forEach(d => {
                                    const explicitParts = (d.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                    const positivePaths = explicitParts.filter(p => !p.startsWith("-"));
                                    const isCommon = positivePaths.length === 0;
                                    const isAncestor = !isCommon && !positivePaths.some(p => normalizeGroupIdPath(p) === normalizeGroupIdPath(reqPath));
                                    
                                    groupedRenderDocs.push({
                                      ...d,
                                      _viewId: `${d.id}__g__${reqPath}${isCommon ? "__common" : isAncestor ? "__ancestor" : ""}`,
                                      _group: reqPath,
                                      _isParent: false,
                                      _isCommonInGroup: isCommon || isAncestor,
                                    });
                                  });
                                } else if (isSubHeader) {
                                  // This is a sub-requirement of a "구분 제목"
                                  // ONLY the documents of reqPath itself
                                  const groupDocs = rawDocs.filter(d => {
                                    const explicitParts = (d.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                    if (explicitParts.includes(`-${reqPath}`)) return false;

                                    const positivePaths = explicitParts.filter(p => !p.startsWith("-"));
                                    return positivePaths.some(p => normalizeGroupIdPath(p) === normalizeGroupIdPath(reqPath));
                                  });

                                  groupDocs.forEach(d => {
                                    groupedRenderDocs.push({
                                      ...d,
                                      _viewId: `${d.id}__g__${reqPath}`,
                                      _group: reqPath,
                                      _isParent: false,
                                      _isCommonInGroup: false,
                                    });
                                  });
                                } else {
                                  // This is a regular requirement
                                  // Group them by its root base group as before
                                  const parentGroup = getBaseGroupGlobal(reqPath) || "공통";
                                  const groupDocs = rawDocs.filter(d => {
                                    const explicitParts = (d.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                    if (explicitParts.includes(`-${reqPath}`)) return false;

                                    const positivePaths = explicitParts.filter(p => !p.startsWith("-"));
                                    return positivePaths.some(p => normalizeGroupIdPath(p) === normalizeGroupIdPath(reqPath));
                                  });

                                  groupDocs.forEach(d => {
                                    groupedRenderDocs.push({
                                      ...d,
                                      _viewId: `${d.id}__g__${parentGroup}`,
                                      _group: parentGroup,
                                      _isParent: false,
                                      _isCommonInGroup: false,
                                    });
                                  });
                                }
                              });

                              // Safe fallbacks for processed items
                              const processedDocIdsInGroup = new Set<string>();
                              groupedRenderDocs.forEach(d => {
                                processedDocIdsInGroup.add(d.id);
                              });

                              rawDocs.forEach(d => {
                                if (!processedDocIdsInGroup.has(d.id)) {
                                  const explicitParts = (d.requiredIfGroupId || "").split("@").map(p => p.trim()).filter(Boolean);
                                  const positivePaths = explicitParts.filter(p => !p.startsWith("-"));
                                  const parentGroup = positivePaths.length > 0
                                    ? positivePaths.map((g) => getBaseGroupGlobal((g || "").trim())).filter(Boolean)[0] || "공통"
                                    : "공통";
                                  if (explicitParts.includes(`-${parentGroup}`)) {
                                    return; // Skip rendering if it's explicitly excluded from its fallback group
                                  }
                                  groupedRenderDocs.push({
                                    ...d,
                                    _viewId: `${d.id}__g__${parentGroup}`,
                                    _group: parentGroup,
                                    _isParent: false,
                                    _isCommonInGroup: false,
                                  });
                                }
                              });
                            }

                            let currentDocHeaderViewId: string | null = null;
                            const docParentHeaderMap = new Map<string, string>();
                            groupedRenderDocs.forEach((item) => {
                              if (item.isHeader) {
                                currentDocHeaderViewId = item._viewId;
                              } else {
                                if (currentDocHeaderViewId) {
                                  docParentHeaderMap.set(item._viewId, currentDocHeaderViewId);
                                }
                              }
                            });

                            const firstDocInGroupMap = new Map<string, string>();
                            groupedRenderDocs.forEach((item) => {
                              if (!firstDocInGroupMap.has(item._group)) {
                                firstDocInGroupMap.set(item._group, item._viewId);
                              }
                            });

                            const visibleRenderDocs = groupedRenderDocs.filter((item) => {
                              // If group is collapsed
                              if (collapsedDocGroups.has(item._group)) {
                                // Only keep the first document of this group so the header is rendered
                                return firstDocInGroupMap.get(item._group) === item._viewId;
                              }

                              if (item.isHeader) return true;
                              const pHeaderViewId = docParentHeaderMap.get(item._viewId);
                              if (pHeaderViewId && collapsedDocHeaders.has(pHeaderViewId)) {
                                return false;
                              }
                              return true;
                            });

                            return (
                              <SortableContext
                                items={visibleRenderDocs.map(
                                  (item) => item._viewId,
                                )}
                                strategy={verticalListSortingStrategy}
                              >
                                <ul className="space-y-2 flex-1 overflow-y-auto pr-2 mb-2 pb-10">
                                  {visibleRenderDocs.map((docItem, index, arr) => {
                                    const prevDoc =
                                      index > 0 ? arr[index - 1] : null;
                                    const currentGroup = docItem._group;
                                    const prevGroup = prevDoc
                                      ? prevDoc._group
                                      : null;
                                    const showHeader =
                                      currentGroup !== prevGroup;
                                    
                                    const parentPath = normalizeGroupIdPath(docItem.requiredIfGroupId || "");
                                    const groupPath = normalizeGroupIdPath(docItem._group || "");
                                    let depth = 0;
                                    if (parentPath && groupPath && parentPath.startsWith(groupPath)) {
                                      const remaining = parentPath.substring(groupPath.length);
                                      depth = remaining.split("&").filter(Boolean).length;
                                    }
                                    const isIndentedChild = isFilterActive 
                                      ? depth > 0 
                                      : (currentGroup !== "공통" && !docItem._isParent);

                                    return (
                                      <React.Fragment
                                        key={`frag-${docItem._viewId}`}
                                      >
                                        {showHeader &&
                                          currentGroup !== "공통" && (
                                            <div
                                              className={cn(
                                                "pt-5 pb-2 text-[13px] font-bold text-neutral-800 dark:text-neutral-200 border-b border-neutral-200 dark:border-neutral-700 flex flex-col gap-1",
                                                index > 0 && "mt-4",
                                              )}
                                            >
                                              <div className="flex items-center justify-between w-full">
                                                <div className="flex items-center gap-2">
                                                  {isSubgroup(currentGroup) ? (
                                                    <div className="w-1.5 h-3 border-l-2 border-b-2 border-neutral-300 dark:border-neutral-600 rounded-bl mr-1"></div>
                                                  ) : (
                                                    <div className="w-1.5 h-4 bg-blue-500 rounded-full"></div>
                                                  )}
                                                  <span>{formatGroupHeader(currentGroup)}</span>
                                                </div>
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setCollapsedDocGroups((prev) => {
                                                      const next = new Set(prev);
                                                      if (next.has(currentGroup)) {
                                                        next.delete(currentGroup);
                                                      } else {
                                                        next.add(currentGroup);
                                                      }
                                                      return next;
                                                    });
                                                  }}
                                                  className="p-1 hover:bg-neutral-200/80 dark:hover:bg-neutral-800/80 rounded text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200 transition-all flex items-center justify-center"
                                                  title={collapsedDocGroups.has(currentGroup) ? "펼치기" : "접기"}
                                                >
                                                  {collapsedDocGroups.has(currentGroup) ? (
                                                    <ChevronRight size={14} />
                                                  ) : (
                                                    <ChevronDown size={14} />
                                                  )}
                                                </button>
                                              </div>
                                              {isSubgroup(currentGroup) && (
                                                <div className="text-[10px] text-neutral-400 dark:text-neutral-500 font-normal ml-5">
                                                  {getGroupSubtitle(currentGroup)}
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        {!collapsedDocGroups.has(docItem._group) && (
                                          <div
                                            className={cn(
                                              "transition-all relative",
                                              index === 0 &&
                                                showHeader &&
                                                currentGroup !== "공통"
                                                ? "mt-2"
                                                : "mt-0",
                                              isIndentedChild ? "ml-6" : "",
                                            )}
                                          >
                                            {isIndentedChild && (
                                              <div className="absolute top-0 left-[-16px] bottom-1/2 w-3 border-l-2 border-b-2 border-neutral-200 dark:border-neutral-700 rounded-bl-lg" />
                                            )}
                                            <SortableItem
                                              id={docItem._viewId}
                                              text={docItem.text}
                                              description={docItem.description}
                                              isMandatory={docItem.isMandatory}
                                              groupId={docItem.groupId}
                                              requiredIfGroupId={docItem.requiredIfGroupId}
                                              templateId={docItem.templateId}
                                              templates={templates}
                                              reqOptions={reqOptions}
                                              disableDrag={docItem._isCommonInGroup || docItem._isParent}
                                              isEditable={!(docItem._isCommonInGroup || docItem._isParent)}
                                              isRemovable={true}
                                              category={
                                                checklistFormData.category ||
                                                "출입국(VISA)"
                                              }
                                              onRemove={() =>
                                                handleRemoveDocument(
                                                  docItem.id,
                                                  docItem._group,
                                                  docItem._isCommonInGroup,
                                                )
                                              }
                                              onToggleMandatory={() =>
                                                handleToggleDocumentMandatory(
                                                  docItem.id,
                                                )
                                              }
                                              onEdit={(
                                                newText,
                                                newDescription,
                                                newGroupId,
                                                newRequiredIfGroupId,
                                                newTemplateId,
                                                newIsHeader,
                                                newIsWrittenDoc,
                                                newIsAttachedDoc,
                                              ) =>
                                                handleEditDocument(
                                                  docItem.id,
                                                  newText,
                                                  newDescription,
                                                  newGroupId,
                                                  newRequiredIfGroupId,
                                                  newTemplateId,
                                                  newIsHeader,
                                                  newIsWrittenDoc,
                                                  newIsAttachedDoc,
                                                )
                                              }
                                              type="document"
                                              title={checklistTitle}
                                              isHeader={docItem.isHeader}
                                              isWrittenDoc={docItem.isWrittenDoc}
                                              isAttachedDoc={docItem.isAttachedDoc}
                                              isCollapsed={collapsedDocHeaders.has(docItem._viewId)}
                                              onToggleCollapse={() => {
                                                setCollapsedDocHeaders((prev) => {
                                                  const next = new Set(prev);
                                                  if (next.has(docItem._viewId)) {
                                                    next.delete(docItem._viewId);
                                                  } else {
                                                    next.add(docItem._viewId);
                                                  }
                                                  return next;
                                                });
                                              }}
                                            />
                                          </div>
                                        )}
                                      </React.Fragment>
                                    );
                                  })}
                                  {groupedRenderDocs.length === 0 && (
                                    <li className="text-center py-4 text-sm text-neutral-400">
                                      등록된 서류가 없습니다.
                                    </li>
                                  )}
                                </ul>
                              </SortableContext>
                            );
                          })()}
                        </DndContext>
                      </div>
                    </div>
                  </div>
                );
                })()}

                <div>
                  <label className="block text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-2">
                    기본 수임료(선택)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={
                        checklistFormData.defaultFee !== undefined && checklistFormData.defaultFee !== null
                          ? formatWithCommas(checklistFormData.defaultFee)
                          : ""
                      }
                      onChange={(e) => {
                        if (e.target.value === "") {
                          setChecklistFormData({
                            ...checklistFormData,
                            defaultFee: undefined,
                          });
                          return;
                        }
                        const val = Number(e.target.value.replace(/,/g, ""));
                        if (isNaN(val)) return;
                        setChecklistFormData({
                          ...checklistFormData,
                          defaultFee: val,
                        });
                      }}
                      className="w-full p-4 pr-12 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      placeholder="금액을 입력하세요"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-neutral-500 font-bold">
                      원
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-500 mt-2 ml-1">
                    해당 업무를 추가할 때 자동으로 입력될 기본 수임료입니다.
                  </p>
                </div>

                <div className="pt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setIsChecklistModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-200 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isSaving ? "저장 중..." : "저장"}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={!!deleteChecklistConfirmId}
        title="체크리스트 삭제"
        message="이 체크리스트를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        cancelText="취소"
        isLoading={isDeleting}
        onConfirm={() =>
          deleteChecklistConfirmId &&
          handleDeleteChecklist(deleteChecklistConfirmId)
        }
        onCancel={() => setDeleteChecklistConfirmId(null)}
        type="danger"
      />

      <ConfirmModal
        isOpen={deleteAllChecklistsConfirm}
        title="체크리스트 전체 삭제"
        message="정말 모든 체크리스트를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        cancelText="취소"
        isLoading={isDeleting}
        onConfirm={handleDeleteAllChecklists}
        onCancel={() => setDeleteAllChecklistsConfirm(false)}
        type="danger"
      />

      <ConfirmModal
        isOpen={saveChecklistsBackupConfirm}
        title="기본값(백업) 저장"
        message="현재 등록된 요건 및 제출서류 데이터를 기본값으로 저장하시겠습니까? 이후 기본값 불러오기를 통해 이 상태로 되돌릴 수 있습니다."
        confirmText="저장"
        cancelText="취소"
        isLoading={isDeleting}
        onConfirm={handleSaveChecklistsBackup}
        onCancel={() => setSaveChecklistsBackupConfirm(false)}
        type="info"
      />

      <ConfirmModal
        isOpen={restoreChecklistsConfirm}
        title="기본값(백업) 불러오기"
        message="저장된 기본값(백업) 데이터를 불러오시겠습니까? 현재 화면의 요건 및 제출서류 데이터는 모두 삭제되고 기본값으로 덮어씌워집니다."
        confirmText="불러오기"
        cancelText="취소"
        isLoading={isDeleting}
        onConfirm={handleRestoreChecklistsBackup}
        onCancel={() => setRestoreChecklistsConfirm(false)}
        type="danger"
      />

      <ConfirmModal
        isOpen={!!clearDataAlertMessage}
        title="알림"
        message={clearDataAlertMessage || ""}
        confirmText="확인"
        onConfirm={() => setClearDataAlertMessage(null)}
        onCancel={() => setClearDataAlertMessage(null)}
        type="info"
        isAlert={true}
      />

      <AnimatePresence>
        {selectedDescriptionModal && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
            >
              <div className="p-4 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                  {selectedDescriptionModal.title}
                </h3>
                <button
                  onClick={() => setSelectedDescriptionModal(null)}
                  className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar">
                <DetailDescriptionRenderer
                  content={escapeMarkdownLists(selectedDescriptionModal.content)}
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editingBadgeKey && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEditingBadgeKey(null)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-lg bg-white dark:bg-neutral-900 rounded-2xl shadow-xl overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex justify-between items-center">
                <h3 className="text-xl font-bold dark:text-white">
                  {editingBadgeKey === "highRiskDescription" ? "불법체류 다발국가 설명글 수정" :
                   editingBadgeKey === "tuberculosisDescription" ? "결핵진단서 설명글 수정" :
                   "아포스티유 설명글 수정"}
                </h3>
                <button
                  onClick={() => setEditingBadgeKey(null)}
                  className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-6">
                <div>
                  <label className="block text-sm font-bold text-neutral-700 dark:text-neutral-300 mb-2">
                    설명글
                  </label>
                  <MarkdownInput
                    value={badgeDescriptionText}
                    onChange={(val) => setBadgeDescriptionText(val)}
                    placeholder="뱃지를 클릭했을 때 보여질 설명글을 입력하세요."
                    minHeight="200px"
                  />
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={() => setEditingBadgeKey(null)}
                    className="flex-1 py-3 px-4 rounded-xl border border-neutral-200 dark:border-neutral-700 font-bold hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-neutral-700 dark:text-neutral-300"
                  >
                    취소
                  </button>
                  <button
                    onClick={handleSaveBadgeDescription}
                    className="flex-1 py-3 px-4 bg-black dark:bg-white text-white dark:text-black rounded-xl font-bold hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors flex items-center justify-center gap-2"
                  >
                    <Save size={18} />
                    저장
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
      </AnimatePresence>

      {editorTemplateEntry && (
        <React.Suspense fallback={null}>
          <PdfCoordinateEditorModal
            isOpen={!!editorTemplateEntry}
            onClose={() => setEditorTemplateEntry(null)}
            entry={editorTemplateEntry}
          />
        </React.Suspense>
      )}

      {/* 요건 및 제출서류 전용 Excel 가져오기 모달 */}
      <RequirementsExcelImportModal
        isOpen={isRequirementsExcelImportOpen}
        onClose={() => setIsRequirementsExcelImportOpen(false)}
        existingChecklists={taskChecklists}
        existingTemplates={templates}
        onSuccess={(msg) => setToast({ message: msg, type: "success" })}
        onRefreshAfterImport={async () => {
          await reloadTaskChecklists({ throwOnError: true });
        }}
      />
      {/* 엑셀 복원 미리보기 / 확인 모달 */}
      {excelRestorePlan && (() => {
        const allItems = [...excelRestorePlan.customers, ...excelRestorePlan.tasks];
        const totalCreate = allItems.filter((i) => i.action === "create").length;
        const totalUpdate = allItems.filter((i) => i.action === "update").length;
        const totalSuspect = allItems.filter((i) => i.action === "duplicate_suspect").length;
        const custCreate = excelRestorePlan.customers.filter((i) => i.action === "create").length;
        const custUpdate = excelRestorePlan.customers.filter((i) => i.action === "update").length;
        const custSuspect = excelRestorePlan.customers.filter((i) => i.action === "duplicate_suspect").length;
        const taskCreate = excelRestorePlan.tasks.filter((i) => i.action === "create").length;
        const taskUpdate = excelRestorePlan.tasks.filter((i) => i.action === "update").length;
        const taskSuspect = excelRestorePlan.tasks.filter((i) => i.action === "duplicate_suspect").length;
        const suspectItems = allItems.filter((i) => i.action === "duplicate_suspect");

        return (
          <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <div className="bg-white dark:bg-neutral-900 w-full max-w-xl rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
              <div className="p-6 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                    엑셀 복원 미리보기
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">{excelRestorePlan.fileName}</p>
                </div>
                <button
                  type="button"
                  disabled={isExecutingExcelRestore}
                  onClick={() => setExcelRestorePlan(null)}
                  className="p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-500"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-6 space-y-5 max-h-[65vh] overflow-y-auto">
                <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-center">
                  <div className="text-lg font-bold text-neutral-900 dark:text-white">
                    추가 {totalCreate} / 갱신 {totalUpdate} / 중복 의심 {totalSuspect}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-2 flex justify-center gap-4">
                    <span>고객: 추가 {custCreate} · 갱신 {custUpdate} · 중복 의심 {custSuspect}</span>
                    <span>업무: 추가 {taskCreate} · 갱신 {taskUpdate} · 중복 의심 {taskSuspect}</span>
                  </div>
                </div>

                {totalSuspect > 0 && (
                  <div className="space-y-3">
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={updateDuplicateSuspects}
                        onChange={(e) => setUpdateDuplicateSuspects(e.target.checked)}
                        className="mt-0.5 w-4 h-4 text-amber-600"
                      />
                      <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                        중복 의심 {totalSuspect}건은 새로 추가하지 않고 일치하는 기존 문서를 갱신합니다. (해제 시 건너뜀)
                      </span>
                    </label>
                    <div className="max-h-40 overflow-y-auto border border-neutral-200 dark:border-neutral-700 rounded-xl divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                      {suspectItems.slice(0, 50).map((item, idx) => (
                        <div key={`${item.sheet}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2">
                          <span className="font-bold text-neutral-800 dark:text-neutral-100">
                            [{item.sheet === "Customers" ? "고객" : "업무"}] {item.label}
                          </span>
                          <span className="text-neutral-500 truncate">{item.reason}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="p-5 border-t border-neutral-200 dark:border-neutral-800 flex gap-3">
                <button
                  type="button"
                  disabled={isExecutingExcelRestore}
                  onClick={() => setExcelRestorePlan(null)}
                  className="flex-1 py-3 rounded-xl font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={isExecutingExcelRestore}
                  onClick={executeExcelRestorePlan}
                  className="flex-1 py-3 rounded-xl font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors disabled:opacity-50"
                >
                  {isExecutingExcelRestore ? "복원 중..." : "확인 및 복원 실행"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {profile.role === "admin" && (
        <AdminCustomerNameSyncModal
          isOpen={isCustomerNameSyncOpen}
          onClose={() => setIsCustomerNameSyncOpen(false)}
          profile={profile}
          setToast={setToast}
        />
      )}
    </div>
  );
}
