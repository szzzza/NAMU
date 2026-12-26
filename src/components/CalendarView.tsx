import React, { useState, useMemo, useEffect } from 'react';
import { 
  format, 
  addMonths, 
  subMonths, 
  startOfMonth, 
  endOfMonth, 
  startOfWeek, 
  endOfWeek, 
  isSameMonth, 
  isSameDay, 
  addDays, 
  eachDayOfInterval,
  parseISO
} from 'date-fns';
import { ko } from 'date-fns/locale';
import { 
  ChevronLeft, 
  ChevronRight, 
  Calendar as CalendarIcon,
  Clock,
  User,
  Info,
  Edit2,
  Trash2,
  CheckCircle2,
  X,
  Save,
  Plus,
  Loader2,
  Check,
  Building,
  Phone,
  CalendarCheck2,
  Briefcase,
  FileText
} from 'lucide-react';
import { doc, updateDoc, addDoc, collection } from 'firebase/firestore';
import { db } from '../firebase';
import { Task, UserProfile, TaskSchedule, Customer } from '../types';
import { getTaskContentLabel } from '../utils/taskContentUtils';
import { cn, getTaskCustomerDisplayName, removeUndefinedDeep } from '../lib/utils';
import { useData } from '../contexts/DataContext';
import { AnimatePresence, motion } from 'motion/react';
import { 
  deleteScheduleAndSyncAcrossEntities, 
  updateScheduleAndSyncAcrossEntities, 
  toggleScheduleCompleteAndSyncAcrossEntities 
} from '../services/jobSeekerTaskSyncService';
import SearchableSelect from './SearchableSelect';
import { generateSerialNumber } from '../services/jobSeekerRegistrationService';

interface CalendarViewProps {
  tasks: Task[];
  profile: UserProfile;
}

const TYPE_COLORS: Record<string, string> = {
  meeting: 'bg-blue-100 text-blue-700 border-blue-200',
  submission: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  supplement: 'bg-amber-100 text-amber-700 border-amber-200',
  deadline: 'bg-rose-100 text-rose-700 border-rose-200',
  receipt: 'bg-purple-100 text-purple-700 border-purple-200',
  other: 'bg-neutral-100 text-neutral-700 border-neutral-200'
};

const TYPE_LABELS: Record<string, string> = {
  meeting: '미팅 / 상담',
  submission: '서류접수',
  supplement: '서류보완',
  deadline: '제출마감',
  receipt: '서류수령',
  other: '기타'
};

type ScheduleWithTaskInfo = TaskSchedule & { 
  taskId: string;
  taskType: string; 
  customerName: string; 
  assignedStaffId: string;
  allSchedules: TaskSchedule[];
};

export default function CalendarView({ tasks, profile }: CalendarViewProps) {
  const { customers, jobSeekers } = useData();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(new Date());
  const [editingSchedule, setEditingSchedule] = useState<ScheduleWithTaskInfo | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<ScheduleWithTaskInfo | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Add schedule modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalDate, setAddModalDate] = useState<Date>(new Date());
  const [selectedCustomerOption, setSelectedCustomerOption] = useState<string>('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [selectedJobSeeker, setSelectedJobSeeker] = useState<any | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [addModalSchedules, setAddModalSchedules] = useState<TaskSchedule[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);

  const calendarDays = useMemo(() => {
    return eachDayOfInterval({ start: startDate, end: endDate });
  }, [startDate, endDate]);

  const filteredSchedules = useMemo(() => {
    const allSchedules: ScheduleWithTaskInfo[] = [];
    const addedScheduleIds = new Set<string>();
    
    // 1. Process schedules from Tasks
    tasks.forEach(task => {
      task.schedules?.forEach(s => {
        if (s.id && !addedScheduleIds.has(s.id)) {
          addedScheduleIds.add(s.id);
          allSchedules.push({
            ...s,
            taskId: task.id,
            taskType: task.type,
            customerName: getTaskCustomerDisplayName(task, customers),
            assignedStaffId: task.assignedStaffId,
            allSchedules: task.schedules || []
          });
        }
      });
    });

    // 2. Also process schedules from Foreign Job Seekers (in case of unlinked/direct seeker schedules)
    if (Array.isArray(jobSeekers)) {
      jobSeekers.forEach((seeker: any) => {
        if (Array.isArray(seeker.schedules)) {
          seeker.schedules.forEach((s: TaskSchedule) => {
            if (s.id && !addedScheduleIds.has(s.id)) {
              addedScheduleIds.add(s.id);
              const matchedTask = tasks.find(t => 
                (t.jobSeekerId && t.jobSeekerId === seeker.id) ||
                (t.foreignJobSeekerId && t.foreignJobSeekerId === seeker.id) ||
                (seeker.taskId && t.id === seeker.taskId)
              );
              allSchedules.push({
                ...s,
                taskId: matchedTask ? matchedTask.id : (seeker.taskId || ''),
                taskType: matchedTask ? matchedTask.type : '구직외국인 일정',
                customerName: seeker.nameKor ? `${seeker.name} (${seeker.nameKor})` : (seeker.name || '구직외국인'),
                assignedStaffId: matchedTask ? matchedTask.assignedStaffId : (seeker.assignedStaffId || ''),
                allSchedules: seeker.schedules || []
              });
            }
          });
        }
      });
    }

    return allSchedules;
  }, [tasks, customers, jobSeekers]);

  const getSchedulesForDate = (date: Date) => {
    return filteredSchedules.filter(s => {
      if (!s.date) return false;
      try {
        const parsed = parseISO(s.date);
        if (isNaN(parsed.getTime())) return false;
        return isSameDay(parsed, date);
      } catch (e) {
        return false;
      }
    });
  };

  const nextMonth = () => setCurrentDate(addMonths(currentDate, 1));
  const prevMonth = () => setCurrentDate(subMonths(currentDate, 1));

  const selectedDateSchedules = useMemo(() => {
    if (!selectedDate) return [];
    return getSchedulesForDate(selectedDate);
  }, [selectedDate, filteredSchedules]);

  // Customer options for SearchableSelect
  const customerOptions = useMemo(() => {
    const list: { value: string; label: string; description?: string; customer?: Customer; jobSeeker?: any }[] = [
      { value: '', label: '직접 입력 / 고객 없이 등록 (일반 일정)', description: '고객 정보 없이 캘린더에 일반 일정으로 등록합니다.' }
    ];

    if (Array.isArray(customers)) {
      customers.forEach(c => {
        const isForeigner = c.type === 'foreigner';
        const dispName = c.nameKor ? `${c.name} (${c.nameKor})` : c.name;
        const parts: string[] = [];
        if (c.contact) parts.push(`연락처: ${c.contact}`);
        parts.push(`구분: ${isForeigner ? '외국인' : '내국인'}`);
        if (c.visaType) parts.push(`비자: ${c.visaType}`);
        if (c.registrationNumber) parts.push(`등록번호: ${c.registrationNumber.substring(0, 7)}******`);

        list.push({
          value: `cust_${c.id}`,
          label: dispName,
          description: parts.join(' | '),
          customer: c
        });
      });
    }

    if (Array.isArray(jobSeekers)) {
      jobSeekers.forEach((js: any) => {
        const alreadyInList = customers?.some(c => c.id === js.customerId || (c.registrationNumber && c.registrationNumber === js.registrationNumber));
        if (!alreadyInList) {
          const dispName = js.nameKor ? `${js.name} (${js.nameKor})` : (js.name || '구직외국인');
          const parts: string[] = [];
          if (js.contact) parts.push(`연락처: ${js.contact}`);
          parts.push('구분: 구직외국인');
          if (js.managementNo) parts.push(`관리번호: ${js.managementNo}`);
          if (js.visaType) parts.push(`비자: ${js.visaType}`);

          list.push({
            value: `seeker_${js.id}`,
            label: dispName,
            description: parts.join(' | '),
            jobSeeker: js
          });
        }
      });
    }

    return list;
  }, [customers, jobSeekers]);

  // Task options for SearchableSelect
  const taskOptions = useMemo(() => {
    const list: { value: string; label: string; description?: string; task?: Task }[] = [
      { value: '', label: '직접 입력 / 업무 연결 안 함 (일반 일정)', description: '업무카드 연결 없이 일반 일정으로 등록합니다.' }
    ];

    if (Array.isArray(tasks)) {
      const sortedTasks = [...tasks]
        .filter(t => !t.isDeleted)
        .sort((a, b) => {
          const dateA = (a as any).updatedAt || a.createdAt || '';
          const dateB = (b as any).updatedAt || b.createdAt || '';
          return dateB.localeCompare(dateA);
        });

      sortedTasks.forEach(t => {
        const custName = t.customerNameKor ? `${t.customerName} (${t.customerNameKor})` : (t.customerName || '고객 미상');
        const parts: string[] = [];
        if (t.serialNumber) parts.push(`일련번호: ${t.serialNumber}`);
        if (t.assignedStaffName) parts.push(`담당: ${t.assignedStaffName}`);
        if (t.status) parts.push(`상태: ${t.status}`);
        if (t.customerContact) parts.push(`연락처: ${t.customerContact}`);
        if (t.schedules && t.schedules.length > 0) parts.push(`일정 ${t.schedules.length}건`);

        list.push({
          value: t.id,
          label: `[${t.type || '업무'}] ${custName} - ${getTaskContentLabel(t.taskContent, t.customTaskContent) || '업무내용 미입력'}`,
          description: parts.join(' | '),
          task: t
        });
      });
    }

    return list;
  }, [tasks]);

  // Currently selected task entity
  const selectedTask = useMemo(() => {
    if (!selectedTaskId || selectedTaskId === 'new_task') return null;
    return tasks.find(t => t.id === selectedTaskId) || null;
  }, [tasks, selectedTaskId]);

  // Available tasks for the selected customer/job seeker
  const availableTasksForCustomer = useMemo(() => {
    if (!selectedCustomer && !selectedJobSeeker) return [];
    return tasks.filter(t => {
      if (t.isDeleted) return false;
      if (selectedCustomer && t.customerId === selectedCustomer.id) return true;
      if (selectedCustomer && t.customerContact && selectedCustomer.contact && t.customerContact === selectedCustomer.contact) return true;
      if (selectedCustomer && t.registrationNumber && selectedCustomer.registrationNumber && t.registrationNumber === selectedCustomer.registrationNumber) return true;
      if (selectedJobSeeker && (t.jobSeekerId === selectedJobSeeker.id || t.foreignJobSeekerId === selectedJobSeeker.id || t.id === selectedJobSeeker.taskId)) return true;
      if (selectedJobSeeker && selectedJobSeeker.managementNo && t.managementNo === selectedJobSeeker.managementNo) return true;
      return false;
    });
  }, [selectedCustomer, selectedJobSeeker, tasks]);

  const handleSelectTask = (taskId: string) => {
    setSelectedTaskId(taskId);
    if (!taskId) {
      return;
    }
    if (taskId === 'new_task') {
      return;
    }

    const selectedT = tasks.find(t => t.id === taskId);
    if (!selectedT) return;

    // 1. Synchronize Customer selection
    let matchedCust: Customer | null = null;
    if (selectedT.customerId) {
      matchedCust = customers?.find(c => c.id === selectedT.customerId) || null;
    }
    if (!matchedCust && selectedT.registrationNumber) {
      matchedCust = customers?.find(c => c.registrationNumber === selectedT.registrationNumber) || null;
    }
    if (!matchedCust && selectedT.customerContact) {
      matchedCust = customers?.find(c => c.contact === selectedT.customerContact) || null;
    }
    if (!matchedCust && selectedT.customerName) {
      matchedCust = customers?.find(c => c.name === selectedT.customerName || (selectedT.customerNameKor && c.nameKor === selectedT.customerNameKor)) || null;
    }

    // Find matching job seeker
    let matchedSeeker: any = null;
    const seekerId = selectedT.jobSeekerId || selectedT.foreignJobSeekerId;
    if (seekerId) {
      matchedSeeker = jobSeekers?.find((js: any) => js.id === seekerId) || null;
    }
    if (!matchedSeeker && selectedT.managementNo) {
      matchedSeeker = jobSeekers?.find((js: any) => js.managementNo === selectedT.managementNo) || null;
    }
    if (!matchedSeeker && selectedT.registrationNumber) {
      matchedSeeker = jobSeekers?.find((js: any) => js.registrationNumber === selectedT.registrationNumber) || null;
    }

    if (matchedCust) {
      setSelectedCustomer(matchedCust);
      setSelectedCustomerOption(`cust_${matchedCust.id}`);
    } else if (matchedSeeker) {
      setSelectedJobSeeker(matchedSeeker);
      setSelectedCustomerOption(`seeker_${matchedSeeker.id}`);
      if (!matchedCust && matchedSeeker.customerId) {
        const c = customers?.find(item => item.id === matchedSeeker.customerId);
        if (c) setSelectedCustomer(c);
      }
    } else if (selectedT.customerName) {
      const virtCust: Customer = {
        id: selectedT.customerId || `virtual_${selectedT.id}`,
        name: selectedT.customerName,
        nameKor: selectedT.customerNameKor || '',
        contact: selectedT.customerContact || '',
        type: (selectedT.customerType as any) || (selectedT.type === '출입국(VISA)' ? 'foreigner' : 'domestic'),
        visaType: selectedT.visaType || '',
        registrationNumber: selectedT.registrationNumber || '',
        address: selectedT.customerAddress || '',
        createdAt: selectedT.createdAt || '',
        updatedAt: (selectedT as any).updatedAt || ''
      };
      setSelectedCustomer(virtCust);
      setSelectedCustomerOption('');
    }

    if (matchedSeeker) {
      setSelectedJobSeeker(matchedSeeker);
    }

    // 2. Synchronize schedules: Load task's existing schedules and merge with current modal date
    const taskSchedules: TaskSchedule[] = Array.isArray(selectedT.schedules) ? selectedT.schedules : [];
    const dateStr = format(addModalDate, 'yyyy-MM-dd');

    if (taskSchedules.length > 0) {
      const hasOnThisDate = taskSchedules.some(s => s.date === dateStr);
      if (!hasOnThisDate) {
        setAddModalSchedules([
          ...taskSchedules,
          {
            id: crypto.randomUUID(),
            label: '',
            date: dateStr,
            time: '14:00',
            isAllDay: false,
            type: 'meeting',
            memo: '',
            createdById: profile.uid,
            createdByName: profile.displayName || profile.email || '담당자',
            completed: false
          }
        ]);
      } else {
        setAddModalSchedules([...taskSchedules]);
      }
    }
  };

  const handleSelectCustomer = (val: string) => {
    setSelectedCustomerOption(val);
    if (!val) {
      setSelectedCustomer(null);
      setSelectedJobSeeker(null);
      setSelectedTaskId('');
      return;
    }
    const foundOpt = customerOptions.find(o => o.value === val);
    if (foundOpt?.customer) {
      const cust = foundOpt.customer;
      setSelectedCustomer(cust);
      const matchedSeeker = (jobSeekers || []).find((js: any) => 
        js.customerId === cust.id || 
        (js.registrationNumber && cust.registrationNumber && js.registrationNumber === cust.registrationNumber)
      );
      setSelectedJobSeeker(matchedSeeker || null);

      const matchingTasks = tasks.filter(t => 
        !t.isDeleted && (
          t.customerId === cust.id ||
          (t.customerContact && cust.contact && t.customerContact === cust.contact) ||
          (matchedSeeker && (t.jobSeekerId === matchedSeeker.id || t.foreignJobSeekerId === matchedSeeker.id))
        )
      );
      if (matchingTasks.length > 0) {
        handleSelectTask(matchingTasks[0].id);
      } else {
        setSelectedTaskId('new_task');
      }
    } else if (foundOpt?.jobSeeker) {
      const seeker = foundOpt.jobSeeker;
      setSelectedJobSeeker(seeker);
      const matchedCust = (customers || []).find(c => c.id === seeker.customerId);
      setSelectedCustomer(matchedCust || null);

      const matchingTasks = tasks.filter(t => 
        !t.isDeleted && (
          t.jobSeekerId === seeker.id ||
          t.foreignJobSeekerId === seeker.id ||
          t.id === seeker.taskId ||
          (seeker.managementNo && t.managementNo === seeker.managementNo)
        )
      );
      if (matchingTasks.length > 0) {
        handleSelectTask(matchingTasks[0].id);
      } else {
        setSelectedTaskId('new_task');
      }
    }
  };

  const handleOpenAddModal = (date?: Date) => {
    const targetDate = date || selectedDate || new Date();
    setAddModalDate(targetDate);
    const dateStr = format(targetDate, 'yyyy-MM-dd');
    
    setSelectedCustomerOption('');
    setSelectedCustomer(null);
    setSelectedJobSeeker(null);
    setSelectedTaskId('');
    
    setAddModalSchedules([
      {
        id: crypto.randomUUID(),
        label: '',
        date: dateStr,
        time: '10:00',
        isAllDay: false,
        type: 'meeting',
        memo: '',
        createdById: profile.uid,
        createdByName: profile.displayName || profile.email || '담당자',
        completed: false
      }
    ]);
    setIsAddModalOpen(true);
  };

  const handleSaveNewSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!addModalSchedules || addModalSchedules.length === 0) return;

    setIsSaving(true);
    try {
      const dateStr = format(addModalDate, 'yyyy-MM-dd');
      const preparedSchedules: TaskSchedule[] = addModalSchedules.map(s => ({
        id: s.id || crypto.randomUUID(),
        label: s.label?.trim() || TYPE_LABELS[s.type] || '일정',
        date: s.date || dateStr,
        time: s.isAllDay ? '' : (s.time || '10:00'),
        isAllDay: !!s.isAllDay,
        type: s.type || 'meeting',
        memo: s.memo || '',
        createdById: profile.uid,
        createdByName: profile.displayName || profile.email || '담당자',
        completed: false
      }));

      let targetTaskId = selectedTaskId;

      if (targetTaskId && targetTaskId !== 'new_task') {
        // 1. Existing Task: Update task and sync
        const targetTask = tasks.find(t => t.id === targetTaskId);
        if (targetTask) {
          const existingSchedules = targetTask.schedules || [];
          const scheduleMap = new Map<string, TaskSchedule>();
          existingSchedules.forEach(s => {
            if (s.id) scheduleMap.set(s.id, s);
          });
          preparedSchedules.forEach(s => {
            if (s.id) scheduleMap.set(s.id, s);
          });
          const finalSchedules = Array.from(scheduleMap.values());
          
          await updateDoc(doc(db, 'tasks', targetTaskId), {
            schedules: finalSchedules,
            updatedAt: new Date().toISOString()
          });

          // Sync with linked foreign job seeker
          const targetSeekerId = targetTask.jobSeekerId || targetTask.foreignJobSeekerId || selectedJobSeeker?.id;
          if (targetSeekerId) {
            try {
              const sRef = doc(db, 'foreign_job_seekers', targetSeekerId);
              await updateDoc(sRef, {
                schedules: finalSchedules,
                updatedAt: new Date().toISOString()
              });
            } catch (sErr) {
              console.warn('Error syncing schedules to seeker:', sErr);
            }
          }

          for (const s of preparedSchedules) {
            await updateScheduleAndSyncAcrossEntities(s, targetTaskId);
          }
        }
      } else if (selectedCustomer) {
        // 2. Customer exists, new task requested or no existing tasks
        const serialNumber = await generateSerialNumber(selectedCustomer.type === 'foreigner' ? '출입국(VISA)' : '기타');
        const newTaskData = {
          serialNumber,
          customerId: selectedCustomer.id,
          customerName: selectedCustomer.name,
          customerNameKor: selectedCustomer.nameKor || '',
          customerContact: selectedCustomer.contact || '',
          customerType: selectedCustomer.type || 'domestic',
          customerGender: selectedCustomer.gender || 'male',
          customerBirthDate: selectedCustomer.birthDate || '',
          customerAddress: selectedCustomer.address || '',
          registrationNumber: selectedCustomer.registrationNumber || '',
          visaType: selectedCustomer.visaType || '',
          jobSeekerId: selectedJobSeeker?.id || '',
          foreignJobSeekerId: selectedJobSeeker?.id || '',
          managementNo: selectedJobSeeker?.managementNo || '',
          type: selectedCustomer.type === 'foreigner' ? '출입국(VISA)' : '기타',
          taskContent: preparedSchedules[0]?.label || '일정 연계 신규 업무',
          status: 'consultation',
          schedules: preparedSchedules,
          assignedStaffId: profile.uid,
          assignedStaffName: profile.displayName || profile.email || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          isDeleted: false
        };
        const taskRef = await addDoc(collection(db, 'tasks'), removeUndefinedDeep(newTaskData));
        targetTaskId = taskRef.id;

        if (selectedJobSeeker?.id) {
          const curSeekerSchedules = selectedJobSeeker.schedules || [];
          await updateDoc(doc(db, 'foreign_job_seekers', selectedJobSeeker.id), {
            schedules: [...curSeekerSchedules, ...preparedSchedules],
            taskId: targetTaskId,
            taskSerialNumber: serialNumber,
            updatedAt: new Date().toISOString()
          });
        }

        for (const s of preparedSchedules) {
          await updateScheduleAndSyncAcrossEntities(s, targetTaskId);
        }
      } else if (selectedJobSeeker) {
        // 3. Job seeker selected without customer
        const serialNumber = await generateSerialNumber('출입국(VISA)');
        const newTaskData = {
          serialNumber,
          customerName: selectedJobSeeker.name || '구직외국인',
          customerNameKor: selectedJobSeeker.nameKor || '',
          customerContact: selectedJobSeeker.contact || '',
          customerType: 'foreigner',
          customerGender: selectedJobSeeker.gender || 'male',
          customerBirthDate: selectedJobSeeker.birthDate || '',
          customerAddress: selectedJobSeeker.address || '',
          registrationNumber: selectedJobSeeker.registrationNumber || '',
          visaType: selectedJobSeeker.visaType || '',
          jobSeekerId: selectedJobSeeker.id,
          foreignJobSeekerId: selectedJobSeeker.id,
          managementNo: selectedJobSeeker.managementNo || '',
          type: '출입국(VISA)',
          taskContent: preparedSchedules[0]?.label || '구직외국인 연계 일정',
          status: 'consultation',
          schedules: preparedSchedules,
          assignedStaffId: profile.uid,
          assignedStaffName: profile.displayName || profile.email || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          isDeleted: false
        };
        const taskRef = await addDoc(collection(db, 'tasks'), removeUndefinedDeep(newTaskData));
        targetTaskId = taskRef.id;

        const curSeekerSchedules = selectedJobSeeker.schedules || [];
        await updateDoc(doc(db, 'foreign_job_seekers', selectedJobSeeker.id), {
          schedules: [...curSeekerSchedules, ...preparedSchedules],
          taskId: targetTaskId,
          taskSerialNumber: serialNumber,
          updatedAt: new Date().toISOString()
        });

        for (const s of preparedSchedules) {
          await updateScheduleAndSyncAcrossEntities(s, targetTaskId);
        }
      } else {
        // 4. General schedule (고객 없이 직접 일정 등록)
        const serialNumber = await generateSerialNumber('기타');
        const newTaskData = {
          serialNumber,
          customerName: '일반 일정',
          customerContact: '',
          customerType: 'domestic',
          customerGender: 'male',
          customerBirthDate: '',
          customerAddress: '',
          type: '기타',
          taskContent: preparedSchedules[0]?.label || '캘린더 일반 일정',
          status: 'consultation',
          schedules: preparedSchedules,
          assignedStaffId: profile.uid,
          assignedStaffName: profile.displayName || profile.email || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          isDeleted: false
        };
        await addDoc(collection(db, 'tasks'), removeUndefinedDeep(newTaskData));
      }

      setToast({ message: '일정이 성공적으로 등록되었습니다.', type: 'success' });
      setIsAddModalOpen(false);
    } catch (err) {
      console.error('Error adding schedule:', err);
      setToast({ message: '일정 등록 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;

    try {
      const scheduleToUpdate: TaskSchedule = {
        id: editingSchedule.id,
        label: editingSchedule.label || '',
        date: editingSchedule.date || '',
        time: editingSchedule.time || '',
        isAllDay: !!editingSchedule.isAllDay,
        type: editingSchedule.type || 'meeting',
        memo: editingSchedule.memo || '',
        createdById: editingSchedule.createdById || '',
        createdByName: editingSchedule.createdByName || '',
        completed: !!editingSchedule.completed
      };

      await updateScheduleAndSyncAcrossEntities(scheduleToUpdate, editingSchedule.taskId);
      setEditingSchedule(null);
    } catch (error) {
      console.error('Error updating schedule:', error);
    }
  };

  const handleDeleteSchedule = async (schedule: ScheduleWithTaskInfo) => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteScheduleAndSyncAcrossEntities(schedule.id, schedule.taskId);
      
      if (editingSchedule?.id === schedule.id) {
        setEditingSchedule(null);
      }
      setDeleteConfirm(null);
    } catch (error) {
      console.error('Error deleting schedule across entities:', error);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleToggleComplete = async (schedule: ScheduleWithTaskInfo) => {
    try {
      await toggleScheduleCompleteAndSyncAcrossEntities(schedule.id, schedule.taskId, !schedule.completed);
    } catch (error) {
      console.error('Error toggling schedule completion across entities:', error);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
      {/* Calendar Main */}
      <div className="xl:col-span-3 bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden min-w-0">
        {/* Calendar Header */}
        <div className="p-4 sm:p-6 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <div className="p-2 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl shrink-0">
              <CalendarIcon size={20} />
            </div>
            <h3 className="text-lg sm:text-xl font-bold dark:text-white whitespace-nowrap">
              {format(currentDate, 'yyyy년 M월', { locale: ko })}
            </h3>
          </div>
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button onClick={prevMonth} className="p-1.5 sm:p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors dark:text-neutral-400">
              <ChevronLeft size={20} />
            </button>
            <button onClick={() => setCurrentDate(new Date())} className="px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-bold text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors whitespace-nowrap">
              오늘
            </button>
            <button onClick={nextMonth} className="p-1.5 sm:p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors dark:text-neutral-400">
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 border-b border-neutral-100 dark:border-neutral-800">
          {['일', '월', '화', '수', '목', '금', '토'].map((day, i) => (
            <div key={day} className={cn(
              "py-2 sm:py-3 text-center text-[11px] sm:text-xs font-bold uppercase tracking-wider border-r border-neutral-50 dark:border-neutral-800/50 last:border-r-0",
              i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-neutral-400 dark:text-neutral-500"
            )}>
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 auto-rows-[68px] sm:auto-rows-[120px]">
          {calendarDays.map((day, i) => {
            const daySchedules = getSchedulesForDate(day);
            const isCurrentMonth = isSameMonth(day, monthStart);
            const isToday = isSameDay(day, new Date());
            const isSelected = selectedDate && isSameDay(day, selectedDate);

            return (
              <div 
                key={`cal-day-${day.toISOString()}-${i}`}
                onClick={() => {
                  setSelectedDate(day);
                }}
                className={cn(
                  "p-1 sm:p-2 border-r border-b border-neutral-50 dark:border-neutral-800/50 last:border-r-0 relative cursor-pointer transition-all hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 group overflow-hidden min-w-0",
                  !isCurrentMonth && "bg-neutral-50/30 dark:bg-neutral-900/30",
                  isSelected && "bg-blue-50/30 dark:bg-blue-900/10 ring-1 ring-inset ring-blue-100 dark:ring-blue-900/40"
                )}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={cn(
                    "text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full",
                    !isCurrentMonth ? "text-neutral-300 dark:text-neutral-700" : 
                    isToday ? "bg-blue-600 text-white" : 
                    i % 7 === 0 ? "text-red-500" : 
                    i % 7 === 6 ? "text-blue-500" : "text-neutral-600 dark:text-neutral-400"
                  )}>
                    {format(day, 'd')}
                  </span>
                  <div className="flex items-center gap-1">
                    {daySchedules.length > 0 && (
                      <span className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500">
                        {daySchedules.length}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedDate(day);
                        handleOpenAddModal(day);
                      }}
                      className="opacity-0 group-hover:opacity-100 max-sm:opacity-70 p-1 text-blue-600 hover:bg-blue-100 dark:text-blue-400 dark:hover:bg-blue-900/40 rounded-lg transition-all focus:opacity-100 cursor-pointer"
                      title="해당 날짜에 일정 추가"
                      aria-label="해당 날짜에 일정 추가"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </div>
                <div className="space-y-1 overflow-y-auto max-h-[80px] scrollbar-hide">
                  {daySchedules.slice(0, 3).map((s, index) => (
                      <div 
                        key={`${s.taskId}-${s.id}-${index}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDate(day);
                          setEditingSchedule(s);
                        }}
                        className={cn(
                          "text-[9px] px-1.5 py-0.5 rounded-md border truncate font-medium",
                          s.completed ? "bg-neutral-50 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 border-neutral-100 dark:border-neutral-700 line-through" : (
                            s.type === 'meeting' ? "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800" :
                            s.type === 'submission' ? "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800" :
                            s.type === 'supplement' ? "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800" :
                            s.type === 'deadline' ? "bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800" :
                            "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-800"
                          )
                        )}
                      >
                      {s.isAllDay ? '' : `${s.time} `}{s.label || TYPE_LABELS[s.type]}
                    </div>
                  ))}
                  {daySchedules.length > 3 && (
                    <div className="text-[9px] text-neutral-400 dark:text-neutral-500 font-bold pl-1">
                      + {daySchedules.length - 3}개 더보기
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Side Detail Panel */}
      <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex flex-col overflow-hidden">
        <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/20 flex items-center justify-between">
          <div>
            <h4 className="font-bold text-neutral-900 dark:text-white flex items-center gap-2">
              <Clock size={18} className="text-blue-600 dark:text-blue-400" />
              {selectedDate ? format(selectedDate, 'M월 d일 (E)', { locale: ko }) : '날짜를 선택하세요'}
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">선택한 날짜의 상세 일정입니다.</p>
          </div>
          {selectedDate && (
            <button
              type="button"
              onClick={() => handleOpenAddModal(selectedDate)}
              className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50 flex items-center justify-center transition-colors cursor-pointer"
              title="선택한 날짜에 일정 추가"
              aria-label="일정 추가"
            >
              <Plus size={16} />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {selectedDateSchedules.length > 0 ? (
            selectedDateSchedules.map((s, index) => (
              <div key={`${s.taskId}-${s.id}-${index}`} className="p-4 rounded-2xl border border-neutral-100 dark:border-neutral-800 hover:border-blue-200 dark:hover:border-blue-800 transition-colors group relative">
                <div className="absolute top-4 right-4 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button 
                    onClick={() => handleToggleComplete(s)}
                    className={cn(
                      "p-1.5 rounded-lg transition-colors",
                      s.completed ? "bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400" : "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400"
                    )}
                    title={s.completed ? "완료 취소" : "완료 처리"}
                  >
                    <CheckCircle2 size={14} />
                  </button>
                  <button 
                    onClick={() => setEditingSchedule(s)}
                    className="p-1.5 hover:bg-blue-50 dark:hover:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-lg transition-colors"
                  >
                    <Edit2 size={14} />
                  </button>
                  <button 
                    onClick={() => setDeleteConfirm(s)}
                    className="p-1.5 hover:bg-rose-50 dark:hover:bg-rose-900/20 text-rose-600 dark:text-rose-400 rounded-lg transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="flex items-center justify-between mb-2">
                  <span className={cn(
                    "text-[10px] font-bold px-2 py-0.5 rounded-full uppercase",
                    s.type === 'meeting' ? "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400" :
                    s.type === 'submission' ? "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400" :
                    s.type === 'supplement' ? "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400" :
                    s.type === 'deadline' ? "bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400" :
                    "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400"
                  )}>
                    {TYPE_LABELS[s.type]}
                  </span>
                  <span className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500">
                    {s.isAllDay ? '종일' : s.time}
                  </span>
                </div>
                <h5 className={cn(
                  "text-sm font-bold text-neutral-900 dark:text-white mb-1",
                  s.completed && "line-through text-neutral-400 dark:text-neutral-600"
                )}>{s.label || TYPE_LABELS[s.type]}</h5>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                    <User size={12} />
                    <span>{s.customerName}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                    <Info size={12} />
                    <span>{s.taskType}</span>
                  </div>
                  {s.createdByName && (
                    <div className="flex items-center gap-1.5 text-[10px] text-neutral-400 dark:text-neutral-500">
                      <span>담당자: {s.createdByName}</span>
                    </div>
                  )}
                </div>
                {s.memo && (
                  <div className="mt-3 p-2 bg-neutral-50 dark:bg-neutral-800 rounded-xl text-[11px] text-neutral-600 dark:text-neutral-400 italic">
                    {s.memo}
                  </div>
                )}
              </div>
            ))
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-neutral-400 py-20">
              <CalendarIcon size={40} className="opacity-10 mb-2" />
              <p className="text-sm">일정이 없습니다.</p>
              {selectedDate && (
                <button
                  type="button"
                  onClick={() => handleOpenAddModal(selectedDate)}
                  title="일정 추가"
                  aria-label="일정 추가"
                  className="mt-3 flex items-center justify-center p-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer"
                >
                  <Plus size={18} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Edit Schedule Modal */}
      <AnimatePresence>
        {editingSchedule && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">일정 수정</h3>
                <button onClick={() => setEditingSchedule(null)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
              </div>
              <form onSubmit={handleUpdateSchedule} className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">유형</label>
                    <select 
                      disabled={editingSchedule.completed}
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none disabled:bg-neutral-100 dark:disabled:bg-neutral-800 disabled:text-neutral-400 dark:disabled:text-neutral-600 dark:text-white"
                      value={editingSchedule.type || ''}
                      onChange={(e) => setEditingSchedule({ ...editingSchedule, type: e.target.value as any })}
                    >
                      {Object.entries(TYPE_LABELS).map(([val, label], idx) => (
                        <option key={`cal-type-${val}-${idx}`} value={val}>{label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">날짜</label>
                    <input 
                      disabled={editingSchedule.completed}
                      type="date"
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none disabled:bg-neutral-100 dark:disabled:bg-neutral-800 disabled:text-neutral-400 dark:disabled:text-neutral-600 dark:text-white"
                      value={editingSchedule.date || ''}
                      onChange={(e) => setEditingSchedule({ ...editingSchedule, date: e.target.value })}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">일정 제목</label>
                  <input 
                    disabled={editingSchedule.completed}
                    type="text"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none disabled:bg-neutral-100 dark:disabled:bg-neutral-800 disabled:text-neutral-400 dark:disabled:text-neutral-600 dark:text-white"
                    value={editingSchedule.label || ''}
                    onChange={(e) => setEditingSchedule({ ...editingSchedule, label: e.target.value })}
                  />
                </div>

                <div className="flex items-center gap-4">
                  <div className="flex-1 space-y-1">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">시간</label>
                    <input 
                      disabled={editingSchedule.isAllDay || editingSchedule.completed}
                      type="time"
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none disabled:opacity-50 disabled:bg-neutral-100 dark:disabled:bg-neutral-800 dark:text-white"
                      value={editingSchedule.time || ''}
                      onChange={(e) => setEditingSchedule({ ...editingSchedule, time: e.target.value })}
                    />
                  </div>
                  <div className="pt-6 flex gap-4">
                    <label className={cn("flex items-center gap-2 text-sm font-medium cursor-pointer dark:text-neutral-300", editingSchedule.completed && "pointer-events-none opacity-50")}>
                      <input 
                        disabled={editingSchedule.completed}
                        type="checkbox" 
                        checked={!!editingSchedule.isAllDay}
                        onChange={(e) => setEditingSchedule({ ...editingSchedule, isAllDay: e.target.checked })}
                        className="w-4 h-4 rounded border-neutral-300 dark:border-neutral-700 text-blue-600"
                      />
                      종일
                    </label>
                    <label className="flex items-center gap-2 text-sm font-medium cursor-pointer dark:text-neutral-300">
                      <input 
                        type="checkbox" 
                        checked={!!editingSchedule.completed}
                        onChange={(e) => setEditingSchedule({ ...editingSchedule, completed: e.target.checked })}
                        className="w-4 h-4 rounded border-neutral-300 dark:border-neutral-700 text-green-600"
                      />
                      완료됨
                    </label>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">메모</label>
                  <textarea 
                    disabled={editingSchedule.completed}
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none min-h-[100px] resize-none disabled:bg-neutral-100 dark:disabled:bg-neutral-800 disabled:text-neutral-400 dark:disabled:text-neutral-600 disabled:line-through dark:text-white"
                    value={editingSchedule.memo || ''}
                    onChange={(e) => setEditingSchedule({ ...editingSchedule, memo: e.target.value })}
                  />
                </div>

                <div className="pt-4 flex gap-3">
                  <button 
                    type="button"
                    onClick={() => setEditingSchedule(null)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    취소
                  </button>
                  <button 
                    type="button"
                    onClick={() => {
                      if (editingSchedule) setDeleteConfirm(editingSchedule);
                    }}
                    className="flex-1 bg-rose-50 dark:bg-rose-900/10 text-rose-600 dark:text-rose-400 font-bold py-4 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors"
                  >
                    삭제
                  </button>
                  <button 
                    type="submit"
                    className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2"
                  >
                    <Save size={20} />
                    저장
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteConfirm && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-sm rounded-3xl shadow-2xl p-6 text-center border border-neutral-200 dark:border-neutral-800"
            >
              <div className="w-16 h-16 bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trash2 size={32} />
              </div>
              <h3 className="text-lg font-bold mb-2 dark:text-white">일정 삭제</h3>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-6">
                정말 이 일정을 삭제하시겠습니까?<br />
                <span className="text-xs text-neutral-400 dark:text-neutral-500 mt-1 block">
                  해당 업무카드 및 구직외국인 일정에서도 동기화되어 모두 삭제됩니다.
                </span>
              </p>
              <div className="flex gap-3">
                <button 
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeleteConfirm(null)}
                  className="flex-1 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors disabled:opacity-50"
                >
                  취소
                </button>
                <button 
                  type="button"
                  disabled={isDeleting}
                  onClick={() => {
                    if (deleteConfirm) {
                      handleDeleteSchedule(deleteConfirm);
                    }
                  }}
                  className="flex-1 py-3 bg-rose-600 text-white font-bold rounded-xl hover:bg-rose-700 transition-colors shadow-lg shadow-rose-100 dark:shadow-none disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isDeleting ? '삭제 중...' : '삭제'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add Schedule Modal (홍보관리처럼 네모 칸 클릭 시 열림) */}
      <AnimatePresence>
        {isAddModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-xl rounded-3xl shadow-2xl p-6 border border-neutral-200 dark:border-neutral-800 max-h-[90vh] flex flex-col"
            >
              <div className="flex items-center justify-between pb-4 border-b border-neutral-100 dark:border-neutral-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl">
                    <CalendarCheck2 size={20} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
                      일정 등록
                      <span className="text-xs font-normal text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 px-2 py-0.5 rounded-full">
                        {format(addModalDate, 'yyyy년 M월 d일 (EEEE)', { locale: ko })}
                      </span>
                    </h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      고객을 선택하여 연계하거나 일반 일정으로 등록할 수 있습니다.
                    </p>
                  </div>
                </div>
                <button 
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSaveNewSchedule} className="flex-1 overflow-y-auto py-4 space-y-5 pr-1">
                {/* 1. 고객 불러오기 & 업무 불러오기 (선택 및 검색) */}
                <div className="space-y-4 bg-neutral-50 dark:bg-neutral-800/40 p-4 rounded-2xl border border-neutral-100 dark:border-neutral-800">
                  {/* 고객 불러오기 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
                        <User size={16} className="text-blue-600 dark:text-blue-400" />
                        고객 불러오기 (선택 및 검색)
                      </label>
                      {selectedCustomerOption && (
                        <button
                          type="button"
                          onClick={() => handleSelectCustomer('')}
                          className="text-xs text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200 underline cursor-pointer"
                        >
                          선택 해제
                        </button>
                      )}
                    </div>

                    <SearchableSelect
                      options={customerOptions}
                      value={selectedCustomerOption}
                      onChange={(val) => handleSelectCustomer(val)}
                      placeholder="고객명, 외국인명, 연락처 또는 등록번호로 검색..."
                      inputClassName="w-full p-3 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 shadow-xs text-xs text-neutral-900 dark:text-white"
                    />
                  </div>

                  {/* 업무 불러오기 */}
                  <div className="space-y-2 pt-3 border-t border-neutral-200/60 dark:border-neutral-700/60">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
                        <Briefcase size={16} className="text-blue-600 dark:text-blue-400" />
                        업무 불러오기 (선택 및 검색)
                      </label>
                      {selectedTaskId && selectedTaskId !== '' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTaskId('');
                          }}
                          className="text-xs text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200 underline cursor-pointer"
                        >
                          선택 해제
                        </button>
                      )}
                    </div>

                    <SearchableSelect
                      options={taskOptions}
                      value={selectedTaskId === 'new_task' ? '' : selectedTaskId}
                      onChange={(val) => handleSelectTask(val)}
                      placeholder="업무유형, 고객명, 업무내용 또는 일련번호로 검색..."
                      inputClassName="w-full p-3 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 shadow-xs text-xs text-neutral-900 dark:text-white"
                    />
                  </div>

                  {/* Customer & Task Linkage Summary Card */}
                  {(selectedCustomer || selectedJobSeeker || (selectedTaskId && selectedTaskId !== 'new_task')) && (
                    <div className="mt-2 p-3.5 bg-white dark:bg-neutral-900 rounded-xl border border-blue-100 dark:border-blue-900/40 text-xs space-y-2.5">
                      {/* Customer Info */}
                      {(selectedCustomer || selectedJobSeeker) && (
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-neutral-900 dark:text-white">
                              {selectedCustomer?.name || selectedJobSeeker?.name}
                              {(selectedCustomer?.nameKor || selectedJobSeeker?.nameKor) && (
                                <span className="text-neutral-500 font-normal ml-1">
                                  ({selectedCustomer?.nameKor || selectedJobSeeker?.nameKor})
                                </span>
                              )}
                            </span>
                            <span className={cn(
                              "px-2 py-0.5 rounded-md font-bold text-[10px]",
                              selectedCustomer?.type === 'foreigner' || selectedJobSeeker ? "bg-purple-50 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400" : "bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400"
                            )}>
                              {selectedJobSeeker ? "구직외국인" : selectedCustomer?.type === 'foreigner' ? "외국인고객" : "내국인고객"}
                            </span>
                            {selectedJobSeeker?.managementNo && (
                              <span className="px-2 py-0.5 rounded-md bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 text-[10px] font-medium">
                                관리번호: {selectedJobSeeker.managementNo}
                              </span>
                            )}
                            {(selectedCustomer?.visaType || selectedJobSeeker?.visaType) && (
                              <span className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 text-[10px] font-medium">
                                비자: {selectedCustomer?.visaType || selectedJobSeeker?.visaType}
                              </span>
                            )}
                          </div>
                          {(selectedCustomer?.contact || selectedJobSeeker?.contact) && (
                            <span className="text-neutral-500 dark:text-neutral-400">
                              {selectedCustomer?.contact || selectedJobSeeker?.contact}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Linked Task Info */}
                      <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-2">
                        <span className="text-neutral-500 dark:text-neutral-400 font-medium shrink-0">연계 업무카드:</span>
                        {selectedTask ? (
                          <div className="flex items-center gap-2 truncate">
                            <span className="font-bold text-blue-600 dark:text-blue-400 truncate">
                              [{selectedTask.type}] {getTaskContentLabel(selectedTask.taskContent, selectedTask.customTaskContent) || selectedTask.customerName}
                            </span>
                            {selectedTask.serialNumber && (
                              <span className="text-[10px] shrink-0 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 px-1.5 py-0.5 rounded">
                                일련번호: {selectedTask.serialNumber}
                              </span>
                            )}
                          </div>
                        ) : selectedTaskId === 'new_task' ? (
                          <span className="text-xs text-amber-600 dark:text-amber-400 font-bold">
                            + 신규 업무카드로 등록 연계됨
                          </span>
                        ) : (
                          <span className="text-xs text-neutral-400">
                            연결된 업무 없음 (일반 일정)
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. 주요 일정 */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-2">
                      <CalendarIcon size={16} className="text-blue-600 dark:text-blue-400" />
                      주요 일정
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setAddModalSchedules(prev => [
                          ...prev,
                          {
                            id: crypto.randomUUID(),
                            label: '',
                            date: format(addModalDate, 'yyyy-MM-dd'),
                            time: '14:00',
                            isAllDay: false,
                            type: 'meeting',
                            memo: '',
                            createdById: profile.uid,
                            createdByName: profile.displayName || profile.email || '담당자',
                            completed: false
                          }
                        ]);
                      }}
                      title="일정 추가"
                      aria-label="일정 추가"
                      className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  <div className="space-y-3">
                    {addModalSchedules.map((schedule, idx) => {
                      const isLinkedFromTask = !!selectedTask?.schedules?.some(s => s.id === schedule.id);
                      return (
                        <div 
                          key={schedule.id}
                          className="bg-neutral-50 dark:bg-neutral-800/60 p-4 rounded-2xl border border-neutral-200 dark:border-neutral-700 space-y-3"
                        >
                          <div className="flex items-center justify-between pb-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                                일정 #{idx + 1}
                              </span>
                              {isLinkedFromTask ? (
                                <span className="text-[10px] font-bold text-blue-600 bg-blue-50 dark:bg-blue-900/30 dark:text-blue-400 px-2 py-0.5 rounded-md flex items-center gap-1">
                                  <FileText size={10} /> 업무 동기화 일정
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400 px-2 py-0.5 rounded-md">
                                  신규 등록 일정
                                </span>
                              )}
                            </div>
                            {addModalSchedules.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAddModalSchedules(prev => prev.filter((_, i) => i !== idx));
                                }}
                                className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                                title="이 일정 삭제"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <select
                              value={schedule.type || 'meeting'}
                              onChange={(e) => {
                                const val = e.target.value as any;
                                setAddModalSchedules(prev => prev.map((s, i) => i === idx ? { ...s, type: val } : s));
                              }}
                              className="w-32 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-xs font-bold outline-none focus:ring-2 focus:ring-blue-500 text-neutral-800 dark:text-white cursor-pointer"
                            >
                              {Object.entries(TYPE_LABELS).map(([val, label]) => (
                                <option key={`add-sched-type-${val}`} value={val}>{label}</option>
                              ))}
                            </select>
                            <input
                              type="text"
                              placeholder="일정 제목 (예: 비자 변경 서류 출입국 접수)"
                              value={schedule.label || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setAddModalSchedules(prev => prev.map((s, i) => i === idx ? { ...s, label: val } : s));
                              }}
                              className="flex-1 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 text-neutral-800 dark:text-white font-medium"
                            />
                          </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <input
                              type="date"
                              value={schedule.date || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setAddModalSchedules(prev => prev.map((s, i) => i === idx ? { ...s, date: val } : s));
                              }}
                              className="w-36 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 text-neutral-800 dark:text-white cursor-pointer"
                            />
                            {!schedule.isAllDay && (
                              <input
                                type="time"
                                value={schedule.time || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setAddModalSchedules(prev => prev.map((s, i) => i === idx ? { ...s, time: val } : s));
                                }}
                                className="w-24 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 text-neutral-800 dark:text-white cursor-pointer"
                              />
                            )}
                            <label className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer ml-1 select-none">
                              <input
                                type="checkbox"
                                checked={!!schedule.isAllDay}
                                onChange={(e) => {
                                  const val = e.target.checked;
                                  setAddModalSchedules(prev => prev.map((s, i) => i === idx ? { ...s, isAllDay: val } : s));
                                }}
                                className="rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                              />
                              종일
                            </label>
                          </div>
                        </div>

                        <div>
                          <textarea
                            placeholder="상세 메모 (선택)"
                            rows={2}
                            value={schedule.memo || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setAddModalSchedules(prev => prev.map((s, i) => i === idx ? { ...s, memo: val } : s));
                            }}
                            className="w-full bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl p-2 text-xs outline-none focus:ring-2 focus:ring-blue-500 text-neutral-800 dark:text-white resize-none"
                          />
                        </div>
                      </div>
                    );
                  })}
                  </div>
                </div>

                <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800 flex gap-3">
                  <button 
                    type="button"
                    disabled={isSaving}
                    onClick={() => setIsAddModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-3.5 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm disabled:opacity-50 cursor-pointer"
                  >
                    취소
                  </button>
                  <button 
                    type="submit"
                    disabled={isSaving}
                    className="flex-[2] bg-blue-600 text-white font-bold py-3.5 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 text-sm disabled:opacity-50 cursor-pointer"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 size={18} className="animate-spin" />
                        일정 등록 중...
                      </>
                    ) : (
                      <>
                        <Save size={18} />
                        일정 등록
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={cn(
              "fixed top-6 right-6 z-[130] px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-2 text-sm font-bold",
              toast.type === 'success' 
                ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-800"
                : "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/80 dark:text-rose-200 dark:border-rose-800"
            )}
          >
            {toast.type === 'success' ? <CheckCircle2 size={18} /> : <X size={18} />}
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
