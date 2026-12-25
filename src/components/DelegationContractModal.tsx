import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Printer, Download, ChevronRight, ChevronLeft, User, MapPin, Building, FileText, Calendar, Wallet, Info, Plus } from 'lucide-react';
import { Task, UserProfile } from '../types';
import { useData } from '../contexts/DataContext';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { embedKoreanFont } from '../utils/pdfFontLoader';
import { Document, Page, pdfjs } from 'react-pdf';
import { doc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import DatePicker, { registerLocale } from 'react-datepicker';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale/ko';
import { renderPdfMappings } from '../utils/renderPdfMappings';
import { delegationContractMapping } from '../config/pdfMappings/delegationContractMapping';
import { resolveProductionPdfSource } from '../services/productionPdfTemplateService';
import { resolveProductionPdfMapping } from '../services/pdfTemplateMappingService';
import { injectCustomerSignatureIfAvailable } from '../services/pdfSignatureService';
import { PdfSignatureOptionBanner } from './PdfSignatureOptionBanner';
import { isOtherTaskContent } from '../utils/taskContentUtils';
import { openDocumentPreview } from '../utils/documentPreviewStore';
import {
  STAMP_NONE_VALUE,
  StaffStampMap,
  canSelectAnyStaffStamp,
  injectAssigneeStampIfAvailable,
  loadAccessibleStaffStamps,
  resolveDefaultStampOwnerUid,
  resolveStampOwnerName,
  templateHasAssigneeStampMapping,
} from '../services/staffStampService';
import { StaffStampSelectorBanner } from './StaffStampSelectorBanner';
import {
  listStaffTemplatePdfs,
  stripOfficeAndAgentFieldsForStaffPdf,
} from '../services/staffTemplatePdfService';

registerLocale('ko', ko);

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface DelegationContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task;
  profile: UserProfile;
}

function numberToKorean(num: string | number) {
  if (!num || isNaN(Number(num))) return '';
  const units = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  const pos = ['', '십', '백', '천'];
  const big = ['', '만', '억', '조'];
  let n = parseInt(num.toString());
  if (n === 0) return '영';
  let result = '';
  let bigIdx = 0;
  while (n > 0) {
    let chunk = n % 10000;
    if (chunk > 0) {
      let chunkStr = '';
      let tmp = chunk;
      for (let i = 0; i < 4; i++) {
        let d = tmp % 10;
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

function formatNumber(num: string | number) {
  if (!num) return '';
  return parseInt(num.toString()).toLocaleString('ko-KR');
}

const FormSection = ({ title, children }: { title: string, children: React.ReactNode }) => (
  <div className="mb-8 space-y-5">
    <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
      <h4 className="text-[14px] font-bold text-blue-600 dark:text-blue-400 flex items-center gap-2">
        {title}
      </h4>
    </div>
    <div className="flex flex-col gap-4">
      {children}
    </div>
  </div>
);

const FormGroup = ({ label, icon: Icon, children }: { label: string, icon?: any, children: React.ReactNode }) => (
  <div className="space-y-1.5">
    <label className="flex items-center gap-1.5 text-[11.5px] font-bold text-neutral-400 dark:text-neutral-500 tracking-wider ml-1">
      {Icon && <Icon size={14} className="text-neutral-400 dark:text-neutral-500" />}
      {label}
    </label>
    <div className="relative">
      {children}
    </div>
  </div>
);

const Input = ({ className, ...props }: any) => (
  <input 
    {...props} 
    className={`w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem] ${className || ''}`}
  />
);

const Textarea = ({ className, ...props }: any) => (
  <textarea 
    {...props} 
    className={`w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem] min-h-[70px] resize-y ${className || ''}`} 
  />
);

export default function DelegationContractModal({ isOpen, onClose, task, profile }: DelegationContractModalProps) {
  const { users } = useData();
  const [step, setStep] = useState(1);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfSourceType, setPdfSourceType] = useState<'writable_pdf' | 'built_in' | null>(null);
  const [pdfFallbackReason, setPdfFallbackReason] = useState<string | null>(null);
  const [coordSourceType, setCoordSourceType] = useState<'version' | 'published' | 'built_in' | null>(null);
  const [coordVersion, setCoordVersion] = useState<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [useSignature, setUseSignature] = useState(true);
  const [sigInfo, setSigInfo] = useState<{
    hasSignatureField: boolean;
    activeSignature: any | null;
  }>({ hasSignatureField: false, activeSignature: null });
  const [staffStamps, setStaffStamps] = useState<StaffStampMap>({});
  const [staffPdfUids, setStaffPdfUids] = useState<Set<string>>(new Set());
  const [isLoadingStamps, setIsLoadingStamps] = useState(false);
  const [hasStampField, setHasStampField] = useState(false);
  const [selectedStampOwnerUid, setSelectedStampOwnerUid] = useState<string>(STAMP_NONE_VALUE);

  const [formData, setFormData] = useState({
    gapName: '',
    gapRepresentative: '',
    gapAddress: '',
    eulName: '백야 행정사사무소',
    eulRepresentative: '',
    eulAddress: '경기도 시흥시 능곡번영길 30, 7층 710-05호',
    article1: '',
    amount: '',
    payYear: '',
    payMonth: '',
    payDay: '',
    article14: [] as string[],
    contractYear: '',
    contractMonth: '',
    contractDay: ''
  });

  const lastInitializedTaskIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (isOpen && task) {
      // Re-initialize ONLY if:
      // 1. The task ID changed
      // 2. We haven't initialized this task during this mount
      if (lastInitializedTaskIdRef.current !== task.id) {
        lastInitializedTaskIdRef.current = task.id;
        
        console.log('Initializing DelegationContractModal for task:', task.id, 'with contractFormData:', task.contractFormData);
        
        setStep(1);
        setPdfUrl(null);
        setPdfBlob(null);
        setUseSignature(true);
        setSigInfo({ hasSignatureField: false, activeSignature: null });

        const today = new Date();
        const contractDate = task.contractDate ? new Date(task.contractDate) : today;
        let totalFee = task.totalFee || 0;
        
        const defaultOwnerUid = resolveDefaultStampOwnerUid({
          profile,
          assignedStaffId: task.assignedStaffId,
        });
        setSelectedStampOwnerUid(defaultOwnerUid);
        const defaultOwnerName = resolveStampOwnerName({
          ownerUid: defaultOwnerUid,
          users,
          profile,
          task,
        });
        const assignedUser = users.find(u => u.uid === task.assignedStaffId);
        const defaultEulRep = !canSelectAnyStaffStamp(profile?.role)
          ? (profile?.displayName || defaultOwnerName || '')
          : (defaultOwnerName || task.assignedStaffName || (assignedUser ? assignedUser.displayName : ''));

        const resolvedArticle1 = isOtherTaskContent(task.taskContent)
          ? (task.customTaskContent || '').trim()
          : (task.taskContent || task.type || '');

        const defaultData = {
          gapName: task.customerName || '',
          gapRepresentative: '',
          gapAddress: `${task.customerAddress || ''} ${task.customerAddressDetail || ''}`.trim(),
          eulName: '백야 행정사사무소',
          eulRepresentative: defaultEulRep,
          eulAddress: '경기도 시흥시 능곡번영길 30, 7층 710-05호',
          article1: resolvedArticle1,
          amount: totalFee ? totalFee.toString() : '',
          payYear: contractDate.getFullYear().toString(),
          payMonth: (contractDate.getMonth() + 1).toString().padStart(2, '0'),
          payDay: contractDate.getDate().toString().padStart(2, '0'),
          article14: [] as string[],
          contractYear: contractDate.getFullYear().toString(),
          contractMonth: (contractDate.getMonth() + 1).toString().padStart(2, '0'),
          contractDay: contractDate.getDate().toString().padStart(2, '0'),
        };

        if (task.contractFormData) {
          setFormData({
            ...task.contractFormData,
            // Always refresh from task to reflect latest changes (업무 수정 사항 반영)
            gapName: task.customerName || task.contractFormData.gapName,
            gapAddress: `${task.customerAddress || ''} ${task.customerAddressDetail || ''}`.trim() || task.contractFormData.gapAddress,
            article1: isOtherTaskContent(task.taskContent)
              ? resolvedArticle1
              : (task.taskContent || task.type || task.contractFormData.article1),
            amount: task.totalFee ? task.totalFee.toString() : task.contractFormData.amount,
            eulRepresentative: defaultEulRep || task.contractFormData.eulRepresentative,
            // Ensure article14 is always an array
            article14: Array.isArray(task.contractFormData.article14) ? task.contractFormData.article14 : []
          });
        } else {
          setFormData(defaultData);
        }
      }
    }
  }, [isOpen, task, users, profile]);

  useEffect(() => {
    if (!isOpen || !task) return;
    let cancelled = false;
    setIsLoadingStamps(true);
    Promise.all([
      loadAccessibleStaffStamps(profile),
      resolveProductionPdfMapping("delegation_contract"),
      listStaffTemplatePdfs("delegation_contract"),
    ])
      .then(([stamps, mappingResult, staffPdfs]) => {
        if (cancelled) return;
        setStaffStamps(stamps);
        setStaffPdfUids(new Set(Object.keys(staffPdfs || {})));
        setHasStampField(templateHasAssigneeStampMapping(mappingResult?.mapping?.fields));
      })
      .catch((err) => {
        console.warn('[DelegationContractModal] Failed to load staff stamps/pdfs:', err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingStamps(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, task?.id, profile?.uid, profile?.role]);

  const handleChangeStampOwner = (nextOwnerUid: string) => {
    if (!canSelectAnyStaffStamp(profile?.role)) return;
    setSelectedStampOwnerUid(nextOwnerUid);
    const nextOwnerName = nextOwnerUid !== STAMP_NONE_VALUE
      ? resolveStampOwnerName({ ownerUid: nextOwnerUid, users, profile, task })
      : '';
    if (nextOwnerUid !== STAMP_NONE_VALUE && nextOwnerName) {
      setFormData(prev => ({ ...prev, eulRepresentative: nextOwnerName }));
    }
    if (step === 2) {
      void generatePdf(undefined, nextOwnerUid, nextOwnerUid !== STAMP_NONE_VALUE ? nextOwnerName : undefined);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const generatePdf = async (
    signatureOption?: boolean,
    overrideStampOwnerUid?: string,
    overrideEulRep?: string
  ) => {
    setIsGenerating(true);
    const effectiveStampOwnerUid = !canSelectAnyStaffStamp(profile?.role)
      ? (profile?.uid || STAMP_NONE_VALUE)
      : (overrideStampOwnerUid !== undefined ? overrideStampOwnerUid : selectedStampOwnerUid);
    const effectiveFormData =
      overrideEulRep !== undefined && overrideEulRep !== ''
        ? { ...formData, eulRepresentative: overrideEulRep }
        : formData;
    try {
      // Save form data to task
      const taskRef = doc(db, 'tasks', task.id);
      try {
        await updateDoc(taskRef, {
          contractFormData: effectiveFormData
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `tasks/${task.id}`);
      }

      const [sourceResult, mappingResult] = await Promise.all([
        resolveProductionPdfSource("delegation_contract", { staffUid: effectiveStampOwnerUid }),
        resolveProductionPdfMapping("delegation_contract")
      ]);

      setPdfSourceType(sourceResult.sourceType);
      setPdfFallbackReason(sourceResult.fallbackReason || null);
      setCoordSourceType(mappingResult.sourceType);
      setCoordVersion(mappingResult.publishedVersion || null);

      if (sourceResult.sourceType === "built_in" && sourceResult.fallbackReason) {
        console.warn(`업로드된 작성용 PDF를 불러오지 못해 기본 서식을 사용했습니다.\n사유: ${sourceResult.fallbackReason}`);
      }

      const pdfDoc = await PDFDocument.load(sourceResult.bytes);
      const customFont = await embedKoreanFont(pdfDoc);
      const pages = pdfDoc.getPages();

      const amountKorean = formData.amount ? numberToKorean(formData.amount) : '';
      const amountFormatted = formData.amount ? formatNumber(formData.amount) : '';
      const amountStr = formData.amount ? `금 ${amountKorean} (₩${amountFormatted}) (부가가치세 별도)` : '';
      
      let payDateStr = '';
      if (formData.payYear || formData.payMonth || formData.payDay) {
        payDateStr = `${formData.payYear || '    '}년 ${formData.payMonth || '  '}월 ${formData.payDay || '  '}일`;
      }

      const effectiveUseSig = signatureOption !== undefined ? signatureOption : useSignature;
      const fieldValues: Record<string, any> = {
        gapRepresentative_erase1: !!formData.gapRepresentative,
        gapRepresentative: formData.gapRepresentative ? `(대표: ${formData.gapRepresentative})` : '',
        gapName_withRep: formData.gapRepresentative ? formData.gapName : '',
        
        gapName_erase1_noRep: !formData.gapRepresentative && !!formData.gapName,
        gapName_erase2_noRep: !formData.gapRepresentative && !!formData.gapName,
        gapName_noRep: !formData.gapRepresentative ? formData.gapName : '',

        eulRepresentative: formData.eulRepresentative || '',

        article1: formData.article1 || '',
        amountStr: amountStr,
        payDateStr: payDateStr,

        article14: formData.article14 && formData.article14.length > 0 ? formData.article14 : '',

        contractYear: formData.contractYear || '',
        contractMonth: formData.contractMonth || '',
        contractDay: formData.contractDay || '',

        gapName_sign_withRep: formData.gapRepresentative ? formData.gapName : '',
        gapRepresentative_sign: formData.gapRepresentative ? formData.gapRepresentative : '',
        
        gapName_erase_sign_noRep: !formData.gapRepresentative && !!formData.gapName,
        gapName_sign_noRep: !formData.gapRepresentative ? formData.gapName : '',
        
        gapAddress: formData.gapAddress || '',

        eulName_sign_withRep: formData.eulRepresentative ? formData.eulName : '',
        eulRepresentative_sign: formData.eulRepresentative ? formData.eulRepresentative : '',
        
        eulName_erase_sign_noRep: !formData.eulRepresentative && !!formData.eulName,
        eulName_sign_noRep: !formData.eulRepresentative ? formData.eulName : '',

        eulAddress: formData.eulAddress || '',
      };

      const stampOwnerNameForPdf =
        effectiveStampOwnerUid !== STAMP_NONE_VALUE
          ? resolveStampOwnerName({ ownerUid: effectiveStampOwnerUid, users, profile, task })
          : '';
      const resolvedEulRep =
        (hasStampField || !canSelectAnyStaffStamp(profile?.role)) &&
        effectiveStampOwnerUid !== STAMP_NONE_VALUE &&
        stampOwnerNameForPdf
          ? stampOwnerNameForPdf
          : effectiveFormData.eulRepresentative;

      fieldValues.eulRepresentative = resolvedEulRep || '';
      fieldValues.eulName_sign_withRep = resolvedEulRep ? effectiveFormData.eulName : '';
      fieldValues.eulRepresentative_sign = resolvedEulRep ? resolvedEulRep : '';
      fieldValues.eulName_erase_sign_noRep = !resolvedEulRep && !!effectiveFormData.eulName;
      fieldValues.eulName_sign_noRep = !resolvedEulRep ? effectiveFormData.eulName : '';

      if (mappingResult?.mapping?.fields) {
        const stampRes = await injectAssigneeStampIfAvailable({
          pdfDoc,
          mappingFields: mappingResult.mapping.fields,
          fieldValues,
          ownerUid: effectiveStampOwnerUid,
          preloadedStamps: staffStamps,
        });
        setHasStampField(stampRes.hasStampField);

        const sigRes = await injectCustomerSignatureIfAvailable({
          pdfDoc,
          mappingFields: mappingResult.mapping.fields,
          fieldValues,
          customerId: task.customerId,
          useSignature: effectiveUseSig,
          templateId: "delegation_contract",
          templateVersionId: mappingResult.activeVersionId,
        });
        setSigInfo({
          hasSignatureField: sigRes.hasSignatureField,
          activeSignature: sigRes.activeSignature,
        });
      }

      const finalFieldValues = sourceResult.isStaffCustomPdf
        ? stripOfficeAndAgentFieldsForStaffPdf("delegation_contract", fieldValues)
        : fieldValues;

      renderPdfMappings(pages, mappingResult.mapping.fields, finalFieldValues, customFont);

      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) as ArrayBuffer], { type: 'application/pdf' });
      
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      const url = URL.createObjectURL(blob);
      setPdfUrl(url);
      setPdfBlob(blob);
      setStep(2);
    } catch (e) {
      console.error('PDF generation error', e);
      alert('PDF 생성 중 오류가 발생했습니다. (파일을 찾을 수 없거나 형식이 올바르지 않습니다.)');
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  const handleDownload = () => {
    if (!pdfUrl) return;
    const a = document.createElement('a');
    a.href = pdfUrl;
    a.download = `${formData.gapName || '고객'}_위임계약서.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrint = () => {
    if (!pdfUrl) return;
    openDocumentPreview({
      url: pdfUrl,
      name: `${formData.gapName || '고객'}_위임계약서.pdf`,
      mimeType: 'application/pdf',
    });
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 sm:p-6 pb-20">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          className="bg-neutral-50 dark:bg-neutral-900 w-full max-w-[1200px] h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-neutral-200 dark:border-neutral-800"
        >
          {/* Header */}
          <div className="bg-white dark:bg-neutral-900 px-6 py-4 flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 shrink-0">
            <div className="flex flex-col">
              <h1 className="text-xl sm:text-2xl text-neutral-900 dark:text-white tracking-wider font-semibold">
                위임계약서 작성
              </h1>
              <p className="text-neutral-500 text-[10px] sm:text-xs tracking-wider mt-0.5">
                {step === 1 ? '1단계: 정보 입력' : '2단계: 미리보기 및 출력'}
              </p>
            </div>
            <button onClick={onClose} className="p-2 text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 dark:hover:bg-neutral-800 dark:hover:text-neutral-300 rounded-full transition-colors">
              <X size={24} />
            </button>
          </div>
          
          {/* Body */}
          <div className="flex-1 overflow-hidden flex flex-col relative bg-neutral-100 dark:bg-neutral-950">
            {step === 1 ? (
              <div className="flex-1 overflow-y-auto p-6 flex justify-center custom-scrollbar">
                <div className="w-full max-w-[800px] h-fit bg-white dark:bg-neutral-900 rounded-xl p-8 shadow-sm border border-neutral-200 dark:border-neutral-800 mb-8">
                  <div className="mb-6">
                    <StaffStampSelectorBanner
                      hasStampField={hasStampField}
                      profile={profile}
                      users={users}
                      stamps={staffStamps}
                      selectedOwnerUid={selectedStampOwnerUid}
                      onChangeOwnerUid={handleChangeStampOwner}
                      defaultAssigneeUid={task.assignedStaffId}
                      defaultAssigneeName={task.assignedStaffName}
                      isLoading={isLoadingStamps}
                      staffPdfUids={staffPdfUids}
                      hasCustomPdfForSelected={
                        selectedStampOwnerUid !== STAMP_NONE_VALUE &&
                        staffPdfUids.has(selectedStampOwnerUid)
                      }
                    />
                  </div>
                  <FormSection title="위임인(갑) 정보">
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">위임인(갑)</div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                        <FormGroup icon={User} label="상호 / 성명">
                          <Input name="gapName" value={formData.gapName} onChange={handleChange} placeholder="예) 홍길동 주식회사" />
                        </FormGroup>
                        <FormGroup icon={User} label="대표자">
                          <Input name="gapRepresentative" value={formData.gapRepresentative} onChange={handleChange} placeholder="예) 홍길동" />
                        </FormGroup>
                      </div>
                      <div className="grid grid-cols-1">
                        <FormGroup icon={MapPin} label="주소">
                          <Input name="gapAddress" value={formData.gapAddress} onChange={handleChange} placeholder="예) 서울특별시 강남구 테헤란로 123" />
                        </FormGroup>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="수임인(을) 정보">
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">수임인(을)</div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                        <FormGroup icon={Building} label="사무소명">
                          <Input name="eulName" value={formData.eulName} onChange={handleChange} placeholder="예) 나무 행정사사무소" />
                        </FormGroup>
                        <FormGroup icon={User} label="행정사명">
                          <Input name="eulRepresentative" value={formData.eulRepresentative} onChange={handleChange} placeholder="" />
                        </FormGroup>
                      </div>
                      <div className="grid grid-cols-1">
                        <FormGroup icon={MapPin} label="주소">
                          <Input name="eulAddress" value={formData.eulAddress} onChange={handleChange} placeholder="예) 서울특별시 서초구 서초대로 396" />
                        </FormGroup>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="계약 내용">
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">계약 상세</div>
                      <div className="grid grid-cols-1 gap-y-4">
                        <FormGroup label="제1조 【위임 업무 내용】">
                          <Textarea name="article1" value={formData.article1} onChange={handleChange} placeholder="예) 체류기간 연장허가 (Extension of Stay)" />
                        </FormGroup>
                        <FormGroup icon={Wallet} label="제2조 【보수액】 (숫자 입력)">
                          <Input type="number" name="amount" value={formData.amount} onChange={handleChange} placeholder="예) 150000" />
                          {formData.amount && (
                            <div className="text-[0.72rem] text-emerald-600 dark:text-emerald-400 mt-1.5 font-semibold px-2">
                              → {numberToKorean(formData.amount)} (₩{formatNumber(formData.amount)})
                            </div>
                          )}
                        </FormGroup>
                        <FormGroup icon={Calendar} label="제3조 【지급 시기】">
                          <div className="w-full">
                            <DatePicker
                              selected={formData.payYear && formData.payMonth && formData.payDay ? new Date(`${formData.payYear.padStart(4, '0')}-${formData.payMonth.padStart(2, '0')}-${formData.payDay.padStart(2, '0')}`) : null}
                              onChange={(date) => {
                                  const val = date ? format(date, 'yyyy-MM-dd') : '';
                                  if (val) {
                                      const parts = val.split('-');
                                      setFormData(prev => ({ ...prev, payYear: parts[0] || '', payMonth: parts[1] || '', payDay: parts[2] || '' }));
                                  } else {
                                      setFormData(prev => ({ ...prev, payYear: '', payMonth: '', payDay: '' }));
                                  }
                              }}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              placeholderText="YYYY-MM-DD"
                              className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                            />
                          </div>
                        </FormGroup>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="기타 및 체결일">
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative mb-6">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">특약조건</div>
                      <FormGroup label="제14조 【특약사항】">
                        <div className="flex flex-col gap-2 mt-2">
                          {formData.article14.map((item, index) => (
                            <div key={index} className="flex gap-2 items-start">
                              <div className="flex-1">
                                <Textarea 
                                  value={item} 
                                  onChange={(e: any) => {
                                    const newArr = [...formData.article14];
                                    newArr[index] = e.target.value;
                                    setFormData(prev => ({ ...prev, article14: newArr }));
                                  }}
                                  placeholder="특약사항을 입력하세요" 
                                />
                              </div>
                              <button 
                                onClick={() => {
                                  const newArr = formData.article14.filter((_, i) => i !== index);
                                  setFormData(prev => ({ ...prev, article14: newArr }));
                                }}
                                className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl mt-1 transition-colors flex-shrink-0"
                                title="삭제"
                              >
                                <X size={18} />
                              </button>
                            </div>
                          ))}
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => {
                                setFormData(prev => ({ ...prev, article14: [...prev.article14, ''] }));
                              }}
                              title="특약사항 추가하기"
                              aria-label="특약사항 추가하기"
                              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </div>
                      </FormGroup>
                    </div>

                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">계약 체결일</div>
                      <FormGroup icon={Calendar} label="계약일">
                        <div className="w-full">
                          <DatePicker
                              selected={formData.contractYear && formData.contractMonth && formData.contractDay ? new Date(`${formData.contractYear.padStart(4, '0')}-${formData.contractMonth.padStart(2, '0')}-${formData.contractDay.padStart(2, '0')}`) : null}
                              onChange={(date) => {
                                  const val = date ? format(date, 'yyyy-MM-dd') : '';
                                  if (val) {
                                      const parts = val.split('-');
                                      setFormData(prev => ({ ...prev, contractYear: parts[0] || '', contractMonth: parts[1] || '', contractDay: parts[2] || '' }));
                                  } else {
                                      setFormData(prev => ({ ...prev, contractYear: '', contractMonth: '', contractDay: '' }));
                                  }
                              }}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              placeholderText="YYYY-MM-DD"
                              className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                          />
                        </div>
                      </FormGroup>
                    </div>
                  </FormSection>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-x-auto overflow-y-auto flex flex-col w-full h-full bg-neutral-200 custom-scrollbar relative">
                {pdfSourceType && (
                  <div className="w-full max-w-[600px] mx-auto mt-4 px-4 shrink-0 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Base PDF Source Indicator */}
                    <div className={`flex flex-col p-3 rounded-xl border text-xs gap-1 ${
                      pdfSourceType === "writable_pdf" 
                        ? "bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-900/50 text-green-700 dark:text-green-300"
                        : "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-300"
                    }`}>
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        원본 서식: {pdfSourceType === "writable_pdf" ? "작성용 PDF" : "기본 서식"}
                      </div>
                      {pdfSourceType === "built_in" && pdfFallbackReason && (
                        <span className="text-[10px] opacity-80 pl-3">사유: {pdfFallbackReason}</span>
                      )}
                    </div>

                    {/* Coordinate Source Indicator */}
                    <div className={`flex flex-col p-3 rounded-xl border text-xs gap-1 ${
                      coordSourceType === "published"
                        ? "bg-indigo-50 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-900/50 text-indigo-700 dark:text-indigo-300"
                        : "bg-neutral-50 dark:bg-neutral-800/50 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300"
                    }`}>
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        인쇄 좌표: {coordSourceType === "published" ? `관리자 적용 좌표 v${coordVersion}` : "기본 좌표"}
                      </div>
                    </div>
                  </div>
                )}

                {/* Unified Staff (Individual PDF + Stamp) Option Banner */}
                <div className="w-full max-w-[600px] mx-auto mt-3 px-4 shrink-0">
                  <StaffStampSelectorBanner
                    hasStampField={hasStampField}
                    profile={profile}
                    users={users}
                    stamps={staffStamps}
                    selectedOwnerUid={selectedStampOwnerUid}
                    onChangeOwnerUid={handleChangeStampOwner}
                    defaultAssigneeUid={task.assignedStaffId}
                    defaultAssigneeName={task.assignedStaffName}
                    isLoading={isLoadingStamps}
                    staffPdfUids={staffPdfUids}
                    hasCustomPdfForSelected={
                      selectedStampOwnerUid !== STAMP_NONE_VALUE &&
                      staffPdfUids.has(selectedStampOwnerUid)
                    }
                  />
                </div>

                {/* Electronic Signature Option Banner */}
                {sigInfo.hasSignatureField && (
                  <div className="w-full max-w-[600px] mx-auto mt-3 px-4 shrink-0">
                    <PdfSignatureOptionBanner
                      hasSignatureField={sigInfo.hasSignatureField}
                      activeSignature={sigInfo.activeSignature}
                      useSignature={useSignature}
                      onToggleUseSignature={(val) => {
                        setUseSignature(val);
                        generatePdf(val);
                      }}
                    />
                  </div>
                )}
                {pdfBlob ? (
                  <div className="p-8 m-auto shrink-0">
                    <Document
                      file={pdfBlob}
                      loading={<div className="text-neutral-500 my-10">PDF 렌더링 중...</div>}
                    >
                      <Page pageNumber={1} renderTextLayer={false} renderAnnotationLayer={false} className="shadow-2xl mb-4" />
                      <Page pageNumber={2} renderTextLayer={false} renderAnnotationLayer={false} className="shadow-2xl" />
                    </Document>
                  </div>
                ) : (
                  <div className="flex items-center justify-center w-full h-full text-neutral-500 font-medium">
                    PDF 렌더링 중...
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 px-6 py-4 shrink-0 flex justify-between items-center">
            {step === 1 ? (
              <div className="w-full flex justify-end">
                <button 
                  onClick={() => generatePdf()}
                  disabled={isGenerating}
                  className="bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white px-8 py-2.5 rounded-lg font-bold text-[0.85rem] tracking-wide transition-colors flex items-center justify-center gap-2 shadow-sm"
                >
                  {isGenerating ? 'PDF 생성 중...' : '미리보기'}
                </button>
              </div>
            ) : (
              <div className="w-full flex justify-between items-center">
                <button 
                  onClick={() => setStep(1)}
                  className="border border-neutral-300 dark:border-neutral-600 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 px-6 py-2.5 rounded-lg font-bold text-[0.85rem] tracking-wide transition-colors flex items-center justify-center gap-2 shadow-sm"
                >
                  <ChevronLeft size={18} /> 다시 입력하기
                </button>
                <div className="flex gap-3">
                  <button 
                    onClick={handlePrint}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg font-bold text-[0.85rem] tracking-wide transition-colors flex items-center justify-center gap-2 shadow-sm"
                  >
                    열기
                  </button>
                  <button 
                    onClick={handleDownload}
                    className="bg-neutral-800 hover:bg-neutral-900 dark:bg-neutral-700 dark:hover:bg-neutral-600 text-white p-2.5 rounded-lg font-bold transition-colors flex items-center justify-center shadow-sm"
                    title="PDF 다운로드"
                  >
                    <Download size={20} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
