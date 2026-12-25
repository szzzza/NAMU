import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Download, ChevronLeft, FileText, AlertCircle, User, Calendar, MapPin, Phone, IdCard, Info } from 'lucide-react';
import { Task, UserProfile } from '../types';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { embedKoreanFont } from '../utils/pdfFontLoader';
import { Buffer } from 'buffer';
import { Document, Page, pdfjs } from 'react-pdf';
import DatePicker, { registerLocale } from 'react-datepicker';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale/ko';
import { formatPhoneNumber } from '../lib/utils';
import { renderPdfMappings } from '../utils/renderPdfMappings';
import { agencyConfirmationMapping } from '../config/pdfMappings/agencyConfirmationMapping';
import { resolveProductionPdfSource } from '../services/productionPdfTemplateService';
import { resolveProductionPdfMapping } from '../services/pdfTemplateMappingService';
import { injectCustomerSignatureIfAvailable } from '../services/pdfSignatureService';
import { PdfSignatureOptionBanner } from './PdfSignatureOptionBanner';
import { isOtherTaskContent } from '../utils/taskContentUtils';
import { openDocumentPreview } from '../utils/documentPreviewStore';
import { useData } from '../contexts/DataContext';
import {
  STAMP_NONE_VALUE,
  StaffStampMap,
  canSelectAnyStaffStamp,
  injectAssigneeStampIfAvailable,
  loadAccessibleStaffStamps,
  resolveDefaultStampOwnerUid,
  templateHasAssigneeStampMapping,
} from '../services/staffStampService';
import { StaffStampSelectorBanner } from './StaffStampSelectorBanner';
import {
  listStaffTemplatePdfs,
  stripOfficeAndAgentFieldsForStaffPdf,
} from '../services/staffTemplatePdfService';

registerLocale('ko', ko);

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface AgencyConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task;
  profile: UserProfile;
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

export default function AgencyConfirmationModal({ isOpen, onClose, task, profile }: AgencyConfirmationModalProps) {
  const { users } = useData();
  const [step, setStep] = useState(1);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfSourceType, setPdfSourceType] = useState<'writable_pdf' | 'built_in' | null>(null);
  const [pdfFallbackReason, setPdfFallbackReason] = useState<string | null>(null);
  const [coordSourceType, setCoordSourceType] = useState<'version' | 'published' | 'built_in' | null>(null);
  const [coordVersion, setCoordVersion] = useState<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [pdfGenerationError, setPdfGenerationError] = useState<string | null>(null);
  const [useSignature, setUseSignature] = useState(true);
  const [sigInfo, setSigInfo] = useState<{
    hasSignatureField: boolean;
    activeSignature: any | null;
  }>({ hasSignatureField: false, activeSignature: null });
  const [staffStamps, setStaffStamps] = useState<StaffStampMap>({});
  const [isLoadingStamps, setIsLoadingStamps] = useState(false);
  const [hasStampField, setHasStampField] = useState(false);
  const [selectedStampOwnerUid, setSelectedStampOwnerUid] = useState<string>(STAMP_NONE_VALUE);

  const [formData, setFormData] = useState({
    foreignerName: '',
    foreignerBirthDate: '',
    foreignerPassportNo: '',
    foreignerAlienRegNo: '',
    foreignerPhone: '',
    foreignerVisaStatus: '',
    delegatedTasks: [] as string[],
    otherTaskDetail: '',
    confirmDate: new Date(),
  });

  useEffect(() => {
    if (isOpen && task) {
      setStep(1);
      setPdfUrl(null);
      setPdfBlob(null);
      setPdfGenerationError(null);
      setUseSignature(true);
      setSigInfo({ hasSignatureField: false, activeSignature: null });
      setSelectedStampOwnerUid(
        resolveDefaultStampOwnerUid({
          profile,
          assignedStaffId: task.assignedStaffId,
        })
      );
      
      const isOther = isOtherTaskContent(task.taskContent);
      const customOtherDetail = isOther ? (task.customTaskContent || '').trim() : '';

      setFormData(prev => ({
        ...prev,
        foreignerName: task.customerName || '',
        foreignerBirthDate: task.customerBirthDate || '',
        foreignerPassportNo: task.passportNumber || task.personalDetails?.passportNumber || '',
        foreignerAlienRegNo: task.registrationNumber || task.personalDetails?.alienRegistrationNumber || '',
        foreignerPhone: formatPhoneNumber(task.customerContact || ''),
        foreignerVisaStatus: (task.taskContent?.includes('체류자격 부여') || task.taskContent?.includes('체류자격 변경')) ? (task.targetVisaType || task.visaType || '') : (task.visaType || ''),
        delegatedTasks: isOther && customOtherDetail ? ['기타신고'] : [],
        otherTaskDetail: customOtherDetail,
        confirmDate: new Date(),
      }));
    }
  }, [isOpen, task, profile]);

  const [staffPdfUids, setStaffPdfUids] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen || !task) return;
    let cancelled = false;
    setIsLoadingStamps(true);
    Promise.all([
      loadAccessibleStaffStamps(profile),
      resolveProductionPdfMapping("agency_confirmation"),
      listStaffTemplatePdfs("agency_confirmation"),
    ])
      .then(([stamps, mappingResult, staffPdfs]) => {
        if (cancelled) return;
        setStaffStamps(stamps);
        setStaffPdfUids(new Set(Object.keys(staffPdfs || {})));
        setHasStampField(templateHasAssigneeStampMapping(mappingResult?.mapping?.fields));
      })
      .catch((err) => {
        console.warn('[AgencyConfirmationModal] Failed to load staff stamps/pdfs:', err);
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
    if (step === 2) {
      void generatePdf(undefined, nextOwnerUid);
    }
  };

  const generatePdf = async (signatureOption?: boolean, overrideStampOwnerUid?: string) => {
    setIsGenerating(true);
    setPdfGenerationError(null);
    const effectiveUseSig = signatureOption !== undefined ? signatureOption : useSignature;
    const effectiveStampOwnerUid = !canSelectAnyStaffStamp(profile?.role)
      ? (profile?.uid || STAMP_NONE_VALUE)
      : (overrideStampOwnerUid !== undefined ? overrideStampOwnerUid : selectedStampOwnerUid);
    try {
      const [sourceResult, mappingResult] = await Promise.all([
        resolveProductionPdfSource("agency_confirmation", { staffUid: effectiveStampOwnerUid }),
        resolveProductionPdfMapping("agency_confirmation"),
      ]);

      setPdfSourceType(sourceResult.sourceType);
      setPdfFallbackReason(sourceResult.fallbackReason || null);
      setCoordSourceType(mappingResult.sourceType);
      setCoordVersion(mappingResult.publishedVersion || null);

      if (sourceResult.sourceType === "built_in" && sourceResult.fallbackReason) {
        console.warn(`업로드된 작성용 PDF를 불러오지 못해 기본 서식을 사용했습니다.\n사유: ${sourceResult.fallbackReason}`);
      }

      let pdfDoc;
      try {
        pdfDoc = await PDFDocument.load(sourceResult.bytes);
      } catch (err) {
        throw new Error('PDF 템플릿 파일의 형식이 올바르지 않습니다.');
      }
      
      const customFont = await embedKoreanFont(pdfDoc);

      const pages = pdfDoc.getPages();
      if (pages.length === 0) throw new Error('PDF 템플릿 페이지가 존재하지 않습니다.');

      const tasksStr = formData.delegatedTasks.join(', ') + 
        (formData.delegatedTasks.includes('기타신고') && formData.otherTaskDetail ? ` (${formData.otherTaskDetail})` : '');

      const fieldValues: Record<string, any> = {
        foreignerName: formData.foreignerName,
        foreignerBirthDate: formData.foreignerBirthDate,
        foreignerPassportNo: formData.foreignerPassportNo,
        foreignerAlienRegNo: formData.foreignerAlienRegNo,
        foreignerPhone: formData.foreignerPhone,
        foreignerVisaStatus: formData.foreignerVisaStatus,
        tasksStr: tasksStr
      };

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
          templateId: "agency_confirmation",
          templateVersionId: mappingResult.activeVersionId,
        });
        setSigInfo({
          hasSignatureField: sigRes.hasSignatureField,
          activeSignature: sigRes.activeSignature,
        });
      }

      const finalFieldValues = sourceResult.isStaffCustomPdf
        ? stripOfficeAndAgentFieldsForStaffPdf("agency_confirmation", fieldValues)
        : fieldValues;

      renderPdfMappings(pages, mappingResult.mapping.fields, finalFieldValues, customFont);

      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setPdfBlob(blob);
      setPdfUrl(url);
      setStep(2);
    } catch (err: any) {
      console.error('PDF Generation failed:', err);
      let errMsg = err.message || 'PDF 생성 중 오류가 발생했습니다. 파일이 유효한지 확인해주세요.';
      if (errMsg.includes('비어있습니다') || errMsg.includes('올바르지 않습니다') || errMsg.includes('찾을 수 없습니다')) {
        errMsg = '작성이 지원되지 않는 폼입니다. (빈 파일이거나 유효하지 않은 PDF)';
      }
      setPdfGenerationError(errMsg);
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePrint = () => {
    if (!pdfUrl) return;
    openDocumentPreview({
      blob: pdfBlob || undefined,
      url: pdfUrl,
      name: '대행업무_수행확인서.pdf',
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
          className="bg-neutral-50 dark:bg-neutral-900 w-full max-w-[900px] h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-neutral-200 dark:border-neutral-800 relative z-10"
        >
          <div className="bg-white dark:bg-neutral-900 px-6 py-4 flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 shrink-0">
            <div className="flex flex-col">
              <h1 className="text-xl sm:text-2xl text-neutral-900 dark:text-white tracking-wider font-semibold">
                대행업무 수행확인서 작성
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
                {pdfGenerationError && (
                  <div className="mb-6 p-4 rounded-xl border border-red-200 bg-red-50 text-red-600 dark:bg-red-900/10 dark:border-red-900/30 flex gap-3 text-sm font-medium items-start">
                    <AlertCircle size={20} className="shrink-0 mt-0.5" />
                    <p>{pdfGenerationError}</p>
                  </div>
                )}
                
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

                <FormSection title="외국인 인적사항">
                  <div className="bg-neutral-50/50 dark:bg-neutral-800/30 p-5 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/50">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                      <FormGroup icon={User} label="성명">
                        <Input value={formData.foreignerName} onChange={(e: any) => setFormData(f => ({...f, foreignerName: e.target.value}))} placeholder="성명" />
                      </FormGroup>
                      <FormGroup icon={Calendar} label="생년월일">
                        <Input value={formData.foreignerBirthDate} onChange={(e: any) => setFormData(f => ({...f, foreignerBirthDate: e.target.value}))} placeholder="생년월일" />
                      </FormGroup>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 mb-4">
                      <FormGroup icon={IdCard} label="여권번호">
                        <Input value={formData.foreignerPassportNo} onChange={(e: any) => setFormData(f => ({...f, foreignerPassportNo: e.target.value}))} placeholder="여권번호" />
                      </FormGroup>
                      <FormGroup icon={IdCard} label="외국인등록번호">
                        <Input value={formData.foreignerAlienRegNo} onChange={(e: any) => setFormData(f => ({...f, foreignerAlienRegNo: e.target.value}))} placeholder="외국인등록번호" />
                      </FormGroup>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                      <FormGroup icon={Phone} label="연락처">
                        <Input value={formData.foreignerPhone} onChange={(e: any) => setFormData(f => ({...f, foreignerPhone: e.target.value}))} placeholder="연락처" />
                      </FormGroup>
                      <FormGroup icon={FileText} label="체류자격">
                        <Input value={formData.foreignerVisaStatus} onChange={(e: any) => setFormData(f => ({...f, foreignerVisaStatus: e.target.value}))} placeholder="체류자격" />
                      </FormGroup>
                    </div>
                  </div>
                </FormSection>

                <FormSection title="위임 대행업무">
                  <div className="bg-neutral-50/50 dark:bg-neutral-800/30 p-5 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/50 space-y-4">
                    
                    {/* 허가 관련 */}
                    <div className="space-y-2">
                      <h5 className="text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">허가 관련 업무</h5>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        {['체류기간 연장허가', '체류자격 변경허가', '체류자격 부여', '자격외활동허가', '근무처변경허가', '재입국허가'].map((item) => (
                          <label key={item} className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700/50 bg-white dark:bg-neutral-800 cursor-pointer hover:border-indigo-400 focus-within:border-indigo-500 transition-colors overflow-hidden">
                            <input 
                              type="checkbox"
                              checked={formData.delegatedTasks.includes(item)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setFormData(prev => ({
                                  ...prev,
                                  delegatedTasks: checked 
                                    ? [...prev.delegatedTasks, item]
                                    : prev.delegatedTasks.filter(m => m !== item)
                                }));
                              }}
                              className="w-4 h-4 shrink-0 text-indigo-600 bg-neutral-100 border-neutral-300 rounded focus:ring-indigo-500 dark:focus:ring-indigo-600 dark:ring-offset-neutral-800 focus:ring-2 dark:bg-neutral-700 dark:border-neutral-600 cursor-pointer"
                            />
                            <span className="text-xs text-neutral-700 dark:text-neutral-300 font-medium select-none truncate">
                              {item}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-solid border-neutral-200 dark:border-neutral-700/50 my-4" />

                    {/* 신고 관련 */}
                    <div className="space-y-2">
                      <h5 className="text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">신고 관련 업무</h5>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-center">
                        {['체류지 변경신고', '등록사항 변경신고', '기타신고'].map((item) => (
                          <div key={item} className={`flex items-center gap-2 ${item === '기타신고' && formData.delegatedTasks.includes('기타신고') ? 'md:col-span-2' : ''}`}>
                            <label className="flex-1 flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700/50 bg-white dark:bg-neutral-800 cursor-pointer hover:border-indigo-400 focus-within:border-indigo-500 transition-colors overflow-hidden">
                              <input 
                                  type="checkbox"
                                  checked={formData.delegatedTasks.includes(item)}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setFormData(prev => ({
                                      ...prev,
                                      delegatedTasks: checked 
                                        ? [...prev.delegatedTasks, item]
                                        : prev.delegatedTasks.filter(m => m !== item),
                                      ...(item === '기타신고' && !checked ? { otherTaskDetail: '' } : {})
                                    }));
                                  }}
                                  className="w-4 h-4 shrink-0 text-indigo-600 bg-neutral-100 border-neutral-300 rounded focus:ring-indigo-500 dark:focus:ring-indigo-600 dark:ring-offset-neutral-800 focus:ring-2 dark:bg-neutral-700 dark:border-neutral-600 cursor-pointer"
                              />
                              <span className="text-xs text-neutral-700 dark:text-neutral-300 font-medium select-none truncate">
                                {item}
                              </span>
                            </label>
                            {item === '기타신고' && formData.delegatedTasks.includes('기타신고') && (
                              <Input 
                                placeholder="신고 내용"
                                value={formData.otherTaskDetail}
                                onChange={(e: any) => setFormData(f => ({ ...f, otherTaskDetail: e.target.value }))}
                                className="flex-1"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-solid border-neutral-200 dark:border-neutral-700/50 my-4" />

                    {/* 발급/수령 관련 */}
                    <div className="space-y-2">
                      <h5 className="text-xs font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">등록증 발급 및 수령</h5>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        {['외국인등록(거소)', '등록증(영주증) 수령', '등록증(영주증) 재발급'].map((item) => (
                          <label key={item} className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700/50 bg-white dark:bg-neutral-800 cursor-pointer hover:border-indigo-400 focus-within:border-indigo-500 transition-colors overflow-hidden">
                            <input 
                              type="checkbox"
                              checked={formData.delegatedTasks.includes(item)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setFormData(prev => ({
                                  ...prev,
                                  delegatedTasks: checked 
                                    ? [...prev.delegatedTasks, item]
                                    : prev.delegatedTasks.filter(m => m !== item)
                                }));
                              }}
                              className="w-4 h-4 shrink-0 text-indigo-600 bg-neutral-100 border-neutral-300 rounded focus:ring-indigo-500 dark:focus:ring-indigo-600 dark:ring-offset-neutral-800 focus:ring-2 dark:bg-neutral-700 dark:border-neutral-600 cursor-pointer"
                            />
                            <span className="text-xs text-neutral-700 dark:text-neutral-300 font-medium select-none truncate">
                              {item}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                </FormSection>

                <FormSection title="작성일자">
                  <div className="bg-neutral-50/50 dark:bg-neutral-800/30 p-5 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/50">
                    <FormGroup icon={Calendar} label="작성일자">
                      <DatePicker
                        selected={formData.confirmDate}
                        onChange={(date) => setFormData(prev => ({ ...prev, confirmDate: date || new Date() }))}
                        dateFormat="yyyy-MM-dd"
                        locale="ko"
                        showYearDropdown
                        showMonthDropdown
                        dropdownMode="select"
                        yearDropdownItemNumber={100}
                        scrollableYearDropdown
                        className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                      />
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
                    onClick={() => {
                      const a = document.createElement('a');
                      a.href = pdfUrl || '';
                      a.download = `대행업무수행확인서_${formData.foreignerName || '고객'}.pdf`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                    }}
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
