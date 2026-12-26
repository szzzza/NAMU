import React, { useState, useEffect } from 'react';
import { 
  collection, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  doc, 
  deleteDoc, 
  query, 
  where 
} from 'firebase/firestore';
import { 
  Plus, 
  Share2, 
  Youtube, 
  Instagram, 
  Layout, 
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  AlertCircle,
  X,
  Save,
  MoreVertical,
  Edit2,
  Trash2,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ko } from 'date-fns/locale';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { isPersonalCacheWriteBlocked } from '../utils/personalCache';
import { SNSPost, UserProfile, SNSChannel, SNSPostStatus } from '../types';
import { formatDate, parseDate, cn } from '../lib/utils';
import ConfirmModal from './ConfirmModal';
import Toast from './Toast';
import { can } from '../utils/menuPermissionUtils';
import { 
  startOfMonth, 
  endOfMonth, 
  startOfWeek, 
  endOfWeek, 
  eachDayOfInterval, 
  format, 
  isSameMonth, 
  isSameDay, 
  addMonths, 
  subMonths 
} from 'date-fns';

registerLocale('ko', ko);

interface SNSCalendarProps {
  profile: UserProfile;
}

const CHANNEL_ICONS: Record<SNSChannel, any> = {
  blog: Layout,
  youtube: Youtube,
  instagram: Instagram
};

const CHANNEL_LABELS: Record<SNSChannel, string> = {
  blog: '블로그',
  youtube: '유튜브',
  instagram: '인스타그램'
};

const CHANNEL_COLORS: Record<SNSChannel, string> = {
  blog: 'bg-green-50 text-green-600 border-green-200',
  youtube: 'bg-red-50 text-red-600 border-red-200',
  instagram: 'bg-pink-50 text-pink-600 border-pink-200'
};

const STATUS_LABELS: Record<SNSPostStatus, string> = {
  idea: '아이디어 단계',
  writing: '작성 중',
  uploaded: '업로드 완료'
};

const STATUS_COLORS: Record<SNSPostStatus, string> = {
  idea: 'bg-neutral-100 text-neutral-500',
  writing: 'bg-blue-100 text-blue-600',
  uploaded: 'bg-green-100 text-green-600'
};

export default function SNSCalendar({ profile }: SNSCalendarProps) {
  const canCreate = can(profile, 'sns', 'create');
  const canEdit = can(profile, 'sns', 'edit');
  const canDelete = can(profile, 'sns', 'delete');
  const [posts, setPosts] = useState<SNSPost[]>(() => {
    try {
      const cached = localStorage.getItem('cached_sns_posts');
      if (cached) return JSON.parse(cached);
    } catch (e) {}
    return [];
  });
  const [currentDate, setCurrentDate] = useState(new Date());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [selectedPost, setSelectedPost] = useState<SNSPost | null>(null);
  const [saveConfirm, setSaveConfirm] = useState(false);
  const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' | 'info' } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Form State
  const [formData, setFormData] = useState<Partial<SNSPost>>({
    channel: 'blog',
    uploadDate: new Date().toISOString().split('T')[0],
    status: 'idea',
    title: '',
    createdById: profile.uid,
    createdByName: profile.displayName
  });

  // On-demand listener: Only active while SNSCalendar is mounted
  useEffect(() => {
    let q = collection(db, 'sns_posts') as any;

    if (profile.role === 'employee') {
      q = query(
        collection(db, 'sns_posts'),
        where('createdById', '==', profile.uid)
      );
    }

    const unsubscribe = onSnapshot(q, (snap: any) => {
      if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
      const allPosts = snap.docs.map((d: any) => ({ id: d.id, ...d.data() } as SNSPost));
      allPosts.sort((a: SNSPost, b: SNSPost) => {
        const dateA = a.uploadDate || '';
        const dateB = b.uploadDate || '';
        return dateA.localeCompare(dateB);
      });
      setPosts(allPosts);
      try {
        localStorage.setItem('cached_sns_posts', JSON.stringify(allPosts));
      } catch (e) {}
    }, (error) => {
      if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
      handleFirestoreError(error, OperationType.LIST, 'sns_posts');
    });

    // Cleanup: Immediately unsubscribes when leaving the SNS screen
    return () => {
      unsubscribe();
    };
  }, [profile.uid, profile.role]);

  const handleOpenModal = (post?: SNSPost, date?: Date) => {
    if (post) {
      setSelectedPost(post);
      setFormData(post);
    } else {
      if (!canCreate) {
        setToast({ message: '콘텐츠 등록 권한이 없습니다.', type: 'error' });
        return;
      }
      setSelectedPost(null);
      setFormData({
        channel: 'blog',
        uploadDate: date ? format(date, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'),
        status: 'idea',
        title: '',
        content: '',
        createdById: profile.uid,
        createdByName: profile.displayName
      });
    }
    setIsModalOpen(true);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (selectedPost ? !canEdit : !canCreate) {
      setToast({ message: selectedPost ? '콘텐츠 수정 권한이 없습니다.' : '콘텐츠 등록 권한이 없습니다.', type: 'error' });
      return;
    }
    
    if (!saveConfirm) {
      setSaveConfirm(true);
      return;
    }

    if (isSaving) return;
    setIsSaving(true);

    try {
      // Sanitize data to remove undefined values before sending to Firestore
      const data = JSON.parse(JSON.stringify(formData));
      
      if (selectedPost) {
        await updateDoc(doc(db, 'sns_posts', selectedPost.id), data);
      } else {
        await addDoc(collection(db, 'sns_posts'), data);
      }
      setIsModalOpen(false);
      setSaveConfirm(false);
      setToast({ message: selectedPost ? '일정이 수정되었습니다.' : '새로운 일정이 등록되었습니다.', type: 'success' });
    } catch (error) {
      console.error('Error saving post:', error);
      setToast({ message: '일정 저장 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canDelete) {
      setToast({ message: '콘텐츠 삭제 권한이 없습니다.', type: 'error' });
      return;
    }
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'sns_posts', id));
      setDeleteConfirmId(null);
      setIsModalOpen(false);
      setToast({ message: '일정이 삭제되었습니다.', type: 'success' });
    } catch (error) {
      console.error('Error deleting post:', error);
      setToast({ message: '일정 삭제 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);
  const calendarDays = eachDayOfInterval({ start: startDate, end: endDate });

  return (
    <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
      <div className="xl:col-span-3 space-y-6">
        {/* Calendar Header */}
        <div className="flex items-center justify-between bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
          <div className="flex items-center gap-4">
            <h3 className="text-xl font-bold dark:text-white">{format(currentDate, 'yyyy년 MMMM', { locale: ko })}</h3>
            <div className="flex gap-1">
              <button onClick={() => setCurrentDate(subMonths(currentDate, 1))} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg dark:text-neutral-400"><ChevronLeft size={20} /></button>
              <button onClick={() => setCurrentDate(new Date())} className="px-3 py-1 text-sm font-bold hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg dark:text-neutral-400">오늘</button>
              <button onClick={() => setCurrentDate(addMonths(currentDate, 1))} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg dark:text-neutral-400"><ChevronRight size={20} /></button>
            </div>
          </div>
          {canCreate && (
            <button 
              type="button"
              onClick={() => handleOpenModal()}
              title="콘텐츠 일정 등록"
              aria-label="콘텐츠 일정 등록"
              className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
            >
              <Plus size={20} />
            </button>
          )}
        </div>

        {/* Calendar Grid */}
        <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
          <div className="grid grid-cols-7 border-b border-neutral-100 dark:border-neutral-800">
            {['일', '월', '화', '수', '목', '금', '토'].map((day, i) => (
              <div key={`day-hdr-${day}-${i}`} className={cn(
                "py-4 text-center text-xs font-bold uppercase tracking-widest",
                i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-neutral-400 dark:text-neutral-500"
              )}>
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {calendarDays.map((day, i) => {
              const dayPosts = posts.filter(p => {
                if (!p.uploadDate) return false;
                try {
                  const d = new Date(p.uploadDate);
                  if (isNaN(d.getTime())) return false;
                  return isSameDay(d, day);
                } catch (e) {
                  return false;
                }
              });
              const isCurrentMonth = isSameMonth(day, monthStart);
              const isToday = isSameDay(day, new Date());

              return (
                <div 
                  key={`cal-day-${day.toISOString()}-${i}`} 
                  className={cn(
                    "min-h-[140px] p-2 border-r border-b border-neutral-50 dark:border-neutral-800/50 transition-colors hover:bg-neutral-50/50 dark:hover:bg-neutral-800/50 group",
                    canCreate ? "cursor-pointer" : "cursor-default",
                    !isCurrentMonth && "bg-neutral-50/30 dark:bg-neutral-900/30 opacity-40"
                  )}
                  onClick={() => { if (canCreate) handleOpenModal(undefined, day); }}
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className={cn(
                      "text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full",
                      isToday ? "bg-blue-600 text-white" : "text-neutral-500 dark:text-neutral-400"
                    )}>
                      {format(day, 'd')}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {dayPosts.map((post, pIdx) => {
                      const Icon = CHANNEL_ICONS[post.channel];
                      return (
                        <div 
                          key={post.id ? `p-${post.id}-${pIdx}` : `p-${pIdx}`}
                          onClick={(e) => { e.stopPropagation(); handleOpenModal(post); }}
                          className={cn(
                            "p-1.5 rounded-lg border text-[10px] font-bold truncate flex items-center gap-1 transition-all hover:scale-105 active:scale-95",
                            post.status === 'uploaded' && "opacity-50 grayscale",
                            post.channel === 'blog' ? "bg-green-50 text-green-600 border-green-200 dark:bg-green-900/20 dark:text-green-400 dark:border-green-800" :
                            post.channel === 'youtube' ? "bg-red-50 text-red-600 border-red-200 dark:bg-red-900/20 dark:text-red-400 dark:border-red-800" :
                            "bg-pink-50 text-pink-600 border-pink-200 dark:bg-pink-900/20 dark:text-pink-400 dark:border-pink-800"
                          )}
                        >
                          <Icon size={10} />
                          <span className={cn(post.status === 'uploaded' && "line-through")}>{post.title}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Side Detail Panel */}
      <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex flex-col overflow-hidden">
        <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/20">
          <h4 className="font-bold text-neutral-900 dark:text-white flex items-center gap-2">
            <Clock size={18} className="text-blue-600 dark:text-blue-400" />
            오늘의 상세일정
          </h4>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">{format(new Date(), 'yyyy년 M월 d일 (E)', { locale: ko })}</p>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {posts.filter(p => {
            if (!p.uploadDate) return false;
            try {
              const d = new Date(p.uploadDate);
              if (isNaN(d.getTime())) return false;
              return isSameDay(d, new Date());
            } catch (e) {
              return false;
            }
          }).length > 0 ? (
            posts.filter(p => {
              if (!p.uploadDate) return false;
              try {
                const d = new Date(p.uploadDate);
                if (isNaN(d.getTime())) return false;
                return isSameDay(d, new Date());
              } catch (e) {
                return false;
              }
            }).map((post, pIdx) => {
              const Icon = CHANNEL_ICONS[post.channel];
              return (
                <div key={post.id ? `sns-list-${post.id}-${pIdx}` : `sns-list-${pIdx}`} className="p-4 rounded-2xl border border-neutral-100 dark:border-neutral-800 hover:border-blue-200 dark:hover:border-blue-800 transition-colors group relative">
                  {canEdit && (
                  <div className="absolute top-4 right-4 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button 
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!canEdit) return;
                        await updateDoc(doc(db, 'sns_posts', post.id), { status: post.status === 'uploaded' ? 'writing' : 'uploaded' });
                      }}
                      className={cn(
                        "p-1.5 rounded-lg transition-colors",
                        post.status === 'uploaded' ? "bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400" : "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400"
                      )}
                      title={post.status === 'uploaded' ? "발행 취소" : "발행 완료"}
                    >
                      <CheckCircle2 size={14} />
                    </button>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenModal(post);
                      }}
                      className="p-1.5 hover:bg-blue-50 dark:hover:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-lg transition-colors"
                    >
                      <Edit2 size={14} />
                    </button>
                  </div>
                  )}
                  <div className="flex items-center justify-between mb-2">
                    <span className={cn(
                      "text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1",
                      post.channel === 'blog' ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400" :
                      post.channel === 'youtube' ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400" :
                      "bg-pink-100 dark:bg-pink-900/30 text-pink-700 dark:text-pink-400"
                    )}>
                      <Icon size={10} />
                      {CHANNEL_LABELS[post.channel]}
                    </span>
                  </div>
                  <h5 className={cn(
                    "text-sm font-bold text-neutral-900 dark:text-white mb-1",
                    post.status === 'uploaded' && "line-through text-neutral-400 dark:text-neutral-600"
                  )}>{post.title}</h5>
                  {post.content && (
                    <p className={cn(
                      "text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2",
                      post.status === 'uploaded' && "line-through opacity-70"
                    )}>{post.content}</p>
                  )}
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-neutral-400 dark:text-neutral-500 space-y-2 py-10">
              <CalendarIcon size={32} className="opacity-20" />
              <p className="text-sm">오늘 예정된 콘텐츠가 없습니다.</p>
            </div>
          )}
        </div>
      </div>

      {/* Post Form Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">{selectedPost ? '콘텐츠 수정' : '신규 콘텐츠 등록'}</h3>
                <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
              </div>
              <form onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">채널 선택</label>
                  <div className="flex gap-2">
                    {(['blog', 'youtube', 'instagram'] as SNSChannel[]).map((ch, chIdx) => {
                      const Icon = CHANNEL_ICONS[ch];
                      return (
                        <button
                          key={`ch-${ch}-${chIdx}`}
                          type="button"
                          onClick={() => setFormData({ ...formData, channel: ch })}
                          className={cn(
                            "flex-1 py-3 rounded-xl border-2 font-bold transition-all flex flex-col items-center gap-2",
                            formData.channel === ch 
                              ? "border-blue-600 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" 
                              : "border-neutral-100 dark:border-neutral-800 text-neutral-400 dark:text-neutral-500 hover:border-neutral-200 dark:hover:border-neutral-700"
                          )}
                        >
                          <Icon size={20} />
                          <span className="capitalize">{ch}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">제목</label>
                  <input 
                    required
                    type="text" 
                    placeholder="포스팅 제목을 입력하세요"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    value={formData.title || ''}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">업로드 예정일자</label>
                    <div className="relative">
                      <CalendarIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600 z-10" size={16} />
                      <DatePicker
                        selected={parseDate(formData.uploadDate)}
                        onChange={(date) => setFormData({ ...formData, uploadDate: date ? date.toISOString().split('T')[0] : '' })}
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
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">진행 상태</label>
                    <select 
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      value={formData.status || 'idea'}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as SNSPostStatus })}
                    >
                      {Object.entries(STATUS_LABELS).map(([key, label], idx) => (
                        <option key={`stat-${key}-${idx}`} value={key}>{label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">담당자</label>
                  <div className="p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl text-neutral-600 dark:text-neutral-400 font-medium">
                    {formData.createdByName || profile.displayName}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">포스팅 내용</label>
                  <textarea
                    rows={8}
                    value={formData.content || ''}
                    onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white resize-none"
                    placeholder="포스팅 내용이나 아이디어를 자유롭게 작성하세요."
                  />
                </div>

                <div className="pt-6 flex gap-3">
                  <button 
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    {(selectedPost ? canEdit : canCreate) ? '취소' : '닫기'}
                  </button>
                  {selectedPost && canDelete && (
                    <button 
                      type="button"
                      onClick={() => setDeleteConfirmId(selectedPost.id)}
                      className="flex-1 bg-rose-50 dark:bg-rose-900/10 text-rose-600 dark:text-rose-400 font-bold py-4 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors"
                    >
                      삭제
                    </button>
                  )}
                  {(selectedPost ? canEdit : canCreate) && (
                    <button 
                      type="submit"
                      disabled={isSaving}
                      className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Save size={20} />
                      {isSaving ? '저장 중...' : '저장'}
                    </button>
                  )}
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteConfirmId}
        title="콘텐츠 삭제"
        message="정말 이 콘텐츠를 삭제하시겠습니까?"
        confirmText="삭제"
        onConfirm={() => deleteConfirmId && handleDelete(deleteConfirmId)}
        onCancel={() => setDeleteConfirmId(null)}
        type="danger"
        isLoading={isDeleting}
      />

      <ConfirmModal
        isOpen={saveConfirm}
        title="일정 저장"
        message="입력하신 내용으로 일정을 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={() => handleSubmit()}
        onCancel={() => setSaveConfirm(false)}
        type="info"
        isLoading={isSaving}
      />

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type as any}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
