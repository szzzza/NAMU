import React, { useState, useEffect, useRef, useCallback } from 'react';
import QRCode from 'qrcode';
import { motion, AnimatePresence } from 'motion/react';
import { X, Copy, Check, QrCode, Clock, CheckCircle2, ShieldCheck, RefreshCw, Eye, AlertCircle } from 'lucide-react';
import { doc, onSnapshot, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { getDriveFileStreamUrl } from '../services/googleApiService';
import { getPublicSignatureUrl } from '../services/pdfSignatureService';
import { Customer, CustomerActiveSignature } from '../types';
import { fetchAuthenticatedApi } from '../utils/apiAuthClient';
import { AuthDriveImage } from './common/AuthDriveImage';

interface CustomerSignatureModalProps {
  customer: Customer;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (activeSignature: CustomerActiveSignature) => void;
}

export const CustomerSignatureModal: React.FC<CustomerSignatureModalProps> = ({
  customer,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [token, setToken] = useState<string | null>(null);
  const [tokenDocId, setTokenDocId] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remainingTime, setRemainingTime] = useState<string>('15:00');
  const [status, setStatus] = useState<'LOADING' | 'PENDING' | 'COMPLETED' | 'EXPIRED' | 'ERROR'>('LOADING');
  const [completedSignature, setCompletedSignature] = useState<{
    fileId: string;
    version: number;
    fileName?: string;
  } | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Active watch tracking to prevent duplicates and ensure thorough cleanup
  const activeListeningTokenRef = useRef<string | null>(null);
  const unsubListenerRef = useRef<(() => void) | null>(null);
  const fallbackPollTimerRef = useRef<NodeJS.Timeout | null>(null);
  const currentTokenDocIdRef = useRef<string | null>(null);

  // Keep ref in sync
  useEffect(() => {
    currentTokenDocIdRef.current = tokenDocId || token;
  }, [tokenDocId, token]);

  // 5, 6. Complete cleanup helper for listener and polling timer
  const cleanupAllWatches = useCallback(() => {
    if (unsubListenerRef.current) {
      try {
        unsubListenerRef.current();
      } catch (e) {
        console.warn('[CustomerSignatureModal] Unsubscribe warning:', e);
      }
      unsubListenerRef.current = null;
    }
    if (fallbackPollTimerRef.current) {
      clearInterval(fallbackPollTimerRef.current);
      fallbackPollTimerRef.current = null;
    }
    activeListeningTokenRef.current = null;
  }, []);

  // One-time Token Document Cleanup (Deletes only the specific single tokenDocId)
  const deleteTokenDocSafe = useCallback(async (docId?: string | null) => {
    const targetId = docId || currentTokenDocIdRef.current;
    if (!targetId) return;
    try {
      await deleteDoc(doc(db, 'signature_tokens', targetId));
    } catch (e) {
      console.warn('[CustomerSignatureModal] Token doc cleanup warning (non-fatal):', e);
    }
  }, []);

  // Completion handler: clean up immediately, propagate, and remove one-time token doc
  const handleSignatureCompleted = useCallback((
    data: { fileId: string; version: number; fileName?: string },
    completedTokenDocId?: string
  ) => {
    cleanupAllWatches();
    setCompletedSignature(data);
    setStatus('COMPLETED');
    onSuccess({
      fileId: data.fileId,
      fileName: data.fileName || `전자서명_v${data.version}.png`,
      version: data.version,
      capturedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      consentAt: new Date().toISOString(),
      consentVersion: 'v1.0',
    });

    // Clean up one-time token document from Firestore after confirming completion
    const docToDelete = completedTokenDocId || currentTokenDocIdRef.current;
    if (docToDelete) {
      deleteTokenDocSafe(docToDelete);
    }
  }, [cleanupAllWatches, onSuccess, deleteTokenDocSafe]);

  // Expiration handler: clean up watches and remove expired token doc
  const handleTokenExpired = useCallback((expiredTokenDocId?: string) => {
    cleanupAllWatches();
    setStatus('EXPIRED');
    const docToDelete = expiredTokenDocId || currentTokenDocIdRef.current;
    if (docToDelete) {
      deleteTokenDocSafe(docToDelete);
    }
  }, [cleanupAllWatches, deleteTokenDocSafe]);

  // Cancel Request explicitly by staff: deletes token doc and closes modal
  const handleCancelRequest = async () => {
    cleanupAllWatches();
    if (currentTokenDocIdRef.current) {
      await deleteTokenDocSafe(currentTokenDocIdRef.current);
    }
    onClose();
  };

  // 1. Generate Token on Modal Open
  const generateToken = async () => {
    cleanupAllWatches();

    setStatus('LOADING');
    setErrorCode(null);
    setErrorMessage('');
    setCompletedSignature(null);
    try {
      const res = await fetchAuthenticatedApi('/api/drive-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_SIGNATURE_TOKEN',
          customerId: customer.id,
          customerName: customer.name,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        const code = data.errorCode || 'UNKNOWN_ERROR';
        const msg = data.message || data.error || '서명 요청 토큰을 생성하지 못했습니다.';
        setErrorCode(code);
        setErrorMessage(msg);
        setStatus('ERROR');
        return;
      }

      setToken(data.token);
      setTokenDocId(data.tokenDocId || data.token);
      setExpiresAt(data.expiresAt);
      setStatus('PENDING');
    } catch (err: any) {
      console.error('Failed to create signature token:', err);
      setErrorCode('NETWORK_OR_SERVER_ERROR');
      setErrorMessage(err.message || '서명 요청 토큰을 생성하지 못했습니다.');
      setStatus('ERROR');
    }
  };

  useEffect(() => {
    if (isOpen) {
      generateToken();
    } else {
      cleanupAllWatches();
      // NOTE: Do NOT delete token document on modal close.
      // The customer remains able to sign on mobile within the 15-minute validity window.
      setToken(null);
      setTokenDocId(null);
      setExpiresAt(null);
      setStatus('LOADING');
      setCompletedSignature(null);
    }
    return () => {
      cleanupAllWatches();
    };
  }, [isOpen, customer.id, cleanupAllWatches]);

  // Mobile URL
  const mobileUrl = token ? getPublicSignatureUrl(token) : '';

  // 2. Render QR Code onto Canvas
  useEffect(() => {
    if (status === 'PENDING' && token && canvasRef.current && mobileUrl) {
      QRCode.toCanvas(
        canvasRef.current,
        mobileUrl,
        {
          width: 220,
          margin: 1.5,
          color: {
            dark: '#0f172a',
            light: '#ffffff',
          },
        },
        (error) => {
          if (error) console.error('Error generating QR code:', error);
        }
      );
    }
  }, [status, token, mobileUrl]);

  // 3. Countdown timer
  useEffect(() => {
    if (!expiresAt || status !== 'PENDING') return;

    const interval = setInterval(() => {
      const diff = Math.max(0, expiresAt - Date.now());
      if (diff <= 0) {
        handleTokenExpired(currentTokenDocIdRef.current || undefined);
        clearInterval(interval);
      } else {
        const minutes = Math.floor(diff / 60000);
        const seconds = Math.floor((diff % 60000) / 1000);
        setRemainingTime(`${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [expiresAt, status, handleTokenExpired]);

  // 4. Real-time Completion Check
  // Rule 1: 단건 onSnapshot 하나만 기본 사용
  // Rule 2: 정상 listener 연결 중 polling 절대 금지
  // Rule 3: listener 실패 시에만 fallback polling 허용
  // Rule 4: fallback polling 주기 12초 (10~15초 범위)
  // Rule 5: COMPLETED / EXPIRED 감지 즉시 전체 watch cleanup 및 단건 token doc 삭제
  // Rule 6: unmount / 모달 닫기 시 즉시 cleanup
  // Rule 7: 동일 token에 중복 listener 생성 방지
  useEffect(() => {
    const targetDocId = tokenDocId || token;
    if (!targetDocId || status !== 'PENDING' || !isOpen) {
      cleanupAllWatches();
      return;
    }

    // Rule 7: 동일 token 중복 listener 방지
    if (activeListeningTokenRef.current === targetDocId) {
      return;
    }

    cleanupAllWatches();
    activeListeningTokenRef.current = targetDocId;

    // Fallback polling: ONLY triggered if listener setup or execution fails
    const startFallbackPolling = () => {
      if (fallbackPollTimerRef.current) return;
      console.warn('[CustomerSignatureModal] onSnapshot unavailable. Fallback polling activated (12s interval)');

      fallbackPollTimerRef.current = setInterval(async () => {
        if (!token) return;
        try {
          const res = await fetch(`/api/drive-action?action=GET_SIGNATURE_TOKEN&token=${encodeURIComponent(token)}`);
          if (res.ok) {
            const data = await res.json();
            if (data.status === 'COMPLETED' && data.fileId) {
              handleSignatureCompleted({
                fileId: data.fileId,
                version: data.version || 1,
                fileName: data.fileName,
              }, targetDocId);
            } else if (data.status === 'EXPIRED') {
              handleTokenExpired(targetDocId);
            }
          }
        } catch (e) {
          console.warn('[CustomerSignatureModal] Fallback polling error:', e);
        }
      }, 12000); // 12초 제한
    };

    // Primary: 단건 onSnapshot 리스너 (정상 동작 시 polling은 절대 시작되지 않음)
    try {
      const tokenDocRef = doc(db, 'signature_tokens', targetDocId);
      unsubListenerRef.current = onSnapshot(
        tokenDocRef,
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          if (data.status === 'COMPLETED' && data.fileId) {
            handleSignatureCompleted({
              fileId: data.fileId,
              version: data.version || 1,
              fileName: data.fileName,
            }, targetDocId);
          } else if (data.status === 'EXPIRED') {
            handleTokenExpired(targetDocId);
          }
        },
        (err) => {
          console.warn('[CustomerSignatureModal] Firestore snapshot error, starting fallback polling:', err);
          if (unsubListenerRef.current) {
            try { unsubListenerRef.current(); } catch {}
            unsubListenerRef.current = null;
          }
          startFallbackPolling();
        }
      );
    } catch (e) {
      console.warn('[CustomerSignatureModal] Failed to attach doc listener, falling back to polling:', e);
      startFallbackPolling();
    }

    return () => {
      cleanupAllWatches();
    };
  }, [token, tokenDocId, status, isOpen, cleanupAllWatches, handleSignatureCompleted, handleTokenExpired]);

  const handleCopyLink = () => {
    if (!mobileUrl) return;
    navigator.clipboard.writeText(mobileUrl).then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    });
  };

  const handleCompleteDone = () => {
    cleanupAllWatches();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
      >
        {/* Header */}
        <div className="p-5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <QrCode size={18} />
            </div>
            <div>
              <h3 className="font-bold text-neutral-900 dark:text-white text-base">
                전자서명 요청
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                고객: <span className="font-semibold text-neutral-800 dark:text-neutral-200">{customer.name}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {status === 'LOADING' && (
            <div className="py-12 text-center space-y-3">
              <RefreshCw size={28} className="animate-spin text-blue-600 dark:text-blue-400 mx-auto" />
              <p className="text-sm font-medium text-neutral-600 dark:text-neutral-300">
                일회용 서명 요청 생성 중...
              </p>
            </div>
          )}

          {status === 'ERROR' && (
            <div className="py-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center">
                <AlertCircle size={24} />
              </div>
              <div className="space-y-2 px-2">
                <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                  토큰 생성 실패
                </p>
                {errorCode && (
                  <div>
                    <span className="inline-block px-2.5 py-1 rounded-md bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 font-mono text-xs font-bold border border-rose-200 dark:border-rose-800">
                      [{errorCode}]
                    </span>
                  </div>
                )}
                <p className="text-xs text-neutral-600 dark:text-neutral-400 max-w-sm mx-auto break-words leading-relaxed font-mono">
                  {errorMessage}
                </p>
              </div>
              <button
                type="button"
                onClick={generateToken}
                className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition-colors cursor-pointer shadow-xs"
              >
                다시 시도
              </button>
            </div>
          )}

          {status === 'EXPIRED' && (
            <div className="py-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 mx-auto flex items-center justify-center">
                <Clock size={24} />
              </div>
              <div>
                <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200">서명 요청 시간이 만료되었습니다</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">보안을 위해 15분 후 요청이 자동 종료되었습니다.</p>
              </div>
              <button
                type="button"
                onClick={generateToken}
                className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 transition-colors"
              >
                새 서명 요청 만들기
              </button>
            </div>
          )}

          {status === 'PENDING' && (
            <div className="space-y-5 text-center">
              {/* QR Code Container */}
              <div className="flex flex-col items-center">
                <div className="p-3 bg-white rounded-2xl shadow-md border border-neutral-100 flex items-center justify-center">
                  <canvas ref={canvasRef} className="block" />
                </div>
                <div className="flex items-center gap-1.5 mt-2.5 text-xs text-neutral-500 dark:text-neutral-400 font-medium">
                  <Clock size={13} className="text-amber-500" />
                  <span>유효시간:</span>
                  <span className="font-bold text-amber-600 dark:text-amber-400 tabular-nums">{remainingTime}</span>
                </div>
              </div>

              {/* Status Badge */}
              <div className="py-2 px-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/40 flex items-center justify-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-600"></span>
                </span>
                <span className="text-xs font-bold text-blue-700 dark:text-blue-300">
                  서명 대기 중 • 태블릿 / 휴대폰으로 QR을 스캔하세요
                </span>
              </div>

              {/* Link Copy Box */}
              <div className="p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-xl border border-neutral-200 dark:border-neutral-700 flex items-center justify-between gap-2 text-left">
                <span className="text-xs text-neutral-600 dark:text-neutral-300 font-mono truncate flex-1 select-all">
                  {mobileUrl}
                </span>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="px-2.5 py-1.5 bg-white dark:bg-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-600 text-neutral-700 dark:text-neutral-200 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors shrink-0 shadow-2xs cursor-pointer"
                >
                  {isCopied ? (
                    <>
                      <Check size={12} className="text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">복사됨</span>
                    </>
                  ) : (
                    <>
                      <Copy size={12} />
                      <span>링크 복사</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-neutral-400">
                <ShieldCheck size={13} className="text-emerald-500" />
                <span>기기 간 동일 네트워크 연결이 필요 없습니다 (원격 서명 가능)</span>
              </div>

              {/* Action Buttons: Cancel vs Close */}
              <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={handleCancelRequest}
                  className="text-xs font-semibold text-rose-500 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300 py-1 px-2 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                >
                  서명 요청 취소
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white py-1.5 px-3 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-lg transition-colors cursor-pointer"
                >
                  창 닫기 (서명 대기 유지)
                </button>
              </div>
            </div>
          )}

          {status === 'COMPLETED' && completedSignature && (
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="py-4 text-center space-y-4"
            >
              <div className="w-14 h-14 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center shadow-lg shadow-emerald-500/10">
                <CheckCircle2 size={32} />
              </div>

              <div>
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  전자서명이 등록되었습니다!
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  버전: <span className="font-bold text-blue-600 dark:text-blue-400">v{completedSignature.version}</span> • Google Drive 공통서류에 안전하게 보관되었습니다.
                </p>
              </div>

              {/* Signature Preview */}
              <div className="p-4 bg-neutral-100 dark:bg-neutral-800 rounded-2xl border border-neutral-200 dark:border-neutral-700 flex items-center justify-center min-h-[120px] bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:12px_12px] dark:bg-[radial-gradient(#374151_1px,transparent_1px)]">
                <AuthDriveImage
                  src={getDriveFileStreamUrl(completedSignature.fileId, false)}
                  alt="등록된 전자서명"
                  className="max-h-24 max-w-full object-contain filter drop-shadow-xs"
                />
              </div>

              <button
                type="button"
                onClick={handleCompleteDone}
                className="w-full py-3 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 transition-colors shadow-lg shadow-emerald-600/20 cursor-pointer"
              >
                확인 및 적용
              </button>
            </motion.div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
