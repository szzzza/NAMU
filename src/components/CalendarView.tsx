import React, { useState, useMemo } from 'react';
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
  Save
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { Task, UserProfile, TaskSchedule } from '../types';
import { cn, getTaskCustomerDisplayName } from '../lib/utils';
import { useData } from '../contexts/DataContext';
import { AnimatePresence, motion } from 'motion/react';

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
};

const TYPE_LABELS: Record<string, string> = {
  meeting: '미팅',
  submission: '서류제출',
  supplement: '서류보완',
  deadline: '제출마감',
  receipt: '서류수령',
};

type ScheduleWithTaskInfo = TaskSchedule & { 
  taskId: string;
  taskType: string; 
  customerName: string; 
  assignedStaffId: string;
  allSchedules: TaskSchedule[];
};

export default function CalendarView({ tasks, profile }: CalendarViewProps) {
  const { customers } = useData();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(new Date());
  const [editingSchedule, setEditingSchedule] = useState<ScheduleWithTaskInfo | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<ScheduleWithTaskInfo | null>(null);

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);

  const calendarDays = useMemo(() => {
    return eachDayOfInterval({ start: startDate, end: endDate });
  }, [startDate, endDate]);

  const filteredSchedules = useMemo(() => {
    const allSchedules: ScheduleWithTaskInfo[] = [];
    
    tasks.forEach(task => {
      task.schedules?.forEach(s => {
        allSchedules.push({
          ...s,
          taskId: task.id,
          taskType: task.type,
          customerName: getTaskCustomerDisplayName(task, customers),
          assignedStaffId: task.assignedStaffId,
          allSchedules: task.schedules || []
        });
      });
    });

    return allSchedules;
  }, [tasks, customers]);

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

  const handleUpdateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;

    try {
      // Find the latest task from props to get the most current schedules array
      const currentTask = tasks.find(t => t.id === editingSchedule.taskId);
      if (!currentTask) return;

      const updatedSchedules = (currentTask.schedules || []).map(s => 
        s.id === editingSchedule.id ? {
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
        } : s
      );

      await updateDoc(doc(db, 'tasks', editingSchedule.taskId), {
        schedules: updatedSchedules
      });
      setEditingSchedule(null);
    } catch (error) {
      console.error('Error updating schedule:', error);
    }
  };

  const handleDeleteSchedule = async (schedule: ScheduleWithTaskInfo) => {
    try {
      const currentTask = tasks.find(t => t.id === schedule.taskId);
      if (!currentTask) return;

      const updatedSchedules = (currentTask.schedules || []).filter(s => s.id !== schedule.id);
      await updateDoc(doc(db, 'tasks', schedule.taskId), {
        schedules: updatedSchedules
      });
      
      if (editingSchedule?.id === schedule.id) {
        setEditingSchedule(null);
      }
    } catch (error) {
      console.error('Error deleting schedule:', error);
    }
  };

  const handleToggleComplete = async (schedule: ScheduleWithTaskInfo) => {
    try {
      const currentTask = tasks.find(t => t.id === schedule.taskId);
      if (!currentTask) return;

      const updatedSchedules = (currentTask.schedules || []).map(s => 
        s.id === schedule.id ? { ...s, completed: !s.completed } : s
      );
      await updateDoc(doc(db, 'tasks', schedule.taskId), {
        schedules: updatedSchedules
      });
    } catch (error) {
      console.error('Error toggling schedule completion:', error);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
      {/* Calendar Main */}
      <div className="xl:col-span-3 bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
        {/* Calendar Header */}
        <div className="p-6 flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800">
          <div className="flex items-center gap-4">
            <div className="p-2 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl">
              <CalendarIcon size={20} />
            </div>
            <h3 className="text-xl font-bold dark:text-white">
              {format(currentDate, 'yyyy년 M월', { locale: ko })}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={prevMonth} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors dark:text-neutral-400">
              <ChevronLeft size={20} />
            </button>
            <button onClick={() => setCurrentDate(new Date())} className="px-4 py-2 text-sm font-bold text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors">
              오늘
            </button>
            <button onClick={nextMonth} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors dark:text-neutral-400">
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 border-b border-neutral-100 dark:border-neutral-800">
          {['일', '월', '화', '수', '목', '금', '토'].map((day, i) => (
            <div key={day} className={cn(
              "py-3 text-center text-xs font-bold uppercase tracking-wider border-r border-neutral-50 dark:border-neutral-800/50 last:border-r-0",
              i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-neutral-400 dark:text-neutral-500"
            )}>
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 auto-rows-[120px]">
          {calendarDays.map((day, i) => {
            const daySchedules = getSchedulesForDate(day);
            const isCurrentMonth = isSameMonth(day, monthStart);
            const isToday = isSameDay(day, new Date());
            const isSelected = selectedDate && isSameDay(day, selectedDate);

            return (
              <div 
                key={day.toString()}
                onClick={() => setSelectedDate(day)}
                className={cn(
                  "p-2 border-r border-b border-neutral-50 dark:border-neutral-800/50 last:border-r-0 relative cursor-pointer transition-all hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50",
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
                  {daySchedules.length > 0 && (
                    <span className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500">
                      {daySchedules.length}
                    </span>
                  )}
                </div>
                <div className="space-y-1 overflow-y-auto max-h-[80px] scrollbar-hide">
                  {daySchedules.slice(0, 3).map((s, index) => (
                      <div 
                        key={`${s.taskId}-${s.id}-${index}`}
                        onClick={(e) => {
                          e.stopPropagation();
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
        <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/20">
          <h4 className="font-bold text-neutral-900 dark:text-white flex items-center gap-2">
            <Clock size={18} className="text-blue-600 dark:text-blue-400" />
            {selectedDate ? format(selectedDate, 'M월 d일 (E)', { locale: ko }) : '날짜를 선택하세요'}
          </h4>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">선택한 날짜의 상세 일정입니다.</p>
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
                      {Object.entries(TYPE_LABELS).map(([val, label]) => (
                        <option key={val} value={val}>{label}</option>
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
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-6">정말 이 일정을 삭제하시겠습니까?</p>
              <div className="flex gap-3">
                <button 
                  onClick={() => setDeleteConfirm(null)}
                  className="flex-1 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                >
                  취소
                </button>
                <button 
                  onClick={() => {
                    handleDeleteSchedule(deleteConfirm);
                    setDeleteConfirm(null);
                  }}
                  className="flex-1 py-3 bg-rose-600 text-white font-bold rounded-xl hover:bg-rose-700 transition-colors shadow-lg shadow-rose-100 dark:shadow-none"
                >
                  삭제
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
