import React, { useState, useEffect, useMemo } from 'react';
import { collection, onSnapshot, query, where, orderBy, addDoc, updateDoc, deleteDoc, doc } from 'firebase/firestore';
import { Plus, Search, FileText, X, Save, Trash2, Calendar, Download } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ko } from 'date-fns/locale';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useData } from '../contexts/DataContext';
import * as XLSX from 'xlsx';
import { cn, formatDate, getTaskCustomerDisplayName } from '../lib/utils';
import { TaskProcessingLog, UserProfile, Task, Customer } from '../types';
import { getTestAccountUids, canSeeTestRecord, isTestRecord } from '../utils/testAccount';
import ConfirmModal from './ConfirmModal';
import Toast from './Toast';
import { can, getMenuScope } from '../utils/menuPermissionUtils';

registerLocale('ko', ko);

interface TaskProcessingLogListProps {
  profile: UserProfile;
  initialTaskId?: string | null;
  onLogCreated?: () => void;
}

export default function TaskProcessingLogList({ profile, initialTaskId, onLogCreated }: TaskProcessingLogListProps) {
  const { tasks, customers, allUsers, subscribeTasks, subscribeCustomers } = useData();
  const canCreate = can(profile, 'task-processing-log', 'create');
  const canEdit = can(profile, 'task-processing-log', 'edit');
  const canDelete = can(profile, 'task-processing-log', 'delete');
  const canExport = can(profile, 'task-processing-log', 'export');
  const scope = getMenuScope(profile, 'task-processing-log');
  const testAccountUids = useMemo(() => getTestAccountUids(allUsers), [allUsers]);
  const visibleTasks = useMemo(
    () => tasks.filter(t => canSeeTestRecord(t as any, testAccountUids, profile)),
    [tasks, testAccountUids, profile]
  );

  useEffect(() => {
    const unsubTasks = subscribeTasks();
    const unsubCustomers = subscribeCustomers();
    return () => {
      unsubTasks();
      unsubCustomers();
    };
  }, [subscribeTasks, subscribeCustomers]);

  const [logs, setLogs] = useState<TaskProcessingLog[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedLog, setSelectedLog] = useState<TaskProcessingLog | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [saveConfirm, setSaveConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' | 'info' } | null>(null);

  const [exportMonth, setExportMonth] = useState(new Date());

  const [formData, setFormData] = useState<Partial<TaskProcessingLog>>({
    taskId: '',
    date: new Date().toISOString().split('T')[0],
    content: ''
  });

  const handleExportExcel = () => {
    if (!canExport) {
      setToast({ message: '엑셀 내보내기 권한이 없습니다.', type: 'error' });
      return;
    }
    const monthStr = `${exportMonth.getFullYear()}-${String(exportMonth.getMonth() + 1).padStart(2, '0')}`;
    const viewMode = scope;
    const filteredForExport = logs.filter(log => {
      if (!log.date.startsWith(monthStr)) return false;
      if (isTestRecord(log, testAccountUids)) return false;
      const task = tasks.find(t => t.id === log.taskId);
      if (task && isTestRecord(task as any, testAccountUids)) return false;
      if (viewMode === 'own' && task && task.assignedStaffId !== profile.uid) return false;
      return true;
    });

    if (filteredForExport.length === 0) {
      setToast({ message: `${monthStr}에 해당하는 데이터가 없습니다.`, type: 'info' });
      return;
    }

    const data = filteredForExport.map(log => {
      const task = tasks.find(t => t.id === log.taskId);
      return {
        '일자': log.date,
        '고객명': task ? getTaskCustomerDisplayName(task, customers) : '',
        '일련번호': task?.serialNumber || '',
        '업무유형': task?.type || '',
        '내용': log.content,
        '작성자': log.createdByName
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '업무처리부');
    XLSX.writeFile(workbook, `업무처리부_${monthStr}.xlsx`);
  };

  // Handle initialTaskId
  useEffect(() => {
    if (initialTaskId && visibleTasks.length > 0) {
      const task = visibleTasks.find(t => t.id === initialTaskId);
      if (task) {
        setFormData({
          taskId: task.id,
          content: ''
        });
        setIsModalOpen(true);
        if (onLogCreated) onLogCreated();
      }
    }
  }, [initialTaskId, visibleTasks]);

  useEffect(() => {
    const q = scope === 'all'
      ? query(collection(db, 'task_processing_logs'), orderBy('createdAt', 'desc'))
      : query(collection(db, 'task_processing_logs'), where('createdById', '==', profile.uid));
    const unsubscribe = onSnapshot(q, (snap) => {
      const items = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as TaskProcessingLog));
      if (scope !== 'all') {
        items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      }
      setLogs(items);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'task_processing_logs'));

    return () => unsubscribe();
  }, [scope, profile.uid]);

  const filteredLogs = logs.filter(log => {
    if (!canSeeTestRecord(log, testAccountUids, profile)) return false;
    const task = visibleTasks.find(t => t.id === log.taskId);
    if (!task) return false;

    // Check permission
    const viewMode = scope;
    if (viewMode === 'own' && task.assignedStaffId !== profile.uid) {
      return false;
    }

    const searchString = `${task.serialNumber || ''} ${task.customerName || ''} ${task.type || ''} ${log.content}`.toLowerCase();
    return searchString.includes(searchTerm.toLowerCase());
  });

  const handleOpenModal = (log?: TaskProcessingLog) => {
    if (log) {
      const task = visibleTasks.find(t => t.id === log.taskId);
      if (scope === 'own' && task && task.assignedStaffId !== profile.uid) return;
      setSelectedLog(log);
      setFormData(log);
    } else {
      if (!canCreate) {
        setToast({ message: '업무처리부 등록 권한이 없습니다.', type: 'error' });
        return;
      }
      setSelectedLog(null);
      setFormData({
        taskId: '',
        date: new Date().toISOString().split('T')[0],
        content: ''
      });
    }
    setIsModalOpen(true);
  };

  const [isCustomerSearchModalOpen, setIsCustomerSearchModalOpen] = useState(false);

  const filteredCustomersForSearch = customers.filter(c => {
    if (!canSeeTestRecord(c as any, testAccountUids, profile)) return false;
    const customerTasks = visibleTasks.filter(t => t.customerName === c.name && !t.isDeleted);
    return c.name.toLowerCase().includes(customerSearchTerm.toLowerCase()) || 
           c.contact.includes(customerSearchTerm) ||
           customerTasks.some(t => t.serialNumber?.includes(customerSearchTerm));
  });

  const handleTaskSelect = (task: Task) => {
    setFormData({ 
      ...formData, 
      taskId: task.id,
    });
    setIsCustomerSearchModalOpen(false);
  };

  const selectedTaskInfo = visibleTasks.find(t => t.id === formData.taskId);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (selectedLog ? !canEdit : !canCreate) {
      setToast({ message: selectedLog ? '업무처리부 수정 권한이 없습니다.' : '업무처리부 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    if (!formData.taskId) {
      setToast({ message: '업무를 선택해주세요.', type: 'error' });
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
        await updateDoc(doc(db, 'task_processing_logs', selectedLog.id), data);
      } else {
        await addDoc(collection(db, 'task_processing_logs'), data);
      }
      setIsModalOpen(false);
      setSaveConfirm(false);
      setToast({ message: selectedLog ? '업무처리부가 수정되었습니다.' : '업무처리부가 등록되었습니다.', type: 'success' });
    } catch (error) {
      console.error('Error saving log:', error);
      setToast({ message: '저장 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canDelete) {
      setToast({ message: '업무처리부 삭제 권한이 없습니다.', type: 'error' });
      return;
    }
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'task_processing_logs', id));
      setDeleteConfirmId(null);
      setIsModalOpen(false);
      setToast({ message: '업무처리부가 삭제되었습니다.', type: 'success' });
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
          <h1 className="text-3xl font-bold tracking-tight text-neutral-900 dark:text-white">업무처리부</h1>
          <p className="text-neutral-500 dark:text-neutral-400 mt-2">업무 진행 상황과 처리 내역을 기록합니다.</p>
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
              title="업무처리부 작성"
              aria-label="업무처리부 작성"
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
              placeholder="고객명, 업무 유형 또는 내용으로 검색..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-12 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6">
          <div className="space-y-4">
            {filteredLogs.map(log => {
              const task = tasks.find(t => t.id === log.taskId);
              return (
                <div 
                  key={log.id} 
                  onClick={() => handleOpenModal(log)}
                  className="bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 p-5 rounded-2xl hover:border-blue-300 dark:hover:border-blue-700 cursor-pointer transition-all flex items-start gap-4"
                >
                  <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl">
                    <FileText size={24} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-lg dark:text-white">{task ? `${getTaskCustomerDisplayName(task, customers)} - ${task.type}` : '알 수 없는 업무'}</span>
                      </div>
                      <span className="text-sm text-neutral-500 dark:text-neutral-400">{log.date}</span>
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
                등록된 업무처리부가 없습니다.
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
                <h3 className="text-xl font-bold dark:text-white">{selectedLog ? '업무처리부 수정' : '업무처리부 작성'}</h3>
                <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
              </div>
              <form onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-4">
                  {!selectedLog && (
                    <div className="space-y-2 col-span-2">
                      <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">업무선택</label>
                      <div className="flex gap-2">
                        <div className="flex-1 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl dark:text-white min-h-[48px] flex items-center">
                          {selectedTaskInfo ? (
                            <span className="font-medium">{selectedTaskInfo.serialNumber} - {getTaskCustomerDisplayName(selectedTaskInfo, customers)} ({selectedTaskInfo.type})</span>
                          ) : (
                            <span className="text-neutral-400">업무를 선택해주세요</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsCustomerSearchModalOpen(true)}
                          className="p-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors"
                        >
                          <Search size={20} />
                        </button>
                      </div>
                    </div>
                  )}
                  {selectedTaskInfo && (
                    <div className="col-span-2 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-2xl border border-blue-100 dark:border-blue-800 space-y-2 text-sm">
                      <div className="grid grid-cols-2 gap-2">
                        <p><span className="font-bold text-neutral-500">일련번호:</span> {selectedTaskInfo.serialNumber}</p>
                        <p><span className="font-bold text-neutral-500">계약일:</span> {selectedTaskInfo.contractDate}</p>
                        <p><span className="font-bold text-neutral-500">위임인:</span> {selectedTaskInfo.customerName}</p>
                        <p><span className="font-bold text-neutral-500">보수액:</span> {selectedTaskInfo.totalFee.toLocaleString()}원</p>
                        <p className="col-span-2"><span className="font-bold text-neutral-500">업무개요:</span> {selectedTaskInfo.description}</p>
                        <p className="col-span-2">
                          <span className="font-bold text-neutral-500">위임인 주소:</span> {
                            (() => {
                              const customer = customers.find(c => c.name === selectedTaskInfo.customerName);
                              return customer ? `${customer.address || ''} ${customer.detailedAddress || ''}` : selectedTaskInfo.customerAddress;
                            })()
                          }
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="space-y-2 col-span-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">그 밖에 처리에 필요한 사항</label>
                    <textarea
                      required
                      rows={6}
                      value={formData.content || ''}
                      onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white resize-none"
                      placeholder="그 밖에 처리에 필요한 사항을 상세히 기록해주세요."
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
                      disabled={isSaving}
                      className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {isSaving ? '저장 중...' : (
                        <>
                          <Save size={20} />
                          저장
                        </>
                      )}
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
        title="업무처리부 저장"
        message="입력하신 내용으로 업무처리부를 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={() => handleSubmit()}
        onCancel={() => setSaveConfirm(false)}
        type="info"
        isLoading={isSaving}
      />

      <ConfirmModal
        isOpen={!!deleteConfirmId}
        title="업무처리부 삭제"
        message="이 업무처리부를 정말 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다."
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

      <AnimatePresence>
        {isCustomerSearchModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">업무검색</h3>
                <button onClick={() => setIsCustomerSearchModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
              </div>
              <div className="p-6 space-y-4 flex-1 overflow-hidden flex flex-col">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={18} />
                  <input
                    type="text"
                    placeholder="고객명, 전화번호 또는 일련번호 검색..."
                    value={customerSearchTerm}
                    onChange={(e) => setCustomerSearchTerm(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                </div>
                <div className="flex-1 overflow-y-auto space-y-2 pr-2">
                  {filteredCustomersForSearch.map((c, cIdx) => (
                    <div key={c.id ? `c-${c.id}-${cIdx}` : `c-${cIdx}`} className="p-4 bg-neutral-50 dark:bg-neutral-800 rounded-2xl space-y-2">
                      <div className="font-bold dark:text-white">{c.name} ({c.contact})</div>
                      <div className="space-y-1">
                        {visibleTasks.filter(t => t.customerName === c.name && !t.isDeleted && t.status !== 'consultation').map((t, tIdx) => (
                          <button
                            key={t.id ? `t-${t.id}-${tIdx}` : `t-${tIdx}`}
                            type="button"
                            onClick={() => handleTaskSelect(t)}
                            className="w-full text-left p-3 bg-white dark:bg-neutral-900 border border-neutral-100 dark:border-neutral-700 rounded-xl text-sm hover:border-blue-500 transition-all flex justify-between items-center group"
                          >
                            <div className="flex flex-col">
                              <span className="font-bold text-neutral-800 dark:text-neutral-200">{t.serialNumber} - {t.type}</span>
                              <span className="text-xs text-neutral-500">접수일: {t.receptionDate}</span>
                            </div>
                            <Plus size={16} className="text-neutral-300 group-hover:text-blue-500 transition-colors" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {filteredCustomersForSearch.length === 0 && (
                    <div className="text-center py-12 text-neutral-500 dark:text-neutral-400">
                      검색 결과가 없습니다.
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
