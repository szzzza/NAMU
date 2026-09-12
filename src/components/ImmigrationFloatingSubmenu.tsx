import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  FileText,
  Calculator,
  UserPlus,
  Briefcase,
  Users,
  ChevronDown,
  Globe,
  X
} from 'lucide-react';
import { cn } from '../lib/utils';

export interface ImmigrationFloatingSubmenuProps {
  isOpen: boolean;
  onClose: () => void;
  triggerElement: HTMLElement | null;
  activeNav: string;
  onSelectNav: (navId: string) => void;
}

export default function ImmigrationFloatingSubmenu({
  isOpen,
  onClose,
  triggerElement,
  activeNav,
  onSelectNav
}: ImmigrationFloatingSubmenuProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [isJobsOpen, setIsJobsOpen] = useState(
    activeNav === 'immigration-tasks-jobs' || activeNav === 'immigration-tasks-foreigners'
  );

  // Position calculation
  const updatePosition = () => {
    if (!triggerElement) return;
    const triggerRect = triggerElement.getBoundingClientRect();
    const panelWidth = 280;
    const gap = 8;
    const margin = 12;

    // Check if trigger is off-screen (e.g. scrolled past viewport)
    if (triggerRect.bottom < 0 || triggerRect.top > window.innerHeight) {
      onClose();
      return;
    }

    // Calculate X coordinate
    let left = triggerRect.right + gap;
    if (left + panelWidth > window.innerWidth - margin) {
      // Flip to left if not enough space on right
      const flippedLeft = triggerRect.left - panelWidth - gap;
      if (flippedLeft >= margin) {
        left = flippedLeft;
      } else {
        left = Math.max(margin, window.innerWidth - panelWidth - margin);
      }
    }

    // Calculate Y coordinate
    let top = triggerRect.top;
    const estimatedHeight = isJobsOpen ? 280 : 200;
    if (top + estimatedHeight > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - estimatedHeight - margin);
    }

    setCoords({ top, left });
  };

  useLayoutEffect(() => {
    if (isOpen && triggerElement) {
      updatePosition();
    }
  }, [isOpen, triggerElement, isJobsOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleScrollOrResize = () => {
      updatePosition();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    const handlePointerDownOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        triggerElement &&
        !triggerElement.contains(target)
      ) {
        onClose();
      }
    };

    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('touchstart', handlePointerDownOutside);

    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('touchstart', handlePointerDownOutside);
    };
  }, [isOpen, triggerElement, onClose]);

  // Keep jobs submenu open if active item is inside it
  useEffect(() => {
    if (activeNav === 'immigration-tasks-jobs' || activeNav === 'immigration-tasks-foreigners') {
      setIsJobsOpen(true);
    }
  }, [activeNav]);

  if (!isOpen && typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={panelRef}
          initial={{ opacity: 0, scale: 0.95, y: -2 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: -2 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          style={{
            position: 'fixed',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            width: '280px',
            zIndex: 9999
          }}
          className={cn(
            "bg-white dark:bg-neutral-900",
            "border border-neutral-200/90 dark:border-neutral-800",
            "rounded-[14px]",
            "shadow-xl shadow-neutral-900/10 dark:shadow-black/50",
            "p-2 select-none overflow-hidden"
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-2.5 py-2 mb-1 border-b border-neutral-100 dark:border-neutral-800/80">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center text-blue-600 dark:text-blue-400">
                <Globe size={14} />
              </div>
              <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200 tracking-tight">
                출입국 업무
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-5 h-5 flex items-center justify-center rounded-md text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
            >
              <X size={13} />
            </button>
          </div>

          {/* Menu Items */}
          <div className="space-y-1">
            {/* 1. 요건 및 제출서류 */}
            <button
              type="button"
              onClick={() => {
                onSelectNav('immigration-tasks-requirements');
                onClose();
              }}
              className={cn(
                "w-full h-[46px] px-3 rounded-xl flex items-center gap-3 transition-colors text-sm cursor-pointer",
                activeNav === 'immigration-tasks-requirements'
                  ? "bg-blue-50 dark:bg-blue-900/25 text-blue-600 dark:text-blue-400 font-semibold"
                  : "text-neutral-700 dark:text-neutral-300 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 hover:text-blue-600 dark:hover:text-blue-400"
              )}
            >
              <FileText
                size={18}
                className={cn(
                  "shrink-0",
                  activeNav === 'immigration-tasks-requirements'
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-neutral-400 dark:text-neutral-500"
                )}
              />
              <span className="truncate flex-1 text-left">요건 및 제출서류</span>
            </button>

            {/* 2. 점수제 계산기 */}
            <button
              type="button"
              onClick={() => {
                onSelectNav('immigration-tasks-points-calculator');
                onClose();
              }}
              className={cn(
                "w-full h-[46px] px-3 rounded-xl flex items-center gap-3 transition-colors text-sm cursor-pointer",
                activeNav === 'immigration-tasks-points-calculator'
                  ? "bg-blue-50 dark:bg-blue-900/25 text-blue-600 dark:text-blue-400 font-semibold"
                  : "text-neutral-700 dark:text-neutral-300 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 hover:text-blue-600 dark:hover:text-blue-400"
              )}
            >
              <Calculator
                size={18}
                className={cn(
                  "shrink-0",
                  activeNav === 'immigration-tasks-points-calculator'
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-neutral-400 dark:text-neutral-500"
                )}
              />
              <span className="truncate flex-1 text-left">점수제 계산기</span>
            </button>

            {/* 3. 구인구직 (Category Accordion) */}
            <div className="rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setIsJobsOpen(!isJobsOpen)}
                className={cn(
                  "w-full h-[46px] px-3 rounded-xl flex items-center justify-between transition-colors text-sm cursor-pointer",
                  activeNav === 'immigration-tasks-jobs' || activeNav === 'immigration-tasks-foreigners'
                    ? "bg-blue-50/70 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-semibold"
                    : "text-neutral-700 dark:text-neutral-300 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 hover:text-blue-600 dark:hover:text-blue-400"
                )}
              >
                <div className="flex items-center gap-3">
                  <UserPlus
                    size={18}
                    className={cn(
                      "shrink-0",
                      activeNav === 'immigration-tasks-jobs' || activeNav === 'immigration-tasks-foreigners'
                        ? "text-blue-600 dark:text-blue-400"
                        : "text-neutral-400 dark:text-neutral-500"
                    )}
                  />
                  <span>구인구직</span>
                </div>
                <ChevronDown
                  size={15}
                  className={cn(
                    "text-neutral-400 transition-transform duration-200",
                    isJobsOpen && "rotate-180 text-blue-500"
                  )}
                />
              </button>

              <AnimatePresence initial={false}>
                {isJobsOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="overflow-hidden pl-5 pr-1 py-1 space-y-1 bg-neutral-50/60 dark:bg-neutral-950/40 rounded-b-xl"
                  >
                    {/* 채용정보 */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectNav('immigration-tasks-jobs');
                        onClose();
                      }}
                      className={cn(
                        "w-full h-[40px] px-3 rounded-lg flex items-center gap-2.5 transition-colors text-xs cursor-pointer",
                        activeNav === 'immigration-tasks-jobs'
                          ? "bg-blue-100/70 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-bold"
                          : "text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100"
                      )}
                    >
                      <Briefcase
                        size={15}
                        className={cn(
                          activeNav === 'immigration-tasks-jobs'
                            ? "text-blue-600 dark:text-blue-400"
                            : "text-neutral-400"
                        )}
                      />
                      <span>채용정보</span>
                    </button>

                    {/* 구직 외국인 */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectNav('immigration-tasks-foreigners');
                        onClose();
                      }}
                      className={cn(
                        "w-full h-[40px] px-3 rounded-lg flex items-center gap-2.5 transition-colors text-xs cursor-pointer",
                        activeNav === 'immigration-tasks-foreigners'
                          ? "bg-blue-100/70 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-bold"
                          : "text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100"
                      )}
                    >
                      <Users
                        size={15}
                        className={cn(
                          activeNav === 'immigration-tasks-foreigners'
                            ? "text-blue-600 dark:text-blue-400"
                            : "text-neutral-400"
                        )}
                      />
                      <span>구직 외국인</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
