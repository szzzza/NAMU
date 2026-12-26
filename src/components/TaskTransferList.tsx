import React, { useState, useEffect } from 'react';
import { 
  collection, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  updateDoc, 
  doc,
  addDoc
} from 'firebase/firestore';
import { 
  ArrowRightLeft, 
  Check, 
  X, 
  Clock, 
  User, 
  Briefcase,
  AlertCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { TaskTransferRequest, UserProfile } from '../types';
import { formatDate, cn } from '../lib/utils';
import Toast from './Toast';
import { can, getMenuScope } from '../utils/menuPermissionUtils';

interface TaskTransferListProps {
  profile: UserProfile;
  onTaskClick?: (taskId: string) => void;
}

export default function TaskTransferList({ profile, onTaskClick }: TaskTransferListProps) {
  const canEdit = can(profile, 'task-transfer', 'edit');
  const scope = getMenuScope(profile, 'task-transfer');
  const [requests, setRequests] = useState<TaskTransferRequest[]>([]);
  const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' | 'info' } | null>(null);
  const [filter, setFilter] = useState<'received' | 'sent'>('received');

  useEffect(() => {
    const field = filter === 'received' ? 'toUserId' : 'fromUserId';
    const q = scope === 'all'
      ? query(collection(db, 'task_transfer_requests'), orderBy('createdAt', 'desc'))
      : query(
          collection(db, 'task_transfer_requests'),
          where(field, '==', profile.uid)
        );
    const unsubscribe = onSnapshot(q, (snap) => {
      const items = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as TaskTransferRequest));
      if (scope !== 'all') {
        items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      }
      setRequests(items);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'task_transfer_requests'));
    return () => unsubscribe();
  }, [profile.uid, filter, scope]);

  const handleAction = async (request: TaskTransferRequest, action: 'accept' | 'reject') => {
    if (!canEdit) {
      setToast({ message: '업무이관 처리 권한이 없습니다.', type: 'error' });
      return;
    }
    try {
      if (action === 'accept') {
        // Update task assignment with transfer request proof for Firestore rules verification
        await updateDoc(doc(db, 'tasks', request.taskId), {
          assignedStaffId: request.toUserId,
          pendingTransferRequestId: request.id
        });
        
        // Update request status
        await updateDoc(doc(db, 'task_transfer_requests', request.id), {
          status: 'accepted'
        });

        // Notify sender
        await addDoc(collection(db, 'notifications'), {
          userId: request.fromUserId,
          taskId: request.taskId,
          title: '업무이관 수락',
          message: `[${request.customerName}] 고객님의 업무이관 요청이 수락되었습니다.`,
          type: 'success',
          isRead: false,
          createdAt: new Date().toISOString()
        });

        setToast({ message: '업무이관을 수락했습니다.', type: 'success' });
      } else {
        // Update request status
        await updateDoc(doc(db, 'task_transfer_requests', request.id), {
          status: 'rejected'
        });

        // Notify sender
        await addDoc(collection(db, 'notifications'), {
          userId: request.fromUserId,
          taskId: request.taskId,
          title: '업무이관 거절',
          message: `[${request.customerName}] 고객님의 업무이관 요청이 거절되었습니다.`,
          type: 'error',
          isRead: false,
          createdAt: new Date().toISOString()
        });

        setToast({ message: '업무이관을 거절했습니다.', type: 'info' });
      }
    } catch (error) {
      console.error('Error handling transfer action:', error);
      setToast({ message: '처리 중 오류가 발생했습니다.', type: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-2xl">
            <ArrowRightLeft size={24} />
          </div>
          <div>
            <h2 className="text-2xl font-bold dark:text-white">업무이관 관리</h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">업무이관 요청을 확인하고 처리할 수 있습니다.</p>
          </div>
        </div>
        <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl">
          <button 
            onClick={() => setFilter('received')}
            className={cn(
              "px-4 py-2 rounded-lg text-sm font-bold transition-all",
              filter === 'received' ? "bg-white dark:bg-neutral-700 text-indigo-600 dark:text-indigo-400 shadow-sm" : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
            )}
          >
            받은 요청
          </button>
          <button 
            onClick={() => setFilter('sent')}
            className={cn(
              "px-4 py-2 rounded-lg text-sm font-bold transition-all",
              filter === 'sent' ? "bg-white dark:bg-neutral-700 text-indigo-600 dark:text-indigo-400 shadow-sm" : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
            )}
          >
            보낸 요청
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {requests.length > 0 ? (
          requests.map((request, rIdx) => (
            <motion.div 
              key={request.id ? `req-${request.id}-${rIdx}` : `req-${rIdx}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              onClick={() => onTaskClick?.(request.taskId)}
              className="bg-white dark:bg-neutral-900 p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm cursor-pointer hover:border-indigo-500 transition-all"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-center gap-4">
                  <div className="p-3 bg-neutral-50 dark:bg-neutral-800 rounded-xl">
                    <Briefcase className="text-neutral-400" size={24} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">{request.taskType}</span>
                      <span className="text-[10px] text-neutral-400">{formatDate(request.createdAt)}</span>
                    </div>
                    <h3 className="text-lg font-bold dark:text-white">{request.customerName} 고객 업무</h3>
                    <div className="flex items-center gap-4 mt-2 text-sm text-neutral-500 dark:text-neutral-400">
                      <div className="flex items-center gap-1">
                        <User size={14} />
                        <span>{filter === 'received' ? `요청자: ${request.fromUserName}` : `수신자: ${request.toUserName}`}</span>
                      </div>
                      {request.message && (
                        <div className="flex items-center gap-1">
                          <AlertCircle size={14} />
                          <span className="italic">"{request.message}"</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {request.status === 'pending' ? (
                    filter === 'received' && request.toUserId === profile.uid && canEdit ? (
                      <>
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAction(request, 'reject');
                          }}
                          className="flex items-center gap-2 px-4 py-2 bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400 rounded-xl font-bold text-sm hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors"
                        >
                          <X size={16} />
                          거절
                        </button>
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAction(request, 'accept');
                          }}
                          className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-xl font-bold text-sm hover:bg-green-700 transition-colors shadow-lg shadow-green-200 dark:shadow-none"
                        >
                          <Check size={16} />
                          수락
                        </button>
                      </>
                    ) : (
                      <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 text-amber-600 dark:bg-amber-900/20 dark:text-amber-400 rounded-xl font-bold text-sm">
                        <Clock size={16} />
                        대기 중
                      </div>
                    )
                  ) : (
                    <div className={cn(
                      "flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-sm",
                      request.status === 'accepted' ? "bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400" : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400"
                    )}>
                      {request.status === 'accepted' ? <Check size={16} /> : <X size={16} />}
                      {request.status === 'accepted' ? '완료됨' : '거절됨'}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          ))
        ) : (
          <div className="text-center py-20 bg-white dark:bg-neutral-900 rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800">
            <ArrowRightLeft size={48} className="mx-auto text-neutral-200 dark:text-neutral-800 mb-4" />
            <p className="text-neutral-400">이관 요청 내역이 없습니다.</p>
          </div>
        )}
      </div>

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
