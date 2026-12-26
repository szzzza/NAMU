import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Save, ChevronDown, ChevronRight, RotateCcw, Shield } from 'lucide-react';
import {
  ActionOverrideValue,
  MenuActionOverride,
  MenuActionPermission,
  PermissionAction,
  PermissionScope,
  ScopeOverrideValue,
  UserPermissionOverridesMap,
  UserProfile,
  UserRole,
} from '../../types';
import {
  MENU_PERMISSION_TREE,
  PERMISSION_ACTIONS,
  PERMISSION_ACTION_LABELS,
  RolePermissionSettings,
  getDefaultMenuActionsForRole,
  getMenuCapabilities,
  setMenuActionInDraft,
  setMenuScopeInDraft,
  setOverrideActionInDraft,
  setOverrideScopeInDraft,
} from '../../utils/menuPermissionUtils';
import { cn } from '../../lib/utils';

type ModalTab = 'manager' | 'employee' | 'overrides';

interface PermissionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAdminEditor: boolean;
  selectedRole: 'admin' | 'manager' | 'employee';
  onSelectRole: (role: 'admin' | 'manager' | 'employee') => void;
  roleSettingsFormData: RolePermissionSettings;
  onChangeRoleSettingsFormData: (next: RolePermissionSettings) => void;
  onSaveRoleSettings: () => Promise<void> | void;
  rolePermissions: Record<UserRole, RolePermissionSettings>;
  staffList: UserProfile[];
  userOverridesMap: UserPermissionOverridesMap;
  onSaveUserOverrides: (
    uid: string,
    actions: Record<string, MenuActionOverride>
  ) => Promise<void> | void;
}

const DASHBOARD_CARDS = [
  { id: 'totalCustomers', label: '전체 고객' },
  { id: 'monthlyCustomers', label: '월간 고객' },
  { id: 'activeTasks', label: '진행 중 업무' },
  { id: 'completedTasks', label: '월간 완료 업무' },
  { id: 'revenue', label: '월간 총 수임료' },
  { id: 'expectedSalary', label: '예상 급여액' },
] as const;

const TASK_SCOPED_KEYS = new Set([
  'task-list',
  'immigration-tasks',
  'task-transfer',
  'task-processing-log',
]);

const CUSTOMER_SCOPED_KEYS = new Set(['customer-list', 'consultation-log']);

export default function PermissionSettingsModal({
  isOpen,
  onClose,
  isAdminEditor,
  selectedRole,
  onSelectRole,
  roleSettingsFormData,
  onChangeRoleSettingsFormData,
  onSaveRoleSettings,
  rolePermissions,
  staffList,
  userOverridesMap,
  onSaveUserOverrides,
}: PermissionSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>(
    selectedRole === 'manager' ? 'manager' : 'employee'
  );
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    dashboard: true,
    tasks: true,
    customers: true,
    promotion: true,
    finance: true,
    settings: true,
  });

  const nonAdminStaff = useMemo(
    () =>
      (staffList || []).filter(
        (u) => u && u.role !== 'admin' && u.status !== 'disabled'
      ),
    [staffList]
  );

  const [selectedStaffUid, setSelectedStaffUid] = useState<string>('');
  const [overrideDraft, setOverrideDraft] = useState<Record<string, MenuActionOverride>>({});
  const [isSavingOverrides, setIsSavingOverrides] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (selectedRole === 'manager') {
      setActiveTab('manager');
    } else {
      setActiveTab('employee');
    }
  }, [isOpen, selectedRole]);

  useEffect(() => {
    if (!isOpen) return;
    if (nonAdminStaff.length === 0) {
      setSelectedStaffUid('');
      return;
    }
    if (!nonAdminStaff.some((u) => u.uid === selectedStaffUid)) {
      setSelectedStaffUid(nonAdminStaff[0].uid);
    }
  }, [isOpen, nonAdminStaff, selectedStaffUid]);

  useEffect(() => {
    if (!selectedStaffUid) {
      setOverrideDraft({});
      return;
    }
    const existing = userOverridesMap?.[selectedStaffUid]?.actions || {};
    const cloned: Record<string, MenuActionOverride> = {};
    Object.entries(existing).forEach(([k, v]) => {
      cloned[k] = { ...v };
    });
    setOverrideDraft(cloned);
  }, [selectedStaffUid, userOverridesMap, isOpen]);

  const selectedStaff = useMemo(
    () => nonAdminStaff.find((u) => u.uid === selectedStaffUid) || null,
    [nonAdminStaff, selectedStaffUid]
  );

  const currentRole: 'manager' | 'employee' =
    activeTab === 'manager' ? 'manager' : 'employee';

  const currentActions = useMemo<Record<string, MenuActionPermission>>(() => {
    if (roleSettingsFormData.actions && Object.keys(roleSettingsFormData.actions).length > 0) {
      return roleSettingsFormData.actions;
    }
    return getDefaultMenuActionsForRole(currentRole);
  }, [roleSettingsFormData.actions, currentRole]);

  const handleTabSwitch = (tab: ModalTab) => {
    setActiveTab(tab);
    if (tab === 'manager' || tab === 'employee') {
      onSelectRole(tab);
    }
  };

  const toggleGroupExpand = (groupId: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const updateDraftActions = (nextActions: Record<string, MenuActionPermission>) => {
    const nextMenus: Record<string, boolean> = { ...(roleSettingsFormData.menus || {}) };
    Object.entries(nextActions).forEach(([key, entry]) => {
      nextMenus[key] = entry?.view === true;
    });

    const nextTasksMode = nextActions['task-list']?.scope || roleSettingsFormData.tasksViewMode;
    const nextCustMode =
      nextActions['customer-list']?.scope || roleSettingsFormData.customersViewMode;

    onChangeRoleSettingsFormData({
      ...roleSettingsFormData,
      tasksViewMode: nextTasksMode,
      customersViewMode: nextCustMode,
      menus: nextMenus,
      actions: nextActions,
    });
  };

  const handleToggleRoleAction = (
    menuKey: any,
    action: PermissionAction,
    checked: boolean
  ) => {
    if (!isAdminEditor) return;
    const nextActions = setMenuActionInDraft(
      currentActions,
      currentRole,
      menuKey,
      action,
      checked
    );
    updateDraftActions(nextActions);
  };

  const handleChangeRoleScope = (menuKey: any, scope: PermissionScope) => {
    if (!isAdminEditor) return;
    const nextActions = setMenuScopeInDraft(currentActions, currentRole, menuKey, scope);
    updateDraftActions(nextActions);
  };

  const handleLegacyViewModeChange = (
    field: 'tasksViewMode' | 'customersViewMode' | 'calendarViewMode',
    value: 'all' | 'own'
  ) => {
    if (!isAdminEditor) return;
    if (field === 'calendarViewMode') {
      onChangeRoleSettingsFormData({
        ...roleSettingsFormData,
        calendarViewMode: value,
      });
      return;
    }

    const nextActions: Record<string, MenuActionPermission> = {};
    Object.entries(currentActions).forEach(([k, v]) => {
      nextActions[k] = { ...v };
    });

    const targetKeys = field === 'tasksViewMode' ? TASK_SCOPED_KEYS : CUSTOMER_SCOPED_KEYS;
    targetKeys.forEach((k) => {
      if (getMenuCapabilities(k).scope) {
        nextActions[k] = { ...(nextActions[k] || {}), scope: value };
      }
    });

    if (field === 'tasksViewMode') {
      nextActions.tasks = { ...(nextActions.tasks || {}), scope: value };
    } else {
      nextActions.customers = { ...(nextActions.customers || {}), scope: value };
    }

    onChangeRoleSettingsFormData({
      ...roleSettingsFormData,
      [field]: value,
      actions: nextActions,
    });
  };

  const handleSaveOverridesClick = async () => {
    if (!isAdminEditor || !selectedStaffUid || isSavingOverrides) return;
    setIsSavingOverrides(true);
    try {
      await onSaveUserOverrides(selectedStaffUid, overrideDraft);
    } finally {
      setIsSavingOverrides(false);
    }
  };

  const renderRoleValueHint = (menuKey: string, action: PermissionAction | 'scope'): string => {
    if (!selectedStaff) return '';
    const rSettings = rolePermissions[selectedStaff.role];
    if (action === 'scope') {
      const s =
        rSettings?.actions?.[menuKey]?.scope ||
        (selectedStaff.role === 'employee' ? 'own' : 'all');
      return s === 'all' ? '전체' : '본인';
    }
    const v =
      typeof rSettings?.actions?.[menuKey]?.[action] === 'boolean'
        ? rSettings.actions[menuKey][action]
        : getDefaultMenuActionsForRole(selectedStaff.role)[menuKey]?.[action] ?? false;
    return v ? '허용' : '차단';
  };

  const getOverrideSelectClass = (val: string) => {
    if (val === 'allow' || val === 'all') {
      return 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
    }
    if (val === 'deny' || val === 'own') {
      return 'bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
    }
    return 'bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700';
  };

  const overrideCount = useMemo(() => {
    return Object.values(overrideDraft).reduce(
      (sum, entry) => sum + Object.keys(entry || {}).length,
      0
    );
  }, [overrideDraft]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-black/50 backdrop-blur-sm">
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            className="bg-white dark:bg-neutral-900 w-full max-w-5xl rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 flex flex-col max-h-[92vh]"
          >
            {/* Header */}
            <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-lg sm:text-xl font-bold dark:text-white flex items-center gap-2">
                  <Shield size={20} className="text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="truncate">권한 설정</span>
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  역할별 기본 권한과 직원별 예외를 메뉴·동작 단위로 관리합니다. (Admin은 항상 전체 허용)
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400 shrink-0"
                aria-label="닫기"
              >
                <X size={20} />
              </button>
            </div>

            {/* Tabs */}
            <div className="px-5 pt-4 sm:px-6 shrink-0">
              <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl">
                {(
                  [
                    { id: 'manager', label: '관리자 (manager)', activeCls: 'text-amber-600 dark:text-amber-400' },
                    { id: 'employee', label: '사원 (employee)', activeCls: 'text-blue-600 dark:text-blue-400' },
                    { id: 'overrides', label: '직원별 예외', activeCls: 'text-purple-600 dark:text-purple-400' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleTabSwitch(tab.id)}
                    className={cn(
                      'flex-1 py-2 px-2 text-xs sm:text-sm font-bold rounded-lg transition-all whitespace-nowrap',
                      activeTab === tab.id
                        ? cn('bg-white dark:bg-neutral-700 shadow-sm', tab.activeCls)
                        : 'text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {!isAdminEditor && (
                <p className="mt-2 text-xs text-rose-600 dark:text-rose-400 font-medium">
                  권한 설정은 Admin(최고관리자)만 수정할 수 있습니다.
                </p>
              )}
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 space-y-6 overflow-y-auto flex-1 min-h-0">
              {activeTab !== 'overrides' ? (
                <>
                  {/* Preserved legacy view mode selects */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 mb-1">
                        업무목록 보기
                      </label>
                      <select
                        disabled={!isAdminEditor}
                        value={roleSettingsFormData.tasksViewMode || 'own'}
                        onChange={(e) =>
                          handleLegacyViewModeChange(
                            'tasksViewMode',
                            e.target.value as 'all' | 'own'
                          )
                        }
                        className="w-full p-2.5 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white disabled:opacity-60"
                      >
                        <option value="all">모든 업무 보기</option>
                        <option value="own">담당 업무만 보기</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 mb-1">
                        캘린더 보기
                      </label>
                      <select
                        disabled={!isAdminEditor}
                        value={roleSettingsFormData.calendarViewMode || 'own'}
                        onChange={(e) =>
                          handleLegacyViewModeChange(
                            'calendarViewMode',
                            e.target.value as 'all' | 'own'
                          )
                        }
                        className="w-full p-2.5 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white disabled:opacity-60"
                      >
                        <option value="all">모든 일정 보기</option>
                        <option value="own">담당 일정만 보기</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-neutral-500 mb-1">
                        고객목록 보기
                      </label>
                      <select
                        disabled={!isAdminEditor}
                        value={roleSettingsFormData.customersViewMode || 'own'}
                        onChange={(e) =>
                          handleLegacyViewModeChange(
                            'customersViewMode',
                            e.target.value as 'all' | 'own'
                          )
                        }
                        className="w-full p-2.5 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white disabled:opacity-60"
                      >
                        <option value="all">모든 고객 보기</option>
                        <option value="own">담당 고객만 보기</option>
                      </select>
                    </div>
                  </div>

                  {/* Desktop Table Matrix */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-neutral-500">
                        메뉴별·동작별 권한
                      </label>
                      <span className="text-[11px] text-neutral-400">
                        보기를 끄면 해당 메뉴의 모든 동작이 꺼집니다.
                      </span>
                    </div>

                    <div className="hidden md:block border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                      <table className="w-full text-sm">
                        <thead className="bg-neutral-50 dark:bg-neutral-800/80 text-xs font-bold text-neutral-600 dark:text-neutral-300 border-b border-neutral-200 dark:border-neutral-700">
                          <tr>
                            <th className="text-left px-4 py-3 w-[220px]">메뉴</th>
                            {PERMISSION_ACTIONS.map((act) => (
                              <th key={act} className="text-center px-2 py-3 w-[76px]">
                                {PERMISSION_ACTION_LABELS[act]}
                              </th>
                            ))}
                            <th className="text-center px-3 py-3 w-[124px]">범위</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                          {MENU_PERMISSION_TREE.map((group) => {
                            const groupCaps = getMenuCapabilities(group.id);
                            const groupEntry = currentActions[group.id] || {};
                            return (
                              <React.Fragment key={group.id}>
                                <tr className="bg-neutral-50/70 dark:bg-neutral-800/40">
                                  <td className="px-4 py-2.5 font-bold text-neutral-900 dark:text-white">
                                    {group.label}
                                  </td>
                                  {PERMISSION_ACTIONS.map((act) => {
                                    if (!groupCaps[act]) {
                                      return (
                                        <td
                                          key={act}
                                          className="text-center text-neutral-300 dark:text-neutral-600 text-xs"
                                        >
                                          -
                                        </td>
                                      );
                                    }
                                    return (
                                      <td key={act} className="text-center py-2.5">
                                        <input
                                          type="checkbox"
                                          disabled={!isAdminEditor}
                                          checked={groupEntry[act] === true}
                                          onChange={(e) =>
                                            handleToggleRoleAction(
                                              group.id,
                                              act,
                                              e.target.checked
                                            )
                                          }
                                          className="w-4 h-4 text-blue-600 bg-white border-neutral-300 rounded focus:ring-blue-500 cursor-pointer disabled:cursor-not-allowed"
                                        />
                                      </td>
                                    );
                                  })}
                                  <td className="text-center px-2 py-2">
                                    {groupCaps.scope ? (
                                      <select
                                        disabled={!isAdminEditor}
                                        value={groupEntry.scope || (currentRole === 'employee' ? 'own' : 'all')}
                                        onChange={(e) =>
                                          handleChangeRoleScope(
                                            group.id,
                                            e.target.value as PermissionScope
                                          )
                                        }
                                        className="px-2 py-1 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-neutral-200 focus:ring-2 focus:ring-blue-500 outline-none disabled:opacity-60"
                                      >
                                        <option value="all">전체</option>
                                        <option value="own">본인</option>
                                      </select>
                                    ) : (
                                      <span className="text-neutral-300 dark:text-neutral-600 text-xs">
                                        -
                                      </span>
                                    )}
                                  </td>
                                </tr>
                                {group.subItems?.map((sub) => {
                                  const subCaps = getMenuCapabilities(sub.id);
                                  const subEntry = currentActions[sub.id] || {};
                                  const isAdminOnly = sub.id === 'adminSettings';
                                  const disabledCell = !isAdminEditor || isAdminOnly;
                                  return (
                                    <tr
                                      key={sub.id}
                                      className={cn(
                                        'hover:bg-neutral-50/60 dark:hover:bg-neutral-800/30',
                                        isAdminOnly && 'opacity-50'
                                      )}
                                    >
                                      <td className="pl-8 pr-4 py-2 text-neutral-700 dark:text-neutral-300 text-xs sm:text-sm">
                                        <span>{sub.label}</span>
                                        {isAdminOnly && (
                                          <span className="ml-1.5 text-[10px] text-neutral-400">
                                            (Admin 전용)
                                          </span>
                                        )}
                                      </td>
                                      {PERMISSION_ACTIONS.map((act) => {
                                        if (!subCaps[act]) {
                                          return (
                                            <td
                                              key={act}
                                              className="text-center text-neutral-300 dark:text-neutral-600 text-xs"
                                            >
                                              -
                                            </td>
                                          );
                                        }
                                        return (
                                          <td key={act} className="text-center py-2">
                                            <input
                                              type="checkbox"
                                              disabled={disabledCell}
                                              checked={isAdminOnly ? false : subEntry[act] === true}
                                              onChange={(e) =>
                                                handleToggleRoleAction(
                                                  sub.id,
                                                  act,
                                                  e.target.checked
                                                )
                                              }
                                              className="w-4 h-4 text-blue-600 bg-white border-neutral-300 rounded focus:ring-blue-500 cursor-pointer disabled:cursor-not-allowed"
                                            />
                                          </td>
                                        );
                                      })}
                                      <td className="text-center px-2 py-2">
                                        {subCaps.scope ? (
                                          <select
                                            disabled={disabledCell}
                                            value={
                                              subEntry.scope ||
                                              (currentRole === 'employee' ? 'own' : 'all')
                                            }
                                            onChange={(e) =>
                                              handleChangeRoleScope(
                                                sub.id,
                                                e.target.value as PermissionScope
                                              )
                                            }
                                            className="px-2 py-1 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-neutral-200 focus:ring-2 focus:ring-blue-500 outline-none disabled:opacity-60"
                                          >
                                            <option value="all">전체</option>
                                            <option value="own">본인</option>
                                          </select>
                                        ) : (
                                          <span className="text-neutral-300 dark:text-neutral-600 text-xs">
                                            -
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Collapsible Accordion */}
                    <div className="md:hidden space-y-2">
                      {MENU_PERMISSION_TREE.map((group) => {
                        const isExpanded = Boolean(expandedGroups[group.id]);
                        const groupCaps = getMenuCapabilities(group.id);
                        const groupEntry = currentActions[group.id] || {};
                        return (
                          <div
                            key={group.id}
                            className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900"
                          >
                            <div className="flex items-center justify-between px-3 py-2.5 bg-neutral-50 dark:bg-neutral-800/60">
                              <button
                                type="button"
                                onClick={() => toggleGroupExpand(group.id)}
                                className="flex items-center gap-1.5 text-sm font-bold text-neutral-900 dark:text-white flex-1 min-w-0 text-left"
                              >
                                {isExpanded ? (
                                  <ChevronDown size={16} className="text-neutral-500 shrink-0" />
                                ) : (
                                  <ChevronRight size={16} className="text-neutral-500 shrink-0" />
                                )}
                                <span className="truncate">{group.label}</span>
                              </button>
                              <label className="flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300 shrink-0">
                                <input
                                  type="checkbox"
                                  disabled={!isAdminEditor}
                                  checked={groupEntry.view === true}
                                  onChange={(e) =>
                                    handleToggleRoleAction(group.id, 'view', e.target.checked)
                                  }
                                  className="w-4 h-4 text-blue-600 rounded border-neutral-300"
                                />
                                보기
                              </label>
                            </div>
                            {isExpanded && (
                              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                                {group.subItems && group.subItems.length > 0 ? (
                                  <>
                                    <div className="px-3 py-2 bg-neutral-50/40 dark:bg-neutral-800/20">
                                      <div className="text-[11px] font-bold text-neutral-500 mb-1.5">
                                        {group.label} 전체 일괄
                                      </div>
                                      <div className="flex flex-wrap gap-2">
                                        {PERMISSION_ACTIONS.filter((a) => groupCaps[a]).map(
                                          (act) => (
                                            <label
                                              key={act}
                                              className="flex items-center gap-1 text-xs text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg px-2 py-1"
                                            >
                                              <input
                                                type="checkbox"
                                                disabled={!isAdminEditor}
                                                checked={groupEntry[act] === true}
                                                onChange={(e) =>
                                                  handleToggleRoleAction(
                                                    group.id,
                                                    act,
                                                    e.target.checked
                                                  )
                                                }
                                                className="w-3.5 h-3.5 text-blue-600 rounded"
                                              />
                                              {PERMISSION_ACTION_LABELS[act]}
                                            </label>
                                          )
                                        )}
                                        {groupCaps.scope && (
                                          <select
                                            disabled={!isAdminEditor}
                                            value={
                                              groupEntry.scope ||
                                              (currentRole === 'employee' ? 'own' : 'all')
                                            }
                                            onChange={(e) =>
                                              handleChangeRoleScope(
                                                group.id,
                                                e.target.value as PermissionScope
                                              )
                                            }
                                            className="px-2 py-1 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-neutral-200"
                                          >
                                            <option value="all">범위: 전체</option>
                                            <option value="own">범위: 본인</option>
                                          </select>
                                        )}
                                      </div>
                                    </div>
                                    {group.subItems.map((sub) => {
                                      const subCaps = getMenuCapabilities(sub.id);
                                      const subEntry = currentActions[sub.id] || {};
                                      const isAdminOnly = sub.id === 'adminSettings';
                                      const disabledCell = !isAdminEditor || isAdminOnly;
                                      return (
                                        <div
                                          key={sub.id}
                                          className={cn(
                                            'px-3 py-2.5 space-y-1.5',
                                            isAdminOnly && 'opacity-50'
                                          )}
                                        >
                                          <div className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                                            {sub.label}
                                            {isAdminOnly && (
                                              <span className="ml-1 text-[10px] font-normal text-neutral-400">
                                                (Admin 전용)
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex flex-wrap gap-1.5">
                                            {PERMISSION_ACTIONS.filter((a) => subCaps[a]).map(
                                              (act) => (
                                                <label
                                                  key={act}
                                                  className="flex items-center gap-1 text-xs text-neutral-700 dark:text-neutral-300 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg px-2 py-1"
                                                >
                                                  <input
                                                    type="checkbox"
                                                    disabled={disabledCell}
                                                    checked={
                                                      isAdminOnly ? false : subEntry[act] === true
                                                    }
                                                    onChange={(e) =>
                                                      handleToggleRoleAction(
                                                        sub.id,
                                                        act,
                                                        e.target.checked
                                                      )
                                                    }
                                                    className="w-3.5 h-3.5 text-blue-600 rounded"
                                                  />
                                                  {PERMISSION_ACTION_LABELS[act]}
                                                </label>
                                              )
                                            )}
                                            {subCaps.scope && (
                                              <select
                                                disabled={disabledCell}
                                                value={
                                                  subEntry.scope ||
                                                  (currentRole === 'employee' ? 'own' : 'all')
                                                }
                                                onChange={(e) =>
                                                  handleChangeRoleScope(
                                                    sub.id,
                                                    e.target.value as PermissionScope
                                                  )
                                                }
                                                className="px-2 py-1 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 dark:text-neutral-200"
                                              >
                                                <option value="all">범위: 전체</option>
                                                <option value="own">범위: 본인</option>
                                              </select>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </>
                                ) : (
                                  <div className="px-3 py-2 text-xs text-neutral-500">
                                    보기만 설정할 수 있는 메뉴입니다.
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Preserved Dashboard Card Exposure Settings */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-neutral-500">
                      대시보드 카드 노출 설정
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 bg-neutral-50 dark:bg-neutral-800 rounded-2xl">
                      {DASHBOARD_CARDS.map((card) => (
                        <label
                          key={card.id}
                          className="flex items-center gap-2 p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            disabled={!isAdminEditor}
                            checked={roleSettingsFormData.dashboardCards?.[card.id] ?? false}
                            onChange={(e) =>
                              onChangeRoleSettingsFormData({
                                ...roleSettingsFormData,
                                dashboardCards: {
                                  ...(roleSettingsFormData.dashboardCards || {}),
                                  [card.id]: e.target.checked,
                                },
                              })
                            }
                            className="w-4 h-4 text-blue-600 bg-white border-neutral-300 rounded focus:ring-blue-500"
                          />
                          <span className="text-xs sm:text-sm font-medium dark:text-neutral-200">
                            {card.label}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                /* Per-Staff Exception Tab */
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <label className="block text-xs font-bold text-neutral-500 mb-1">
                        예외를 적용할 직원 선택
                      </label>
                      <select
                        value={selectedStaffUid}
                        onChange={(e) => setSelectedStaffUid(e.target.value)}
                        className="w-full p-2.5 text-sm bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                      >
                        {nonAdminStaff.length === 0 ? (
                          <option value="">예외를 설정할 일반 직원이 없습니다.</option>
                        ) : (
                          nonAdminStaff.map((u) => (
                            <option key={u.uid} value={u.uid}>
                              {u.displayName || u.email} ({u.role === 'manager' ? '관리자' : '사원'})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    {selectedStaff && (
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">
                          적용된 예외: <strong className="text-neutral-900 dark:text-white">{overrideCount}</strong>건
                        </span>
                        <button
                          type="button"
                          disabled={!isAdminEditor || overrideCount === 0}
                          onClick={() => setOverrideDraft({})}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 disabled:opacity-40"
                        >
                          <RotateCcw size={13} />
                          초기화
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-neutral-500 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-700/70 rounded-xl px-3 py-2">
                    직원별 예외는 역할 설정과 별도로 저장되므로, 역할 권한을 다시 저장해도 지워지지 않습니다.
                  </p>

                  {selectedStaff && (
                    <>
                      {/* Desktop override table */}
                      <div className="hidden md:block border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                        <table className="w-full text-sm">
                          <thead className="bg-neutral-50 dark:bg-neutral-800/80 text-xs font-bold text-neutral-600 dark:text-neutral-300 border-b border-neutral-200 dark:border-neutral-700">
                            <tr>
                              <th className="text-left px-4 py-3 w-[190px]">메뉴</th>
                              {PERMISSION_ACTIONS.map((act) => (
                                <th key={act} className="text-center px-1.5 py-3 w-[108px]">
                                  {PERMISSION_ACTION_LABELS[act]}
                                </th>
                              ))}
                              <th className="text-center px-2 py-3 w-[112px]">범위</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                            {MENU_PERMISSION_TREE.map((group) => (
                              <React.Fragment key={group.id}>
                                <tr className="bg-neutral-50/70 dark:bg-neutral-800/40">
                                  <td className="px-4 py-2.5 font-bold text-neutral-900 dark:text-white">
                                    {group.label}
                                  </td>
                                  {PERMISSION_ACTIONS.map((act) => {
                                    if (!getMenuCapabilities(group.id)[act]) {
                                      return (
                                        <td
                                          key={act}
                                          className="text-center text-neutral-300 dark:text-neutral-600 text-xs"
                                        >
                                          -
                                        </td>
                                      );
                                    }
                                    const val: ActionOverrideValue =
                                      overrideDraft[group.id]?.[act] || 'inherit';
                                    return (
                                      <td key={act} className="text-center px-1 py-2">
                                        <select
                                          disabled={!isAdminEditor}
                                          value={val}
                                          onChange={(e) =>
                                            setOverrideDraft((prev) =>
                                              setOverrideActionInDraft(
                                                prev,
                                                group.id,
                                                act,
                                                e.target.value as ActionOverrideValue
                                              )
                                            )
                                          }
                                          className={cn(
                                            'w-full px-1.5 py-1 text-[11px] font-medium rounded-lg border outline-none disabled:opacity-60',
                                            getOverrideSelectClass(val)
                                          )}
                                        >
                                          <option value="inherit">역할 따름</option>
                                          <option value="allow">허용</option>
                                          <option value="deny">차단</option>
                                        </select>
                                      </td>
                                    );
                                  })}
                                  <td className="text-center px-1.5 py-2">
                                    {getMenuCapabilities(group.id).scope ? (
                                      <select
                                        disabled={!isAdminEditor}
                                        value={overrideDraft[group.id]?.scope || 'inherit'}
                                        onChange={(e) =>
                                          setOverrideDraft((prev) =>
                                            setOverrideScopeInDraft(
                                              prev,
                                              group.id,
                                              e.target.value as ScopeOverrideValue
                                            )
                                          )
                                        }
                                        className={cn(
                                          'w-full px-1.5 py-1 text-[11px] font-medium rounded-lg border outline-none disabled:opacity-60',
                                          getOverrideSelectClass(
                                            overrideDraft[group.id]?.scope || 'inherit'
                                          )
                                        )}
                                      >
                                        <option value="inherit">역할 따름</option>
                                        <option value="all">전체</option>
                                        <option value="own">본인</option>
                                      </select>
                                    ) : (
                                      <span className="text-neutral-300 dark:text-neutral-600 text-xs">
                                        -
                                      </span>
                                    )}
                                  </td>
                                </tr>
                                {group.subItems?.map((sub) => {
                                  const subCaps = getMenuCapabilities(sub.id);
                                  const isAdminOnly = sub.id === 'adminSettings';
                                  return (
                                    <tr
                                      key={sub.id}
                                      className={cn(isAdminOnly && 'opacity-50')}
                                    >
                                      <td className="pl-8 pr-3 py-2 text-xs sm:text-sm text-neutral-700 dark:text-neutral-300">
                                        {sub.label}
                                      </td>
                                      {PERMISSION_ACTIONS.map((act) => {
                                        if (!subCaps[act]) {
                                          return (
                                            <td
                                              key={act}
                                              className="text-center text-neutral-300 dark:text-neutral-600 text-xs"
                                            >
                                              -
                                            </td>
                                          );
                                        }
                                        const val: ActionOverrideValue =
                                          overrideDraft[sub.id]?.[act] || 'inherit';
                                        const hint = renderRoleValueHint(sub.id, act);
                                        return (
                                          <td key={act} className="text-center px-1 py-1.5">
                                            <select
                                              disabled={!isAdminEditor || isAdminOnly}
                                              value={isAdminOnly ? 'inherit' : val}
                                              onChange={(e) =>
                                                setOverrideDraft((prev) =>
                                                  setOverrideActionInDraft(
                                                    prev,
                                                    sub.id,
                                                    act,
                                                    e.target.value as ActionOverrideValue
                                                  )
                                                )
                                              }
                                              className={cn(
                                                'w-full px-1.5 py-1 text-[11px] font-medium rounded-lg border outline-none disabled:opacity-60',
                                                getOverrideSelectClass(val)
                                              )}
                                              title={`역할 기본값: ${hint}`}
                                            >
                                              <option value="inherit">
                                                역할 ({hint})
                                              </option>
                                              <option value="allow">허용</option>
                                              <option value="deny">차단</option>
                                            </select>
                                          </td>
                                        );
                                      })}
                                      <td className="text-center px-1.5 py-1.5">
                                        {subCaps.scope ? (
                                          <select
                                            disabled={!isAdminEditor || isAdminOnly}
                                            value={overrideDraft[sub.id]?.scope || 'inherit'}
                                            onChange={(e) =>
                                              setOverrideDraft((prev) =>
                                                setOverrideScopeInDraft(
                                                  prev,
                                                  sub.id,
                                                  e.target.value as ScopeOverrideValue
                                                )
                                              )
                                            }
                                            className={cn(
                                              'w-full px-1.5 py-1 text-[11px] font-medium rounded-lg border outline-none disabled:opacity-60',
                                              getOverrideSelectClass(
                                                overrideDraft[sub.id]?.scope || 'inherit'
                                              )
                                            )}
                                          >
                                            <option value="inherit">
                                              역할 ({renderRoleValueHint(sub.id, 'scope')})
                                            </option>
                                            <option value="all">전체</option>
                                            <option value="own">본인</option>
                                          </select>
                                        ) : (
                                          <span className="text-neutral-300 dark:text-neutral-600 text-xs">
                                            -
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </React.Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile override accordion */}
                      <div className="md:hidden space-y-2">
                        {MENU_PERMISSION_TREE.map((group) => {
                          const isExpanded = Boolean(expandedGroups[group.id]);
                          const items = group.subItems?.length
                            ? group.subItems
                            : [{ id: group.id, label: group.label }];
                          return (
                            <div
                              key={group.id}
                              className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900"
                            >
                              <button
                                type="button"
                                onClick={() => toggleGroupExpand(group.id)}
                                className="w-full flex items-center justify-between px-3 py-2.5 bg-neutral-50 dark:bg-neutral-800/60 text-sm font-bold text-neutral-900 dark:text-white"
                              >
                                <span className="flex items-center gap-1.5">
                                  {isExpanded ? (
                                    <ChevronDown size={16} className="text-neutral-500" />
                                  ) : (
                                    <ChevronRight size={16} className="text-neutral-500" />
                                  )}
                                  {group.label}
                                </span>
                              </button>
                              {isExpanded && (
                                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                                  {items.map((sub) => {
                                    const subCaps = getMenuCapabilities(sub.id);
                                    const isAdminOnly = sub.id === 'adminSettings';
                                    return (
                                      <div
                                        key={sub.id}
                                        className={cn(
                                          'p-3 space-y-2',
                                          isAdminOnly && 'opacity-50'
                                        )}
                                      >
                                        <div className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                                          {sub.label}
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                          {PERMISSION_ACTIONS.filter((a) => subCaps[a]).map(
                                            (act) => {
                                              const val: ActionOverrideValue =
                                                overrideDraft[sub.id]?.[act] || 'inherit';
                                              return (
                                                <div key={act} className="space-y-0.5">
                                                  <span className="text-[11px] text-neutral-500">
                                                    {PERMISSION_ACTION_LABELS[act]}
                                                  </span>
                                                  <select
                                                    disabled={!isAdminEditor || isAdminOnly}
                                                    value={isAdminOnly ? 'inherit' : val}
                                                    onChange={(e) =>
                                                      setOverrideDraft((prev) =>
                                                        setOverrideActionInDraft(
                                                          prev,
                                                          sub.id,
                                                          act,
                                                          e.target.value as ActionOverrideValue
                                                        )
                                                      )
                                                    }
                                                    className={cn(
                                                      'w-full px-2 py-1.5 text-xs rounded-lg border outline-none',
                                                      getOverrideSelectClass(val)
                                                    )}
                                                  >
                                                    <option value="inherit">역할 따름</option>
                                                    <option value="allow">허용</option>
                                                    <option value="deny">차단</option>
                                                  </select>
                                                </div>
                                              );
                                            }
                                          )}
                                          {subCaps.scope && (
                                            <div className="space-y-0.5">
                                              <span className="text-[11px] text-neutral-500">
                                                범위
                                              </span>
                                              <select
                                                disabled={!isAdminEditor || isAdminOnly}
                                                value={overrideDraft[sub.id]?.scope || 'inherit'}
                                                onChange={(e) =>
                                                  setOverrideDraft((prev) =>
                                                    setOverrideScopeInDraft(
                                                      prev,
                                                      sub.id,
                                                      e.target.value as ScopeOverrideValue
                                                    )
                                                  )
                                                }
                                                className={cn(
                                                  'w-full px-2 py-1.5 text-xs rounded-lg border outline-none',
                                                  getOverrideSelectClass(
                                                    overrideDraft[sub.id]?.scope || 'inherit'
                                                  )
                                                )}
                                              >
                                                <option value="inherit">역할 따름</option>
                                                <option value="all">전체</option>
                                                <option value="own">본인</option>
                                              </select>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-4 sm:px-6 border-t border-neutral-100 dark:border-neutral-800 flex gap-3 shrink-0 bg-white dark:bg-neutral-900">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 font-bold py-3.5 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
              >
                취소
              </button>
              {activeTab === 'overrides' ? (
                <button
                  type="button"
                  disabled={!isAdminEditor || !selectedStaffUid || isSavingOverrides}
                  onClick={handleSaveOverridesClick}
                  className="flex-[2] bg-blue-600 text-white font-bold py-3.5 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Save size={18} />
                  {isSavingOverrides ? '저장 중...' : '예외 저장'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!isAdminEditor}
                  onClick={onSaveRoleSettings}
                  className="flex-[2] bg-blue-600 text-white font-bold py-3.5 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Save size={18} />
                  저장
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
