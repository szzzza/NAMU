import { doc, getDoc, getDocs, updateDoc, setDoc, collection, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { UserProfile, VisaTaskContent } from '../types';
import {
  JobSeekerTemplateConfig,
  getJobSeekerTemplateConfig,
  saveJobSeekerTemplateConfig
} from './jobSeekerTemplateConfigService';

export interface ResolveTemplateParams {
  taskContent?: string | null;
  linkedTask?: any | null;
  templates?: any[] | null;
  visaTaskContents?: VisaTaskContent[] | null;
  jobSeekerTemplateConfig?: JobSeekerTemplateConfig | null;
  recommendedTemplateKeys?: string[];
  availableTemplates?: Array<{ templateKey: string; id?: string; [key: string]: any }>;
}

/**
 * PDF 자동작성 창 최초 서식 선택 우선순위:
 * 1. 현재 업무에 지정된 defaultTemplateId
 * 2. 현재 업무에 연동된 서식
 * 3. 추천 서식
 * 4. 목록 첫 번째 서식
 */
export function resolveInitialTemplateKeyForTask(params: ResolveTemplateParams): string {
  const {
    taskContent,
    linkedTask,
    templates = [],
    visaTaskContents = [],
    jobSeekerTemplateConfig,
    recommendedTemplateKeys = [],
    availableTemplates = []
  } = params;

  const effectiveTaskContent = (
    taskContent ||
    linkedTask?.taskContent ||
    "구직자 등록"
  ).trim();

  const isAvailable = (keyOrId: string | undefined | null): string | null => {
    if (!keyOrId || !keyOrId.trim()) return null;
    const clean = keyOrId.trim();
    const found = availableTemplates.find(
      (a) => a.templateKey === clean || a.id === clean || (a as any).templateId === clean
    );
    return found ? (found.templateKey || found.id || clean) : null;
  };

  // -------------------------------------------------------------
  // 1. 현재 업무에 지정된 defaultTemplateId
  // -------------------------------------------------------------
  // 1-A. 구직자 등록 업무 컨텍스트인 경우:
  if (effectiveTaskContent === "구직자 등록") {
    // 1) job_seeker_template_config 설정 확인
    if (jobSeekerTemplateConfig?.templateId || jobSeekerTemplateConfig?.templateKey) {
      const matched = isAvailable(jobSeekerTemplateConfig.templateKey || jobSeekerTemplateConfig.templateId);
      if (matched) return matched;
    }
    // 2) visaTaskContents 에서 '구직자 등록' 기본 서식 확인
    const vtMatch = visaTaskContents?.find((v) => v.content === "구직자 등록");
    if (vtMatch?.defaultTemplateKey || vtMatch?.defaultTemplateId) {
      const matched = isAvailable(vtMatch.defaultTemplateKey || vtMatch.defaultTemplateId);
      if (matched) return matched;
    }
    // 3) document_templates 에서 linkedTaskContent == '구직자 등록' 이고 isDefault == true 인 서식 확인
    const defaultDoc = templates?.find(
      (t: any) =>
        (t.linkedTaskContent === "구직자 등록" || (!t.linkedTaskContent && t.templateKey === "job_seeker_checklist")) &&
        (t.isDefault === true || t.isDefaultTemplate === true)
    );
    if (defaultDoc) {
      const matched = isAvailable(defaultDoc.templateKey || defaultDoc.id);
      if (matched) return matched;
    }
  } else if (effectiveTaskContent) {
    // 1-B. 출입국/VISA 또는 기타 업무 컨텍스트인 경우:
    // 1) visaTaskContents 에서 해당 업무의 defaultTemplate 확인
    const vtMatch = visaTaskContents?.find((v) => v.content === effectiveTaskContent);
    if (vtMatch?.defaultTemplateKey || vtMatch?.defaultTemplateId) {
      const matched = isAvailable(vtMatch.defaultTemplateKey || vtMatch.defaultTemplateId);
      if (matched) return matched;
    }
    // 2) document_templates 에서 linkedTaskContent == effectiveTaskContent 이고 isDefault == true 인 서식 확인
    const defaultDoc = templates?.find(
      (t: any) =>
        t.linkedTaskContent === effectiveTaskContent &&
        (t.isDefault === true || t.isDefaultTemplate === true)
    );
    if (defaultDoc) {
      const matched = isAvailable(defaultDoc.templateKey || defaultDoc.id);
      if (matched) return matched;
    }
  }

  // -------------------------------------------------------------
  // 2. 현재 업무에 연동된 서식
  // -------------------------------------------------------------
  if (effectiveTaskContent) {
    const linkedDoc = templates?.find((t: any) => t.linkedTaskContent === effectiveTaskContent);
    if (linkedDoc) {
      const matched = isAvailable(linkedDoc.templateKey || linkedDoc.id);
      if (matched) return matched;
    }

    if (effectiveTaskContent === "구직자 등록") {
      const chkDoc = templates?.find(
        (t: any) =>
          t.templateKey === "job_seeker_checklist" ||
          t.name?.includes("구직자 체크리스트") ||
          t.name?.includes("구직자")
      );
      if (chkDoc) {
        const matched = isAvailable(chkDoc.templateKey || chkDoc.id);
        if (matched) return matched;
      }
    }
  }

  // -------------------------------------------------------------
  // 3. 추천 서식 (추천 서식이 있다고 무조건 1순위가 되지 않고 3순위로 평가)
  // -------------------------------------------------------------
  if (recommendedTemplateKeys && recommendedTemplateKeys.length > 0) {
    for (const recKey of recommendedTemplateKeys) {
      const matched = isAvailable(recKey);
      if (matched) return matched;
    }
  }

  // -------------------------------------------------------------
  // 4. 목록 첫 번째 서식
  // -------------------------------------------------------------
  if (availableTemplates && availableTemplates.length > 0) {
    return availableTemplates[0].templateKey || (availableTemplates[0] as any).id || "integrated_application";
  }

  return "integrated_application";
}

export interface SetDefaultTemplateParams {
  taskContent: string;
  templateId: string;
  templateKey: string;
  templateName: string;
  isDefault: boolean;
  userProfile?: UserProfile | null;
  visaTaskContents?: VisaTaskContent[];
}

/**
 * 특정 업무의 기본 서식을 설정하거나 해제합니다.
 * 업무당 1개의 기본 서식만 허용되며, 다른 서식의 기본값은 자동으로 해제됩니다.
 */
export async function syncTaskDefaultTemplate(params: SetDefaultTemplateParams): Promise<void> {
  const {
    taskContent,
    templateId,
    templateKey,
    templateName,
    isDefault,
    userProfile,
    visaTaskContents = []
  } = params;

  if (!taskContent || !taskContent.trim()) return;
  const cleanTask = taskContent.trim();
  const effectiveKey = templateKey || templateId;

  try {
    // 1. If isDefault is true, unset isDefault for all other templates linked to this taskContent
    if (isDefault) {
      const tmplSnap = await getDocs(
        query(collection(db, "document_templates"), where("linkedTaskContent", "==", cleanTask))
      );
      const batchPromises: Promise<any>[] = [];
      tmplSnap.forEach((d) => {
        if (d.id !== templateId && d.data().isDefault) {
          batchPromises.push(updateDoc(doc(db, "document_templates", d.id), { isDefault: false }));
        }
      });
      if (batchPromises.length > 0) {
        await Promise.all(batchPromises);
      }
    }

    // 2. Sync to task configuration document
    if (cleanTask === "구직자 등록") {
      if (isDefault) {
        await saveJobSeekerTemplateConfig(
          {
            templateId,
            templateKey: effectiveKey,
            templateName,
            enabled: true
          },
          userProfile
        );
      } else {
        const currentCfg = await getJobSeekerTemplateConfig(true);
        if (currentCfg && (currentCfg.templateId === templateId || currentCfg.templateKey === effectiveKey)) {
          await saveJobSeekerTemplateConfig(
            {
              templateId: "",
              templateKey: "",
              templateName: "",
              enabled: false
            },
            userProfile
          );
        }
      }
    }

    // 3. Sync to visa_task_contents if taskContent matches
    const matchedVt = visaTaskContents.find((v) => v.content === cleanTask);
    if (matchedVt) {
      const vtRef = doc(db, "visa_task_contents", matchedVt.id);
      if (isDefault) {
        await updateDoc(vtRef, {
          defaultTemplateId: templateId,
          defaultTemplateKey: effectiveKey,
          defaultTemplateName: templateName
        });
      } else if (matchedVt.defaultTemplateId === templateId || matchedVt.defaultTemplateKey === effectiveKey) {
        await updateDoc(vtRef, {
          defaultTemplateId: "",
          defaultTemplateKey: "",
          defaultTemplateName: ""
        });
      }
    }
  } catch (err) {
    console.error("[taskTemplateDefaultService] Failed to sync task default template:", err);
  }
}
