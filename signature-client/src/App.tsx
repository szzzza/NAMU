import React, { useState, useEffect, useRef, useCallback } from 'react';
import { RotateCcw, Check, AlertCircle, Clock, Loader2 } from 'lucide-react';

interface TokenInfo {
  status: 'PENDING' | 'COMPLETED' | 'EXPIRED' | 'NOT_FOUND';
  customerName: string;
  expiresAt?: number;
}

function extractTokenFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const { pathname, search, hash, href } = window.location;

    // 1. Query params (?token=..., ?t=..., ?s=..., ?signToken=...)
    if (search) {
      const params = new URLSearchParams(search);
      const token =
        params.get('s') ||
        params.get('t') ||
        params.get('token') ||
        params.get('signToken') ||
        params.get('signatureToken') ||
        params.get('rawToken');
      if (token && token.trim().length >= 8) {
        return decodeURIComponent(token.trim());
      }
    }

    // 2. Path segments (/s/:token, /sign/:token)
    if (pathname) {
      const parts = pathname.split('/').filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const seg = parts[i].toLowerCase();
        if ((seg === 's' || seg === 'sign' || seg === 'signature') && parts[i + 1]) {
          const raw = parts[i + 1].split('?')[0].split('#')[0];
          if (raw && raw.trim().length >= 8) {
            return decodeURIComponent(raw.trim());
          }
        }
      }
    }

    // 3. Hash segments (#/s/:token, #s/:token)
    if (hash) {
      const cleanHash = hash.replace(/^#\/?/, '');
      if (cleanHash.includes('?')) {
        const hashQuery = cleanHash.split('?')[1];
        const hashParams = new URLSearchParams(hashQuery);
        const token =
          hashParams.get('s') ||
          hashParams.get('t') ||
          hashParams.get('token') ||
          hashParams.get('signToken');
        if (token && token.trim().length >= 8) {
          return decodeURIComponent(token.trim());
        }
      }
      const hashParts = cleanHash.split('?')[0].split('/').filter(Boolean);
      for (let i = 0; i < hashParts.length; i++) {
        const seg = hashParts[i].toLowerCase();
        if ((seg === 's' || seg === 'sign' || seg === 'signature') && hashParts[i + 1]) {
          const raw = hashParts[i + 1];
          if (raw && raw.trim().length >= 8) {
            return decodeURIComponent(raw.trim());
          }
        }
      }
    }

    // 4. Regex fallback on entire href
    const match = href.match(/(?:sign|signature|s)[/=]([a-zA-Z0-9_-]{16,})/i);
    if (match && match[1]) {
      return decodeURIComponent(match[1]);
    }
  } catch (e) {
    console.warn('[extractTokenFromLocation] error:', e);
  }
  return null;
}

function getBackendApiUrl(path: string): string {
  const customBase = (
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_NAMU_API_BASE_URL) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
    'https://mp-namu.vercel.app'
  ).trim().replace(/\/+$/, '');

  return `${customBase}${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function App() {
  const [token] = useState<string | null>(() => extractTokenFromLocation());
  const [tokenInfo, setTokenInfo] = useState<TokenInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isJustSaved, setIsJustSaved] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastMidRef = useRef<{ x: number; y: number } | null>(null);

  // 1. Fetch Token Info from NAMU backend
  const fetchTokenInfo = useCallback(async () => {
    if (!token || token.trim().length < 8) {
      setTokenInfo({ status: 'NOT_FOUND', customerName: '' });
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const url = getBackendApiUrl(`/api/drive-action?action=GET_SIGNATURE_TOKEN&token=${encodeURIComponent(token)}`);
      const res = await fetch(url);
      if (!res.ok) {
        if (res.status === 404 || res.status === 403 || res.status === 410) {
          setTokenInfo({ status: 'NOT_FOUND', customerName: '' });
          setLoading(false);
          return;
        }
        throw new Error('서명 요청 정보를 불러오지 못했습니다.');
      }
      const data = await res.json();
      setTokenInfo(data);
    } catch (e: any) {
      console.error('Failed to get signature token:', e);
      setErrorMsg(e.message || '네트워크 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchTokenInfo();
  }, [fetchTokenInfo]);

  // 2. High-DPI Canvas Setup with responsive dimensions
  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = Math.max(window.devicePixelRatio || 2, 2);

    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#09090b';
    ctx.lineWidth = 3.5;
  }, []);

  useEffect(() => {
    if (!loading && tokenInfo?.status === 'PENDING' && !isJustSaved) {
      const timer = setTimeout(setupCanvas, 100);
      window.addEventListener('resize', setupCanvas);
      return () => {
        clearTimeout(timer);
        window.removeEventListener('resize', setupCanvas);
      };
    }
  }, [loading, tokenInfo?.status, isJustSaved, setupCanvas]);

  // 3. Pointer Events for all input types: Finger, S Pen, Apple Pencil, Mouse
  const getCoordinatesFromEvent = (evt: { clientX: number; clientY: number }) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: evt.clientX - rect.left,
      y: evt.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}

    const { x, y } = getCoordinatesFromEvent(e);
    isDrawingRef.current = true;
    lastPointRef.current = { x, y };
    lastMidRef.current = { x, y };

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.arc(x, y, 1.75, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
    }
    setHasDrawn(true);
    setValidationError(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !lastPointRef.current) return;
    e.preventDefault();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Use coalesced events to capture all intermediate hardware sample points (up to 120Hz/240Hz)
    const events = (e.nativeEvent as any).getCoalescedEvents
      ? (e.nativeEvent as any).getCoalescedEvents()
      : [e];

    for (const evt of events) {
      const pt = getCoordinatesFromEvent(evt);
      if (!lastPointRef.current || !lastMidRef.current) {
        lastPointRef.current = pt;
        lastMidRef.current = pt;
        continue;
      }

      const midX = (lastPointRef.current.x + pt.x) / 2;
      const midY = (lastPointRef.current.y + pt.y) / 2;

      ctx.beginPath();
      ctx.moveTo(lastMidRef.current.x, lastMidRef.current.y);
      ctx.quadraticCurveTo(lastPointRef.current.x, lastPointRef.current.y, midX, midY);
      ctx.stroke();

      lastPointRef.current = pt;
      lastMidRef.current = { x: midX, y: midY };
    }

    setHasDrawn(true);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (canvas && lastPointRef.current && lastMidRef.current) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.beginPath();
        ctx.moveTo(lastMidRef.current.x, lastMidRef.current.y);
        ctx.lineTo(lastPointRef.current.x, lastPointRef.current.y);
        ctx.stroke();
      }
    }
    isDrawingRef.current = false;
    lastPointRef.current = null;
    lastMidRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  // 4. Reset Canvas (다시 입력)
  const handleReset = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    isDrawingRef.current = false;
    lastPointRef.current = null;
    lastMidRef.current = null;
    setHasDrawn(false);
    setValidationError(null);
  };

  // 5. Trim Empty Margins and generate high quality transparent PNG
  const getTrimmedPngBase64 = (): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const width = canvas.width;
    const height = canvas.height;
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;

    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let hasInk = false;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = data[(y * width + x) * 4 + 3];
        if (alpha > 15) {
          hasInk = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (!hasInk || maxX < minX || maxY < minY) {
      return null;
    }

    const padding = 24;
    const contentW = maxX - minX;
    const contentH = maxY - minY;
    const trimmedWidth = contentW + padding * 2;
    const trimmedHeight = contentH + padding * 2;

    const trimmedCanvas = document.createElement('canvas');
    trimmedCanvas.width = trimmedWidth;
    trimmedCanvas.height = trimmedHeight;
    const trimmedCtx = trimmedCanvas.getContext('2d');
    if (!trimmedCtx) return null;

    trimmedCtx.clearRect(0, 0, trimmedWidth, trimmedHeight);
    trimmedCtx.drawImage(
      canvas,
      minX,
      minY,
      contentW,
      contentH,
      padding,
      padding,
      contentW,
      contentH
    );

    return trimmedCanvas.toDataURL('image/png');
  };

  // 6. Submit Signature (저장)
  const handleSave = async () => {
    setValidationError(null);

    if (!hasDrawn) {
      setValidationError('서명을 입력해주세요.');
      return;
    }

    const pngBase64 = getTrimmedPngBase64();
    if (!pngBase64) {
      setValidationError('서명을 입력해주세요.');
      return;
    }

    setIsSubmitting(true);
    try {
      const submitUrl = getBackendApiUrl('/api/drive-action');
      const res = await fetch(submitUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SUBMIT_SIGNATURE',
          token,
          pngBase64,
          consent: true,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || '전자서명 저장에 실패했습니다.');
      }

      setIsJustSaved(true);
    } catch (err: any) {
      console.error('Failed to submit signature:', err);
      setValidationError(err.message || '서명 저장 중 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 flex flex-col items-center justify-between p-4 sm:p-6 md:p-8 select-none font-sans antialiased">
      {/* 1. Loading State */}
      {loading && (
        <div className="my-auto flex flex-col items-center gap-3 text-neutral-500 py-20">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
          <p className="text-sm font-medium">전자서명 요청을 확인하는 중입니다...</p>
        </div>
      )}

      {/* 2. Error / Network Issue */}
      {errorMsg && !loading && (
        <div className="my-auto max-w-sm w-full bg-white rounded-2xl p-6 border border-neutral-200 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
            <AlertCircle size={24} />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-neutral-900">서명 요청을 불러올 수 없습니다</h2>
            <p className="text-xs text-neutral-500">{errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={fetchTokenInfo}
            className="w-full py-2.5 bg-neutral-900 text-white rounded-xl text-xs font-bold active:scale-[0.98] transition-transform"
          >
            다시 시도
          </button>
        </div>
      )}

      {/* 3. Not Found or Invalid Token */}
      {tokenInfo?.status === 'NOT_FOUND' && !loading && (
        <div className="my-auto max-w-sm w-full bg-white rounded-2xl p-6 border border-neutral-200 shadow-sm text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-neutral-100 text-neutral-400 mx-auto flex items-center justify-center">
            <AlertCircle size={24} />
          </div>
          <h2 className="text-base font-bold text-neutral-900">유효하지 않은 전자서명 요청입니다</h2>
          <p className="text-xs text-neutral-500 leading-relaxed">
            링크가 올바른지 확인하시거나 담당자에게 새 서명 요청을 요청해 주세요.
          </p>
        </div>
      )}

      {/* 4. Expired Token */}
      {tokenInfo?.status === 'EXPIRED' && !loading && (
        <div className="my-auto max-w-sm w-full bg-white rounded-2xl p-6 border border-neutral-200 shadow-sm text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 mx-auto flex items-center justify-center">
            <Clock size={24} />
          </div>
          <h2 className="text-base font-bold text-neutral-900">전자서명 요청 시간이 만료되었습니다</h2>
          <p className="text-xs text-neutral-500 leading-relaxed">
            보안을 위해 15분 후 요청이 자동 만료되었습니다.<br />담당자에게 새로운 서명 링크를 요청해 주세요.
          </p>
        </div>
      )}

      {/* 5. Already Completed Token (Re-access) */}
      {tokenInfo?.status === 'COMPLETED' && !isJustSaved && !loading && (
        <div className="my-auto max-w-sm w-full bg-white rounded-2xl p-6 border border-neutral-200 shadow-sm text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 mx-auto flex items-center justify-center">
            <Check size={24} className="stroke-[3]" />
          </div>
          <h2 className="text-base font-bold text-neutral-900">이미 완료된 전자서명 요청입니다</h2>
          <p className="text-xs text-neutral-500 leading-relaxed">
            해당 요청의 전자서명이 이미 정상적으로 등록되었습니다.<br />이 창을 닫아주세요.
          </p>
        </div>
      )}

      {/* 6. Success Screen Immediately After Saving */}
      {isJustSaved && (
        <div className="my-auto max-w-sm w-full bg-white rounded-3xl p-8 border border-neutral-200/80 shadow-md text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center">
            <Check size={36} className="stroke-[3]" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-neutral-900">
              ✓ 전자서명이 저장되었습니다.
            </h2>
            <p className="text-sm font-medium text-neutral-500">
              이 창을 닫아주세요.
            </p>
          </div>
        </div>
      )}

      {/* 7. Active Signature Screen (PENDING) - Ultra Clean & Minimal */}
      {tokenInfo?.status === 'PENDING' && !isJustSaved && !loading && (
        <div className="w-full max-w-lg mx-auto flex flex-col flex-1 justify-between gap-4 py-2 sm:py-4">
          {/* Header & Customer Name */}
          <div className="space-y-3">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-neutral-900">
              전자서명
            </h1>
            
            <div className="bg-white rounded-2xl p-4 border border-neutral-200/90 shadow-2xs">
              <span className="text-xs font-semibold text-neutral-400 block mb-0.5">고객명</span>
              <span className="text-lg sm:text-xl font-bold text-neutral-900 tracking-tight">
                {tokenInfo.customerName}
              </span>
            </div>
          </div>

          {/* Large Signature Pad */}
          <div className="flex-1 flex flex-col min-h-[280px] sm:min-h-[340px] md:min-h-[400px]">
            <div
              ref={containerRef}
              className="relative flex-1 w-full bg-white rounded-2xl border-2 border-neutral-300 focus-within:border-blue-500 overflow-hidden shadow-2xs flex items-center justify-center touch-none"
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-full cursor-crosshair touch-none"
                style={{ touchAction: 'none' }}
              />

              {!hasDrawn && (
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center text-neutral-300">
                  <span className="text-sm sm:text-base font-medium">이곳에 서명해 주세요</span>
                </div>
              )}
            </div>

            {/* Validation Error */}
            {validationError && (
              <p className="text-xs font-semibold text-rose-600 mt-2 px-1">
                {validationError}
              </p>
            )}
          </div>

          {/* Action Buttons (하단 오른쪽 [다시 입력] [저장]) */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleReset}
              disabled={!hasDrawn || isSubmitting}
              className="px-4 py-3 sm:py-3.5 bg-white hover:bg-neutral-100 active:bg-neutral-200 text-neutral-700 font-bold text-sm sm:text-base rounded-xl border border-neutral-300 transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
            >
              <RotateCcw size={16} />
              <span>다시 입력</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSubmitting}
              className="px-6 sm:px-8 py-3 sm:py-3.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-sm sm:text-base rounded-xl shadow-md shadow-blue-500/20 transition-all flex items-center gap-2 disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>저장 중...</span>
                </>
              ) : (
                <span>저장</span>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
