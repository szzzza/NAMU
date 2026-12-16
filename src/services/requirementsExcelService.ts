import * as XLSX from 'xlsx';
import { doc, writeBatch, collection } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { TaskChecklist, ChecklistItem } from '../types';

export interface FormLinkItem {
  sourceDocumentId: string;
  requirementId: string;
  formId: string;
  formName: string;
  formFileName: string;
  formType: string;
  linkType: string;
  required: boolean;
  sortOrder: number;
  sourceFormId: string;
  targetFormId: string;
  mappingStatus: 'MATCHED' | 'NEEDS_MAPPING' | 'MULTIPLE_MATCHES';
}

export interface RequirementsRow {
  schemaVersion: number;
  sourceDocumentId: string;
  requirementId: string;
  choiceId: string;
  parentId: string;
  groupId: string;
  categoryId: string;
  sortOrder: number;
  depth: number;
  itemType: 'requirement' | 'document' | 'checklist_header';
  isSectionTitle: boolean;
  isWritableForm: boolean;
  isRequiredDocument: boolean;
  isRequired: boolean;
  requirementName: string;
  requirementDescription: string;
  documentName: string;
  documentDescription: string;
  conditionExpression: string;
  optionGroup: string;
  optionValue: string;
  formLinked: boolean;
  formId: string;
  formName: string;
  formFileName: string;
  formType: string;
  attachmentRequired: boolean;
  visible: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  extraJson: string;
}

/**
 * Requirements 컬럼 정의 및 한글 매핑 규격
 */
export interface ColumnDefinition {
  key: keyof RequirementsRow;
  label: string;
  required: boolean;
  group: 'mandatory' | 'content' | 'form' | 'hierarchy' | 'meta';
  description?: string;
}

export const REQUIREMENTS_COLUMN_DEFS: ColumnDefinition[] = [
  // 1. 필수 기본 항목
  { key: 'schemaVersion', label: '스키마버전', required: true, group: 'mandatory', description: '데이터 스키마 버전 (기본 1)' },
  { key: 'sourceDocumentId', label: '원본문서ID', required: true, group: 'mandatory', description: '체크리스트 문서 고유 ID' },
  { key: 'requirementId', label: '요건ID', required: true, group: 'mandatory', description: '항목 고유 ID' },
  { key: 'itemType', label: '항목유형', required: true, group: 'mandatory', description: 'requirement 또는 document' },
  { key: 'isSectionTitle', label: '구분제목', required: true, group: 'mandatory', description: '구분(헤더) 여부 (TRUE/FALSE)' },
  { key: 'isWritableForm', label: '작성서류', required: true, group: 'mandatory', description: '작성 서식 여부 (TRUE/FALSE)' },
  { key: 'isRequiredDocument', label: '제출서류', required: true, group: 'mandatory', description: '제출/첨부서류 여부 (TRUE/FALSE)' },
  { key: 'isRequired', label: '필수', required: true, group: 'mandatory', description: '필수 항목 여부 (TRUE/FALSE)' },

  // 2. 내용 필드
  { key: 'requirementName', label: '요건명', required: false, group: 'content', description: '요건 항목 텍스트' },
  { key: 'requirementDescription', label: '요건설명', required: false, group: 'content', description: '요건 상세 설명' },
  { key: 'documentName', label: '제출서류명', required: false, group: 'content', description: '제출서류 텍스트' },
  { key: 'documentDescription', label: '제출서류설명', required: false, group: 'content', description: '제출서류 상세 설명' },
  { key: 'categoryId', label: '카테고리ID', required: false, group: 'content', description: '업무 카테고리' },

  // 3. 서식 연동
  { key: 'formLinked', label: '서식연동여부', required: false, group: 'form', description: '서식 연동 여부 (TRUE/FALSE)' },
  { key: 'formId', label: '서식ID', required: false, group: 'form', description: '연동 서식 고유 ID' },
  { key: 'formName', label: '서식명', required: false, group: 'form', description: '연동 서식명' },
  { key: 'formFileName', label: '서식파일명', required: false, group: 'form', description: '연동 서식 파일명' },
  { key: 'formType', label: '서식유형', required: false, group: 'form', description: '서식 파일 유형 (PDF 등)' },
  { key: 'attachmentRequired', label: '첨부필수', required: false, group: 'form', description: '첨부 필수 여부 (TRUE/FALSE)' },

  // 4. 계층 및 택일
  { key: 'choiceId', label: '택일ID', required: false, group: 'hierarchy', description: '택일 그룹 ID' },
  { key: 'parentId', label: '상위ID', required: false, group: 'hierarchy', description: '상위 요건 ID' },
  { key: 'groupId', label: '그룹ID', required: false, group: 'hierarchy', description: '그룹 식별자' },
  { key: 'conditionExpression', label: '조건식', required: false, group: 'hierarchy', description: '조건 표현식' },
  { key: 'optionGroup', label: '택일그룹', required: false, group: 'hierarchy', description: '선택 그룹' },
  { key: 'optionValue', label: '택일값', required: false, group: 'hierarchy', description: '선택 값' },

  // 5. 순서 및 메타
  { key: 'sortOrder', label: '표시순서', required: false, group: 'meta', description: '표시 정렬 순서' },
  { key: 'depth', label: '계층깊이', required: false, group: 'meta', description: '트리 계층 깊이 (0부터 시작)' },
  { key: 'visible', label: '표시여부', required: false, group: 'meta', description: '표시 여부 (TRUE/FALSE)' },
  { key: 'enabled', label: '활성여부', required: false, group: 'meta', description: '활성 여부 (TRUE/FALSE)' },
  { key: 'createdAt', label: '생성일', required: false, group: 'meta', description: '생성 일시' },
  { key: 'updatedAt', label: '수정일', required: false, group: 'meta', description: '수정 일시' },
  { key: 'extraJson', label: '기타데이터', required: false, group: 'meta', description: '기타 확장 JSON 데이터' },
];

/**
 * FormLinks 컬럼 정의 및 한글 매핑 규격
 */
export const FORM_LINKS_COLUMN_DEFS = [
  { key: 'sourceDocumentId', label: '원본문서ID', required: true },
  { key: 'requirementId', label: '요건ID', required: true },
  { key: 'formId', label: '서식ID', required: false },
  { key: 'formName', label: '서식명', required: false },
  { key: 'formFileName', label: '서식파일명', required: false },
  { key: 'formType', label: '서식유형', required: false },
  { key: 'linkType', label: '연동유형', required: false },
  { key: 'required', label: '필수', required: false },
  { key: 'sortOrder', label: '표시순서', required: false },
  { key: 'sourceFormId', label: '원본서식ID', required: false },
  { key: 'targetFormId', label: '대상서식ID', required: false },
  { key: 'mappingStatus', label: '매핑상태', required: false },
] as const;

/**
 * Requirements Row를 한글 헤더 객체로 변환
 */
export const convertRequirementsRowToKorean = (row: RequirementsRow): Record<string, any> => {
  const result: Record<string, any> = {};
  for (const def of REQUIREMENTS_COLUMN_DEFS) {
    result[def.label] = (row as any)[def.key];
  }
  return result;
};

/**
 * FormLink Item을 한글 헤더 객체로 변환
 */
export const convertFormLinkItemToKorean = (item: FormLinkItem): Record<string, any> => {
  const result: Record<string, any> = {};
  for (const def of FORM_LINKS_COLUMN_DEFS) {
    result[def.label] = (item as any)[def.key];
  }
  return result;
};

/**
 * Excel 파일의 컬럼 목록을 기반으로 자동 매핑 생성 (한글 우선)
 */
export const getAutoColumnMapping = (fileColumns: string[]): Record<string, string> => {
  const mapping: Record<string, string> = {};
  const lowerFileCols = fileColumns.map((c) => ({ original: c, lower: c.trim().toLowerCase() }));

  REQUIREMENTS_COLUMN_DEFS.forEach((def) => {
    // 1순위: 한글 라벨 정확히 일치
    const matchKorean = lowerFileCols.find((c) => c.lower === def.label.toLowerCase());
    if (matchKorean) {
      mapping[def.key] = matchKorean.original;
      return;
    }

    // 2순위: 영문 키 정확히 일치
    const matchEnglish = lowerFileCols.find((c) => c.lower === (def.key as string).toLowerCase());
    if (matchEnglish) {
      mapping[def.key] = matchEnglish.original;
      return;
    }

    // 3순위: 포함 관계 (한글 우선)
    const partialKorean = lowerFileCols.find((c) => c.lower.includes(def.label.toLowerCase()));
    if (partialKorean) {
      mapping[def.key] = partialKorean.original;
      return;
    }

    const partialEnglish = lowerFileCols.find((c) => c.lower.includes((def.key as string).toLowerCase()));
    if (partialEnglish) {
      mapping[def.key] = partialEnglish.original;
      return;
    }

    // 매핑 없음
    mapping[def.key] = '';
  });

  return mapping;
};

export interface ValidationIssue {
  type: 'error' | 'warning';
  step: string;
  message: string;
  rowNumber?: number;
  sourceDocumentId?: string;
  requirementId?: string;
}

export interface ImportPreviewItem {
  sourceDocumentId: string;
  taskContent: string;
  category: string;
  visaCode?: string;
  requirementsCount: number;
  documentsCount: number;
  status: 'NEW' | 'UPDATE' | 'UNCHANGED' | 'CONFLICT';
  formNeedsMappingCount: number;
  removedReqCount: number;
  removedDocCount: number;
  unlinkedFormCount: number;
  checklistObject: TaskChecklist;
}

export interface ImportPreviewResult {
  isValid: boolean;
  validationIssues: ValidationIssue[];
  totalRequirementsCount: number;
  totalFormsCount: number;
  summary: {
    totalItems: number;
    newCount: number;
    updateCount: number;
    unchangedCount: number;
    conflictCount: number;
    errorCount: number;
    needsMappingCount: number;
    totalRemovedReqCount: number;
    totalRemovedDocCount: number;
    totalUnlinkedFormCount: number;
  };
  previewItems: ImportPreviewItem[];
  reconstructedChecklists: TaskChecklist[];
}

export interface ImportExecutionResult {
  success: boolean;
  totalReadItems: number;
  newAddedCount: number;
  updatedCount: number;
  unchangedCount: number;
  skippedCount: number;
  errorCount: number;
  needsMappingCount: number;
  message: string;
}

// Format date for filename: NAMU_requirements_YYYYMMDD_HHmm.xlsx
const formatExportDate = (): string => {
  const d = new Date();
  const yyyy = d.getFullYear();
  const MM = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const HH = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `NAMU_requirements_${yyyy}${MM}${dd}_${HH}${mm}.xlsx`;
};

// Calculate item depth in tree hierarchy
const calculateDepth = (parentId: string): number => {
  if (!parentId) return 0;
  const parts = parentId.split('@').filter(Boolean);
  return parts.length > 0 ? parts.length : 1;
};

/**
 * 1. Excel Export Function
 * Exports all task_checklists data into an xlsx file with 4 sheets:
 * Requirements, FormLinks, Metadata, ImportGuide
 */
export const exportRequirementsToExcel = (
  checklists: TaskChecklist[],
  templates: any[] = []
): void => {
  const templateMap = new Map<string, any>();
  templates.forEach((t) => {
    if (t.id) templateMap.set(t.id, t);
  });

  const requirementsRows: RequirementsRow[] = [];
  const formLinksRows: FormLinkItem[] = [];

  checklists.forEach((chk) => {
    const docId = chk.id || `doc_${Date.now()}`;
    const categoryId = chk.category || '출입국(VISA)';
    const taskContent = chk.taskContent || '';
    const visaCode = chk.visaCode || '';
    const createdAt = chk.createdAt || new Date().toISOString();
    const updatedAt = chk.updatedAt || new Date().toISOString();

    const docBaseExtra = {
      taskContent,
      visaCode,
      maxExtensionPeriod: chk.maxExtensionPeriod || '',
      defaultFee: chk.defaultFee || 0,
    };

    // Helper to process checklist item
    const processItem = (
      item: ChecklistItem,
      idx: number,
      itemType: 'requirement' | 'document'
    ) => {
      const template = item.templateId ? templateMap.get(item.templateId) : null;

      const formId = item.templateId || '';
      const formName = template?.name || template?.title || '';
      const formFileName = template?.fileName || template?.pdfFileName || '';
      const formType = template?.type || template?.category || 'PDF';

      const parentId = item.requiredIfGroupId || '';
      const depth = calculateDepth(parentId);

      const extraJsonObj = {
        ...docBaseExtra,
        _itemExtra: {
          _group: item._group,
          _isCommonInGroup: item._isCommonInGroup,
        },
      };

      const reqRow: RequirementsRow = {
        schemaVersion: 1,
        sourceDocumentId: docId,
        requirementId: item.id || `${itemType}_${idx}`,
        choiceId: item.groupId || '',
        parentId,
        groupId: item.groupId || '',
        categoryId,
        sortOrder: idx + 1,
        depth,
        itemType,
        isSectionTitle: Boolean(item.isHeader),
        isWritableForm: Boolean(item.isWrittenDoc),
        isRequiredDocument: itemType === 'document' ? true : Boolean(item.isAttachedDoc),
        isRequired: Boolean(item.isMandatory),
        requirementName: itemType === 'requirement' ? item.text || '' : '',
        requirementDescription: itemType === 'requirement' ? item.description || '' : '',
        documentName: itemType === 'document' ? item.text || '' : '',
        documentDescription: itemType === 'document' ? item.description || '' : '',
        conditionExpression: item.requiredIfGroupId || '',
        optionGroup: item.groupId || '',
        optionValue: '',
        formLinked: Boolean(formId),
        formId,
        formName,
        formFileName,
        formType: formId ? formType : '',
        attachmentRequired: Boolean(item.isAttachedDoc),
        visible: true,
        enabled: true,
        createdAt,
        updatedAt,
        extraJson: JSON.stringify(extraJsonObj),
      };

      requirementsRows.push(reqRow);

      if (formId) {
        formLinksRows.push({
          sourceDocumentId: docId,
          requirementId: item.id,
          formId,
          formName,
          formFileName,
          formType,
          linkType: 'template',
          required: Boolean(item.isMandatory),
          sortOrder: idx + 1,
          sourceFormId: formId,
          targetFormId: formId,
          mappingStatus: template ? 'MATCHED' : 'NEEDS_MAPPING',
        });
      }
    };

    // Requirements items
    if (chk.requirements && chk.requirements.length > 0) {
      chk.requirements.forEach((req, idx) => processItem(req, idx, 'requirement'));
    }

    // Documents items
    if (chk.requiredDocuments && chk.requiredDocuments.length > 0) {
      chk.requiredDocuments.forEach((docItem, idx) => processItem(docItem, idx, 'document'));
    }

    // If checklist is empty of items, add a placeholder checklist header row
    if (
      (!chk.requirements || chk.requirements.length === 0) &&
      (!chk.requiredDocuments || chk.requiredDocuments.length === 0)
    ) {
      requirementsRows.push({
        schemaVersion: 1,
        sourceDocumentId: docId,
        requirementId: `hdr_${docId}`,
        choiceId: '',
        parentId: '',
        groupId: '',
        categoryId,
        sortOrder: 1,
        depth: 0,
        itemType: 'checklist_header',
        isSectionTitle: true,
        isWritableForm: false,
        isRequiredDocument: false,
        isRequired: false,
        requirementName: taskContent,
        requirementDescription: '',
        documentName: '',
        documentDescription: '',
        conditionExpression: '',
        optionGroup: '',
        optionValue: '',
        formLinked: false,
        formId: '',
        formName: '',
        formFileName: '',
        formType: '',
        attachmentRequired: false,
        visible: true,
        enabled: true,
        createdAt,
        updatedAt,
        extraJson: JSON.stringify(docBaseExtra),
      });
    }
  });

  // Create Metadata Sheet
  const metadataData = [
    { 속성: '스키마버전', 값: 1, Property: 'schemaVersion', Value: 1 },
    { 속성: '내보내기유형', 값: 'NAMU_REQUIREMENTS', Property: 'exportType', Value: 'NAMU_REQUIREMENTS' },
    { 속성: '내보내기일시', 값: new Date().toISOString(), Property: 'exportedAt', Value: new Date().toISOString() },
    { 속성: '출처앱', 값: 'NAMU', Property: 'sourceApp', Value: 'NAMU' },
    { 속성: '출처프로젝트', 값: 'ai-studio-namu', Property: 'sourceProject', Value: 'ai-studio-namu' },
    { 속성: '출처버전', 값: '1.0.0', Property: 'sourceVersion', Value: '1.0.0' },
    { 속성: '전체요건수', 값: requirementsRows.length, Property: 'totalRequirements', Value: requirementsRows.length },
    { 속성: '전체서식연동수', 값: formLinksRows.length, Property: 'totalForms', Value: formLinksRows.length },
    { 속성: '내보내기모드', 값: 'full', Property: 'exportMode', Value: 'full' },
  ];

  // Create ImportGuide Sheet
  const guideData = [
    {
      섹션: '시트 구성',
      설명: '1. Requirements: 전체 요건 및 제출서류 항목 데이터 (한글 헤더 지원)\n2. FormLinks: 서식 연동 매핑 정보\n3. Metadata: 파일 내보내기 메타데이터\n4. ImportGuide: 가져오기 지침 및 설명',
    },
    {
      섹션: '컬럼 한글화 규격',
      설명: 'Requirements 시트와 FormLinks 시트는 사용자 편의를 위해 한글 헤더(원본문서ID, 요건ID, 항목유형, 구분제목, 작성서류, 제출서류, 필수 등)를 사용하며, 기존 영문 헤더와도 100% 호환됩니다.',
    },
    {
      섹션: '가져오기 모드 (Import Modes)',
      설명: '1. 안전 병합 (기본값): 동일 ID는 업데이트, 신규 항목은 추가, 기존 항목 유지\n2. 추가만: 기존 데이터 수정 없이 신규 항목만 추가\n3. 전체 교체: 현재 요건 및 제출서류 설정을 본 엑셀 기준으로 전체 교체',
    },
    {
      섹션: '서식 매핑 우선순위 (Form Mapping)',
      설명: '1. 서식ID(formId) 일치\n2. 서식명(formName) 일치\n3. 서식파일명(formFileName) 일치\n4. 매핑 실패 시 "서식 연결 필요" 상태로 처리',
    },
    {
      섹션: '데이터 보존 지침',
      설명: '원본문서ID, 요건ID, 택일ID, 상위ID 등 관계 식별자와 체크박스 상태(TRUE/FALSE), 한글, 줄바꿈, 특수문자가 완벽하게 보존됩니다.',
    },
  ];

  const wb = XLSX.utils.book_new();

  // 사용자 화면용 한글 헤더로 변환하여 시트 생성
  const koreanRequirementsRows = requirementsRows.map(convertRequirementsRowToKorean);
  const koreanFormLinksRows = formLinksRows.map(convertFormLinkItemToKorean);

  const wsRequirements = XLSX.utils.json_to_sheet(koreanRequirementsRows);
  const wsFormLinks = XLSX.utils.json_to_sheet(koreanFormLinksRows);
  const wsMetadata = XLSX.utils.json_to_sheet(metadataData);
  const wsGuide = XLSX.utils.json_to_sheet(guideData);

  XLSX.utils.book_append_sheet(wb, wsRequirements, 'Requirements');
  XLSX.utils.book_append_sheet(wb, wsFormLinks, 'FormLinks');
  XLSX.utils.book_append_sheet(wb, wsMetadata, 'Metadata');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'ImportGuide');

  const fileName = formatExportDate();
  XLSX.writeFile(wb, fileName);
};

/**
 * Helper to safely convert cell value to boolean
 */
const parseBooleanCell = (val: any): boolean => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'y' || s === 'yes' || s === '예';
  }
  return false;
};

/**
 * Excel 파일의 시트 및 Requirements 컬럼 목록을 즉시 추출
 */
export const extractExcelHeaders = async (file: File): Promise<{
  sheets: string[];
  requirementsColumns: string[];
  hasMetadata: boolean;
  hasRequirements: boolean;
}> => {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const sheets = workbook.SheetNames;
  const hasRequirements = sheets.includes('Requirements');
  const hasMetadata = sheets.includes('Metadata');
  let requirementsColumns: string[] = [];

  if (hasRequirements) {
    const sheet = workbook.Sheets['Requirements'];
    const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    if (rows.length > 0) {
      requirementsColumns = Object.keys(rows[0]);
    }
  }

  return {
    sheets,
    requirementsColumns,
    hasMetadata,
    hasRequirements,
  };
};

/**
 * Requirements Row를 한글/영문/사용자 매핑으로부터 내부 영문 필드로 정규화
 */
const normalizeRequirementsRow = (
  rawRow: any,
  customMapping?: Record<string, string>
): RequirementsRow => {
  const rawKeys = Object.keys(rawRow);
  const lowerKeyMap = new Map<string, string>();
  rawKeys.forEach((k) => lowerKeyMap.set(k.trim().toLowerCase(), k));

  const getValue = (key: keyof RequirementsRow, label: string): any => {
    // 1. 사용자 커스텀 매핑이 지정된 경우 최우선 적용
    if (customMapping && customMapping[key] !== undefined) {
      const mappedCol = customMapping[key];
      if (!mappedCol) return undefined; // '매핑 안 함' 선택
      return rawRow[mappedCol];
    }

    // 2. 정확한 한글 라벨 일치
    if (rawRow[label] !== undefined) return rawRow[label];

    // 3. 정확한 영문 키 일치
    if (rawRow[key as string] !== undefined) return rawRow[key as string];

    // 4. 대소문자/공백 무시 한글 라벨 일치
    const matchedKoreanKey = lowerKeyMap.get(label.toLowerCase());
    if (matchedKoreanKey) return rawRow[matchedKoreanKey];

    // 5. 대소문자/공백 무시 영문 키 일치
    const matchedEnglishKey = lowerKeyMap.get((key as string).toLowerCase());
    if (matchedEnglishKey) return rawRow[matchedEnglishKey];

    return undefined;
  };

  const schemaVersion = Number(getValue('schemaVersion', '스키마버전') || 1);
  const sourceDocumentId = String(getValue('sourceDocumentId', '원본문서ID') ?? '').trim();
  const requirementId = String(getValue('requirementId', '요건ID') ?? '').trim();
  const choiceId = String(getValue('choiceId', '택일ID') ?? '').trim();
  const parentId = String(getValue('parentId', '상위ID') ?? '').trim();
  const groupId = String(getValue('groupId', '그룹ID') ?? '').trim();
  const categoryId = String(getValue('categoryId', '카테고리ID') ?? '').trim();
  const sortOrder = Number(getValue('sortOrder', '표시순서') ?? 0);
  const depth = Number(getValue('depth', '계층깊이') ?? 0);
  const itemType = (String(getValue('itemType', '항목유형') ?? '').trim() || 'requirement') as any;
  const isSectionTitle = parseBooleanCell(getValue('isSectionTitle', '구분제목'));
  const isWritableForm = parseBooleanCell(getValue('isWritableForm', '작성서류'));
  const isRequiredDocument = parseBooleanCell(getValue('isRequiredDocument', '제출서류'));
  const isRequired = parseBooleanCell(getValue('isRequired', '필수'));
  const requirementName = String(getValue('requirementName', '요건명') ?? '').trim();
  const requirementDescription = String(getValue('requirementDescription', '요건설명') ?? '').trim();
  const documentName = String(getValue('documentName', '제출서류명') ?? '').trim();
  const documentDescription = String(getValue('documentDescription', '제출서류설명') ?? '').trim();
  const conditionExpression = String(getValue('conditionExpression', '조건식') ?? '').trim();
  const optionGroup = String(getValue('optionGroup', '택일그룹') ?? '').trim();
  const optionValue = String(getValue('optionValue', '택일값') ?? '').trim();
  const formLinked = parseBooleanCell(getValue('formLinked', '서식연동여부'));
  const formId = String(getValue('formId', '서식ID') ?? '').trim();
  const formName = String(getValue('formName', '서식명') ?? '').trim();
  const formFileName = String(getValue('formFileName', '서식파일명') ?? '').trim();
  const formType = String(getValue('formType', '서식유형') ?? '').trim();
  const attachmentRequired = parseBooleanCell(getValue('attachmentRequired', '첨부필수'));
  const visible = getValue('visible', '표시여부') !== undefined ? parseBooleanCell(getValue('visible', '표시여부')) : true;
  const enabled = getValue('enabled', '활성여부') !== undefined ? parseBooleanCell(getValue('enabled', '활성여부')) : true;
  const createdAt = String(getValue('createdAt', '생성일') ?? '').trim();
  const updatedAt = String(getValue('updatedAt', '수정일') ?? '').trim();
  const extraJson = String(getValue('extraJson', '기타데이터') ?? '').trim();

  return {
    schemaVersion,
    sourceDocumentId,
    requirementId,
    choiceId,
    parentId,
    groupId,
    categoryId,
    sortOrder,
    depth,
    itemType,
    isSectionTitle,
    isWritableForm,
    isRequiredDocument,
    isRequired,
    requirementName,
    requirementDescription,
    documentName,
    documentDescription,
    conditionExpression,
    optionGroup,
    optionValue,
    formLinked,
    formId,
    formName,
    formFileName,
    formType,
    attachmentRequired,
    visible,
    enabled,
    createdAt,
    updatedAt,
    extraJson,
  };
};

/**
 * FormLinks Row를 한글/영문 헤더로부터 내부 영문 필드로 정규화
 */
const normalizeFormLinkItem = (rawRow: any): FormLinkItem => {
  const getVal = (key: string, label: string) => {
    if (rawRow[label] !== undefined) return rawRow[label];
    if (rawRow[key] !== undefined) return rawRow[key];
    return '';
  };

  return {
    sourceDocumentId: String(getVal('sourceDocumentId', '원본문서ID')).trim(),
    requirementId: String(getVal('requirementId', '요건ID')).trim(),
    formId: String(getVal('formId', '서식ID')).trim(),
    formName: String(getVal('formName', '서식명')).trim(),
    formFileName: String(getVal('formFileName', '서식파일명')).trim(),
    formType: String(getVal('formType', '서식유형')).trim(),
    linkType: String(getVal('linkType', '연동유형')).trim(),
    required: parseBooleanCell(getVal('required', '필수')),
    sortOrder: Number(getVal('sortOrder', '표시순서') || 0),
    sourceFormId: String(getVal('sourceFormId', '원본서식ID')).trim(),
    targetFormId: String(getVal('targetFormId', '대상서식ID')).trim(),
    mappingStatus: (String(getVal('mappingStatus', '매핑상태')).trim() || 'NEEDS_MAPPING') as any,
  };
};

/**
 * 2. Excel Import Parsing & 10-Step Validation
 * Supports both Korean and English headers with custom mapping overrides
 */
export const parseAndValidateRequirementsExcel = async (
  file: File,
  existingChecklists: TaskChecklist[],
  existingTemplates: any[],
  customColumnMapping?: Record<string, string>
): Promise<ImportPreviewResult> => {
  const issues: ValidationIssue[] = [];

  // Step 1: xlsx 파일 여부
  if (!file.name.toLowerCase().endsWith('.xlsx') && !file.name.toLowerCase().endsWith('.xls')) {
    issues.push({
      type: 'error',
      step: 'Step 1: xlsx 파일 여부',
      message: '업로드된 파일이 .xlsx 확장자의 Excel 파일이 아닙니다.',
    });
    return {
      isValid: false,
      validationIssues: issues,
      totalRequirementsCount: 0,
      totalFormsCount: 0,
      summary: {
        totalItems: 0,
        newCount: 0,
        updateCount: 0,
        unchangedCount: 0,
        conflictCount: 0,
        errorCount: 1,
        needsMappingCount: 0,
        totalRemovedReqCount: 0,
        totalRemovedDocCount: 0,
        totalUnlinkedFormCount: 0,
      },
      previewItems: [],
      reconstructedChecklists: [],
    };
  }

  let workbook: XLSX.WorkBook;
  try {
    const arrayBuffer = await file.arrayBuffer();
    workbook = XLSX.read(arrayBuffer, { type: 'array' });
  } catch (err) {
    issues.push({
      type: 'error',
      step: 'Step 1: xlsx 파일 읽기',
      message: `Excel 파일 파싱 오류: ${err instanceof Error ? err.message : String(err)}`,
    });
    return {
      isValid: false,
      validationIssues: issues,
      totalRequirementsCount: 0,
      totalFormsCount: 0,
      summary: {
        totalItems: 0,
        newCount: 0,
        updateCount: 0,
        unchangedCount: 0,
        conflictCount: 0,
        errorCount: 1,
        needsMappingCount: 0,
        totalRemovedReqCount: 0,
        totalRemovedDocCount: 0,
        totalUnlinkedFormCount: 0,
      },
      previewItems: [],
      reconstructedChecklists: [],
    };
  }

  // Step 2: Metadata 시트 존재
  const hasMetadataSheet = workbook.SheetNames.includes('Metadata');
  if (!hasMetadataSheet) {
    issues.push({
      type: 'error',
      step: 'Step 2: Metadata 시트 검증',
      message: 'Metadata 시트가 발견되지 않았습니다. NAMU에서 내보낸 올바른 Excel 파일인지 확인하세요.',
    });
  }

  // Step 3: schemaVersion 확인
  let schemaVersion = 1;
  if (hasMetadataSheet) {
    const metaSheet = workbook.Sheets['Metadata'];
    const metaRows: any[] = XLSX.utils.sheet_to_json(metaSheet);
    const verObj = metaRows.find(
      (r) =>
        r.Property === 'schemaVersion' ||
        r.property === 'schemaVersion' ||
        r.속성 === '스키마버전' ||
        r['속성'] === '스키마버전'
    );
    if (verObj) {
      schemaVersion = Number(verObj.Value || verObj.value || verObj.값 || verObj['값'] || 1);
    }
  }

  // Step 4: Requirements 시트 존재
  const hasRequirementsSheet = workbook.SheetNames.includes('Requirements');
  if (!hasRequirementsSheet) {
    issues.push({
      type: 'error',
      step: 'Step 4: Requirements 시트 검증',
      message: 'Requirements 시트가 발견되지 않았습니다. 파일 구성을 확인하세요.',
    });
    return {
      isValid: false,
      validationIssues: issues,
      totalRequirementsCount: 0,
      totalFormsCount: 0,
      summary: {
        totalItems: 0,
        newCount: 0,
        updateCount: 0,
        unchangedCount: 0,
        conflictCount: 0,
        errorCount: issues.length,
        needsMappingCount: 0,
        totalRemovedReqCount: 0,
        totalRemovedDocCount: 0,
        totalUnlinkedFormCount: 0,
      },
      previewItems: [],
      reconstructedChecklists: [],
    };
  }

  const reqSheet = workbook.Sheets['Requirements'];
  const rawReqRows: any[] = XLSX.utils.sheet_to_json(reqSheet, { defval: '' });

  // Step 5: 필수 컬럼 확인 (한글 헤더, 영문 키, 또는 사용자 매핑 검증)
  const requiredDefs = REQUIREMENTS_COLUMN_DEFS.filter((d) => d.required);
  if (rawReqRows.length > 0) {
    const firstRowKeys = Object.keys(rawReqRows[0]);
    const missingDefs: ColumnDefinition[] = [];

    requiredDefs.forEach((def) => {
      // 사용자 커스텀 매핑이 있는 경우
      if (customColumnMapping && customColumnMapping[def.key] !== undefined) {
        if (!customColumnMapping[def.key]) {
          missingDefs.push(def); // '매핑 안 함' 처리됨
        }
        return;
      }
      // 시트 내 한글 라벨 또는 영문 키 존재 여부 확인
      const hasKorean = firstRowKeys.some((k) => k.trim().toLowerCase() === def.label.toLowerCase());
      const hasEnglish = firstRowKeys.some((k) => k.trim().toLowerCase() === (def.key as string).toLowerCase());
      if (!hasKorean && !hasEnglish) {
        missingDefs.push(def);
      }
    });

    if (missingDefs.length > 0) {
      const missingLabels = missingDefs.map((d) => `${d.label} (${d.key})`);
      issues.push({
        type: 'error',
        step: 'Step 5: 필수 컬럼 확인',
        message: `Requirements 시트에 필수 컬럼이 누락되었습니다: ${missingLabels.join(', ')}`,
      });
    }
  } else {
    issues.push({
      type: 'warning',
      step: 'Step 5: 필수 컬럼 확인',
      message: 'Requirements 시트에 데이터 행이 존재하지 않습니다.',
    });
  }

  // Row 정규화: 한글/영문/커스텀 매핑을 표준 RequirementsRow로 변환
  const reqRows: RequirementsRow[] = rawReqRows.map((raw) =>
    normalizeRequirementsRow(raw, customColumnMapping)
  );

  // Step 6: Boolean 타입 및 데이터 파싱 & Step 7: ID 중복 확인
  const seenRequirementKeys = new Set<string>();
  let needsMappingCountTotal = 0;

  reqRows.forEach((row, rowIdx) => {
    const rowNum = rowIdx + 2; // 1-based header offset
    const docId = String(row.sourceDocumentId || '').trim();
    const reqId = String(row.requirementId || '').trim();

    if (!docId) {
      issues.push({
        type: 'error',
        step: 'Step 7: ID 유효성 확인',
        rowNumber: rowNum,
        message: `${rowNum}행: sourceDocumentId가 비어있습니다.`,
      });
    }

    if (!reqId) {
      issues.push({
        type: 'error',
        step: 'Step 7: ID 유효성 확인',
        rowNumber: rowNum,
        message: `${rowNum}행: requirementId가 비어있습니다.`,
      });
    }

    const uniqueKey = `${docId}__${reqId}`;
    if (seenRequirementKeys.has(uniqueKey)) {
      issues.push({
        type: 'error',
        step: 'Step 7: ID 중복 확인',
        rowNumber: rowNum,
        sourceDocumentId: docId,
        requirementId: reqId,
        message: `${rowNum}행: 중복된 ID (sourceDocumentId: ${docId}, requirementId: ${reqId})가 존재합니다.`,
      });
    } else {
      seenRequirementKeys.add(uniqueKey);
    }
  });

  // Form matching lookup map
  const templateById = new Map<string, any>();
  const templateByName = new Map<string, any>();
  const templateByFileName = new Map<string, any>();

  existingTemplates.forEach((t) => {
    if (t.id) templateById.set(t.id, t);
    const nameKey = (t.name || t.title || '').trim().toLowerCase();
    if (nameKey) templateByName.set(nameKey, t);
    const fileNameKey = (t.fileName || t.pdfFileName || '').trim().toLowerCase();
    if (fileNameKey) templateByFileName.set(fileNameKey, t);
  });

  // Reconstruct TaskChecklist documents from Excel rows
  const checklistMap = new Map<string, {
    sourceDocumentId: string;
    category: string;
    taskContent: string;
    visaCode?: string;
    maxExtensionPeriod?: string;
    defaultFee?: number;
    createdAt: string;
    updatedAt: string;
    needsMappingCount: number;
    requirements: Array<{ item: ChecklistItem; sortOrder: number; depth: number }>;
    requiredDocuments: Array<{ item: ChecklistItem; sortOrder: number; depth: number }>;
  }>();

  reqRows.forEach((row, rowIdx) => {
    const rowNum = rowIdx + 2;
    const docId = String(row.sourceDocumentId || '').trim();
    if (!docId) return;

    let extraData: any = {};
    if (row.extraJson) {
      try {
        extraData = JSON.parse(String(row.extraJson));
      } catch (e) {
        // ignore JSON parse error
      }
    }

    const category = String(row.categoryId || extraData.category || '출입국(VISA)').trim();
    const reqName = String(row.requirementName || '').trim();
    const docName = String(row.documentName || '').trim();
    const taskContent = extraData.taskContent || reqName || docName || `업무_${docId}`;
    const visaCode = extraData.visaCode || row.optionValue || '';
    const maxExtensionPeriod = extraData.maxExtensionPeriod || '';
    const defaultFee = Number(extraData.defaultFee || 0);
    const createdAt = String(row.createdAt || new Date().toISOString());
    const updatedAt = String(row.updatedAt || new Date().toISOString());

    if (!checklistMap.has(docId)) {
      checklistMap.set(docId, {
        sourceDocumentId: docId,
        category,
        taskContent,
        visaCode,
        maxExtensionPeriod,
        defaultFee,
        createdAt,
        updatedAt,
        needsMappingCount: 0,
        requirements: [],
        requiredDocuments: [],
      });
    }

    const entry = checklistMap.get(docId)!;
    if (extraData.taskContent) entry.taskContent = extraData.taskContent;
    if (extraData.visaCode) entry.visaCode = extraData.visaCode;

    const reqId = String(row.requirementId || `item_${rowIdx}`).trim();
    const itemType = String(row.itemType || '').toLowerCase();

    if (itemType === 'checklist_header') {
      // Header row for empty checklists, no sub-item to add
      return;
    }

    const isHeader = parseBooleanCell(row.isSectionTitle);
    const isWrittenDoc = parseBooleanCell(row.isWritableForm);
    const isAttachedDoc = parseBooleanCell(row.isRequiredDocument);
    const isMandatory = parseBooleanCell(row.isRequired);

    const formIdVal = String(row.formId || '').trim();
    const formNameVal = String(row.formName || '').trim().toLowerCase();
    const formFileNameVal = String(row.formFileName || '').trim().toLowerCase();

    let matchedFormId = '';
    let formMappingStatus: 'MATCHED' | 'NEEDS_MAPPING' = 'MATCHED';

    if (formIdVal || formNameVal || formFileNameVal) {
      // Priority 1: formId
      if (formIdVal && templateById.has(formIdVal)) {
        matchedFormId = formIdVal;
      } else if (formNameVal && templateByName.has(formNameVal)) {
        // Priority 2: formName
        matchedFormId = templateByName.get(formNameVal).id;
      } else if (formFileNameVal && templateByFileName.has(formFileNameVal)) {
        // Priority 3: formFileName
        matchedFormId = templateByFileName.get(formFileNameVal).id;
      } else {
        // Priority 4: NEEDS_MAPPING
        formMappingStatus = 'NEEDS_MAPPING';
        needsMappingCountTotal++;
        entry.needsMappingCount += 1;
        issues.push({
          type: 'warning',
          step: 'Step 10: 서식 연동 확인',
          rowNumber: rowNum,
          sourceDocumentId: docId,
          requirementId: reqId,
          message: `${rowNum}행: 지정된 서식(${formNameVal || formIdVal || formFileNameVal})을 찾을 수 없어 '서식 연결 필요' 상태로 지정되었습니다.`,
        });
      }
    }

    const text = itemType === 'document' ? docName || reqName : reqName || docName;
    const description = itemType === 'document' ? String(row.documentDescription || '') : String(row.requirementDescription || '');
    const groupId = String(row.choiceId || row.groupId || row.optionGroup || '').trim();
    const requiredIfGroupId = String(row.parentId || row.conditionExpression || '').trim();
    const sortOrder = Number(row.sortOrder || rowIdx + 1);
    const depth = Number(row.depth || calculateDepth(requiredIfGroupId));

    const itemObj: ChecklistItem = {
      id: reqId,
      text,
      description,
      isMandatory,
      groupId: groupId || undefined,
      requiredIfGroupId: requiredIfGroupId || undefined,
      templateId: matchedFormId || undefined,
      isHeader,
      isWrittenDoc,
      isAttachedDoc,
      _group: extraData._itemExtra?._group,
      _isCommonInGroup: extraData._itemExtra?._isCommonInGroup,
    };

    if (itemType === 'document') {
      entry.requiredDocuments.push({ item: itemObj, sortOrder, depth });
    } else {
      entry.requirements.push({ item: itemObj, sortOrder, depth });
    }
  });

  const canonicalizeChecklistItem = (item: ChecklistItem) => ({
    id: item.id || '',
    text: item.text || '',
    description: item.description || '',
    isMandatory: Boolean(item.isMandatory),
    groupId: item.groupId || '',
    requiredIfGroupId: item.requiredIfGroupId || '',
    templateId: item.templateId || '',
    isHeader: Boolean(item.isHeader),
    isWrittenDoc: Boolean(item.isWrittenDoc),
    isAttachedDoc: Boolean(item.isAttachedDoc),
    _group: item._group || '',
    _isCommonInGroup: Boolean(item._isCommonInGroup),
  });

  // Existing checklist ID map for status comparison
  const existingChecklistMap = new Map<string, TaskChecklist>();
  existingChecklists.forEach((c) => existingChecklistMap.set(c.id, c));

  const previewItems: ImportPreviewItem[] = [];
  const reconstructedChecklists: TaskChecklist[] = [];

  let newCount = 0;
  let updateCount = 0;
  let unchangedCount = 0;
  let conflictCount = 0;
  let totalRemovedReqCount = 0;
  let totalRemovedDocCount = 0;
  let totalUnlinkedFormCount = 0;

  checklistMap.forEach((data, docId) => {
    // Sort requirements and requiredDocuments by sortOrder
    data.requirements.sort((a, b) => a.sortOrder - b.sortOrder);
    data.requiredDocuments.sort((a, b) => a.sortOrder - b.sortOrder);

    const existingObj = existingChecklistMap.get(docId);

    const checklistObj: TaskChecklist = {
      id: docId,
      category: data.category,
      taskContent: data.taskContent,
      visaCode: data.visaCode,
      maxExtensionPeriod: data.maxExtensionPeriod,
      defaultFee: data.defaultFee,
      requirements: data.requirements.map((r) => r.item),
      requiredDocuments: data.requiredDocuments.map((d) => d.item),
      createdAt: existingObj?.createdAt || data.createdAt,
      updatedAt: new Date().toISOString(),
    };

    reconstructedChecklists.push(checklistObj);

    let status: 'NEW' | 'UPDATE' | 'UNCHANGED' | 'CONFLICT' = 'NEW';
    const needsMappingCount = data.needsMappingCount;
    let removedReqCount = 0;
    let removedDocCount = 0;
    let unlinkedFormCount = 0;

    if (!existingObj) {
      status = 'NEW';
      newCount++;
    } else {
      const existingReqs = (existingObj.requirements || []).map(canonicalizeChecklistItem);
      const nextReqs = (checklistObj.requirements || []).map(canonicalizeChecklistItem);
      const existingDocs = (existingObj.requiredDocuments || []).map(canonicalizeChecklistItem);
      const nextDocs = (checklistObj.requiredDocuments || []).map(canonicalizeChecklistItem);

      const isIdentical =
        JSON.stringify(existingReqs) === JSON.stringify(nextReqs) &&
        JSON.stringify(existingDocs) === JSON.stringify(nextDocs) &&
        (existingObj.taskContent || '') === (checklistObj.taskContent || '') &&
        (existingObj.category || '') === (checklistObj.category || '') &&
        (existingObj.visaCode || '') === (checklistObj.visaCode || '') &&
        (existingObj.maxExtensionPeriod || '') === (checklistObj.maxExtensionPeriod || '') &&
        Number(existingObj.defaultFee || 0) === Number(checklistObj.defaultFee || 0);

      if (isIdentical) {
        status = 'UNCHANGED';
        unchangedCount++;
      } else {
        status = 'UPDATE';
        updateCount++;

        const nextReqMap = new Map<string, ChecklistItem>();
        checklistObj.requirements.forEach((r) => nextReqMap.set(r.id, r));
        const nextDocMap = new Map<string, ChecklistItem>();
        checklistObj.requiredDocuments.forEach((d) => nextDocMap.set(d.id, d));

        (existingObj.requirements || []).forEach((oldReq) => {
          const matched = nextReqMap.get(oldReq.id);
          if (!matched) {
            removedReqCount++;
            if (oldReq.templateId) unlinkedFormCount++;
          } else if (oldReq.templateId && !matched.templateId) {
            unlinkedFormCount++;
          }
        });

        (existingObj.requiredDocuments || []).forEach((oldDoc) => {
          const matched = nextDocMap.get(oldDoc.id);
          if (!matched) {
            removedDocCount++;
            if (oldDoc.templateId) unlinkedFormCount++;
          } else if (oldDoc.templateId && !matched.templateId) {
            unlinkedFormCount++;
          }
        });

        totalRemovedReqCount += removedReqCount;
        totalRemovedDocCount += removedDocCount;
        totalUnlinkedFormCount += unlinkedFormCount;
      }
    }

    previewItems.push({
      sourceDocumentId: docId,
      taskContent: checklistObj.taskContent,
      category: checklistObj.category || '출입국(VISA)',
      visaCode: checklistObj.visaCode,
      requirementsCount: checklistObj.requirements.length,
      documentsCount: checklistObj.requiredDocuments.length,
      status,
      formNeedsMappingCount: needsMappingCount,
      removedReqCount,
      removedDocCount,
      unlinkedFormCount,
      checklistObject: checklistObj,
    });
  });

  const hasErrors = issues.some((i) => i.type === 'error');

  return {
    isValid: !hasErrors,
    validationIssues: issues,
    totalRequirementsCount: reqRows.length,
    totalFormsCount: workbook.SheetNames.includes('FormLinks')
      ? XLSX.utils.sheet_to_json(workbook.Sheets['FormLinks']).length
      : 0,
    summary: {
      totalItems: reconstructedChecklists.length,
      newCount,
      updateCount,
      unchangedCount,
      conflictCount,
      errorCount: issues.filter((i) => i.type === 'error').length,
      needsMappingCount: needsMappingCountTotal,
      totalRemovedReqCount,
      totalRemovedDocCount,
      totalUnlinkedFormCount,
    },
    previewItems,
    reconstructedChecklists,
  };
};

/**
 * 3. Execute Requirements Import via Firebase Batch Writes
 */
export const executeRequirementsImport = async (
  previewResult: ImportPreviewResult,
  importMode: 'merge' | 'addOnly' | 'replace',
  existingChecklists: TaskChecklist[]
): Promise<ImportExecutionResult> => {
  try {
    const existingMap = new Map<string, TaskChecklist>();
    existingChecklists.forEach((c) => existingMap.set(c.id, c));

    const previewStatusMap = new Map<string, ImportPreviewItem['status']>();
    previewResult.previewItems.forEach((p) => {
      previewStatusMap.set(p.sourceDocumentId, p.status);
    });

    let toWrite: TaskChecklist[] = [];
    let toDeleteIds: string[] = [];

    let newAddedCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    let skippedCount = 0;

    if (importMode === 'replace') {
      // Full Replace Mode: delete all existing task_checklists, write all reconstructed
      toDeleteIds = existingChecklists.map((c) => c.id);
      toWrite = previewResult.reconstructedChecklists;
      newAddedCount = previewResult.reconstructedChecklists.length;
    } else if (importMode === 'addOnly') {
      // Add Only Mode: write only non-existing checklists
      previewResult.reconstructedChecklists.forEach((chk) => {
        if (!existingMap.has(chk.id)) {
          toWrite.push(chk);
          newAddedCount++;
        } else {
          skippedCount++;
        }
      });
    } else {
      // Safe Merge Mode [Default]: update changed existing, skip UNCHANGED, add new, keep target-only
      previewResult.reconstructedChecklists.forEach((chk) => {
        if (!existingMap.has(chk.id)) {
          toWrite.push(chk);
          newAddedCount++;
        } else if (previewStatusMap.get(chk.id) === 'UNCHANGED') {
          unchangedCount++;
        } else {
          toWrite.push(chk);
          updatedCount++;
        }
      });
    }

    // Perform Firebase Batch Write (Chunked by 400 operations to stay below 500 limit)
    const BATCH_SIZE = 400;

    // 1. Delete batch execution if replace mode
    if (toDeleteIds.length > 0) {
      for (let i = 0; i < toDeleteIds.length; i += BATCH_SIZE) {
        const chunk = toDeleteIds.slice(i, i + BATCH_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          batch.delete(doc(db, 'task_checklists', id));
        });
        await batch.commit();
      }
    }

    // 2. Set/Update batch execution
    if (toWrite.length > 0) {
      for (let i = 0; i < toWrite.length; i += BATCH_SIZE) {
        const chunk = toWrite.slice(i, i + BATCH_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((chk) => {
          const docRef = doc(db, 'task_checklists', chk.id);
          // Clean data before writing to Firestore
          const cleanObj = JSON.parse(JSON.stringify(chk));
          batch.set(docRef, cleanObj, { merge: true });
        });
        await batch.commit();
      }
    }

    return {
      success: true,
      totalReadItems: previewResult.reconstructedChecklists.length,
      newAddedCount,
      updatedCount,
      unchangedCount,
      skippedCount,
      errorCount: 0,
      needsMappingCount: previewResult.summary.needsMappingCount,
      message: '가져오기가 성공적으로 완료되었습니다.',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'task_checklists');
    return {
      success: false,
      totalReadItems: previewResult.reconstructedChecklists.length,
      newAddedCount: 0,
      updatedCount: 0,
      unchangedCount: 0,
      skippedCount: 0,
      errorCount: 1,
      needsMappingCount: previewResult.summary.needsMappingCount,
      message: `Firestore 가져오기 실패: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
};
