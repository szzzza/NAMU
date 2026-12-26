import React, { useState, useEffect, useRef } from 'react';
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
  GripVertical,
  ChevronUp,
  ChevronDown,
  Layers,
  CheckCircle2,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { cn } from '../lib/utils';
import {
  StatusMappingItem,
  TaskStatusItem,
  JobSeekerTypeItem,
  TaskStageType,
  COLOR_PRESETS,
  DEFAULT_STATUS_MAPPINGS,
  DEFAULT_TASK_STATUSES,
  DEFAULT_SEEKER_TYPES,
  getFullStatusConfig,
  saveFullStatusConfig,
  normalizeStatusConfig,
} from '../services/jobSeekerStatusMappingService';
import {
  reconcileAllJobSeekerTaskStatuses,
  previewReconcileAllJobSeekerTaskStatuses,
  type ReconcilePreviewItem,
} from '../services/jobSeekerTaskSyncService';
import {
  getTaskStatusBadgeColor,
  getJobSeekerStatusBadgeColor,
} from '../utils/statusColors';

export interface AdminJobSeekerStatusMappingSettingsProps {
  mode?: 'mapping_and_types' | 'task_statuses_only' | 'all';
  onToast?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

type SubTab = 'mapping' | 'task_statuses' | 'seeker_types';

export default function AdminJobSeekerStatusMappingSettings({
  mode = 'mapping_and_types',
  onToast,
}: AdminJobSeekerStatusMappingSettingsProps) {
  const [activeSubTab, setActiveSubTab] = useState<SubTab>(
    mode === 'task_statuses_only' ? 'task_statuses' : 'mapping'
  );
  const [initialLoading, setInitialLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isPreviewingSync, setIsPreviewingSync] = useState(false);
  const [syncPreviewModal, setSyncPreviewModal] = useState<{
    items: ReconcilePreviewItem[];
    scannedSeekersCount: number;
  } | null>(null);
  const [hasChanges, setHasChanges] = useState(false);

  const onToastRef = useRef(onToast);
  useEffect(() => {
    onToastRef.current = onToast;
  }, [onToast]);

  // Core data states (sorted by sortOrder ASC)
  const [mappings, setMappings] = useState<StatusMappingItem[]>([]);
  const [taskStatuses, setTaskStatuses] = useState<TaskStatusItem[]>([]);
  const [seekerTypes, setSeekerTypes] = useState<JobSeekerTypeItem[]>([]);

  // Selection states for mapping row dropdown (keyed by statusId)
  const [selectedSeekerOption, setSelectedSeekerOption] = useState<Record<string, string>>({});

  // Drag & drop states
  const [draggedTaskStatusIndex, setDraggedTaskStatusIndex] = useState<number | null>(null);
  const [dragOverTaskStatusIndex, setDragOverTaskStatusIndex] = useState<number | null>(null);
  const [draggedSeekerTypeIndex, setDraggedSeekerTypeIndex] = useState<number | null>(null);
  const [dragOverSeekerTypeIndex, setDragOverSeekerTypeIndex] = useState<number | null>(null);

  // Form states: New / Edit Task Status
  const [editingTaskStatusId, setEditingTaskStatusId] = useState<string | null>(null);
  const [taskStatusForm, setTaskStatusForm] = useState<{
    label: string;
    color: string;
    description: string;
    stageType: TaskStageType;
  }>({
    label: '',
    color: COLOR_PRESETS[0].value,
    description: '',
    stageType: 'ACTIVE',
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

  // 최초 화면 진입 시 1회만 로딩 수행 (의존성 루프 및 불필요한 전체 재호출 제거)
  useEffect(() => {
    let isMounted = true;
    async function loadConfig() {
      setInitialLoading(true);
      try {
        const config = await getFullStatusConfig();
        if (!isMounted) return;
        setMappings(config.mappings);
        setTaskStatuses(config.taskStatuses);
        setSeekerTypes(config.seekerTypes);

        // 기본 선택값 초기화 (statusId 기준)
        const initialSelections: Record<string, string> = {};
        config.taskStatuses.forEach((ts) => {
          const mapping = config.mappings.find((m) => m.statusId === ts.id);
          const currentSeekerStatuses = mapping?.seekerStatuses || [];
          const currentTypeIds = mapping?.jobSeekerTypeIds || [];
          const available = config.seekerTypes.find(
            (opt) => !currentSeekerStatuses.includes(opt.name) && !currentTypeIds.includes(opt.id)
          );
          initialSelections[ts.id] = available ? available.name : (config.seekerTypes[0]?.name || '');
        });
        setSelectedSeekerOption(initialSelections);
      } catch (err) {
        console.error('Failed to load status configurations:', err);
        onToastRef.current?.('설정을 불러오는 중 오류가 발생했습니다.', 'error');
      } finally {
        if (isMounted) {
          setInitialLoading(false);
        }
      }
    }

    loadConfig();

    return () => {
      isMounted = false;
    };
  }, []); // 의존성 배열 빈 배열로 고정하여 순환 refetch 방지

  // 구직자 유형 뱃지 스타일 찾기 (관리자 설정 매핑 기준, 공통 STATUS_COLORS 사용)
  const getSeekerBadgeStyle = (name: string) => {
    return getJobSeekerStatusBadgeColor(name, mappings, seekerTypes, { withBorder: true });
  };

  // 업무 상태 뱃지 스타일 찾기 (공통 STATUS_COLORS 사용)
  const getTaskStatusBadgeStyle = (statusIdOrLabelOrKey: string) => {
    const found = taskStatuses.find(
      (ts) => ts.id === statusIdOrLabelOrKey || ts.label === statusIdOrLabelOrKey || ts.key === statusIdOrLabelOrKey
    );
    return getTaskStatusBadgeColor(found ? (found.key || found.label) : statusIdOrLabelOrKey, { withBorder: true });
  };

  // Stage Type 뱃지 렌더링 헬퍼
  const renderStageBadge = (stageType?: TaskStageType) => {
    switch (stageType) {
      case 'CONSULTATION':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-neutral-100 text-neutral-600 border border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700">
            <Clock size={10} />
            <span>상담(미진행)</span>
          </span>
        );
      case 'COMPLETED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
            <CheckCircle2 size={10} />
            <span>완료(종결)</span>
          </span>
        );
      case 'ACTIVE':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800">
            <Layers size={10} />
            <span>진행 중</span>
          </span>
        );
    }
  };

  // --- 1. 상태 매칭(Mapping) 핸들러 (statusId & typeId 기준 엄격 분리 및 실시간 동기화) ---
  const handleAddSeekerStatus = async (statusId: string) => {
    const targetStatus = taskStatuses.find((ts) => ts.id === statusId);
    if (!targetStatus) return;

    const selected = selectedSeekerOption[statusId] || (seekerTypes[0]?.name || '');
    if (!selected) {
      onToastRef.current?.('추가할 구직자 유형을 선택해주세요.', 'warning');
      return;
    }

    const matchedSeekerType = seekerTypes.find((st) => st.name === selected || st.id === selected);
    const typeNameToAdd = matchedSeekerType ? matchedSeekerType.name : selected;
    const typeIdToAdd = matchedSeekerType ? matchedSeekerType.id : selected;

    const existingMapping = mappings.find((m) => m.statusId === statusId);
    if (
      existingMapping &&
      (existingMapping.seekerStatuses.includes(typeNameToAdd) ||
        (existingMapping.jobSeekerTypeIds && existingMapping.jobSeekerTypeIds.includes(typeIdToAdd)))
    ) {
      onToastRef.current?.(`'${typeNameToAdd}' 유형은 이미 '${targetStatus.label}' 단계에 매칭되어 있습니다.`, 'warning');
      return;
    }

    const previousMappings = mappings;
    let nextMappings: StatusMappingItem[];

    if (existingMapping) {
      nextMappings = mappings.map((item) => {
        if (item.statusId === statusId) {
          return {
            ...item,
            seekerStatuses: Array.from(new Set([...item.seekerStatuses, typeNameToAdd])),
            jobSeekerTypeIds: Array.from(new Set([...(item.jobSeekerTypeIds || []), typeIdToAdd])),
          };
        }
        return item;
      });
    } else {
      const newMapping: StatusMappingItem = {
        id: `mapping_${statusId}`,
        statusId: statusId,
        taskStatus: targetStatus.key,
        taskStatusLabel: targetStatus.label,
        seekerStatuses: [typeNameToAdd],
        jobSeekerTypeIds: [typeIdToAdd],
      };
      nextMappings = [...mappings, newMapping];
    }

    // 1. 화면 UI 즉시 갱신
    setMappings(nextMappings);

    // 2. 드롭다운 후보에서 다음 미선택 항목으로 갱신
    const updatedStatuses = nextMappings.find((m) => m.statusId === statusId)?.seekerStatuses || [];
    const updatedTypeIds = nextMappings.find((m) => m.statusId === statusId)?.jobSeekerTypeIds || [];
    const available = seekerTypes.find(
      (st) => !updatedStatuses.includes(st.name) && !updatedTypeIds.includes(st.id)
    );
    if (available) {
      setSelectedSeekerOption((prev) => ({
        ...prev,
        [statusId]: available.name,
      }));
    }

    // 3. Firestore 즉시 저장
    try {
      await saveFullStatusConfig({
        mappings: nextMappings,
        taskStatuses,
        seekerTypes,
      });
      setHasChanges(false);
      onToastRef.current?.(`'${targetStatus.label}' 단계에 '${typeNameToAdd}' 구직자 유형이 매칭되었습니다.`, 'success');
    } catch (error) {
      console.error('Failed to save mapping addition:', error);
      // 롤백
      setMappings(previousMappings);
      onToastRef.current?.('매칭 저장에 실패했습니다. 다시 시도해주세요.', 'error');
    }
  };

  const handleRemoveSeekerStatus = async (
    statusId: string,
    typeIdToRemove: string,
    statusNameToRemove?: string
  ) => {
    const targetStatus = taskStatuses.find((ts) => ts.id === statusId);
    const matchedSeekerType = seekerTypes.find(
      (st) => st.id === typeIdToRemove || st.name === statusNameToRemove || st.name === typeIdToRemove
    );

    const targetTypeId = matchedSeekerType ? matchedSeekerType.id : typeIdToRemove;
    const targetName = matchedSeekerType ? matchedSeekerType.name : (statusNameToRemove || typeIdToRemove);

    const previousMappings = mappings;

    // statusId 및 jobSeekerTypeId/typeName 기준으로만 정확히 제거 (배열 인덱스 기준 제거 절대 금지, 다른 statusId 영향 없음)
    const nextMappings = mappings.map((item) => {
      if (item.statusId === statusId) {
        return {
          ...item,
          jobSeekerTypeIds: (item.jobSeekerTypeIds || []).filter(
            (id) => id !== targetTypeId && (!matchedSeekerType || id !== matchedSeekerType.id)
          ),
          seekerStatuses: (item.seekerStatuses || []).filter(
            (name) => name !== targetName && (!matchedSeekerType || name !== matchedSeekerType.name)
          ),
        };
      }
      return item;
    });

    // 1. 화면에서 배지 즉시 제거 (새로고침 없이 실시간 반영)
    setMappings(nextMappings);

    // 2. 드롭다운 후보 상태 즉시 갱신
    const remainingStatuses = nextMappings.find((m) => m.statusId === statusId)?.seekerStatuses || [];
    const remainingTypeIds = nextMappings.find((m) => m.statusId === statusId)?.jobSeekerTypeIds || [];
    const available = seekerTypes.find(
      (st) => !remainingStatuses.includes(st.name) && !remainingTypeIds.includes(st.id)
    );
    if (available) {
      setSelectedSeekerOption((prev) => ({
        ...prev,
        [statusId]: available.name,
      }));
    }

    // 3. Firestore 설정 즉시 저장
    try {
      await saveFullStatusConfig({
        mappings: nextMappings,
        taskStatuses,
        seekerTypes,
      });
      setHasChanges(false);
      if (targetStatus) {
        onToastRef.current?.(`'${targetStatus.label}' 단계에서 '${targetName}' 매칭이 해제되었습니다.`, 'success');
      }
    } catch (error) {
      console.error('Failed to save mapping removal to Firestore:', error);
      // 4. 실패 시 롤백 (제거했던 typeId를 UI에 다시 복구)
      setMappings(previousMappings);
      onToastRef.current?.('매칭 해제 저장에 실패했습니다. 다시 시도해주세요.', 'error');
    }
  };

  // --- 2. 업무상태(Task Status) 관리 및 드래그앤드롭 핸들러 ---
  const handleMoveTaskStatus = async (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= taskStatuses.length || fromIndex === toIndex) return;

    const previousTaskStatuses = taskStatuses;
    const updated = [...taskStatuses];
    const [movedItem] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, movedItem);

    // Reassign sortOrder sequentially
    const reordered = updated.map((item, idx) => ({
      ...item,
      sortOrder: idx,
    }));

    // 1. 로컬 state 순서 즉시 반영
    setTaskStatuses(reordered);

    // 2. Firestore 저장 (전체 refetch 금지)
    try {
      await saveFullStatusConfig({
        mappings,
        taskStatuses: reordered,
        seekerTypes,
      });
      setHasChanges(false);
    } catch (error) {
      console.error('Failed to save reordered task statuses:', error);
      setTaskStatuses(previousTaskStatuses);
      onToastRef.current?.('순서 저장에 실패했습니다. 다시 시도해주세요.', 'error');
    }
  };

  const handleTaskStatusDragStart = (e: React.DragEvent, index: number) => {
    setDraggedTaskStatusIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', index.toString());
  };

  const handleTaskStatusDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragOverTaskStatusIndex !== index) {
      setDragOverTaskStatusIndex(index);
    }
  };

  const handleTaskStatusDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedTaskStatusIndex !== null && draggedTaskStatusIndex !== index) {
      handleMoveTaskStatus(draggedTaskStatusIndex, index);
    }
    setDraggedTaskStatusIndex(null);
    setDragOverTaskStatusIndex(null);
  };

  const handleTaskStatusDragEnd = () => {
    setDraggedTaskStatusIndex(null);
    setDragOverTaskStatusIndex(null);
  };

  const handleSaveTaskStatus = async () => {
    const label = taskStatusForm.label.trim();
    if (!label) {
      onToastRef.current?.('업무상태명을 입력해주세요.', 'warning');
      return;
    }

    if (editingTaskStatusId) {
      // 수정 모드
      const oldItem = taskStatuses.find((t) => t.id === editingTaskStatusId);
      if (!oldItem) return;

      const previousTaskStatuses = taskStatuses;
      const previousMappings = mappings;

      const nextTaskStatuses = taskStatuses.map((item) =>
        item.id === editingTaskStatusId
          ? {
              ...item,
              label,
              color: taskStatusForm.color,
              description: taskStatusForm.description.trim(),
              stageType: taskStatusForm.stageType,
            }
          : item
      );

      // 매칭 테이블에서도 statusId로 라벨 업데이트
      const nextMappings = mappings.map((m) =>
        m.statusId === editingTaskStatusId ? { ...m, taskStatusLabel: label } : m
      );

      // 1. 로컬 state 즉시 반영
      setTaskStatuses(nextTaskStatuses);
      setMappings(nextMappings);
      setEditingTaskStatusId(null);
      setIsAddingTaskStatus(false);
      setTaskStatusForm({
        label: '',
        color: COLOR_PRESETS[0].value,
        description: '',
        stageType: 'ACTIVE',
      });

      // 2. Firestore 저장 (전체 refetch 금지)
      try {
        await saveFullStatusConfig({
          mappings: nextMappings,
          taskStatuses: nextTaskStatuses,
          seekerTypes,
        });
        setHasChanges(false);
        onToastRef.current?.(`'${label}' 업무상태가 수정되었습니다.`, 'success');
      } catch (error) {
        console.error('Failed to update task status:', error);
        setTaskStatuses(previousTaskStatuses);
        setMappings(previousMappings);
        onToastRef.current?.('업무상태 수정 저장에 실패했습니다. 다시 시도해주세요.', 'error');
      }
    } else {
      // 신규 등록 모드
      const existing = taskStatuses.find((t) => t.label === label);
      if (existing) {
        onToastRef.current?.('이미 존재하는 업무상태명입니다.', 'warning');
        return;
      }

      const newId = `ts_${Date.now()}`;
      const newKey = `custom_${Date.now()}`;
      const maxOrder = taskStatuses.length > 0
        ? Math.max(...taskStatuses.map((t) => t.sortOrder ?? 0))
        : -1;

      const newItem: TaskStatusItem = {
        id: newId,
        key: newKey,
        label,
        color: taskStatusForm.color,
        description: taskStatusForm.description.trim(),
        isDefault: false,
        sortOrder: maxOrder + 1,
        stageType: taskStatusForm.stageType,
      };

      const newMapping: StatusMappingItem = {
        id: `mapping_${newId}`,
        statusId: newId,
        taskStatus: newKey,
        taskStatusLabel: label,
        seekerStatuses: seekerTypes.length > 0 ? [seekerTypes[0].name] : [],
        jobSeekerTypeIds: seekerTypes.length > 0 ? [seekerTypes[0].id] : [],
      };

      const previousTaskStatuses = taskStatuses;
      const previousMappings = mappings;
      const nextTaskStatuses = [...taskStatuses, newItem];
      const nextMappings = [...mappings, newMapping];

      // 1. 로컬 state 즉시 반영
      setTaskStatuses(nextTaskStatuses);
      setMappings(nextMappings);
      setSelectedSeekerOption((prev) => ({
        ...prev,
        [newId]: seekerTypes[0]?.name || '',
      }));
      setTaskStatusForm({
        label: '',
        color: COLOR_PRESETS[0].value,
        description: '',
        stageType: 'ACTIVE',
      });
      setIsAddingTaskStatus(false);

      // 2. Firestore 저장 (전체 refetch 금지)
      try {
        await saveFullStatusConfig({
          mappings: nextMappings,
          taskStatuses: nextTaskStatuses,
          seekerTypes,
        });
        setHasChanges(false);
        onToastRef.current?.(`'${label}' 업무상태가 새로 추가되었습니다. (매칭 테이블에도 자동 연동)`, 'success');
      } catch (error) {
        console.error('Failed to create task status:', error);
        setTaskStatuses(previousTaskStatuses);
        setMappings(previousMappings);
        onToastRef.current?.('새 업무상태 저장에 실패했습니다. 다시 시도해주세요.', 'error');
      }
    }
  };

  const handleDeleteTaskStatus = async (id: string) => {
    const target = taskStatuses.find((t) => t.id === id);
    if (!target) return;

    if (!window.confirm(`'${target.label}' 업무상태를 삭제하시겠습니까?\n매칭 설정에서도 해당 상태 항목이 함께 제거됩니다.`)) {
      return;
    }

    const previousTaskStatuses = taskStatuses;
    const previousMappings = mappings;

    const nextTaskStatuses = taskStatuses
      .filter((t) => t.id !== id)
      .map((t, idx) => ({ ...t, sortOrder: idx }));
    const nextMappings = mappings.filter((m) => m.statusId !== id && m.taskStatus !== target.key);

    // 1. 로컬 state 즉시 반영
    setTaskStatuses(nextTaskStatuses);
    setMappings(nextMappings);

    // 2. Firestore 저장
    try {
      await saveFullStatusConfig({
        mappings: nextMappings,
        taskStatuses: nextTaskStatuses,
        seekerTypes,
      });
      setHasChanges(false);
      onToastRef.current?.(`'${target.label}' 업무상태가 삭제되었습니다.`, 'info');
    } catch (error) {
      console.error('Failed to delete task status:', error);
      setTaskStatuses(previousTaskStatuses);
      setMappings(previousMappings);
      onToastRef.current?.('업무상태 삭제 저장에 실패했습니다. 다시 시도해주세요.', 'error');
    }
  };

  const handleStartEditTaskStatus = (item: TaskStatusItem) => {
    setEditingTaskStatusId(item.id);
    setTaskStatusForm({
      label: item.label,
      color: item.color,
      description: item.description || '',
      stageType: item.stageType || 'ACTIVE',
    });
    setIsAddingTaskStatus(true);
  };

  // --- 3. 구직외국인 유형(Seeker Type) 관리 및 드래그앤드롭 핸들러 ---
  const handleMoveSeekerType = async (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= seekerTypes.length || fromIndex === toIndex) return;

    const previousSeekerTypes = seekerTypes;
    const updated = [...seekerTypes];
    const [movedItem] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, movedItem);

    // Reassign sortOrder sequentially
    const reordered = updated.map((item, idx) => ({
      ...item,
      sortOrder: idx,
    }));

    // 1. 로컬 state 즉시 반영 (전체 refetch 금지)
    setSeekerTypes(reordered);

    // 2. Firestore 저장
    try {
      await saveFullStatusConfig({
        mappings,
        taskStatuses,
        seekerTypes: reordered,
      });
      setHasChanges(false);
    } catch (error) {
      console.error('Failed to save reordered seeker types:', error);
      setSeekerTypes(previousSeekerTypes);
      onToastRef.current?.('순서 저장에 실패했습니다. 다시 시도해주세요.', 'error');
    }
  };

  const handleSeekerTypeDragStart = (e: React.DragEvent, index: number) => {
    setDraggedSeekerTypeIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', index.toString());
  };

  const handleSeekerTypeDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragOverSeekerTypeIndex !== index) {
      setDragOverSeekerTypeIndex(index);
    }
  };

  const handleSeekerTypeDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedSeekerTypeIndex !== null && draggedSeekerTypeIndex !== index) {
      handleMoveSeekerType(draggedSeekerTypeIndex, index);
    }
    setDraggedSeekerTypeIndex(null);
    setDragOverSeekerTypeIndex(null);
  };

  const handleSeekerTypeDragEnd = () => {
    setDraggedSeekerTypeIndex(null);
    setDragOverSeekerTypeIndex(null);
  };

  const handleSaveSeekerType = async () => {
    const name = seekerTypeForm.name.trim();
    if (!name) {
      onToastRef.current?.('구직외국인 유형명을 입력해주세요.', 'warning');
      return;
    }

    if (editingSeekerTypeId) {
      // 수정 모드
      const oldItem = seekerTypes.find((s) => s.id === editingSeekerTypeId);
      if (!oldItem) return;

      const previousSeekerTypes = seekerTypes;
      const previousMappings = mappings;

      const nextSeekerTypes = seekerTypes.map((item) =>
        item.id === editingSeekerTypeId
          ? { ...item, name, color: seekerTypeForm.color, description: seekerTypeForm.description.trim() }
          : item
      );

      // 매칭 테이블에서도 기존 이름 치환 (로컬 상태 즉시 부분 교체)
      const nextMappings = oldItem.name !== name
        ? mappings.map((m) => ({
            ...m,
            seekerStatuses: m.seekerStatuses.map((st) => (st === oldItem.name ? name : st)),
          }))
        : mappings;

      // 1. 로컬 state 즉시 교체 (전체 재조회 없이 해당 항목만 부분 갱신)
      setSeekerTypes(nextSeekerTypes);
      if (oldItem.name !== name) {
        setMappings(nextMappings);
      }
      setEditingSeekerTypeId(null);
      setIsAddingSeekerType(false);
      setSeekerTypeForm({ name: '', color: COLOR_PRESETS[0].value, description: '' });

      // 2. Firestore 저장 (전체 refetch 금지)
      try {
        await saveFullStatusConfig({
          mappings: nextMappings,
          taskStatuses,
          seekerTypes: nextSeekerTypes,
        });
        setHasChanges(false);
        onToastRef.current?.(`'${name}' 구직자 유형이 수정되었습니다.`, 'success');
      } catch (error) {
        console.error('Failed to update seeker type:', error);
        setSeekerTypes(previousSeekerTypes);
        setMappings(previousMappings);
        onToastRef.current?.('유형 수정 저장에 실패했습니다. 다시 시도해주세요.', 'error');
      }
    } else {
      // 신규 등록 모드
      const existing = seekerTypes.find((s) => s.name === name);
      if (existing) {
        onToastRef.current?.('이미 존재하는 구직외국인 유형명입니다.', 'warning');
        return;
      }

      const newId = `st_${Date.now()}`;
      const maxOrder = seekerTypes.length > 0
        ? Math.max(...seekerTypes.map((s) => s.sortOrder ?? 0))
        : -1;

      const newItem: JobSeekerTypeItem = {
        id: newId,
        name,
        color: seekerTypeForm.color,
        description: seekerTypeForm.description.trim(),
        isDefault: false,
        sortOrder: maxOrder + 1,
      };

      const previousSeekerTypes = seekerTypes;
      const nextSeekerTypes = [...seekerTypes, newItem];

      // 1. 로컬 state에 즉시 append (전체 getDocs/refetch 금지)
      setSeekerTypes(nextSeekerTypes);
      setSeekerTypeForm({ name: '', color: COLOR_PRESETS[0].value, description: '' });
      setIsAddingSeekerType(false);

      // 2. Firestore 저장 (전체 refetch 금지)
      try {
        await saveFullStatusConfig({
          mappings,
          taskStatuses,
          seekerTypes: nextSeekerTypes,
        });
        setHasChanges(false);
        onToastRef.current?.(`'${name}' 구직외국인 유형이 새로 추가되었습니다. (매칭 드롭다운에 즉시 반영)`, 'success');
      } catch (error) {
        console.error('Failed to create seeker type:', error);
        setSeekerTypes(previousSeekerTypes);
        onToastRef.current?.('새 유형 저장에 실패했습니다. 다시 시도해주세요.', 'error');
      }
    }
  };

  const handleDeleteSeekerType = async (id: string) => {
    const target = seekerTypes.find((s) => s.id === id);
    if (!target) return;

    if (!window.confirm(`'${target.name}' 구직외국인 유형을 삭제하시겠습니까?\n모든 매칭 규칙에서도 해당 유형이 제거됩니다.`)) {
      return;
    }

    const previousSeekerTypes = seekerTypes;
    const previousMappings = mappings;

    const nextSeekerTypes = seekerTypes
      .filter((s) => s.id !== id)
      .map((s, idx) => ({ ...s, sortOrder: idx }));

    const nextMappings = mappings.map((m) => ({
      ...m,
      seekerStatuses: m.seekerStatuses.filter((st) => st !== target.name),
      jobSeekerTypeIds: (m.jobSeekerTypeIds || []).filter((typeId) => typeId !== id),
    }));

    // 1. 해당 typeId만 state에서 즉시 제거 (전체 목록 재조회 금지)
    setSeekerTypes(nextSeekerTypes);
    setMappings(nextMappings);

    // 2. Firestore 저장 (전체 refetch 금지)
    try {
      await saveFullStatusConfig({
        mappings: nextMappings,
        taskStatuses,
        seekerTypes: nextSeekerTypes,
      });
      setHasChanges(false);
      onToastRef.current?.(`'${target.name}' 구직외국인 유형이 삭제되었습니다.`, 'info');
    } catch (error) {
      console.error('Failed to delete seeker type:', error);
      setSeekerTypes(previousSeekerTypes);
      setMappings(previousMappings);
      onToastRef.current?.('유형 삭제 저장에 실패했습니다. 다시 시도해주세요.', 'error');
    }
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
  const handleResetToDefault = async () => {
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
    DEFAULT_TASK_STATUSES.forEach((ts) => {
      const mapping = DEFAULT_STATUS_MAPPINGS.find((m) => m.statusId === ts.id);
      const currentSeekerStatuses = mapping?.seekerStatuses || [];
      const available = DEFAULT_SEEKER_TYPES.find((opt) => !currentSeekerStatuses.includes(opt.name));
      initialSelections[ts.id] = available ? available.name : DEFAULT_SEEKER_TYPES[0].name;
    });
    setSelectedSeekerOption(initialSelections);

    try {
      await saveFullStatusConfig({
        mappings: DEFAULT_STATUS_MAPPINGS,
        taskStatuses: DEFAULT_TASK_STATUSES,
        seekerTypes: DEFAULT_SEEKER_TYPES,
      });
      setHasChanges(false);
      onToastRef.current?.('기본값으로 복원 및 저장되었습니다.', 'info');
    } catch (error) {
      console.error('Failed to reset to defaults:', error);
      onToastRef.current?.('기본값 복원 저장 중 오류가 발생했습니다.', 'error');
    }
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
      onToastRef.current?.('업무상태, 구직외국인 유형 및 매칭 설정이 성공적으로 저장되었습니다.', 'success');
    } catch (error) {
      console.error('Failed to save status configs:', error);
      onToastRef.current?.('설정을 저장하는 중 오류가 발생했습니다.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleManualSyncAll = async () => {
    if (hasChanges) {
      onToastRef.current?.('변경된 매칭 설정을 먼저 [설정 저장]한 뒤 일괄 동기화를 실행해주세요.', 'warning');
      return;
    }
    setIsPreviewingSync(true);
    try {
      const preview = await previewReconcileAllJobSeekerTaskStatuses();
      if (preview.items.length === 0) {
        onToastRef.current?.(
          '변경할 업무가 없습니다. 직접 연결된 모든 업무가 현재 매핑 설정과 일치합니다.',
          'info'
        );
        return;
      }
      setSyncPreviewModal(preview);
    } catch (error) {
      console.error('Preview manual sync failed:', error);
      onToastRef.current?.('동기화 대상 확인 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsPreviewingSync(false);
    }
  };

  const handleConfirmManualSyncAll = async () => {
    setIsSyncing(true);
    try {
      const res = await reconcileAllJobSeekerTaskStatuses();
      setSyncPreviewModal(null);
      if (res.reconciledCount > 0) {
        onToastRef.current?.(
          `직접 연결된 업무 ${res.reconciledCount}건의 상태가 매핑 설정에 맞게 동기화되었습니다.`,
          'success'
        );
      } else {
        onToastRef.current?.('변경할 업무가 없습니다. 모든 직접 연결된 업무가 이미 일치합니다.', 'info');
      }
    } catch (error) {
      console.error('Manual sync failed:', error);
      onToastRef.current?.('데이터 일괄 동기화 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  if (initialLoading) {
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
        {mode !== 'task_statuses_only' ? (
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
        ) : (
          <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
            <Tag size={16} className="text-blue-600 dark:text-blue-400" />
            <span className="font-semibold text-neutral-700 dark:text-neutral-300">
              행정사 업무의 진행 단계 및 업무상태 목록을 등록, 수정, 정렬합니다. (총 {taskStatuses.length}개 상태)
            </span>
          </div>
        )}

        {/* 우측 공통 액션 버튼: 기존 데이터 동기화 & 기본값 복원 & 전체 설정 저장 */}
        <div className="flex items-center gap-2 w-full md:w-auto justify-end">
          <button
            type="button"
            onClick={handleManualSyncAll}
            disabled={isSyncing || isPreviewingSync || saving}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200 hover:text-neutral-900 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-700/80 rounded-xl shadow-2xs transition-all cursor-pointer disabled:opacity-50"
            title="직접 연결된 업무 중 현재 매핑 설정과 다른 건수를 먼저 확인한 뒤 일괄 동기화합니다."
          >
            <RefreshCw size={13} className={cn((isSyncing || isPreviewingSync) && "animate-spin text-blue-600")} />
            <span>
              {isPreviewingSync ? '대상 확인 중...' : isSyncing ? '동기화 중...' : '기존 데이터 일괄 동기화'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleResetToDefault}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-xl transition-all cursor-pointer"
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
              "flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl shadow-xs transition-all text-white cursor-pointer",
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
      {/* 탭 1: 상태 매칭 설정 (Status Mapping Tab - statusId 기반 엄격 매칭)           */}
      {/* ========================================================================= */}
      {activeSubTab === 'mapping' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-blue-600 dark:text-blue-400" />
              <span>각 업무등록 상태(고유 ID 기준)에 매칭될 구직외국인 유형을 지정합니다. 순서를 변경해도 매칭 관계는 안전하게 유지됩니다.</span>
            </div>
          </div>

          {/* 매칭 목록 테이블 (taskStatuses 순서대로 렌더링) */}
          <div className="overflow-hidden border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-neutral-900 shadow-2xs">
            <div className="grid grid-cols-12 bg-neutral-50 dark:bg-neutral-800/60 p-3.5 text-xs font-bold text-neutral-600 dark:text-neutral-300 border-b border-neutral-200 dark:border-neutral-800">
              <div className="col-span-12 sm:col-span-4 flex items-center gap-1.5">
                <span>업무등록 상태 / 단계</span>
              </div>
              <div className="col-span-12 sm:col-span-8 flex items-center gap-1.5">
                <span>구직자 등록 매칭 유형 (드롭다운 선택 후 + 클릭)</span>
              </div>
            </div>

            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {taskStatuses.length === 0 ? (
                <div className="p-8 text-center text-xs text-neutral-400">
                  등록된 업무상태가 없습니다. [기본값 복원] 버튼을 누르거나 업무상태 관리 탭에서 상태를 추가하세요.
                </div>
              ) : (
                taskStatuses.map((taskStatusItem) => {
                  const statusId = taskStatusItem.id;
                  const mapping = mappings.find((m) => m.statusId === statusId);
                  const currentSelected = selectedSeekerOption[statusId] || (seekerTypes[0]?.name || '');
                  const taskBadgeStyle = getTaskStatusBadgeStyle(taskStatusItem.id);

                  // statusId 기준 매칭된 구직자 유형 뱃지 목록 (typeId 및 name 기준 정확한 매핑)
                  const matchedBadges: Array<{ id: string; name: string; color: string }> = [];
                  const seenNames = new Set<string>();

                  // 1) seekerStatuses 기준
                  (mapping?.seekerStatuses || []).forEach((stName) => {
                    if (!seenNames.has(stName)) {
                      const found = seekerTypes.find((st) => st.name === stName);
                      matchedBadges.push({
                        id: found?.id || stName,
                        name: stName,
                        color: getSeekerBadgeStyle(stName),
                      });
                      seenNames.add(stName);
                    }
                  });

                  // 2) jobSeekerTypeIds 기준
                  (mapping?.jobSeekerTypeIds || []).forEach((typeId) => {
                    const found = seekerTypes.find((st) => st.id === typeId);
                    if (found && !seenNames.has(found.name)) {
                      matchedBadges.push({
                        id: found.id,
                        name: found.name,
                        color: getSeekerBadgeStyle(found.name),
                      });
                      seenNames.add(found.name);
                    }
                  });

                  return (
                    <div
                      key={statusId}
                      className="grid grid-cols-12 items-center p-3.5 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 transition-colors gap-2"
                    >
                      {/* 1. 업무등록 상태 컬럼 */}
                      <div className="col-span-12 sm:col-span-4 flex items-center gap-2 flex-wrap">
                        <span
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-xs font-bold border shrink-0",
                            taskBadgeStyle
                          )}
                        >
                          {taskStatusItem.label}
                        </span>
                        {renderStageBadge(taskStatusItem.stageType)}
                        <ArrowRight size={14} className="text-neutral-400 hidden sm:block shrink-0" />
                      </div>

                      {/* 2. 구직자 등록 상태 매칭 컬럼 */}
                      <div className="col-span-12 sm:col-span-8 flex flex-wrap items-center gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-h-[32px] flex-1">
                          {matchedBadges.length === 0 ? (
                            <span className="text-xs text-neutral-400 italic">
                              매칭된 유형 없음 (우측 드롭다운에서 선택 후 + 클릭)
                            </span>
                          ) : (
                            matchedBadges.map((badge) => (
                              <span
                                key={`${statusId}_${badge.id}_${badge.name}`}
                                className={cn(
                                  "inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-md text-xs font-semibold border transition-all shadow-2xs group",
                                  badge.color
                                )}
                              >
                                <span>{badge.name}</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSeekerStatus(statusId, badge.id, badge.name)}
                                  className="p-0.5 hover:bg-black/10 dark:hover:bg-white/10 rounded-full transition-colors text-neutral-400 hover:text-rose-600 cursor-pointer"
                                  title={`'${taskStatusItem.label}'에서 '${badge.name}' 매칭 해제`}
                                >
                                  <span className="text-[10px] font-bold leading-none">✕</span>
                                </button>
                              </span>
                            ))
                          )}
                        </div>

                        {/* 드롭다운 메뉴 및 + 아이콘으로 항목별 매칭 추가 */}
                        <div className="flex items-center gap-1.5 ml-auto shrink-0">
                          <select
                            value={currentSelected}
                            onChange={(e) =>
                              setSelectedSeekerOption((prev) => ({
                                ...prev,
                                [statusId]: e.target.value,
                              }))
                            }
                            className="text-xs py-1 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium cursor-pointer"
                          >
                            {seekerTypes.map((st) => {
                              const isAlready = seenNames.has(st.name) || (mapping?.jobSeekerTypeIds || []).includes(st.id);
                              return (
                                <option key={st.id} value={st.name}>
                                  {st.name} {isAlready ? '(이미 매칭됨)' : ''}
                                </option>
                              );
                            })}
                          </select>

                          <button
                            type="button"
                            onClick={() => handleAddSeekerStatus(statusId)}
                            className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 border border-blue-200 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-400 dark:border-blue-800 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
                            title={`'${taskStatusItem.label}'에 선택한 구직외국인 유형 매칭 추가`}
                          >
                            <Plus size={14} className="stroke-[2.5]" />
                          </button>
                        </div>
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
      {/* 탭 2: 업무상태 관리 (Task Status Management Tab - 드래그앤드롭 & stageType)     */}
      {/* ========================================================================= */}
      {activeSubTab === 'task_statuses' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold dark:text-white">업무등록 상태 목록 (드래그하여 순서 변경)</h4>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                각 항목 좌측의 핸들을 드래그하거나 화살표를 눌러 드롭다운 및 대시보드 표시 순서(sortOrder)를 조정하세요.
              </p>
            </div>
            {!isAddingTaskStatus && (
              <button
                type="button"
                onClick={() => {
                  setEditingTaskStatusId(null);
                  setTaskStatusForm({
                    label: '',
                    color: COLOR_PRESETS[0].value,
                    description: '',
                    stageType: 'ACTIVE',
                  });
                  setIsAddingTaskStatus(true);
                }}
                title="업무상태 생성"
                aria-label="업무상태 생성"
                className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <Plus size={14} />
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
                  className="text-neutral-400 hover:text-neutral-600 cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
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
                    단계 구분 (카운팅 기준) <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={taskStatusForm.stageType}
                    onChange={(e) => setTaskStatusForm((prev) => ({ ...prev, stageType: e.target.value as TaskStageType }))}
                    className="w-full text-xs p-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 dark:text-white font-medium"
                  >
                    <option value="CONSULTATION">상담 (등록 업무 / 진행 중 제외)</option>
                    <option value="ACTIVE">진행 중 (계약, 서류, 접수, 보완 등)</option>
                    <option value="COMPLETED">완료 (진행 중 제외 / 월간 완료 집계)</option>
                  </select>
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
                  {renderStageBadge(taskStatusForm.stageType)}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingTaskStatus(false)}
                    className="px-3 py-1.5 text-xs text-neutral-500 hover:text-neutral-700 rounded-lg cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTaskStatus}
                    className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check size={14} />
                    <span>{editingTaskStatusId ? '수정 완료' : '생성하기'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 업무상태 목록 리스트 (Drag & Drop 지원) */}
          <div className="overflow-hidden border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-neutral-900 shadow-2xs">
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {taskStatuses.map((item, index) => {
                const isDragging = draggedTaskStatusIndex === index;
                const isOver = dragOverTaskStatusIndex === index;

                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => handleTaskStatusDragStart(e, index)}
                    onDragOver={(e) => handleTaskStatusDragOver(e, index)}
                    onDrop={(e) => handleTaskStatusDrop(e, index)}
                    onDragEnd={handleTaskStatusDragEnd}
                    className={cn(
                      "flex items-center justify-between p-3.5 transition-all gap-3 select-none",
                      isDragging && "opacity-40 bg-blue-50/50 dark:bg-blue-950/30",
                      isOver && "border-t-2 border-blue-500 bg-blue-50/30 dark:bg-blue-900/20",
                      !isDragging && !isOver && "hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      {/* Drag Handle */}
                      <div
                        className="cursor-grab active:cursor-grabbing p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                        title="드래그하여 순서 변경"
                      >
                        <GripVertical size={16} />
                      </div>

                      {/* 순서 번호 */}
                      <span className="w-5 text-center text-xs font-mono font-bold text-neutral-400 dark:text-neutral-500">
                        {index + 1}
                      </span>

                      {/* 상태 뱃지 및 단계 구분 */}
                      <span className={cn("px-3 py-1 rounded-lg text-xs font-bold border shrink-0", item.color)}>
                        {item.label}
                      </span>

                      {renderStageBadge(item.stageType)}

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

                    <div className="flex items-center gap-1">
                      {/* Move Up / Move Down buttons */}
                      <button
                        type="button"
                        onClick={() => handleMoveTaskStatus(index, index - 1)}
                        disabled={index === 0}
                        className={cn(
                          "p-1.5 rounded-lg text-neutral-400 transition-colors cursor-pointer",
                          index === 0 ? "opacity-30 cursor-not-allowed" : "hover:text-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        )}
                        title="위로 이동"
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveTaskStatus(index, index + 1)}
                        disabled={index === taskStatuses.length - 1}
                        className={cn(
                          "p-1.5 rounded-lg text-neutral-400 transition-colors cursor-pointer",
                          index === taskStatuses.length - 1 ? "opacity-30 cursor-not-allowed" : "hover:text-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        )}
                        title="아래로 이동"
                      >
                        <ChevronDown size={14} />
                      </button>

                      <div className="w-px h-4 bg-neutral-200 dark:bg-neutral-700 mx-1" />

                      <button
                        type="button"
                        onClick={() => handleStartEditTaskStatus(item)}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                        title="수정"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTaskStatus(item.id)}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        title="삭제"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 탭 3: 구직외국인 유형 관리 (Job Seeker Types Management Tab - 드래그앤드롭)      */}
      {/* ========================================================================= */}
      {activeSubTab === 'seeker_types' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold dark:text-white">구직외국인 등록 유형/진행상태 목록 (드래그하여 순서 변경)</h4>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                각 항목 좌측의 핸들을 드래그하거나 화살표를 눌러 구직외국인 화면의 드롭다운 표시 순서(sortOrder)를 조정하세요.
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
                title="구직자 유형 생성"
                aria-label="구직자 유형 생성"
                className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <Plus size={14} />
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
                  className="text-neutral-400 hover:text-neutral-600 cursor-pointer"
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
                    className="px-3 py-1.5 text-xs text-neutral-500 hover:text-neutral-700 rounded-lg cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveSeekerType}
                    className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check size={14} />
                    <span>{editingSeekerTypeId ? '수정 완료' : '생성하기'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 구직자 유형 목록 리스트 (Drag & Drop 지원) */}
          <div className="overflow-hidden border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-neutral-900 shadow-2xs">
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {seekerTypes.map((item, index) => {
                const isDragging = draggedSeekerTypeIndex === index;
                const isOver = dragOverSeekerTypeIndex === index;

                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => handleSeekerTypeDragStart(e, index)}
                    onDragOver={(e) => handleSeekerTypeDragOver(e, index)}
                    onDrop={(e) => handleSeekerTypeDrop(e, index)}
                    onDragEnd={handleSeekerTypeDragEnd}
                    className={cn(
                      "flex items-center justify-between p-3.5 transition-all gap-3 select-none",
                      isDragging && "opacity-40 bg-blue-50/50 dark:bg-blue-950/30",
                      isOver && "border-t-2 border-blue-500 bg-blue-50/30 dark:bg-blue-900/20",
                      !isDragging && !isOver && "hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      {/* Drag Handle */}
                      <div
                        className="cursor-grab active:cursor-grabbing p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                        title="드래그하여 순서 변경"
                      >
                        <GripVertical size={16} />
                      </div>

                      {/* 순서 번호 */}
                      <span className="w-5 text-center text-xs font-mono font-bold text-neutral-400 dark:text-neutral-500">
                        {index + 1}
                      </span>

                      {/* 유형 뱃지 */}
                      <span className={cn("px-3 py-1 rounded-lg text-xs font-bold border shrink-0", getSeekerBadgeStyle(item.name))}>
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

                    <div className="flex items-center gap-1">
                      {/* Move Up / Move Down buttons */}
                      <button
                        type="button"
                        onClick={() => handleMoveSeekerType(index, index - 1)}
                        disabled={index === 0}
                        className={cn(
                          "p-1.5 rounded-lg text-neutral-400 transition-colors cursor-pointer",
                          index === 0 ? "opacity-30 cursor-not-allowed" : "hover:text-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        )}
                        title="위로 이동"
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveSeekerType(index, index + 1)}
                        disabled={index === seekerTypes.length - 1}
                        className={cn(
                          "p-1.5 rounded-lg text-neutral-400 transition-colors cursor-pointer",
                          index === seekerTypes.length - 1 ? "opacity-30 cursor-not-allowed" : "hover:text-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        )}
                        title="아래로 이동"
                      >
                        <ChevronDown size={14} />
                      </button>

                      <div className="w-px h-4 bg-neutral-200 dark:bg-neutral-700 mx-1" />

                      <button
                        type="button"
                        onClick={() => handleStartEditSeekerType(item)}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                        title="수정"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSeekerType(item.id)}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        title="삭제"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 하단 안내 정보 카드 */}
      <div className="p-4 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 text-xs text-neutral-600 dark:text-neutral-400 space-y-1.5">
        <div className="font-semibold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
          <AlertCircle size={14} className="text-blue-600" />
          <span>매칭 및 상태 관리 안내</span>
        </div>
        <p className="leading-relaxed">
          • <strong>드래그앤드롭 정렬</strong>: 업무상태 및 구직외국인 유형 목록 좌측의 핸들을 드래그하여 순서를 원하는 대로 변경할 수 있으며, 드롭다운과 필터에 즉시 반영됩니다.
        </p>
        <p className="leading-relaxed">
          • <strong>단계 구분 (Stage Type)</strong>:
          <span className="ml-1 text-neutral-700 dark:text-neutral-300">
            <strong>상담</strong>(등록 업무, 진행 중 카운트 제외) / <strong>진행 중</strong>(계약, 서류준비, 접수, 보완 등) / <strong>완료</strong>(진행 중 제외, 월간 완료 집계)
          </span>
        </p>
        <p className="leading-relaxed">
          • <strong>고유 ID 기준 매칭</strong>: 상태 순서를 변경하거나 새 항목을 추가해도 각 단계별 구직자 유형 매칭은 고유 ID 기준으로 안전하게 고정됩니다.
        </p>
      </div>

      {/* 기존 데이터 일괄 동기화 확인 모달 */}
      {syncPreviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RefreshCw size={18} className="text-blue-600 dark:text-blue-400" />
                <h4 className="text-base font-bold text-neutral-900 dark:text-white">
                  기존 데이터 일괄 동기화 확인
                </h4>
              </div>
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => setSyncPreviewModal(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-40"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 text-xs text-neutral-700 dark:text-neutral-300 space-y-1">
                <p className="text-sm font-bold text-blue-900 dark:text-blue-200">
                  총 {syncPreviewModal.items.length}건의 직접 연결된 업무 상태가 변경됩니다.
                </p>
                <p className="text-neutral-600 dark:text-neutral-400">
                  구직자와 직접 연결된 업무(taskId·업무번호·jobSeekerId)만 대상이며, 같은 고객의 다른 업무는 변경되지 않습니다.
                </p>
              </div>

              <div className="max-h-60 overflow-y-auto border border-neutral-200 dark:border-neutral-800 rounded-xl divide-y divide-neutral-100 dark:divide-neutral-800">
                {syncPreviewModal.items.map((item) => (
                  <div
                    key={item.taskId}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white dark:bg-neutral-900"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-neutral-800 dark:text-neutral-200 truncate">
                        {item.seekerName}
                        <span className="ml-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                          (유형: {item.seekerStatus})
                        </span>
                      </div>
                      <div className="text-[11px] text-neutral-400 truncate">
                        {item.taskSerialNumber || item.taskId}
                        {item.taskContent ? ` · ${item.taskContent}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-semibold">
                      <span className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                        {item.fromLabel}
                      </span>
                      <ArrowRight size={12} className="text-neutral-400" />
                      <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300">
                        {item.toLabel}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-neutral-50 dark:bg-neutral-800/40 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => setSyncPreviewModal(null)}
                className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleConfirmManualSyncAll}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-60"
              >
                {isSyncing ? (
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Check size={14} />
                )}
                <span>{isSyncing ? '동기화 중...' : `${syncPreviewModal.items.length}건 동기화 실행`}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

