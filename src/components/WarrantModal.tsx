import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Download, ChevronLeft, User, MapPin, Building, FileText, Calendar, Phone, IdCard, Info, Plus } from 'lucide-react';
import { Task, UserProfile } from '../types';
import { useData } from '../contexts/DataContext';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { embedKoreanFont } from '../utils/pdfFontLoader';
import { Buffer } from 'buffer';
import { Document, Page, pdfjs } from 'react-pdf';
import { doc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import DatePicker, { registerLocale } from 'react-datepicker';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale/ko';
import { formatPhoneNumber } from '../lib/utils';
import { warrantMapping } from '../config/pdfMappings/warrantMapping';
import { renderPdfMappings } from '../utils/renderPdfMappings';
import { resolveProductionPdfSource } from '../services/productionPdfTemplateService';
import { resolveProductionPdfMapping } from '../services/pdfTemplateMappingService';
import { injectCustomerSignatureIfAvailable } from '../services/pdfSignatureService';
import { PdfSignatureOptionBanner } from './PdfSignatureOptionBanner';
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

interface WarrantModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task;
  profile: UserProfile;
  isImmigration?: boolean;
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

const Input = ({ className, value, ...props }: any) => (
  <input 
    value={value ?? ''}
    {...props} 
    className={`w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem] ${className || ''}`}
  />
);

const Textarea = ({ className, value, ...props }: any) => (
  <textarea 
    value={value ?? ''}
    {...props} 
    className={`w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem] min-h-[70px] resize-y ${className || ''}`} 
  />
);

export default function WarrantModal({ isOpen, onClose, task, profile, isImmigration }: WarrantModalProps) {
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
    activeSignature: any;
  }>({ hasSignatureField: false, activeSignature: null });
  const [staffStamps, setStaffStamps] = useState<StaffStampMap>({});
  const [isLoadingStamps, setIsLoadingStamps] = useState(false);
  const [hasStampField, setHasStampField] = useState(false);
  const [selectedStampOwnerUid, setSelectedStampOwnerUid] = useState<string>(STAMP_NONE_VALUE);

  
  const [formData, setFormData] = useState({
    delegatorName: '',
    delegatorBirthYear: '',
    delegatorBirthMonth: '',
    delegatorBirthDay: '',
    delegatorAddress: '',
    delegatorPhone: '',
    delegateeName: '',
    delegateeBirthYear: '1996',
    delegateeBirthMonth: '05',
    delegateeBirthDay: '07',
    delegateeAddress: '경기도 시흥시 능곡번영길 30, 센텀시티 7층 710-05호 백야 행정사사무소',
    delegateePhone: '010-8224-8940',
    relationToDelegator: '행정사',
    delegatedMatters: [{ title: '', quantity: '0', usage: '' }],
    warrantYear: '',
    warrantMonth: '',
    warrantDay: '',
    alienRegNumber: '',
    immigrationMatters: [] as string[],
    warrantDate: null as Date | null,
  });


  const lastInitializedTaskIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      lastInitializedTaskIdRef.current = null;
      return;
    }

    if (isOpen && task) {
      if (lastInitializedTaskIdRef.current !== task.id) {
        lastInitializedTaskIdRef.current = task.id;
        
        setStep(1);
        setPdfUrl(null);
        setPdfBlob(null);

        const today = new Date();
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
        const defaultDelegateeName = !canSelectAnyStaffStamp(profile?.role)
          ? (profile?.displayName || defaultOwnerName || '')
          : (defaultOwnerName || task.assignedStaffName || (assignedUser ? assignedUser.displayName : ''));

        const defaultData = {
          delegatorName: task.customerName || '',
          delegatorBirthYear: task.customerBirthDate ? task.customerBirthDate.substring(0, 4) : '',
          delegatorBirthMonth: task.customerBirthDate ? task.customerBirthDate.substring(5, 7) : '',
          delegatorBirthDay: task.customerBirthDate ? task.customerBirthDate.substring(8, 10) : '',
          delegatorAddress: `${task.customerAddress || ''} ${task.customerAddressDetail || ''}`.trim(),
          delegatorPhone: formatPhoneNumber(task.customerContact || ''),
          delegateeName: defaultDelegateeName,
          delegateeBirthYear: '1996',
          delegateeBirthMonth: '05',
          delegateeBirthDay: '07',
          delegateeAddress: '경기도 시흥시 능곡번영길 30, 센텀시티 7층 710-05호 백야 행정사사무소',
          delegateePhone: '010-8224-8940',
          relationToDelegator: '행정사',
          delegatedMatters: [{ title: '', quantity: '0', usage: '' }],
          warrantYear: today.getFullYear().toString(),
          warrantMonth: (today.getMonth() + 1).toString().padStart(2, '0'),
          warrantDay: today.getDate().toString().padStart(2, '0'),
          alienRegNumber: task.registrationNumber || task.passportNumber || '',
          immigrationMatters: [] as string[],
          warrantDate: today as Date | null,
        };

        if (task.warrantFormData) {
          setFormData({
            ...defaultData,
            ...task.warrantFormData,
            delegatorName: task.customerName || task.warrantFormData.delegatorName || '',
            delegatorBirthYear: task.customerBirthDate ? task.customerBirthDate.substring(0, 4) : task.warrantFormData.delegatorBirthYear || '',
            delegatorBirthMonth: task.customerBirthDate ? task.customerBirthDate.substring(5, 7) : task.warrantFormData.delegatorBirthMonth || '',
            delegatorBirthDay: task.customerBirthDate ? task.customerBirthDate.substring(8, 10) : task.warrantFormData.delegatorBirthDay || '',
            delegatorAddress: `${task.customerAddress || ''} ${task.customerAddressDetail || ''}`.trim() || task.warrantFormData.delegatorAddress || '',
            delegatorPhone: formatPhoneNumber(task.customerContact || task.warrantFormData.delegatorPhone || ''),
            delegateeName: defaultDelegateeName || task.warrantFormData.delegateeName || '',
            delegateeBirthYear: task.warrantFormData.delegateeBirthYear || defaultData.delegateeBirthYear,
            delegateeBirthMonth: task.warrantFormData.delegateeBirthMonth || defaultData.delegateeBirthMonth,
            delegateeBirthDay: task.warrantFormData.delegateeBirthDay || defaultData.delegateeBirthDay,
            delegateeAddress: task.warrantFormData.delegateeAddress || defaultData.delegateeAddress,
            delegateePhone: task.warrantFormData.delegateePhone || defaultData.delegateePhone,
            relationToDelegator: task.warrantFormData.relationToDelegator || defaultData.relationToDelegator,
            alienRegNumber: task.warrantFormData.alienRegNumber || task.registrationNumber || task.passportNumber || '',
            immigrationMatters: task.warrantFormData.immigrationMatters || [],
            warrantDate: (() => {
              const wd = task.warrantFormData.warrantDate;
              if (!wd) return today;
              if (typeof wd.toDate === 'function') return wd.toDate();
              const d = new Date(wd);
              return isNaN(d.getTime()) ? today : d;
            })(),
            delegatedMatters: Array.isArray(task.warrantFormData.delegatedMatters) 
              ? task.warrantFormData.delegatedMatters 
              : (typeof task.warrantFormData.delegatedMatters === 'string' 
                  ? [{ title: task.warrantFormData.delegatedMatters, quantity: '0', usage: '' }] 
                  : defaultData.delegatedMatters)
          });

        } else {
          setFormData(defaultData);
        }
      }
    }
  }, [isOpen, task, users, profile]);

  const [staffPdfUids, setStaffPdfUids] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen || !task) return;
    let cancelled = false;
    const templateKey = isImmigration ? "warrant_immigration" : "warrant_general";
    setIsLoadingStamps(true);
    Promise.all([
      loadAccessibleStaffStamps(profile),
      resolveProductionPdfMapping(templateKey),
      listStaffTemplatePdfs(templateKey),
    ])
      .then(([stamps, mappingResult, staffPdfs]) => {
        if (cancelled) return;
        setStaffStamps(stamps);
        setStaffPdfUids(new Set(Object.keys(staffPdfs || {})));
        const hasField = templateHasAssigneeStampMapping(mappingResult?.mapping?.fields);
        setHasStampField(hasField);
      })
      .catch((err) => {
        console.warn('[WarrantModal] Failed to load staff stamps/pdfs:', err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingStamps(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, task?.id, isImmigration, profile?.uid, profile?.role]);

  const handleChangeStampOwner = (nextOwnerUid: string) => {
    if (!canSelectAnyStaffStamp(profile?.role)) return;
    setSelectedStampOwnerUid(nextOwnerUid);
    const nextOwnerName = nextOwnerUid !== STAMP_NONE_VALUE
      ? resolveStampOwnerName({ ownerUid: nextOwnerUid, users, profile, task })
      : '';
    if (nextOwnerUid !== STAMP_NONE_VALUE && nextOwnerName) {
      setFormData(prev => ({ ...prev, delegateeName: nextOwnerName }));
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
    customUseSig?: boolean,
    overrideStampOwnerUid?: string,
    overrideDelegateeName?: string
  ) => {
    setIsGenerating(true);
    const effectiveUseSig = customUseSig !== undefined ? customUseSig : useSignature;
    const effectiveStampOwnerUid = !canSelectAnyStaffStamp(profile?.role)
      ? (profile?.uid || STAMP_NONE_VALUE)
      : (overrideStampOwnerUid !== undefined ? overrideStampOwnerUid : selectedStampOwnerUid);
    const effectiveFormData =
      overrideDelegateeName !== undefined && overrideDelegateeName !== ''
        ? { ...formData, delegateeName: overrideDelegateeName }
        : formData;
    try {
      const taskRef = doc(db, 'tasks', task.id);
      try {
        await updateDoc(taskRef, {
          warrantFormData: effectiveFormData
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `tasks/${task.id}`);
      }

      const templateKey = isImmigration ? "warrant_immigration" : "warrant_general";
      const [sourceResult, mappingResult] = await Promise.all([
        resolveProductionPdfSource(templateKey, { staffUid: effectiveStampOwnerUid }),
        resolveProductionPdfMapping(templateKey),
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
      const drawOpts = { font: customFont, size: 11, color: rgb(0,0,0) };
      const pages = pdfDoc.getPages();
      
      const page1 = pages[0];
            
            if (page1) {
              const fieldValues: Record<string, any> = {};

              if (isImmigration) {
                if (formData.delegatorName) {
                  fieldValues['imm_delegatorName1'] = formData.delegatorName;
                  fieldValues['imm_delegatorName2'] = formData.delegatorName;
                  fieldValues['imm_delegatorName_bottom'] = formData.delegatorName;
                }
                if (formData.alienRegNumber) fieldValues['imm_alienRegNumber'] = formData.alienRegNumber;
                if (formData.delegatorPhone) fieldValues['imm_delegatorPhone'] = formData.delegatorPhone;
                if (formData.delegatorAddress) fieldValues['imm_delegatorAddress'] = formData.delegatorAddress;
                
                if (formData.delegateeName) {
                  fieldValues['imm_delegateeName1'] = formData.delegateeName;
                  fieldValues['imm_delegateeName2'] = formData.delegateeName;
                }
                const delBirth = formData.delegateeBirthYear && formData.delegateeBirthMonth && formData.delegateeBirthDay
                  ? `${formData.delegateeBirthYear}.${formData.delegateeBirthMonth}.${formData.delegateeBirthDay}` : '';
                if (delBirth) fieldValues['imm_delegateeBirthDate'] = delBirth;
                if (formData.delegateePhone) fieldValues['imm_delegateePhone'] = formData.delegateePhone;
                if (formData.delegateeAddress) fieldValues['imm_delegateeAddress'] = formData.delegateeAddress;
                if (formData.relationToDelegator) fieldValues['imm_relationToDelegator'] = formData.relationToDelegator;

                if (formData.immigrationMatters && formData.immigrationMatters.length > 0) {
                  fieldValues['imm_immigrationMatters'] = formData.immigrationMatters.map(m => `[ V ] ${m}`);
                }

                if (formData.warrantDate) {
                  fieldValues['imm_warrantYear'] = formData.warrantDate.getFullYear().toString();
                  fieldValues['imm_warrantMonth'] = (formData.warrantDate.getMonth() + 1).toString().padStart(2, '0');
                  fieldValues['imm_warrantDay'] = formData.warrantDate.getDate().toString().padStart(2, '0');
                }
              } else {
                if (formData.delegatorName) {
                  fieldValues['std_delegatorName'] = formData.delegatorName;
                  fieldValues['std_delegatorName_bottom'] = formData.delegatorName;
                }
                
                if (formData.delegatorBirthYear) {
                  fieldValues['std_delegatorBirthDate'] = `${formData.delegatorBirthYear || '    '}. ${formData.delegatorBirthMonth || '  '}. ${formData.delegatorBirthDay || '  '}.`;
                }

                if (formData.delegatorAddress) {
                  const words = formData.delegatorAddress.split(' ');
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
                    fieldValues['std_delegatorAddress_multi'] = [firstLine, secondLine];
                  } else {
                    fieldValues['std_delegatorAddress_single'] = firstLine;
                  }
                }
                if (formData.delegatorPhone) fieldValues['std_delegatorPhone'] = formData.delegatorPhone;

                if (formData.delegateeName) fieldValues['std_delegateeName'] = formData.delegateeName;
                if (formData.delegateeBirthYear) {
                  fieldValues['std_delegateeBirthDate'] = `${formData.delegateeBirthYear || '    '}. ${formData.delegateeBirthMonth || '  '}. ${formData.delegateeBirthDay || '  '}.`;
                }
                if (formData.relationToDelegator) fieldValues['std_relationToDelegator'] = formData.relationToDelegator;

                if (formData.delegateeAddress) {
                  const words = formData.delegateeAddress.split(' ');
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
                    fieldValues['std_delegateeAddress_multi'] = [firstLine, secondLine];
                  } else {
                    fieldValues['std_delegateeAddress_single'] = firstLine;
                  }
                }
                if (formData.delegateePhone) fieldValues['std_delegateePhone'] = formData.delegateePhone;

                if (formData.delegatedMatters && formData.delegatedMatters.length > 0) {
                  fieldValues['std_delegatedMatters'] = formData.delegatedMatters.map((m, idx) => ({
                    index: `${idx + 1}.`,
                    title: m.title || '',
                    quantity: m.quantity ? m.quantity + ' 통' : '',
                    usage: m.usage || ''
                  }));
                }

                if (formData.warrantYear) fieldValues['std_warrantYear'] = formData.warrantYear;
                if (formData.warrantMonth) fieldValues['std_warrantMonth'] = formData.warrantMonth;
                if (formData.warrantDay) fieldValues['std_warrantDay'] = formData.warrantDay;
              }

                const stampOwnerNameForPdf =
                  effectiveStampOwnerUid !== STAMP_NONE_VALUE
                    ? resolveStampOwnerName({ ownerUid: effectiveStampOwnerUid, users, profile, task })
                    : '';
                const resolvedDelegateeName =
                  (hasStampField || !canSelectAnyStaffStamp(profile?.role)) &&
                  effectiveStampOwnerUid !== STAMP_NONE_VALUE &&
                  stampOwnerNameForPdf
                    ? stampOwnerNameForPdf
                    : effectiveFormData.delegateeName;

                if (isImmigration) {
                  if (resolvedDelegateeName) {
                    fieldValues['imm_delegateeName1'] = resolvedDelegateeName;
                    fieldValues['imm_delegateeName2'] = resolvedDelegateeName;
                  }
                } else {
                  if (resolvedDelegateeName) {
                    fieldValues['std_delegateeName'] = resolvedDelegateeName;
                  }
                }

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
                  templateId: templateKey,
                  templateVersionId: mappingResult.activeVersionId,
                });
                setSigInfo({
                  hasSignatureField: sigRes.hasSignatureField,
                  activeSignature: sigRes.activeSignature,
                });
              }

              const finalFieldValues = sourceResult.isStaffCustomPdf
                ? stripOfficeAndAgentFieldsForStaffPdf(templateKey, fieldValues)
                : fieldValues;

              renderPdfMappings(pages, mappingResult.mapping.fields, finalFieldValues, customFont);
            }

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
    a.download = `${formData.delegatorName || '고객'}_위임장.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrint = () => {
    if (!pdfUrl) return;
    openDocumentPreview({
      url: pdfUrl,
      name: `${formData.delegatorName || '고객'}_위임장.pdf`,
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
          className="bg-neutral-50 dark:bg-neutral-900 w-full max-w-[900px] h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-neutral-200 dark:border-neutral-800"
        >
          {/* Header */}
          <div className="bg-white dark:bg-neutral-900 px-6 py-4 flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 shrink-0">
            <div className="flex flex-col">
              <h1 className="text-xl sm:text-2xl text-neutral-900 dark:text-white tracking-wider font-semibold">
                위임장 작성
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
                  {isImmigration ? (
                    <>
                      <FormSection title="위임인">
                        <div className="bg-neutral-50/50 dark:bg-neutral-800/30 p-5 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/50">
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                            <FormGroup icon={User} label="성명">
                              <Input name="delegatorName" value={formData.delegatorName} onChange={handleChange} placeholder="예) 홍길동" />
                            </FormGroup>
                            <FormGroup icon={IdCard} label="외국인등록번호(여권번호)">
                              <Input name="alienRegNumber" value={formData.alienRegNumber} onChange={handleChange} placeholder="외국인등록번호 또는 여권번호" />
                            </FormGroup>
                          </div>
                          <div className="grid grid-cols-1 gap-x-6 gap-y-4 mb-4">
                            <FormGroup icon={MapPin} label="주소(소재지)">
                              <Input name="delegatorAddress" value={formData.delegatorAddress} onChange={handleChange} placeholder="주소" />
                            </FormGroup>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                            <FormGroup icon={Phone} label="연락처">
                              <Input name="delegatorPhone" value={formData.delegatorPhone} onChange={handleChange} placeholder="연락처" />
                            </FormGroup>
                          </div>
                        </div>
                      </FormSection>

                      <FormSection title="수임인 정보 (행정사)">
                         <div className="bg-neutral-50/50 dark:bg-neutral-800/30 p-5 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/50">
                           <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                             <FormGroup icon={User} label="행정사명">
                               <Input name="delegateeName" value={formData.delegateeName} onChange={handleChange} placeholder="" />
                             </FormGroup>
                             <FormGroup icon={Calendar} label="생년월일(외국인등록번호)">
                               <div className="flex gap-2">
                                <Input name="delegateeBirthYear" value={formData.delegateeBirthYear} onChange={handleChange} placeholder="YYYY" className="w-[80px] text-center" maxLength={4} />
                                <Input name="delegateeBirthMonth" value={formData.delegateeBirthMonth} onChange={handleChange} placeholder="MM" className="w-[60px] text-center" maxLength={2} />
                                <Input name="delegateeBirthDay" value={formData.delegateeBirthDay} onChange={handleChange} placeholder="DD" className="w-[60px] text-center" maxLength={2} />
                               </div>
                             </FormGroup>
                           </div>
                           <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                             <FormGroup icon={User} label="위임하는 사람과의 관계">
                               <Input name="relationToDelegator" value={formData.relationToDelegator} onChange={handleChange} placeholder="행정사" />
                             </FormGroup>
                             <FormGroup icon={Phone} label="전화번호">
                               <Input name="delegateePhone" value={formData.delegateePhone} onChange={handleChange} placeholder="" />
                             </FormGroup>
                           </div>
                           <div className="grid grid-cols-1 gap-x-6 gap-y-4">
                             <FormGroup icon={MapPin} label="사무소 주소(체류지)">
                               <Input name="delegateeAddress" value={formData.delegateeAddress} onChange={handleChange} placeholder="" />
                             </FormGroup>
                           </div>
                         </div>
                      </FormSection>

                      <FormSection title="위임사항">
                         <div className="bg-neutral-50/50 dark:bg-neutral-800/30 p-5 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/50">
                           
                           <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 mt-2">
                             {[
                               '하이코리아 방문예약 및 취소',
                               '취업정보 변경신고',
                               '재학사항 변경신고',
                               '등록사항 변경신고',
                               '체류지 변경신고',
                               '등록증 (재)발급',
                               '체류자격 부여',
                               '체류기간 연장허가',
                               '체류자격 변경허가'
                             ].map((matter, index) => (
                               <label key={index} className="flex items-center gap-1.5 px-2.5 py-2.5 md:px-2.5 md:py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700/50 bg-white dark:bg-neutral-800/70 cursor-pointer hover:border-indigo-400 focus-within:border-indigo-500 transition-colors overflow-hidden">
                                 <input 
                                   type="checkbox"
                                   checked={formData.immigrationMatters.includes(matter)}
                                   onChange={(e) => {
                                     const checked = e.target.checked;
                                     setFormData(prev => ({
                                       ...prev,
                                       immigrationMatters: checked 
                                         ? [...prev.immigrationMatters, matter]
                                         : prev.immigrationMatters.filter(m => m !== matter)
                                     }));
                                   }}
                                    className="w-4 h-4 shrink-0 text-indigo-600 bg-neutral-100 border-neutral-300 rounded focus:ring-indigo-500 dark:focus:ring-indigo-600 dark:ring-offset-neutral-800 focus:ring-2 dark:bg-neutral-700 dark:border-neutral-600 cursor-pointer"
                                 />
                                 <span className="text-[0.75rem] md:text-[0.85rem] text-neutral-700 dark:text-neutral-300 font-medium select-none tracking-tighter whitespace-nowrap text-ellipsis overflow-hidden">
                                   {matter}
                                 </span>
                               </label>
                             ))}
                           </div>
                         </div>
                      </FormSection>
                      
                      <FormSection title="작성일자">
                        <div className="bg-neutral-50/50 dark:bg-neutral-800/30 p-5 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/50">
                          
                          <FormGroup icon={Calendar} label="작성일자">
                            <div className="w-full">
                              <DatePicker
                                selected={formData.warrantDate}
                                onChange={(date) => {
                                    setFormData(prev => ({ ...prev, warrantDate: date }));
                                }}
                                dateFormat="yyyy-MM-dd"
                                locale="ko"
                                placeholderText="YYYY-MM-DD"
                                className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                              />
                            </div>
                          </FormGroup>
                        </div>
                      </FormSection>
                    </>
                  ) : (
                    <>
                      <FormSection title="위임인 정보 (고객님)">
                    <div className="mb-4">
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                        <FormGroup icon={User} label="성명">
                          <Input name="delegatorName" value={formData.delegatorName} onChange={handleChange} placeholder="예) 홍길동" />
                        </FormGroup>
                        <FormGroup icon={Calendar} label="생년월일">
                          <div className="w-full">
                            <DatePicker
                              selected={formData.delegatorBirthYear && formData.delegatorBirthMonth && formData.delegatorBirthDay ? new Date(`${formData.delegatorBirthYear.padStart(4, '0')}-${formData.delegatorBirthMonth.padStart(2, '0')}-${formData.delegatorBirthDay.padStart(2, '0')}`) : null}
                              onChange={(date) => {
                                  const val = date ? format(date, 'yyyy-MM-dd') : '';
                                  if (val) {
                                      const parts = val.split('-');
                                      setFormData(prev => ({ ...prev, delegatorBirthYear: parts[0] || '', delegatorBirthMonth: parts[1] || '', delegatorBirthDay: parts[2] || '' }));
                                  } else {
                                      setFormData(prev => ({ ...prev, delegatorBirthYear: '', delegatorBirthMonth: '', delegatorBirthDay: '' }));
                                  }
                              }}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              placeholderText="YYYY-MM-DD"
                              className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                            />
                          </div>
                        </FormGroup>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                        <FormGroup icon={MapPin} label="주소">
                          <Input name="delegatorAddress" value={formData.delegatorAddress} onChange={handleChange} placeholder="" />
                        </FormGroup>
                        <FormGroup icon={Phone} label="전화번호">
                          <Input name="delegatorPhone" value={formData.delegatorPhone} onChange={handleChange} placeholder="" />
                        </FormGroup>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="수임인 정보 (행정사)">
                    <div className="mb-4">
                      
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                        <FormGroup icon={User} label="행정사명">
                          <Input name="delegateeName" value={formData.delegateeName} onChange={handleChange} placeholder="" />
                        </FormGroup>
                        <FormGroup icon={Calendar} label="생년월일">
                          <div className="w-full">
                            <DatePicker
                              selected={formData.delegateeBirthYear && formData.delegateeBirthMonth && formData.delegateeBirthDay ? new Date(`${formData.delegateeBirthYear.padStart(4, '0')}-${formData.delegateeBirthMonth.padStart(2, '0')}-${formData.delegateeBirthDay.padStart(2, '0')}`) : null}
                              onChange={(date) => {
                                  const val = date ? format(date, 'yyyy-MM-dd') : '';
                                  if (val) {
                                      const parts = val.split('-');
                                      setFormData(prev => ({ ...prev, delegateeBirthYear: parts[0] || '', delegateeBirthMonth: parts[1] || '', delegateeBirthDay: parts[2] || '' }));
                                  } else {
                                      setFormData(prev => ({ ...prev, delegateeBirthYear: '', delegateeBirthMonth: '', delegateeBirthDay: '' }));
                                  }
                              }}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              placeholderText="YYYY-MM-DD"
                              className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                            />
                          </div>
                        </FormGroup>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                        <FormGroup icon={User} label="위임하는 사람과의 관계">
                          <Input name="relationToDelegator" value={formData.relationToDelegator} onChange={handleChange} placeholder="행정사" />
                        </FormGroup>
                        <FormGroup icon={Phone} label="전화번호">
                          <Input name="delegateePhone" value={formData.delegateePhone} onChange={handleChange} placeholder="" />
                        </FormGroup>
                      </div>
                      <div className="grid grid-cols-1 gap-x-6 gap-y-4">
                        <FormGroup icon={MapPin} label="사무소 주소">
                          <Input name="delegateeAddress" value={formData.delegateeAddress} onChange={handleChange} placeholder="" />
                        </FormGroup>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="위임 사항">
                    <div className="mb-4">
                      
                      <FormGroup icon={FileText} label="위임할 사항">
                        <div className="flex flex-col gap-3 mt-2">
                          {formData.delegatedMatters.map((item, index) => (
                            <div key={index} className="flex flex-col md:flex-row gap-2 items-start md:items-center bg-white dark:bg-neutral-800/50 p-3 rounded-xl border border-neutral-200 dark:border-neutral-700/50">
                              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 w-full flex-1">
                                <div className="md:col-span-6">
                                  <Input 
                                    value={item.title} 
                                    onChange={(e: any) => {
                                      const newMatters = [...formData.delegatedMatters];
                                      newMatters[index].title = e.target.value;
                                      setFormData({ ...formData, delegatedMatters: newMatters });
                                    }} 
                                    placeholder="민원명"
                                  />
                                </div>
                                <div className="md:col-span-2 relative">
                                  <Input 
                                    type="number"
                                    min="0"
                                    value={item.quantity} 
                                    onChange={(e: any) => {
                                      let val = parseInt(e.target.value);
                                      if (isNaN(val) || val < 0) val = 0;
                                      const newMatters = [...formData.delegatedMatters];
                                      newMatters[index].quantity = val.toString();
                                      setFormData({ ...formData, delegatedMatters: newMatters });
                                    }} 
                                    placeholder="발급통수"
                                    className="pr-8"
                                  />
                                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-neutral-500 font-medium">통</span>
                                </div>
                                <div className="md:col-span-4 flex gap-2">
                                  <Input 
                                    value={item.usage} 
                                    onChange={(e: any) => {
                                      const newMatters = [...formData.delegatedMatters];
                                      newMatters[index].usage = e.target.value;
                                      setFormData({ ...formData, delegatedMatters: newMatters });
                                    }} 
                                    placeholder="용도"
                                    className="flex-1"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const newMatters = formData.delegatedMatters.filter((_, i) => i !== index);
                                      if (newMatters.length === 0) newMatters.push({ title: '', quantity: '0', usage: '' });
                                      setFormData({ ...formData, delegatedMatters: newMatters });
                                    }}
                                    className="p-3 bg-red-50 hover:bg-red-100 text-red-500 dark:bg-red-900/20 dark:hover:bg-red-900/40 rounded-xl transition-colors shrink-0"
                                  >
                                    <X size={16} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                          
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => {
                                setFormData({
                                  ...formData,
                                  delegatedMatters: [...formData.delegatedMatters, { title: '', quantity: '0', usage: '' }]
                                });
                              }}
                              title="추가하기"
                              aria-label="추가하기"
                              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </div>
                      </FormGroup>
                    </div>
                  </FormSection>

                  <FormSection title="작성일자">
                        <div className="bg-neutral-50/50 dark:bg-neutral-800/30 p-5 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/50">
                      
                      <FormGroup icon={Calendar} label="날짜">
                        <div className="w-full">
                          <DatePicker
                              selected={formData.warrantYear && formData.warrantMonth && formData.warrantDay ? new Date(`${formData.warrantYear.padStart(4, '0')}-${formData.warrantMonth.padStart(2, '0')}-${formData.warrantDay.padStart(2, '0')}`) : null}
                              onChange={(date) => {
                                  const val = date ? format(date, 'yyyy-MM-dd') : '';
                                  if (val) {
                                      const parts = val.split('-');
                                      setFormData(prev => ({ ...prev, warrantYear: parts[0] || '', warrantMonth: parts[1] || '', warrantDay: parts[2] || '' }));
                                  } else {
                                      setFormData(prev => ({ ...prev, warrantYear: '', warrantMonth: '', warrantDay: '' }));
                                  }
                              }}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              placeholderText="YYYY-MM-DD"
                              className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                          />
                        </div>
                      </FormGroup>
                    </div>
                  </FormSection>
                    </>
                  )}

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
