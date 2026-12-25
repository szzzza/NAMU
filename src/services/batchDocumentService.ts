import { PDFDocument, PDFFont } from 'pdf-lib';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  ChecklistItem,
  Customer,
  CustomerActiveSignature,
  ResidenceProvider,
  Task,
  TaskChecklist,
  UserProfile,
} from '../types';
import { PdfFieldMapping, PdfTemplateMapping } from '../types/pdfMapping';
import { pdfTemplateRegistry } from '../config/pdfTemplateRegistry';
import { commonFieldMetadata, templateFieldMetadata } from '../config/pdfFieldMetadata';
import {
  resolveProductionPdfSource,
  resolveRequiredDocToTemplateKey,
} from './productionPdfTemplateService';
import {
  resolveProductionPdfMapping,
  ResolvedPdfMapping,
} from './pdfTemplateMappingService';
import {
  injectCustomerSignatureIfAvailable,
  resolveCustomerActiveSignature,
  templateHasSignatureMapping,
} from './pdfSignatureService';
import {
  STAMP_NONE_VALUE,
  StaffStampMap,
  injectAssigneeStampIfAvailable,
  resolveStampOwnerName,
} from './staffStampService';
import { stripOfficeAndAgentFieldsForStaffPdf } from './staffTemplatePdfService';
import { renderPdfMappings } from '../utils/renderPdfMappings';
import { resolvePdfMappingValue } from '../utils/pdfMappingValueResolver';
import { embedKoreanFont } from '../utils/pdfFontLoader';
import {
  resolveChecklistVisaCode,
  resolveChecklistWithMeta,
} from '../utils/checklistUtils';
import { isOtherTaskContent } from '../utils/taskContentUtils';
import {
  formatPhoneNumber,
  formatRegistrationNumber,
  removeUndefinedDeep,
} from '../lib/utils';
import {
  diffDocumentUpdates,
  pickShared,
  SharedPersonFieldKey,
  SharedPersonSyncMeta,
} from '../utils/sharedPersonFields';
import { syncFromTask, propagateChangedSharedFieldsToActiveTasks } from '../utils/entitySync';
import {
  ensureCustomerFolder,
  ensureTaskFolderInDrive,
  uploadFileToDrive,
} from './googleApiService';
import { addUnifiedFile } from './unifiedFileService';
import { getTaskDriveFolderContent } from '../utils/taskContentUtils';
import { wrapText } from '../utils/pdfTextLayout';
import { calculateAutoTextLayout } from '../utils/pdfTextAutoLayout';
import {
  findMatchingTemplateDoc,
  formatTodayParts,
  getTemplateAutoFillStatus,
  isCustomCheckBindingKey,
  isCustomInputBindingKey,
} from '../utils/templateAutoFillUtils';

export type CanonicalTemplateKey =
  | 'integrated_application'
  | 'warrant_immigration'
  | 'agency_confirmation'
  | 'warrant_general'
  | 'delegation_contract'
  | 'residence_provider';

export const CANONICAL_TEMPLATE_KEYS: CanonicalTemplateKey[] = [
  'integrated_application',
  'warrant_immigration',
  'agency_confirmation',
  'warrant_general',
  'delegation_contract',
  'residence_provider',
];

export const IMMIGRATION_WARRANT_MATTERS = [
  '하이코리아 방문예약 및 취소',
  '취업정보 변경신고',
  '재학사항 변경신고',
  '등록사항 변경신고',
  '체류지 변경신고',
  '등록증 (재)발급',
  '체류자격 부여',
  '체류기간 연장허가',
  '체류자격 변경허가',
] as const;

export const AGENCY_CONFIRMATION_TASKS = [
  '체류기간 연장허가',
  '체류자격 변경허가',
  '체류자격 부여',
  '자격외활동허가',
  '근무처변경허가',
  '재입국허가',
  '체류지 변경신고',
  '등록사항 변경신고',
  '기타신고',
  '외국인등록(거소)',
  '등록증(영주증) 수령',
  '등록증(영주증) 재발급',
] as const;

export interface BatchTemplateCandidate {
  id: string;
  templateKey: string | null;
  displayName: string;
  linked: boolean;
  hasWritablePdf: boolean;
  unwritableReason?: 'PDF를 올려주세요' | '좌표 설정 필요';
  linkedSourceLabel?: string;
  defaultSelected: boolean;
}

export type BatchFieldInputType =
  | 'text'
  | 'checkbox'
  | 'date'
  | 'gender'
  | 'nationality'
  | 'phone'
  | 'registrationNumber'
  | 'number'
  | 'applicationType'
  | 'visaType'
  | 'immigrationMatters'
  | 'agencyDelegatedTasks'
  | 'generalDelegatedMatter'
  | 'residenceRelationship'
  | 'residenceOwnership'
  | 'residenceHousing';

export interface BatchLogicalFieldDef {
  key: string;
  label: string;
  placeholder?: string;
  inputType: BatchFieldInputType;
  sharedPersonKey?: SharedPersonFieldKey;
  section: 'person' | 'passport_visa' | 'workplace' | 'document';
  isCustomField?: boolean;
}

export interface BatchMissingFieldItem {
  def: BatchLogicalFieldDef;
  neededBy: Array<{ templateKey: string; displayName: string }>;
}

export interface PreviewFieldHighlight {
  id: string;
  pageIndex: number;
  logicalKey: string;
  label: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export interface PageDimension {
  width: number;
  height: number;
}

export interface GeneratedBatchDocument {
  templateKey: string;
  displayName: string;
  fileName: string;
  blob: Blob | null;
  url: string | null;
  sourceType?: 'writable_pdf' | 'built_in';
  isStaffCustomPdf?: boolean;
  sourceFileName?: string;
  fallbackReason?: string;
  coordSourceType?: 'version' | 'published' | 'built_in';
  coordVersion?: number;
  hasSignatureField: boolean;
  activeSignature: CustomerActiveSignature | null;
  hasStampField?: boolean;
  stampRegistered?: boolean;
  pageDimensions?: PageDimension[];
  highlights?: PreviewFieldHighlight[];
  editableFields?: BatchLogicalFieldDef[];
  currentValues?: BatchEnteredValues;
  error?: string;
}

export interface BatchEnteredValues {
  [fieldKey: string]: any;
}

const LOGICAL_FIELD_DEFS: Record<string, BatchLogicalFieldDef> = {
  customerName: {
    key: 'customerName',
    label: '성명 (영문/대표)',
    placeholder: '예: HONG GILDONG',
    inputType: 'text',
    sharedPersonKey: 'name',
    section: 'person',
  },
  customerNameKor: {
    key: 'customerNameKor',
    label: '성명 (한글)',
    placeholder: '예: 홍길동',
    inputType: 'text',
    sharedPersonKey: 'nameKor',
    section: 'person',
  },
  customerBirthDate: {
    key: 'customerBirthDate',
    label: '생년월일',
    placeholder: 'YYYY-MM-DD',
    inputType: 'date',
    sharedPersonKey: 'birthDate',
    section: 'person',
  },
  customerGender: {
    key: 'customerGender',
    label: '성별',
    inputType: 'gender',
    sharedPersonKey: 'gender',
    section: 'person',
  },
  nationality: {
    key: 'nationality',
    label: '국적',
    placeholder: '국적 검색 또는 입력',
    inputType: 'nationality',
    sharedPersonKey: 'nationality',
    section: 'person',
  },
  registrationNumber: {
    key: 'registrationNumber',
    label: '외국인등록번호',
    placeholder: '000000-0000000',
    inputType: 'registrationNumber',
    sharedPersonKey: 'registrationNumber',
    section: 'passport_visa',
  },
  passportNumber: {
    key: 'passportNumber',
    label: '여권번호',
    placeholder: '여권번호 입력',
    inputType: 'text',
    sharedPersonKey: 'passportNumber',
    section: 'passport_visa',
  },
  passportIssueDate: {
    key: 'passportIssueDate',
    label: '여권 발급일',
    placeholder: 'YYYY-MM-DD',
    inputType: 'date',
    section: 'passport_visa',
  },
  passportExpiryDate: {
    key: 'passportExpiryDate',
    label: '여권 만료일',
    placeholder: 'YYYY-MM-DD',
    inputType: 'date',
    section: 'passport_visa',
  },
  visaType: {
    key: 'visaType',
    label: '현재 체류자격 (비자)',
    placeholder: '예: E-7',
    inputType: 'visaType',
    sharedPersonKey: 'visaType',
    section: 'passport_visa',
  },
  stayEndDate: {
    key: 'stayEndDate',
    label: '체류기간 만료일',
    placeholder: 'YYYY-MM-DD',
    inputType: 'date',
    sharedPersonKey: 'stayEndDate',
    section: 'passport_visa',
  },
  customerContact: {
    key: 'customerContact',
    label: '휴대전화번호',
    placeholder: '010-0000-0000',
    inputType: 'phone',
    sharedPersonKey: 'contact',
    section: 'person',
  },
  phoneNumber: {
    key: 'phoneNumber',
    label: '일반 전화번호',
    placeholder: '02-000-0000',
    inputType: 'phone',
    section: 'person',
  },
  customerEmail: {
    key: 'customerEmail',
    label: '이메일',
    placeholder: 'example@email.com',
    inputType: 'text',
    sharedPersonKey: 'email',
    section: 'person',
  },
  customerPostalCode: {
    key: 'customerPostalCode',
    label: '우편번호',
    placeholder: '5자리 우편번호',
    inputType: 'text',
    sharedPersonKey: 'postalCode',
    section: 'person',
  },
  customerAddress: {
    key: 'customerAddress',
    label: '국내 주소',
    placeholder: '대한민국 내 체류지 주소',
    inputType: 'text',
    sharedPersonKey: 'address',
    section: 'person',
  },
  homeCountryAddress: {
    key: 'homeCountryAddress',
    label: '본국 주소',
    placeholder: '본국 주소 입력',
    inputType: 'text',
    section: 'person',
  },
  homeCountryPhoneNumber: {
    key: 'homeCountryPhoneNumber',
    label: '본국 전화번호',
    placeholder: '본국 전화번호 입력',
    inputType: 'text',
    section: 'person',
  },
  job: {
    key: 'job',
    label: '직업',
    placeholder: '예: 회사원',
    inputType: 'text',
    section: 'workplace',
  },
  annualIncome: {
    key: 'annualIncome',
    label: '연간 소득 (원)',
    placeholder: '예: 36000000',
    inputType: 'number',
    section: 'workplace',
  },
  bankName: {
    key: 'bankName',
    label: '은행명 (환불계좌)',
    placeholder: '예: 국민은행',
    inputType: 'text',
    section: 'workplace',
  },
  accountNumber: {
    key: 'accountNumber',
    label: '계좌번호 (환불계좌)',
    placeholder: '계좌번호 입력',
    inputType: 'text',
    section: 'workplace',
  },
  workplace: {
    key: 'workplace',
    label: '현 근무처 상호',
    placeholder: '현 근무처 상호명',
    inputType: 'text',
    section: 'workplace',
  },
  currentWorkplaceRegNum: {
    key: 'currentWorkplaceRegNum',
    label: '현 근무처 사업자등록번호',
    placeholder: '000-00-00000',
    inputType: 'text',
    section: 'workplace',
  },
  currentWorkplacePhone: {
    key: 'currentWorkplacePhone',
    label: '현 근무처 전화번호',
    placeholder: '02-000-0000',
    inputType: 'phone',
    section: 'workplace',
  },
  plannedWorkplaceName: {
    key: 'plannedWorkplaceName',
    label: '예정 근무처 상호',
    placeholder: '예정 근무처 상호명',
    inputType: 'text',
    section: 'workplace',
  },
  plannedWorkplaceRegNum: {
    key: 'plannedWorkplaceRegNum',
    label: '예정 근무처 사업자등록번호',
    placeholder: '000-00-00000',
    inputType: 'text',
    section: 'workplace',
  },
  plannedWorkplacePhone: {
    key: 'plannedWorkplacePhone',
    label: '예정 근무처 전화번호',
    placeholder: '02-000-0000',
    inputType: 'phone',
    section: 'workplace',
  },
  schoolName: {
    key: 'schoolName',
    label: '학교명',
    placeholder: '재학 중인 학교명',
    inputType: 'text',
    section: 'workplace',
  },
  schoolPhoneNumber: {
    key: 'schoolPhoneNumber',
    label: '학교 전화번호',
    placeholder: '학교 전화번호',
    inputType: 'phone',
    section: 'workplace',
  },
  applicationType: {
    key: 'applicationType',
    label: '신청/신고 유형',
    placeholder: '예: 체류기간 연장허가',
    inputType: 'applicationType',
    section: 'document',
  },
  targetVisaType: {
    key: 'targetVisaType',
    label: '희망 체류자격',
    placeholder: '예: E-7-4',
    inputType: 'visaType',
    section: 'passport_visa',
  },
  reentryDate: {
    key: 'reentryDate',
    label: '재입국 예정일',
    placeholder: 'YYYY-MM-DD',
    inputType: 'date',
    section: 'document',
  },
  delegateeName: {
    key: 'delegateeName',
    label: '수임인 (담당 행정사명)',
    placeholder: '담당 행정사 성명',
    inputType: 'text',
    section: 'document',
  },
  immigrationMatters: {
    key: 'immigrationMatters',
    label: '출입국 위임사항',
    inputType: 'immigrationMatters',
    section: 'document',
  },
  generalDelegatedMatterTitle: {
    key: 'generalDelegatedMatterTitle',
    label: '위임할 민원명',
    placeholder: '예: 출입국사실증명 발급',
    inputType: 'generalDelegatedMatter',
    section: 'document',
  },
  agencyDelegatedTasks: {
    key: 'agencyDelegatedTasks',
    label: '위임 대행업무',
    inputType: 'agencyDelegatedTasks',
    section: 'document',
  },
  contractArticle1: {
    key: 'contractArticle1',
    label: '위임 업무 내용 (제1조)',
    placeholder: '예: 체류기간 연장허가 대행',
    inputType: 'text',
    section: 'document',
  },
  totalFee: {
    key: 'totalFee',
    label: '보수액 / 수임료 (원)',
    placeholder: '예: 300000',
    inputType: 'number',
    section: 'document',
  },
  providerName: {
    key: 'providerName',
    label: '거주/숙소 제공자 성명',
    placeholder: '제공자 성명 입력',
    inputType: 'text',
    section: 'document',
  },
  providerNationality: {
    key: 'providerNationality',
    label: '거주/숙소 제공자 국적',
    placeholder: '예: 대한민국',
    inputType: 'nationality',
    section: 'document',
  },
  providerRegistrationNumber: {
    key: 'providerRegistrationNumber',
    label: '거주/숙소 제공자 주민/외국인등록번호',
    placeholder: '000000-0000000',
    inputType: 'registrationNumber',
    section: 'document',
  },
  providerContact: {
    key: 'providerContact',
    label: '거주/숙소 제공자 연락처',
    placeholder: '010-0000-0000',
    inputType: 'phone',
    section: 'document',
  },
  providerDate: {
    key: 'providerDate',
    label: '거주/숙소 제공일 (작성일)',
    placeholder: 'YYYY-MM-DD',
    inputType: 'date',
    section: 'document',
  },
  providerRelationshipOther: {
    key: 'providerRelationshipOther',
    label: '제공자와의 관계 (기타)',
    placeholder: '관계 입력',
    inputType: 'text',
    section: 'document',
  },
  providerOwnershipOther: {
    key: 'providerOwnershipOther',
    label: '소유형태 (기타)',
    placeholder: '소유형태 입력',
    inputType: 'text',
    section: 'document',
  },
  providerHousingOther: {
    key: 'providerHousingOther',
    label: '주거형태 (기타)',
    placeholder: '주거형태 입력',
    inputType: 'text',
    section: 'document',
  },
};

const SECTION_ORDER: Record<BatchLogicalFieldDef['section'], number> = {
  person: 0,
  passport_visa: 1,
  workplace: 2,
  document: 3,
};

function isCanonicalTemplateKey(key: string | null | undefined): key is CanonicalTemplateKey {
  return !!key && (CANONICAL_TEMPLATE_KEYS as string[]).includes(key);
}

export function getCanonicalTemplateDisplayName(templateKey: string): string {
  const entry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
  return entry?.displayName || templateKey;
}

export function getTemplateDisplayName(templateKey: string, templates?: any[]): string {
  if (isCanonicalTemplateKey(templateKey)) {
    return getCanonicalTemplateDisplayName(templateKey);
  }
  const tpl = Array.isArray(templates) ? templates.find((t) => t?.id === templateKey) : undefined;
  return tpl?.name || tpl?.fileName || templateKey;
}

function resolveItemTemplateId(
  item: ChecklistItem,
  masterChecklist: TaskChecklist | null | undefined,
  templates: any[]
): string | undefined {
  let resolvedId = item.templateId;
  if (masterChecklist) {
    const masterItem = [
      ...(masterChecklist.requirements || []),
      ...(masterChecklist.requiredDocuments || []),
    ].find((m: any) => m.text === item.text);
    if (masterItem && masterItem.templateId) {
      resolvedId = masterItem.templateId;
    } else if (masterItem && !masterItem.templateId) {
      resolvedId = undefined;
    }
  }

  const matched = findMatchingTemplateDoc(item, templates, resolvedId);
  return matched ? matched.id : resolvedId;
}

/**
 * Resolves the batch document picker list for a task:
 * 1. Templates linked to this task's requirements & requiredDocuments (plus additionalTasks).
 *    - Canonical 6 forms: writable, defaultSelected = true
 *    - Non-canonical PDF templates with published coordinates ("설정 완료"): writable, defaultSelected = true
 *    - Non-canonical templates missing PDF or coordinates: hasWritablePdf = false with reason, defaultSelected = false
 * 2. Remaining canonical 6 forms not linked to this task: linked = false, hasWritablePdf = true, defaultSelected = false
 */
export function resolveTaskBatchCandidates(params: {
  task: Task;
  templates: any[];
  taskChecklists: TaskChecklist[];
  visaTypes: any[];
  staffPdfTemplateIds?: Set<string>;
}): BatchTemplateCandidate[] {
  const { task, templates, taskChecklists, visaTypes, staffPdfTemplateIds } = params;
  const linkedCandidates: BatchTemplateCandidate[] = [];
  const seenCanonical = new Set<CanonicalTemplateKey>();
  const seenReadyCustom = new Set<string>();
  const seenUnwritable = new Set<string>();

  const processChecklistGroup = (
    items: ChecklistItem[] | undefined,
    masterChecklist: TaskChecklist | null | undefined,
    sourceLabel: string
  ) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || item.isHeader) continue;
      const resolvedTemplateId = resolveItemTemplateId(item, masterChecklist, templates);
      const matchedTemplate = findMatchingTemplateDoc(item, templates, resolvedTemplateId);
      const rawCanonicalKey = resolveRequiredDocToTemplateKey(item, matchedTemplate);
      const canonicalKey = isCanonicalTemplateKey(rawCanonicalKey) ? rawCanonicalKey : null;

      if (canonicalKey) {
        if (seenCanonical.has(canonicalKey)) continue;
        seenCanonical.add(canonicalKey);
        linkedCandidates.push({
          id: canonicalKey,
          templateKey: canonicalKey,
          displayName: getCanonicalTemplateDisplayName(canonicalKey),
          linked: true,
          hasWritablePdf: true,
          linkedSourceLabel: sourceLabel,
          defaultSelected: true,
        });
      } else if (matchedTemplate?.id) {
        const status = getTemplateAutoFillStatus(matchedTemplate, {
          isCanonical: false,
          hasStaffPdf: !!staffPdfTemplateIds?.has(matchedTemplate.id),
        });
        if (status === 'ready') {
          if (seenReadyCustom.has(matchedTemplate.id)) continue;
          seenReadyCustom.add(matchedTemplate.id);
          linkedCandidates.push({
            id: matchedTemplate.id,
            templateKey: matchedTemplate.id,
            displayName: matchedTemplate.name || item.text || '연결된 서식',
            linked: true,
            hasWritablePdf: true,
            linkedSourceLabel: sourceLabel,
            defaultSelected: true,
          });
        } else {
          if (seenUnwritable.has(matchedTemplate.id)) continue;
          seenUnwritable.add(matchedTemplate.id);
          linkedCandidates.push({
            id: `unwritable_${matchedTemplate.id}`,
            templateKey: null,
            displayName: matchedTemplate.name || item.text || '연결된 서식',
            linked: true,
            hasWritablePdf: false,
            unwritableReason: status === 'needs_coords' ? '좌표 설정 필요' : 'PDF를 올려주세요',
            linkedSourceLabel: sourceLabel,
            defaultSelected: false,
          });
        }
      } else if (item.isWrittenDoc) {
        const dedupKey = `text:${(item.text || '').trim().toLowerCase()}`;
        if (seenUnwritable.has(dedupKey)) continue;
        seenUnwritable.add(dedupKey);
        linkedCandidates.push({
          id: `unwritable_${dedupKey}`,
          templateKey: null,
          displayName: item.text || '연결된 서식',
          linked: true,
          hasWritablePdf: false,
          unwritableReason: 'PDF를 올려주세요',
          linkedSourceLabel: sourceLabel,
          defaultSelected: false,
        });
      }
    }
  };

  // Main task checklist
  const mainEffectiveVisa = resolveChecklistVisaCode(
    task.taskContent,
    task.visaType,
    task.targetVisaType
  );
  const mainMaster = resolveChecklistWithMeta(
    taskChecklists,
    task.taskContent || '',
    mainEffectiveVisa,
    visaTypes
  ).checklist;

  processChecklistGroup(task.requirements, mainMaster, '요건');
  processChecklistGroup(task.requiredDocuments, mainMaster, '제출서류');

  // Additional tasks checklists (if any)
  if (Array.isArray(task.additionalTasks)) {
    for (const sub of task.additionalTasks) {
      if (!sub) continue;
      const subVisa = resolveChecklistVisaCode(
        sub.taskContent,
        (sub as any).visaType || task.visaType,
        sub.targetVisaType || task.targetVisaType
      );
      const subMaster = resolveChecklistWithMeta(
        taskChecklists,
        sub.taskContent || '',
        subVisa,
        visaTypes
      ).checklist;
      processChecklistGroup(sub.requirements, subMaster, '추가업무 요건');
      processChecklistGroup(sub.requiredDocuments, subMaster, '추가업무 제출서류');
    }
  }

  // Remaining canonical 6 forms (unchecked by default)
  const remainingCandidates: BatchTemplateCandidate[] = CANONICAL_TEMPLATE_KEYS.filter(
    (key) => !seenCanonical.has(key)
  ).map((key) => ({
    id: key,
    templateKey: key,
    displayName: getCanonicalTemplateDisplayName(key),
    linked: false,
    hasWritablePdf: true,
    defaultSelected: false,
  }));

  return [...linkedCandidates, ...remainingCandidates];
}

export async function loadAllCanonicalMappings(): Promise<
  Record<CanonicalTemplateKey, ResolvedPdfMapping>
> {
  const results = await Promise.all(
    CANONICAL_TEMPLATE_KEYS.map(async (key) => {
      try {
        const resolved = await resolveProductionPdfMapping(key);
        return [key, resolved] as const;
      } catch (err: any) {
        const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === key);
        if (registryEntry) {
          return [
            key,
            {
              templateKey: key,
              mapping: registryEntry.mapping,
              sourceType: 'built_in' as const,
              fallbackReason: err?.message || 'Fallback to built-in mapping',
            } as ResolvedPdfMapping,
          ] as const;
        }
        throw err;
      }
    })
  );
  return Object.fromEntries(results) as Record<CanonicalTemplateKey, ResolvedPdfMapping>;
}

export async function loadMappingsForTemplates(
  templateKeys: string[]
): Promise<Record<string, ResolvedPdfMapping>> {
  const uniqueKeys = Array.from(new Set([...CANONICAL_TEMPLATE_KEYS, ...templateKeys.filter(Boolean)]));
  const results = await Promise.all(
    uniqueKeys.map(async (key) => {
      try {
        const resolved = await resolveProductionPdfMapping(key);
        return [key, resolved] as const;
      } catch (err: any) {
        const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === key);
        if (registryEntry) {
          return [
            key,
            {
              templateKey: key,
              mapping: registryEntry.mapping,
              sourceType: 'built_in' as const,
              fallbackReason: err?.message || 'Fallback to built-in mapping',
            } as ResolvedPdfMapping,
          ] as const;
        }
        return [key, null] as const;
      }
    })
  );
  const out: Record<string, ResolvedPdfMapping> = {};
  for (const [k, val] of results) {
    if (val) out[k] = val;
  }
  return out;
}

/**
 * Filters a template's mapping fields to only those active for the specific variant
 * (e.g. warrantMapping contains both imm_* and std_* presets in built-in mode).
 */
export function getEffectiveMappingFields(
  templateKey: string,
  fields: PdfFieldMapping[]
): PdfFieldMapping[] {
  return (fields || []).filter((f) => {
    if (!f || !f.enabled) return false;
    const key = f.bindingKey || f.fieldKey || f.id || '';
    if (templateKey === 'warrant_immigration' && key.startsWith('std_')) return false;
    if (templateKey === 'warrant_general' && key.startsWith('imm_')) return false;
    return true;
  });
}

function numberToKorean(num: string | number): string {
  if (!num || isNaN(Number(num))) return '';
  const units = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  const pos = ['', '십', '백', '천'];
  const big = ['', '만', '억', '조'];
  let n = parseInt(num.toString(), 10);
  if (n === 0) return '영';
  let result = '';
  let bigIdx = 0;
  while (n > 0) {
    const chunk = n % 10000;
    if (chunk > 0) {
      let chunkStr = '';
      let tmp = chunk;
      for (let i = 0; i < 4; i++) {
        const d = tmp % 10;
        if (d > 0) {
          chunkStr = (d === 1 && i > 0 ? '' : units[d]) + pos[i] + chunkStr;
        }
        tmp = Math.floor(tmp / 10);
      }
      result = chunkStr + big[bigIdx] + result;
    }
    bigIdx++;
    n = Math.floor(n / 10000);
  }
  return result + '원';
}

function formatNumberKR(num: string | number): string {
  if (!num) return '';
  const parsed = parseInt(String(num).replace(/[^\d]/g, ''), 10);
  if (isNaN(parsed)) return '';
  return parsed.toLocaleString('ko-KR');
}

function parseYmdParts(dateStr?: string): { year: string; month: string; day: string } {
  if (!dateStr) return { year: '', month: '', day: '' };
  const digits = String(dateStr).replace(/\D/g, '');
  const match = digits.match(/^(\d{4})(\d{2})?(\d{2})?/);
  return {
    year: match?.[1] || '',
    month: match?.[2] || '',
    day: match?.[3] || '',
  };
}

function resolveEffectiveTaskState(
  task: Task,
  customer: Customer | null | undefined,
  overrides: BatchEnteredValues = {}
): Task & { [key: string]: any } {
  // Hydrate empty shared fields from customer (customer is source of truth for empty task fields)
  const hydratedShared = customer
    ? pickShared('customer', 'task', customer, task)
    : {};

  // Merge task over hydratedShared so existing task values are preserved unless empty,
  // while customer fills any blank shared fields.
  const merged: any = {
    ...hydratedShared,
    ...task,
  };
  for (const [k, v] of Object.entries(hydratedShared)) {
    const current = (task as any)[k];
    if (current === undefined || current === null || String(current).trim() === '') {
      merged[k] = v;
    }
  }

  // Apply user overrides from Step 2 (only non-empty overrides or explicit arrays)
  const directOverrideKeys = [
    'customerName',
    'customerNameKor',
    'customerBirthDate',
    'customerGender',
    'nationality',
    'registrationNumber',
    'passportNumber',
    'passportIssueDate',
    'passportExpiryDate',
    'visaType',
    'stayEndDate',
    'customerContact',
    'customerEmail',
    'customerPostalCode',
    'customerAddress',
    'job',
    'annualIncome',
    'bankName',
    'accountNumber',
    'workplace',
    'targetVisaType',
    'schoolName',
    'schoolPhoneNumber',
  ];

  for (const key of directOverrideKeys) {
    if (overrides[key] !== undefined && String(overrides[key]).trim() !== '') {
      merged[key] = overrides[key];
    }
  }

  if (overrides.totalFee !== undefined && String(overrides.totalFee).trim() !== '') {
    const numeric = Number(String(overrides.totalFee).replace(/[^\d]/g, ''));
    if (!isNaN(numeric) && numeric > 0) {
      merged.totalFee = numeric;
    }
  }

  if (overrides.delegateeName !== undefined && String(overrides.delegateeName).trim() !== '') {
    merged.assignedStaffName = String(overrides.delegateeName).trim();
  }

  if (overrides.applicationType !== undefined && String(overrides.applicationType).trim() !== '') {
    merged.taskContent = String(overrides.applicationType).trim();
  }

  // Merge applicationFormData
  const prevApp = (task as any).applicationFormData || {};
  merged.applicationFormData = {
    ...prevApp,
    ...(overrides.phoneNumber ? { phoneNumber: overrides.phoneNumber } : {}),
    ...(overrides.homeCountryAddress ? { homeCountryAddress: overrides.homeCountryAddress } : {}),
    ...(overrides.homeCountryPhoneNumber ? { homeCountryPhoneNumber: overrides.homeCountryPhoneNumber } : {}),
    ...(overrides.currentWorkplaceRegNum ? { currentWorkplaceRegNum: overrides.currentWorkplaceRegNum } : {}),
    ...(overrides.currentWorkplacePhone ? { currentWorkplacePhone: overrides.currentWorkplacePhone } : {}),
    ...(overrides.plannedWorkplaceName ? { plannedWorkplaceName: overrides.plannedWorkplaceName } : {}),
    ...(overrides.plannedWorkplaceRegNum ? { plannedWorkplaceRegNum: overrides.plannedWorkplaceRegNum } : {}),
    ...(overrides.plannedWorkplacePhone ? { plannedWorkplacePhone: overrides.plannedWorkplacePhone } : {}),
    ...(overrides.reentryDate ? { reentryDate: overrides.reentryDate } : {}),
  };

  // Merge warrantFormData
  const prevWarrant = task.warrantFormData || {};
  const nextDelegatedMatters = overrides.generalDelegatedMatterTitle
    ? [
        {
          title: String(overrides.generalDelegatedMatterTitle).trim(),
          quantity: String(overrides.generalDelegatedMatterQuantity || '1').trim() || '1',
          usage: String(overrides.generalDelegatedMatterUsage || '').trim(),
        },
      ]
    : prevWarrant.delegatedMatters;

  merged.warrantFormData = {
    ...prevWarrant,
    ...(overrides.delegateeName ? { delegateeName: overrides.delegateeName } : {}),
    ...(Array.isArray(overrides.immigrationMatters) && overrides.immigrationMatters.length > 0
      ? { immigrationMatters: overrides.immigrationMatters }
      : {}),
    ...(nextDelegatedMatters ? { delegatedMatters: nextDelegatedMatters } : {}),
  };

  // Merge contractFormData
  const prevContract = task.contractFormData || {};
  merged.contractFormData = {
    ...prevContract,
    ...(overrides.contractArticle1 ? { article1: overrides.contractArticle1 } : {}),
    ...(overrides.totalFee ? { amount: String(overrides.totalFee).replace(/[^\d]/g, '') } : {}),
    ...(overrides.delegateeName ? { eulRepresentative: overrides.delegateeName } : {}),
  };

  // Merge agencyConfirmationFormData
  const prevAgency = (task as any).agencyConfirmationFormData || {};
  merged.agencyConfirmationFormData = {
    ...prevAgency,
    ...(Array.isArray(overrides.agencyDelegatedTasks) && overrides.agencyDelegatedTasks.length > 0
      ? { delegatedTasks: overrides.agencyDelegatedTasks }
      : {}),
    ...(overrides.agencyOtherTaskDetail !== undefined
      ? { otherTaskDetail: overrides.agencyOtherTaskDetail }
      : {}),
  };

  // Merge residenceProvider
  const prevRp: Partial<ResidenceProvider> = task.residenceProvider || {};
  merged.residenceProvider = {
    ...prevRp,
    ...(overrides.providerName ? { name: overrides.providerName } : {}),
    ...(overrides.providerNationality ? { nationality: overrides.providerNationality } : {}),
    ...(overrides.providerRegistrationNumber
      ? { registrationNumber: overrides.providerRegistrationNumber }
      : {}),
    ...(overrides.providerContact ? { contact: overrides.providerContact } : {}),
    ...(overrides.providerDate ? { providerDate: overrides.providerDate } : {}),
    ...(overrides.providerRelationshipOther
      ? { relationshipOther: overrides.providerRelationshipOther }
      : {}),
    ...(overrides.providerOwnershipOther
      ? { ownershipTypeOther: overrides.providerOwnershipOther }
      : {}),
    ...(overrides.providerHousingOther
      ? { housingTypeOther: overrides.providerHousingOther }
      : {}),
  };

  // Merge custom admin field values
  const prevCustom = (task as any).batchCustomFieldValues || {};
  const nextCustom = { ...prevCustom };
  for (const [k, v] of Object.entries(overrides)) {
    if (k.startsWith('custom_field:')) {
      const realKey = k.slice('custom_field:'.length);
      if (v !== undefined && String(v).trim() !== '') {
        nextCustom[realKey] = String(v).trim();
      }
    }
  }
  merged.batchCustomFieldValues = nextCustom;

  return merged;
}

function resolveDefaultDelegateeName(
  task: Task,
  users: UserProfile[],
  profile?: UserProfile
): string {
  const assignedUser = users.find((u) => u.uid === task.assignedStaffId);
  return (
    (task.assignedStaffName || '').trim() ||
    (assignedUser?.displayName || '').trim() ||
    (task.warrantFormData?.delegateeName || '').trim() ||
    (task.contractFormData?.eulRepresentative || '').trim() ||
    (profile?.displayName || '').trim()
  );
}

function getFullAddress(task: Task): string {
  return [task.customerAddress, task.customerAddressDetail]
    .filter((v) => typeof v === 'string' && v.trim() !== '')
    .join(' ')
    .trim();
}

function inferAgencyDelegatedTasksFromTask(task: Task): {
  tasks: string[];
  otherDetail: string;
} {
  const saved = (task as any).agencyConfirmationFormData;
  if (saved && Array.isArray(saved.delegatedTasks) && saved.delegatedTasks.length > 0) {
    return {
      tasks: saved.delegatedTasks,
      otherDetail: saved.otherTaskDetail || '',
    };
  }
  const isOther = isOtherTaskContent(task.taskContent);
  const customOtherDetail = isOther ? (task.customTaskContent || '').trim() : '';
  if (isOther && customOtherDetail) {
    return { tasks: ['기타신고'], otherDetail: customOtherDetail };
  }
  const content = task.taskContent || '';
  if (!content) return { tasks: [], otherDetail: '' };

  const matched: string[] = [];
  if (content.includes('체류기간 연장')) matched.push('체류기간 연장허가');
  if (content.includes('체류자격 변경')) matched.push('체류자격 변경허가');
  if (content.includes('체류자격 부여')) matched.push('체류자격 부여');
  if (content.includes('체류자격 외 활동') || content.includes('자격외활동')) matched.push('자격외활동허가');
  if (content.includes('근무처')) matched.push('근무처변경허가');
  if (content.includes('재입국')) matched.push('재입국허가');
  if (content.includes('체류지 변경')) matched.push('체류지 변경신고');
  if (content.includes('등록사항 변경')) matched.push('등록사항 변경신고');
  if (content.includes('외국인 등록') || content.includes('거소신고')) matched.push('외국인등록(거소)');
  if (content.includes('재발급')) matched.push('등록증(영주증) 재발급');

  return { tasks: matched, otherDetail: '' };
}

function inferImmigrationMattersFromTask(task: Task): string[] {
  const saved = task.warrantFormData?.immigrationMatters;
  if (Array.isArray(saved) && saved.length > 0) return saved;
  return [];
}

/**
 * Builds the exact fieldValues record for any of the 6 canonical templates,
 * reusing the exact field mapping conventions of the 5 existing form modals.
 */
export function buildTemplateFieldValues(params: {
  templateKey: string;
  task: Task;
  customer?: Customer | null;
  users: UserProfile[];
  profile?: UserProfile;
  overrides?: BatchEnteredValues;
  customFont?: PDFFont;
  stampOwnerUid?: string;
}): Record<string, any> {
  const { templateKey, task, customer, users, profile, overrides, customFont, stampOwnerUid } =
    params;
  const eff = resolveEffectiveTaskState(task, customer, overrides);
  const today = new Date();
  const fullAddress = getFullAddress(eff);
  const formattedPhone = formatPhoneNumber(eff.customerContact || '');
  const stampOwnerName =
    stampOwnerUid && stampOwnerUid !== STAMP_NONE_VALUE
      ? resolveStampOwnerName({ ownerUid: stampOwnerUid, users, profile, task: eff })
      : '';
  const hasManualDelegateeOverride =
    overrides?.delegateeName !== undefined && String(overrides.delegateeName).trim() !== '';
  const delegateeName = hasManualDelegateeOverride
    ? String(overrides!.delegateeName).trim()
    : stampOwnerName || resolveDefaultDelegateeName(eff, users, profile);
  const customExtra: Record<string, any> = { ...(eff.batchCustomFieldValues || {}) };
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      if (k.startsWith('custom_field:')) {
        customExtra[k.slice('custom_field:'.length)] = v;
      }
    }
  }

  // Always expose base custom fields & common alias values safely (overridden by template-specific values below)
  const baseCommon: Record<string, any> = {
    ...customExtra,
    nameKor: eff.customerNameKor || '',
    postalCode: eff.customerPostalCode || '',
    visaType: eff.visaType || '',
    visaExpiryDate: eff.stayEndDate || '',
    stayEndDate: eff.stayEndDate || '',
  };

  // Non-canonical custom PDF templates: strict zero-hallucination mapping from real data + custom inputs
  if (!isCanonicalTemplateKey(templateKey)) {
    const fd = eff.applicationFormData || {};
    const birthParts = parseYmdParts(eff.customerBirthDate);
    const fullName = (eff.customerName || '').trim();
    let surname = '';
    let givenNames = '';
    if (eff.customerType === 'foreigner' && fullName.includes(' ')) {
      const parts = fullName.split(/\s+/);
      surname = parts[0] || '';
      givenNames = parts.slice(1).join(' ');
    } else if (fullName) {
      surname = fullName;
    }
    const staffUser =
      stampOwnerUid && stampOwnerUid !== STAMP_NONE_VALUE
        ? users.find((u) => u.uid === stampOwnerUid) || (profile?.uid === stampOwnerUid ? profile : undefined)
        : users.find((u) => u.uid === eff.assignedStaffId) || profile;
    const resolvedStaffName =
      stampOwnerUid === STAMP_NONE_VALUE
        ? ''
        : stampOwnerName || staffUser?.displayName || eff.assignedStaffName || '';
    const todayParts = formatTodayParts(today);
    const rawFee = eff.totalFee ? String(eff.totalFee).replace(/[^\d]/g, '') : '';
    const cfData: any = eff.contractFormData || {};
    const contractDateVal = String(
      customExtra.contractDate ||
        cfData.contractDate ||
        (cfData.contractYear && cfData.contractMonth && cfData.contractDay
          ? `${cfData.contractYear}-${String(cfData.contractMonth).padStart(2, '0')}-${String(cfData.contractDay).padStart(2, '0')}`
          : '')
    ).trim();

    return {
      ...baseCommon,
      // 고객 정보
      customerName: fullName,
      fullName,
      nameKor: eff.customerNameKor || '',
      surname,
      givenNames,
      birthDate: eff.customerBirthDate || '',
      birthYear: birthParts.year || '',
      birthMonth: birthParts.month || '',
      birthDay: birthParts.day || '',
      gender_male: eff.customerGender === 'male',
      gender_female: eff.customerGender === 'female',
      nationality: eff.nationality || '',
      registrationNumber: eff.registrationNumber || '',
      passportNumber: eff.passportNumber || eff.personalDetails?.passportNumber || '',
      passportIssueDate: eff.passportIssueDate || eff.personalDetails?.passportIssueDate || '',
      passportExpiryDate: eff.passportExpiryDate || eff.personalDetails?.passportExpiryDate || '',
      contact: formattedPhone,
      mobilePhoneNumber: formattedPhone,
      email: eff.customerEmail || '',
      postalCode: eff.customerPostalCode || '',
      address: fullAddress,
      homeCountryAddress: fd.homeCountryAddress || eff.homeCountryAddress || '',
      homeCountryPhone: fd.homeCountryPhoneNumber || eff.homeCountryPhoneNumber || '',
      visaType: eff.visaType || '',
      visaExpiryDate: eff.stayEndDate || '',
      job: eff.job || '',
      annualIncome:
        eff.annualIncome !== undefined && eff.annualIncome !== null && String(eff.annualIncome).trim() !== ''
          ? formatNumberKR(String(eff.annualIncome))
          : '',
      schoolName: eff.schoolName || fd.schoolName || '',
      currentWorkplace: eff.workplace || '',
      currentWorkplaceRegNum: fd.currentWorkplaceRegNum || eff.currentWorkplaceRegNum || '',
      currentWorkplacePhone: fd.currentWorkplacePhone || eff.currentWorkplacePhone || '',
      // 업무 정보
      taskContent: isOtherTaskContent(eff.taskContent)
        ? (eff.customTaskContent || '').trim()
        : (eff.taskContent || eff.type || '').trim(),
      targetVisaType: eff.targetVisaType || fd.targetVisaType || '',
      totalFee: rawFee ? formatNumberKR(rawFee) : '',
      contractDate: contractDateVal,
      stayEndDate: eff.stayEndDate || '',
      // 담당 행정사
      delegateeName: stampOwnerUid === STAMP_NONE_VALUE ? '' : delegateeName,
      staffName: resolvedStaffName,
      staffEmail: stampOwnerUid === STAMP_NONE_VALUE ? '' : (staffUser?.email || ''),
      staffPhone:
        stampOwnerUid === STAMP_NONE_VALUE
          ? ''
          : ((staffUser as any)?.phoneNumber || (staffUser as any)?.contact || ''),
      // 오늘 날짜
      ...todayParts,
    };
  }

  if (templateKey === 'integrated_application') {
    const fd = eff.applicationFormData || {};
    const dateObj = eff.createdAt ? new Date(eff.createdAt) : today;
    const validDateObj = isNaN(dateObj.getTime()) ? today : dateObj;
    const birthParts = parseYmdParts(eff.customerBirthDate);
    const birthYear = birthParts.year || fd.birthYear || '';
    const birthMonth = birthParts.month || fd.birthMonth || '';
    const birthDay = birthParts.day || fd.birthDay || '';

    let finalSurname = (eff.customerName || '').trim();
    let finalGivenNames = '';
    if (eff.customerType === 'foreigner' && finalSurname.includes(' ')) {
      const parts = finalSurname.split(' ');
      finalSurname = parts[0] || '';
      finalGivenNames = parts.slice(1).join(' ') || '';
    }
    const surname = finalSurname || fd.surname || '';
    const givenNames = finalGivenNames || (finalSurname ? '' : fd.givenNames || '');

    const applicationType = isOtherTaskContent(eff.taskContent)
      ? ''
      : eff.taskContent || fd.applicationType || '';
    const targetVisaType = (eff.targetVisaType || fd.targetVisaType || '')
      .replace(/[^A-Za-z0-9-]/g, '')
      .toUpperCase();
    const gender = eff.customerGender || fd.gender || '';
    const nationality = eff.nationality || fd.nationality || '';
    const alienRegistrationNumber = eff.registrationNumber || fd.alienRegistrationNumber || '';
    const passportNumber = eff.passportNumber || fd.passportNumber || '';
    const passportIssueDate = eff.passportIssueDate || fd.passportIssueDate || '';
    const passportExpiryDate = eff.passportExpiryDate || fd.passportExpiryDate || '';
    const address = fullAddress || fd.address || '';
    const mobilePhoneNumber = eff.customerContact || fd.mobilePhoneNumber || '';
    const phoneNumber = fd.phoneNumber || '';
    const homeCountryAddress = fd.homeCountryAddress || '';
    const homeCountryPhoneNumber = fd.homeCountryPhoneNumber || '';
    const annualIncome = eff.annualIncome || fd.annualIncome || '';
    const job = eff.job || fd.job || '';
    const email = eff.customerEmail || fd.email || '';
    const bankName = eff.bankName || fd.bankName || '';
    const accountNumber = eff.accountNumber || fd.accountNumber || '';
    const schoolStatus = eff.schoolStatus || fd.schoolStatus || 'none';
    const schoolName = eff.schoolName || fd.schoolName || '';
    const schoolPhoneNumber = eff.schoolPhoneNumber || fd.schoolPhoneNumber || '';
    const schoolType =
      eff.schoolType === 'accredited'
        ? '인가'
        : eff.schoolType === 'non-accredited'
          ? '비인가'
          : fd.schoolType || '';
    const currentWorkplaceName = eff.workplace || fd.currentWorkplaceName || '';
    const currentWorkplaceRegNum = fd.currentWorkplaceRegNum || '';
    const currentWorkplacePhone = fd.currentWorkplacePhone || '';
    const plannedWorkplaceName = fd.plannedWorkplaceName || '';
    const plannedWorkplaceRegNum = fd.plannedWorkplaceRegNum || '';
    const plannedWorkplacePhone = fd.plannedWorkplacePhone || '';
    const reentryDate = fd.reentryDate || fd.reentryPeriodStart || '';

    const applicationYear = fd.applicationYear || validDateObj.getFullYear().toString();
    const applicationMonth =
      fd.applicationMonth || (validDateObj.getMonth() + 1).toString().padStart(2, '0');
    const applicationDay =
      fd.applicationDay || validDateObj.getDate().toString().padStart(2, '0');

    const fieldValues: Record<string, any> = {
      ...baseCommon,
      surname,
      givenNames,
      birthYear,
      birthMonth,
      birthDay,
      appDate: `${applicationYear || '    '}. ${applicationMonth || '  '}. ${applicationDay || '  '}`,
      passportNumber,
      mobilePhoneNumber,
      phoneNumber,
      job,
      email,
    };

    if (gender === 'male') fieldValues.gender_male = true;
    if (gender === 'female') fieldValues.gender_female = true;

    if (nationality) {
      if (nationality.length > 4) {
        const lines: string[] = [];
        for (let i = 0; i < nationality.length; i += 4) {
          lines.push(nationality.substring(i, i + 4));
        }
        fieldValues.nationality_multiline = lines;
      } else {
        fieldValues.nationality = nationality;
      }
    }

    if (alienRegistrationNumber) {
      const digits = alienRegistrationNumber.replace(/\D/g, '');
      for (let i = 0; i < Math.min(digits.length, 13); i++) {
        fieldValues[`alienReg_${i}`] = digits[i];
      }
    }

    if (passportIssueDate) fieldValues.passportIssueDate = passportIssueDate.replace(/-/g, '.');
    if (passportExpiryDate) fieldValues.passportExpiryDate = passportExpiryDate.replace(/-/g, '.');

    if (address) {
      if (customFont) {
        try {
          const maxWidth = 420;
          const words = address.split(' ');
          let line1 = '';
          let line2 = '';
          for (const word of words) {
            if (!line2) {
              const testLine = line1 ? `${line1} ${word}` : word;
              if (customFont.widthOfTextAtSize(testLine, 10) <= maxWidth) {
                line1 = testLine;
              } else {
                line2 = word;
              }
            } else {
              line2 = line2 ? `${line2} ${word}` : word;
            }
          }
          if (line2) {
            fieldValues.address_multiline = [line1, line2];
          } else {
            fieldValues.address = line1;
          }
        } catch {
          fieldValues.address_fallback = address;
        }
      } else {
        fieldValues.address = address;
      }
    }

    if (homeCountryAddress) {
      if (customFont) {
        try {
          const maxWidth = customFont.widthOfTextAtSize(
            'Defence Road, Shahabpura, Sialkot, 51310',
            10
          );
          const words = homeCountryAddress.split(' ');
          let line1 = '';
          let line2 = '';
          for (const word of words) {
            if (!line2) {
              const testLine = line1 ? `${line1} ${word}` : word;
              if (customFont.widthOfTextAtSize(testLine, 10) <= maxWidth) {
                line1 = testLine;
              } else {
                line2 = word;
              }
            } else {
              line2 = line2 ? `${line2} ${word}` : word;
            }
          }
          if (line2) {
            fieldValues.homeCountryAddress_multiline = [line1, line2];
          } else {
            fieldValues.homeCountryAddress = line1;
          }
        } catch {
          fieldValues.homeCountryAddress_fallback = homeCountryAddress;
        }
      } else {
        fieldValues.homeCountryAddress = homeCountryAddress;
      }
    }

    if (homeCountryPhoneNumber) {
      const parts = homeCountryPhoneNumber.split('-');
      if (parts.length >= 3) {
        fieldValues.homeCountryPhone_multiline = [
          parts.slice(0, 2).join('-') + '-',
          parts.slice(2).join('-'),
        ];
      } else {
        fieldValues.homeCountryPhone = homeCountryPhoneNumber;
      }
    }

    if (annualIncome) {
      const digits = String(annualIncome).replace(/[^\d]/g, '');
      if (digits) fieldValues.annualIncome = Number(digits).toLocaleString();
    }

    if (reentryDate) fieldValues.reentryDate = reentryDate.replace(/-/g, '.');

    if (bankName || accountNumber) {
      const bankPart = bankName ? `(${bankName})` : '';
      fieldValues.bankAccountStr = `${bankPart} ${accountNumber}`.trim();
    }

    if (surname || givenNames) {
      const fullName = `${surname} ${givenNames}`.trim();
      fieldValues.fullName = fullName;
      fieldValues.adminFullName = fullName;
      fieldValues.adminSurname = surname;
      fieldValues.adminGivenNames = givenNames;
    }

    if (schoolStatus && schoolStatus !== 'none') {
      if (schoolStatus === 'preschool') fieldValues.preschool = true;
      if (schoolStatus === 'elementary') fieldValues.elementary = true;
      if (schoolStatus === 'middle') fieldValues.middle = true;
      if (schoolStatus === 'high') fieldValues.high = true;
    }

    if (schoolType) {
      if (schoolType === '인가') fieldValues.schoolType_in = true;
      if (schoolType === '비인가') fieldValues.schoolType_out = true;
    }

    if (schoolName) {
      const trimmed = schoolName.trim();
      if (trimmed.length >= 6 && /(초등학교|중학교|고등학교|학교)$/.test(trimmed)) {
        const match = trimmed.match(/(.*?)\s*(초등학교|중학교|고등학교|학교)$/);
        if (match && match[1]) {
          fieldValues.schoolName_l1 = match[1];
          fieldValues.schoolName_l2 = match[2];
        } else {
          fieldValues.schoolName_1line = trimmed;
        }
      } else {
        fieldValues.schoolName_1line = trimmed;
      }
    }

    if (schoolPhoneNumber) {
      const phone = schoolPhoneNumber.trim();
      const hyphens = phone.match(/-/g);
      if (hyphens && hyphens.length >= 2) {
        const idx = phone.indexOf('-');
        fieldValues.schoolPhone_l1 = phone.substring(0, idx + 1);
        fieldValues.schoolPhone_l2 = phone.substring(idx + 1);
      } else {
        fieldValues.schoolPhone_1line = phone;
      }
    }

    const wrapName = (name: string) =>
      name.length > 7
        ? { l1: name.substring(0, 7), l2: name.substring(7) }
        : { line1: name };
    const wrapReg = (regNum: string) => {
      const parts = regNum.split('-');
      return parts.length >= 3
        ? { l1: `${parts[0]}-${parts[1]}-`, l2: parts.slice(2).join('-') }
        : { line1: regNum };
    };
    const wrapPhone = (phone: string) => {
      const hyphens = phone.match(/-/g);
      if (hyphens && hyphens.length >= 2) {
        const idx = phone.indexOf('-');
        return { l1: phone.substring(0, idx + 1), l2: phone.substring(idx + 1) };
      }
      return { line1: phone };
    };

    if (currentWorkplaceName) {
      const r = wrapName(currentWorkplaceName);
      if (r.l1) {
        fieldValues.currentWorkplaceName_l1 = r.l1;
        fieldValues.currentWorkplaceName_l2 = r.l2;
      } else {
        fieldValues.currentWorkplaceName_1line = r.line1;
      }
    }
    if (currentWorkplaceRegNum) {
      const r = wrapReg(currentWorkplaceRegNum);
      if (r.l1) {
        fieldValues.currentWorkplaceRegNum_l1 = r.l1;
        fieldValues.currentWorkplaceRegNum_l2 = r.l2;
      } else {
        fieldValues.currentWorkplaceRegNum_1line = r.line1;
      }
    }
    if (currentWorkplacePhone) {
      const r = wrapPhone(currentWorkplacePhone);
      if (r.l1) {
        fieldValues.currentWorkplacePhone_l1 = r.l1;
        fieldValues.currentWorkplacePhone_l2 = r.l2;
      } else {
        fieldValues.currentWorkplacePhone_1line = r.line1;
      }
    }

    if (plannedWorkplaceName) {
      const r = wrapName(plannedWorkplaceName);
      if (r.l1) {
        fieldValues.plannedWorkplaceName_l1 = r.l1;
        fieldValues.plannedWorkplaceName_l2 = r.l2;
      } else {
        fieldValues.plannedWorkplaceName_1line = r.line1;
      }
    }
    if (plannedWorkplaceRegNum) {
      const r = wrapReg(plannedWorkplaceRegNum);
      if (r.l1) {
        fieldValues.plannedWorkplaceRegNum_l1 = r.l1;
        fieldValues.plannedWorkplaceRegNum_l2 = r.l2;
      } else {
        fieldValues.plannedWorkplaceRegNum_1line = r.line1;
      }
    }
    if (plannedWorkplacePhone) {
      const r = wrapPhone(plannedWorkplacePhone);
      if (r.l1) {
        fieldValues.plannedWorkplacePhone_l1 = r.l1;
        fieldValues.plannedWorkplacePhone_l2 = r.l2;
      } else {
        fieldValues.plannedWorkplacePhone_1line = r.line1;
      }
    }

    if (applicationType && !isOtherTaskContent(applicationType)) {
      if (applicationType.includes('외국인 등록')) fieldValues.appType_1 = true;
      else if (applicationType.includes('등록증 재발급')) fieldValues.appType_2 = true;
      else if (applicationType.includes('체류기간 연장')) fieldValues.appType_3 = true;
      else if (applicationType.includes('체류자격 변경')) {
        fieldValues.appType_4 = true;
        fieldValues.targetVisaType_4_1 = targetVisaType;
        fieldValues.targetVisaType_4_2 = targetVisaType;
      } else if (applicationType.includes('체류자격 부여')) {
        fieldValues.appType_5 = true;
        fieldValues.targetVisaType_5_1 = targetVisaType;
        fieldValues.targetVisaType_5_2 = targetVisaType;
      } else if (applicationType.includes('체류자격 외 활동허가')) {
        fieldValues.appType_6 = true;
        fieldValues.targetVisaType_6_1 = targetVisaType;
        fieldValues.targetVisaType_6_2 = targetVisaType;
      } else if (
        applicationType.includes('근무처') &&
        (applicationType.includes('변경') || applicationType.includes('추가'))
      ) {
        fieldValues.appType_7 = true;
      } else if (applicationType.includes('재입국')) {
        fieldValues.appType_8 = true;
      } else if (applicationType.includes('체류지 변경')) {
        fieldValues.appType_9 = true;
      } else if (applicationType.includes('등록사항 변경')) {
        fieldValues.appType_10 = true;
      }
    }

    return fieldValues;
  }

  if (templateKey === 'warrant_immigration') {
    const wf = eff.warrantFormData || {};
    const delegatorName = eff.customerName || wf.delegatorName || '';
    const alienRegNumber =
      eff.registrationNumber || eff.passportNumber || wf.alienRegNumber || '';
    const delegatorPhone = formattedPhone || formatPhoneNumber(wf.delegatorPhone || '');
    const delegatorAddress = fullAddress || wf.delegatorAddress || '';
    const delegateeBirthYear = wf.delegateeBirthYear || '1996';
    const delegateeBirthMonth = wf.delegateeBirthMonth || '05';
    const delegateeBirthDay = wf.delegateeBirthDay || '07';
    const delegateeAddress =
      wf.delegateeAddress ||
      '경기도 시흥시 능곡번영길 30, 센텀시티 7층 710-05호 백야 행정사사무소';
    const delegateePhone = wf.delegateePhone || '010-8224-8940';
    const relationToDelegator = wf.relationToDelegator || '행정사';
    const immigrationMatters = inferImmigrationMattersFromTask(eff);

    let warrantDate = today;
    if (wf.warrantDate) {
      const candidate =
        typeof wf.warrantDate?.toDate === 'function'
          ? wf.warrantDate.toDate()
          : new Date(wf.warrantDate);
      if (!isNaN(candidate.getTime())) warrantDate = candidate;
    }

    const fieldValues: Record<string, any> = {
      ...baseCommon,
      imm_warrantYear: warrantDate.getFullYear().toString(),
      imm_warrantMonth: (warrantDate.getMonth() + 1).toString().padStart(2, '0'),
      imm_warrantDay: warrantDate.getDate().toString().padStart(2, '0'),
      imm_delegateeBirthDate: `${delegateeBirthYear}.${delegateeBirthMonth}.${delegateeBirthDay}`,
      imm_delegateePhone: delegateePhone,
      imm_delegateeAddress: delegateeAddress,
      imm_relationToDelegator: relationToDelegator,
    };

    if (delegatorName) {
      fieldValues.imm_delegatorName1 = delegatorName;
      fieldValues.imm_delegatorName2 = delegatorName;
      fieldValues.imm_delegatorName_bottom = delegatorName;
    }
    if (alienRegNumber) fieldValues.imm_alienRegNumber = alienRegNumber;
    if (delegatorPhone) fieldValues.imm_delegatorPhone = delegatorPhone;
    if (delegatorAddress) fieldValues.imm_delegatorAddress = delegatorAddress;
    if (delegateeName) {
      fieldValues.imm_delegateeName1 = delegateeName;
      fieldValues.imm_delegateeName2 = delegateeName;
    }
    if (immigrationMatters.length > 0) {
      fieldValues.imm_immigrationMatters = immigrationMatters.map((m) => `[ V ] ${m}`);
    }

    return fieldValues;
  }

  if (templateKey === 'warrant_general') {
    const wf = eff.warrantFormData || {};
    const delegatorName = eff.customerName || wf.delegatorName || '';
    const birth = parseYmdParts(eff.customerBirthDate);
    const delegatorBirthYear = birth.year || wf.delegatorBirthYear || '';
    const delegatorBirthMonth = birth.month || wf.delegatorBirthMonth || '';
    const delegatorBirthDay = birth.day || wf.delegatorBirthDay || '';
    const delegatorAddress = fullAddress || wf.delegatorAddress || '';
    const delegatorPhone = formattedPhone || formatPhoneNumber(wf.delegatorPhone || '');
    const delegateeBirthYear = wf.delegateeBirthYear || '1996';
    const delegateeBirthMonth = wf.delegateeBirthMonth || '05';
    const delegateeBirthDay = wf.delegateeBirthDay || '07';
    const delegateeAddress =
      wf.delegateeAddress ||
      '경기도 시흥시 능곡번영길 30, 센텀시티 7층 710-05호 백야 행정사사무소';
    const delegateePhone = wf.delegateePhone || '010-8224-8940';
    const relationToDelegator = wf.relationToDelegator || '행정사';
    const warrantYear = wf.warrantYear || today.getFullYear().toString();
    const warrantMonth =
      wf.warrantMonth || (today.getMonth() + 1).toString().padStart(2, '0');
    const warrantDay = wf.warrantDay || today.getDate().toString().padStart(2, '0');

    const rawMatters = Array.isArray(wf.delegatedMatters)
      ? wf.delegatedMatters
      : typeof wf.delegatedMatters === 'string' && wf.delegatedMatters.trim()
        ? [{ title: wf.delegatedMatters.trim(), quantity: '1', usage: '' }]
        : [];
    const validMatters = rawMatters.filter(
      (m: any) => m && typeof m.title === 'string' && m.title.trim() !== ''
    );

    const fieldValues: Record<string, any> = {
      ...baseCommon,
      std_delegateeBirthDate: `${delegateeBirthYear}. ${delegateeBirthMonth}. ${delegateeBirthDay}.`,
      std_relationToDelegator: relationToDelegator,
      std_delegateePhone: delegateePhone,
      std_warrantYear: warrantYear,
      std_warrantMonth: warrantMonth,
      std_warrantDay: warrantDay,
    };

    if (delegatorName) {
      fieldValues.std_delegatorName = delegatorName;
      fieldValues.std_delegatorName_bottom = delegatorName;
    }
    if (delegatorBirthYear) {
      fieldValues.std_delegatorBirthDate = `${delegatorBirthYear || '    '}. ${delegatorBirthMonth || '  '}. ${delegatorBirthDay || '  '}.`;
    }
    if (delegatorAddress) {
      const words = delegatorAddress.split(' ');
      let firstLine = '';
      let secondLine = '';
      for (const word of words) {
        if (!secondLine && (firstLine === '' || firstLine.length + 1 + word.length <= 22)) {
          firstLine += (firstLine ? ' ' : '') + word;
        } else {
          secondLine += (secondLine ? ' ' : '') + word;
        }
      }
      if (secondLine) {
        fieldValues.std_delegatorAddress_multi = [firstLine, secondLine];
      } else {
        fieldValues.std_delegatorAddress_single = firstLine;
      }
    }
    if (delegatorPhone) fieldValues.std_delegatorPhone = delegatorPhone;
    if (delegateeName) fieldValues.std_delegateeName = delegateeName;
    if (delegateeAddress) {
      const words = delegateeAddress.split(' ');
      let firstLine = '';
      let secondLine = '';
      for (const word of words) {
        if (!secondLine && (firstLine === '' || firstLine.length + 1 + word.length <= 46)) {
          firstLine += (firstLine ? ' ' : '') + word;
        } else {
          secondLine += (secondLine ? ' ' : '') + word;
        }
      }
      if (secondLine) {
        fieldValues.std_delegateeAddress_multi = [firstLine, secondLine];
      } else {
        fieldValues.std_delegateeAddress_single = firstLine;
      }
    }
    if (validMatters.length > 0) {
      fieldValues.std_delegatedMatters = validMatters.map((m: any, idx: number) => ({
        index: `${idx + 1}.`,
        title: m.title || '',
        quantity: m.quantity ? `${m.quantity} 통` : '',
        usage: m.usage || '',
      }));
    }

    return fieldValues;
  }

  if (templateKey === 'agency_confirmation') {
    const { tasks: delegatedTasks, otherDetail } = inferAgencyDelegatedTasksFromTask(eff);
    const tasksStr =
      delegatedTasks.join(', ') +
      (delegatedTasks.includes('기타신고') && otherDetail ? ` (${otherDetail})` : '');

    const visaStatus =
      eff.taskContent?.includes('체류자격 부여') || eff.taskContent?.includes('체류자격 변경')
        ? eff.targetVisaType || eff.visaType || ''
        : eff.visaType || '';

    return {
      ...baseCommon,
      foreignerName: eff.customerName || '',
      foreignerBirthDate: eff.customerBirthDate || '',
      foreignerPassportNo: eff.passportNumber || eff.personalDetails?.passportNumber || '',
      foreignerAlienRegNo:
        eff.registrationNumber || eff.personalDetails?.alienRegistrationNumber || '',
      foreignerPhone: formattedPhone,
      foreignerVisaStatus: visaStatus,
      tasksStr,
    };
  }

  if (templateKey === 'delegation_contract') {
    const cf: Record<string, any> = eff.contractFormData || {};
    const contractDate = eff.contractDate ? new Date(eff.contractDate) : today;
    const validContractDate = isNaN(contractDate.getTime()) ? today : contractDate;

    const gapName = eff.customerName || cf.gapName || '';
    const gapRepresentative = cf.gapRepresentative || '';
    const gapAddress = fullAddress || cf.gapAddress || '';
    const eulName = cf.eulName || '백야 행정사사무소';
    const eulRepresentative = delegateeName || cf.eulRepresentative || '';
    const eulAddress = cf.eulAddress || '경기도 시흥시 능곡번영길 30, 7층 710-05호';

    const resolvedArticle1 = isOtherTaskContent(eff.taskContent)
      ? (eff.customTaskContent || cf.article1 || '').trim()
      : (eff.taskContent || eff.type || cf.article1 || '').trim();
    const article1 = overrides?.contractArticle1
      ? String(overrides.contractArticle1).trim()
      : resolvedArticle1;

    const rawAmount = eff.totalFee
      ? String(eff.totalFee)
      : cf.amount
        ? String(cf.amount)
        : '';
    const cleanAmount = rawAmount.replace(/[^\d]/g, '');
    const amountNum = Number(cleanAmount);
    const hasAmount = cleanAmount !== '' && !isNaN(amountNum) && amountNum > 0;
    const amountStr = hasAmount
      ? `금 ${numberToKorean(cleanAmount)} (₩${formatNumberKR(cleanAmount)}) (부가가치세 별도)`
      : '';

    const payYear = cf.payYear || validContractDate.getFullYear().toString();
    const payMonth =
      cf.payMonth || (validContractDate.getMonth() + 1).toString().padStart(2, '0');
    const payDay = cf.payDay || validContractDate.getDate().toString().padStart(2, '0');
    const payDateStr = `${payYear}년 ${payMonth}월 ${payDay}일`;

    const contractYear = cf.contractYear || validContractDate.getFullYear().toString();
    const contractMonth =
      cf.contractMonth || (validContractDate.getMonth() + 1).toString().padStart(2, '0');
    const contractDay =
      cf.contractDay || validContractDate.getDate().toString().padStart(2, '0');

    const article14 = Array.isArray(cf.article14) ? cf.article14 : [];

    return {
      ...baseCommon,
      gapRepresentative_erase1: !!gapRepresentative,
      gapRepresentative: gapRepresentative ? `(대표: ${gapRepresentative})` : '',
      gapName_withRep: gapRepresentative ? gapName : '',

      gapName_erase1_noRep: !gapRepresentative && !!gapName,
      gapName_erase2_noRep: !gapRepresentative && !!gapName,
      gapName_noRep: !gapRepresentative ? gapName : '',

      eulRepresentative,
      article1,
      amountStr,
      payDateStr,
      article14: article14.length > 0 ? article14 : '',

      contractYear,
      contractMonth,
      contractDay,

      gapName_sign_withRep: gapRepresentative ? gapName : '',
      gapRepresentative_sign: gapRepresentative || '',

      gapName_erase_sign_noRep: !gapRepresentative && !!gapName,
      gapName_sign_noRep: !gapRepresentative ? gapName : '',

      gapAddress,

      eulName_sign_withRep: eulRepresentative ? eulName : '',
      eulRepresentative_sign: eulRepresentative || '',

      eulName_erase_sign_noRep: !eulRepresentative && !!eulName,
      eulName_sign_noRep: !eulRepresentative ? eulName : '',

      eulAddress,
    };
  }

  // residence_provider
  const rp: Partial<ResidenceProvider> = eff.residenceProvider || {};
  const foreignerName = eff.customerName || rp.foreignerName || '';
  const foreignerRegistrationNumber =
    eff.registrationNumber || rp.foreignerRegistrationNumber || '';
  const providerName = rp.name || '';
  const providerNationality = rp.nationality || '';
  const providerContact = rp.contact ? formatPhoneNumber(rp.contact) : '';
  const providerRegNum = rp.registrationNumber || '';
  const providerGender = rp.gender || 'male';
  const relationship = rp.relationship || 'relative';
  const ownershipType = rp.ownershipType || 'self';
  const housingType = rp.housingType || 'house';
  const providerDate = rp.providerDate || '';

  let relationshipText = '';
  if (relationship === 'relative') relationshipText = '친척';
  else if (relationship === 'employer') relationshipText = '고용주';
  else if (relationship === 'other') relationshipText = rp.relationshipOther || '';

  const pDateParts = providerDate ? providerDate.split('-') : [];

  return {
    ...baseCommon,
    foreignerName,
    foreignerRegistrationNumber,
    name: providerName,
    nationality: providerNationality,
    contact: providerContact,
    registrationNumber: providerRegNum,

    gender_male: providerGender === 'male',
    gender_female: providerGender === 'female',

    relationshipText,

    ownershipType_self: ownershipType === 'self',
    ownershipType_rent: ownershipType === 'rent',
    ownershipType_other: ownershipType === 'other',
    ownershipTypeOtherText: ownershipType === 'other' ? rp.ownershipTypeOther || '' : '',

    housingType_house: housingType === 'house',
    housingType_dormitory: housingType === 'dormitory',
    housingType_lodging: housingType === 'lodging',
    housingType_other: housingType === 'other',
    housingTypeOtherText: housingType === 'other' ? rp.housingTypeOther || '' : '',

    pDate_year: pDateParts.length === 3 ? pDateParts[0] : '',
    pDate_month: pDateParts.length === 3 ? pDateParts[1] : '',
    pDate_day: pDateParts.length === 3 ? pDateParts[2] : '',

    bDate_year: pDateParts.length === 3 ? pDateParts[0] : '',
    bDate_month: pDateParts.length === 3 ? pDateParts[1] : '',
    bDate_day: pDateParts.length === 3 ? pDateParts[2] : '',

    signature_name: providerName,
    confirmation_name: providerName,
  };
}

function isValueEmpty(val: any): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === 'string') return val.trim() === '';
  if (Array.isArray(val)) return val.length === 0 || val.every((item) => isValueEmpty(item));
  if (typeof val === 'boolean') return !val;
  return false;
}

/**
 * Maps a single coordinate mapping field in a given template to its canonical logical field key,
 * or returns null when the mapping field is decorative/erase/signature/conditionally inactive.
 */
function resolveLogicalFieldForMapping(
  templateKey: string,
  mapping: PdfFieldMapping,
  effTask: Task & { [key: string]: any }
): BatchLogicalFieldDef | null {
  if (!mapping.enabled) return null;
  if (mapping.type === 'erase' || mapping.type === 'image' || mapping.type === 'IMAGE') {
    return null;
  }

  const rawKey = (mapping.bindingKey || mapping.fieldKey || mapping.id || '').trim();
  if (!rawKey) return null;
  if (rawKey === 'customerSignature' || rawKey === 'assigneeStamp') return null;

  // For non-canonical templates, always auto-fill date/staff fields silently and map custom direct-input/check fields clearly
  if (!isCanonicalTemplateKey(templateKey)) {
    if (
      rawKey === 'todayDate' ||
      rawKey === 'todayDateDot' ||
      rawKey === 'todayYear' ||
      rawKey === 'todayMonth' ||
      rawKey === 'todayDay' ||
      rawKey === 'staffName' ||
      rawKey === 'staffEmail' ||
      rawKey === 'staffPhone'
    ) {
      return null;
    }
    if (rawKey === 'delegateeName') return LOGICAL_FIELD_DEFS.delegateeName;
    if (rawKey === 'gender_male' || rawKey === 'gender_female') return LOGICAL_FIELD_DEFS.customerGender;
    if (rawKey === 'birthYear' || rawKey === 'birthMonth' || rawKey === 'birthDay' || rawKey === 'birthDate') {
      return LOGICAL_FIELD_DEFS.customerBirthDate;
    }
    if (rawKey === 'surname' || rawKey === 'givenNames' || rawKey === 'fullName' || rawKey === 'customerName') {
      return LOGICAL_FIELD_DEFS.customerName;
    }
    if (rawKey === 'nameKor') return LOGICAL_FIELD_DEFS.customerNameKor;
    if (rawKey === 'homeCountryPhone') return LOGICAL_FIELD_DEFS.homeCountryPhoneNumber;
    if (rawKey === 'currentWorkplace') return LOGICAL_FIELD_DEFS.workplace;
    if (rawKey === 'taskContent') return LOGICAL_FIELD_DEFS.applicationType;
    if (rawKey === 'totalFee') return LOGICAL_FIELD_DEFS.totalFee;
    if (rawKey === 'passportIssueDate') return LOGICAL_FIELD_DEFS.passportIssueDate;
    if (rawKey === 'passportExpiryDate') return LOGICAL_FIELD_DEFS.passportExpiryDate;
    if (rawKey === 'homeCountryAddress') return LOGICAL_FIELD_DEFS.homeCountryAddress;
    if (rawKey === 'currentWorkplaceRegNum') return LOGICAL_FIELD_DEFS.currentWorkplaceRegNum;
    if (rawKey === 'currentWorkplacePhone') return LOGICAL_FIELD_DEFS.currentWorkplacePhone;
    if (rawKey === 'schoolName') return LOGICAL_FIELD_DEFS.schoolName;
    if (rawKey === 'job') return LOGICAL_FIELD_DEFS.job;
    if (rawKey === 'annualIncome') return LOGICAL_FIELD_DEFS.annualIncome;
    if (rawKey === 'targetVisaType') return LOGICAL_FIELD_DEFS.targetVisaType;
    if (rawKey === 'contractDate') {
      return {
        key: 'custom_field:contractDate',
        label: '계약일',
        placeholder: 'YYYY-MM-DD',
        inputType: 'date',
        section: 'document',
        isCustomField: true,
      };
    }
    if (isCustomInputBindingKey(rawKey) || mapping.isCustomInput) {
      const isCheck = isCustomCheckBindingKey(rawKey) || mapping.type === 'check';
      const label = mapping.labelKo || (isCheck ? '체크 표시' : '직접 입력 항목');
      return {
        key: `custom_field:${rawKey}`,
        label,
        placeholder: isCheck ? undefined : `${label} 입력`,
        inputType: isCheck ? 'checkbox' : 'text',
        section: 'document',
        isCustomField: true,
      };
    }
  }

  if (templateKey === 'integrated_application') {
    const fd = effTask.applicationFormData || {};
    const appType = isOtherTaskContent(effTask.taskContent)
      ? ''
      : effTask.taskContent || fd.applicationType || '';
    const needsTargetVisa =
      appType.includes('체류자격 변경') ||
      appType.includes('체류자격 부여') ||
      appType.includes('체류자격 외 활동허가');
    const needsReentry = appType.includes('재입국');
    const schoolStatus = effTask.schoolStatus || fd.schoolStatus || 'none';
    const isEnrolled = schoolStatus && schoolStatus !== 'none';

    if (
      ['surname', 'givenNames', 'fullName', 'adminFullName', 'adminSurname', 'adminGivenNames'].includes(
        rawKey
      )
    ) {
      return LOGICAL_FIELD_DEFS.customerName;
    }
    if (['birthYear', 'birthMonth', 'birthDay'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.customerBirthDate;
    }
    if (rawKey === 'appDate') return null; // always auto-filled
    if (['gender_male', 'gender_female'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.customerGender;
    }
    if (['nationality', 'nationality_multiline'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.nationality;
    }
    if (/^alienReg_\d+$/.test(rawKey)) {
      return LOGICAL_FIELD_DEFS.registrationNumber;
    }
    if (rawKey === 'passportNumber') return LOGICAL_FIELD_DEFS.passportNumber;
    if (rawKey === 'passportIssueDate') return LOGICAL_FIELD_DEFS.passportIssueDate;
    if (rawKey === 'passportExpiryDate') return LOGICAL_FIELD_DEFS.passportExpiryDate;
    if (['address', 'address_multiline', 'address_fallback'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.customerAddress;
    }
    if (rawKey === 'mobilePhoneNumber') return LOGICAL_FIELD_DEFS.customerContact;
    if (rawKey === 'phoneNumber') return LOGICAL_FIELD_DEFS.phoneNumber;
    if (['homeCountryAddress', 'homeCountryAddress_multiline', 'homeCountryAddress_fallback'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.homeCountryAddress;
    }
    if (['homeCountryPhone', 'homeCountryPhone_multiline'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.homeCountryPhoneNumber;
    }
    if (rawKey === 'annualIncome') return LOGICAL_FIELD_DEFS.annualIncome;
    if (rawKey === 'job') return LOGICAL_FIELD_DEFS.job;
    if (rawKey === 'reentryDate') {
      return needsReentry ? LOGICAL_FIELD_DEFS.reentryDate : null;
    }
    if (rawKey === 'email') return LOGICAL_FIELD_DEFS.customerEmail;
    if (rawKey === 'bankAccountStr') {
      // Handled specially below so we can ask bankName/accountNumber cleanly
      return LOGICAL_FIELD_DEFS.bankName;
    }
    if (['preschool', 'elementary', 'middle', 'high', 'schoolType_in', 'schoolType_out'].includes(rawKey)) {
      return null;
    }
    if (['schoolName_1line', 'schoolName_l1', 'schoolName_l2'].includes(rawKey)) {
      return isEnrolled ? LOGICAL_FIELD_DEFS.schoolName : null;
    }
    if (['schoolPhone_1line', 'schoolPhone_l1', 'schoolPhone_l2'].includes(rawKey)) {
      return isEnrolled ? LOGICAL_FIELD_DEFS.schoolPhoneNumber : null;
    }
    if (['currentWorkplaceName_1line', 'currentWorkplaceName_l1', 'currentWorkplaceName_l2'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.workplace;
    }
    if (['currentWorkplaceRegNum_1line', 'currentWorkplaceRegNum_l1', 'currentWorkplaceRegNum_l2'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.currentWorkplaceRegNum;
    }
    if (['currentWorkplacePhone_1line', 'currentWorkplacePhone_l1', 'currentWorkplacePhone_l2'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.currentWorkplacePhone;
    }
    if (['plannedWorkplaceName_1line', 'plannedWorkplaceName_l1', 'plannedWorkplaceName_l2'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.plannedWorkplaceName;
    }
    if (['plannedWorkplaceRegNum_1line', 'plannedWorkplaceRegNum_l1', 'plannedWorkplaceRegNum_l2'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.plannedWorkplaceRegNum;
    }
    if (['plannedWorkplacePhone_1line', 'plannedWorkplacePhone_l1', 'plannedWorkplacePhone_l2'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.plannedWorkplacePhone;
    }
    if (/^appType_\d+$/.test(rawKey)) {
      return LOGICAL_FIELD_DEFS.applicationType;
    }
    if (/^targetVisaType_\d+_\d+$/.test(rawKey)) {
      return needsTargetVisa ? LOGICAL_FIELD_DEFS.targetVisaType : null;
    }
  }

  if (templateKey === 'warrant_immigration') {
    if (['imm_delegatorName1', 'imm_delegatorName2', 'imm_delegatorName_bottom'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.customerName;
    }
    if (rawKey === 'imm_alienRegNumber') return LOGICAL_FIELD_DEFS.registrationNumber;
    if (rawKey === 'imm_delegatorPhone') return LOGICAL_FIELD_DEFS.customerContact;
    if (rawKey === 'imm_delegatorAddress') return LOGICAL_FIELD_DEFS.customerAddress;
    if (['imm_delegateeName1', 'imm_delegateeName2'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.delegateeName;
    }
    if (
      [
        'imm_delegateeBirthDate',
        'imm_delegateePhone',
        'imm_delegateeAddress',
        'imm_relationToDelegator',
        'imm_warrantYear',
        'imm_warrantMonth',
        'imm_warrantDay',
      ].includes(rawKey)
    ) {
      return null; // always auto-filled
    }
    if (rawKey === 'imm_immigrationMatters') return LOGICAL_FIELD_DEFS.immigrationMatters;
  }

  if (templateKey === 'warrant_general') {
    if (['std_delegatorName', 'std_delegatorName_bottom'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.customerName;
    }
    if (rawKey === 'std_delegatorBirthDate') return LOGICAL_FIELD_DEFS.customerBirthDate;
    if (['std_delegatorAddress_single', 'std_delegatorAddress_multi'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.customerAddress;
    }
    if (rawKey === 'std_delegatorPhone') return LOGICAL_FIELD_DEFS.customerContact;
    if (rawKey === 'std_delegateeName') return LOGICAL_FIELD_DEFS.delegateeName;
    if (
      [
        'std_delegateeBirthDate',
        'std_relationToDelegator',
        'std_delegateeAddress_single',
        'std_delegateeAddress_multi',
        'std_delegateePhone',
        'std_warrantYear',
        'std_warrantMonth',
        'std_warrantDay',
      ].includes(rawKey)
    ) {
      return null; // always auto-filled
    }
    if (rawKey === 'std_delegatedMatters') return LOGICAL_FIELD_DEFS.generalDelegatedMatterTitle;
  }

  if (templateKey === 'agency_confirmation') {
    if (rawKey === 'foreignerName') return LOGICAL_FIELD_DEFS.customerName;
    if (rawKey === 'foreignerBirthDate') return LOGICAL_FIELD_DEFS.customerBirthDate;
    if (rawKey === 'foreignerPassportNo') return LOGICAL_FIELD_DEFS.passportNumber;
    if (rawKey === 'foreignerAlienRegNo') return LOGICAL_FIELD_DEFS.registrationNumber;
    if (rawKey === 'foreignerPhone') return LOGICAL_FIELD_DEFS.customerContact;
    if (rawKey === 'foreignerVisaStatus') return LOGICAL_FIELD_DEFS.visaType;
    if (rawKey === 'tasksStr') return LOGICAL_FIELD_DEFS.agencyDelegatedTasks;
  }

  if (templateKey === 'delegation_contract') {
    if (
      ['gapName_withRep', 'gapName_noRep', 'gapName_sign_withRep', 'gapName_sign_noRep'].includes(
        rawKey
      )
    ) {
      return LOGICAL_FIELD_DEFS.customerName;
    }
    if (['gapRepresentative', 'gapRepresentative_sign', 'article14'].includes(rawKey)) {
      return null; // optional corporate rep / optional special clauses
    }
    if (rawKey === 'gapAddress') return LOGICAL_FIELD_DEFS.customerAddress;
    if (['eulRepresentative', 'eulRepresentative_sign'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.delegateeName;
    }
    if (
      [
        'eulName_sign_withRep',
        'eulName_sign_noRep',
        'eulAddress',
        'payDateStr',
        'contractYear',
        'contractMonth',
        'contractDay',
      ].includes(rawKey)
    ) {
      return null; // always auto-filled
    }
    if (rawKey === 'article1') return LOGICAL_FIELD_DEFS.contractArticle1;
    if (rawKey === 'amountStr') return LOGICAL_FIELD_DEFS.totalFee;
  }

  if (templateKey === 'residence_provider') {
    const rp: Record<string, any> = effTask.residenceProvider || {};
    if (rawKey === 'foreignerName') return LOGICAL_FIELD_DEFS.customerName;
    if (rawKey === 'foreignerRegistrationNumber') return LOGICAL_FIELD_DEFS.registrationNumber;
    if (['name', 'signature_name', 'confirmation_name'].includes(rawKey)) {
      return LOGICAL_FIELD_DEFS.providerName;
    }
    if (rawKey === 'nationality') return LOGICAL_FIELD_DEFS.providerNationality;
    if (rawKey === 'contact') return LOGICAL_FIELD_DEFS.providerContact;
    if (rawKey === 'registrationNumber') return LOGICAL_FIELD_DEFS.providerRegistrationNumber;
    if (['gender_male', 'gender_female'].includes(rawKey)) return null; // defaults to male
    if (rawKey === 'relationshipText') {
      return rp.relationship === 'other' ? LOGICAL_FIELD_DEFS.providerRelationshipOther : null;
    }
    if (['ownershipType_self', 'ownershipType_rent', 'ownershipType_other'].includes(rawKey)) {
      return null;
    }
    if (rawKey === 'ownershipTypeOtherText') {
      return rp.ownershipType === 'other' ? LOGICAL_FIELD_DEFS.providerOwnershipOther : null;
    }
    if (
      ['housingType_house', 'housingType_dormitory', 'housingType_lodging', 'housingType_other'].includes(
        rawKey
      )
    ) {
      return null;
    }
    if (rawKey === 'housingTypeOtherText') {
      return rp.housingType === 'other' ? LOGICAL_FIELD_DEFS.providerHousingOther : null;
    }
    if (
      ['pDate_year', 'pDate_month', 'pDate_day', 'bDate_year', 'bDate_month', 'bDate_day'].includes(
        rawKey
      )
    ) {
      return LOGICAL_FIELD_DEFS.providerDate;
    }
  }

  // Fallback for admin-added custom coordinate fields or generic bindings
  if (mapping.type === 'check') return null;

  const sharedAliasMap: Record<string, BatchLogicalFieldDef> = {
    name: LOGICAL_FIELD_DEFS.customerName,
    fullName: LOGICAL_FIELD_DEFS.customerName,
    customerName: LOGICAL_FIELD_DEFS.customerName,
    foreignerName: LOGICAL_FIELD_DEFS.customerName,
    nameKor: LOGICAL_FIELD_DEFS.customerNameKor,
    customerNameKor: LOGICAL_FIELD_DEFS.customerNameKor,
    birthDate: LOGICAL_FIELD_DEFS.customerBirthDate,
    customerBirthDate: LOGICAL_FIELD_DEFS.customerBirthDate,
    nationality: LOGICAL_FIELD_DEFS.nationality,
    registrationNumber: LOGICAL_FIELD_DEFS.registrationNumber,
    alienRegistrationNumber: LOGICAL_FIELD_DEFS.registrationNumber,
    passportNumber: LOGICAL_FIELD_DEFS.passportNumber,
    contact: LOGICAL_FIELD_DEFS.customerContact,
    mobilePhoneNumber: LOGICAL_FIELD_DEFS.customerContact,
    email: LOGICAL_FIELD_DEFS.customerEmail,
    postalCode: LOGICAL_FIELD_DEFS.customerPostalCode,
    address: LOGICAL_FIELD_DEFS.customerAddress,
    visaType: LOGICAL_FIELD_DEFS.visaType,
    stayEndDate: LOGICAL_FIELD_DEFS.stayEndDate,
    visaExpiryDate: LOGICAL_FIELD_DEFS.stayEndDate,
  };

  if (sharedAliasMap[rawKey]) {
    return sharedAliasMap[rawKey];
  }

  const meta =
    templateFieldMetadata[templateKey]?.[rawKey] || commonFieldMetadata[rawKey];
  return {
    key: `custom_field:${rawKey}`,
    label: meta?.labelKo || rawKey,
    placeholder: meta?.sampleValue ? `예: ${meta.sampleValue}` : `${meta?.labelKo || rawKey} 입력`,
    inputType: 'text',
    section: 'document',
    isCustomField: true,
  };
}

function isLogicalFieldFilledForTemplate(
  logicalKey: string,
  templateKey: string,
  fieldValues: Record<string, any>,
  effTask: Task & { [key: string]: any },
  mapping?: PdfFieldMapping
): boolean {
  // Custom checkbox: considered filled once user explicitly saved a boolean choice
  if (logicalKey.startsWith('custom_field:') && (isCustomCheckBindingKey(logicalKey.slice('custom_field:'.length)) || mapping?.type === 'check')) {
    const rawKey = logicalKey.slice('custom_field:'.length);
    return fieldValues[rawKey] === true || fieldValues[rawKey] === false;
  }
  switch (logicalKey) {
    case 'customerName':
      return !isValueEmpty(effTask.customerName);
    case 'customerNameKor':
      return !isValueEmpty(effTask.customerNameKor);
    case 'customerBirthDate': {
      if (!isValueEmpty(effTask.customerBirthDate)) return true;
      if (templateKey === 'integrated_application') {
        return !isValueEmpty(fieldValues.birthYear) && !isValueEmpty(fieldValues.birthMonth) && !isValueEmpty(fieldValues.birthDay);
      }
      if (templateKey === 'warrant_general') {
        return !isValueEmpty(fieldValues.std_delegatorBirthDate);
      }
      return false;
    }
    case 'customerGender':
      return Boolean(fieldValues.gender_male || fieldValues.gender_female);
    case 'nationality':
      return !isValueEmpty(fieldValues.nationality) || !isValueEmpty(fieldValues.nationality_multiline);
    case 'registrationNumber': {
      if (templateKey === 'integrated_application') {
        return !isValueEmpty(fieldValues.alienReg_0);
      }
      if (templateKey === 'warrant_immigration') {
        return !isValueEmpty(fieldValues.imm_alienRegNumber);
      }
      if (templateKey === 'agency_confirmation') {
        return !isValueEmpty(fieldValues.foreignerAlienRegNo);
      }
      if (templateKey === 'residence_provider') {
        return !isValueEmpty(fieldValues.foreignerRegistrationNumber);
      }
      return !isValueEmpty(effTask.registrationNumber);
    }
    case 'passportNumber':
      return !isValueEmpty(effTask.passportNumber) || !isValueEmpty(fieldValues.passportNumber) || !isValueEmpty(fieldValues.foreignerPassportNo);
    case 'passportIssueDate':
      return !isValueEmpty(fieldValues.passportIssueDate);
    case 'passportExpiryDate':
      return !isValueEmpty(fieldValues.passportExpiryDate);
    case 'visaType':
      if (templateKey === 'agency_confirmation') {
        return !isValueEmpty(fieldValues.foreignerVisaStatus);
      }
      return !isValueEmpty(effTask.visaType);
    case 'stayEndDate':
      return !isValueEmpty(effTask.stayEndDate);
    case 'customerContact':
      return !isValueEmpty(effTask.customerContact) || !isValueEmpty(fieldValues.mobilePhoneNumber) || !isValueEmpty(fieldValues.imm_delegatorPhone) || !isValueEmpty(fieldValues.std_delegatorPhone) || !isValueEmpty(fieldValues.foreignerPhone);
    case 'phoneNumber':
      return !isValueEmpty(fieldValues.phoneNumber);
    case 'customerEmail':
      return !isValueEmpty(fieldValues.email);
    case 'customerPostalCode':
      return !isValueEmpty(effTask.customerPostalCode);
    case 'customerAddress':
      return (
        !isValueEmpty(fieldValues.address) ||
        !isValueEmpty(fieldValues.address_multiline) ||
        !isValueEmpty(fieldValues.address_fallback) ||
        !isValueEmpty(fieldValues.imm_delegatorAddress) ||
        !isValueEmpty(fieldValues.std_delegatorAddress_single) ||
        !isValueEmpty(fieldValues.std_delegatorAddress_multi) ||
        !isValueEmpty(fieldValues.gapAddress)
      );
    case 'homeCountryAddress':
      return (
        !isValueEmpty(fieldValues.homeCountryAddress) ||
        !isValueEmpty(fieldValues.homeCountryAddress_multiline) ||
        !isValueEmpty(fieldValues.homeCountryAddress_fallback)
      );
    case 'homeCountryPhoneNumber':
      return (
        !isValueEmpty(fieldValues.homeCountryPhone) ||
        !isValueEmpty(fieldValues.homeCountryPhone_multiline)
      );
    case 'job':
      return !isValueEmpty(fieldValues.job);
    case 'annualIncome':
      return !isValueEmpty(fieldValues.annualIncome);
    case 'bankName':
      return !isValueEmpty(fieldValues.bankAccountStr);
    case 'accountNumber':
      return !isValueEmpty(fieldValues.bankAccountStr);
    case 'workplace':
      return (
        !isValueEmpty(fieldValues.currentWorkplaceName_1line) ||
        !isValueEmpty(fieldValues.currentWorkplaceName_l1)
      );
    case 'currentWorkplaceRegNum':
      return (
        !isValueEmpty(fieldValues.currentWorkplaceRegNum_1line) ||
        !isValueEmpty(fieldValues.currentWorkplaceRegNum_l1)
      );
    case 'currentWorkplacePhone':
      return (
        !isValueEmpty(fieldValues.currentWorkplacePhone_1line) ||
        !isValueEmpty(fieldValues.currentWorkplacePhone_l1)
      );
    case 'plannedWorkplaceName':
      return (
        !isValueEmpty(fieldValues.plannedWorkplaceName_1line) ||
        !isValueEmpty(fieldValues.plannedWorkplaceName_l1)
      );
    case 'plannedWorkplaceRegNum':
      return (
        !isValueEmpty(fieldValues.plannedWorkplaceRegNum_1line) ||
        !isValueEmpty(fieldValues.plannedWorkplaceRegNum_l1)
      );
    case 'plannedWorkplacePhone':
      return (
        !isValueEmpty(fieldValues.plannedWorkplacePhone_1line) ||
        !isValueEmpty(fieldValues.plannedWorkplacePhone_l1)
      );
    case 'schoolName':
      return !isValueEmpty(fieldValues.schoolName_1line) || !isValueEmpty(fieldValues.schoolName_l1);
    case 'schoolPhoneNumber':
      return !isValueEmpty(fieldValues.schoolPhone_1line) || !isValueEmpty(fieldValues.schoolPhone_l1);
    case 'applicationType':
      return Boolean(
        fieldValues.appType_1 ||
          fieldValues.appType_2 ||
          fieldValues.appType_3 ||
          fieldValues.appType_4 ||
          fieldValues.appType_5 ||
          fieldValues.appType_6 ||
          fieldValues.appType_7 ||
          fieldValues.appType_8 ||
          fieldValues.appType_9 ||
          fieldValues.appType_10
      );
    case 'targetVisaType':
      return (
        !isValueEmpty(fieldValues.targetVisaType_4_1) ||
        !isValueEmpty(fieldValues.targetVisaType_5_1) ||
        !isValueEmpty(fieldValues.targetVisaType_6_1)
      );
    case 'reentryDate':
      return !isValueEmpty(fieldValues.reentryDate);
    case 'delegateeName':
      return (
        !isValueEmpty(fieldValues.delegateeName) ||
        !isValueEmpty(fieldValues.imm_delegateeName1) ||
        !isValueEmpty(fieldValues.std_delegateeName) ||
        !isValueEmpty(fieldValues.eulRepresentative)
      );
    case 'immigrationMatters':
      return !isValueEmpty(fieldValues.imm_immigrationMatters);
    case 'generalDelegatedMatterTitle':
      return !isValueEmpty(fieldValues.std_delegatedMatters);
    case 'agencyDelegatedTasks':
      return !isValueEmpty(fieldValues.tasksStr);
    case 'contractArticle1':
      return !isValueEmpty(fieldValues.article1);
    case 'totalFee':
      return !isValueEmpty(fieldValues.amountStr);
    case 'providerName':
      return !isValueEmpty(fieldValues.name);
    case 'providerNationality':
      return !isValueEmpty(fieldValues.nationality);
    case 'providerRegistrationNumber':
      return !isValueEmpty(fieldValues.registrationNumber);
    case 'providerContact':
      return !isValueEmpty(fieldValues.contact);
    case 'providerDate':
      return !isValueEmpty(fieldValues.pDate_year) && !isValueEmpty(fieldValues.pDate_month) && !isValueEmpty(fieldValues.pDate_day);
    case 'providerRelationshipOther':
      return !isValueEmpty(fieldValues.relationshipText);
    case 'providerOwnershipOther':
      return !isValueEmpty(fieldValues.ownershipTypeOtherText);
    case 'providerHousingOther':
      return !isValueEmpty(fieldValues.housingTypeOtherText);
    default: {
      if (mapping) {
        const resolved = resolvePdfMappingValue(mapping, fieldValues);
        return !isValueEmpty(resolved);
      }
      return true;
    }
  }
}

/**
 * Analyzes missing coordinate-mapped fields for a single canonical template.
 */
export function getMissingLogicalFieldsForTemplate(params: {
  templateKey: string;
  mapping: PdfTemplateMapping;
  task: Task;
  customer?: Customer | null;
  users: UserProfile[];
  profile?: UserProfile;
  overrides?: BatchEnteredValues;
}): BatchLogicalFieldDef[] {
  const { templateKey, mapping, task, customer, users, profile, overrides } = params;
  const effTask = resolveEffectiveTaskState(task, customer, overrides);
  const fieldValues = buildTemplateFieldValues({
    templateKey,
    task,
    customer,
    users,
    profile,
    overrides,
  });

  const activeFields = getEffectiveMappingFields(templateKey, mapping.fields);
  const missingMap = new Map<string, BatchLogicalFieldDef>();

  for (const field of activeFields) {
    const def = resolveLogicalFieldForMapping(templateKey, field, effTask);
    if (!def) continue;

    // Special case: bankAccountStr uses both bankName and accountNumber when empty
    if (
      templateKey === 'integrated_application' &&
      (field.bindingKey || field.fieldKey || field.id) === 'bankAccountStr'
    ) {
      if (isValueEmpty(fieldValues.bankAccountStr)) {
        if (!missingMap.has('bankName')) missingMap.set('bankName', LOGICAL_FIELD_DEFS.bankName);
        if (!missingMap.has('accountNumber')) {
          missingMap.set('accountNumber', LOGICAL_FIELD_DEFS.accountNumber);
        }
      }
      continue;
    }

    if (missingMap.has(def.key)) continue;

    const filled = isLogicalFieldFilledForTemplate(
      def.key,
      templateKey,
      fieldValues,
      effTask,
      field
    );
    if (!filled) {
      missingMap.set(def.key, def);
    }
  }

  return Array.from(missingMap.values());
}

/**
 * Aggregates and deduplicates missing fields across all selected templates,
 * tagging each field with every selected document that requires it.
 */
export function aggregateMissingFieldsForSelection(params: {
  selectedTemplateKeys: string[];
  mappingsByKey: Partial<Record<string, ResolvedPdfMapping>>;
  templates?: any[];
  task: Task;
  customer?: Customer | null;
  users: UserProfile[];
  profile?: UserProfile;
  overrides?: BatchEnteredValues;
}): BatchMissingFieldItem[] {
  const { selectedTemplateKeys, mappingsByKey, templates, task, customer, users, profile, overrides } = params;
  const map = new Map<string, BatchMissingFieldItem>();

  for (const templateKey of selectedTemplateKeys) {
    const resolved = mappingsByKey[templateKey];
    if (!resolved?.mapping) continue;
    const displayName = getTemplateDisplayName(templateKey, templates);
    const missing = getMissingLogicalFieldsForTemplate({
      templateKey,
      mapping: resolved.mapping,
      task,
      customer,
      users,
      profile,
      overrides,
    });

    for (const def of missing) {
      const existing = map.get(def.key);
      if (existing) {
        if (!existing.neededBy.some((d) => d.templateKey === templateKey)) {
          existing.neededBy.push({ templateKey, displayName });
        }
      } else {
        map.set(def.key, {
          def,
          neededBy: [{ templateKey, displayName }],
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const secDiff = SECTION_ORDER[a.def.section] - SECTION_ORDER[b.def.section];
    if (secDiff !== 0) return secDiff;
    return b.neededBy.length - a.neededBy.length;
  });
}

/**
 * Builds the task update patch and changed shared person keys from values entered in Step 2.
 * Pure helper (also unit-testable).
 */
export function buildBatchSavePayload(params: {
  task: Task;
  enteredValues: BatchEnteredValues;
  missingFieldDefs: BatchLogicalFieldDef[];
}): {
  taskPatch: Record<string, any>;
  changedSharedKeys: SharedPersonFieldKey[];
  updatedTask: Task;
} {
  const { task, enteredValues, missingFieldDefs } = params;
  const taskPatch: Record<string, any> = {};
  const changedSharedSet = new Set<SharedPersonFieldKey>();
  const defMap = new Map(missingFieldDefs.map((d) => [d.key, d]));

  const appFormPatch: Record<string, any> = {};
  const warrantFormPatch: Record<string, any> = {};
  const contractFormPatch: Record<string, any> = {};
  const agencyFormPatch: Record<string, any> = {};
  const residenceProviderPatch: Record<string, any> = {};
  const customFieldPatch: Record<string, any> = {};

  const getCleanStr = (val: any): string =>
    typeof val === 'string' ? val.trim() : val !== undefined && val !== null ? String(val).trim() : '';

  for (const [key, rawVal] of Object.entries(enteredValues)) {
    if (rawVal === undefined || rawVal === null) continue;

    // Handle array fields
    if (key === 'immigrationMatters') {
      if (Array.isArray(rawVal) && rawVal.length > 0) {
        warrantFormPatch.immigrationMatters = rawVal;
      }
      continue;
    }
    if (key === 'agencyDelegatedTasks') {
      if (Array.isArray(rawVal) && rawVal.length > 0) {
        agencyFormPatch.delegatedTasks = rawVal;
      }
      continue;
    }
    if (key === 'agencyOtherTaskDetail') {
      const str = getCleanStr(rawVal);
      if (str) agencyFormPatch.otherTaskDetail = str;
      continue;
    }

    // Handle general warrant matter subfields
    if (
      key === 'generalDelegatedMatterTitle' ||
      key === 'generalDelegatedMatterQuantity' ||
      key === 'generalDelegatedMatterUsage'
    ) {
      continue; // handled together below
    }

    if (key.startsWith('custom_field:') && typeof rawVal === 'boolean') {
      const realKey = key.slice('custom_field:'.length);
      customFieldPatch[realKey] = rawVal;
      continue;
    }

    const strVal = getCleanStr(rawVal);
    if (!strVal) continue;

    const def = defMap.get(key);
    if (def?.sharedPersonKey) {
      changedSharedSet.add(def.sharedPersonKey);
    }

    if (key.startsWith('custom_field:')) {
      const realKey = key.slice('custom_field:'.length);
      customFieldPatch[realKey] = strVal;
      continue;
    }

    switch (key) {
      case 'customerName':
        taskPatch.customerName = strVal;
        break;
      case 'customerNameKor':
        taskPatch.customerNameKor = strVal;
        break;
      case 'customerBirthDate':
        taskPatch.customerBirthDate = strVal;
        break;
      case 'customerGender':
        if (strVal === 'male' || strVal === 'female') {
          taskPatch.customerGender = strVal;
        }
        break;
      case 'nationality':
        taskPatch.nationality = strVal;
        break;
      case 'registrationNumber':
        taskPatch.registrationNumber = strVal;
        break;
      case 'passportNumber':
        taskPatch.passportNumber = strVal;
        break;
      case 'passportIssueDate':
        taskPatch.passportIssueDate = strVal;
        break;
      case 'passportExpiryDate':
        taskPatch.passportExpiryDate = strVal;
        break;
      case 'visaType':
        taskPatch.visaType = strVal;
        break;
      case 'stayEndDate':
        taskPatch.stayEndDate = strVal;
        break;
      case 'customerContact':
        taskPatch.customerContact = formatPhoneNumber(strVal);
        break;
      case 'customerEmail':
        taskPatch.customerEmail = strVal;
        break;
      case 'customerPostalCode':
        taskPatch.customerPostalCode = strVal;
        break;
      case 'customerAddress':
        taskPatch.customerAddress = strVal;
        break;
      case 'job':
        taskPatch.job = strVal;
        break;
      case 'annualIncome':
        taskPatch.annualIncome = strVal.replace(/[^\d]/g, '');
        break;
      case 'bankName':
        taskPatch.bankName = strVal;
        break;
      case 'accountNumber':
        taskPatch.accountNumber = strVal;
        break;
      case 'workplace':
        taskPatch.workplace = strVal;
        break;
      case 'targetVisaType':
        taskPatch.targetVisaType = strVal.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
        break;
      case 'schoolName':
        taskPatch.schoolName = strVal;
        break;
      case 'schoolPhoneNumber':
        taskPatch.schoolPhoneNumber = formatPhoneNumber(strVal);
        break;
      case 'applicationType':
        taskPatch.taskContent = strVal;
        appFormPatch.applicationType = strVal;
        break;
      case 'delegateeName':
        taskPatch.assignedStaffName = strVal;
        warrantFormPatch.delegateeName = strVal;
        contractFormPatch.eulRepresentative = strVal;
        break;
      case 'contractArticle1':
        contractFormPatch.article1 = strVal;
        break;
      case 'totalFee': {
        const num = Number(strVal.replace(/[^\d]/g, ''));
        if (!isNaN(num) && num > 0) {
          taskPatch.totalFee = num;
          contractFormPatch.amount = String(num);
        }
        break;
      }
      case 'phoneNumber':
        appFormPatch.phoneNumber = formatPhoneNumber(strVal);
        break;
      case 'homeCountryAddress':
        appFormPatch.homeCountryAddress = strVal;
        break;
      case 'homeCountryPhoneNumber':
        appFormPatch.homeCountryPhoneNumber = strVal;
        break;
      case 'currentWorkplaceRegNum':
        appFormPatch.currentWorkplaceRegNum = strVal;
        break;
      case 'currentWorkplacePhone':
        appFormPatch.currentWorkplacePhone = formatPhoneNumber(strVal);
        break;
      case 'plannedWorkplaceName':
        appFormPatch.plannedWorkplaceName = strVal;
        break;
      case 'plannedWorkplaceRegNum':
        appFormPatch.plannedWorkplaceRegNum = strVal;
        break;
      case 'plannedWorkplacePhone':
        appFormPatch.plannedWorkplacePhone = formatPhoneNumber(strVal);
        break;
      case 'reentryDate':
        appFormPatch.reentryDate = strVal;
        break;
      case 'providerName':
        residenceProviderPatch.name = strVal;
        break;
      case 'providerNationality':
        residenceProviderPatch.nationality = strVal;
        break;
      case 'providerRegistrationNumber':
        residenceProviderPatch.registrationNumber = formatRegistrationNumber(strVal);
        break;
      case 'providerContact':
        residenceProviderPatch.contact = formatPhoneNumber(strVal);
        break;
      case 'providerDate':
        residenceProviderPatch.providerDate = strVal;
        break;
      case 'providerRelationshipOther':
        residenceProviderPatch.relationshipOther = strVal;
        break;
      case 'providerOwnershipOther':
        residenceProviderPatch.ownershipTypeOther = strVal;
        break;
      case 'providerHousingOther':
        residenceProviderPatch.housingTypeOther = strVal;
        break;
      default:
        break;
    }
  }

  // General warrant matter
  const matterTitle = getCleanStr(enteredValues.generalDelegatedMatterTitle);
  if (matterTitle) {
    warrantFormPatch.delegatedMatters = [
      {
        title: matterTitle,
        quantity: getCleanStr(enteredValues.generalDelegatedMatterQuantity) || '1',
        usage: getCleanStr(enteredValues.generalDelegatedMatterUsage) || '',
      },
    ];
  }

  if (Object.keys(appFormPatch).length > 0) {
    taskPatch.applicationFormData = {
      ...((task as any).applicationFormData || {}),
      ...appFormPatch,
    };
  }
  if (Object.keys(warrantFormPatch).length > 0) {
    taskPatch.warrantFormData = {
      ...(task.warrantFormData || {}),
      ...warrantFormPatch,
    };
  }
  if (Object.keys(contractFormPatch).length > 0) {
    taskPatch.contractFormData = {
      ...(task.contractFormData || {}),
      ...contractFormPatch,
    };
  }
  if (Object.keys(agencyFormPatch).length > 0) {
    taskPatch.agencyConfirmationFormData = {
      ...((task as any).agencyConfirmationFormData || {}),
      ...agencyFormPatch,
    };
  }
  if (Object.keys(residenceProviderPatch).length > 0) {
    const existingRp = task.residenceProvider;
    taskPatch.residenceProvider = {
      id: existingRp?.id || crypto.randomUUID(),
      name: '',
      nationality: '',
      gender: 'male',
      registrationNumber: '',
      contact: '',
      relationship: 'relative',
      ownershipType: 'self',
      housingType: 'house',
      providerDate: '',
      foreignerName: taskPatch.customerName || task.customerName || '',
      foreignerRegistrationNumber:
        taskPatch.registrationNumber || task.registrationNumber || '',
      foreignerNationality: taskPatch.nationality || task.nationality || '',
      foreignerContact: taskPatch.customerContact || task.customerContact || '',
      foreignerAddress: getFullAddress(task),
      companyName: '',
      ...(existingRp || {}),
      ...residenceProviderPatch,
    };
  }
  if (Object.keys(customFieldPatch).length > 0) {
    taskPatch.batchCustomFieldValues = {
      ...((task as any).batchCustomFieldValues || {}),
      ...customFieldPatch,
    };
  }

  const diff = diffDocumentUpdates(task as any, removeUndefinedDeep(taskPatch));
  const updatedTask = {
    ...task,
    ...diff,
  } as Task;

  return {
    taskPatch: diff,
    changedSharedKeys: Array.from(changedSharedSet),
    updatedTask,
  };
}

/**
 * Persists user-entered missing values to `tasks/{id}` and syncs shared person fields
 * to `customers/{customerId}` (plus linked job seekers / active tasks) using the exact
 * unified shared-person sync rules.
 */
export async function saveBatchEnteredValuesToTaskAndCustomer(params: {
  task: Task;
  enteredValues: BatchEnteredValues;
  missingFieldDefs: BatchLogicalFieldDef[];
}): Promise<{ updatedTask: Task; didSave: boolean }> {
  const { task, enteredValues, missingFieldDefs } = params;
  const { taskPatch, changedSharedKeys, updatedTask } = buildBatchSavePayload({
    task,
    enteredValues,
    missingFieldDefs,
  });

  if (Object.keys(taskPatch).length === 0) {
    return { updatedTask: task, didSave: false };
  }

  const nowIso = new Date().toISOString();
  await updateDoc(doc(db, 'tasks', task.id), {
    ...taskPatch,
    updatedAt: nowIso,
  });

  const savedTask: Task = {
    ...updatedTask,
    updatedAt: nowIso,
  } as Task;

  if (changedSharedKeys.length > 0 && savedTask.customerId) {
    const changedName = changedSharedKeys.includes('name');
    const changedNameKor = changedSharedKeys.includes('nameKor');
    const sharedPersonSyncMeta: SharedPersonSyncMeta = {
      mode: 'existing-source',
      changedKeys: changedSharedKeys,
      allowClearing: false,
      skipNameOverwrite: !changedName && !changedNameKor,
    };

    await syncFromTask({
      ...savedTask,
      id: savedTask.id,
      sharedPersonSyncMeta,
      skipCustomerNameOverwrite: !changedName && !changedNameKor,
      explicitNameSync: changedName || changedNameKor,
      explicitClearNameKor: false,
    });

    // Explicitly propagate all changed shared person fields (including name/nameKor when changed)
    // to active (non-completed) tasks belonging to the same customer.
    await propagateChangedSharedFieldsToActiveTasks({
      customerId: savedTask.customerId,
      from: 'task',
      source: savedTask,
      meta: sharedPersonSyncMeta,
      excludeTaskId: savedTask.id,
    });
  }

  return { updatedTask: savedTask, didSave: true };
}

/**
 * Checks whether any of the selected templates have signature mapping fields,
 * and resolves the customer's active signature once.
 */
export async function checkBatchSignatureStatus(params: {
  templateKeys: string[];
  mappingsByKey: Partial<Record<string, ResolvedPdfMapping>>;
  customerId?: string;
  customers?: Customer[];
}): Promise<{
  hasAnySignatureField: boolean;
  activeSignature: CustomerActiveSignature | null;
}> {
  const { templateKeys, mappingsByKey, customerId, customers } = params;
  const hasAnySignatureField = templateKeys.some((key) => {
    const fields = mappingsByKey[key]?.mapping?.fields;
    return fields ? templateHasSignatureMapping(fields) : false;
  });

  if (!hasAnySignatureField || !customerId) {
    return { hasAnySignatureField, activeSignature: null };
  }

  const activeSignature = await resolveCustomerActiveSignature(customerId, customers);
  return { hasAnySignatureField, activeSignature };
}

/**
 * Extracts all editable logical fields mapped to a canonical template and their current values.
 */
export function extractLogicalFieldsAndValuesForTemplate(params: {
  templateKey: string;
  mapping: PdfTemplateMapping;
  task: Task;
  customer?: Customer | null;
  users: UserProfile[];
  profile?: UserProfile;
  overrides?: BatchEnteredValues;
  stampOwnerUid?: string;
}): {
  editableFields: BatchLogicalFieldDef[];
  currentValues: BatchEnteredValues;
} {
  const { templateKey, mapping, task, customer, users, profile, overrides, stampOwnerUid } = params;
  const eff = resolveEffectiveTaskState(task, customer, overrides);
  const activeFields = getEffectiveMappingFields(templateKey, mapping.fields);
  const fieldMap = new Map<string, BatchLogicalFieldDef>();

  for (const field of activeFields) {
    const def = resolveLogicalFieldForMapping(templateKey, field, eff);
    if (!def) continue;
    if (
      templateKey === 'integrated_application' &&
      (field.bindingKey || field.fieldKey || field.id) === 'bankAccountStr'
    ) {
      if (!fieldMap.has('bankName')) fieldMap.set('bankName', LOGICAL_FIELD_DEFS.bankName);
      if (!fieldMap.has('accountNumber')) {
        fieldMap.set('accountNumber', LOGICAL_FIELD_DEFS.accountNumber);
      }
      continue;
    }
    if (!fieldMap.has(def.key)) {
      fieldMap.set(def.key, def);
    }
  }

  const editableFields = Array.from(fieldMap.values()).sort(
    (a, b) => SECTION_ORDER[a.section] - SECTION_ORDER[b.section]
  );

  const fd = eff.applicationFormData || {};
  const wf = eff.warrantFormData || {};
  const cf: Record<string, any> = eff.contractFormData || {};
  const af: Record<string, any> = (eff as any).agencyConfirmationFormData || {};
  const rp: Record<string, any> = eff.residenceProvider || {};
  const customExtra: Record<string, any> = eff.batchCustomFieldValues || {};
  const firstGeneralMatter =
    Array.isArray(wf.delegatedMatters) && wf.delegatedMatters.length > 0
      ? wf.delegatedMatters[0]
      : null;

  const agencyInferred = inferAgencyDelegatedTasksFromTask(eff);

  const readLogicalValue = (key: string): any => {
    if (overrides && overrides[key] !== undefined) return overrides[key];
    if (key.startsWith('custom_field:')) {
      return customExtra[key.slice('custom_field:'.length)] ?? '';
    }
    switch (key) {
      case 'customerName':
        return eff.customerName || '';
      case 'customerNameKor':
        return eff.customerNameKor || '';
      case 'customerBirthDate':
        return eff.customerBirthDate || '';
      case 'customerGender':
        return eff.customerGender || '';
      case 'nationality':
        return eff.nationality || '';
      case 'registrationNumber':
        return eff.registrationNumber || '';
      case 'passportNumber':
        return eff.passportNumber || eff.personalDetails?.passportNumber || '';
      case 'passportIssueDate':
        return eff.passportIssueDate || eff.personalDetails?.passportIssueDate || '';
      case 'passportExpiryDate':
        return eff.passportExpiryDate || eff.personalDetails?.passportExpiryDate || '';
      case 'visaType':
        return eff.visaType || '';
      case 'stayEndDate':
        return eff.stayEndDate || '';
      case 'customerContact':
        return eff.customerContact || '';
      case 'phoneNumber':
        return fd.phoneNumber || '';
      case 'customerEmail':
        return eff.customerEmail || '';
      case 'customerPostalCode':
        return eff.customerPostalCode || '';
      case 'customerAddress':
        return getFullAddress(eff);
      case 'homeCountryAddress':
        return fd.homeCountryAddress || eff.homeCountryAddress || '';
      case 'homeCountryPhoneNumber':
        return fd.homeCountryPhoneNumber || eff.homeCountryPhoneNumber || '';
      case 'job':
        return eff.job || '';
      case 'annualIncome':
        return eff.annualIncome !== undefined && eff.annualIncome !== null
          ? String(eff.annualIncome).replace(/[^\d]/g, '')
          : '';
      case 'bankName':
        return eff.bankName || '';
      case 'accountNumber':
        return eff.accountNumber || '';
      case 'workplace':
        return eff.workplace || '';
      case 'currentWorkplaceRegNum':
        return fd.currentWorkplaceRegNum || eff.currentWorkplaceRegNum || '';
      case 'currentWorkplacePhone':
        return fd.currentWorkplacePhone || eff.currentWorkplacePhone || '';
      case 'plannedWorkplaceName':
        return fd.plannedWorkplaceName || eff.plannedWorkplaceName || '';
      case 'plannedWorkplaceRegNum':
        return fd.plannedWorkplaceRegNum || eff.plannedWorkplaceRegNum || '';
      case 'plannedWorkplacePhone':
        return fd.plannedWorkplacePhone || eff.plannedWorkplacePhone || '';
      case 'schoolName':
        return eff.schoolName || fd.schoolName || '';
      case 'schoolPhoneNumber':
        return eff.schoolPhoneNumber || fd.schoolPhoneNumber || '';
      case 'applicationType':
        return isOtherTaskContent(eff.taskContent) ? '' : eff.taskContent || fd.applicationType || '';
      case 'targetVisaType':
        return eff.targetVisaType || fd.targetVisaType || '';
      case 'reentryDate':
        return fd.reentryDate || '';
      case 'delegateeName': {
        if (overrides?.delegateeName !== undefined && String(overrides.delegateeName).trim() !== '') {
          return String(overrides.delegateeName).trim();
        }
        if (stampOwnerUid && stampOwnerUid !== STAMP_NONE_VALUE) {
          const ownerName = resolveStampOwnerName({
            ownerUid: stampOwnerUid,
            users,
            profile,
            task: eff,
          });
          if (ownerName) return ownerName;
        }
        return resolveDefaultDelegateeName(eff, users, profile);
      }
      case 'immigrationMatters':
        return inferImmigrationMattersFromTask(eff);
      case 'generalDelegatedMatterTitle':
        return firstGeneralMatter?.title || '';
      case 'generalDelegatedMatterQuantity':
        return firstGeneralMatter?.quantity || '1';
      case 'generalDelegatedMatterUsage':
        return firstGeneralMatter?.usage || '';
      case 'agencyDelegatedTasks':
        return Array.isArray(af.delegatedTasks) ? af.delegatedTasks : agencyInferred.tasks;
      case 'agencyOtherTaskDetail':
        return af.otherTaskDetail || agencyInferred.otherDetail || '';
      case 'contractArticle1':
        return isOtherTaskContent(eff.taskContent)
          ? (eff.customTaskContent || cf.article1 || '').trim()
          : (eff.taskContent || eff.type || cf.article1 || '').trim();
      case 'totalFee': {
        const raw = eff.totalFee ? String(eff.totalFee) : cf.amount ? String(cf.amount) : '';
        return raw.replace(/[^\d]/g, '');
      }
      case 'providerName':
        return rp.name || '';
      case 'providerNationality':
        return rp.nationality || '';
      case 'providerRegistrationNumber':
        return rp.registrationNumber || '';
      case 'providerContact':
        return rp.contact || '';
      case 'providerDate':
        return rp.providerDate || '';
      case 'providerRelationshipOther':
        return rp.relationshipOther || '';
      case 'providerOwnershipOther':
        return rp.ownershipTypeOther || '';
      case 'providerHousingOther':
        return rp.housingTypeOther || '';
      default:
        return '';
    }
  };

  const currentValues: BatchEnteredValues = {};
  for (const def of editableFields) {
    currentValues[def.key] = readLogicalValue(def.key);
  }
  // Companion values used by compound inputs
  if (fieldMap.has('agencyDelegatedTasks')) {
    currentValues.agencyOtherTaskDetail = readLogicalValue('agencyOtherTaskDetail');
  }
  if (fieldMap.has('generalDelegatedMatterTitle')) {
    currentValues.generalDelegatedMatterQuantity = readLogicalValue(
      'generalDelegatedMatterQuantity'
    );
    currentValues.generalDelegatedMatterUsage = readLogicalValue('generalDelegatedMatterUsage');
  }

  return { editableFields, currentValues };
}

/**
 * Computes screen-preview-only highlight boxes for rendered auto-filled PDF fields.
 * These highlights are NEVER drawn into the PDF bytes (clean for print/download/Drive save).
 */
export function computePreviewFieldHighlights(params: {
  templateKey: string;
  effectiveFields: PdfFieldMapping[];
  fieldValues: Record<string, any>;
  pageDimensions: PageDimension[];
  customFont: PDFFont;
  effTask: Task & { [key: string]: any };
}): PreviewFieldHighlight[] {
  const { templateKey, effectiveFields, fieldValues, pageDimensions, customFont, effTask } = params;
  const highlights: PreviewFieldHighlight[] = [];

  for (const mapping of effectiveFields) {
    if (!mapping.enabled) continue;
    if (
      mapping.type === 'erase' ||
      mapping.type === 'image' ||
      mapping.type === 'IMAGE' ||
      mapping.bindingKey === 'customerSignature' ||
      mapping.fieldKey === 'customerSignature' ||
      mapping.bindingKey === 'assigneeStamp' ||
      mapping.fieldKey === 'assigneeStamp'
    ) {
      continue;
    }

    const value = resolvePdfMappingValue(mapping, fieldValues);
    if (value === undefined || value === null || value === '' || value === false) continue;

    const dim = pageDimensions[mapping.pageIndex];
    if (!dim || dim.width <= 0 || dim.height <= 0) continue;

    const def = resolveLogicalFieldForMapping(templateKey, mapping, effTask);
    const logicalKey = def?.key || (mapping.bindingKey || mapping.fieldKey || mapping.id || '').trim();
    const label = def?.label || mapping.fieldKey || logicalKey;

    const size = mapping.fontSize || 10;
    const padX = 2;
    const padY = 1.5;

    let rectX = mapping.x;
    let rectY = mapping.y;
    let rectW = 24;
    let rectH = size + 4;

    if (mapping.type === 'check') {
      const checkSize = mapping.fontSize || 10;
      rectX = mapping.x - 2;
      rectY = mapping.y - 2;
      rectW = checkSize + 4;
      rectH = checkSize + 4;
    } else if (mapping.type === 'text-array' || mapping.type === 'numbered-list') {
      const arr = Array.isArray(value)
        ? value.filter((v) => v !== undefined && v !== null && String(v) !== '')
        : String(value).split(/\r?\n/).filter(Boolean);
      if (arr.length === 0) continue;
      const lineHeight = mapping.lineHeight || 14;
      const totalH = arr.length > 1 ? (arr.length - 1) * lineHeight + size : size;
      let width = mapping.maxWidth || 0;
      if (!width) {
        try {
          width = Math.max(
            ...arr.map((line) => customFont.widthOfTextAtSize(String(line), size))
          );
        } catch {
          width = 80;
        }
      }
      let startY = mapping.y;
      if (mapping.verticalAlign === 'middle') {
        startY = mapping.y + ((arr.length - 1) * lineHeight) / 2;
      }
      rectX = mapping.align === 'center' ? mapping.x - width / 2 - padX : mapping.x - padX;
      rectY = startY - (arr.length - 1) * lineHeight - 0.25 * size - padY;
      rectW = width + padX * 2;
      rectH = totalH + padY * 2;
    } else if (mapping.type === 'table') {
      const rows = Array.isArray(value) ? value : [value];
      if (rows.length === 0) continue;
      const rowSpacing = mapping.rowSpacing || 24;
      const cols = mapping.tableColumns || [];
      const minX = cols.length > 0 ? Math.min(...cols.map((c) => c.x - 20)) : mapping.x;
      const maxX = cols.length > 0 ? Math.max(...cols.map((c) => c.x + 80)) : mapping.x + 200;
      rectX = minX;
      rectW = Math.max(60, maxX - minX);
      rectH = rows.length * rowSpacing;
      rectY = mapping.y - rectH + size + 2;
    } else {
      const textVal = Array.isArray(value)
        ? value.filter((v) => v !== undefined && v !== null).map(String).join('\n')
        : String(value);
      if (!textVal.trim()) continue;

      const isAutoWrap =
        mapping.autoWrap === true && mapping.maxWidth !== undefined && mapping.maxWidth > 0;
      if (isAutoWrap && mapping.maxHeight !== undefined && mapping.maxHeight > 0) {
        const layout = calculateAutoTextLayout(textVal, mapping, customFont);
        const visible = layout.linePlacements.filter((p) => p.isWithinBox || p.lineIndex === 0);
        if (visible.length === 0) continue;
        const lineW = Math.max(
          ...visible.map((p) => {
            try {
              return customFont.widthOfTextAtSize(p.text, layout.fontSize);
            } catch {
              return 40;
            }
          })
        );
        const minX = Math.min(...visible.map((p) => p.x));
        const minY = Math.min(...visible.map((p) => p.y));
        const maxY = Math.max(...visible.map((p) => p.y));
        rectX = minX - padX;
        rectY = minY - 0.25 * layout.fontSize - padY;
        rectW = Math.max(12, lineW + padX * 2);
        rectH = maxY - minY + layout.fontSize + padY * 2;
      } else if (isAutoWrap) {
        const lines = wrapText(textVal, mapping.maxWidth, size, customFont);
        const lineHeight = mapping.lineHeight || 14;
        const lineW = Math.max(
          ...lines.map((l) => {
            try {
              return customFont.widthOfTextAtSize(l, size);
            } catch {
              return 40;
            }
          })
        );
        const effW = Math.min(mapping.maxWidth || lineW, lineW);
        rectX =
          mapping.align === 'center'
            ? mapping.x - effW / 2 - padX
            : mapping.align === 'right'
              ? mapping.x - effW - padX
              : mapping.x - padX;
        rectY = mapping.y - (lines.length - 1) * lineHeight - 0.25 * size - padY;
        rectW = Math.max(12, effW + padX * 2);
        rectH = (lines.length - 1) * lineHeight + size + padY * 2;
      } else {
        let textW = 0;
        try {
          textW = customFont.widthOfTextAtSize(textVal, size);
        } catch {
          textW = textVal.length * size * 0.6;
        }
        const effectiveW = mapping.maxWidth ? Math.min(mapping.maxWidth, textW) : textW;
        let actualY = mapping.y;
        let extraLines = 0;
        if (mapping.maxWidth && textW > mapping.maxWidth) {
          extraLines = Math.max(0, Math.ceil(textW / mapping.maxWidth) - 1);
          if (mapping.wrapOffsetY) actualY += mapping.wrapOffsetY;
        }
        const lh = mapping.lineHeight || size * 1.25;
        rectX = mapping.align === 'center' ? mapping.x - effectiveW / 2 - padX : mapping.x - padX;
        rectY = actualY - extraLines * lh - 0.25 * size - padY;
        rectW = Math.max(12, effectiveW + padX * 2);
        rectH = extraLines * lh + size + padY * 2;
      }
    }

    const leftPct = Math.max(0, Math.min(100, (rectX / dim.width) * 100));
    const topPct = Math.max(0, Math.min(100, ((dim.height - (rectY + rectH)) / dim.height) * 100));
    const widthPct = Math.max(0.5, Math.min(100 - leftPct, (rectW / dim.width) * 100));
    const heightPct = Math.max(0.5, Math.min(100 - topPct, (rectH / dim.height) * 100));

    highlights.push({
      id: `${mapping.id || mapping.fieldKey}_${mapping.pageIndex}`,
      pageIndex: mapping.pageIndex,
      logicalKey,
      label,
      leftPct,
      topPct,
      widthPct,
      heightPct,
    });
  }

  return highlights;
}

/**
 * Generates a single preview PDF (and highlight overlay metadata) in memory.
 */
export async function regenerateSingleBatchPreviewPdf(params: {
  templateKey: string;
  mappingsByKey: Partial<Record<string, ResolvedPdfMapping>>;
  templates?: any[];
  task: Task;
  customer?: Customer | null;
  customers?: Customer[];
  users: UserProfile[];
  profile?: UserProfile;
  overrides?: BatchEnteredValues;
  useSignature: boolean;
  stampOwnerUid?: string;
  stampMap?: StaffStampMap;
}): Promise<GeneratedBatchDocument> {
  const {
    templateKey,
    mappingsByKey,
    templates,
    task,
    customer,
    customers,
    users,
    profile,
    overrides,
    useSignature,
    stampOwnerUid,
    stampMap,
  } = params;

  const displayName = getTemplateDisplayName(templateKey, templates);
  const customerLabel = (
    overrides?.customerName ||
    task.customerName ||
    customer?.name ||
    '고객'
  ).trim();
  const safeFileName = `${customerLabel}_${displayName.replace(/[/\\:*?"<>|]/g, '_')}.pdf`;

  try {
    const [sourceResult, mappingResult] = await Promise.all([
      resolveProductionPdfSource(templateKey, { staffUid: stampOwnerUid }),
      mappingsByKey[templateKey]
        ? Promise.resolve(mappingsByKey[templateKey]!)
        : resolveProductionPdfMapping(templateKey),
    ]);

    const pdfDoc = await PDFDocument.load(sourceResult.bytes);
    const customFont = await embedKoreanFont(pdfDoc);
    const pages = pdfDoc.getPages();
    if (pages.length === 0) {
      throw new Error('PDF 템플릿 페이지가 존재하지 않습니다.');
    }

    const pageDimensions: PageDimension[] = pages.map((p) => {
      const sz = p.getSize();
      return { width: sz.width, height: sz.height };
    });

    const effTask = resolveEffectiveTaskState(task, customer, overrides);
    const rawFieldValues = buildTemplateFieldValues({
      templateKey,
      task,
      customer,
      users,
      profile,
      overrides,
      customFont,
      stampOwnerUid,
    });

    // When using a staff member's individual pre-printed PDF, never overlay (or highlight)
    // office name, office address, or agent/representative info.
    const fieldValues = sourceResult.isStaffCustomPdf
      ? stripOfficeAndAgentFieldsForStaffPdf(templateKey, rawFieldValues)
      : rawFieldValues;

    const effectiveFields = getEffectiveMappingFields(templateKey, mappingResult.mapping.fields);

    const { editableFields, currentValues } = extractLogicalFieldsAndValuesForTemplate({
      templateKey,
      mapping: mappingResult.mapping,
      task,
      customer,
      users,
      profile,
      overrides,
      stampOwnerUid,
    });

    const highlights = computePreviewFieldHighlights({
      templateKey,
      effectiveFields,
      fieldValues,
      pageDimensions,
      customFont,
      effTask,
    });

    let hasSignatureField = false;
    let activeSignature: CustomerActiveSignature | null = null;
    let hasStampField = false;
    let stampRegistered = false;

    if (effectiveFields.length > 0) {
      const stampRes = await injectAssigneeStampIfAvailable({
        pdfDoc,
        mappingFields: effectiveFields,
        fieldValues,
        ownerUid: stampOwnerUid,
        preloadedStamps: stampMap,
      });
      hasStampField = stampRes.hasStampField;
      stampRegistered = !!stampRes.stampRecord?.imageDataUrl;

      const sigRes = await injectCustomerSignatureIfAvailable({
        pdfDoc,
        mappingFields: effectiveFields,
        fieldValues,
        customerId: task.customerId,
        useSignature,
        preloadedCustomers: customers,
        templateId: templateKey,
        templateVersionId: mappingResult.activeVersionId,
      });
      hasSignatureField = sigRes.hasSignatureField;
      activeSignature = sigRes.activeSignature;
    }

    // Draw clean PDF content ONLY (NO yellow highlight rectangles inside PDF bytes)
    renderPdfMappings(pages, effectiveFields, fieldValues, customFont);

    const pdfBytes = await pdfDoc.save();
    const blob = new Blob(
      [
        pdfBytes.buffer.slice(
          pdfBytes.byteOffset,
          pdfBytes.byteOffset + pdfBytes.byteLength
        ) as ArrayBuffer,
      ],
      { type: 'application/pdf' }
    );
    const url = URL.createObjectURL(blob);

    return {
      templateKey,
      displayName,
      fileName: safeFileName,
      blob,
      url,
      sourceType: sourceResult.sourceType,
      isStaffCustomPdf: !!sourceResult.isStaffCustomPdf,
      sourceFileName: sourceResult.fileName,
      fallbackReason: sourceResult.fallbackReason,
      coordSourceType: mappingResult.sourceType,
      coordVersion: mappingResult.publishedVersion,
      hasSignatureField,
      activeSignature,
      hasStampField,
      stampRegistered,
      pageDimensions,
      highlights,
      editableFields,
      currentValues,
    };
  } catch (err: any) {
    console.error(`[BatchDocument] Failed to generate ${templateKey}:`, err);
    return {
      templateKey,
      displayName,
      fileName: safeFileName,
      blob: null,
      url: null,
      hasSignatureField: false,
      activeSignature: null,
      error: err?.message || 'PDF 생성 중 오류가 발생했습니다.',
    };
  }
}

/**
 * Generates preview PDFs for all selected templates in memory (NO Google Drive upload).
 * Reuses resolveProductionPdfSource, resolveProductionPdfMapping, embedKoreanFont,
 * injectCustomerSignatureIfAvailable, and renderPdfMappings.
 */
export async function generateBatchPreviewPdfs(params: {
  templateKeys: string[];
  mappingsByKey: Partial<Record<string, ResolvedPdfMapping>>;
  templates?: any[];
  task: Task;
  customer?: Customer | null;
  customers?: Customer[];
  users: UserProfile[];
  profile?: UserProfile;
  overrides?: BatchEnteredValues;
  docOverridesByKey?: Partial<Record<string, BatchEnteredValues>>;
  useSignature: boolean;
  stampOwnerUid?: string;
  stampMap?: StaffStampMap;
}): Promise<GeneratedBatchDocument[]> {
  const {
    templateKeys,
    mappingsByKey,
    templates,
    task,
    customer,
    customers,
    users,
    profile,
    overrides,
    docOverridesByKey,
    useSignature,
    stampOwnerUid,
    stampMap,
  } = params;

  const results: GeneratedBatchDocument[] = [];
  for (const templateKey of templateKeys) {
    const mergedOverrides = {
      ...(overrides || {}),
      ...(docOverridesByKey?.[templateKey] || {}),
    };
    const docItem = await regenerateSingleBatchPreviewPdf({
      templateKey,
      mappingsByKey,
      templates,
      task,
      customer,
      customers,
      users,
      profile,
      overrides: mergedOverrides,
      useSignature,
      stampOwnerUid,
      stampMap,
    });
    results.push(docItem);
  }
  return results;
}

/**
 * Merges multiple generated clean PDF blobs into a single PDF blob for unified printing.
 */
export async function mergeBatchPdfsForPrint(
  docs: GeneratedBatchDocument[]
): Promise<{ blob: Blob; url: string }> {
  const validDocs = docs.filter((d) => d.blob);
  if (validDocs.length === 0) {
    throw new Error('인쇄할 서류가 없습니다.');
  }
  if (validDocs.length === 1 && validDocs[0].blob) {
    const url = URL.createObjectURL(validDocs[0].blob);
    return { blob: validDocs[0].blob, url };
  }

  const mergedPdf = await PDFDocument.create();
  for (const d of validDocs) {
    if (!d.blob) continue;
    const buf = await d.blob.arrayBuffer();
    const srcPdf = await PDFDocument.load(buf);
    const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
    for (const page of copiedPages) {
      mergedPdf.addPage(page);
    }
  }
  const bytes = await mergedPdf.save();
  const blob = new Blob(
    [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
    { type: 'application/pdf' }
  );
  return { blob, url: URL.createObjectURL(blob) };
}

export interface BatchDriveSaveResult {
  succeededKeys: string[];
  failed: Array<{ templateKey: string; displayName: string; error: string }>;
  folderId?: string;
  folderWebViewLink?: string;
}

/**
 * Saves clean generated PDFs to the customer's existing Google Drive folder and links them
 * as attachments on the task via addUnifiedFile.
 * Handles per-document errors so failed documents can be reported by name and retried.
 */
export async function saveBatchDocumentsToCustomerDrive(params: {
  docs: GeneratedBatchDocument[];
  task: Task;
  profile: UserProfile;
}): Promise<BatchDriveSaveResult> {
  const { docs, task, profile } = params;
  const succeededKeys: string[] = [];
  const failed: Array<{ templateKey: string; displayName: string; error: string }> =
    [];

  const validDocs = docs.filter((d) => d.blob);
  if (validDocs.length === 0) {
    return { succeededKeys, failed };
  }

  const customerId = (task.customerId || '').trim();
  const customerName = (task.customerName || '알수없음').trim();

  let targetFolderId = task.driveFolderId || '';
  let folderWebViewLink = task.driveFolderWebViewLink || '';

  if (!targetFolderId && customerId) {
    try {
      if (task.serialNumber) {
        const taskFolderRes = await ensureTaskFolderInDrive({
          customerId,
          taskId: task.id,
          serialNumber: task.serialNumber,
          taskContent: getTaskDriveFolderContent(task.taskContent, task.customTaskContent),
          customerName,
        });
        targetFolderId = taskFolderRes.driveFolderId;
        folderWebViewLink = taskFolderRes.driveFolderWebViewLink || '';
        await updateDoc(doc(db, 'tasks', task.id), {
          driveFolderId: taskFolderRes.driveFolderId,
          driveFolderWebViewLink: taskFolderRes.driveFolderWebViewLink,
          driveFolderName: taskFolderRes.driveFolderName,
        });
      } else {
        const custFolder = await ensureCustomerFolder(customerId, customerName);
        targetFolderId = custFolder.folderId || '';
      }
    } catch (folderErr: any) {
      const msg = folderErr?.message || '고객 드라이브 폴더를 준비하지 못했습니다.';
      return {
        succeededKeys: [],
        failed: validDocs.map((d) => ({
          templateKey: d.templateKey,
          displayName: d.displayName,
          error: msg,
        })),
      };
    }
  }

  const nowIso = new Date().toISOString();

  for (const docItem of validDocs) {
    try {
      if (!docItem.blob) throw new Error('생성된 PDF 파일이 없습니다.');
      const fileObj = new File([docItem.blob], docItem.fileName, {
        type: 'application/pdf',
      });

      const driveFile = await uploadFileToDrive(
        fileObj,
        '업무 제출서류',
        customerName,
        undefined,
        undefined,
        undefined,
        targetFolderId || undefined
      );

      if (!driveFile?.id) {
        throw new Error('Google Drive 업로드 결과를 받지 못했습니다.');
      }

      if (!targetFolderId && driveFile.folderId) {
        targetFolderId = driveFile.folderId;
        await updateDoc(doc(db, 'tasks', task.id), {
          driveFolderId: driveFile.folderId,
        });
      }

      await addUnifiedFile(
        {
          taskId: task.id,
          customerId,
          jobSeekerId: (task as any).foreignJobSeekerId || (task as any).jobSeekerId || '',
          managementNo: (task as any).managementNo || '',
          name: docItem.fileName,
          size: fileObj.size,
          type: 'application/pdf',
          data: driveFile.webViewLink || '',
          driveFileId: driveFile.id,
          driveFolderId: targetFolderId || driveFile.folderId || '',
          webViewLink: driveFile.webViewLink || '',
          category: docItem.displayName,
          uploadedById: profile.uid,
          uploadedByName: profile.displayName,
          uploadedAt: nowIso,
        },
        {
          uid: profile.uid,
          displayName: profile.displayName,
        }
      );

      succeededKeys.push(docItem.templateKey);
    } catch (err: any) {
      console.error(`[BatchDocument] Drive save failed for ${docItem.displayName}:`, err);
      failed.push({
        templateKey: docItem.templateKey,
        displayName: docItem.displayName,
        error: err?.message || '드라이브 저장 중 오류가 발생했습니다.',
      });
    }
  }

  return {
    succeededKeys,
    failed,
    folderId: targetFolderId || undefined,
    folderWebViewLink: folderWebViewLink || undefined,
  };
}
