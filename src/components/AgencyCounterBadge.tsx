import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/utils';

interface AgencyCounterBadgeProps {
  days?: string;
  hours?: string;
  note?: string;
  className?: string;
}

export default function AgencyCounterBadge({
  days,
  hours,
  note,
  className,
}: AgencyCounterBadgeProps) {
  const cleanDays = String(days || '').trim();
  const cleanHours = String(hours || '').trim();
  const cleanNote = String(note || '').trim();

  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  // Only show when agencyCounterDays is provided
  if (!cleanDays) return null;

  const label = cleanHours
    ? `대행 | ${cleanDays} | ${cleanHours}`
    : `대행 | ${cleanDays}`;

  const baseClassName = cn(
    'inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none whitespace-nowrap border shrink-0',
    'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/70',
    className
  );

  if (!cleanNote) {
    return <span className={baseClassName}>{label}</span>;
  }

  return (
    <span ref={wrapperRef} className="relative inline-flex items-center shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        title={cleanNote}
        aria-label={`${label} (${cleanNote})`}
        className={cn(
          baseClassName,
          'cursor-pointer hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors'
        )}
      >
        {label}
      </button>
      {isOpen && (
        <span
          role="tooltip"
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 bottom-full mb-1.5 z-50 px-2.5 py-1.5 rounded-lg bg-neutral-900 text-white dark:bg-neutral-800 dark:border dark:border-neutral-700 text-[11px] font-medium whitespace-nowrap shadow-lg"
        >
          {cleanNote}
        </span>
      )}
    </span>
  );
}
