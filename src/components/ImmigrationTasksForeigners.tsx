import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Users, Plus, Search, Loader2, X, MapPin, Briefcase, Phone, CheckCircle2, Calendar, User, Trash2, GraduationCap, Building2, ChevronDown, Edit2, UserPlus, Sparkles, FileText } from 'lucide-react';
import { cn, parseDate } from '../lib/utils';
import { collection, addDoc, getDocs, query, orderBy, serverTimestamp, where, doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import SearchableSelect from './SearchableSelect';
import { Customer, JobSearchInfo } from '../types';
import DatePicker, { registerLocale } from 'react-datepicker';
import DaumPostcodeEmbed from 'react-daum-postcode';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useData } from '../contexts/DataContext';
import { WorkChecklistUploadOcrModal } from './document-ocr/WorkChecklistUploadOcrModal';

registerLocale('ko', ko);

interface ExperienceEntry {
  startDate: string;
  endDate: string;
  jobTitle: string;
  companyName: string;
}

interface JobSeeker {
  id: string;
  customerId?: string;
  
  // 헤더 및 관리정보
  fillDate?: string;
  height?: string;
  weight?: string;
  managementNo?: string;
  checklistNo?: string;

  // 인적사항
  name: string;
  registrationNumber?: string;
  birthDate?: string;
  gender?: string;
  nationality: string;
  contact: string;
  maritalStatus?: string; // 'married' | 'single'
  residence?: string;
  detailedResidence?: string;
  
  // 체류자격 및 학력/자격
  visaType: string;
  desiredVisaType?: string;
  visaExpiryDate?: string;
  residencePeriod?: string;
  educationLevel?: string; // 'high' | 'bachelor' | 'master' | 'doctor'
  schoolName?: string;
  hasDriverLicense?: string; // 'yes' | 'no'
  certifications?: string;
  
  // 한국어 능력
  topikLevel?: string;
  kiipLevel?: string;
  koreanEvaluation?: string; // 'high' | 'mid' | 'low'

  reasonForLeaving?: string;
  experience?: ExperienceEntry[];
  
  // 직전 근무처 (1)
  currentWorkplace?: string;
  currentManager?: string;
  currentWorkplaceContact?: string;
  currentJobDescription?: string;
  currentSalary?: string;
  currentWorkplaceAddress?: string;
  fourMajorInsurances?: string;
  mealsProvided?: string;
  dormitoryProvided?: string;
  workDaysPerWeek?: string;
  workHoursPerWeek?: string;
  shiftWork?: string;
  daysOff?: string;
  workPeriod?: string;
  totalExperienceInSameIndustry?: string;

  // 이전 근무처 (2)
  prevWorkplace2Company?: string;
  prevWorkplace2Ceo?: string;
  prevWorkplace2Job?: string;
  prevWorkplace2Contact?: string;
  prevWorkplace2Period?: string;
  prevWorkplace2Salary?: string;
  prevWorkplace2Address?: string;

  // 근무처 희망조건
  desiredJob1?: string;
  desiredJob2?: string;
  desiredJob3?: string;
  desiredJobNotes?: string;
  desiredLocation?: string;
  desiredSalary?: string;
  desiredBonus?: string;
  availableStartDate?: string;
  desiredWorkDaysPerWeek?: string;
  desiredWorkHoursPerWeek?: string;
  dayNightShift?: string; // 'day' | 'night' | 'none'
  shiftWorkPossible?: string;
  holidays?: string;

  // 상담 및 기타
  consultationDate?: string;
  consultant?: string;
  notes?: string;

  createdAt: any;
}

export default function ImmigrationTasksForeigners() {
  const { nationalities } = useData();
  const [seekers, setSeekers] = useState<JobSeeker[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  
  const initialFormState = {
    customerId: '',
    fillDate: '',
    height: '',
    weight: '',
    managementNo: '',
    checklistNo: '',

    name: '',
    registrationNumber: '',
    birthDate: '',
    gender: 'male',
    nationality: '',
    contact: '',
    maritalStatus: '',
    residence: '',
    detailedResidence: '',

    visaType: '',
    desiredVisaType: '',
    visaExpiryDate: '',
    residencePeriod: '',
    educationLevel: '',
    schoolName: '',
    hasDriverLicense: '',
    certifications: '',

    topikLevel: '',
    kiipLevel: '',
    koreanEvaluation: '',
    reasonForLeaving: '',
    experience: [] as ExperienceEntry[],
    
    currentWorkplace: '',
    currentManager: '',
    currentWorkplaceContact: '',
    currentJobDescription: '',
    currentSalary: '',
    currentWorkplaceAddress: '',
    fourMajorInsurances: 'N',
    mealsProvided: '',
    dormitoryProvided: '',
    workDaysPerWeek: '',
    workHoursPerWeek: '',
    shiftWork: '',
    daysOff: '',
    workPeriod: '',
    totalExperienceInSameIndustry: '',

    prevWorkplace2Company: '',
    prevWorkplace2Ceo: '',
    prevWorkplace2Job: '',
    prevWorkplace2Contact: '',
    prevWorkplace2Period: '',
    prevWorkplace2Salary: '',
    prevWorkplace2Address: '',
  
    desiredJob1: '',
    desiredJob2: '',
    desiredJob3: '',
    desiredJobNotes: '',
    desiredLocation: '',
    desiredSalary: '',
    desiredBonus: '',
    availableStartDate: '',
    desiredWorkDaysPerWeek: '',
    desiredWorkHoursPerWeek: '',
    dayNightShift: '',
    shiftWorkPossible: 'Y',
    holidays: '',
  
    consultationDate: '',
    consultant: '',
    notes: ''
  };

  const [formData, setFormData] = useState(initialFormState);
  const [submitting, setSubmitting] = useState(false);
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const [isViewMode, setIsViewMode] = useState(false);
  const [checklistFile, setChecklistFile] = useState<File | null>(null);
  const [isChecklistOcrModalOpen, setIsChecklistOcrModalOpen] = useState(false);

  const handleChecklistOcrApply = (data: {
    customerUpdates: Partial<Customer>;
    jobSearchInfoUpdates: Partial<JobSearchInfo>;
    rawOcrData: Record<string, string>;
    file?: File | null;
  }) => {
    const { customerUpdates, jobSearchInfoUpdates, rawOcrData, file } = data;
    if (file) {
      setChecklistFile(file);
    }

    // 외국인등록번호 추출
    const regNum = customerUpdates.registrationNumber || rawOcrData.registrationNumber || '';

    // 외국인등록번호로부터 생년월일 추출 (예: 880701-5200047 -> 1988-07-01)
    let extractedBirthDate = '';
    if (regNum) {
      const regClean = regNum.replace(/[^0-9]/g, '');
      if (regClean.length >= 6) {
        const yy = parseInt(regClean.substring(0, 2), 10);
        const mm = regClean.substring(2, 4);
        const dd = regClean.substring(4, 6);
        const seventh = regClean.length >= 7 ? regClean.charAt(6) : '';
        let fullYear = 1900 + yy;
        if (['3', '4', '7', '8'].includes(seventh)) {
          fullYear = 2000 + yy;
        } else if (['1', '2', '5', '6'].includes(seventh)) {
          fullYear = 1900 + yy;
        } else {
          fullYear = yy <= 40 ? 2000 + yy : 1900 + yy;
        }
        extractedBirthDate = `${fullYear}-${mm}-${dd}`;
      }
    }

    // 체류만료일 및 체류기간 추출 (예: 2022.08.25 ~ 2027.06.25 -> 2027-06-25)
    let extractedVisaExpiryDate = '';
    const stayPeriodSource = jobSearchInfoUpdates.residencePeriod || rawOcrData.stayPeriod;
    if (stayPeriodSource) {
      const parts = stayPeriodSource.split(/~|-|to/i);
      if (parts.length > 1) {
        const m = parts[1].match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
        if (m) {
          extractedVisaExpiryDate = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        }
      }
    }

    // 경력사항 구성
    const experiences: ExperienceEntry[] = [];
    if (jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name) {
      experiences.push({
        startDate: jobSearchInfoUpdates.prevWorkplace1?.startDate || '',
        endDate: jobSearchInfoUpdates.prevWorkplace1?.endDate || '',
        jobTitle: jobSearchInfoUpdates.prevWorkplace1?.jobRole || rawOcrData.prevCompany1_job || '',
        companyName: jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name || '',
      });
    }
    if (jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name) {
      experiences.push({
        startDate: jobSearchInfoUpdates.prevWorkplace2?.startDate || '',
        endDate: jobSearchInfoUpdates.prevWorkplace2?.endDate || '',
        jobTitle: jobSearchInfoUpdates.prevWorkplace2?.jobRole || rawOcrData.prevCompany2_job || '',
        companyName: jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name || '',
      });
    }

    // 식사제공 문자열
    let mealsStr = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.mealsProvided) {
      const m = jobSearchInfoUpdates.desiredJobConditions.mealsProvided;
      const items = [];
      if (m.breakfast) items.push('조식');
      if (m.lunch) items.push('중식');
      if (m.dinner) items.push('석식');
      mealsStr = items.join('/');
    } else if (rawOcrData.mealsProvided) {
      mealsStr = rawOcrData.mealsProvided;
    }

    // 기숙사 문자열
    let dormStr = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.dormitoryStatus) {
      dormStr = jobSearchInfoUpdates.desiredJobConditions.dormitoryStatus === 'yes' ? 'O (희망)' : (jobSearchInfoUpdates.desiredJobConditions.dormitoryStatus === 'no' ? 'X (불필요)' : '무관');
    } else if (rawOcrData.dormitory) {
      dormStr = rawOcrData.dormitory;
    }

    // 휴무 문자열
    let daysOffStr = '';
    if (jobSearchInfoUpdates.desiredJobConditions?.holidays) {
      const h = jobSearchInfoUpdates.desiredJobConditions.holidays;
      const items = [];
      if (h.sunday) items.push('일요일');
      if (h.weeklySaturday) items.push('매주 토요일');
      if (h.biweeklySaturday) items.push('격주 토요일');
      if (h.holiday) items.push('공휴일');
      if (h.other) items.push(h.other);
      daysOffStr = items.join(', ');
    } else if (rawOcrData.holidayPreference) {
      daysOffStr = rawOcrData.holidayPreference;
    }

    // TOPIK / KIIP 등급 정규화
    let topik = '';
    if (jobSearchInfoUpdates.koreanLevel?.topik) {
      const d = jobSearchInfoUpdates.koreanLevel.topik.replace(/[^1-6]/g, '');
      if (d) topik = d.charAt(0);
    } else if (rawOcrData.koreanTopik) {
      const d = rawOcrData.koreanTopik.replace(/[^1-6]/g, '');
      if (d) topik = d.charAt(0);
    }

    let kiip = '';
    if (jobSearchInfoUpdates.koreanLevel?.kiip) {
      const d = jobSearchInfoUpdates.koreanLevel.kiip.replace(/[^1-5]/g, '');
      if (d) kiip = d.charAt(0);
    } else if (rawOcrData.koreanKiip) {
      const d = rawOcrData.koreanKiip.replace(/[^1-5]/g, '');
      if (d) kiip = d.charAt(0);
    }

    // 학력 정규화
    let eduLevel = jobSearchInfoUpdates.educationLevel || '';
    if (!eduLevel && rawOcrData.educationLevel) {
      if (rawOcrData.educationLevel.includes('박사')) eduLevel = 'doctor';
      else if (rawOcrData.educationLevel.includes('석사')) eduLevel = 'master';
      else if (rawOcrData.educationLevel.includes('학사') || rawOcrData.educationLevel.includes('대학')) eduLevel = 'bachelor';
      else if (rawOcrData.educationLevel.includes('고졸') || rawOcrData.educationLevel.includes('고등')) eduLevel = 'high';
    }

    // 운전면허
    let driverLic = jobSearchInfoUpdates.hasDriverLicense || '';
    if (!driverLic && rawOcrData.driverLicense) {
      driverLic = (rawOcrData.driverLicense.includes('유') || rawOcrData.driverLicense.includes('O')) ? 'yes' : 'no';
    }

    // 결혼여부
    let mStatus = jobSearchInfoUpdates.maritalStatus || '';
    if (!mStatus && rawOcrData.maritalStatus) {
      mStatus = (rawOcrData.maritalStatus.includes('결혼') || rawOcrData.maritalStatus.includes('기혼')) ? 'married' : 'single';
    }

    // 한국어 종합평가
    let kEval = jobSearchInfoUpdates.koreanLevel?.general || '';
    if (!kEval && rawOcrData.koreanGeneral) {
      if (rawOcrData.koreanGeneral.includes('상')) kEval = 'high';
      else if (rawOcrData.koreanGeneral.includes('중')) kEval = 'mid';
      else if (rawOcrData.koreanGeneral.includes('하')) kEval = 'low';
    }

    // 주야구분
    let dNight = jobSearchInfoUpdates.desiredJobConditions?.dayNightShift || '';
    if (!dNight && rawOcrData.workShift) {
      if (rawOcrData.workShift.includes('야')) dNight = 'night';
      else if (rawOcrData.workShift.includes('주')) dNight = 'day';
      else dNight = 'none';
    }

    // 교대근무 가능여부
    let shiftPossible = 'Y';
    if (jobSearchInfoUpdates.desiredJobConditions?.rotationShift === 'impossible' || rawOcrData.shiftRotation?.includes('X') || rawOcrData.shiftRotation?.includes('불가')) {
      shiftPossible = 'N';
    }

    // 상담일자 / 작성일자
    let consultDate = '';
    if (rawOcrData.fillDate) {
      const m = rawOcrData.fillDate.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
      if (m) {
        consultDate = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      } else {
        consultDate = rawOcrData.fillDate;
      }
    }

    setFormData(prev => ({
      ...prev,
      fillDate: consultDate || rawOcrData.fillDate || prev.fillDate,
      managementNo: rawOcrData.managementNo || prev.managementNo,
      checklistNo: rawOcrData.checklistNo || prev.checklistNo,
      height: jobSearchInfoUpdates.height || rawOcrData.height || prev.height,
      weight: jobSearchInfoUpdates.weight || rawOcrData.weight || prev.weight,

      name: customerUpdates.name || (customerUpdates as any).customerName || rawOcrData.customerName || prev.name,
      registrationNumber: regNum || prev.registrationNumber,
      gender: (customerUpdates.gender || ((customerUpdates as any).customerGender === 'female' ? 'female' : 'male')) || prev.gender,
      birthDate: extractedBirthDate || prev.birthDate,
      contact: customerUpdates.contact || (customerUpdates as any).customerContact || rawOcrData.customerContact || prev.contact,
      nationality: customerUpdates.nationality || rawOcrData.nationality || prev.nationality,
      maritalStatus: mStatus || prev.maritalStatus,
      residence: customerUpdates.address || (customerUpdates as any).customerAddress || rawOcrData.customerAddress || prev.residence,

      visaType: customerUpdates.visaType || rawOcrData.currentVisa || prev.visaType,
      desiredVisaType: jobSearchInfoUpdates.desiredVisaType || rawOcrData.desiredVisa || prev.desiredVisaType,
      visaExpiryDate: extractedVisaExpiryDate || prev.visaExpiryDate,
      residencePeriod: jobSearchInfoUpdates.residencePeriod || rawOcrData.stayPeriod || prev.residencePeriod,
      educationLevel: eduLevel || prev.educationLevel,
      schoolName: jobSearchInfoUpdates.finalSchoolName || rawOcrData.finalSchoolName || prev.schoolName,
      hasDriverLicense: driverLic || prev.hasDriverLicense,
      certifications: jobSearchInfoUpdates.certifications || rawOcrData.certifications || prev.certifications,

      topikLevel: topik || prev.topikLevel,
      kiipLevel: kiip || prev.kiipLevel,
      koreanEvaluation: kEval || prev.koreanEvaluation,
      reasonForLeaving: rawOcrData.specialNotes || prev.reasonForLeaving,
      experience: experiences.length > 0 ? experiences : prev.experience,

      // 직전 근무처 (1)
      currentWorkplace: jobSearchInfoUpdates.prevWorkplace1?.companyName || rawOcrData.prevCompany1_name || prev.currentWorkplace,
      currentManager: jobSearchInfoUpdates.prevWorkplace1?.representative || rawOcrData.prevCompany1_ceo || prev.currentManager,
      currentWorkplaceContact: jobSearchInfoUpdates.prevWorkplace1?.contact || rawOcrData.prevCompany1_phone || prev.currentWorkplaceContact,
      currentJobDescription: jobSearchInfoUpdates.prevWorkplace1?.jobRole || rawOcrData.prevCompany1_job || prev.currentJobDescription,
      currentSalary: jobSearchInfoUpdates.prevWorkplace1?.salary || rawOcrData.prevCompany1_wage || prev.currentSalary,
      currentWorkplaceAddress: jobSearchInfoUpdates.prevWorkplace1?.location || rawOcrData.prevCompany1_location || prev.currentWorkplaceAddress,
      mealsProvided: mealsStr || prev.mealsProvided,
      dormitoryProvided: dormStr || prev.dormitoryProvided,
      daysOff: daysOffStr || prev.daysOff,
      workDaysPerWeek: rawOcrData.workDays || prev.workDaysPerWeek,
      shiftWork: rawOcrData.workShift || prev.shiftWork,
      workPeriod: jobSearchInfoUpdates.prevWorkplace1?.period || rawOcrData.prevCompany1_period || prev.workPeriod,

      // 이전 근무처 (2)
      prevWorkplace2Company: jobSearchInfoUpdates.prevWorkplace2?.companyName || rawOcrData.prevCompany2_name || prev.prevWorkplace2Company,
      prevWorkplace2Ceo: jobSearchInfoUpdates.prevWorkplace2?.representative || rawOcrData.prevCompany2_ceo || prev.prevWorkplace2Ceo,
      prevWorkplace2Job: jobSearchInfoUpdates.prevWorkplace2?.jobRole || rawOcrData.prevCompany2_job || prev.prevWorkplace2Job,
      prevWorkplace2Contact: jobSearchInfoUpdates.prevWorkplace2?.contact || rawOcrData.prevCompany2_phone || prev.prevWorkplace2Contact,
      prevWorkplace2Period: jobSearchInfoUpdates.prevWorkplace2?.period || rawOcrData.prevCompany2_period || prev.prevWorkplace2Period,
      prevWorkplace2Salary: jobSearchInfoUpdates.prevWorkplace2?.salary || rawOcrData.prevCompany2_wage || prev.prevWorkplace2Salary,
      prevWorkplace2Address: jobSearchInfoUpdates.prevWorkplace2?.location || rawOcrData.prevCompany2_location || prev.prevWorkplace2Address,

      // 희망 근무조건
      desiredJob1: jobSearchInfoUpdates.desiredJobConditions?.desiredJobType || rawOcrData.desiredJob || prev.desiredJob1,
      desiredJobNotes: rawOcrData.desiredJob || prev.desiredJobNotes,
      desiredLocation: jobSearchInfoUpdates.desiredJobConditions?.desiredWorkArea || rawOcrData.desiredLocation || prev.desiredLocation,
      desiredSalary: jobSearchInfoUpdates.desiredJobConditions?.desiredSalary || rawOcrData.desiredSalary || prev.desiredSalary,
      desiredBonus: jobSearchInfoUpdates.desiredJobConditions?.desiredBonus || rawOcrData.desiredBonus || prev.desiredBonus,
      desiredWorkDaysPerWeek: jobSearchInfoUpdates.desiredJobConditions?.workDaysPerWeek || rawOcrData.workDays || prev.desiredWorkDaysPerWeek,
      dayNightShift: dNight || prev.dayNightShift,
      shiftWorkPossible: shiftPossible,
      holidays: daysOffStr || prev.holidays,

      // 상담일자 & 비고
      consultationDate: consultDate || prev.consultationDate,
      notes: rawOcrData.specialNotes || prev.notes,
    }));
  };

  const handlePostcodeComplete = (data: any) => {
    let fullAddress = data.address;
    let extraAddress = '';

    if (data.addressType === 'R') {
      if (data.bname !== '') {
        extraAddress += data.bname;
      }
      if (data.buildingName !== '') {
        extraAddress += (extraAddress !== '' ? `, ${data.buildingName}` : data.buildingName);
      }
      fullAddress += (extraAddress !== '' ? ` (${extraAddress})` : '');
    }

    setFormData(prev => ({ ...prev, residence: fullAddress }));
    setIsPostcodeOpen(false);
  };

  useEffect(() => {
    fetchSeekers();
    fetchCustomers();
  }, []);

  const fetchSeekers = async () => {
    setLoading(true);
    try {
      const q = query(collection(db, 'foreign_job_seekers'), orderBy('createdAt', 'desc'));
      const snapshot = await getDocs(q);
      const data = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as JobSeeker[];
      setSeekers(data);
    } catch (error) {
      console.error('Error fetching job seekers:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchCustomers = async () => {
    try {
      const q = query(collection(db, 'customers'), where('type', '==', 'foreigner'));
      const snapshot = await getDocs(q);
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() })) as Customer[];
      setCustomers(data);
    } catch (error) {
      console.error('Error fetching customers:', error);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };
  
  const handleExperienceChange = (index: number, field: keyof ExperienceEntry, value: string) => {
    setFormData(prev => {
      const newExp = [...prev.experience];
      newExp[index] = { ...newExp[index], [field]: value };
      return { ...prev, experience: newExp };
    });
  };

  const addExperience = () => {
    setFormData(prev => ({
      ...prev,
      experience: [...prev.experience, { startDate: '', endDate: '', jobTitle: '', companyName: '' }]
    }));
  };

  const removeExperience = (index: number) => {
    setFormData(prev => ({
      ...prev,
      experience: prev.experience.filter((_, i) => i !== index)
    }));
  };

  const handleCustomerSelect = (customerId: string) => {
    const customer = customers.find(c => c.id === customerId);
    if (customer) {
      setFormData(prev => ({
        ...prev,
        customerId: customer.id,
        name: customer.name || '',
        nationality: customer.nationality || '',
        visaType: customer.visaType || '',
        contact: customer.contact || '',
        birthDate: customer.birthDate || '',
        gender: customer.gender === 'female' ? 'female' : 'male',
        residence: customer.address || '',
        visaExpiryDate: customer.visaExpiryDate || '',
        currentWorkplace: customer.workplace || ''
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        ...initialFormState,
        customerId: ''
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const dataToSave = { ...formData };
      const seekerId = (dataToSave as any).id;
      delete (dataToSave as any).id;
      
      if (seekerId) {
        const docRef = doc(db, 'foreign_job_seekers', seekerId);
        await updateDoc(docRef, {
          ...dataToSave,
          updatedAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, 'foreign_job_seekers'), {
          ...dataToSave,
          createdAt: serverTimestamp()
        });
      }
      
      if (formData.customerId) {
        const customerRef = doc(db, 'customers', formData.customerId);
        await updateDoc(customerRef, {
          name: formData.name,
          nationality: formData.nationality,
          visaType: formData.visaType,
          contact: formData.contact,
          job: formData.desiredJob1 || '',
          birthDate: formData.birthDate,
          gender: formData.gender === 'female' ? 'female' : 'male',
          address: formData.residence,
          visaExpiryDate: formData.visaExpiryDate,
          workplace: formData.currentWorkplace
        });
      }

      setIsModalOpen(false);
      setFormData(initialFormState);
      fetchSeekers();
    } catch (error) {
      console.error('Error adding job seeker:', error);
      alert('등록 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredSeekers = seekers.filter(s => 
    s.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.desiredJob1?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.desiredLocation?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-2xl">
            <Users size={24} />
          </div>
          <div>
            <h2 className="text-2xl font-bold dark:text-white flex items-center gap-2">
              구직 외국인
            </h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">외국인 인재풀을 관리하고 채용을 연결하세요.</p>
          </div>
        </div>
        <button
          onClick={() => {
             setFormData(initialFormState);
             setChecklistFile(null);
             setIsViewMode(false);
             setIsModalOpen(true);
          }}
          className="flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors text-sm font-medium shadow-sm"
        >
          <Plus size={16} />
          등록
        </button>
      </div>

      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-2 flex relative z-20">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search size={16} className="text-neutral-400" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="이름, 직무, 근무지로 검색"
            className="w-full pl-9 pr-10 py-2.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/50 dark:text-white transition-all text-sm"
          />
          {searchQuery && (
            <button 
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute inset-y-0 right-0 pr-3 flex items-center"
            >
              <div className="bg-neutral-200 dark:bg-neutral-700 rounded-full p-0.5 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors">
                <X size={12} className="text-neutral-500 dark:text-neutral-300" />
              </div>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-neutral-500">
          <Loader2 size={48} className="animate-spin mb-4 text-blue-500" />
          <p>인재풀을 불러오는 중입니다...</p>
        </div>
      ) : filteredSeekers.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-100 dark:border-neutral-800">
          <Users size={48} className="mb-4 text-neutral-300 dark:text-neutral-700" />
          <p className="text-lg font-medium dark:text-neutral-300">
            {searchQuery ? '검색 결과가 없습니다.' : '등록된 구직자가 없습니다.'}
          </p>
          {!searchQuery && (
            <p className="text-sm text-neutral-400 mt-2">상단의 등록 버튼을 눌러 인재풀에 추가해보세요.</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 relative z-10">
          {filteredSeekers.map((seeker, idx) => (
            <motion.div
              key={seeker.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: (idx % 15) * 0.05 }}
              onClick={() => {
                setFormData({ ...initialFormState, ...seeker } as any);
                setIsViewMode(true);
                setIsModalOpen(true);
              }}
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 hover:shadow-md transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4 cursor-pointer"
            >
              <div className="flex items-center gap-4">
                <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-lg hidden md:block">
                  <Users size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold dark:text-white flex items-center gap-2">
                    {seeker.name}
                  </h3>
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">{seeker.nationality} • {seeker.visaType}</p>
                </div>
              </div>
              
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6 w-full md:w-auto mt-2 md:mt-0">
                <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-300">
                  <Briefcase size={16} className="text-neutral-400" />
                  <span>희망 직무: <strong>{seeker.desiredJob1 || '미지정'}</strong></span>
                </div>
                <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-300">
                  <MapPin size={16} className="text-neutral-400" />
                  <span>희망 근무지: <strong>{seeker.desiredLocation || '미지정'}</strong></span>
                </div>
                <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-300">
                  <Phone size={16} className="text-neutral-400" />
                  <span>{seeker.contact || '미입력'}</span>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Registration Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-8">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
              onClick={() => setIsModalOpen(false)}
            />
            
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-4xl max-h-[90vh] bg-white dark:bg-neutral-900 rounded-2xl shadow-xl flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <h3 className="text-xl font-bold dark:text-white flex items-center gap-2">
                  <UserPlus className="text-blue-500" size={24} />
                  {isViewMode ? '구직 외국인 상세정보' : ((formData as any).id ? '구직 외국인 정보 수정' : '신규 구직 외국인 등록')}
                </h3>
                <div className="flex items-center gap-2">
                  {isViewMode && (
                    <button
                      type="button"
                      onClick={() => setIsViewMode(false)}
                      className="flex items-center gap-2 px-4 py-2 bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 rounded-lg font-bold text-sm hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors"
                    >
                      <Edit2 size={16} />
                      수정하기
                    </button>
                  )}
                  <button 
                    onClick={() => setIsModalOpen(false)}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6">
                <form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">
                  <fieldset disabled={isViewMode} className={cn("space-y-8", isViewMode && "[&_input]:bg-neutral-100 dark:[&_input]:bg-neutral-800/50 [&_select]:bg-neutral-100 dark:[&_select]:bg-neutral-800/50 [&_textarea]:bg-neutral-100 dark:[&_textarea]:bg-neutral-800/50 [&_input]:opacity-70 [&_select]:opacity-70 [&_textarea]:opacity-70 [&_button]:opacity-70 [&_button]:pointer-events-none [&_input]:text-neutral-500 dark:[&_input]:text-neutral-400 [&_select]:text-neutral-500 dark:[&_select]:text-neutral-400 [&_textarea]:text-neutral-500 dark:[&_textarea]:text-neutral-400 [&_*]:cursor-default")}>
                  <div className="mb-6 bg-blue-50/50 dark:bg-blue-900/10 p-4 rounded-xl border border-blue-100 dark:border-blue-800/30">
                    <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">고객 불러오기 (선택)</label>
                    <SearchableSelect disabled={isViewMode}
                      options={[{value: '', label: '직접 입력하기'}, ...customers.map(c => ({
                        value: c.id,
                        label: c.name,
                        description: c.contact
                      }))]}
                      value={formData.customerId}
                      onChange={handleCustomerSelect}
                      placeholder="고객 검색..."
                      inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
                    />
                  </div>

                  {/* 상단 관리 및 신체조건 */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-purple-50/50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-800/30 rounded-xl">
                    <div>
                      <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">작성일자</label>
                      <input type="text" name="fillDate" placeholder="2026.08.30" value={formData.fillDate} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">관리번호</label>
                      <input type="text" name="managementNo" placeholder="예: 260830-101" value={formData.managementNo} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">신장 (cm)</label>
                      <input type="text" name="height" placeholder="예: 165" value={formData.height} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
                    </div>
                    <div>
                      <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">체중 (kg)</label>
                      <input type="text" name="weight" placeholder="예: 55" value={formData.weight} onChange={handleInputChange} className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm" />
                    </div>
                  </div>

                  {/* 인적사항 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <User className="text-blue-500" size={20} /> 기본 인적사항 & 체류사항
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-x-5 gap-y-4">
                      {/* 1행: 성명, 성별, 생년월일, + 체크리스트 버튼 */}
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">성명</label>
                        <input type="text" name="name" required value={formData.name} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">성별</label>
                        <div className={cn("flex gap-1 p-1 bg-neutral-100 dark:bg-neutral-800 border rounded-lg h-[42px]", isViewMode ? "border-transparent opacity-70" : "border-neutral-200 dark:border-neutral-700")}>
                          <button
                            type="button"
                            disabled={isViewMode}
                            onClick={() => setFormData({ ...formData, gender: 'male' })}
                            className={cn(
                              "flex-1 text-[13px] rounded-md transition-all flex items-center justify-center",
                              formData.gender === 'male' 
                                ? "font-bold bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                                : "font-medium text-neutral-500 dark:text-neutral-400" + (!isViewMode ? " hover:text-neutral-700 dark:hover:text-neutral-200" : "")
                            )}
                          >
                            남성
                          </button>
                          <button
                            type="button"
                            disabled={isViewMode}
                            onClick={() => setFormData({ ...formData, gender: 'female' })}
                            className={cn(
                              "flex-1 text-[13px] rounded-md transition-all flex items-center justify-center",
                              formData.gender === 'female' 
                                ? "font-bold bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm"
                                : "font-medium text-neutral-500 dark:text-neutral-400" + (!isViewMode ? " hover:text-neutral-700 dark:hover:text-neutral-200" : "")
                            )}
                          >
                            여성
                          </button>
                        </div>
                      </div>

                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">생년월일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker disabled={isViewMode}
                            selected={parseDate(formData.birthDate)}
                            onChange={(date) => setFormData({ ...formData, birthDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            placeholderText="YYYY-MM-DD"
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            yearDropdownItemNumber={100}
                            scrollableYearDropdown
                            className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none text-sm"
                          />
                        </div>
                      </div>

                      <div className="md:col-span-3 flex flex-col justify-end">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5 invisible md:visible opacity-0 md:opacity-0 select-none">
                          체크리스트
                        </label>
                        <button
                          type="button"
                          disabled={isViewMode}
                          onClick={() => setIsChecklistOcrModalOpen(true)}
                          className={cn(
                            "flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95 h-[42px] w-full",
                            checklistFile
                              ? "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                              : "text-amber-800 dark:text-amber-200 bg-amber-100/90 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700/60 hover:bg-amber-200/90 dark:hover:bg-amber-900/70"
                          )}
                          title="체크리스트 업로드 및 AI OCR 자동 판독"
                        >
                          <Plus size={13} className={checklistFile ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"} />
                          <span>체크리스트</span>
                          <Sparkles size={12} className="text-amber-600 dark:text-amber-400 animate-pulse ml-0.5" />
                        </button>
                      </div>

                      {checklistFile && (
                        <div className="md:col-span-12 flex items-center justify-between p-2.5 bg-white dark:bg-neutral-800 border border-emerald-200 dark:border-emerald-800/60 rounded-xl shadow-sm">
                          <div className="flex items-center gap-2 overflow-hidden">
                            <FileText size={14} className="text-emerald-500 shrink-0" />
                            <span className="text-xs text-neutral-700 dark:text-neutral-200 truncate font-medium">
                              선택된 체크리스트: <strong>{checklistFile.name}</strong>
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setIsChecklistOcrModalOpen(true)}
                              className="px-2 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200 dark:border-amber-800/40 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Sparkles size={11} /> AI OCR 판독창 열기
                            </button>
                            {!isViewMode && (
                              <button
                                type="button"
                                onClick={() => setChecklistFile(null)}
                                className="p-1 text-neutral-400 hover:text-red-500 rounded transition-colors"
                                title="선택 해제"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* 2행: 외국인등록번호, 연락처, 국적 */}
                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">외국인등록번호</label>
                        <input type="text" name="registrationNumber" placeholder="000000-0000000" value={formData.registrationNumber} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">연락처(휴대폰)</label>
                        <input type="text" name="contact" value={formData.contact} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">국적</label>
                        <div className={cn("grid gap-2", (!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') ? "grid-cols-2" : "grid-cols-1")}>
                          <SearchableSelect disabled={isViewMode}
                            options={[
                              ...nationalities.map(n => ({ value: n.name, label: n.englishName ? `${n.name}(${n.englishName})` : n.name })),
                              { value: '기타', label: '기타' }
                            ]}
                            value={(nationalities.some(n => n.name === (formData.nationality || ''))) ? (formData.nationality || '') : (formData.nationality ? '기타' : '')}
                            onChange={(val) => {
                              setFormData({ ...formData, nationality: val === '기타' ? '기타' : val });
                            }}
                            placeholder="국적 검색 또는 선택"
                            inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
                          />
                          {(!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') && (
                            <input 
                              type="text"
                              name="nationality"
                              value={formData.nationality === '기타' ? '' : formData.nationality}
                              onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                              placeholder="국적 직접 입력"
                              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm"
                            />
                          )}
                        </div>
                      </div>

                      {/* 3행: 결혼여부, 현재 체류자격, 희망 체류자격 */}
                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">결혼여부</label>
                        <select name="maritalStatus" value={formData.maritalStatus} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
                          <option value="">선택</option>
                          <option value="single">미혼</option>
                          <option value="married">결혼 (부인/자녀 등)</option>
                        </select>
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">현재 체류자격</label>
                        <input type="text" name="visaType" placeholder="예: E-9" value={formData.visaType} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 체류자격</label>
                        <input type="text" name="desiredVisaType" placeholder="예: E-74R" value={formData.desiredVisaType} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      {/* 4행: 최종학력, 최종학교명 */}
                      <div className="md:col-span-6">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">최종학력</label>
                        <select name="educationLevel" value={formData.educationLevel} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
                          <option value="">선택</option>
                          <option value="high">고졸</option>
                          <option value="bachelor">학사</option>
                          <option value="master">석사</option>
                          <option value="doctor">박사</option>
                        </select>
                      </div>

                      <div className="md:col-span-6">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">최종학교명</label>
                        <input type="text" name="schoolName" placeholder="예: ISLAMIA GOVERNMENT COLLEGE" value={formData.schoolName} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      {/* 5행: 국내 체류기간, 체류 만료일 */}
                      <div className="md:col-span-6">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">국내 체류기간</label>
                        <input type="text" name="residencePeriod" placeholder="예: 2023.02.13 ~ 2027.09.23" value={formData.residencePeriod} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      <div className="md:col-span-6">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">체류 만료일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker disabled={isViewMode}
                            selected={parseDate(formData.visaExpiryDate)}
                            onChange={(date) => setFormData({ ...formData, visaExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            placeholderText="만료일 선택"
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            yearDropdownItemNumber={10}
                            scrollableYearDropdown
                            className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none text-sm"
                          />
                        </div>
                      </div>

                      {/* 6행: 국내 운전면허, 자격증 */}
                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">국내 운전면허</label>
                        <select name="hasDriverLicense" value={formData.hasDriverLicense} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
                          <option value="">선택</option>
                          <option value="yes">유 (있음)</option>
                          <option value="no">무 (없음)</option>
                        </select>
                      </div>

                      <div className="md:col-span-8">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">자격증</label>
                        <input type="text" name="certifications" placeholder="예: 지게차, 호이스트 등" value={formData.certifications} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      {/* 7행: 한국어능력 (TOPIK, KIIP, 종합평가) */}
                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">TOPIK</label>
                        <div className="relative">
                          <select 
                            name="topikLevel" 
                            value={formData.topikLevel} 
                            onChange={handleInputChange} 
                            className="w-full pl-3 pr-8 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm appearance-none"
                          >
                            <option value="">선택</option>
                            <option value="1">1</option>
                            <option value="2">2</option>
                            <option value="3">3</option>
                            <option value="4">4</option>
                            <option value="5">5</option>
                            <option value="6">6</option>
                          </select>
                          <span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">급</span>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />
                        </div>
                      </div>
                      
                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">사회통합프로그램(KIIP)</label>
                        <div className="relative">
                          <select 
                            name="kiipLevel" 
                            value={formData.kiipLevel} 
                            onChange={handleInputChange} 
                            className="w-full pl-3 pr-10 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm appearance-none"
                          >
                            <option value="">선택</option>
                            <option value="1">1</option>
                            <option value="2">2</option>
                            <option value="3">3</option>
                            <option value="4">4</option>
                            <option value="5">5</option>
                          </select>
                          <span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">단계</span>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />
                        </div>
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">한국어 종합평가</label>
                        <select name="koreanEvaluation" value={formData.koreanEvaluation} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm">
                          <option value="">선택</option>
                          <option value="high">상 (능숙)</option>
                          <option value="mid">중 (보통)</option>
                          <option value="low">하 (기초)</option>
                        </select>
                      </div>

                      {/* 8행: 거주지 주소 */}
                      <div className="md:col-span-12 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-4 bg-neutral-50/50 dark:bg-neutral-800/30">
                        <div>
                          <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">거주지 주소</label>
                          <div className="flex gap-2">
                            <input type="text" name="residence" value={formData.residence} onChange={handleInputChange} className="flex-1 px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                            <button
                              type="button"
                              onClick={() => setIsPostcodeOpen(true)}
                              className="shrink-0 px-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors font-medium text-sm whitespace-nowrap h-[42px]"
                            >
                              주소 검색
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상세주소</label>
                          <input type="text" name="detailedResidence" value={formData.detailedResidence} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                        </div>
                      </div>
                      
                      {/* 9행: 이직사유 */}
                      <div className="md:col-span-12">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">이직사유</label>
                        <input type="text" name="reasonForLeaving" value={formData.reasonForLeaving} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>
                    </div>
                  </section>

                  {/* 직전 근무처 정보 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <Building2 className="text-emerald-500" size={20} /> 직전 근무처 정보
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-emerald-50/30 dark:bg-emerald-950/10 p-4 border border-emerald-100 dark:border-emerald-800/30 rounded-xl">
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">업체명 (상호)</label>
                        <input type="text" name="currentWorkplace" value={formData.currentWorkplace} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">대표자</label>
                        <input type="text" name="currentManager" value={formData.currentManager} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">직무 (담당업무)</label>
                        <input type="text" name="currentJobDescription" value={formData.currentJobDescription} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">연락처</label>
                        <input type="text" name="currentWorkplaceContact" value={formData.currentWorkplaceContact} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">재직기간</label>
                        <input type="text" name="workPeriod" placeholder="예: 2023.06.12 ~ " value={formData.workPeriod} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">급여 (만원)</label>
                        <input type="text" name="currentSalary" placeholder="예: 300" value={formData.currentSalary} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">소재지 (주소)</label>
                        <input type="text" name="currentWorkplaceAddress" value={formData.currentWorkplaceAddress} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                    </div>
                  </section>

                  {/* 이전 근무처 정보 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <Building2 className="text-teal-500" size={20} /> 이전 근무처 정보
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-teal-50/30 dark:bg-teal-950/10 p-4 border border-teal-100 dark:border-teal-800/30 rounded-xl">
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">업체명 (상호)</label>
                        <input type="text" name="prevWorkplace2Company" value={formData.prevWorkplace2Company} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">대표자</label>
                        <input type="text" name="prevWorkplace2Ceo" value={formData.prevWorkplace2Ceo} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">직무 (담당업무)</label>
                        <input type="text" name="prevWorkplace2Job" value={formData.prevWorkplace2Job} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">연락처</label>
                        <input type="text" name="prevWorkplace2Contact" value={formData.prevWorkplace2Contact} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">재직기간</label>
                        <input type="text" name="prevWorkplace2Period" placeholder="예: 2023.03.23 ~ 2023.04.05" value={formData.prevWorkplace2Period} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">급여 (만원)</label>
                        <input type="text" name="prevWorkplace2Salary" placeholder="예: 280" value={formData.prevWorkplace2Salary} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">소재지 (주소)</label>
                        <input type="text" name="prevWorkplace2Address" value={formData.prevWorkplace2Address} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white" />
                      </div>
                    </div>
                  </section>

                  {/* 근무처 희망조건 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <Briefcase className="text-amber-500" size={20} /> 근무처 희망조건
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 직종 (1순위)</label>
                        <input type="text" name="desiredJob1" value={formData.desiredJob1} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 직종 (2순위)</label>
                        <input type="text" name="desiredJob2" value={formData.desiredJob2} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 직종 (3순위)</label>
                        <input type="text" name="desiredJob3" value={formData.desiredJob3} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 직무/조건 특이사항</label>
                        <input type="text" name="desiredJobNotes" placeholder="예: 화학, 용접, 무거운일 X, 깨끗한 회사 등" value={formData.desiredJobNotes} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 근무지역</label>
                        <input type="text" name="desiredLocation" placeholder="예: 서울 / 경기 / 충남..." value={formData.desiredLocation} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">근무시작 가능일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker disabled={isViewMode}
                            selected={parseDate(formData.availableStartDate)}
                            onChange={(date) => setFormData({ ...formData, availableStartDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            placeholderText="날짜 선택"
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">희망 급여 (단위: 만원)</label>
                        <input type="text" name="desiredSalary" placeholder="예: 300" value={formData.desiredSalary} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상여금</label>
                        <input type="text" name="desiredBonus" placeholder="예: 200%" value={formData.desiredBonus} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">근무일수 (주)</label>
                        <input type="text" name="desiredWorkDaysPerWeek" placeholder="예: 주 5~6일" value={formData.desiredWorkDaysPerWeek} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">주/야 구분</label>
                        <select name="dayNightShift" value={formData.dayNightShift} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white">
                          <option value="">선택</option>
                          <option value="day">주간</option>
                          <option value="night">야간</option>
                          <option value="none">관계없음</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">교대근무 가능여부</label>
                        <select name="shiftWorkPossible" value={formData.shiftWorkPossible} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white">
                          <option value="Y">가능 (Y)</option>
                          <option value="N">불가 (N)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">식사 제공 희망</label>
                        <input type="text" name="mealsProvided" placeholder="예: 조식/중식/석식" value={formData.mealsProvided} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">기숙사 희망</label>
                        <input type="text" name="dormitoryProvided" placeholder="예: O (희망) / X (불필요)" value={formData.dormitoryProvided} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">휴일 희망</label>
                        <input type="text" name="holidays" placeholder="예: 일요일, 공휴일(유급), 격주 토요일" value={formData.holidays} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                    </div>
                  </section>

                  {/* 특이사항 및 상담 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <Phone className="text-blue-500" size={20} /> 기타 경력사항 및 특이사항 / 상담
                    </h4>
                    
                    {/* 경력사항 한 줄 추가 리스트 */}
                    <div className="border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-4">
                      <div className="flex items-center justify-between">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300">기타 추가 경력사항</label>
                        <button
                          type="button"
                          onClick={addExperience}
                          className="flex items-center gap-1 text-xs bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 px-2.5 py-1.5 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors font-medium border border-blue-100 dark:border-blue-800/50 cursor-pointer"
                        >
                          <Plus size={14} /> 경력 추가
                        </button>
                      </div>
                      
                      {formData.experience.length === 0 ? (
                        <div className="text-center py-4 text-xs text-neutral-500 bg-neutral-50 dark:bg-neutral-800/50 rounded-lg border border-neutral-100 dark:border-neutral-800 border-dashed">
                          상단 직전/이전 근무처 외에 추가 경력이 있는 경우 추가해주세요.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {formData.experience.map((exp, idx) => (
                            <div key={idx} className="flex flex-col xl:flex-row gap-3 items-start xl:items-center bg-neutral-50 dark:bg-neutral-800/80 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700/80">
                              <div className="flex items-center gap-2 shrink-0">
                                <div className="relative w-[115px]">
                                  <DatePicker disabled={isViewMode}
                                    selected={parseDate(exp.startDate)}
                                    onChange={(date) => handleExperienceChange(idx, 'startDate', date ? format(date, 'yyyy-MM-dd') : '')}
                                    dateFormat="yyyy-MM-dd"
                                    locale="ko"
                                    placeholderText="근무시작"
                                    showYearDropdown
                                    showMonthDropdown
                                    dropdownMode="select"
                                    className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white outline-none text-center"
                                  />
                                </div>
                                <span className="text-neutral-400 text-sm">~</span>
                                <div className="relative w-[115px]">
                                  <DatePicker disabled={isViewMode}
                                    selected={parseDate(exp.endDate)}
                                    onChange={(date) => handleExperienceChange(idx, 'endDate', date ? format(date, 'yyyy-MM-dd') : '')}
                                    dateFormat="yyyy-MM-dd"
                                    locale="ko"
                                    placeholderText="근무종료"
                                    showYearDropdown
                                    showMonthDropdown
                                    dropdownMode="select"
                                    className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white outline-none text-center"
                                  />
                                </div>
                              </div>
                              <div className="flex gap-3 w-full xl:w-auto xl:flex-1">
                                <input 
                                  type="text" 
                                  placeholder="직무" 
                                  value={exp.jobTitle} 
                                  onChange={(e) => handleExperienceChange(idx, 'jobTitle', e.target.value)}
                                  className="w-1/3 px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white"
                                />
                                <input 
                                  type="text" 
                                  placeholder="회사명" 
                                  value={exp.companyName} 
                                  onChange={(e) => handleExperienceChange(idx, 'companyName', e.target.value)}
                                  className="w-2/3 px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => removeExperience(idx)}
                                className="p-2 text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors self-end xl:self-auto"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상담일자</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker disabled={isViewMode}
                            selected={parseDate(formData.consultationDate)}
                            onChange={(date) => setFormData({ ...formData, consultationDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            placeholderText="날짜 선택"
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상담자</label>
                        <input type="text" name="consultant" value={formData.consultant} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">특이사항 (비고)</label>
                        <textarea name="notes" rows={4} placeholder="예: (무면허) 지게차, 호이스트, 이슬람(돼지X) / ARIFUL 과 동반입사희망 등" value={formData.notes} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                    </div>
                  </section>
                </fieldset>
                </form>
              </div>

              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex gap-3 shrink-0 bg-neutral-50 dark:bg-neutral-900">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 px-4 py-3 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl hover:bg-white dark:hover:bg-neutral-800 transition-colors font-medium"
                >
                  {isViewMode ? '닫기' : '취소'}
                </button>
                {!isViewMode && (
                  <button
                    form="foreign-job-seeker-form"
                    type="submit"
                    disabled={submitting}
                    className="flex-1 px-4 py-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                    {(formData as any).id ? '저장' : '등록'}
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isPostcodeOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 rounded-xl shadow-xl w-full max-w-md overflow-hidden relative"
            >
              <div className="flex justify-between items-center p-4 border-b border-neutral-100 dark:border-neutral-800">
                <h3 className="font-bold">주소 검색</h3>
                <button
                  type="button"
                  onClick={() => setIsPostcodeOpen(false)}
                  className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="h-[400px]">
                <DaumPostcodeEmbed onComplete={handlePostcodeComplete} />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <WorkChecklistUploadOcrModal
        isOpen={isChecklistOcrModalOpen}
        onClose={() => setIsChecklistOcrModalOpen(false)}
        initialFile={checklistFile}
        customerData={{
          name: formData.name,
          contact: formData.contact,
          nationality: formData.nationality,
          visaType: formData.visaType,
          address: formData.residence,
          birthDate: formData.birthDate,
          gender: formData.gender,
        }}
        jobSearchInfo={{
          desiredJobConditions: {
            desiredJobType: formData.desiredJob1,
            desiredWorkArea: formData.desiredLocation,
            desiredSalary: formData.desiredSalary,
          }
        } as any}
        onApply={handleChecklistOcrApply}
      />

    </div>
  );
}
