import React, { useState, useEffect } from 'react';
import {
  Plus,
  Trash2,
  RotateCcw,
  Save,
  Check,
  AlertCircle,
  ArrowRight,
  ShieldCheck,
  Edit2,
  ListTree,
  UserCheck,
  Tag,
  Sparkles,
  X,
} from 'lucide-react';
import { cn } from '../lib/utils';
import {
  StatusMappingItem,
  TaskStatusItem,
  JobSeekerTypeItem,
  COLOR_PRESETS,
  DEFAULT_STATUS_MAPPINGS,
  DEFAULT_TASK_STATUSES,
  DEFAULT_SEEKER_TYPES,
  getFullStatusConfig,
  saveFullStatusConfig,
} from '../services/jobSeekerStatusMappingService';

interface AdminJobSeekerStatusMappingSettingsProps {
  onToast?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

type SubTab = 'mapping' | 'task_statuses' | 'seeker_types';

export default function AdminJobSeekerStatusMappingSettings({
  onToast,
}: AdminJobSeekerStatusMappingSettingsProps) {
  const [activeSubTab, setActiveSubTab] = useState<SubTab>('mapping');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);

  // Core data states
  const [mappings, setMappings] = useState<StatusMappingItem[]>([]);
  const [taskStatuses, setTaskStatuses] = useState<TaskStatusItem[]>([]);
  const [seekerTypes, setSeekerTypes] = useState<JobSeekerTypeItem[]>([]);

  // Selection states for mapping row dropdown
  const [selectedSeekerOption, setSelectedSeekerOption] = useState<Record<string, string>>({});

  // Form states: New / Edit Task Status
  const [editingTaskStatusId, setEditingTaskStatusId] = useState<string | null>(null);
  const [taskStatusForm, setTaskStatusForm] = useState({
    label: '',
    color: COLOR_PRESETS[0].value,
    description: '',
  });
  const [isAddingTaskStatus, setIsAddingTaskStatus] = useState(false);

  // Form states: New / Edit Seeker Type
  const [editingSeekerTypeId, setEditingSeekerTypeId] = useState<string | null>(null);
  const [seekerTypeForm, setSeekerTypeForm] = useState({
    name: '',
    color: COLOR_PRESETS[0].value,
    description: '',
  });
  const [isAddingSeekerType, setIsAddingSeekerType] = useState(false);

  useEffect(() => {
    async function loadConfig() {
      setLoading(true);
      try {
        const config = await getFullStatusConfig();
        setMappings(config.mappings);
        setTaskStatuses(config.taskStatuses);
        setSeekerTypes(config.seekerTypes);

        // 기본 선택값 초기화
        const initialSelections: Record<string, string> = {};
        config.mappings.forEach((item) => {
          const available = config.seekerTypes.find((opt) => !item.seekerStatuses.includes(opt.name));
          initialSelections[item.id] = available ? available.name : (config.seekerTypes[0]?.name || '');
        });
        setSelectedSeekerOption(initialSelections);
      } catch (err) {
        console.error('Failed to load status configurations:', err);
        onToast?.('설정을 불러오는 중 오류가 발생했습니다.', 'error');
      } finally {
        setLoading(false);
      }
    }

    loadConfig();
  }, [onToast]);

  // 구직자 유형 뱃지 스타일 찾기
  const getSeekerBadgeStyle = (name: string) => {
    const found = seekerTypes.find((st) => st.name === name);
    return found?.color || 'bg-neutral-100 text-neutral-700 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700';
  };

  // 업무 상태 뱃지 스타일 찾기
  const getTaskStatusBadgeStyle = (labelOrKey: string) => {
    const found = taskStatuses.find((ts) => ts.label === labelOrKey || ts.key === labelOrKey);
    return found?.color || 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
  };

  // --- 1. 상태 매칭(Mapping) 핸들러 ---
  const handleAddSeekerStatus = (itemId: string) => {
    const selected = selectedSeekerOption[itemId] || (seekerTypes[0]?.name || '');
    if (!selected) {
      onToast?.('추가할 구직자 유형을 선택해주세요.', 'warning');
      return;
    }

    setMappings((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          if (item.seekerStatuses.includes(selected)) {
            onToast?.(`'${selected}' 유형은 이미 매칭되어 있습니다.`, 'warning');
            return item;
          }
          return {
            ...item,
            seekerStatuses: [...item.seekerStatuses, selected],
          };
        }
        return item;
      })
    );
    setHasChanges(true);
    onToast?.(`'${selected}' 유형이 매칭 목록에 추가되었습니다.`, 'success');
  };

  const handleRemoveSeekerStatus = (itemId: string, statusToRemove: string) => {
    setMappings((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          return {
            ...item,
            seekerStatuses: item.seekerStatuses.filter((st) => st !== statusToRemove),
          };
        }
        return item;
      })
    );
    setHasChanges(true);
  };

  const handleDeleteMappingRow = (itemId: string) => {
    const target = mappings.find((m) => m.id === itemId);
    if (!window.confirm(`'${target?.taskStatusLabel || '해당'}' 업무의 매칭 규칙을 삭제하시겠습니까?`)) {
      return;
    }
    setMappings((prev) => prev.filter((item) => item.id !== itemId));
    setHasChanges(true);
  };

  // --- 2. 업무상태(Task Status) 관리 핸들러 ---
  const handleSaveTaskStatus = () => {
    const label = taskStatusForm.label.trim();
    if (!label) {
      onToast?.('업무상태명을 입력해주세요.', 'warning');
      return;
    }

    if (editingTaskStatusId) {
      // 수정 모드
      const oldItem = taskStatuses.find((t) => t.id === editingTaskStatusId);
      setTaskStatuses((prev) =>
        prev.map((item) =>
          item.id === editingTaskStatusId
            ? { ...item, label, color: taskStatusForm.color, description: taskStatusForm.description.trim() }
            : item
        )
      );

      // 매칭 테이블에서도 라벨 업데이트
      if (oldItem && oldItem.label !== label) {
        setMappings((prev) =>
          prev.map((m) =>
            m.taskStatusLabel === oldItem.label || m.taskStatus === oldItem.key
              ? { ...m, taskStatusLabel: label }
              : m
          )
        );
      }

      setEditingTaskStatusId(null);
      onToast?.(`'${label}' 업무상태가 수정되었습니다.`, 'success');
    } else {
      // 신규 등록 모드
      const existing = taskStatuses.find((t) => t.label === label);
      if (existing) {
        onToast?.('이미 존재하는 업무상태명입니다.', 'warning');
        return;
      }

      const newId = `ts_${Date.now()}`;
      const newKey = `custom_${Date.now()}`;
      const newItem: TaskStatusItem = {
        id: newId,
        key: newKey,
        label,
        color: taskStatusForm.color,
        description: taskStatusForm.description.trim(),
        isDefault: false,
      };

      setTaskStatuses((prev) => [...prev, newItem]);

      // 매칭 테이블에도 새 행 추가
      const newMappingId = `mapping_${newKey}`;
      const newMapping: StatusMappingItem = {
        id: newMappingId,
        taskStatus: newKey,
        taskStatusLabel: label,
        seekerStatuses: seekerTypes.length > 0 ? [seekerTypes[0].name] : [],
      };
      setMappings((prev) => [...prev, newMapping]);
      setSelectedSeekerOption((prev) => ({
        ...prev,
        [newMappingId]: seekerTypes[0]?.name || '',
      }));

      onToast?.(`'${label}' 업무상태가 새로 추가되었습니다. (매칭 테이블에도 자동 연동)`, 'success');
    }

    setTaskStatusForm({ label: '', color: COLOR_PRESETS[0].value, description: '' });
    setIsAddingTaskStatus(false);
    setHasChanges(true);
  };

  const handleDeleteTaskStatus = (id: string) => {
    const target = taskStatuses.find((t) => t.id === id);
    if (!target) return;

    if (!window.confirm(`'${target.label}' 업무상태를 삭제하시겠습니까?\n매칭 설정에서도 해당 상태 항목이 함께 제거됩니다.`)) {
      return;
    }

    setTaskStatuses((prev) => prev.filter((t) => t.id !== id));
    setMappings((prev) => prev.filter((m) => m.taskStatus !== target.key && m.taskStatusLabel !== target.label));
    setHasChanges(true);
    onToast?.(`'${target.label}' 업무상태가 삭제되었습니다.`, 'info');
  };

  const handleStartEditTaskStatus = (item: TaskStatusItem) => {
    setEditingTaskStatusId(item.id);
    setTaskStatusForm({
      label: item.label,
      color: item.color,
      description: item.description || '',
    });
    setIsAddingTaskStatus(true);
  };

  // --- 3. 구직외국인 유형(Seeker Type) 관리 핸들러 ---
  const handleSaveSeekerType = () => {
    const name = seekerTypeForm.name.trim();
    if (!name) {
      onToast?.('구직외국인 유형명을 입력해주세요.', 'warning');
      return;
    }

    if (editingSeekerTypeId) {
      // 수정 모드
      const oldItem = seekerTypes.find((s) => s.id === editingSeekerTypeId);
      setSeekerTypes((prev) =>
        prev.map((item) =>
          item.id === editingSeekerTypeId
            ? { ...item, name, color: seekerTypeForm.color, description: seekerTypeForm.description.trim() }
            : item
        )
      );

      // 매칭 테이블에서도 기존 이름 치환
      if (oldItem && oldItem.name !== name) {
        setMappings((prev) =>
          prev.map((m) => ({
            ...m,
            seekerStatuses: m.seekerStatuses.map((st) => (st === oldItem.name ? name : st)),
          }))
        );
      }

      setEditingSeekerTypeId(null);
      onToast?.(`'${name}' 구직자 유형이 수정되었습니다.`, 'success');
    } else {
      // 신규 등록 모드
      const existing = seekerTypes.find((s) => s.name === name);
      if (existing) {
        onToast?.('이미 존재하는 구직외국인 유형명입니다.', 'warning');
        return;
      }

      const newId = `st_${Date.now()}`;
      const newItem: JobSeekerTypeItem = {
        id: newId,
        name,
        color: seekerTypeForm.color,
        description: seekerTypeForm.description.trim(),
        isDefault: false,
      };

      setSeekerTypes((prev) => [...prev, newItem]);
      onToast?.(`'${name}' 구직외국인 유형이 새로 추가되었습니다. (매칭 드롭다운에 즉시 반영)`, 'success');
    }

    setSeekerTypeForm({ name: '', color: COLOR_PRESETS[0].value, description: '' });
    setIsAddingSeekerType(false);
    setHasChanges(true);
  };

  const handleDeleteSeekerType = (id: string) => {
    const target = seekerTypes.find((s) => s.id === id);
    if (!target) return;

    if (!window.confirm(`'${target.name}' 구직외국인 유형을 삭제하시겠습니까?\n모든 매칭 규칙에서도 해당 유형이 제거됩니다.`)) {
      return;
    }

    setSeekerTypes((prev) => prev.filter((s) => s.id !== id));
    // 매칭 테이블에서도 제거
    setMappings((prev) =>
      prev.map((m) => ({
        ...m,
        seekerStatuses: m.seekerStatuses.filter((st) => st !== target.name),
      }))
    );
    setHasChanges(true);
    onToast?.(`'${target.name}' 구직외국인 유형이 삭제되었습니다.`, 'info');
  };

  const handleStartEditSeekerType = (item: JobSeekerTypeItem) => {
    setEditingSeekerTypeId(item.id);
    setSeekerTypeForm({
      name: item.name,
      color: item.color,
      description: item.description || '',
    });
    setIsAddingSeekerType(true);
  };

  // --- 4. 초기화 및 저장 ---
  const handleResetToDefault = () => {
    if (
      !window.confirm(
        '모든 상태 매칭, 업무상태, 구직외국인 유형을 표준 기본값으로 초기화하시겠습니까?\n\n' +
        '• 기본 업무상태 (상담, 계약, 서류준비, 접수, 보완, 완료)\n' +
        '• 기본 구직자유형 (등록, 진행, 면접, 서류, 완료(자사), 완료(타사), 보류)\n' +
        '• 기본 매칭 규칙으로 모두 복원됩니다.'
      )
    ) {
      return;
    }

    setMappings(DEFAULT_STATUS_MAPPINGS);
    setTaskStatuses(DEFAULT_TASK_STATUSES);
    setSeekerTypes(DEFAULT_SEEKER_TYPES);

    const initialSelections: Record<string, string> = {};
    DEFAULT_STATUS_MAPPINGS.forEach((item) => {
      const available = DEFAULT_SEEKER_TYPES.find((opt) => !item.seekerStatuses.includes(opt.name));
      initialSelections[item.id] = available ? available.name : DEFAULT_SEEKER_TYPES[0].name;
    });
    setSelectedSeekerOption(initialSelections);

    setHasChanges(true);
    onToast?.('기본값으로 복원되었습니다. [설정 저장] 버튼을 누르면 적용됩니다.', 'info');
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      await saveFullStatusConfig({
        mappings,
        taskStatuses,
        seekerTypes,
      });
      setHasChanges(false);
      onToast?.('업무상태, 구직외국인 유형 및 매칭 설정이 성공적으로 저장되었습니다.', 'success');
    } catch (error) {
      console.error('Failed to save status configs:', error);
      onToast?.('설정을 저장하는 중 오류가 발생했습니다.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex flex-col items-center justify-center gap-3 text-neutral-400">
        <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <span className="text-sm">매칭 및 상태 설정을 불러오는 중입니다...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 상단 컨트롤 및 서브 탭 바 */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        {/* 서브 탭 전환 버튼들 */}
        <div className="flex items-center gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800/80 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/80">
          <button
            type="button"
            onClick={() => setActiveSubTab('mapping')}
            className={cn(
              "px-4 py-2 text-xs font-bold rounded-xl transition-all flex items-center gap-2",
              activeSubTab === 'mapping'
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
            )}
          >
            <ListTree size={14} />
            <span>상태 매칭 설정</span>
            <span className="px-1.5 py-0.2 bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 text-[10px] rounded-full">
              {mappings.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('task_statuses')}
            className={cn(
              "px-4 py-2 text-xs font-bold rounded-xl transition-all flex items-center gap-2",
              activeSubTab === 'task_statuses'
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
            )}
          >
            <Tag size={14} />
            <span>업무상태 관리</span>
            <span className="px-1.5 py-0.2 bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-[10px] rounded-full">
              {taskStatuses.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('seeker_types')}
            className={cn(
              "px-4 py-2 text-xs font-bold rounded-xl transition-all flex items-center gap-2",
              activeSubTab === 'seeker_types'
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200"
            )}
          >
            <UserCheck size={14} />
            <span>구직외국인 유형 관리</span>
            <span className="px-1.5 py-0.2 bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-[10px] rounded-full">
              {seekerTypes.length}
            </span>
          </button>
        </div>

        {/* 우측 공통 액션 버튼: 기본값 복원 & 전체 설정 저장 */}
        <div className="flex items-center gap-2 w-full md:w-auto justify-end">
          <button
            type="button"
            onClick={handleResetToDefault}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-xl transition-all"
            title="모든 설정을 기본값으로 초기화"
          >
            <RotateCcw size={14} />
            기본값 복원
          </button>
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving}
            className={cn(
              "flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl shadow-xs transition-all text-white",
              hasChanges
                ? "bg-blue-600 hover:bg-blue-700 shadow-blue-200 dark:shadow-none animate-pulse"
                : "bg-neutral-800 hover:bg-neutral-900 dark:bg-blue-600 dark:hover:bg-blue-700",
              saving && "opacity-70 cursor-not-allowed"
            )}
          >
            {saving ? (
              <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Save size={14} />
            )}
            <span>{saving ? '저장 중...' : '설정 저장'}</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 탭 1: 상태 매칭 설정 (Status Mapping Tab)                                */}
      {/* ========================================================================= */}
      {activeSubTab === 'mapping' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-blue-600 dark:text-blue-400" />
              <span>각 업무등록 상태에 매칭될 구직외국인 유형을 드롭다운에서 선택하고 + 버튼으로 추가하세요.</span>
            </div>
          </div>

          {/* 매칭 목록 테이블 */}
          <div className="overflow-hidden border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-neutral-900 shadow-2xs">
            <div className="grid grid-cols-12 bg-neutral-50 dark:bg-neutral-800/60 p-3.5 text-xs font-bold text-neutral-600 dark:text-neutral-300 border-b border-neutral-200 dark:border-neutral-800">
              <div className="col-span-12 sm:col-span-3 flex items-center gap-1.5">
                <span>업무등록 상태</span>
              </div>
              <div className="col-span-10 sm:col-span-8 flex items-center gap-1.5">
                <span>구직자 등록 매칭 유형 (드롭다운 &amp; + 추가)</span>
              </div>
              <div className="col-span-2 sm:col-span-1 text-center">
                <span>관리</span>
              </div>
            </div>

            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {mappings.length === 0 ? (
                <div className="p-8 text-center text-xs text-neutral-400">
                  등록된 매칭 규칙이 없습니다. [기본값 복원] 버튼을 누르거나 업무상태 탭에서 상태를 추가하세요.
                </div>
              ) : (
                mappings.map((item) => {
                  const currentSelected = selectedSeekerOption[item.id] || (seekerTypes[0]?.name || '');
                  const taskBadgeStyle = getTaskStatusBadgeStyle(item.taskStatusLabel || item.taskStatus);

                  return (
                    <div
                      key={item.id}
                      className="grid grid-cols-12 items-center p-3.5 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 transition-colors gap-2"
                    >
                      {/* 1. 업무등록 상태 컬럼 */}
                      <div className="col-span-12 sm:col-span-3 flex items-center gap-2">
                        <span
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-xs font-bold border shrink-0",
                            taskBadgeStyle
                          )}
                        >
                          {item.taskStatusLabel}
                        </span>
                        <ArrowRight size={14} className="text-neutral-400 hidden sm:block shrink-0" />
                      </div>

                      {/* 2. 구직자 등록 상태 매칭 컬럼 */}
                      <div className="col-span-10 sm:col-span-8 flex flex-wrap items-center gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-h-[32px]">
                          {item.seekerStatuses.length === 0 ? (
                            <span className="text-xs text-neutral-400 italic">
                              매칭된 유형 없음 (우측 드롭다운에서 선택 후 + 클릭)
                            </span>
                          ) : (
                            item.seekerStatuses.map((seekerSt) => (
                              <span
                                key={seekerSt}
                                className={cn(
                                  "inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-md text-xs font-semibold border transition-all shadow-2xs group",
                                  getSeekerBadgeStyle(seekerSt)
                                )}
                              >
                                <span>{seekerSt}</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSeekerStatus(item.id, seekerSt)}
                                  className="p-0.5 hover:bg-black/10 dark:hover:bg-white/10 rounded-full transition-colors text-neutral-400 hover:text-rose-600"
                                  title={`'${seekerSt}' 매칭 해제`}
                                >
                                  <span className="text-[10px] font-bold leading-none">✕</span>
                                </button>
                              </span>
                            ))
                          )}
                        </div>

                        {/* 드롭다운 메뉴 및 + 아이콘으로 항목별 매칭 추가 */}
                        <div className="flex items-center gap-1.5 ml-auto sm:ml-2">
                          <select
                            value={currentSelected}
                            onChange={(e) =>
                              setSelectedSeekerOption((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="text-xs py-1 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium cursor-pointer"
                          >
                            {seekerTypes.map((st) => {
                              const isAlready = item.seekerStatuses.includes(st.name);
                              return (
                                <option key={st.id} value={st.name}>
                                  {st.name} {isAlready ? '(이미 매칭됨)' : ''}
                                </option>
                              );
                            })}
                          </select>

                          <button
                            type="button"
                            onClick={() => handleAddSeekerStatus(item.id)}
                            className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-400 dark:border-blue-800 transition-colors flex items-center justify-center shrink-0"
                            title="선택한 구직외국인 유형 매칭 추가"
                          >
                            <Plus size={14} className="stroke-[2.5]" />
                          </button>
                        </div>
                      </div>

                      {/* 3. 행 삭제 */}
                      <div className="col-span-2 sm:col-span-1 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteMappingRow(item.id)}
                          className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                          title="이 매칭 규칙 삭제"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 탭 2: 업무상태 관리 (Task Status Management Tab)                         */}
      {/* ========================================================================= */}
      {activeSubTab === 'task_statuses' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold dark:text-white">업무등록 상태 목록</h4>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                업무 등록 시 선택되는 상태 목록입니다. 신규 상태를 생성하거나 기존 상태를 수정/삭제할 수 있습니다.
              </p>
            </div>
            {!isAddingTaskStatus && (
              <button
                type="button"
                onClick={() => {
                  setEditingTaskStatusId(null);
                  setTaskStatusForm({ label: '', color: COLOR_PRESETS[0].value, description: '' });
                  setIsAddingTaskStatus(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-xs"
              >
                <Plus size={14} />
                <span>업무상태 생성</span>
              </button>
            )}
          </div>

          {/* 생성 / 수정 폼 카드 */}
          {isAddingTaskStatus && (
            <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800/40 border border-blue-200 dark:border-blue-900/60 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
                  <Sparkles size={14} />
                  {editingTaskStatusId ? '업무상태 수정' : '신규 업무상태 생성'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsAddingTaskStatus(false)}
                  className="text-neutral-400 hover:text-neutral-600"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                    상태명 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={taskStatusForm.label}
                    onChange={(e) => setTaskStatusForm((prev) => ({ ...prev, label: e.target.value }))}
                    placeholder="예: 심사진행, 행정심판"
                    className="w-full text-xs p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                    배지 색상
                  </label>
                  <select
                    value={taskStatusForm.color}
                    onChange={(e) => setTaskStatusForm((prev) => ({ ...prev, color: e.target.value }))}
                    className="w-full text-xs p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white"
                  >
                    {COLOR_PRESETS.map((cp) => (
                      <option key={cp.label} value={cp.value}>
                        {cp.label} 색상
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                    설명 (선택)
                  </label>
                  <input
                    type="text"
                    value={taskStatusForm.description}
                    onChange={(e) => setTaskStatusForm((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="상태에 대한 간략한 설명"
                    className="w-full text-xs p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white"
                  />
                </div>
              </div>

              {/* 미리보기 및 액션 */}
              <div className="flex items-center justify-between pt-2 border-t border-neutral-200 dark:border-neutral-700">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-neutral-400">배지 미리보기:</span>
                  <span className={cn("px-2.5 py-0.5 rounded-lg text-xs font-bold border", taskStatusForm.color)}>
                    {taskStatusForm.label || '미리보기'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingTaskStatus(false)}
                    className="px-3 py-1.5 text-xs text-neutral-500 hover:text-neutral-700 rounded-lg"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTaskStatus}
                    className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors flex items-center gap-1.5"
                  >
                    <Check size={14} />
                    <span>{editingTaskStatusId ? '수정 완료' : '생성하기'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 업무상태 목록 리스트 */}
          <div className="overflow-hidden border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-neutral-900">
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {taskStatuses.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-3.5 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span className={cn("px-3 py-1 rounded-lg text-xs font-bold border shrink-0", item.color)}>
                      {item.label}
                    </span>
                    <div>
                      <span className="text-xs font-semibold dark:text-neutral-200 mr-2">{item.label}</span>
                      {item.description && (
                        <span className="text-xs text-neutral-400">({item.description})</span>
                      )}
                      {item.isDefault && (
                        <span className="ml-2 px-1.5 py-0.5 text-[10px] bg-neutral-100 dark:bg-neutral-800 text-neutral-500 rounded">
                          기본 시스템 상태
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStartEditTaskStatus(item)}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                      title="수정"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTaskStatus(item.id)}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      title="삭제"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 탭 3: 구직외국인 유형 관리 (Job Seeker Types Management Tab)              */}
      {/* ========================================================================= */}
      {activeSubTab === 'seeker_types' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold dark:text-white">구직외국인 등록 유형/진행상태 목록</h4>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                구직 외국인 등록 및 목록에서 사용하는 진행상태(유형)입니다. 새로운 유형을 생성하거나 수정/삭제할 수 있습니다.
              </p>
            </div>
            {!isAddingSeekerType && (
              <button
                type="button"
                onClick={() => {
                  setEditingSeekerTypeId(null);
                  setSeekerTypeForm({ name: '', color: COLOR_PRESETS[0].value, description: '' });
                  setIsAddingSeekerType(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-xs"
              >
                <Plus size={14} />
                <span>구직자 유형 생성</span>
              </button>
            )}
          </div>

          {/* 생성 / 수정 폼 카드 */}
          {isAddingSeekerType && (
            <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-neutral-800/40 border border-blue-200 dark:border-blue-900/60 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
                  <Sparkles size={14} />
                  {editingSeekerTypeId ? '구직외국인 유형 수정' : '신규 구직외국인 유형 생성'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsAddingSeekerType(false)}
                  className="text-neutral-400 hover:text-neutral-600"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                    유형명 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={seekerTypeForm.name}
                    onChange={(e) => setSeekerTypeForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="예: 비자심사, 출국준비"
                    className="w-full text-xs p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                    배지 색상
                  </label>
                  <select
                    value={seekerTypeForm.color}
                    onChange={(e) => setSeekerTypeForm((prev) => ({ ...prev, color: e.target.value }))}
                    className="w-full text-xs p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white"
                  >
                    {COLOR_PRESETS.map((cp) => (
                      <option key={cp.label} value={cp.value}>
                        {cp.label} 색상
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                    설명 (선택)
                  </label>
                  <input
                    type="text"
                    value={seekerTypeForm.description}
                    onChange={(e) => setSeekerTypeForm((prev) => ({ ...prev, description: e.target.value }))}
                    placeholder="유형에 대한 간략한 설명"
                    className="w-full text-xs p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white"
                  />
                </div>
              </div>

              {/* 미리보기 및 액션 */}
              <div className="flex items-center justify-between pt-2 border-t border-neutral-200 dark:border-neutral-700">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-neutral-400">배지 미리보기:</span>
                  <span className={cn("px-2.5 py-0.5 rounded-lg text-xs font-bold border", seekerTypeForm.color)}>
                    {seekerTypeForm.name || '미리보기'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingSeekerType(false)}
                    className="px-3 py-1.5 text-xs text-neutral-500 hover:text-neutral-700 rounded-lg"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveSeekerType}
                    className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors flex items-center gap-1.5"
                  >
                    <Check size={14} />
                    <span>{editingSeekerTypeId ? '수정 완료' : '생성하기'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 구직자 유형 목록 리스트 */}
          <div className="overflow-hidden border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-neutral-900">
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {seekerTypes.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-3.5 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span className={cn("px-3 py-1 rounded-lg text-xs font-bold border shrink-0", item.color)}>
                      {item.name}
                    </span>
                    <div>
                      <span className="text-xs font-semibold dark:text-neutral-200 mr-2">{item.name}</span>
                      {item.description && (
                        <span className="text-xs text-neutral-400">({item.description})</span>
                      )}
                      {item.isDefault && (
                        <span className="ml-2 px-1.5 py-0.5 text-[10px] bg-neutral-100 dark:bg-neutral-800 text-neutral-500 rounded">
                          기본 시스템 유형
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStartEditSeekerType(item)}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                      title="수정"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSeekerType(item.id)}
                      className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      title="삭제"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 하단 안내 정보 카드 */}
      <div className="p-4 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 text-xs text-neutral-600 dark:text-neutral-400 space-y-1">
        <div className="font-semibold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
          <AlertCircle size={14} className="text-blue-600" />
          <span>매칭 및 상태 관리 안내</span>
        </div>
        <p className="leading-relaxed">
          • <strong>업무상태 관리</strong>에서 신규 업무상태를 생성하면 매칭 설정 테이블에 자동으로 행이 생성됩니다.
        </p>
        <p className="leading-relaxed">
          • <strong>구직외국인 유형 관리</strong>에서 신규 유형을 생성하면 매칭 설정의 드롭다운 선택 메뉴에 즉시 반영됩니다.
        </p>
        <p className="leading-relaxed">
          • 항목을 수정한 후 상단의 <strong>[설정 저장]</strong> 버튼을 누르면 시스템 전체에 영구 저장됩니다.
        </p>
      </div>
    </div>
  );
}
