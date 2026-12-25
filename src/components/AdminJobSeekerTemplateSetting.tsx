import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Save,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Layers,
  Sparkles,
  RotateCcw,
  Check,
  FileCheck2,
  Sliders,
  Settings2
} from 'lucide-react';
import SearchableSelect from './SearchableSelect';
import { useData } from '../contexts/DataContext';
import { auth } from '../firebase';
import {
  JobSeekerTemplateConfig,
  getJobSeekerTemplateConfig,
  saveJobSeekerTemplateConfig
} from '../services/jobSeekerTemplateConfigService';
import { syncTaskDefaultTemplate } from '../services/taskTemplateDefaultService';
import { pdfTemplateRegistry } from '../config/pdfTemplateRegistry';

export interface AdminJobSeekerTemplateSettingProps {
  onToast?: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  onOpenCoordinateEditor?: (entry: any) => void;
  onNavigateToTab?: (tabId: string) => void;
}

export default function AdminJobSeekerTemplateSetting({
  onToast,
  onOpenCoordinateEditor,
  onNavigateToTab
}: AdminJobSeekerTemplateSettingProps) {
  const { templates, users } = useData();
  const [config, setConfig] = useState<JobSeekerTemplateConfig | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [autoOpen, setAutoOpen] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  // Load existing configuration on mount
  useEffect(() => {
    let isMounted = true;
    async function load() {
      setLoading(true);
      try {
        const saved = await getJobSeekerTemplateConfig(true);
        if (isMounted) {
          setConfig(saved);
          if (saved) {
            setSelectedTemplateId(saved.templateId || '');
            setAutoOpen(typeof saved.autoOpenOnRegistration === 'boolean' ? saved.autoOpenOnRegistration : false);
          }
        }
      } catch (err: any) {
        console.error('[JobSeekerTemplateSetting] Load error:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    load();
    return () => {
      isMounted = false;
    };
  }, []);

  // Merge built-in templates and Firestore document_templates for selection
  const templateOptions = useMemo(() => {
    const options: { value: string; label: string; description?: string }[] = [
      { value: '', label: '연동 서식 없음 (사용 안 함)', description: '구직자 등록 시 자동 서식 작성을 실행하지 않습니다.' }
    ];

    const seenIds = new Set<string>();

    // 1. Registered Firestore document_templates
    if (templates && templates.length > 0) {
      templates.forEach((t: any) => {
        const id = t.id || t.templateKey;
        if (!seenIds.has(id)) {
          seenIds.add(id);
          const singleMapping = t.mappingPublished || t.mappingDraft || t.activeVersionMapping;
          const hasMapping = !!(singleMapping?.fields?.length > 0);
          options.push({
            value: id,
            label: `${t.name || id} ${hasMapping ? '(매핑됨)' : '(매핑필요)'}`,
            description: `카테고리: ${t.category || '출입국(VISA)'} | 파일: ${t.fileName || 'PDF'} | ${hasMapping ? '좌표 매핑 보유' : '좌표 매핑 미완료'}`
          });
        }
      });
    }

    // 2. Built-in registry templates (integrated application, etc.)
    pdfTemplateRegistry.forEach((reg) => {
      if (!seenIds.has(reg.templateKey)) {
        seenIds.add(reg.templateKey);
        options.push({
          value: reg.templateKey,
          label: `${reg.titleKo || reg.displayName} (표준 서식)`,
          description: `카테고리: ${reg.category || '출입국/비자'} | 표준 매핑 내장`
        });
      }
    });

    return options;
  }, [templates]);

  // Selected template document object
  const selectedTemplateObj = useMemo(() => {
    if (!selectedTemplateId) return null;
    const foundDoc = (templates || []).find((t: any) => t.id === selectedTemplateId || t.templateKey === selectedTemplateId);
    if (foundDoc) return foundDoc;
    const foundReg = pdfTemplateRegistry.find((r) => r.templateKey === selectedTemplateId);
    if (foundReg) {
      return {
        id: foundReg.templateKey,
        name: foundReg.titleKo || foundReg.displayName,
        category: foundReg.category || '출입국/비자',
        fileName: foundReg.pdfPath.split('/').pop() || 'standard.pdf',
        activeVersionMapping: foundReg.mapping,
        activeVersionNumber: foundReg.version,
        isBuiltIn: true
      };
    }
    return null;
  }, [selectedTemplateId, templates]);

  // Check if mapping is confirmed/active
  const mappingStatus = useMemo(() => {
    if (!selectedTemplateObj) return null;
    if (selectedTemplateObj.isBuiltIn) {
      return { ok: true, message: '표준 내장 매핑 활성화', fieldsCount: selectedTemplateObj.activeVersionMapping?.fields?.length || 0 };
    }
    const singleMapping =
      selectedTemplateObj.mappingPublished ||
      selectedTemplateObj.mappingDraft ||
      selectedTemplateObj.activeVersionMapping;
    const hasFields = (singleMapping?.fields || []).length > 0;
    if (hasFields) {
      return {
        ok: true,
        message: '좌표 설정 완료',
        fieldsCount: singleMapping?.fields?.length || 0
      };
    }
    return {
      ok: false,
      message: '서식 좌표 매핑이 필요합니다 (미설정 시 구직자 등록 후 매핑 오류가 발생할 수 있습니다)',
      fieldsCount: 0
    };
  }, [selectedTemplateObj]);

  const handleTemplateChange = (val: string) => {
    setSelectedTemplateId(val);
    setHasUnsavedChanges(true);
  };

  const handleAutoOpenToggle = (val: boolean) => {
    setAutoOpen(val);
    setHasUnsavedChanges(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const currentUser = auth.currentUser;
      const userProfile = (users || []).find((u) => u.uid === currentUser?.uid) || null;

      const templateName = selectedTemplateObj?.name || (selectedTemplateId ? '선택된 서식' : '');
      const templateKey = selectedTemplateObj?.templateKey || selectedTemplateId || '';

      const updated = await saveJobSeekerTemplateConfig(
        {
          templateId: selectedTemplateId,
          templateName,
          templateKey,
          enabled: !!selectedTemplateId,
          autoOpenOnRegistration: autoOpen
        },
        userProfile
      );

      // Sync default flag and linked task in document_templates collection
      await syncTaskDefaultTemplate({
        taskContent: '구직자 등록',
        templateId: selectedTemplateId,
        templateKey,
        templateName,
        isDefault: !!selectedTemplateId,
        userProfile,
        visaTaskContents: []
      });

      setConfig(updated);
      setHasUnsavedChanges(false);

      if (onToast) {
        onToast(
          selectedTemplateId
            ? `구직자 등록 시 '${templateName}' 자동작성 연계 설정이 저장되었습니다.`
            : '구직자 등록 서식 연동이 해제되었습니다.',
          'success'
        );
      }
    } catch (err: any) {
      console.error('[JobSeekerTemplateSetting] Save failed:', err);
      if (onToast) {
        onToast(`설정 저장 중 오류가 발생했습니다: ${err?.message || err}`, 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleOpenCoordsEditor = () => {
    if (!selectedTemplateObj || !onOpenCoordinateEditor) return;
    const effectiveKey = selectedTemplateObj.templateKey || selectedTemplateObj.id;
    const pdfPath = selectedTemplateObj.fileName || `${effectiveKey}.pdf`;
    const pdfFile =
      selectedTemplateObj.files?.find((f: any) => f.fileCategory === "write_pdf") ||
      selectedTemplateObj.files?.find((f: any) => f.fileCategory === "pdf");
    const singleMapping =
      selectedTemplateObj.mappingPublished ||
      selectedTemplateObj.mappingDraft ||
      selectedTemplateObj.activeVersionMapping;

    onOpenCoordinateEditor({
      templateKey: effectiveKey,
      displayName: selectedTemplateObj.name || '서식',
      templateName: selectedTemplateObj.name || '서식',
      category: selectedTemplateObj.category || '출입국(VISA)',
      pdfPath: pdfPath,
      pageCount: 1,
      fields: singleMapping?.fields || [],
      mapping: singleMapping || {
        templateKey: effectiveKey,
        templateName: selectedTemplateObj.name || '서식',
        version: 'v1.0',
        fields: []
      },
      files: selectedTemplateObj.files || [],
      id: selectedTemplateObj.id,
      templateId: selectedTemplateObj.id,
      fileName: pdfFile?.fileName || selectedTemplateObj.fileName,
      fileData: pdfFile?.fileData || selectedTemplateObj.fileData,
      driveFileId: pdfFile?.driveFileId || selectedTemplateObj.driveFileId,
      driveFolderId: pdfFile?.driveFolderId || selectedTemplateObj.driveFolderId,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100 dark:border-neutral-800">
        <div>
          <h4 className="text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
            <FileText className="text-blue-600 dark:text-blue-400" size={18} />
            구직외국인 등록 시 서식 자동작성 연계 설정
          </h4>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            새로운 구직외국인이 등록되면 지정된 서식(예: 구직자 체크리스트)을 불러와 입력된 인적사항을 즉시 자동 매핑하여 완성형 PDF로 생성합니다.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || loading || !hasUnsavedChanges}
          className={`px-4 py-2 text-xs font-bold rounded-xl transition-all shadow-xs flex items-center justify-center gap-1.5 shrink-0 ${
            hasUnsavedChanges
              ? 'bg-blue-600 hover:bg-blue-700 text-white'
              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-400 dark:text-neutral-500 cursor-not-allowed'
          }`}
        >
          <Save size={14} className={saving ? 'animate-spin' : ''} />
          {saving ? '저장 중...' : '설정 저장'}
        </button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-neutral-400">설정을 불러오는 중입니다...</div>
      ) : (
        <div className="space-y-4">
          {/* 1. 서식 선택 드롭다운 (SearchableSelect 재사용) */}
          <div>
            <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1.5">
              자동작성 연계 서식 선택
            </label>
            <div className="max-w-xl">
              <SearchableSelect
                options={templateOptions}
                value={selectedTemplateId}
                onChange={handleTemplateChange}
                placeholder="연동할 서식을 검색하거나 선택하세요 (예: 구직자 체크리스트)"
                inputClassName="w-full h-[42px] px-3.5 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 text-sm"
              />
            </div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
              * [서식 관리]에 등록된 '구직자 체크리스트' 또는 출입국 표준 서식을 선택할 수 있습니다.
            </p>
          </div>

          {/* 2. 선택된 서식 상세 및 매핑 상태 카드 */}
          {selectedTemplateObj && (
            <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-850 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 shrink-0">
                    <FileCheck2 size={18} />
                  </div>
                  <div>
                    <h5 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                      {selectedTemplateObj.name}
                    </h5>
                    <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      <span>분류: {selectedTemplateObj.category || '출입국(VISA)'}</span>
                      <span>•</span>
                      <span>파일명: {selectedTemplateObj.fileName || '문서'}</span>
                    </div>
                  </div>
                </div>

                {/* 매핑 상태 배지 */}
                {mappingStatus && (
                  <div className="shrink-0">
                    {mappingStatus.ok ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                        <CheckCircle2 size={13} />
                        {mappingStatus.message}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                        <AlertTriangle size={13} />
                        좌표 매핑 미완료
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* 매핑 미완료 시 경고 및 에디터 연결 액션 */}
              {mappingStatus && !mappingStatus.ok && (
                <div className="p-3 rounded-lg bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    선택한 서식에 확정된 좌표 매핑 필드가 없습니다. 원활한 자동 작성을 위해 좌표를 먼저 설정해 주세요.
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenCoordinateEditor && (
                      <button
                        type="button"
                        onClick={handleOpenCoordsEditor}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors flex items-center gap-1 shadow-xs"
                      >
                        <Sliders size={13} />
                        좌표 매핑 편집기 열기
                      </button>
                    )}
                    {onNavigateToTab && (
                      <button
                        type="button"
                        onClick={() => onNavigateToTab('templates')}
                        className="px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 rounded-lg transition-colors flex items-center gap-1 border border-amber-300 dark:border-amber-800"
                      >
                        서식 관리 이동
                        <ExternalLink size={12} />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. 자동 실행 토글 */}
          <div className="pt-2">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoOpen}
                onChange={(e) => handleAutoOpenToggle(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-800"
              />
              <div>
                <span className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                  구직자 등록 완료 시 자동작성 모달 즉시 실행
                </span>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  체크 시 외국인 구직자 신규 등록 버튼을 누르면 연동된 서식에 맞추어 PDF 자동작성 팝업창이 바로 열립니다. (언제든지 목록 아이콘을 통해 재작성 및 다운로드 가능)
                </p>
              </div>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
