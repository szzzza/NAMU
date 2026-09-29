import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, User, Save, LogOut, Phone, Camera, Trash2, Building2, CreditCard } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { updateProfile } from 'firebase/auth';
import { db, auth } from '../firebase';
import { UserProfile } from '../types';
import { formatPhoneNumber } from '../lib/utils';
import Toast from './Toast';

interface ProfileSettingsProps {
  profile: UserProfile;
  onClose: () => void;
  onLogout: () => void;
  onUpdateProfile?: (updated: Partial<UserProfile>) => void;
}

export default function ProfileSettings({ profile, onClose, onLogout, onUpdateProfile }: ProfileSettingsProps) {
  const [displayName, setDisplayName] = useState(profile.displayName || '');
  const [contact, setContact] = useState(profile.contact || '');
  const [bankName, setBankName] = useState(profile.bankName || '');
  const [accountNumber, setAccountNumber] = useState(profile.accountNumber || '');
  const [photoURL, setPhotoURL] = useState(profile.photoURL || '');
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const resizeImage = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          const maxSize = 256;
          
          if (width > height) {
            if (width > maxSize) {
              height *= maxSize / width;
              width = maxSize;
            }
          } else {
            if (height > maxSize) {
              width *= maxSize / height;
              height = maxSize;
            }
          }
          
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
             ctx.drawImage(img, 0, 0, width, height);
             // Use jpeg for universal compatibility and high compression
             resolve(canvas.toDataURL('image/jpeg', 0.85));
          } else {
             reject(new Error('Canvas context not available'));
          }
        };
        img.onerror = () => reject(new Error('이미지 처리 실패'));
        if (e.target?.result) {
          img.src = e.target.result as string;
        }
      };
      reader.onerror = () => reject(new Error('파일 읽기 실패'));
      reader.readAsDataURL(file);
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const base64Url = await resizeImage(file);
      setPhotoURL(base64Url);
      setToast({ message: '사진이 선택되었습니다. [저장] 버튼을 눌러 확정해 주세요.', type: 'success' });
    } catch (error: any) {
      console.error('Error processing avatar:', error);
      setToast({ message: `사진 처리 실패: ${error.message}`, type: 'error' });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      // 1. Update Firestore user document
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName,
        contact,
        bankName,
        accountNumber,
        photoURL
      });

      // 2. Update Firebase Auth currentUser profile if logged in
      if (auth.currentUser) {
        try {
          await updateProfile(auth.currentUser, {
            displayName,
            photoURL
          });
        } catch (authErr) {
          console.warn('Firebase Auth updateProfile failed (non-critical):', authErr);
        }
      }

      // 3. Update parent React state and localStorage cache
      if (onUpdateProfile) {
        onUpdateProfile({ displayName, contact, bankName, accountNumber, photoURL });
      }

      setToast({ message: '프로필이 성공적으로 저장되었습니다.', type: 'success' });
      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (error: any) {
      console.error('Error updating profile:', error);
      setToast({ message: `프로필 저장 중 오류가 발생했습니다: ${error?.message || ''}`, type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <motion.div 
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
          <h3 className="text-xl font-bold dark:text-white">프로필 설정</h3>
          <button onClick={onClose} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400">
            <X size={20} />
          </button>
        </div>
        
        <form onSubmit={handleSave} className="p-6 space-y-6 overflow-y-auto">
          <div className="flex flex-col items-center gap-4 mb-2">
            <div className="relative group">
              <div className="w-24 h-24 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 text-3xl font-bold overflow-hidden border-4 border-white dark:border-neutral-800 shadow-lg">
                {photoURL ? (
                  <img src={photoURL} alt="Profile" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  displayName[0] || 'U'
                )}
              </div>
              <div className="absolute -bottom-1 -right-1 flex gap-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 bg-blue-600 text-white rounded-full shadow-lg hover:bg-blue-700 transition-colors"
                  title="사진 변경"
                >
                  <Camera size={14} />
                </button>
                {photoURL && (
                  <button
                    type="button"
                    onClick={() => setPhotoURL('')}
                    className="p-2 bg-rose-600 text-white rounded-full shadow-lg hover:bg-rose-700 transition-colors"
                    title="사진 삭제"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handlePhotoUpload}
                accept="image/*"
                className="hidden"
              />
            </div>
            <div className="text-center">
              <p className="font-bold dark:text-white">{profile.email}</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">이름</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={18} />
                <input 
                  type="text" 
                  className="w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">연락처</label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={18} />
                <input 
                  type="text" 
                  className="w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  value={contact}
                  onChange={(e) => setContact(formatPhoneNumber(e.target.value))}
                  placeholder="010-0000-0000"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">은행명</label>
              <div className="relative">
                <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={18} />
                <input 
                  type="text" 
                  list="profile-bank-options"
                  className="w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="예: 신한은행, 국민은행"
                />
                <datalist id="profile-bank-options">
                  <option value="신한은행" />
                  <option value="KB국민은행" />
                  <option value="우리은행" />
                  <option value="하나은행" />
                  <option value="NH농협은행" />
                  <option value="IBK기업은행" />
                  <option value="카카오뱅크" />
                  <option value="토스뱅크" />
                  <option value="케이뱅크" />
                  <option value="SC제일은행" />
                  <option value="씨티은행" />
                  <option value="우체국" />
                  <option value="새마을금고" />
                  <option value="신협" />
                  <option value="수협은행" />
                  <option value="부산은행" />
                  <option value="대구은행" />
                  <option value="광주은행" />
                  <option value="경남은행" />
                  <option value="전북은행" />
                  <option value="제주은행" />
                </datalist>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">계좌번호</label>
              <div className="relative">
                <CreditCard className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={18} />
                <input 
                  type="text" 
                  className="w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder="예: 110-123-456789"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 space-y-3">
            <button 
              type="submit"
              disabled={isSaving}
              className="w-full bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Save size={20} />
              {isSaving ? '저장 중...' : '저장'}
            </button>
            
            <button 
              type="button"
              onClick={onLogout}
              className="w-full bg-rose-50 dark:bg-rose-900/10 text-rose-600 dark:text-rose-400 font-bold py-4 rounded-2xl hover:bg-rose-100 dark:hover:bg-rose-900/20 transition-colors flex items-center justify-center gap-2"
            >
              <LogOut size={20} />
              로그아웃
            </button>
          </div>
        </form>
      </motion.div>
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
