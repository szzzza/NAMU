const fs = require('fs');

const code = `import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Users, Plus, Search, Loader2, X, MapPin, Briefcase, Phone, CheckCircle2, Calendar, User, Trash2, GraduationCap, Building2 } from 'lucide-react';
import { cn, parseDate } from '../lib/utils';
import { collection, addDoc, getDocs, query, orderBy, serverTimestamp, where, doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import SearchableSelect from './SearchableSelect';
import { Customer } from '../types';
import DatePicker, { registerLocale } from 'react-datepicker';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useData } from '../contexts/DataContext';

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
  name: string;
  birthDate?: string;
  gender?: string;
  nationality: string;
  contact: string;
  residence?: string;
  visaType: string;
  visaExpiryDate?: string;
  topikLevel?: string;
  kiipLevel?: string;
  reasonForLeaving?: string;
  experience?: ExperienceEntry[];
  
  currentWorkplace?: string;
  currentManager?: string;
  currentWorkplaceContact?: string;
  currentJobDescription?: string;
  currentSalary?: string;
  fourMajorInsurances?: string;
  mealsProvided?: string;
  dormitoryProvided?: string;
  workDaysPerWeek?: string;
  workHoursPerWeek?: string;
  shiftWork?: string;
  daysOff?: string;
  workPeriod?: string;
  totalExperienceInSameIndustry?: string;

  desiredJob1?: string;
  desiredJob2?: string;
  desiredJob3?: string;
  desiredLocation?: string;
  desiredSalary?: string;
  availableStartDate?: string;
  desiredWorkDaysPerWeek?: string;
  desiredWorkHoursPerWeek?: string;
  shiftWorkPossible?: string;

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
    name: '',
    birthDate: '',
    gender: 'male',
    nationality: '',
    contact: '',
    residence: '',
    visaType: '',
    visaExpiryDate: '',
    topikLevel: '',
    kiipLevel: '',
    reasonForLeaving: '',
    experience: [] as ExperienceEntry[],
    
    currentWorkplace: '',
    currentManager: '',
    currentWorkplaceContact: '',
    currentJobDescription: '',
    currentSalary: '',
    fourMajorInsurances: 'N',
    mealsProvided: '',
    dormitoryProvided: '',
    workDaysPerWeek: '',
    workHoursPerWeek: '',
    shiftWork: '',
    daysOff: '',
    workPeriod: '',
    totalExperienceInSameIndustry: '',
  
    desiredJob1: '',
    desiredJob2: '',
    desiredJob3: '',
    desiredLocation: '',
    desiredSalary: '',
    availableStartDate: '',
    desiredWorkDaysPerWeek: '',
    desiredWorkHoursPerWeek: '',
    shiftWorkPossible: 'Y',
  
    consultationDate: '',
    consultant: '',
    notes: ''
  };

  const [formData, setFormData] = useState(initialFormState);
  const [submitting, setSubmitting] = useState(false);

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
      await addDoc(collection(db, 'foreign_job_seekers'), {
        ...formData,
        createdAt: serverTimestamp()
      });
      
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
          <div className="p-3 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-2xl">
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
             setIsModalOpen(true);
          }}
          className="flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors text-sm font-medium shadow-sm"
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
            className="w-full pl-9 pr-10 py-2.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/50 dark:text-white transition-all text-sm"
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
          <Loader2 size={48} className="animate-spin mb-4 text-indigo-500" />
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
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 hover:shadow-md transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
            >
              <div className="flex items-center gap-4">
                <div className="p-3 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 rounded-lg hidden md:block">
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
                <h3 className="text-xl font-bold dark:text-white">구직 외국인 체크리스트 (E-9 / E-7-4(R) 대상)</h3>
                <button 
                  onClick={() => setIsModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors text-neutral-500"
                >
                  <X size={20} />
                </button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6">
                <form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">
                  {/* 인적사항 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <User className="text-indigo-500" size={20} /> 인적사항
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">고객 불러오기 (선택)</label>
                        <SearchableSelect
                          options={[{value: '', label: '직접 입력하기'}, ...customers.map(c => ({
                            value: c.id,
                            label: c.name,
                            description: c.contact
                          }))]}
                          value={formData.customerId}
                          onChange={handleCustomerSelect}
                          placeholder="고객 검색..."
                          inputClassName="w-full p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 shadow-sm"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">성명</label>
                        <input type="text" name="name" required value={formData.name} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">생년월일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker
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
                            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:text-white outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">성별</label>
                        <div className="flex gap-2 p-1 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl h-[46px]">
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, gender: 'male' })}
                            className={cn(
                              "flex-1 text-sm font-medium rounded-lg transition-all",
                              formData.gender === 'male' 
                                ? "bg-white dark:bg-neutral-700 text-indigo-600 dark:text-indigo-400 shadow-sm" 
                                : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                            )}
                          >
                            남성
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, gender: 'female' })}
                            className={cn(
                              "flex-1 text-sm font-medium rounded-lg transition-all",
                              formData.gender === 'female' 
                                ? "bg-white dark:bg-neutral-700 text-indigo-600 dark:text-indigo-400 shadow-sm" 
                                : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                            )}
                          >
                            여성
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">국적</label>
                        <SearchableSelect
                          options={[
                            { value: '', label: '선택' },
                            ...nationalities.map(n => ({ value: n.name, label: n.name }))
                          ]}
                          value={formData.nationality}
                          onChange={(val) => setFormData({ ...formData, nationality: val })}
                          placeholder="국적 검색"
                          inputClassName="w-full p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 shadow-sm"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">연락처(휴대폰)</label>
                        <input type="text" name="contact" value={formData.contact} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">거주지 주소</label>
                        <input type="text" name="residence" value={formData.residence} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">현재 체류자격</label>
                        <input type="text" name="visaType" value={formData.visaType} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">체류기간</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker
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
                            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">한국어능력(TOPIK)</label>
                        <div className="flex items-center gap-2">
                          <input type="number" name="topikLevel" min="1" max="6" value={formData.topikLevel} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                          <span className="text-neutral-500 font-medium shrink-0">급</span>
                        </div>
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">사회통합프로그램(KIIP)</label>
                        <div className="flex items-center gap-2">
                          <input type="number" name="kiipLevel" min="0" max="5" value={formData.kiipLevel} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                          <span className="text-neutral-500 font-medium shrink-0">단계</span>
                        </div>
                      </div>
                      
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">이직사유</label>
                        <input type="text" name="reasonForLeaving" value={formData.reasonForLeaving} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div className="md:col-span-2 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-4">
                        <div className="flex items-center justify-between">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300">경력사항</label>
                          <button
                            type="button"
                            onClick={addExperience}
                            className="flex items-center gap-1 text-xs bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 px-2 py-1 rounded-md hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
                          >
                            <Plus size={14} /> 추가
                          </button>
                        </div>
                        
                        {formData.experience.length === 0 ? (
                          <div className="text-center py-4 text-sm text-neutral-500">등록된 경력사항이 없습니다.</div>
                        ) : (
                          <div className="space-y-3">
                            {formData.experience.map((exp, idx) => (
                              <div key={idx} className="flex flex-col sm:flex-row gap-3 items-start sm:items-center bg-neutral-50 dark:bg-neutral-800 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700">
                                <div className="flex items-center gap-2 flex-1 w-full sm:w-auto">
                                  <div className="relative flex-1">
                                    <DatePicker
                                      selected={parseDate(exp.startDate)}
                                      onChange={(date) => handleExperienceChange(idx, 'startDate', date ? format(date, 'yyyy-MM-dd') : '')}
                                      dateFormat="yyyy-MM-dd"
                                      locale="ko"
                                      placeholderText="근무시작"
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-indigo-500 dark:text-white outline-none"
                                    />
                                  </div>
                                  <span className="text-neutral-400">~</span>
                                  <div className="relative flex-1">
                                    <DatePicker
                                      selected={parseDate(exp.endDate)}
                                      onChange={(date) => handleExperienceChange(idx, 'endDate', date ? format(date, 'yyyy-MM-dd') : '')}
                                      dateFormat="yyyy-MM-dd"
                                      locale="ko"
                                      placeholderText="근무종료"
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-indigo-500 dark:text-white outline-none"
                                    />
                                  </div>
                                </div>
                                <div className="flex gap-3 w-full sm:w-auto sm:flex-1">
                                  <input 
                                    type="text" 
                                    placeholder="직무" 
                                    value={exp.jobTitle} 
                                    onChange={(e) => handleExperienceChange(idx, 'jobTitle', e.target.value)}
                                    className="w-1/3 px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-indigo-500 dark:text-white"
                                  />
                                  <input 
                                    type="text" 
                                    placeholder="회사명" 
                                    value={exp.companyName} 
                                    onChange={(e) => handleExperienceChange(idx, 'companyName', e.target.value)}
                                    className="w-2/3 px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-indigo-500 dark:text-white"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeExperience(idx)}
                                  className="p-2 text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </section>

                  {/* 현재 근무정보 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <Building2 className="text-indigo-500" size={20} /> 현재 근무정보
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">근무처(상호)</label>
                        <input type="text" name="currentWorkplace" value={formData.currentWorkplace} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">직종(업무내용)</label>
                        <input type="text" name="currentJobDescription" value={formData.currentJobDescription} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">근무처 담당자</label>
                        <input type="text" name="currentManager" value={formData.currentManager} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">근무처 연락처</label>
                        <input type="text" name="currentWorkplaceContact" value={formData.currentWorkplaceContact} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">급여(연봉)</label>
                        <input type="text" name="currentSalary" value={formData.currentSalary} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">동일업종 총 경력기간</label>
                        <input type="text" name="totalExperienceInSameIndustry" placeholder="예: 3년 2개월" value={formData.totalExperienceInSameIndustry} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">4대보험가입 여부</label>
                        <select name="fourMajorInsurances" value={formData.fourMajorInsurances} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white">
                          <option value="Y">Y</option>
                          <option value="N">N</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">식사 제공 여부</label>
                        <input type="text" name="mealsProvided" placeholder="예: 조식/중식/석식" value={formData.mealsProvided} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">기숙사 제공 여부</label>
                        <input type="text" name="dormitoryProvided" placeholder="예: 2인실" value={formData.dormitoryProvided} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">휴무</label>
                        <input type="text" name="daysOff" placeholder="예: 토/일/공휴일" value={formData.daysOff} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div className="md:col-span-2 flex flex-col md:flex-row gap-4">
                        <div className="flex-1">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">근무일수 (주)</label>
                          <input type="text" name="workDaysPerWeek" placeholder="일" value={formData.workDaysPerWeek} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                        </div>
                        <div className="flex-1">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">근무시간</label>
                          <input type="text" name="workHoursPerWeek" placeholder="시간" value={formData.workHoursPerWeek} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                        </div>
                        <div className="flex-1">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">교대</label>
                          <input type="text" name="shiftWork" placeholder="예: 2교대" value={formData.shiftWork} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                        </div>
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">근무기간</label>
                        <input type="text" name="workPeriod" placeholder="예: 2020.01.01 ~ 2023.01.01" value={formData.workPeriod} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                    </div>
                  </section>

                  {/* 희망 근무정보 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <GraduationCap className="text-indigo-500" size={20} /> 희망 근무정보
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">희망 직종 (1순위)</label>
                        <input type="text" name="desiredJob1" value={formData.desiredJob1} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">희망 직종 (2순위)</label>
                        <input type="text" name="desiredJob2" value={formData.desiredJob2} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">희망 직종 (3순위)</label>
                        <input type="text" name="desiredJob3" value={formData.desiredJob3} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">희망 근무지역</label>
                        <input type="text" name="desiredLocation" placeholder="예: 서울 / 경기 / 강원..." value={formData.desiredLocation} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">근무시작 가능일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker
                            selected={parseDate(formData.availableStartDate)}
                            onChange={(date) => setFormData({ ...formData, availableStartDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            placeholderText="날짜 선택"
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                      <div className="md:col-span-3 flex flex-wrap gap-4">
                        <div className="flex-1 min-w-[150px]">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">희망 급여 (단위: 만원)</label>
                          <input type="text" name="desiredSalary" placeholder="예: 300~400" value={formData.desiredSalary} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                        </div>
                        <div className="flex-1 min-w-[120px]">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">희망 근무 (주/일)</label>
                          <input type="text" name="desiredWorkDaysPerWeek" placeholder="일" value={formData.desiredWorkDaysPerWeek} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                        </div>
                        <div className="flex-1 min-w-[120px]">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">희망 근무 (시간)</label>
                          <input type="text" name="desiredWorkHoursPerWeek" placeholder="시간" value={formData.desiredWorkHoursPerWeek} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                        </div>
                        <div className="flex-1 min-w-[120px]">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">교대근무 가능여부</label>
                          <select name="shiftWorkPossible" value={formData.shiftWorkPossible} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white">
                            <option value="Y">Y</option>
                            <option value="N">N</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* 상담 및 기타 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <Phone className="text-indigo-500" size={20} /> 상담 및 기타
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">상담일자</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker
                            selected={parseDate(formData.consultationDate)}
                            onChange={(date) => setFormData({ ...formData, consultationDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            placeholderText="날짜 선택"
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">상담자</label>
                        <input type="text" name="consultant" value={formData.consultant} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">특이사항(비고)</label>
                        <textarea name="notes" rows={4} value={formData.notes} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-indigo-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                    </div>
                  </section>
                </form>
              </div>

              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex gap-3 shrink-0 bg-neutral-50 dark:bg-neutral-900">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 px-4 py-3 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl hover:bg-white dark:hover:bg-neutral-800 transition-colors font-medium"
                >
                  취소
                </button>
                <button
                  form="foreign-job-seeker-form"
                  type="submit"
                  disabled={submitting}
                  className="flex-1 px-4 py-3 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-colors font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {submitting ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                  등록하기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
`

fs.writeFileSync('src/components/ImmigrationTasksForeigners.tsx', code);
console.log('patched successfully');
