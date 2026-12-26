import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useDragControls } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../lib/utils';
import {
  WorkField,
  WorkFieldTool,
  TaskListFieldSelection,
  getFirstWorkFieldToolNavId,
  workFieldToolsContainNav,
} from '../config/workFields';
import type { UserProfile } from '../types';

export interface MobileMenuNavSubItem {
  id: string;
  label: string;
  icon: LucideIcon;
  subItems?: { id: string; label: string; icon: LucideIcon }[];
  workFields?: WorkField[];
}

export interface MobileMenuNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  subItems?: MobileMenuNavSubItem[];
}

interface MobileMenuSheetProps {
  isOpen: boolean;
  onClose: () => void;
  companyName: string;
  navItems: MobileMenuNavItem[];
  activeNav: string;
  taskListField: TaskListFieldSelection;
  visibleMenuWorkFields: WorkField[];
  canAccessTaskList: boolean;
  canAccessTool: (navId: string) => boolean;
  onSelectNav: (navId: string, options?: { field?: WorkField['id'] | null }) => void;
  onOpenProfile: () => void;
  onRequestLogout: () => void;
  profile: UserProfile | null;
}

type SheetView = 'root' | 'work-fields' | 'admin-settings';

interface MenuGroup {
  id: string;
  title: string;
  items: MobileMenuNavSubItem[];
}

function flattenWorkFieldTools(tools: WorkFieldTool[]): WorkFieldTool[] {
  const result: WorkFieldTool[] = [];
  for (const tool of tools) {
    if (tool.children && tool.children.length > 0) {
      result.push(...flattenWorkFieldTools(tool.children));
    } else {
      result.push(tool);
    }
  }
  return result;
}

export default function MobileMenuSheet({
  isOpen,
  onClose,
  companyName,
  navItems,
  activeNav,
  taskListField,
  visibleMenuWorkFields,
  canAccessTaskList,
  canAccessTool,
  onSelectNav,
  onOpenProfile,
  onRequestLogout,
  profile,
}: MobileMenuSheetProps) {
  const [view, setView] = useState<SheetView>('root');
  const dragControls = useDragControls();
  const historyPushedRef = useRef(false);
  const closingViaBackRef = useRef(false);
  const closingViaActionRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Reset sub-view when sheet closes
  useEffect(() => {
    if (!isOpen) {
      setView('root');
    }
  }, [isOpen]);

  // Phone back-button (popstate) integration
  useEffect(() => {
    if (!isOpen) {
      // If parent closed the sheet (e.g., tapping a bottom-bar tab), clean up our pushed state safely
      if (historyPushedRef.current && !closingViaBackRef.current && !closingViaActionRef.current) {
        historyPushedRef.current = false;
        try {
          if (window.history.state && window.history.state.mobileMenuSheet) {
            window.history.replaceState(null, '', window.location.href);
          }
        } catch {
          // ignore history errors in restricted iframes
        }
      }
      closingViaBackRef.current = false;
      closingViaActionRef.current = false;
      return;
    }

    closingViaBackRef.current = false;
    closingViaActionRef.current = false;

    if (!historyPushedRef.current) {
      try {
        window.history.pushState({ mobileMenuSheet: true }, '');
        historyPushedRef.current = true;
      } catch {
        historyPushedRef.current = false;
      }
    }

    const handlePopState = () => {
      if (historyPushedRef.current) {
        historyPushedRef.current = false;
        closingViaBackRef.current = true;
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen]);

  // Cleanup pushed history flag on unmount
  useEffect(() => {
    return () => {
      historyPushedRef.current = false;
    };
  }, []);

  // Dismiss triggered by X button, backdrop tap, or drag-down gesture
  const handleDismiss = () => {
    if (historyPushedRef.current) {
      historyPushedRef.current = false;
      closingViaBackRef.current = true;
      try {
        if (window.history.state && window.history.state.mobileMenuSheet) {
          window.history.back();
          onClose();
          return;
        }
      } catch {
        // fallback to direct close
      }
    }
    onClose();
  };

  // Close triggered by selecting a menu item or footer action (keeps navigation clean)
  const handleCloseForAction = (action: () => void) => {
    if (historyPushedRef.current) {
      historyPushedRef.current = false;
      closingViaActionRef.current = true;
      try {
        if (window.history.state && window.history.state.mobileMenuSheet) {
          window.history.replaceState(null, '', window.location.href);
        }
      } catch {
        // ignore history errors
      }
    }
    onClose();
    action();
  };

  // Build 4 groups strictly from authorized navItems
  const tasksGroup = navItems.find((item) => item.id === 'tasks');
  const customersGroup = navItems.find((item) => item.id === 'customers');
  const promotionGroup = navItems.find((item) => item.id === 'promotion');
  const financeGroup = navItems.find((item) => item.id === 'finance');
  const settingsGroup = navItems.find((item) => item.id === 'settings');

  const adminSettingsItem = settingsGroup?.subItems?.find(
    (sub) => sub.id === 'admin-settings'
  );
  const adminSubItems = adminSettingsItem?.subItems || [];

  const groups: MenuGroup[] = [
    {
      id: 'group-tasks',
      title: '업무관리',
      items: tasksGroup?.subItems || [],
    },
    {
      id: 'group-customers-promotion',
      title: '고객·홍보',
      items: [
        ...(customersGroup?.subItems || []),
        ...(promotionGroup?.subItems || []),
      ],
    },
    {
      id: 'group-finance',
      title: '재무관리',
      items: financeGroup?.subItems || [],
    },
    {
      id: 'group-settings',
      title: '설정',
      items: settingsGroup?.subItems || [],
    },
  ].filter((group) => group.items.length > 0);

  const isWorkFieldActive = (field: WorkField) =>
    (activeNav === 'task-list' && taskListField === field.id) ||
    workFieldToolsContainNav(field.tools, activeNav);

  const isAnyWorkFieldActive = visibleMenuWorkFields.some(isWorkFieldActive);

  const isSubItemActive = (sub: MobileMenuNavSubItem): boolean => {
    if (sub.id === 'work-fields') {
      return isAnyWorkFieldActive;
    }
    if (sub.id === 'admin-settings') {
      return (
        activeNav === 'admin-settings' ||
        activeNav.startsWith('admin-settings-')
      );
    }
    if (sub.id === 'task-list') {
      return (
        activeNav === 'task-list' &&
        (taskListField === null || taskListField === 'recruitment')
      );
    }
    if (sub.id === 'customer-list') {
      return activeNav === 'customer-list' || activeNav === 'customers';
    }
    return activeNav === sub.id;
  };

  const handleTileClick = (sub: MobileMenuNavSubItem) => {
    if (sub.id === 'work-fields') {
      setView('work-fields');
      return;
    }
    if (sub.id === 'admin-settings') {
      setView('admin-settings');
      return;
    }
    if (sub.id === 'task-list') {
      handleCloseForAction(() => onSelectNav('task-list', { field: null }));
      return;
    }
    handleCloseForAction(() => onSelectNav(sub.id));
  };

  const trimmedCompanyName = companyName?.trim() || '메뉴';
  const sheetTitle =
    view === 'work-fields'
      ? '업무분야'
      : view === 'admin-settings'
        ? '관리자 설정'
        : trimmedCompanyName;

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop (stops above the bottom bar so the bottom bar stays visible & tappable) */}
          <motion.div
            key="mobile-menu-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={handleDismiss}
            aria-hidden="true"
            className="fixed inset-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] bg-black/40 backdrop-blur-[1px] z-40 sm:hidden"
          />

          {/* Bottom Sheet */}
          <motion.div
            key="mobile-menu-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={sheetTitle}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 360, mass: 0.9 }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.65 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 70 || info.velocity.y > 400) {
                handleDismiss();
              }
            }}
            className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 sm:hidden max-h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom))] bg-white dark:bg-neutral-900 rounded-t-3xl border-t border-neutral-200 dark:border-neutral-800 shadow-[0_-12px_36px_rgba(0,0,0,0.16)] flex flex-col overflow-hidden"
          >
            {/* Drag Handle + Header */}
            <div
              onPointerDown={(e) => dragControls.start(e)}
              className="shrink-0 touch-none select-none cursor-grab active:cursor-grabbing border-b border-neutral-100 dark:border-neutral-800"
            >
              <div className="pt-2.5 pb-1 flex justify-center">
                <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700" />
              </div>
              <div className="flex items-center justify-between px-4 pb-3 pt-1 gap-2 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {view !== 'root' && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => setView('root')}
                      className="inline-flex items-center gap-0.5 pl-1 pr-2.5 py-1.5 -ml-1 rounded-xl text-sm font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:bg-neutral-200/70 dark:active:bg-neutral-700/70 transition-colors cursor-pointer shrink-0"
                    >
                      <ChevronLeft size={18} />
                      <span>뒤로</span>
                    </button>
                  )}
                  <h2
                    title={sheetTitle}
                    className="text-base font-bold text-neutral-900 dark:text-white truncate min-w-0 flex-1"
                  >
                    {sheetTitle}
                  </h2>
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={handleDismiss}
                  aria-label="메뉴 닫기"
                  className="p-2 -mr-1 rounded-full text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:bg-neutral-200/70 dark:active:bg-neutral-700/70 transition-colors cursor-pointer shrink-0"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-4">
              {view === 'root' && (
                <div className="space-y-5 min-w-0">
                  {groups.map((group) => (
                    <section key={group.id} className="space-y-2.5 min-w-0">
                      <h3 className="text-xs font-bold text-neutral-500 dark:text-neutral-400 px-1 truncate">
                        {group.title}
                      </h3>
                      <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] gap-1.5 w-full min-w-0">
                        {group.items.map((sub) => {
                          const Icon = sub.icon;
                          const isActive = isSubItemActive(sub);
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => handleTileClick(sub)}
                              aria-current={isActive ? 'page' : undefined}
                              className={cn(
                                'w-full min-w-0 overflow-hidden flex flex-col items-center justify-start gap-1.5 px-1 py-2.5 rounded-2xl transition-colors cursor-pointer',
                                isActive
                                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-bold'
                                  : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:bg-neutral-200/60 dark:active:bg-neutral-700/60'
                              )}
                            >
                              <div
                                className={cn(
                                  'w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-colors',
                                  isActive
                                    ? 'bg-blue-600 text-white shadow-xs'
                                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                                )}
                              >
                                <Icon size={20} strokeWidth={isActive ? 2.2 : 1.9} />
                              </div>
                              <span className="w-full text-[11px] leading-tight text-center break-keep [overflow-wrap:anywhere] line-clamp-2">
                                {sub.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))}

                  {/* Profile & Logout Footer Row */}
                  <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCloseForAction(onOpenProfile)}
                      className="flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/70 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center text-blue-600 dark:text-blue-400 text-xs font-bold shrink-0 overflow-hidden">
                        {profile?.photoURL ? (
                          <img
                            src={profile.photoURL}
                            alt={profile.displayName || '프로필'}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          profile?.displayName?.[0] || 'U'
                        )}
                      </div>
                      <span className="text-sm font-semibold text-neutral-800 dark:text-neutral-100 truncate">
                        {profile?.displayName || '프로필 설정'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCloseForAction(onRequestLogout)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-medium text-neutral-600 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-800/70 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer shrink-0"
                    >
                      <LogOut size={16} />
                      <span>로그아웃</span>
                    </button>
                  </div>
                </div>
              )}

              {view === 'work-fields' && (
                <div className="space-y-2.5">
                  {visibleMenuWorkFields.map((field) => {
                    const FieldIcon = field.icon;
                    const accessibleTools = flattenWorkFieldTools(field.tools).filter(
                      (tool) => canAccessTool(tool.navId)
                    );
                    const isTaskListSelected =
                      activeNav === 'task-list' && taskListField === field.id;
                    const isFieldHighlighted = isWorkFieldActive(field);

                    return (
                      <div
                        key={field.id}
                        className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/40 overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (canAccessTaskList) {
                              handleCloseForAction(() =>
                                onSelectNav('task-list', { field: field.id })
                              );
                            } else {
                              const firstToolNav = getFirstWorkFieldToolNavId(field.tools);
                              if (firstToolNav && canAccessTool(firstToolNav)) {
                                handleCloseForAction(() => onSelectNav(firstToolNav));
                              }
                            }
                          }}
                          className={cn(
                            'w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors cursor-pointer',
                            isTaskListSelected
                              ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-bold'
                              : isFieldHighlighted
                                ? 'text-blue-600 dark:text-blue-400 font-bold hover:bg-neutral-100 dark:hover:bg-neutral-800'
                                : 'text-neutral-900 dark:text-neutral-100 font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800'
                          )}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={cn(
                                'w-9 h-9 rounded-xl flex items-center justify-center shrink-0',
                                isFieldHighlighted
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700'
                              )}
                            >
                              <FieldIcon size={18} />
                            </div>
                            <span className="text-sm truncate">{field.label}</span>
                          </div>
                          <ChevronRight size={16} className="shrink-0 opacity-50" />
                        </button>

                        {accessibleTools.length > 0 && (
                          <div className="border-t border-neutral-200/80 dark:border-neutral-700/70 bg-white dark:bg-neutral-900 divide-y divide-neutral-100 dark:divide-neutral-800/80">
                            {accessibleTools.map((tool) => {
                              const ToolIcon = tool.icon;
                              const isToolActive = activeNav === tool.navId;
                              return (
                                <button
                                  key={tool.navId}
                                  type="button"
                                  onClick={() =>
                                    handleCloseForAction(() => onSelectNav(tool.navId))
                                  }
                                  className={cn(
                                    'w-full flex items-center justify-between gap-3 pl-14 pr-4 py-3 text-left text-sm transition-colors cursor-pointer',
                                    isToolActive
                                      ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-bold'
                                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                                  )}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <ToolIcon size={16} className="shrink-0" />
                                    <span className="truncate">{tool.label}</span>
                                  </div>
                                  <ChevronRight size={14} className="shrink-0 opacity-40" />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {view === 'admin-settings' && (
                <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] gap-1.5 w-full min-w-0">
                  {adminSubItems.map((sub) => {
                    const Icon = sub.icon;
                    const isActive = activeNav === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => handleCloseForAction(() => onSelectNav(sub.id))}
                        aria-current={isActive ? 'page' : undefined}
                        className={cn(
                          'w-full min-w-0 overflow-hidden flex flex-col items-center justify-start gap-1.5 px-1 py-2.5 rounded-2xl transition-colors cursor-pointer',
                          isActive
                            ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-bold'
                            : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:bg-neutral-200/60 dark:active:bg-neutral-700/60'
                        )}
                      >
                        <div
                          className={cn(
                            'w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 transition-colors',
                            isActive
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                          )}
                        >
                          <Icon size={20} strokeWidth={isActive ? 2.2 : 1.9} />
                        </div>
                        <span className="w-full text-[11px] leading-tight text-center break-keep [overflow-wrap:anywhere] line-clamp-2">
                          {sub.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
