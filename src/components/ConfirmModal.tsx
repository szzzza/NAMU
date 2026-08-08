import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
  type?: 'danger' | 'warning' | 'info';
  isAlert?: boolean;
  isLoading?: boolean;
}

export default function ConfirmModal({
  isOpen,
  title,
  message,
  confirmText = '확인',
  cancelText = '취소',
  onConfirm,
  onCancel,
  type = 'warning',
  isAlert = false,
  isLoading = false
}: ConfirmModalProps) {
  if (!isOpen) return null;

  const colors = {
    danger: 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-100',
    warning: 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-100',
    info: 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-100'
  };

  const icons = {
    danger: <AlertCircle className="text-rose-500" size={24} />,
    warning: <AlertCircle className="text-amber-500" size={24} />,
    info: <CheckCircle2 className="text-blue-500" size={24} />
  };

  const getLoadingText = (text: string) => {
    if (text === '저장') return '저장 중...';
    if (text === '삭제') return '삭제 중...';
    return `${text} 중...`;
  };

  return (
    <AnimatePresence mode="wait">
      <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.9, opacity: 0 }}
          className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
        >
          <div className="p-8">
            <div className="flex items-start gap-4 mb-4">
              <div className="p-3 bg-neutral-50 dark:bg-neutral-800 rounded-2xl">
                {icons[type]}
              </div>
              <div>
                <h3 className="text-lg font-bold dark:text-white">{title}</h3>
                <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">{message}</p>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              {!isAlert && (
                <button
                  onClick={onCancel}
                  disabled={isLoading}
                  className="flex-1 py-3 rounded-xl font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {cancelText}
                </button>
              )}
              <button
                onClick={onConfirm}
                disabled={isLoading}
                className={`flex-1 py-3 rounded-xl font-bold transition-colors shadow-lg dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed ${colors[type]}`}
              >
                {isLoading ? getLoadingText(confirmText) : confirmText}
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
