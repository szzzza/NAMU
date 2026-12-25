import { parseDate, escapeMarkdownLists, formatVisaInfoModal, formatVisaCardContent } from '../lib/utils';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { X, Printer, Download, ChevronRight, ChevronLeft, User, Calendar, Flag, MapPin, Phone, Briefcase, CreditCard, IdCard, Globe, BookOpen, Building, FileText, ChevronDown, Mail, Info } from 'lucide-react';
import { Task, UserProfile } from '../types';
import { useData } from '../contexts/DataContext';
import { PDFDocument, rgb } from 'pdf-lib';
import { renderPdfMappings } from '../utils/renderPdfMappings';
import { integratedApplicationMapping } from '../config/pdfMappings/integratedApplicationMapping';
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
  templateHasAssigneeStampMapping,
} from '../services/staffStampService';
import { StaffStampSelectorBanner } from './StaffStampSelectorBanner';
import {
  listStaffTemplatePdfs,
  stripOfficeAndAgentFieldsForStaffPdf,
} from '../services/staffTemplatePdfService';
import fontkit from '@pdf-lib/fontkit';
import { embedKoreanFont } from '../utils/pdfFontLoader';
import { Buffer } from 'buffer';
import { Document, Page, pdfjs } from 'react-pdf';
import { doc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { cn, formatRegistrationNumber } from '../lib/utils';
import DatePicker, { registerLocale } from 'react-datepicker';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale/ko';
import SearchableSelect from './SearchableSelect';
import { isOtherTaskContent } from '../utils/taskContentUtils';

registerLocale('ko', ko);

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface IntegratedApplicationModalProps {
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

const FormGroup = ({ label, icon: Icon, children }: { label: React.ReactNode, icon?: any, children: React.ReactNode }) => (
  <div className="space-y-1.5">
    <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-neutral-400 dark:text-neutral-500 tracking-wider ml-1">
      {Icon && <Icon size={14} className="text-neutral-400 dark:text-neutral-500" />}
      {label}
    </div>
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

const VISA_TASK_CONTENTS = [
  '외국인 등록 (Alien Registration)',
  '등록사항 변경신고 (Report of Changes in Registered Information)',
  '등록증 재발급 (Re-issuance of Registration Card)',
  '체류자격 부여 (Granting Status of Residence)',
  '체류기간 연장허가 (Extension of Stay)',
  '체류자격 변경허가 (Change of Status of Residence)',
  '체류자격 외 활동허가 (Permission for Activities outside Status of Residence)',
  '근무처변경·추가 (Change or Addition of Workplace)',
  '재입국 허가(단수, 복수) (Re-entry Permit (Single, Multiple))'
] as const;

export default function IntegratedApplicationModal({ isOpen, onClose, task, profile }: IntegratedApplicationModalProps) {
  const { users, visaTaskContents, taskChecklists, visaTypes, nationalities, badgeDescriptions } = useData();

  const allTaskContents = React.useMemo(() => {
    const contents: string[] = [];
    const seen = new Set<string>();

    const addIfUnique = (content: string) => {
      if (content && !seen.has(content)) {
        seen.add(content);
        contents.push(content);
      }
    };

    // 1. Add from visaTaskContents (Firestore)
    if (visaTaskContents) {
      visaTaskContents.forEach(item => addIfUnique(item.content));
    }

    // 2. If Firestore list is empty, use the hardcoded default list
    if (!visaTaskContents || visaTaskContents.length === 0) {
      VISA_TASK_CONTENTS.forEach(content => addIfUnique(content));
    }

    // 3. Add from taskChecklists (Firestore)
    if (taskChecklists) {
      taskChecklists.forEach(c => addIfUnique(c.taskContent));
    }

    return contents;
  }, [visaTaskContents, taskChecklists]);

  const [step, setStep] = useState(1);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfSourceType, setPdfSourceType] = useState<'writable_pdf' | 'built_in' | null>(null);
  const [pdfFallbackReason, setPdfFallbackReason] = useState<string | null>(null);
  const [coordSourceType, setCoordSourceType] = useState<'version' | 'published' | 'built_in' | null>(null);
  const [coordVersion, setCoordVersion] = useState<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [selectedDescriptionModal, setSelectedDescriptionModal] = useState<{ title: string, content: string } | null>(null);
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
    surname: '',
    givenNames: '',
    birthYear: '',
    birthMonth: '',
    birthDay: '',
    applicationYear: '',
    applicationMonth: '',
    applicationDay: '',
    gender: '',
    applicationType: '',
    targetVisaType: '',
    job: '',
    annualIncome: '',
    bankName: '',
    accountNumber: '',
    nationality: '',
    alienRegistrationNumber: '',
    passportNumber: '',
    passportIssueDate: '',
    passportExpiryDate: '',
    address: '',
    homeCountryAddress: '',
    phoneNumber: '',
    homeCountryPhoneNumber: '',
    mobilePhoneNumber: '',
    email: '',
    isEnrolled: false,
    schoolStatus: 'none',
    schoolName: '',
    schoolPhoneNumber: '',
    schoolType: '',
    currentWorkplaceName: '',
    currentWorkplaceRegNum: '',
    currentWorkplacePhone: '',
    plannedWorkplaceName: '',
    plannedWorkplaceRegNum: '',
    plannedWorkplacePhone: '',
    reentryDate: '',
  });

  const lastInitializedTaskIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (isOpen && task) {
      if (lastInitializedTaskIdRef.current !== task.id) {
        lastInitializedTaskIdRef.current = task.id;
        
        setStep(1);
        setPdfUrl(null);
        setPdfBlob(null);
        setSelectedStampOwnerUid(
          resolveDefaultStampOwnerUid({
            profile,
            assignedStaffId: task.assignedStaffId,
          })
        );

        const today = new Date();
        const dateObj = task.createdAt ? new Date(task.createdAt) : today;

        let bYear = '';
        let bMonth = '';
        let bDay = '';

        if (task.customerBirthDate) {
          // parse YYYY-MM-DD or similar
          const parts = task.customerBirthDate.replace(/\D/g, '').match(/^(\d{4})(\d{2})?(\d{2})?/);
          if (parts) {
            bYear = parts[1] || '';
            bMonth = parts[2] || '';
            bDay = parts[3] || '';
          }
        }

        let finalSurname = task.customerName || '';
        let finalGivenNames = '';

        if (task.customerType === 'foreigner' && task.customerName && task.customerName.includes(' ')) {
          const parts = task.customerName.split(' ');
          finalSurname = parts[0] || '';
          finalGivenNames = parts.slice(1).join(' ') || '';
        }

        const defaultData = {
          surname: finalSurname,
          givenNames: finalGivenNames,
          birthYear: bYear,
          birthMonth: bMonth,
          birthDay: bDay,
          applicationYear: dateObj.getFullYear().toString(),
          applicationMonth: (dateObj.getMonth() + 1).toString().padStart(2, '0'),
          applicationDay: dateObj.getDate().toString().padStart(2, '0'),
          gender: task.customerGender || '',
          applicationType: isOtherTaskContent(task.taskContent) ? '' : (task.taskContent || ''),
          targetVisaType: (task.targetVisaType || '').replace(/[^A-Za-z0-9-]/g, '').toUpperCase(),
          job: task.job || '', 
          annualIncome: task.annualIncome || '', 
          bankName: task.bankName || '', 
          accountNumber: task.accountNumber || '', 
          nationality: task.nationality || '', 
          alienRegistrationNumber: task.registrationNumber || '',
          passportNumber: task.passportNumber || '', 
          passportIssueDate: task.passportIssueDate || '', 
          passportExpiryDate: task.passportExpiryDate || '', 
          address: task.customerAddress ? `${task.customerAddress} ${task.customerAddressDetail || ''}`.trim() : '',
          homeCountryAddress: '', 
          phoneNumber: '', 
          homeCountryPhoneNumber: '', 
          mobilePhoneNumber: task.customerContact || '',
          email: task.customerEmail || '',
          isEnrolled: task.schoolStatus !== 'none', 
          schoolStatus: task.schoolStatus || 'none',
          schoolName: task.schoolName || '', 
          schoolPhoneNumber: task.schoolPhoneNumber || '', 
          schoolType: task.schoolType === 'accredited' ? '인가' : (task.schoolType === 'non-accredited' ? '비인가' : ''),
          currentWorkplaceName: task.workplace || '', 
          currentWorkplaceRegNum: '', 
          currentWorkplacePhone: '',
          plannedWorkplaceName: '', 
          plannedWorkplaceRegNum: '', 
          plannedWorkplacePhone: '',
          reentryDate: '',
        };

        if ((task as any).applicationFormData) {
          const fd = (task as any).applicationFormData;
          setFormData({
            ...defaultData,
            ...fd,
            surname: fd.surname || finalSurname || '',
            givenNames: fd.givenNames || finalGivenNames || '',
            applicationType: isOtherTaskContent(task.taskContent) ? '' : (task.taskContent || fd.applicationType || ''),
            targetVisaType: (task.targetVisaType || fd.targetVisaType || '').replace(/[^A-Za-z0-9-]/g, '').toUpperCase(),
            birthYear: bYear || fd.birthYear || '',
            birthMonth: bMonth || fd.birthMonth || '',
            birthDay: bDay || fd.birthDay || '',
            gender: task.customerGender || fd.gender || '',
            bankName: task.bankName || fd.bankName || '',
            accountNumber: task.accountNumber || fd.accountNumber || '',
            job: task.job || fd.job || '', 
            annualIncome: task.annualIncome || fd.annualIncome || '', 
            nationality: task.nationality || fd.nationality || '', 
            alienRegistrationNumber: task.registrationNumber || fd.alienRegistrationNumber || '',
            passportNumber: task.passportNumber || fd.passportNumber || '',
            passportIssueDate: task.passportIssueDate || fd.passportIssueDate || '',
            passportExpiryDate: task.passportExpiryDate || fd.passportExpiryDate || '',
            address: task.customerAddress ? `${task.customerAddress} ${task.customerAddressDetail || ''}`.trim() : fd.address || '',
            mobilePhoneNumber: task.customerContact || fd.mobilePhoneNumber || '',
            email: task.customerEmail || fd.email || '',
            isEnrolled: task.schoolStatus !== 'none',
            schoolStatus: task.schoolStatus || 'none',
            schoolName: task.schoolName || fd.schoolName || '',
            schoolPhoneNumber: task.schoolPhoneNumber || fd.schoolPhoneNumber || '',
            schoolType: task.schoolType === 'accredited' ? '인가' : (task.schoolType === 'non-accredited' ? '비인가' : fd.schoolType || ''),
            currentWorkplaceName: task.workplace || fd.currentWorkplaceName || '',
            reentryDate: fd.reentryDate || fd.reentryPeriodStart || '',
          });
        } else {
          setFormData(defaultData);
        }
      }
    }
  }, [isOpen, task, profile]);

  const [staffPdfUids, setStaffPdfUids] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen || !task) return;
    let cancelled = false;
    setIsLoadingStamps(true);
    Promise.all([
      loadAccessibleStaffStamps(profile),
      resolveProductionPdfMapping("integrated_application"),
      listStaffTemplatePdfs("integrated_application"),
    ])
      .then(([stamps, mappingResult, staffPdfs]) => {
        if (cancelled) return;
        setStaffStamps(stamps);
        setStaffPdfUids(new Set(Object.keys(staffPdfs || {})));
        setHasStampField(templateHasAssigneeStampMapping(mappingResult?.mapping?.fields));
      })
      .catch((err) => {
        console.warn('[IntegratedApplicationModal] Failed to load staff stamps/pdfs:', err);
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

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const generatePdf = async (signatureOption?: boolean, overrideStampOwnerUid?: string) => {
    setIsGenerating(true);
    const effectiveUseSig = signatureOption !== undefined ? signatureOption : useSignature;
    const effectiveStampOwnerUid = !canSelectAnyStaffStamp(profile?.role)
      ? (profile?.uid || STAMP_NONE_VALUE)
      : (overrideStampOwnerUid !== undefined ? overrideStampOwnerUid : selectedStampOwnerUid);
    try {
      const taskRef = doc(db, 'tasks', task.id);
      try {
        await updateDoc(taskRef, {
          applicationFormData: formData
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `tasks/${task.id}`);
      }

      const [sourceResult, mappingResult] = await Promise.all([
        resolveProductionPdfSource("integrated_application", { staffUid: effectiveStampOwnerUid }),
        resolveProductionPdfMapping("integrated_application"),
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

      
      // Extract data into field values
      const fieldValues: Record<string, string | boolean | string[]> = {};
      
      fieldValues.surname = formData.surname || '';
      fieldValues.givenNames = formData.givenNames || '';
      fieldValues.birthYear = formData.birthYear || '';
      fieldValues.birthMonth = formData.birthMonth || '';
      fieldValues.birthDay = formData.birthDay || '';
      
      const appDate = `${formData.applicationYear || '    '}. ${formData.applicationMonth || '  '}. ${formData.applicationDay || '  '}`;
      fieldValues.appDate = appDate;
      
      if (formData.gender === 'male') fieldValues.gender_male = true;
      if (formData.gender === 'female') fieldValues.gender_female = true;

      if (formData.nationality) {
          const nat = formData.nationality;
          if (nat.length > 4) {
            const lines = [];
            for (let i = 0; i < nat.length; i += 4) {
              lines.push(nat.substring(i, i + 4));
            }
            fieldValues.nationality_multiline = lines;
          } else {
            fieldValues.nationality = nat;
          }
      }

      if (formData.alienRegistrationNumber) {
          const digits = formData.alienRegistrationNumber.replace(/\D/g, '');
          for (let i = 0; i < Math.min(digits.length, 13); i++) {
            fieldValues[`alienReg_${i}`] = digits[i];
          }
      }

      fieldValues.passportNumber = formData.passportNumber || '';
      if (formData.passportIssueDate) fieldValues.passportIssueDate = formData.passportIssueDate.replace(/-/g, '.');
      if (formData.passportExpiryDate) fieldValues.passportExpiryDate = formData.passportExpiryDate.replace(/-/g, '.');

      // Manual wrap logic for address to strictly preserve baseline
      if (formData.address) {
          try {
            const maxWidth = 420;
            const words = formData.address.split(' ');
            let line1 = '';
            let line2 = '';
            for (const word of words) {
              if (!line2) {
                const testLine = line1 ? `${line1} ${word}` : word;
                const width = customFont.widthOfTextAtSize(testLine, 10);
                if (width <= maxWidth) {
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
          } catch (e) {
            fieldValues.address_fallback = formData.address;
          }
      }

      fieldValues.mobilePhoneNumber = formData.mobilePhoneNumber || '';
      fieldValues.phoneNumber = formData.phoneNumber || '';

      if (formData.homeCountryAddress) {
          try {
            const maxWidth = customFont.widthOfTextAtSize('Defence Road, Shahabpura, Sialkot, 51310', 10);
            const words = formData.homeCountryAddress.split(' ');
            let line1 = '';
            let line2 = '';
            for (const word of words) {
              if (!line2) {
                const testLine = line1 ? `${line1} ${word}` : word;
                const width = customFont.widthOfTextAtSize(testLine, 10);
                if (width <= maxWidth) {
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
          } catch (e) {
            fieldValues.homeCountryAddress_fallback = formData.homeCountryAddress;
          }
      }

      if (formData.homeCountryPhoneNumber) {
          const parts = formData.homeCountryPhoneNumber.split('-');
          if (parts.length >= 3) {
            const line1 = parts.slice(0, 2).join('-');
            const line2 = parts.slice(2).join('-');
            fieldValues.homeCountryPhone_multiline = [line1 + '-', line2];
          } else {
            fieldValues.homeCountryPhone = formData.homeCountryPhoneNumber;
          }
      }

      if (formData.annualIncome) {
          fieldValues.annualIncome = Number(formData.annualIncome.replace(/[^\d]/g, '')).toLocaleString();
      }

      fieldValues.job = formData.job || '';
      
      if (formData.reentryDate) {
          fieldValues.reentryDate = formData.reentryDate.replace(/-/g, '.');
      }
      
      fieldValues.email = formData.email || '';

      if (formData.bankName || formData.accountNumber) {
          const bankName = formData.bankName ? `(${formData.bankName})` : '';
          const accountNumber = formData.accountNumber || '';
          fieldValues.bankAccountStr = `${bankName} ${accountNumber}`.trim();
      }

      if (formData.surname || formData.givenNames) {
          const surname = formData.surname || '';
          const givenNames = formData.givenNames || '';
          const fullName = `${surname} ${givenNames}`.trim();
          
          fieldValues.surname = surname;
          fieldValues.givenNames = givenNames;
          fieldValues.fullName = fullName;
          fieldValues.adminFullName = fullName;
          fieldValues.adminSurname = surname;
          fieldValues.adminGivenNames = givenNames;
      }

      if (formData.schoolStatus && formData.schoolStatus !== 'none') {
          if (formData.schoolStatus === 'preschool') fieldValues.preschool = true;
          if (formData.schoolStatus === 'elementary') fieldValues.elementary = true;
          if (formData.schoolStatus === 'middle') fieldValues.middle = true;
          if (formData.schoolStatus === 'high') fieldValues.high = true;
      }
      
      if (formData.schoolType) {
          if (formData.schoolType === '인가') fieldValues.schoolType_in = true;
          if (formData.schoolType === '비인가') fieldValues.schoolType_out = true;
      }

      if (formData.schoolName) {
          const name = formData.schoolName.trim();
          if (name.length >= 6 && /(초등학교|중학교|고등학교|학교)$/.test(name)) {
            const match = name.match(/(.*?)\s*(초등학교|중학교|고등학교|학교)$/);
            if (match && match[1]) {
              fieldValues.schoolName_l1 = match[1];
              fieldValues.schoolName_l2 = match[2];
            } else {
              fieldValues.schoolName_1line = name;
            }
          } else {
            fieldValues.schoolName_1line = name;
          }
      }

      if (formData.schoolPhoneNumber) {
          const phone = formData.schoolPhoneNumber.trim();
          const hyphens = phone.match(/-/g);
          if (hyphens && hyphens.length >= 2) {
            const index = phone.indexOf('-');
            fieldValues.schoolPhone_l1 = phone.substring(0, index + 1);
            fieldValues.schoolPhone_l2 = phone.substring(index + 1);
          } else {
            fieldValues.schoolPhone_1line = phone;
          }
      }

      const getWrappedWorkplaceName = (name) => {
          if (name.length > 7) {
            return { l1: name.substring(0, 7), l2: name.substring(7) };
          } else {
            return { line1: name };
          }
      };

      const getWrappedRegNum = (regNum) => {
          const parts = regNum.split('-');
          if (parts.length >= 3) {
            return { l1: parts[0] + '-' + parts[1] + '-', l2: parts.slice(2).join('-') };
          } else {
            return { line1: regNum };
          }
      };

      const getWrappedPhone = (phone) => {
          const hyphens = phone.match(/-/g);
          if (hyphens && hyphens.length >= 2) {
            const firstHyphenIndex = phone.indexOf('-');
            return { l1: phone.substring(0, firstHyphenIndex + 1), l2: phone.substring(firstHyphenIndex + 1) };
          } else {
            return { line1: phone };
          }
      };

      if (formData.currentWorkplaceName) {
          const res = getWrappedWorkplaceName(formData.currentWorkplaceName);
          if (res.l1) { fieldValues.currentWorkplaceName_l1 = res.l1; fieldValues.currentWorkplaceName_l2 = res.l2; }
          else { fieldValues.currentWorkplaceName_1line = res.line1; }
      }
      if (formData.currentWorkplaceRegNum) {
          const res = getWrappedRegNum(formData.currentWorkplaceRegNum);
          if (res.l1) { fieldValues.currentWorkplaceRegNum_l1 = res.l1; fieldValues.currentWorkplaceRegNum_l2 = res.l2; }
          else { fieldValues.currentWorkplaceRegNum_1line = res.line1; }
      }
      if (formData.currentWorkplacePhone) {
          const res = getWrappedPhone(formData.currentWorkplacePhone);
          if (res.l1) { fieldValues.currentWorkplacePhone_l1 = res.l1; fieldValues.currentWorkplacePhone_l2 = res.l2; }
          else { fieldValues.currentWorkplacePhone_1line = res.line1; }
      }

      if (formData.plannedWorkplaceName) {
          const res = getWrappedWorkplaceName(formData.plannedWorkplaceName);
          if (res.l1) { fieldValues.plannedWorkplaceName_l1 = res.l1; fieldValues.plannedWorkplaceName_l2 = res.l2; }
          else { fieldValues.plannedWorkplaceName_1line = res.line1; }
      }
      if (formData.plannedWorkplaceRegNum) {
          const res = getWrappedRegNum(formData.plannedWorkplaceRegNum);
          if (res.l1) { fieldValues.plannedWorkplaceRegNum_l1 = res.l1; fieldValues.plannedWorkplaceRegNum_l2 = res.l2; }
          else { fieldValues.plannedWorkplaceRegNum_1line = res.line1; }
      }
      if (formData.plannedWorkplacePhone) {
          const res = getWrappedPhone(formData.plannedWorkplacePhone);
          if (res.l1) { fieldValues.plannedWorkplacePhone_l1 = res.l1; fieldValues.plannedWorkplacePhone_l2 = res.l2; }
          else { fieldValues.plannedWorkplacePhone_1line = res.line1; }
      }

      if (formData.applicationType && !isOtherTaskContent(formData.applicationType)) {
          const typeStr = formData.applicationType;
          if (typeStr.includes('외국인 등록')) fieldValues.appType_1 = true;
          else if (typeStr.includes('등록증 재발급')) fieldValues.appType_2 = true;
          else if (typeStr.includes('체류기간 연장')) fieldValues.appType_3 = true;
          else if (typeStr.includes('체류자격 변경')) { fieldValues.appType_4 = true; fieldValues.targetVisaType_4_1 = formData.targetVisaType || ''; fieldValues.targetVisaType_4_2 = formData.targetVisaType || ''; }
          else if (typeStr.includes('체류자격 부여')) { fieldValues.appType_5 = true; fieldValues.targetVisaType_5_1 = formData.targetVisaType || ''; fieldValues.targetVisaType_5_2 = formData.targetVisaType || ''; }
          else if (typeStr.includes('체류자격 외 활동허가')) { fieldValues.appType_6 = true; fieldValues.targetVisaType_6_1 = formData.targetVisaType || ''; fieldValues.targetVisaType_6_2 = formData.targetVisaType || ''; }
          else if (typeStr.includes('근무처') && (typeStr.includes('변경') || typeStr.includes('추가'))) fieldValues.appType_7 = true;
          else if (typeStr.includes('재입국')) fieldValues.appType_8 = true;
          else if (typeStr.includes('체류지 변경')) fieldValues.appType_9 = true;
          else if (typeStr.includes('등록사항 변경')) fieldValues.appType_10 = true;
      }

      const pages = pdfDoc.getPages();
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
          templateId: "integrated_application",
          templateVersionId: mappingResult.activeVersionId,
        });
        setSigInfo({
          hasSignatureField: sigRes.hasSignatureField,
          activeSignature: sigRes.activeSignature,
        });
      }

      const finalFieldValues = sourceResult.isStaffCustomPdf
        ? stripOfficeAndAgentFieldsForStaffPdf("integrated_application", fieldValues)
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
      const eMsg = e instanceof Error ? e.message : String(e);
      alert(`PDF 생성 중 오류가 발생했습니다.\n\n${eMsg}\n\n(파일을 찾을 수 없거나 형식이 올바르지 않습니다.)`);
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
    a.download = `${formData.surname || '고객'}${formData.givenNames ? ' ' + formData.givenNames : ''}_통합신청서.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrint = () => {
    if (!pdfUrl) return;
    openDocumentPreview({
      url: pdfUrl,
      name: `${formData.surname || '고객'}${formData.givenNames ? ' ' + formData.givenNames : ''}_통합신청서.pdf`,
      mimeType: 'application/pdf',
    });
  };

  function onDocumentLoadSuccess({ numPages }: { numPages: number }) {
    setNumPages(numPages);
  }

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
                통합신청서(신고서) 작성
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
                <div className="w-full max-w-[700px] h-fit bg-white dark:bg-neutral-900 rounded-xl p-8 shadow-sm border border-neutral-200 dark:border-neutral-800 mb-8">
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
                  <FormSection title="신청/신고 정보">
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative mb-6">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">유형</div>
                      <div className="grid gap-4 grid-cols-1 md:grid-cols-[1fr_300px]">
                        <div className={(formData.applicationType?.includes('체류자격 부여') || formData.applicationType?.includes('체류자격 변경') || formData.applicationType?.includes('체류자격 외 활동')) ? "" : "md:col-span-2"}>
                          <FormGroup icon={FileText} label="신청/신고 유형">
                            <div className="relative">
                              <SearchableSelect
                                options={allTaskContents.map(content => ({ value: content, label: content }))}
                                value={formData.applicationType || ''}
                                onChange={(val) => setFormData(prev => ({ ...prev, applicationType: val }))}
                                placeholder="유형 검색 또는 선택 (예: 체류자격 변경허가)"
                              />
                            </div>
                          </FormGroup>
                        </div>
                        
                        {(formData.applicationType?.includes('체류자격 부여') || formData.applicationType?.includes('체류자격 변경') || formData.applicationType?.includes('체류자격 외 활동')) && (
                          <FormGroup icon={FileText} label="희망 체류자격">
                            <div className="w-full">
                              <SearchableSelect
                                options={visaTypes.map(v => ({ value: v.code, label: v.name, description: v.description }))}
                                value={formData.targetVisaType || ''}
                                onChange={(val) => {
                                  const formattedVal = val.toUpperCase().replace(/[^A-Z0-9-]/g, '');
                                  handleChange({ target: { name: 'targetVisaType', value: formattedVal } } as any);
                                }}
                                placeholder="체류자격 검색 또는 입력"
                              />
                            </div>
                          </FormGroup>
                        )}

                        {(formData.applicationType?.includes('체류자격 부여') || formData.applicationType?.includes('체류자격 변경') || formData.applicationType?.includes('체류자격 외 활동')) && formData.targetVisaType && (() => {
                          const selectedVisa = visaTypes.find(v => v.code === formData.targetVisaType);
                          return (
                            <div className="md:col-span-2 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <p className="text-xs font-bold text-amber-800 dark:text-amber-400">
                                    {selectedVisa?.name || '직접 입력한 체류자격'}
                                  </p>
                                  {(selectedVisa?.activityScope || selectedVisa?.applicablePersons || selectedVisa?.description) && (
                                    <span title="설명 보기">
                                      <Info 
                                        size={14} 
                                        className="text-amber-600 dark:text-amber-500 cursor-pointer hover:opacity-80 transition-opacity" 
                                        onClick={() => setSelectedDescriptionModal({ title: selectedVisa.name, content: formatVisaInfoModal(selectedVisa) })} 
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
                                    <span className={cn(
                                      "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                      selectedVisa.stayType === 'short' 
                                        ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" 
                                        : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                                    )}>
                                      {selectedVisa.stayType === 'short' ? '단기' : '장기'}
                                    </span>
                                  </div>
                                )}
                              </div>
                              {selectedVisa && formatVisaCardContent(selectedVisa) && (
                                <div className="text-[11px] text-amber-600 dark:text-amber-500 mt-2 pt-2 border-t border-amber-200/50 dark:border-amber-700/50 prose prose-sm dark:prose-invert max-w-none prose-strong:text-current">
                                  <Markdown 
                                    remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]}
                                    components={{
                                      a: ({node, ...props}) => (
                                        <a 
                                          {...props} 
                                          target="_blank" 
                                          rel="noopener noreferrer" 
                                          className="text-gray-500 dark:text-gray-400 font-bold no-underline hover:text-black dark:hover:text-white transition-all"
                                        />
                                      )
                                    }}
                                  >
                                    {escapeMarkdownLists(formatVisaCardContent(selectedVisa))}
                                  </Markdown>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="인적사항">
                    {/* 기본 정보 */}
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl mb-6 border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">기본 정보</div>
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-x-6 gap-y-4">
                        <div className="md:col-span-12">
                          <FormGroup icon={User} label="고객명 (성 / 명)">
                            <div className="flex gap-2">
                              <Input name="surname" value={formData.surname} onChange={handleChange} placeholder="성" />
                              <Input name="givenNames" value={formData.givenNames} onChange={handleChange} placeholder="명" />
                            </div>
                          </FormGroup>
                        </div>
                        <div className="md:col-span-4">
                          <FormGroup icon={Calendar} label="생년월일">
                            <div className="w-full">
                              <DatePicker
                                selected={formData.birthYear && formData.birthMonth && formData.birthDay ? new Date(`${formData.birthYear.padStart(4, '0')}-${formData.birthMonth.padStart(2, '0')}-${formData.birthDay.padStart(2, '0')}`) : null}
                                onChange={(date) => {
                                    const val = date ? format(date, 'yyyy-MM-dd') : '';
                                    if (val) {
                                        const parts = val.split('-');
                                        setFormData(prev => ({ ...prev, birthYear: parts[0] || '', birthMonth: parts[1] || '', birthDay: parts[2] || '' }));
                                    } else {
                                        setFormData(prev => ({ ...prev, birthYear: '', birthMonth: '', birthDay: '' }));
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
                        <div className="md:col-span-4">
                          <FormGroup icon={Globe} label={
                            <div className="flex items-center gap-2">
                              국적
                              {nationalities.find(n => n.name === (formData.nationality || ''))?.isTuberculosisRisk && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (badgeDescriptions['tuberculosisDescription']) {
                                      setSelectedDescriptionModal({
                                        title: '결핵진단서',
                                        content: badgeDescriptions['tuberculosisDescription']
                                      });
                                    }
                                  }}
                                  className="cursor-pointer bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal transition-colors hover:bg-emerald-200 dark:hover:bg-emerald-900/50"
                                >
                                  결핵진단서
                                </button>
                              )}
                              {nationalities.find(n => n.name === (formData.nationality || ''))?.isHighRisk && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (badgeDescriptions['highRiskDescription']) {
                                      setSelectedDescriptionModal({
                                        title: '불법체류 다발국가',
                                        content: badgeDescriptions['highRiskDescription']
                                      });
                                    }
                                  }}
                                  className="cursor-pointer bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal transition-colors hover:bg-red-200 dark:hover:bg-red-900/50"
                                >
                                  불법체류 다발국가
                                </button>
                              )}
                              {nationalities.find(n => n.name === (formData.nationality || ''))?.isApostille && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (badgeDescriptions['apostilleDescription']) {
                                      setSelectedDescriptionModal({
                                        title: '아포스티유',
                                        content: badgeDescriptions['apostilleDescription']
                                      });
                                    }
                                  }}
                                  className="cursor-pointer bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal transition-colors hover:bg-purple-200 dark:hover:bg-purple-900/50"
                                >
                                  아포스티유 국가
                                </button>
                              )}
                            </div>
                          }>
                            <div className={cn("grid gap-2", (!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') ? "grid-cols-2" : "grid-cols-1")}>
                              <SearchableSelect
                                options={[
                                  ...nationalities.map(n => ({ value: n.name, label: n.englishName ? `${n.name}(${n.englishName})` : n.name })),
                                  { value: '기타', label: '기타' }
                                ]}
                                value={(nationalities.some(n => n.name === (formData.nationality || ''))) ? (formData.nationality || '') : (formData.nationality ? '기타' : '')}
                                onChange={(val) => {
                                  setFormData({ ...formData, nationality: val === '기타' ? '기타' : val });
                                }}
                                placeholder="국적 검색 또는 선택"
                              />
                              {(!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') && (
                                <input 
                                  type="text"
                                  name="nationality"
                                  value={formData.nationality === '기타' ? '' : formData.nationality}
                                  onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                                  placeholder="국적 입력"
                                  className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                                />
                              )}
                            </div>
                          </FormGroup>
                        </div>
                        <div className="md:col-span-4">
                          <FormGroup icon={User} label="성별">
                            <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-2xl h-[46px]">
                              <button
                                type="button"
                                onClick={() => setFormData({ ...formData, gender: 'male' })}
                                className={`flex-1 text-[0.85rem] font-bold rounded-xl transition-all ${
                                  formData.gender === 'male' 
                                    ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm" 
                                    : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                                }`}
                              >
                                남성
                              </button>
                              <button
                                type="button"
                                onClick={() => setFormData({ ...formData, gender: 'female' })}
                                className={`flex-1 text-[0.85rem] font-bold rounded-xl transition-all ${
                                  formData.gender === 'female' 
                                    ? "bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm" 
                                    : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                                }`}
                              >
                                여성
                              </button>
                            </div>
                          </FormGroup>
                        </div>
                      </div>
                    </div>

                    {/* 신분증 기재 정보 */}
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl mb-6 border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">신분증 기재 정보</div>
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-x-4 gap-y-2">
                        <FormGroup icon={IdCard} label="외국인등록번호">
                          <Input 
                            name="alienRegistrationNumber" 
                            value={formData.alienRegistrationNumber} 
                            onChange={(e: any) => handleChange({ 
                              target: { 
                                name: 'alienRegistrationNumber', 
                                value: formatRegistrationNumber(e.target.value) 
                              } 
                            } as any)} 
                          />
                        </FormGroup>
                        <FormGroup icon={Briefcase} label="여권번호"><Input name="passportNumber" value={formData.passportNumber} onChange={handleChange} /></FormGroup>
                        <FormGroup icon={Calendar} label="여권발급일자">
                          <div className="w-full">
                            <DatePicker
                              selected={parseDate(formData.passportIssueDate)}
                              onChange={(date) => setFormData({ ...formData, passportIssueDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              placeholderText="YYYY-MM-DD"
                              className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                            />
                          </div>
                        </FormGroup>
                        <FormGroup icon={Calendar} label="여권유효기간">
                          <div className="w-full">
                            <DatePicker
                              selected={parseDate(formData.passportExpiryDate)}
                              onChange={(date) => setFormData({ ...formData, passportExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                              dateFormat="yyyy-MM-dd"
                              locale="ko"
                              placeholderText="YYYY-MM-DD"
                              className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                            />
                          </div>
                        </FormGroup>
                      </div>
                    </div>

                    {/* 연락처 및 주소 */}
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl mb-6 border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">연락처 및 주소</div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 mb-3">
                        <div className="md:col-span-2">
                          <FormGroup icon={MapPin} label="한국 주소"><Input name="address" value={formData.address} onChange={handleChange} /></FormGroup>
                        </div>
                        <FormGroup icon={Phone} label="휴대전화"><Input name="mobilePhoneNumber" value={formData.mobilePhoneNumber} onChange={handleChange} /></FormGroup>
                        <FormGroup icon={Phone} label="일반 전화번호"><Input name="phoneNumber" value={formData.phoneNumber} onChange={handleChange} /></FormGroup>
                        <FormGroup icon={Mail} label="이메일"><Input name="email" value={formData.email} onChange={handleChange} /></FormGroup>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-x-4 gap-y-2 pt-4 border-t border-neutral-200 dark:border-neutral-700/50">
                        <div className="md:col-span-8">
                          <FormGroup icon={MapPin} label="본국 주소"><Input name="homeCountryAddress" value={formData.homeCountryAddress} onChange={handleChange} /></FormGroup>
                        </div>
                        <div className="md:col-span-4">
                          <FormGroup icon={Phone} label="본국 전화번호"><Input name="homeCountryPhoneNumber" value={formData.homeCountryPhoneNumber} onChange={handleChange} /></FormGroup>
                        </div>
                      </div>
                    </div>

                    {/* 추가 정보 */}
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl mb-4 border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">기타 정보</div>
                      <div className="grid grid-cols-1 gap-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2">
                          <FormGroup icon={Briefcase} label="직업"><Input name="job" value={formData.job} onChange={handleChange} /></FormGroup>
                          <FormGroup icon={CreditCard} label="연 소득금액">
                            <div className="relative">
                              <Input 
                                name="annualIncome" 
                                value={formData.annualIncome ? Number(formData.annualIncome).toLocaleString() : ''} 
                                onChange={(e: any) => {
                                  const val = e.target.value.replace(/[^\d]/g, '');
                                  handleChange({ target: { name: 'annualIncome', value: val } } as any);
                                }} 
                                className="pr-12"
                                placeholder="금액 입력"
                              />
                              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none text-[0.85rem]">만원</span>
                            </div>
                          </FormGroup>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2">
                          <FormGroup icon={Building} label="은행"><Input name="bankName" value={formData.bankName} onChange={handleChange} /></FormGroup>
                          <FormGroup icon={FileText} label="계좌번호"><Input name="accountNumber" value={formData.accountNumber} onChange={handleChange} /></FormGroup>
                        </div>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="재학 정보">
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">학교 정보</div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2 mb-3">
                        <FormGroup icon={BookOpen} label="재학 여부">
                            <div className="relative">
                              <select name="isEnrolled" value={String(formData.isEnrolled)} onChange={handleChange} className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem] appearance-none">
                                  <option value="false">재학 아님</option>
                                  <option value="true">재학 중</option>
                              </select>
                            </div>
                        </FormGroup>
                        <FormGroup icon={Building} label="학교이름"><Input name="schoolName" value={formData.schoolName} onChange={handleChange} /></FormGroup>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2">
                        <FormGroup icon={Phone} label="학교 전화번호"><Input name="schoolPhoneNumber" value={formData.schoolPhoneNumber} onChange={handleChange} /></FormGroup>
                        <FormGroup icon={FileText} label="학교 종류"><Input name="schoolType" value={formData.schoolType} onChange={handleChange} /></FormGroup>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="근무처 정보">
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl mb-6 border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">현재 근무처</div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-2">
                        <FormGroup icon={Building} label="현재 근무처"><Input name="currentWorkplaceName" value={formData.currentWorkplaceName} onChange={handleChange} /></FormGroup>
                        <FormGroup icon={FileText} label="사업자등록번호"><Input name="currentWorkplaceRegNum" value={formData.currentWorkplaceRegNum} onChange={handleChange} /></FormGroup>
                        <FormGroup icon={Phone} label="전화번호"><Input name="currentWorkplacePhone" value={formData.currentWorkplacePhone} onChange={handleChange} /></FormGroup>
                      </div>
                    </div>
                    <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative">
                      <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">예정 근무처</div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-2">
                        <FormGroup icon={Building} label="예정 근무처"><Input name="plannedWorkplaceName" value={formData.plannedWorkplaceName} onChange={handleChange} /></FormGroup>
                        <FormGroup icon={FileText} label="사업자등록번호"><Input name="plannedWorkplaceRegNum" value={formData.plannedWorkplaceRegNum} onChange={handleChange} /></FormGroup>
                        <FormGroup icon={Phone} label="전화번호"><Input name="plannedWorkplacePhone" value={formData.plannedWorkplacePhone} onChange={handleChange} /></FormGroup>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="신청일">
                    <div className="flex flex-col gap-y-4">
                      <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative">
                        <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">신청 날짜</div>
                        <FormGroup icon={Calendar} label="날짜">
                          <div className="w-full">
                            <DatePicker
                                selected={formData.applicationYear && formData.applicationMonth && formData.applicationDay ? new Date(`${formData.applicationYear.padStart(4, '0')}-${formData.applicationMonth.padStart(2, '0')}-${formData.applicationDay.padStart(2, '0')}`) : null}
                                onChange={(date) => {
                                    const val = date ? format(date, 'yyyy-MM-dd') : '';
                                    if (val) {
                                        const parts = val.split('-');
                                        setFormData(prev => ({ ...prev, applicationYear: parts[0] || '', applicationMonth: parts[1] || '', applicationDay: parts[2] || '' }));
                                    } else {
                                        setFormData(prev => ({ ...prev, applicationYear: '', applicationMonth: '', applicationDay: '' }));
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

                      <div className="bg-neutral-50 dark:bg-neutral-800/40 p-5 pt-6 rounded-xl border border-neutral-200 dark:border-neutral-700/50 relative">
                        <div className="absolute -top-2.5 left-4 bg-white dark:bg-neutral-900 px-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">재입국일자</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-2">
                          <FormGroup icon={Calendar} label="재입국일자">
                            <div className="w-full">
                                <DatePicker 
                                  selected={parseDate(formData.reentryDate)}
                                  onChange={(date) => setFormData({ ...formData, reentryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                                  dateFormat="yyyy-MM-dd"
                                  locale="ko"
                                  placeholderText="YYYY-MM-DD"
                                  className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70 text-[0.85rem]"
                                />
                            </div>
                          </FormGroup>
                        </div>
                      </div>
                    </div>
                  </FormSection>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-x-auto overflow-y-auto flex flex-col w-full h-full bg-neutral-200 custom-scrollbar relative">
                {pdfSourceType && (
                  <div className="w-full max-w-[800px] mx-auto mt-4 px-4 shrink-0 grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div className="w-full max-w-[800px] mx-auto mt-3 px-4 shrink-0">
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
                  <div className="w-full max-w-[800px] mx-auto mt-3 px-4 shrink-0">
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
                  <div className="p-8 pb-32 m-auto shrink-0 flex flex-col items-center">
                    <Document
                      file={pdfBlob}
                      onLoadSuccess={onDocumentLoadSuccess}
                      loading={<div className="text-neutral-500 my-10">PDF 렌더링 중...</div>}
                    >
                      <Page pageNumber={pageNumber} renderTextLayer={false} renderAnnotationLayer={false} className="shadow-2xl mb-4 max-w-full" width={Math.min(window.innerWidth - 80, 800)} />
                    </Document>
                    
                    {numPages && numPages > 1 && (
                      <div className="flex items-center justify-center gap-6 mt-4 w-full">
                        <button
                          onClick={() => setPageNumber(prev => Math.max(prev - 1, 1))}
                          disabled={pageNumber <= 1}
                          className="p-2 md:p-3 rounded-full hover:bg-white/80 dark:hover:bg-neutral-800/80 disabled:opacity-30 disabled:cursor-not-allowed bg-white/50 dark:bg-neutral-800/50 backdrop-blur-sm transition-all shadow-sm flex items-center justify-center text-neutral-700 dark:text-neutral-300 pointer-events-auto"
                        >
                          <ChevronLeft size={24} />
                        </button>
                        <span className="text-sm font-medium text-neutral-500 dark:text-neutral-400 bg-white/50 dark:bg-neutral-800/50 backdrop-blur-sm px-4 md:px-6 py-2 rounded-full pointer-events-auto">
                          {pageNumber} / {numPages}
                        </span>
                        <button
                          onClick={() => setPageNumber(prev => Math.min(prev + 1, numPages))}
                          disabled={pageNumber >= numPages}
                          className="p-2 md:p-3 rounded-full hover:bg-white/80 dark:hover:bg-neutral-800/80 disabled:opacity-30 disabled:cursor-not-allowed bg-white/50 dark:bg-neutral-800/50 backdrop-blur-sm transition-all shadow-sm flex items-center justify-center text-neutral-700 dark:text-neutral-300 pointer-events-auto"
                        >
                          <ChevronRight size={24} />
                        </button>
                      </div>
                    )}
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
                  <div className="prose prose-sm sm:prose-base dark:prose-invert max-w-none prose-headings:text-neutral-800 dark:prose-headings:text-neutral-200 prose-p:text-neutral-600 dark:prose-p:text-neutral-400 prose-strong:text-neutral-900 dark:prose-strong:text-white prose-li:text-neutral-600 dark:prose-li:text-neutral-400">
                    <Markdown remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]}>
                      {escapeMarkdownLists(selectedDescriptionModal.content)}
                    </Markdown>
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </AnimatePresence>
  );
}

