import React, { useState, useEffect, useRef, useMemo } from 'react';
import { uploadFileToDrive, deleteFileFromDrive, deleteFolderFromDrive } from '../services/googleApiService';
import { 
  collection, 
  addDoc, 
  onSnapshot, 
  query, 
  orderBy, 
  limit,
  where,
  doc,
  updateDoc,
  arrayUnion,
  deleteDoc,
  getDoc
} from 'firebase/firestore';
import { 
  MessageSquare, 
  X, 
  Send, 
  User, 
  Users, 
  ChevronDown,
  Smile,
  Paperclip,
  FileText,
  Download,
  Image as ImageIcon,
  MessageCircle,
  Edit2,
  Trash2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import EmojiPicker, { EmojiClickData, Theme } from 'emoji-picker-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useData } from '../contexts/DataContext';
import { UserProfile, Message } from '../types';
import { cn, formatDate, formatDateTime } from '../lib/utils';
import ConfirmModal from './ConfirmModal';

interface MessengerProps {
  profile: UserProfile;
}

export default function Messenger({ profile }: MessengerProps) {
  const { users: staff } = useData();
  const [isOpen, setIsOpen] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const [recipientId, setRecipientId] = useState<string>('all');
  const [isRecipientMenuOpen, setIsRecipientMenuOpen] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isAnyModalOpen, setIsAnyModalOpen] = useState(false);
  const uploadAbortControllerRef = useRef<AbortController | null>(null);

  // 모달 열림 상태 감지 (DOM 내 모달/오버레이 활성화 여부 실시간 확인)
  useEffect(() => {
    const checkModalOpen = () => {
      // 메신저 자체 컨테이너 내 요소를 제외하고, 화면에 떠 있는 모달/오버레이 검사
      const activeModals = document.querySelectorAll(
        '.ocr-modal-open, [role="dialog"], [aria-modal="true"], body.modal-open, .fixed.inset-0:not([data-messenger-container]):not([data-messenger-child])'
      );
      
      let hasModal = false;
      for (let i = 0; i < activeModals.length; i++) {
        const el = activeModals[i] as HTMLElement;
        if (el.closest('[data-messenger-container]')) continue;
        const style = window.getComputedStyle(el);
        if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
          hasModal = true;
          break;
        }
      }
      setIsAnyModalOpen(hasModal);
    };

    checkModalOpen();

    const observer = new MutationObserver(() => {
      checkModalOpen();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'aria-modal', 'role']
    });

    window.addEventListener('resize', checkModalOpen);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', checkModalOpen);
    };
  }, []);

  // 모달이 열리면 메신저 창도 닫힘 처리
  useEffect(() => {
    if (isAnyModalOpen && isOpen) {
      setIsOpen(false);
    }
  }, [isAnyModalOpen, isOpen]);

  const cancelUpload = () => {
    if (uploadAbortControllerRef.current) {
      uploadAbortControllerRef.current.abort();
      uploadAbortControllerRef.current = null;
      setIsUploading(false);
      setUploadProgress(0);
    }
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [allMessages, setAllMessages] = useState<Message[]>([]);

  useEffect(() => {
    // Listen to messages even when closed to count unread
    const q = query(
      collection(db, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(150)
    );

    const unsubscribe = onSnapshot(q, (snap) => {
      const msgs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Message));
      // Sort oldest to newest
      msgs.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      setAllMessages(msgs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'messages');
    });

    return () => unsubscribe();
  }, [profile.uid]);

  const messages = useMemo(() => {
    let filtered = allMessages.filter(m => 
      m.recipientId === 'all' || 
      m.recipientId === profile.uid || 
      m.senderId === profile.uid
    );

    // Further filter based on current selection
    if (recipientId === 'all') {
      filtered = filtered.filter(m => m.recipientId === 'all');
    } else {
      filtered = filtered.filter(m => 
        (m.senderId === profile.uid && m.recipientId === recipientId) ||
        (m.senderId === recipientId && m.recipientId === profile.uid)
      );
    }
    return filtered.slice(-100);
  }, [allMessages, profile.uid, recipientId]);

  useEffect(() => {
    // Mark messages as read when they are fetched and the chat is open
    if (isOpen && messages.length > 0) {
      const unreadMessages = messages.filter(m => 
        m.senderId !== profile.uid && 
        (!m.readBy || !m.readBy.includes(profile.uid))
      );

      if (unreadMessages.length === 0) return;

      // Use a small delay to avoid rapid fire updates
      const timer = setTimeout(() => {
        unreadMessages.forEach(async (msg) => {
          try {
            const msgRef = doc(db, 'messages', msg.id);
            await updateDoc(msgRef, {
              readBy: arrayUnion(profile.uid)
            });
          } catch (error) {
            console.error('Error marking message as read:', error);
          }
        });
      }, 500);

      return () => clearTimeout(timer);
    }
  }, [isOpen, messages, profile.uid]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newMessage.trim()) return;

    try {
      await addDoc(collection(db, 'messages'), {
        senderId: profile.uid,
        senderName: profile.displayName,
        recipientId: recipientId,
        content: newMessage,
        type: 'text',
        createdAt: new Date().toISOString(),
        readBy: [profile.uid] // Sender has read it
      });
      setNewMessage('');
      setIsEmojiPickerOpen(false);
    } catch (error) {
      console.error('Error sending message:', error);
    }
  };

  const unreadCount = messages.filter(m => 
    m.senderId !== profile.uid && 
    (!m.readBy || !m.readBy.includes(profile.uid))
  ).length;

  const onEmojiClick = (emojiData: EmojiClickData) => {
    setNewMessage(prev => prev + emojiData.emoji);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setUploadProgress(0);

    // Size limit check
    const MAX_SIZE = 1000 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      alert(`파일 크기가 너무 큽니다. (최대 1GB 지원. 현재: ${(file.size / (1024 * 1024)).toFixed(1)}MB)`);
      setIsUploading(false);
      return;
    }

    const now = new Date();
    const dateFolder = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

    const abortController = new AbortController();
    uploadAbortControllerRef.current = abortController;
    try {
      const driveFile = await uploadFileToDrive(
        file, 
        '업무톡톡', 
        dateFolder, 
        (progress) => {
          setUploadProgress(progress);
        }, 
        abortController.signal
      );
        
      await addDoc(collection(db, 'messages'), {
        senderId: profile.uid,
        senderName: profile.displayName,
        recipientId: recipientId,
        content: `파일 전송: ${file.name}`,
        type: 'file',
        fileData: driveFile.webViewLink,
        driveFileId: driveFile.id,
        driveFolderId: driveFile.folderId,
        fileName: file.name,
        fileSize: file.size,
        createdAt: new Date().toISOString()
      });
      setIsUploading(false);
      setUploadProgress(0);
    } catch (error: any) {
      if (error.message === 'Upload cancelled') {
        return;
      }
      console.error('Error uploading file:', error);
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  const downloadFile = (msg: Message) => {
    if (!msg.fileData) return;
    if (msg.fileData.startsWith('http')) {
      window.open(msg.fileData, '_blank');
      return;
    }
    const link = document.createElement('a');
    link.href = msg.fileData;
    link.download = msg.fileName || 'download';
    link.click();
  };

  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteMessage = async (msgId: string) => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      // Check for drive file
      const msgDoc = await getDoc(doc(db, 'messages', msgId));
      if (msgDoc.exists()) {
        const msgData = msgDoc.data();
        if (msgData.driveFileId) {
          try {
            await deleteFileFromDrive(msgData.driveFileId);
            if (msgData.driveFolderId) {
              await deleteFolderFromDrive(msgData.driveFolderId);
            }
          } catch (driveErr) {
            console.error('Failed to delete from Drive/Folder:', driveErr);
          }
        }
      }
      await deleteDoc(doc(db, 'messages', msgId));
      setDeleteConfirmId(null);
    } catch (error) {
      console.error('Error deleting message:', error);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleEditMessage = async (msgId: string, newContent: string) => {
    try {
      await updateDoc(doc(db, 'messages', msgId), {
        content: newContent,
        updatedAt: new Date().toISOString()
      });
      setEditingMessageId(null);
    } catch (error) {
      console.error('Error editing message:', error);
    }
  };

  return (
    <div
      data-messenger-container="true"
      className={cn(
        "fixed bottom-6 right-6 z-[60] transition-opacity duration-150",
        isAnyModalOpen && "opacity-0 pointer-events-none hidden"
      )}
    >
      <AnimatePresence>
        {isOpen && (
          <motion.div 
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="absolute bottom-20 right-0 w-80 sm:w-96 h-[500px] bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl border border-neutral-100 dark:border-neutral-800 flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 bg-blue-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-white/20 rounded-xl">
                  <MessageSquare size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-sm">Messenger</h3>
                  <div className="relative">
                    <button 
                      onClick={() => setIsRecipientMenuOpen(!isRecipientMenuOpen)}
                      className="flex items-center gap-1 text-[10px] bg-white/10 px-2 py-0.5 rounded-full hover:bg-white/20 transition-colors"
                    >
                      받는 사람: {recipientId === 'all' ? '전체' : staff.find(s => s.uid === recipientId)?.displayName}
                      <ChevronDown size={10} />
                    </button>
                    
                    <AnimatePresence>
                      {isRecipientMenuOpen && (
                        <motion.div 
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className="absolute left-0 mt-1 w-40 bg-white dark:bg-neutral-800 rounded-xl shadow-xl border border-neutral-100 dark:border-neutral-700 py-1 z-10"
                        >
                          <button 
                            onClick={() => { setRecipientId('all'); setIsRecipientMenuOpen(false); }}
                            className="w-full px-3 py-2 text-left text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700 flex items-center gap-2"
                          >
                            <Users size={14} /> 전체
                          </button>
                          {staff.filter(s => s.uid !== profile.uid).map(s => (
                            <button 
                              key={s.uid}
                              onClick={() => { setRecipientId(s.uid); setIsRecipientMenuOpen(false); }}
                              className="w-full px-3 py-2 text-left text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-700 flex items-center gap-2"
                            >
                              <User size={14} /> {s.displayName}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
              <button onClick={() => setIsOpen(false)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                <X size={20} />
              </button>
            </div>

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 bg-neutral-50 dark:bg-neutral-950">
              {messages.map((msg) => {
                const isMe = msg.senderId === profile.uid;
                const senderProfile = staff.find(s => s.uid === msg.senderId);
                return (
                  <div key={msg.id} className={cn("flex gap-3", isMe ? "flex-row-reverse" : "flex-row")}>
                    {!isMe && (
                      <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 font-bold text-xs shrink-0 overflow-hidden mt-1">
                        {senderProfile?.photoURL ? (
                          <img src={senderProfile.photoURL || undefined} alt={msg.senderName} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                        ) : (
                          msg.senderName?.[0] || 'U'
                        )}
                      </div>
                    )}
                    <div className={cn("flex flex-col", isMe ? "items-end" : "items-start")}>
                      <div className="flex items-center gap-2 mb-1">
                        {!isMe && <span className="text-[10px] font-bold text-neutral-500">{msg.senderName}</span>}
                        <span className="text-[8px] text-neutral-400">{formatDateTime(msg.createdAt)}</span>
                      </div>
                      <div className={cn(
                        "max-w-[200px] p-3 rounded-2xl text-sm shadow-sm relative group/msg",
                        isMe 
                          ? "bg-blue-600 text-white rounded-tr-none" 
                          : "bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 rounded-tl-none border border-neutral-100 dark:border-neutral-700"
                      )}>
                      {editingMessageId === msg.id ? (
                        <div className="space-y-2">
                          <textarea
                            className="w-full bg-white/10 dark:bg-neutral-700 border-none rounded-lg p-2 text-sm focus:ring-1 focus:ring-white outline-none"
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            autoFocus
                          />
                          <div className="flex justify-end gap-2">
                            <button onClick={() => setEditingMessageId(null)} className="text-[10px] opacity-70">취소</button>
                            <button onClick={() => handleEditMessage(msg.id, editContent)} className="text-[10px] font-bold">저장</button>
                          </div>
                        </div>
                      ) : msg.type === 'file' ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center gap-2">
                            <FileText size={16} />
                            <span className="font-bold truncate max-w-[150px]">{msg.fileName}</span>
                          </div>
                          <button 
                            onClick={() => downloadFile(msg)}
                            className={cn(
                              "flex items-center justify-center gap-1 py-1 rounded-lg text-[10px] font-bold transition-colors",
                              isMe ? "bg-white/20 hover:bg-white/30 text-white" : "bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 hover:bg-blue-100"
                            )}
                          >
                            <Download size={12} /> 다운로드
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                          {msg.updatedAt && (
                            <p className={cn("text-[8px] opacity-60", isMe ? "text-white" : "text-neutral-500")}>
                              수정됨 ({formatDate(msg.updatedAt)})
                            </p>
                          )}
                        </div>
                      )}

                      {/* Admin/Owner Actions */}
                      <div className={cn(
                        "absolute top-0 opacity-0 group-hover/msg:opacity-100 transition-opacity flex gap-1",
                        isMe ? "right-full mr-2" : "left-full ml-2"
                      )}>
                        {isMe && !msg.isDeleted && msg.type === 'text' && (
                          <button 
                            onClick={() => { setEditingMessageId(msg.id); setEditContent(msg.content); }}
                            className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded text-neutral-400"
                          >
                            <Edit2 size={12} />
                          </button>
                        )}
                        {profile.role === 'admin' && !msg.isDeleted && (
                          <button 
                            onClick={() => setDeleteConfirmId(msg.id)}
                            className="p-1 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded text-rose-500"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                    
                    {isMe && (
                      <div className="text-[10px] text-blue-400 mt-1 flex items-center gap-2">
                        {msg.recipientId === 'all' ? (
                          <span className="flex items-center gap-1">
                            <Users size={10} />
                            {Math.max(0, staff.length - (msg.readBy?.length || 0))}
                          </span>
                        ) : (
                          msg.readBy?.includes(msg.recipientId) ? '읽음' : ''
                        )}
                      </div>
                    )}
                    
                    {msg.recipientId !== 'all' && !isMe && (
                      <span className="text-[8px] text-blue-400 mt-1 font-bold">
                        Private
                      </span>
                    )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Input */}
            <div className="p-4 bg-white dark:bg-neutral-900 border-t border-neutral-100 dark:border-neutral-800 relative">
              <AnimatePresence>
                {isEmojiPickerOpen && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 10 }}
                    className="absolute bottom-full right-0 mb-2 z-50"
                  >
                    <EmojiPicker 
                      onEmojiClick={onEmojiClick} 
                      width={300} 
                      height={400}
                      theme={document.documentElement.classList.contains('dark') ? Theme.DARK : Theme.LIGHT}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              <form onSubmit={handleSendMessage} className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <button 
                    type="button"
                    onClick={() => setIsEmojiPickerOpen(!isEmojiPickerOpen)}
                    className="p-2 text-neutral-400 hover:text-amber-500 transition-colors"
                  >
                    <Smile size={20} />
                  </button>
                  <button 
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2 text-neutral-400 hover:text-blue-500 transition-colors"
                  >
                    <Paperclip size={20} />
                  </button>
                  <input 
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    onChange={handleFileChange}
                  />
                  <input 
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="메시지를 입력하세요..."
                    className="flex-1 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl px-4 py-2 text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                  <button 
                    type="submit"
                    disabled={!newMessage.trim() || isUploading}
                    className="p-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Send size={20} />
                  </button>
                </div>
                {isUploading && (
                  <div className="space-y-1 mt-1 p-2 bg-blue-50/50 dark:bg-blue-900/10 rounded-lg">
                    <div className="flex justify-between text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                      <span className="flex items-center gap-1">
                        파일 업로드 중...
                        <button type="button" onClick={cancelUpload} className="text-neutral-400 hover:text-red-500 transition-colors ml-1" title="업로드 취소">
                          <X size={12} />
                        </button>
                      </span>
                      <span>{Math.round(uploadProgress)}%</span>
                    </div>
                    <div className="w-full h-1 bg-blue-100 dark:bg-blue-900/50 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-blue-500 transition-all duration-300 ease-out" 
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={!!deleteConfirmId}
        title="메시지 삭제"
        message="정말 이 메시지를 삭제하시겠습니까? 삭제된 내용은 복구할 수 없습니다."
        confirmText="삭제"
        onConfirm={() => deleteConfirmId && handleDeleteMessage(deleteConfirmId)}
        onCancel={() => setDeleteConfirmId(null)}
        type="danger"
        isLoading={isDeleting}
      />

      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "fixed bottom-6 right-6 w-14 h-14 bg-blue-600 text-white rounded-full shadow-2xl flex items-center justify-center hover:bg-blue-700 transition-all z-[60] relative [.ocr-modal-open_&]:hidden",
          isAnyModalOpen && "hidden pointer-events-none"
        )}
      >
        {isOpen ? <X size={24} /> : <MessageCircle size={24} />}
        {!isOpen && unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-white dark:border-neutral-950">
            {unreadCount}
          </span>
        )}
      </motion.button>
    </div>
  );
}
