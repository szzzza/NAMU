import React, { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, ClipboardList, X } from 'lucide-react';
import { cn } from '../lib/utils';
import {
  WorkField,
  WorkFieldId,
  WorkFieldTool,
  getWorkFieldShortLabel,
  workFieldToolsContainNav,
} from '../config/workFields';

export interface WorkFieldFloatingSubmenuProps {
  field: WorkField | null;
  isOpen: boolean;
  onClose: () => void;
  triggerElement: HTMLElement | null;
  activeNav: string;
  activeFieldId: WorkFieldId | null;
  canAccessTaskList: boolean;
  onSelectFieldTaskList: (field: WorkField) => void;
  onSelectNav: (navId: string) => void;
  canAccessTool?: (navId: string) => boolean;
}

const filterAccessibleTools = (
  tools: WorkFieldTool[],
  canAccessTool?: (navId: string) => boolean,
): WorkFieldTool[] => {
  if (!canAccessTool) return tools;
  return tools.reduce<WorkFieldTool[]>((acc, tool) => {
    if (tool.children && tool.children.length > 0) {
      const visibleChildren = filterAccessibleTools(tool.children, canAccessTool);
      if (visibleChildren.length > 0) {
        acc.push({ ...tool, children: visibleChildren });
      }
    } else if (canAccessTool(tool.navId)) {
      acc.push(tool);
    }
    return acc;
  }, []);
};

export default function WorkFieldFloatingSubmenu({
  field,
  isOpen,
  onClose,
  triggerElement,
  activeNav,
  activeFieldId,
  canAccessTaskList,
  onSelectFieldTaskList,
  onSelectNav,
  canAccessTool,
}: WorkFieldFloatingSubmenuProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const visibleTools = field ? filterAccessibleTools(field.tools, canAccessTool) : [];

  // Auto-open any tool accordion whose children contain activeNav
  useEffect(() => {
    if (!field) return;
    const nextOpen: Record<string, boolean> = {};
    for (const tool of field.tools) {
      if (tool.children && workFieldToolsContainNav(tool.children, activeNav)) {
        nextOpen[tool.navId] = true;
      }
    }
    if (Object.keys(nextOpen).length > 0) {
      setOpenGroups((prev) => ({ ...prev, ...nextOpen }));
    }
  }, [field, activeNav]);

  const estimatedHeight = (() => {
    const headerH = 56;
    const taskListRowH = canAccessTaskList ? 50 : 0;
    let toolsH = 0;
    for (const tool of visibleTools) {
      toolsH += 50;
      if (tool.children && openGroups[tool.navId]) {
        toolsH += tool.children.length * 44 + 12;
      }
    }
    return Math.max(110, headerH + taskListRowH + toolsH + 16);
  })();

  const updatePosition = () => {
    if (!triggerElement) return;
    const triggerRect = triggerElement.getBoundingClientRect();
    const panelWidth = 280;
    const gap = 8;
    const margin = 12;

    if (triggerRect.bottom < 0 || triggerRect.top > window.innerHeight) {
      onClose();
      return;
    }

    let left = triggerRect.right + gap;
    if (left + panelWidth > window.innerWidth - margin) {
      const flippedLeft = triggerRect.left - panelWidth - gap;
      if (flippedLeft >= margin) {
        left = flippedLeft;
      } else {
        left = Math.max(margin, window.innerWidth - panelWidth - margin);
      }
    }

    let top = triggerRect.top;
    if (top + estimatedHeight > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - estimatedHeight - margin);
    }

    setCoords({ top, left });
  };

  useLayoutEffect(() => {
    if (isOpen && triggerElement && field) {
      updatePosition();
    }
  }, [isOpen, triggerElement, field, openGroups, estimatedHeight]);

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

  if (!isOpen && typeof document === 'undefined') return null;

  const FieldIcon = field?.icon;
  const isFieldTaskListActive =
    !!field &&
    (activeNav === 'task-list' || activeNav === 'tasks') &&
    activeFieldId === field.id;

  return createPortal(
    <AnimatePresence>
      {isOpen && field && FieldIcon && (
        <motion.div
          key={field.id}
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
            zIndex: 9999,
          }}
          className={cn(
            'bg-white dark:bg-neutral-900',
            'border border-neutral-200/90 dark:border-neutral-800',
            'rounded-[14px]',
            'shadow-xl shadow-neutral-900/10 dark:shadow-black/50',
            'p-2 select-none overflow-hidden',
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-2.5 py-2 mb-1 border-b border-neutral-100 dark:border-neutral-800/80">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-lg bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                <FieldIcon size={14} />
              </div>
              <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200 tracking-tight truncate">
                {field.label}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-5 h-5 flex items-center justify-center rounded-md text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
            >
              <X size={13} />
            </button>
          </div>

          {/* Menu Items */}
          <div className="space-y-1">
            {/* First row: Field Task List */}
            {canAccessTaskList && (
              <button
                type="button"
                onClick={() => {
                  onSelectFieldTaskList(field);
                  onClose();
                }}
                className={cn(
                  'w-full h-[46px] px-3 rounded-xl flex items-center gap-3 transition-colors text-sm cursor-pointer',
                  isFieldTaskListActive
                    ? 'bg-blue-50 dark:bg-blue-900/25 text-neutral-900 dark:text-white font-bold'
                    : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-white',
                )}
              >
                <ClipboardList
                  size={18}
                  className={cn(
                    'shrink-0',
                    isFieldTaskListActive
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-neutral-400 dark:text-neutral-500',
                  )}
                />
                <span className="truncate flex-1 text-left">
                  {getWorkFieldShortLabel(field)} 업무목록
                </span>
              </button>
            )}

            {/* Field-specific Tools */}
            {visibleTools.map((tool) => {
              const ToolIcon = tool.icon;

              if (tool.children && tool.children.length > 0) {
                const isGroupActive = workFieldToolsContainNav(tool.children, activeNav);
                const isGroupOpen = !!openGroups[tool.navId];

                return (
                  <div key={tool.navId} className="rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenGroups((prev) => ({
                          ...prev,
                          [tool.navId]: !prev[tool.navId],
                        }))
                      }
                      className={cn(
                        'w-full h-[46px] px-3 rounded-xl flex items-center justify-between transition-colors text-sm cursor-pointer',
                        isGroupActive
                          ? 'bg-blue-50/70 dark:bg-blue-950/40 text-neutral-900 dark:text-white font-bold'
                          : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-white',
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <ToolIcon
                          size={18}
                          className={cn(
                            'shrink-0',
                            isGroupActive
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-neutral-400 dark:text-neutral-500',
                          )}
                        />
                        <span className="truncate">{tool.label}</span>
                      </div>
                      <ChevronDown
                        size={15}
                        className={cn(
                          'text-neutral-400 transition-transform duration-200 shrink-0',
                          isGroupOpen && 'rotate-180 text-blue-500',
                        )}
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {isGroupOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.15 }}
                          className="overflow-hidden pl-5 pr-1 py-1 space-y-1 bg-neutral-50/60 dark:bg-neutral-950/40 rounded-b-xl"
                        >
                          {tool.children.map((child) => {
                            const ChildIcon = child.icon;
                            const isChildActive = activeNav === child.navId;
                            return (
                              <button
                                key={child.navId}
                                type="button"
                                onClick={() => {
                                  onSelectNav(child.navId);
                                  onClose();
                                }}
                                className={cn(
                                  'w-full h-[40px] px-3 rounded-lg flex items-center gap-2.5 transition-colors text-xs cursor-pointer',
                                  isChildActive
                                    ? 'bg-blue-100/70 dark:bg-blue-900/40 text-neutral-900 dark:text-white font-bold'
                                    : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100',
                                )}
                              >
                                <ChildIcon
                                  size={15}
                                  className={cn(
                                    'shrink-0',
                                    isChildActive
                                      ? 'text-blue-600 dark:text-blue-400'
                                      : 'text-neutral-400',
                                  )}
                                />
                                <span className="truncate">{child.label}</span>
                              </button>
                            );
                          })}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              }

              const isToolActive = activeNav === tool.navId;
              return (
                <button
                  key={tool.navId}
                  type="button"
                  onClick={() => {
                    onSelectNav(tool.navId);
                    onClose();
                  }}
                  className={cn(
                    'w-full h-[46px] px-3 rounded-xl flex items-center gap-3 transition-colors text-sm cursor-pointer',
                    isToolActive
                      ? 'bg-blue-50 dark:bg-blue-900/25 text-neutral-900 dark:text-white font-bold'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-white',
                  )}
                >
                  <ToolIcon
                    size={18}
                    className={cn(
                      'shrink-0',
                      isToolActive
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-neutral-400 dark:text-neutral-500',
                    )}
                  />
                  <span className="truncate flex-1 text-left">{tool.label}</span>
                </button>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
