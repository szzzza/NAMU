import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Check,
  Copy,
  Download,
  Edit2,
  FileSpreadsheet,
  Globe,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import * as XLSX from 'xlsx';
import {
  ImmigrationOfficeType,
  UserProfile,
  WorkContact,
  WorkContactCategory,
  WorkContactJurisdiction,
  WorkContactPhone,
} from '../types';
import {
  BatchUpsertItem,
  batchUpsertWorkContacts,
  createWorkContact,
  deleteWorkContact,
  fetchWorkContacts,
  subscribeWorkContactsCache,
  updateWorkContact,
  WorkContactInput,
} from '../services/workContactsService';
import {
  cleanTelHref,
  formatJurisdiction,
  IMMIGRATION_OFFICE_TYPES,
  KOREA_SIDO_LIST,
  normalizeSido,
  parseJurisdictionsCell,
  parsePhonesCell,
  serializeJurisdictions,
  serializePhones,
} from '../utils/immigrationJurisdictionUtils';
import ConfirmModal from './ConfirmModal';
import Toast from './Toast';
import AgencyCounterBadge from './AgencyCounterBadge';
import { cn } from '../lib/utils';
import { can } from '../utils/menuPermissionUtils';

interface WorkContactsProps {
  profile: UserProfile;
}

interface ParsedImportRow {
  rowNumber: number;
  status: 'create' | 'update' | 'error';
  reason: string;
  targetId?: string;
  input?: WorkContactInput;
  rawOrgName: string;
  rawDept: string;
  rawOfficeType?: string;
  rawJurisdictions?: string;
  rawPhones: string;
  rawAgencyCounterDays?: string;
  rawAgencyCounterHours?: string;
  rawAgencyCounterNote?: string;
}

const SUPER_ADMIN_EMAILS = ['sangyeon.kor@gmail.com', 'mp.sangyeon@gmail.com'];

function normalizeKeyPart(val?: string): string {
  return String(val || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function getHeaderCellValue(row: Record<string, any>, aliases: string[]): string {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const target = alias.replace(/\s+/g, '').toLowerCase();
    const matchedKey = keys.find(
      (k) => k.replace(/\s+/g, '').toLowerCase() === target
    );
    if (matchedKey !== undefined && row[matchedKey] !== undefined && row[matchedKey] !== null) {
      return String(row[matchedKey]).trim();
    }
  }
  return '';
}

function hasHeaderAlias(normalizedHeaders: Set<string>, aliases: string[]): boolean {
  return aliases.some((alias) =>
    normalizedHeaders.has(alias.replace(/\s+/g, '').toLowerCase())
  );
}

export default function WorkContacts({ profile }: WorkContactsProps) {
  const [contacts, setContacts] = useState<WorkContact[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<WorkContactCategory>('government');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    type: 'success' | 'error' | 'info';
  } | null>(null);

  // Create/Edit Modal state
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingContact, setEditingContact] = useState<WorkContact | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [formOrgName, setFormOrgName] = useState<string>('');
  const [formDepartment, setFormDepartment] = useState<string>('');
  const [formDuties, setFormDuties] = useState<string>('');
  const [formAddress, setFormAddress] = useState<string>('');
  const [formMemo, setFormMemo] = useState<string>('');
  const [formPhones, setFormPhones] = useState<WorkContactPhone[]>([
    { label: '대표전화', number: '' },
  ]);
  const [formOfficeType, setFormOfficeType] = useState<ImmigrationOfficeType>('');
  const [formJurisdictions, setFormJurisdictions] = useState<WorkContactJurisdiction[]>([]);
  const [formAgencyCounterDays, setFormAgencyCounterDays] = useState<string>('');
  const [formAgencyCounterHours, setFormAgencyCounterHours] = useState<string>('');
  const [formAgencyCounterNote, setFormAgencyCounterNote] = useState<string>('');
  const [newJurSido, setNewJurSido] = useState<string>('서울특별시');
  const [newJurSigungu, setNewJurSigungu] = useState<string>('');

  // Delete Confirm state
  const [deleteTarget, setDeleteTarget] = useState<WorkContact | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Excel Import Modal state
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canCreate = can(profile, 'work-contacts', 'create');
  const canEdit = can(profile, 'work-contacts', 'edit');
  const canExport = can(profile, 'work-contacts', 'export');
  const canDelete =
    can(profile, 'work-contacts', 'delete') &&
    (profile.role === 'admin' ||
      profile.role === 'manager' ||
      SUPER_ADMIN_EMAILS.includes((profile.email || '').toLowerCase()));

  useEffect(() => {
    let mounted = true;
    const unsubscribe = subscribeWorkContactsCache((list) => {
      if (mounted) {
        setContacts(list);
      }
    });

    fetchWorkContacts()
      .then((list) => {
        if (mounted) {
          setContacts(list);
        }
      })
      .catch(() => {
        if (mounted) {
          setToast({
            message: '업무연락처를 불러오는 중 오류가 발생했습니다.',
            type: 'error',
          });
        }
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const list = await fetchWorkContacts({ forceRefresh: true });
      setContacts(list);
      setToast({ message: '최신 연락처 목록을 불러왔습니다.', type: 'success' });
    } catch {
      setToast({ message: '새로고침에 실패했습니다.', type: 'error' });
    } finally {
      setIsRefreshing(false);
    }
  };

  const tabCounts = useMemo(() => {
    let gov = 0;
    let imm = 0;
    let job = 0;
    contacts.forEach((c) => {
      if (c.category === 'immigration') imm += 1;
      else if (c.category === 'jobcenter') job += 1;
      else gov += 1;
    });
    return { government: gov, immigration: imm, jobcenter: job };
  }, [contacts]);

  const tabContacts = useMemo(
    () => contacts.filter((c) => c.category === activeTab),
    [contacts, activeTab]
  );

  const filteredContacts = useMemo(() => {
    const rawQuery = searchTerm.trim().toLowerCase();
    if (!rawQuery) return tabContacts;

    const digitQuery = rawQuery.replace(/[^\d]/g, '');

    return tabContacts.filter((c) => {
      const textParts: string[] = [
        c.organizationName || '',
        c.department || '',
        c.duties || '',
        c.address || '',
        c.memo || '',
        c.officeType || '',
        c.agencyCounterDays || '',
        c.agencyCounterHours || '',
        c.agencyCounterNote || '',
        ...(c.phones || []).flatMap((p) => [p.label || '', p.number || '']),
        ...(c.jurisdictions || []).flatMap((j) => [
          j.sido || '',
          j.sigungu || '',
          formatJurisdiction(j),
        ]),
      ];

      if (textParts.some((part) => part.toLowerCase().includes(rawQuery))) {
        return true;
      }

      if (digitQuery.length >= 2) {
        const hasPhoneDigitMatch = (c.phones || []).some((p) =>
          String(p.number || '')
            .replace(/[^\d]/g, '')
            .includes(digitQuery)
        );
        if (hasPhoneDigitMatch) return true;
      }

      return false;
    });
  }, [tabContacts, searchTerm]);

  const handleCopyNumber = async (number: string, key: string) => {
    try {
      await navigator.clipboard.writeText(number);
      setCopiedKey(key);
      setToast({ message: `번호가 복사되었습니다: ${number}`, type: 'success' });
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      setToast({ message: '복사에 실패했습니다.', type: 'error' });
    }
  };

  const openCreateModal = () => {
    if (!canCreate) {
      setToast({ message: '연락처 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    setEditingContact(null);
    setFormOrgName('');
    setFormDepartment('');
    setFormDuties('');
    setFormAddress('');
    setFormMemo('');
    setFormPhones([{ label: '대표전화', number: '' }]);
    setFormOfficeType('');
    setFormJurisdictions([]);
    setFormAgencyCounterDays('');
    setFormAgencyCounterHours('');
    setFormAgencyCounterNote('');
    setNewJurSido('서울특별시');
    setNewJurSigungu('');
    setIsFormOpen(true);
  };

  const openEditModal = (contact: WorkContact) => {
    if (!canEdit) {
      setToast({ message: '연락처 수정 권한이 없습니다.', type: 'error' });
      return;
    }
    setEditingContact(contact);
    setFormOrgName(contact.organizationName || '');
    setFormDepartment(contact.department || '');
    setFormDuties(contact.duties || '');
    setFormAddress(contact.address || '');
    setFormMemo(contact.memo || '');
    setFormPhones(
      contact.phones && contact.phones.length > 0
        ? contact.phones.map((p) => ({ label: p.label || '', number: p.number || '' }))
        : [{ label: '대표전화', number: '' }]
    );
    setFormOfficeType(contact.officeType || '');
    setFormJurisdictions(
      (contact.jurisdictions || []).map((j) => ({
        sido: normalizeSido(j.sido),
        sigungu: j.sigungu || '',
      }))
    );
    setFormAgencyCounterDays(contact.agencyCounterDays || '');
    setFormAgencyCounterHours(contact.agencyCounterHours || '');
    setFormAgencyCounterNote(contact.agencyCounterNote || '');
    setNewJurSido('서울특별시');
    setNewJurSigungu('');
    setIsFormOpen(true);
  };

  const handleAddPhoneRow = () => {
    setFormPhones((prev) => [...prev, { label: '', number: '' }]);
  };

  const handleUpdatePhoneRow = (
    idx: number,
    field: 'label' | 'number',
    value: string
  ) => {
    setFormPhones((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const handleRemovePhoneRow = (idx: number) => {
    setFormPhones((prev) =>
      prev.length <= 1
        ? [{ label: '대표전화', number: '' }]
        : prev.filter((_, i) => i !== idx)
    );
  };

  const handleAddJurisdiction = () => {
    const sido = normalizeSido(newJurSido);
    if (!sido) return;

    const rawSigungu = newJurSigungu.trim();
    const sigunguList = rawSigungu
      ? rawSigungu
          .split(/[,;\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [''];

    setFormJurisdictions((prev) => {
      const next = [...prev];
      const existingKeys = new Set(
        next.map((j) => `${normalizeSido(j.sido)}|${(j.sigungu || '').trim()}`)
      );
      for (const sg of sigunguList) {
        const key = `${sido}|${sg}`;
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          next.push({ sido, sigungu: sg });
        }
      }
      return next;
    });
    setNewJurSigungu('');
  };

  const handleRemoveJurisdiction = (idx: number) => {
    setFormJurisdictions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingContact ? !canEdit : !canCreate) {
      setToast({ message: editingContact ? '연락처 수정 권한이 없습니다.' : '연락처 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    const orgName = formOrgName.trim();
    if (!orgName) {
      setToast({ message: '기관명을 입력해 주세요.', type: 'error' });
      return;
    }

    const cleanedPhones = formPhones
      .map((p) => ({
        label: p.label.trim() || '대표전화',
        number: p.number.trim(),
      }))
      .filter((p) => p.number.length > 0);

    const category: WorkContactCategory = editingContact
      ? editingContact.category
      : activeTab;

    const input: WorkContactInput = {
      category,
      organizationName: orgName,
      department: formDepartment.trim(),
      duties: formDuties.trim(),
      address: formAddress.trim(),
      memo: formMemo.trim(),
      phones: cleanedPhones,
      officeType: category === 'immigration' ? formOfficeType : '',
      jurisdictions:
        category === 'immigration' || category === 'jobcenter'
          ? formJurisdictions
          : [],
      agencyCounterDays:
        category === 'immigration' ? formAgencyCounterDays.trim() : '',
      agencyCounterHours:
        category === 'immigration' ? formAgencyCounterHours.trim() : '',
      agencyCounterNote:
        category === 'immigration' ? formAgencyCounterNote.trim() : '',
    };

    setIsSaving(true);
    try {
      if (editingContact) {
        await updateWorkContact(editingContact.id, input, profile.uid);
        setToast({ message: '연락처가 수정되었습니다.', type: 'success' });
      } else {
        await createWorkContact(input, profile.uid);
        setToast({ message: '연락처가 등록되었습니다.', type: 'success' });
      }
      setIsFormOpen(false);
    } catch {
      setToast({ message: '저장 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!canDelete) {
      setToast({ message: '연락처 삭제 권한이 없습니다.', type: 'error' });
      setDeleteTarget(null);
      return;
    }
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteWorkContact(deleteTarget.id);
      setToast({ message: '연락처가 삭제되었습니다.', type: 'success' });
      setDeleteTarget(null);
    } catch {
      setToast({ message: '삭제 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  // Excel Export
  const handleExportExcel = () => {
    if (!canExport) {
      setToast({ message: '엑셀 내보내기 권한이 없습니다.', type: 'error' });
      return;
    }
    const isImmigration = activeTab === 'immigration';
    const isJobCenter = activeTab === 'jobcenter';
    const headers = isImmigration
      ? [
          'ID',
          '기관명',
          '구분',
          '부서',
          '담당 업무',
          '주소',
          '관할구역',
          '연락처',
          '메모',
          '대행창구 요일',
          '대행창구 시간',
          '대행창구 비고',
        ]
      : isJobCenter
        ? ['ID', '기관명', '부서', '담당 업무', '주소', '연락처', '메모', '관할구역']
        : ['ID', '기관명', '부서', '담당 업무', '주소', '연락처', '메모'];

    const rows = tabContacts.map((c) => {
      if (isImmigration) {
        return {
          ID: c.id,
          기관명: c.organizationName || '',
          구분: c.officeType || '',
          부서: c.department || '',
          '담당 업무': c.duties || '',
          주소: c.address || '',
          관할구역: serializeJurisdictions(c.jurisdictions),
          연락처: serializePhones(c.phones),
          메모: c.memo || '',
          '대행창구 요일': c.agencyCounterDays || '',
          '대행창구 시간': c.agencyCounterHours || '',
          '대행창구 비고': c.agencyCounterNote || '',
        };
      }
      if (isJobCenter) {
        return {
          ID: c.id,
          기관명: c.organizationName || '',
          부서: c.department || '',
          '담당 업무': c.duties || '',
          주소: c.address || '',
          연락처: serializePhones(c.phones),
          메모: c.memo || '',
          관할구역: serializeJurisdictions(c.jurisdictions),
        };
      }
      return {
        ID: c.id,
        기관명: c.organizationName || '',
        부서: c.department || '',
        '담당 업무': c.duties || '',
        주소: c.address || '',
        연락처: serializePhones(c.phones),
        메모: c.memo || '',
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers });
    worksheet['!cols'] = isImmigration
      ? [
          { wch: 22 },
          { wch: 24 },
          { wch: 10 },
          { wch: 18 },
          { wch: 24 },
          { wch: 36 },
          { wch: 40 },
          { wch: 34 },
          { wch: 24 },
          { wch: 14 },
          { wch: 16 },
          { wch: 18 },
        ]
      : isJobCenter
        ? [
            { wch: 22 },
            { wch: 24 },
            { wch: 18 },
            { wch: 24 },
            { wch: 36 },
            { wch: 34 },
            { wch: 24 },
            { wch: 40 },
          ]
        : [
            { wch: 22 },
            { wch: 24 },
            { wch: 18 },
            { wch: 24 },
            { wch: 36 },
            { wch: 34 },
            { wch: 24 },
          ];

    const workbook = XLSX.utils.book_new();
    const sheetName = isImmigration
      ? '출입국'
      : isJobCenter
        ? '고용센터'
        : '공공기관(행정청)';
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    XLSX.writeFile(workbook, `업무연락처_${sheetName}_${today}.xlsx`);
    setToast({ message: 'Excel 파일을 내보냈습니다.', type: 'success' });
  };

  // Blank Template Download
  const handleDownloadBlankTemplate = () => {
    const isImmigration = activeTab === 'immigration';
    const isJobCenter = activeTab === 'jobcenter';
    const headers = isImmigration
      ? [
          'ID',
          '기관명',
          '구분',
          '부서',
          '담당 업무',
          '주소',
          '관할구역',
          '연락처',
          '메모',
          '대행창구 요일',
          '대행창구 시간',
          '대행창구 비고',
        ]
      : isJobCenter
        ? ['ID', '기관명', '부서', '담당 업무', '주소', '연락처', '메모', '관할구역']
        : ['ID', '기관명', '부서', '담당 업무', '주소', '연락처', '메모'];

    const worksheet = XLSX.utils.aoa_to_sheet([headers]);
    worksheet['!cols'] = isImmigration
      ? [
          { wch: 18 },
          { wch: 24 },
          { wch: 10 },
          { wch: 18 },
          { wch: 24 },
          { wch: 36 },
          { wch: 40 },
          { wch: 34 },
          { wch: 24 },
          { wch: 14 },
          { wch: 16 },
          { wch: 18 },
        ]
      : isJobCenter
        ? [
            { wch: 18 },
            { wch: 24 },
            { wch: 18 },
            { wch: 24 },
            { wch: 36 },
            { wch: 34 },
            { wch: 24 },
            { wch: 40 },
          ]
        : [
            { wch: 18 },
            { wch: 24 },
            { wch: 18 },
            { wch: 24 },
            { wch: 36 },
            { wch: 34 },
            { wch: 24 },
          ];

    const workbook = XLSX.utils.book_new();
    const sheetName = isImmigration
      ? '출입국_양식'
      : isJobCenter
        ? '고용센터_양식'
        : '공공기관_양식';
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    XLSX.writeFile(workbook, `업무연락처_${sheetName}.xlsx`);
  };

  // Excel Import Parsing
  const handleOpenImportModal = () => {
    if (!canCreate && !canEdit) {
      setToast({ message: '엑셀 가져오기 권한이 없습니다.', type: 'error' });
      return;
    }
    setImportFileName('');
    setImportRows([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setIsImportModalOpen(true);
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setToast({ message: '엑셀 시트를 찾을 수 없습니다.', type: 'error' });
        return;
      }
      const worksheet = workbook.Sheets[firstSheetName];
      const headerRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
      const normalizedHeaders = new Set<string>(
        (headerRows[0] || []).map((h) => String(h || '').replace(/\s+/g, '').toLowerCase())
      );
      const agencyDaysAliases = ['대행창구 요일', '대행창구요일'];
      const agencyHoursAliases = ['대행창구 시간', '대행창구시간'];
      const agencyNoteAliases = ['대행창구 비고', '대행창구비고'];
      const hasAgencyDaysCol = hasHeaderAlias(normalizedHeaders, agencyDaysAliases);
      const hasAgencyHoursCol = hasHeaderAlias(normalizedHeaders, agencyHoursAliases);
      const hasAgencyNoteCol = hasHeaderAlias(normalizedHeaders, agencyNoteAliases);

      const rawJson = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, {
        defval: '',
      });

      const isImmigration = activeTab === 'immigration';
      const hasJurisdictions =
        activeTab === 'immigration' || activeTab === 'jobcenter';
      const existingById = new Map<string, WorkContact>(
        contacts.map((c) => [c.id, c])
      );
      const existingByOrgDept = new Map<string, WorkContact>();
      tabContacts.forEach((c) => {
        const key = `${normalizeKeyPart(c.organizationName)}||${normalizeKeyPart(
          c.department
        )}`;
        if (!existingByOrgDept.has(key)) {
          existingByOrgDept.set(key, c);
        }
      });

      const seenTargetIds = new Set<string>();
      const seenNewKeys = new Set<string>();
      const parsed: ParsedImportRow[] = [];

      rawJson.forEach((row, idx) => {
        const rowNumber = idx + 2; // Excel row number (header = 1)
        const rawId = getHeaderCellValue(row, ['ID', 'id']);
        const rawOrgName = getHeaderCellValue(row, ['기관명', '관서명', '센터명']);
        const rawDept = getHeaderCellValue(row, ['부서', '부서명']);
        const rawDuties = getHeaderCellValue(row, ['담당 업무', '담당업무']);
        const rawAddress = getHeaderCellValue(row, ['주소']);
        const rawPhones = getHeaderCellValue(row, ['연락처', '전화번호']);
        const rawMemo = getHeaderCellValue(row, ['메모', '비고']);
        const rawOfficeType = getHeaderCellValue(row, ['구분']);
        const rawJurisdictions = getHeaderCellValue(row, ['관할구역', '관할']);
        const rawAgencyDays = hasAgencyDaysCol
          ? getHeaderCellValue(row, agencyDaysAliases)
          : '';
        const rawAgencyHours = hasAgencyHoursCol
          ? getHeaderCellValue(row, agencyHoursAliases)
          : '';
        const rawAgencyNote = hasAgencyNoteCol
          ? getHeaderCellValue(row, agencyNoteAliases)
          : '';

        // Skip completely empty rows
        if (
          !rawId &&
          !rawOrgName &&
          !rawDept &&
          !rawDuties &&
          !rawAddress &&
          !rawPhones &&
          !rawMemo &&
          !rawOfficeType &&
          !rawJurisdictions &&
          !rawAgencyDays &&
          !rawAgencyHours &&
          !rawAgencyNote
        ) {
          return;
        }

        if (!rawOrgName) {
          parsed.push({
            rowNumber,
            status: 'error',
            reason: '기관명이 비어 있습니다.',
            rawOrgName,
            rawDept,
            rawOfficeType,
            rawJurisdictions,
            rawPhones,
            rawAgencyCounterDays: hasAgencyDaysCol ? rawAgencyDays : undefined,
            rawAgencyCounterHours: hasAgencyHoursCol ? rawAgencyHours : undefined,
            rawAgencyCounterNote: hasAgencyNoteCol ? rawAgencyNote : undefined,
          });
          return;
        }

        if (
          isImmigration &&
          rawOfficeType &&
          !IMMIGRATION_OFFICE_TYPES.includes(rawOfficeType as any)
        ) {
          parsed.push({
            rowNumber,
            status: 'error',
            reason: '구분은 청, 사무소, 출장소 중 하나여야 합니다.',
            rawOrgName,
            rawDept,
            rawOfficeType,
            rawJurisdictions,
            rawPhones,
            rawAgencyCounterDays: hasAgencyDaysCol ? rawAgencyDays : undefined,
            rawAgencyCounterHours: hasAgencyHoursCol ? rawAgencyHours : undefined,
            rawAgencyCounterNote: hasAgencyNoteCol ? rawAgencyNote : undefined,
          });
          return;
        }

        const phones = parsePhonesCell(rawPhones);
        const jurisdictions = hasJurisdictions
          ? parseJurisdictionsCell(rawJurisdictions)
          : [];

        const input: WorkContactInput = {
          category: activeTab,
          organizationName: rawOrgName,
          department: rawDept,
          duties: rawDuties,
          address: rawAddress,
          memo: rawMemo,
          phones,
          officeType: isImmigration
            ? (rawOfficeType as ImmigrationOfficeType)
            : '',
          jurisdictions,
          agencyCounterDays: isImmigration && hasAgencyDaysCol ? rawAgencyDays : '',
          agencyCounterHours: isImmigration && hasAgencyHoursCol ? rawAgencyHours : '',
          agencyCounterNote: isImmigration && hasAgencyNoteCol ? rawAgencyNote : '',
        };

        let matched: WorkContact | undefined;
        let matchReason = '';

        if (rawId) {
          const byId = existingById.get(rawId);
          if (byId) {
            if (byId.category !== activeTab) {
              parsed.push({
                rowNumber,
                status: 'error',
                reason: '다른 탭에 등록된 ID입니다.',
                rawOrgName,
                rawDept,
                rawOfficeType,
                rawJurisdictions,
                rawPhones,
              });
              return;
            }
            matched = byId;
            matchReason = 'ID 일치 (갱신)';
          }
        } else {
          const compositeKey = `${normalizeKeyPart(rawOrgName)}||${normalizeKeyPart(
            rawDept
          )}`;
          const byKey = existingByOrgDept.get(compositeKey);
          if (byKey) {
            matched = byKey;
            matchReason = '기관명+부서 일치 (갱신)';
          }
        }

        if (matched) {
          if (seenTargetIds.has(matched.id)) {
            parsed.push({
              rowNumber,
              status: 'error',
              reason: '파일 내 동일한 기존 연락처가 중복되었습니다.',
              rawOrgName,
              rawDept,
              rawOfficeType,
              rawJurisdictions,
              rawPhones,
            });
            return;
          }
          seenTargetIds.add(matched.id);
          // Old files without agency counter columns keep existing values;
          // files that include the column clear the value when the cell is empty.
          const resolvedAgencyDays = isImmigration
            ? hasAgencyDaysCol
              ? rawAgencyDays
              : matched.agencyCounterDays || ''
            : '';
          const resolvedAgencyHours = isImmigration
            ? hasAgencyHoursCol
              ? rawAgencyHours
              : matched.agencyCounterHours || ''
            : '';
          const resolvedAgencyNote = isImmigration
            ? hasAgencyNoteCol
              ? rawAgencyNote
              : matched.agencyCounterNote || ''
            : '';
          parsed.push({
            rowNumber,
            status: 'update',
            reason: matchReason,
            targetId: matched.id,
            input: {
              ...input,
              // Preserve matched category if updated by ID
              category: matched.category,
              agencyCounterDays: resolvedAgencyDays,
              agencyCounterHours: resolvedAgencyHours,
              agencyCounterNote: resolvedAgencyNote,
            },
            rawOrgName,
            rawDept,
            rawOfficeType,
            rawJurisdictions,
            rawPhones,
            rawAgencyCounterDays: hasAgencyDaysCol ? rawAgencyDays : undefined,
            rawAgencyCounterHours: hasAgencyHoursCol ? rawAgencyHours : undefined,
            rawAgencyCounterNote: hasAgencyNoteCol ? rawAgencyNote : undefined,
          });
        } else {
          const newKey = `${normalizeKeyPart(rawOrgName)}||${normalizeKeyPart(rawDept)}`;
          if (seenNewKeys.has(newKey)) {
            parsed.push({
              rowNumber,
              status: 'error',
              reason: '파일 내 동일한 기관명+부서가 중복되었습니다.',
              rawOrgName,
              rawDept,
              rawOfficeType,
              rawJurisdictions,
              rawPhones,
            });
            return;
          }
          seenNewKeys.add(newKey);
          parsed.push({
            rowNumber,
            status: 'create',
            reason: '신규 등록',
            input,
            rawOrgName,
            rawDept,
            rawOfficeType,
            rawJurisdictions,
            rawPhones,
            rawAgencyCounterDays: hasAgencyDaysCol ? rawAgencyDays : undefined,
            rawAgencyCounterHours: hasAgencyHoursCol ? rawAgencyHours : undefined,
            rawAgencyCounterNote: hasAgencyNoteCol ? rawAgencyNote : undefined,
          });
        }
      });

      setImportRows(parsed);
      if (parsed.length === 0) {
        setToast({ message: '가져올 데이터가 없습니다.', type: 'info' });
      }
    } catch (err) {
      console.error('[WorkContacts] Excel parse error:', err);
      setToast({
        message: '엑셀 파일을 읽는 중 오류가 발생했습니다.',
        type: 'error',
      });
    }
  };

  const importSummary = useMemo(() => {
    let createCount = 0;
    let updateCount = 0;
    let errorCount = 0;
    importRows.forEach((r) => {
      if (r.status === 'create') createCount += 1;
      else if (r.status === 'update') updateCount += 1;
      else errorCount += 1;
    });
    return { createCount, updateCount, errorCount };
  }, [importRows]);

  const handleExecuteImport = async () => {
    if (!canCreate && !canEdit) {
      setToast({ message: '엑셀 가져오기 권한이 없습니다.', type: 'error' });
      return;
    }
    const validItems: BatchUpsertItem[] = importRows
      .filter((r) => {
        if (!r.input) return false;
        if (r.status === 'create') return canCreate;
        if (r.status === 'update') return canEdit;
        return false;
      })
      .map((r) => ({
        action: r.status === 'update' ? 'update' : 'create',
        targetId: r.targetId,
        input: r.input!,
      }));

    if (validItems.length === 0) return;

    setIsImporting(true);
    try {
      const result = await batchUpsertWorkContacts(validItems, profile.uid);
      setToast({
        message: `가져오기 완료: 신규 ${result.created}건, 갱신 ${result.updated}건`,
        type: 'success',
      });
      setIsImportModalOpen(false);
    } catch {
      setToast({
        message: '가져오기 저장 중 오류가 발생했습니다.',
        type: 'error',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-neutral-50 dark:bg-neutral-950 p-4 sm:p-8 overflow-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-900 dark:text-white">
            업무연락처
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            공공기관(행정청), 출입국, 고용센터 연락처와 관할구역을 관리합니다.
          </p>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            title="목록 새로고침"
            aria-label="목록 새로고침"
            className="p-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={18} className={cn(isRefreshing && 'animate-spin')} />
          </button>
          {canExport && (
            <button
              type="button"
              onClick={handleExportExcel}
              title="Excel 내보내기"
              aria-label="Excel 내보내기"
              className="p-2.5 bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer"
            >
              <Download size={20} />
            </button>
          )}
          {(canCreate || canEdit) && (
            <button
              type="button"
              onClick={handleOpenImportModal}
              title="Excel 가져오기"
              aria-label="Excel 가져오기"
              className="p-2.5 bg-sky-50 text-sky-600 dark:bg-sky-900/20 dark:text-sky-400 rounded-xl hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors cursor-pointer"
            >
              <Upload size={20} />
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={openCreateModal}
              title="연락처 등록"
              aria-label="연락처 등록"
              className="p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm shadow-blue-200 dark:shadow-none cursor-pointer"
            >
              <Plus size={20} />
            </button>
          )}
        </div>
      </div>

      {/* Main Card */}
      <div className="bg-white dark:bg-neutral-900 rounded-3xl shadow-sm border border-neutral-200 dark:border-neutral-800 flex flex-col flex-1 overflow-hidden">
        {/* Tabs + Search */}
        <div className="p-4 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="inline-flex flex-wrap bg-neutral-100 dark:bg-neutral-800 p-1 rounded-2xl self-start">
            <button
              type="button"
              onClick={() => setActiveTab('government')}
              className={cn(
                'px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 cursor-pointer',
                activeTab === 'government'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-xs'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
              )}
            >
              <Building2 size={15} />
              <span>공공기관(행정청)</span>
              <span className="text-xs font-semibold px-1.5 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                {tabCounts.government}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('immigration')}
              className={cn(
                'px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 cursor-pointer',
                activeTab === 'immigration'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-xs'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
              )}
            >
              <Globe size={15} />
              <span>출입국</span>
              <span className="text-xs font-semibold px-1.5 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                {tabCounts.immigration}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('jobcenter')}
              className={cn(
                'px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 cursor-pointer',
                activeTab === 'jobcenter'
                  ? 'bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white shadow-xs'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
              )}
            >
              <Briefcase size={15} />
              <span>고용센터</span>
              <span className="text-xs font-semibold px-1.5 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                {tabCounts.jobcenter}
              </span>
            </button>
          </div>

          <div className="relative w-full md:max-w-md">
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400"
              size={18}
            />
            <input
              type="text"
              placeholder="기관명, 부서, 담당 업무, 전화번호, 주소, 관할구역 검색..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-9 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200/70 dark:border-neutral-700 rounded-2xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Contact List */}
        <div className="flex-1 overflow-auto p-4 sm:p-6">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : filteredContacts.length === 0 ? (
            <div className="text-center py-16 text-neutral-500 dark:text-neutral-400 space-y-2">
              <Phone size={32} className="mx-auto text-neutral-300 dark:text-neutral-700" />
              <p className="text-sm font-medium">
                {searchTerm
                  ? '검색 조건에 맞는 연락처가 없습니다.'
                  : activeTab === 'immigration'
                    ? '등록된 출입국 관서 연락처가 없습니다.'
                    : activeTab === 'jobcenter'
                      ? '등록된 고용센터 연락처가 없습니다.'
                      : '등록된 공공기관(행정청) 연락처가 없습니다.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredContacts.map((contact) => (
                <div
                  key={contact.id}
                  className="bg-white dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700/80 rounded-2xl p-5 flex flex-col gap-3 hover:border-blue-300 dark:hover:border-blue-700 transition-colors"
                >
                  {/* Card Top */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-neutral-900 dark:text-white break-words">
                          {contact.organizationName}
                        </h3>
                        {contact.category === 'immigration' && contact.officeType && (
                          <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60 shrink-0">
                            {contact.officeType}
                          </span>
                        )}
                        {contact.department && (
                          <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-neutral-100 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200 shrink-0">
                            {contact.department}
                          </span>
                        )}
                        {contact.category === 'immigration' && (
                          <AgencyCounterBadge
                            days={contact.agencyCounterDays}
                            hours={contact.agencyCounterHours}
                            note={contact.agencyCounterNote}
                          />
                        )}
                      </div>
                      {contact.duties && (
                        <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1">
                          {contact.duties}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditModal(contact)}
                          title="수정"
                          className="p-1.5 text-neutral-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors cursor-pointer"
                        >
                          <Edit2 size={15} />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(contact)}
                          title="삭제"
                          className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Address */}
                  {contact.address && (
                    <div className="flex items-start gap-1.5 text-xs text-neutral-600 dark:text-neutral-300">
                      <MapPin size={14} className="shrink-0 mt-0.5 text-neutral-400" />
                      <span className="break-words">{contact.address}</span>
                    </div>
                  )}

                  {/* Jurisdictions (Immigration & JobCenter tabs) */}
                  {(contact.category === 'immigration' ||
                    contact.category === 'jobcenter') &&
                    contact.jurisdictions &&
                    contact.jurisdictions.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500">
                          관할구역 ({contact.jurisdictions.length})
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {contact.jurisdictions.map((j, jIdx) => (
                            <span
                              key={`${contact.id}-jur-${jIdx}`}
                              className="px-2 py-0.5 text-[11px] rounded-md bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border border-neutral-200/70 dark:border-neutral-700"
                            >
                              {formatJurisdiction(j)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Phones */}
                  {contact.phones && contact.phones.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-neutral-100 dark:border-neutral-700/60">
                      {contact.phones.map((phone, pIdx) => {
                        const copyId = `${contact.id}-${pIdx}`;
                        const telHref = cleanTelHref(phone.number);
                        return (
                          <div
                            key={copyId}
                            className="flex items-center justify-between gap-2 text-sm bg-neutral-50 dark:bg-neutral-900/60 px-3 py-1.5 rounded-xl"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 shrink-0">
                                {phone.label || '대표전화'}
                              </span>
                              {/* Mobile: tap to call */}
                              <a
                                href={`tel:${telHref}`}
                                className="md:hidden font-semibold text-blue-600 dark:text-blue-400 underline decoration-blue-300 truncate"
                              >
                                {phone.number}
                              </a>
                              {/* Desktop: plain text */}
                              <span className="hidden md:inline font-semibold text-neutral-900 dark:text-white truncate">
                                {phone.number}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyNumber(phone.number, copyId)}
                              title="번호 복사"
                              className="p-1.5 rounded-lg text-neutral-400 hover:text-blue-600 hover:bg-white dark:hover:bg-neutral-800 transition-colors shrink-0 cursor-pointer"
                            >
                              {copiedKey === copyId ? (
                                <Check size={14} className="text-emerald-500" />
                              ) : (
                                <Copy size={14} />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Memo */}
                  {contact.memo && (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-900/50 rounded-xl px-3 py-2 whitespace-pre-wrap break-words">
                      {contact.memo}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Modal */}
      <AnimatePresence>
        {isFormOpen && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl max-h-[90vh] rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden"
            >
              <div className="p-5 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <div>
                  <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
                    {editingContact ? '연락처 수정' : '연락처 등록'}
                  </h2>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                    {(editingContact ? editingContact.category : activeTab) === 'immigration'
                      ? '출입국 관서'
                      : (editingContact ? editingContact.category : activeTab) === 'jobcenter'
                        ? '고용센터'
                        : '공공기관(행정청)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="p-2 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={handleSaveForm}
                className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      기관명 <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formOrgName}
                      onChange={(e) => setFormOrgName(e.target.value)}
                      placeholder={
                        (editingContact ? editingContact.category : activeTab) === 'immigration'
                          ? '예: 서울출입국·외국인청'
                          : (editingContact ? editingContact.category : activeTab) === 'jobcenter'
                            ? '예: 서울강남고용센터'
                            : '예: 강남구청'
                      }
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    />
                  </div>

                  {(editingContact ? editingContact.category : activeTab) === 'immigration' ? (
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                        구분
                      </label>
                      <select
                        value={formOfficeType}
                        onChange={(e) =>
                          setFormOfficeType(e.target.value as ImmigrationOfficeType)
                        }
                        className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      >
                        <option value="">선택 안 함</option>
                        {IMMIGRATION_OFFICE_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                        부서
                      </label>
                      <input
                        type="text"
                        value={formDepartment}
                        onChange={(e) => setFormDepartment(e.target.value)}
                        placeholder={
                          (editingContact ? editingContact.category : activeTab) === 'jobcenter'
                            ? '예: 외국인력팀'
                            : '예: 민원여권과'
                        }
                        className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      />
                    </div>
                  )}
                </div>

                {(editingContact ? editingContact.category : activeTab) === 'immigration' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                        부서
                      </label>
                      <input
                        type="text"
                        value={formDepartment}
                        onChange={(e) => setFormDepartment(e.target.value)}
                        placeholder="예: 체류과"
                        className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                        담당 업무
                      </label>
                      <input
                        type="text"
                        value={formDuties}
                        onChange={(e) => setFormDuties(e.target.value)}
                        placeholder="예: 체류허가, 사증, 국적"
                        className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      />
                    </div>
                  </div>
                )}

                {(editingContact ? editingContact.category : activeTab) !== 'immigration' && (
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      담당 업무
                    </label>
                    <input
                      type="text"
                      value={formDuties}
                      onChange={(e) => setFormDuties(e.target.value)}
                      placeholder={
                        (editingContact ? editingContact.category : activeTab) === 'jobcenter'
                          ? '예: 고용허가제, 사업장 변경'
                          : '예: 인허가, 일반음식점 영업신고'
                      }
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    주소
                  </label>
                  <input
                    type="text"
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    placeholder="예: 서울특별시 양천구 목동동로 151"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                </div>

                {/* Phones */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      연락처
                    </label>
                    <button
                      type="button"
                      onClick={handleAddPhoneRow}
                      title="연락처 추가"
                      aria-label="연락처 추가"
                      className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  <div className="space-y-2">
                    {formPhones.map((row, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(e) =>
                            handleUpdatePhoneRow(idx, 'label', e.target.value)
                          }
                          placeholder="이름표 (예: 대표전화, 팩스)"
                          className="w-36 sm:w-44 p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                        />
                        <input
                          type="text"
                          value={row.number}
                          onChange={(e) =>
                            handleUpdatePhoneRow(idx, 'number', e.target.value)
                          }
                          placeholder="전화번호 (예: 02-1234-5678)"
                          className="flex-1 p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemovePhoneRow(idx)}
                          title="삭제"
                          className="p-2 text-neutral-400 hover:text-red-500 rounded-lg cursor-pointer"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Jurisdictions (Immigration & JobCenter tabs) */}
                {((editingContact ? editingContact.category : activeTab) === 'immigration' ||
                  (editingContact ? editingContact.category : activeTab) === 'jobcenter') && (
                  <div className="space-y-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      관할구역 (시·도 + 시·군·구)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={newJurSido}
                        onChange={(e) => setNewJurSido(e.target.value)}
                        className="sm:w-44 p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      >
                        {KOREA_SIDO_LIST.map((sido) => (
                          <option key={sido} value={sido}>
                            {sido}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={newJurSigungu}
                        onChange={(e) => setNewJurSigungu(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddJurisdiction();
                          }
                        }}
                        placeholder="시·군·구 (비우면 시·도 전체, 쉼표로 여러 개 가능)"
                        className="flex-1 p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddJurisdiction}
                        title="추가"
                        aria-label="추가"
                        className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
                      >
                        <Plus size={20} />
                      </button>
                    </div>
                    {formJurisdictions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {formJurisdictions.map((j, idx) => (
                          <span
                            key={`form-jur-${idx}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60"
                          >
                            {formatJurisdiction(j)}
                            <button
                              type="button"
                              onClick={() => handleRemoveJurisdiction(idx)}
                              className="text-blue-400 hover:text-red-500 cursor-pointer"
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Agency Counter Info (Immigration tab only) */}
                {(editingContact ? editingContact.category : activeTab) === 'immigration' && (
                  <div className="space-y-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                        대행기관 전용창구
                      </label>
                      <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                        비워두면 운영하지 않는 것으로 봅니다
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                          대행창구 요일
                        </label>
                        <input
                          type="text"
                          value={formAgencyCounterDays}
                          onChange={(e) => setFormAgencyCounterDays(e.target.value)}
                          maxLength={60}
                          placeholder="예: 월~금"
                          className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                          대행창구 시간
                        </label>
                        <input
                          type="text"
                          value={formAgencyCounterHours}
                          onChange={(e) => setFormAgencyCounterHours(e.target.value)}
                          maxLength={60}
                          placeholder="예: 09:00~12:00"
                          className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                          대행창구 비고
                        </label>
                        <input
                          type="text"
                          value={formAgencyCounterNote}
                          onChange={(e) => setFormAgencyCounterNote(e.target.value)}
                          maxLength={200}
                          placeholder="예: 시범 운영"
                          className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    메모
                  </label>
                  <textarea
                    rows={3}
                    value={formMemo}
                    onChange={(e) => setFormMemo(e.target.value)}
                    placeholder="참고 사항이나 민원 접수 팁 등을 입력하세요."
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white resize-none"
                  />
                </div>

                <div className="flex gap-3 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="flex-1 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 font-bold rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors text-sm disabled:opacity-50 cursor-pointer"
                  >
                    {isSaving ? '저장 중...' : editingContact ? '수정 완료' : '등록 완료'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Excel Import Modal */}
      <AnimatePresence>
        {isImportModalOpen && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-4xl max-h-[90vh] rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden"
            >
              <div className="p-5 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400 rounded-xl">
                    <FileSpreadsheet size={20} />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
                      Excel 가져오기 (
                      {activeTab === 'immigration'
                        ? '출입국'
                        : activeTab === 'jobcenter'
                          ? '고용센터'
                          : '공공기관(행정청)'}
                      )
                    </h2>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      ID 일치 시 갱신, ID가 없으면 기관명+부서 일치 시 갱신, 그 외는 신규 등록됩니다. 파일에 없는 기존 연락처는 삭제되지 않습니다.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="p-2 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
                {/* Format Guide & Blank Template Button */}
                <div className="bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/80 dark:border-neutral-700 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-neutral-600 dark:text-neutral-300 space-y-1">
                    <p className="font-bold text-neutral-800 dark:text-neutral-100">
                      열 구성:{' '}
                      {activeTab === 'immigration'
                        ? 'ID, 기관명, 구분, 부서, 담당 업무, 주소, 관할구역, 연락처, 메모, 대행창구 요일, 대행창구 시간, 대행창구 비고'
                        : activeTab === 'jobcenter'
                          ? 'ID, 기관명, 부서, 담당 업무, 주소, 연락처, 메모, 관할구역'
                          : 'ID, 기관명, 부서, 담당 업무, 주소, 연락처, 메모'}
                    </p>
                    <p>연락처 형식: 대표전화:02-0000-0000; 팩스:02-0000-0001</p>
                    {activeTab === 'immigration' && (
                      <p>
                        구분: 청 / 사무소 / 출장소 · 관할구역 형식: 서울특별시 종로구; 서울특별시 중구 · 대행창구 열이 없는 예전 파일은 기존 값을 유지합니다.
                      </p>
                    )}
                    {activeTab === 'jobcenter' && (
                      <p>관할구역 형식: 서울특별시 종로구; 서울특별시 중구</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadBlankTemplate}
                    title="빈 양식 내려받기"
                    aria-label="빈 양식 내려받기"
                    className="flex items-center justify-center p-2 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
                  >
                    <Download size={18} />
                  </button>
                </div>

                {/* File Upload Input */}
                <div className="flex items-center gap-3">
                  <label
                    title="엑셀 파일 선택"
                    aria-label="엑셀 파일 선택"
                    className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
                  >
                    <Upload size={20} />
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleImportFileChange}
                      className="hidden"
                    />
                  </label>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    {importFileName || '선택된 파일 없음 (.xlsx, .xls, .csv)'}
                  </span>
                </div>

                {/* Summary & Preview Table */}
                {importRows.length > 0 && (
                  <>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200/70 dark:border-blue-800/60">
                        <div className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          신규
                        </div>
                        <div className="text-xl font-bold text-blue-700 dark:text-blue-300">
                          {importSummary.createCount}건
                        </div>
                      </div>
                      <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60">
                        <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          갱신
                        </div>
                        <div className="text-xl font-bold text-amber-700 dark:text-amber-300">
                          {importSummary.updateCount}건
                        </div>
                      </div>
                      <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200/70 dark:border-red-800/60">
                        <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                          오류 (건너뜀)
                        </div>
                        <div className="text-xl font-bold text-red-700 dark:text-red-300">
                          {importSummary.errorCount}건
                        </div>
                      </div>
                    </div>

                    <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                      <div className="max-h-72 overflow-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-neutral-50 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 sticky top-0">
                            <tr>
                              <th className="px-3 py-2.5 font-bold">행</th>
                              <th className="px-3 py-2.5 font-bold">구분</th>
                              <th className="px-3 py-2.5 font-bold">기관명</th>
                              <th className="px-3 py-2.5 font-bold">부서</th>
                              {activeTab === 'immigration' && (
                                <th className="px-3 py-2.5 font-bold">관서구분</th>
                              )}
                              {(activeTab === 'immigration' ||
                                activeTab === 'jobcenter') && (
                                <th className="px-3 py-2.5 font-bold">관할구역</th>
                              )}
                              <th className="px-3 py-2.5 font-bold">연락처</th>
                              {activeTab === 'immigration' && (
                                <th className="px-3 py-2.5 font-bold">대행창구</th>
                              )}
                              <th className="px-3 py-2.5 font-bold">비고</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                            {importRows.map((row) => (
                              <tr
                                key={`import-row-${row.rowNumber}`}
                                className={cn(
                                  row.status === 'error' &&
                                    'bg-red-50/50 dark:bg-red-950/20'
                                )}
                              >
                                <td className="px-3 py-2 text-neutral-400 font-mono">
                                  {row.rowNumber}
                                </td>
                                <td className="px-3 py-2">
                                  {row.status === 'create' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                      <CheckCircle2 size={11} /> 신규
                                    </span>
                                  )}
                                  {row.status === 'update' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                                      <RefreshCw size={11} /> 갱신
                                    </span>
                                  )}
                                  {row.status === 'error' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
                                      <AlertCircle size={11} /> 오류
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2 font-semibold text-neutral-900 dark:text-white">
                                  {row.rawOrgName || '-'}
                                </td>
                                <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300">
                                  {row.rawDept || '-'}
                                </td>
                                {activeTab === 'immigration' && (
                                  <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300">
                                    {row.rawOfficeType || '-'}
                                  </td>
                                )}
                                {(activeTab === 'immigration' ||
                                  activeTab === 'jobcenter') && (
                                  <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300 max-w-[180px] truncate">
                                    {row.rawJurisdictions || '-'}
                                  </td>
                                )}
                                <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300 max-w-[200px] truncate">
                                  {row.rawPhones || '-'}
                                </td>
                                {activeTab === 'immigration' && (
                                  <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                                    {row.rawAgencyCounterDays === undefined &&
                                    row.rawAgencyCounterHours === undefined &&
                                    row.rawAgencyCounterNote === undefined
                                      ? '(기존 유지)'
                                      : row.rawAgencyCounterDays
                                        ? `${row.rawAgencyCounterDays}${
                                            row.rawAgencyCounterHours
                                              ? ` | ${row.rawAgencyCounterHours}`
                                              : ''
                                          }${
                                            row.rawAgencyCounterNote
                                              ? ` (${row.rawAgencyCounterNote})`
                                              : ''
                                          }`
                                        : '-'}
                                  </td>
                                )}
                                <td
                                  className={cn(
                                    'px-3 py-2',
                                    row.status === 'error'
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : 'text-neutral-500 dark:text-neutral-400'
                                  )}
                                >
                                  {row.reason}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="p-5 sm:p-6 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="px-5 py-2.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 font-bold rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm cursor-pointer"
                >
                  닫기
                </button>
                <button
                  type="button"
                  onClick={handleExecuteImport}
                  disabled={
                    isImporting ||
                    importSummary.createCount + importSummary.updateCount === 0
                  }
                  className="px-5 py-2.5 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors text-sm disabled:opacity-50 cursor-pointer"
                >
                  {isImporting
                    ? '가져오는 중...'
                    : `가져오기 실행 (신규 ${importSummary.createCount} · 갱신 ${importSummary.updateCount})`}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirm Modal */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="연락처 삭제"
        message={
          deleteTarget
            ? `'${deleteTarget.organizationName}' 연락처를 정말 삭제하시겠습니까? 삭제 후에는 복구할 수 없습니다.`
            : ''
        }
        confirmText="삭제"
        type="danger"
        isLoading={isDeleting}
      />

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
