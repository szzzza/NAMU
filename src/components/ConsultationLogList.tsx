import React, { useState, useEffect } from 'react';
import { collection, onSnapshot, query, where, orderBy, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { Plus, Search, FileText, X, Save, Trash2, Phone, MessageCircle, Mail, Calendar, Download } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ko } from 'date-fns/locale';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useData } from '../contexts/DataContext';
import * as XLSX from 'xlsx';
import { cn, formatDate, parseDate } from '../lib/utils';
import { ConsultationLog, UserProfile, Customer, ConsultationType } from '../types';
import ConfirmModal from './ConfirmModal';
import Toast from './Toast';
import { can, getMenuScope } from '../utils/menuPermissionUtils';

registerLocale('ko', ko);

interface ConsultationLogListProps {
  profile: UserProfile;
}

const TYPE_ICONS: Record<ConsultationType, any> = {
  phone: Phone,
  kakao: MessageCircle,
  sms: MessageCircle,
  email: Mail
};

const TYPE_LABELS: Record<ConsultationType, string> = {
  phone: '전화',
  kakao: '카카오톡',
  sms: '문자',
  email: '이메일'
};

export default function ConsultationLogList({ profile }: ConsultationLogListProps) {
  const { customers, subscribeCustomers } = useData();
  const canCreate = can(profile, 'consultation-log', 'create');
  const canEdit = can(profile, 'consultation-log', 'edit');
  const canDelete = can(profile, 'consultation-log', 'delete');
  const canExport = can(profile, 'consultation-log', 'export');
  const scope = getMenuScope(profile, 'consultation-log');

  useEffect(() => {
    const unsubscribe = subscribeCustomers();
    return () => unsubscribe();
  }, [subscribeCustomers]);

  const [logs, setLogs] = useState<ConsultationLog[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedLog, setSelectedLog] = useState<ConsultationLog | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [saveConfirm, setSaveConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' | 'info' } | null>(null);
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const [exportMonth, setExportMonth] = useState(new Date());

  const [formData, setFormData] = useState<Partial<ConsultationLog>>({
    customerId: '',
    date: new Date().toISOString().split('T')[0],
    time: new Date().toTimeString().split(' ')[0].slice(0, 5),
    type: 'phone',
    content: ''
  });

  const handleExportExcel = () => {
    if (!canExport) {
      setToast({ message: '엑셀 내보내기 권한이 없습니다.', type: 'error' });
      return;
    }
    const monthStr = `${exportMonth.getFullYear()}-${String(exportMonth.getMonth() + 1).padStart(2, '0')}`;
    const filteredForExport = logs.filter(log => {
      if (scope === 'own' && log.createdById !== profile.uid) return false;
      return log.date.startsWith(monthStr);
    });

    if (filteredForExport.length === 0) {
      setToast({ message: `${monthStr}에 해당하는 데이터가 없습니다.`, type: 'info' });
      return;
    }

    const data = filteredForExport.map(log => {
      const customer = customers.find(c => c.id === log.customerId);
      return {
        '일자': log.date,
        '시간': log.time,
        '고객명': customer?.name || '',
        '상담유형': TYPE_LABELS[log.type],
        '내용': log.content,
        '작성자': log.createdByName
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '상담일지');
    XLSX.writeFile(workbook, `상담일지_${monthStr}.xlsx`);
  };

  useEffect(() => {
    const q = scope === 'all'
      ? query(collection(db, 'consultation_logs'), orderBy('createdAt', 'desc'))
      : query(collection(db, 'consultation_logs'), where('createdById', '==', profile.uid));
    const unsubscribe = onSnapshot(q, (snap) => {
      const items = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as ConsultationLog));
      if (scope !== 'all') {
        items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      }
      setLogs(items);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'consultation_logs'));

    return () => unsubscribe();
  }, [scope, profile.uid]);

  const filteredLogs = logs.filter(log => {
    if (scope === 'own' && log.createdById !== profile.uid) return false;
    const customer = customers.find(c => c.id === log.customerId);
    const searchString = `${customer?.name || ''} ${log.content}`.toLowerCase();
    return searchString.includes(searchTerm.toLowerCase());
  });

  const handleOpenModal = (log?: ConsultationLog) => {
    if (log) {
      if (scope === 'own' && log.createdById !== profile.uid) return;
      setSelectedLog(log);
      setFormData(log);
      const customer = customers.find(c => c.id === log.customerId);
      if (customer) {
        setCustomerSearchTerm(`${customer.name} (${customer.contact})`);
      } else {
        setCustomerSearchTerm('');
      }
    } else {
      if (!canCreate) {
        setToast({ message: '상담일지 등록 권한이 없습니다.', type: 'error' });
        return;
      }
      setSelectedLog(null);
      setCustomerSearchTerm('');
      setFormData({
        customerId: '',
        date: new Date().toISOString().split('T')[0],
        time: new Date().toTimeString().split(' ')[0].slice(0, 5),
        type: 'phone',
        content: ''
      });
    }
    setIsModalOpen(true);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (selectedLog ? !canEdit : !canCreate) {
      setToast({ message: selectedLog ? '상담일지 수정 권한이 없습니다.' : '상담일지 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    if (!saveConfirm) {
      setSaveConfirm(true);
      return;
    }

    setIsSaving(true);
    try {
      const data = {
        ...formData,
        createdById: selectedLog ? selectedLog.createdById : profile.uid,
        createdByName: selectedLog ? selectedLog.createdByName : profile.displayName,
        createdAt: selectedLog ? selectedLog.createdAt : new Date().toISOString()
      };

      if (selectedLog) {
        await updateDoc(doc(db, 'consultation_logs', selectedLog.id), data);
      } else {
        await addDoc(collection(db, 'consultation_logs'), data);
      }
      setIsModalOpen(false);
      setSaveConfirm(false);
      setToast({ message: selectedLog ? '상담일지가 수정되었습니다.' : '상담일지가 등록되었습니다.', type: 'success' });
    } catch (error) {
      console.error('Error saving log:', error);
      setToast({ message: '저장 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canDelete) {
      setToast({ message: '상담일지 삭제 권한이 없습니다.', type: 'error' });
      return;
    }
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'consultation_logs', id));
      setDeleteConfirmId(null);
      setIsModalOpen(false);
      setToast({ message: '상담일지가 삭제되었습니다.', type: 'success' });
    } catch (error) {
      console.error('Error deleting log:', error);
      setToast({ message: '삭제 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-neutral-50 dark:bg-neutral-950 p-8 overflow-hidden">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-neutral-900 dark:text-white">상담일지</h1>
          <p className="text-neutral-500 dark:text-neutral-400 mt-2">고객과의 상담 내역을 기록하고 관리합니다.</p>
        </div>
        <div className="flex items-center gap-2">
          {canExport && (
            <>
              <div className="w-32">
                <DatePicker
                  selected={exportMonth}
                  onChange={(date) => date && setExportMonth(date)}
                  dateFormat="yyyy-MM"
                  showMonthYearPicker
                  locale="ko"
                  className="w-full p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white"
                />
              </div>
              <button
                type="button"
                onClick={handleExportExcel}
                title="엑셀 다운로드"
                aria-label="엑셀 다운로드"
                className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
              >
                <Download size={20} />
              </button>
            </>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => handleOpenModal()}
              title="상담일지 작성"
              aria-label="상담일지 작성"
              className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
            >
              <Plus size={20} />
            </button>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-neutral-900 rounded-3xl shadow-sm border border-neutral-200 dark:border-neutral-800 flex flex-col flex-1 overflow-hidden">
        <div className="p-6 border-b border-neutral-100 dark:border-neutral-800">
          <div className="relative max-w-md">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" size={20} />
            <input
              type="text"
              placeholder="고객명 또는 내용으로 검색..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-12 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6">
          <div className="space-y-4">
            {filteredLogs.map(log => {
              const customer = customers.find(c => c.id === log.customerId);
              const Icon = TYPE_ICONS[log.type];
              return (
                <div 
                  key={log.id} 
                  onClick={() => handleOpenModal(log)}
                  className="bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 p-5 rounded-2xl hover:border-blue-300 dark:hover:border-blue-700 cursor-pointer transition-all flex items-start gap-4"
                >
                  <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl">
                    <Icon size={24} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-lg dark:text-white">{customer?.name || '알 수 없는 고객'}</span>
                        <span className="text-xs font-medium px-2 py-1 bg-neutral-100 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300 rounded-lg">
                          {TYPE_LABELS[log.type]}
                        </span>
                      </div>
                      <span className="text-sm text-neutral-500 dark:text-neutral-400">{log.date} {log.time}</span>
                    </div>
                    <p className="text-neutral-600 dark:text-neutral-300 line-clamp-2">{log.content}</p>
                    <div className="mt-3 text-xs text-neutral-400 dark:text-neutral-500">
                      작성자: {log.createdByName}
                    </div>
                  </div>
                </div>
              );
            })}
            {filteredLogs.length === 0 && (
              <div className="text-center py-12 text-neutral-500 dark:text-neutral-400">
                등록된 상담일지가 없습니다.
              </div>
            )}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">{selectedLog ? '상담일지 수정' : '상담일지 작성'}</h3>
                <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
              </div>
              <form onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2 col-span-2 relative">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">고객 검색</label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={18} />
                      <input
                        type="text"
                        placeholder="고객 이름 또는 연락처 검색"
                        value={customerSearchTerm}
                        onChange={(e) => {
                          setCustomerSearchTerm(e.target.value);
                          setIsCustomerDropdownOpen(true);
                        }}
                        onFocus={() => setIsCustomerDropdownOpen(true)}
                        className="w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      />
                    </div>
                    {isCustomerDropdownOpen && customerSearchTerm && (
                      <div className="absolute z-20 w-full mt-1 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg max-h-48 overflow-y-auto">
                        {customers.filter(c => 
                          c.name.includes(customerSearchTerm) || 
                          c.contact.includes(customerSearchTerm)
                        ).length > 0 ? (
                          customers.filter(c => 
                            c.name.includes(customerSearchTerm) || 
                            c.contact.includes(customerSearchTerm)
                          ).map(c => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setFormData({ ...formData, customerId: c.id });
                                setCustomerSearchTerm(`${c.name} (${c.contact})`);
                                setIsCustomerDropdownOpen(false);
                              }}
                              className="w-full text-left px-4 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-700/50 transition-colors border-b border-neutral-50 dark:border-neutral-700/50 last:border-none"
                            >
                              <div className="font-bold dark:text-white">{c.name}</div>
                              <div className="text-xs text-neutral-500">{c.contact}</div>
                            </button>
                          ))
                        ) : (
                          <div className="p-4 text-center text-sm text-neutral-500">
                            검색 결과가 없습니다.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">상담 일자</label>
                    <div className="relative">
                      <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600 z-10" size={16} />
                      <DatePicker
                        selected={parseDate(formData.date)}
                        onChange={(date) => setFormData({ ...formData, date: date ? date.toISOString().split('T')[0] : '' })}
                        dateFormat="yyyy-MM-dd"
                        locale="ko"
                        showYearDropdown
                        showMonthDropdown
                        dropdownMode="select"
                        yearDropdownItemNumber={100}
                        scrollableYearDropdown
                        className="w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">상담 시간</label>
                    <div className="flex gap-2">
                      <input
                        required
                        type="time"
                        value={formData.time || ''}
                        onChange={(e) => setFormData({ ...formData, time: e.target.value })}
                        className="flex-1 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      />
                      <select
                        value={formData.direction || 'IN'}
                        onChange={(e) => setFormData({ ...formData, direction: e.target.value as 'IN' | 'OUT' })}
                        className="w-24 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      >
                        <option value="IN">IN</option>
                        <option value="OUT">OUT</option>
                      </select>
                    </div>
                  </div>
                  <div className="space-y-2 col-span-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">상담 유형</label>
                    <div className="flex gap-2">
                      {(Object.keys(TYPE_LABELS) as ConsultationType[]).map(type => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setFormData({ ...formData, type })}
                          className={`flex-1 py-2 rounded-xl text-sm font-bold transition-colors ${
                            formData.type === type
                              ? 'bg-blue-600 text-white'
                              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                          }`}
                        >
                          {TYPE_LABELS[type]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2 col-span-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">상담 내용</label>
                    <textarea
                      required
                      rows={6}
                      value={formData.content || ''}
                      onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white resize-none"
                      placeholder="상담 내용을 상세히 기록해주세요."
                    />
                  </div>
                </div>

                <div className="pt-4 flex gap-3">
                  {selectedLog && canDelete && (
                    <button 
                      type="button"
                      onClick={() => setDeleteConfirmId(selectedLog.id)}
                      className="flex-1 bg-rose-50 dark:bg-rose-900/10 text-rose-600 dark:text-rose-400 font-bold py-4 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors"
                    >
                      삭제
                    </button>
                  )}
                  <button 
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    {(selectedLog ? canEdit : canCreate) ? '취소' : '닫기'}
                  </button>
                  {(selectedLog ? canEdit : canCreate) && (
                    <button 
                      type="submit"
                      className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2"
                    >
                      <Save size={20} />
                      저장
                    </button>
                  )}
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={saveConfirm}
        title="상담일지 저장"
        message="입력하신 내용으로 상담일지를 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={() => handleSubmit()}
        onCancel={() => setSaveConfirm(false)}
        type="info"
        isLoading={isSaving}
      />

      <ConfirmModal
        isOpen={!!deleteConfirmId}
        title="상담일지 삭제"
        message="이 상담일지를 정말 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
        confirmText="삭제"
        onConfirm={() => deleteConfirmId && handleDelete(deleteConfirmId)}
        onCancel={() => setDeleteConfirmId(null)}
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
