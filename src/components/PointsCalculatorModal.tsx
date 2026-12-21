import React, { useEffect, useRef, useState } from 'react';
import { Calculator, ChevronDown, X } from 'lucide-react';
import { PointsCalculatorV2, UserProfile } from '../types';
import {
  PointsCalculatorMatch,
  calculatePoints,
  evaluateSwitchCondition,
} from '../utils/pointsEngine';
import { PointsAutoBuildResult } from '../utils/pointsAutoFill';
import PointsCalculator, { PointsCalculatorReloadPayload } from './PointsCalculator';
import { useAutoHideScrollbar } from '../hooks/useAutoHideScrollbar';

export interface PointsAutoSummary {
  totalScore: number;
  passThreshold: number | null;
  candidateCount: number;
  summaryText: string;
}

/**
 * Computes a concise live summary line for an auto-filled points calculation.
 * Never persists any score.
 */
export function buildPointsAutoSummary(
  calculator: PointsCalculatorV2,
  autoResult: PointsAutoBuildResult,
  switchOn: string[] = []
): PointsAutoSummary {
  const calcResult = calculatePoints(calculator, autoResult.selections, switchOn);
  const activeSwitchSet = new Set(switchOn);

  const totalRule = (calculator.rules || []).find(
    (r) =>
      r.kind === '총점이상' &&
      evaluateSwitchCondition(r.when, activeSwitchSet)
  );
  const passThreshold = totalRule ? totalRule.value : null;
  const candidateCount = autoResult.candidateItems.length;

  const parts: string[] = [];
  if (passThreshold !== null) {
    parts.push(`자동 계산 ${calcResult.totalScore}점 / 기준 ${passThreshold}점`);
  } else {
    parts.push(`자동 계산 ${calcResult.totalScore}점`);
  }
  if (candidateCount > 0) {
    parts.push(`확인 필요 ${candidateCount}개`);
  }

  return {
    totalScore: calcResult.totalScore,
    passThreshold,
    candidateCount,
    summaryText: parts.join(' · '),
  };
}

interface PointsCalculatorTriggerProps {
  matches: PointsCalculatorMatch[];
  variant: 'button' | 'icon';
  onSelect: (match: PointsCalculatorMatch) => void;
  summaryText?: string | null;
  className?: string;
}

/**
 * Contextual trigger button/icon for opening a matched points calculator.
 * - Hidden when matches.length === 0
 * - Directly opens when matches.length === 1
 * - Shows a compact dropdown menu when matches.length >= 2
 */
export const PointsCalculatorTrigger: React.FC<PointsCalculatorTriggerProps> = ({
  matches,
  variant,
  onSelect,
  summaryText,
  className = '',
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc, true);
    };
  }, [menuOpen]);

  if (!matches || matches.length === 0) return null;

  const single = matches.length === 1 ? matches[0] : null;

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (single) {
      onSelect(single);
    } else {
      setMenuOpen((prev) => !prev);
    }
  };

  return (
    <div ref={containerRef} className={`relative inline-flex flex-col items-end ${className}`}>
      {variant === 'button' ? (
        <>
          <button
            type="button"
            onClick={handleClick}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-blue-300 dark:border-blue-700 bg-blue-50/80 dark:bg-blue-950/35 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors shadow-xs cursor-pointer"
          >
            <Calculator size={14} className="shrink-0" />
            <span className="truncate max-w-[240px]">
              {single
                ? `점수제 계산기 · ${single.calculator.title}`
                : `점수제 계산기 (${matches.length}개)`}
            </span>
            {!single && (
              <ChevronDown
                size={13}
                className={`shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
              />
            )}
          </button>
          {summaryText && (
            <span className="mt-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              {summaryText}
            </span>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          title={single ? `${single.calculator.title} 열기` : '점수제 계산기 선택'}
          aria-label={single ? `${single.calculator.title} 열기` : '점수제 계산기 선택'}
          className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg border border-blue-200 dark:border-blue-800/70 bg-blue-50/80 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors cursor-pointer shrink-0"
        >
          <Calculator size={14} />
          {!single && <ChevronDown size={11} />}
        </button>
      )}

      {menuOpen && !single && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-1.5 z-[115] min-w-[240px] max-w-[320px] rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shadow-xl py-1 overflow-hidden"
        >
          <div className="px-3 py-1.5 text-[10px] font-bold text-neutral-400 border-b border-neutral-100 dark:border-neutral-800">
            계산기 선택
          </div>
          {matches.map((m) => (
            <button
              key={m.calculator.id}
              type="button"
              role="menuitem"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                onSelect(m);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-neutral-800 dark:text-neutral-100 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
            >
              <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-blue-600 text-white">
                {m.calculator.visaCode}
              </span>
              <span className="truncate">{m.calculator.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

interface PointsCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  calculator: PointsCalculatorV2 | null;
  initialSwitches?: string[];
  initialSelections?: Record<string, number>;
  autoInfo?: PointsAutoBuildResult;
  onReloadAuto?: () => PointsCalculatorReloadPayload | void;
  profile?: UserProfile;
}

export default function PointsCalculatorModal({
  isOpen,
  onClose,
  calculator,
  initialSwitches,
  initialSelections,
  autoInfo,
  onReloadAuto,
  profile,
}: PointsCalculatorModalProps) {
  const bodyScrollRef = useAutoHideScrollbar<HTMLDivElement>();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // If inner Info modal is open, let it close first
        if (document.querySelector('[data-points-info-modal="true"]')) {
          return;
        }
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !calculator) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="points-calculator-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-[130] flex items-center justify-center sm:p-4 bg-black/60 backdrop-blur-xs print:bg-white print:p-0"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full h-full sm:h-[92vh] sm:max-w-6xl bg-neutral-50 dark:bg-neutral-950 sm:rounded-2xl shadow-2xl border-0 sm:border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 shrink-0">
              <Calculator size={18} />
            </div>
            <div className="min-w-0">
              <h2
                id="points-calculator-modal-title"
                className="text-base sm:text-lg font-extrabold text-neutral-900 dark:text-white truncate"
              >
                {calculator.visaCode ? `${calculator.visaCode} 점수 계산기` : '점수제 계산기'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="점수제 계산기 닫기"
            className="p-2 rounded-xl text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div
          ref={bodyScrollRef}
          className="flex-1 overflow-y-auto auto-hide-scroll p-4 sm:p-6"
        >
          <PointsCalculator
            key={calculator.id}
            profile={profile}
            embedded
            calculatorId={calculator.id}
            initialSwitches={initialSwitches}
            initialSelections={initialSelections}
            autoInfo={autoInfo}
            onReloadAuto={onReloadAuto}
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  );
}
