import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { UserProfile } from '../types';

export interface JobSeekerTemplateConfig {
  templateId: string;       // Document template ID configured in admin settings
  templateName: string;     // Display name of configured template
  templateKey?: string;     // Canonical key or ID
  enabled: boolean;         // Whether auto-fill is enabled
  autoOpenOnRegistration?: boolean; // Whether to automatically open auto-fill modal upon job seeker registration
  updatedAt?: string;
  updatedBy?: string;
  updatedByName?: string;
}

const SETTING_DOC_PATH = {
  collection: 'admin_settings',
  docId: 'job_seeker_template_config'
};

// In-memory cache for fast lookup during user workflows
let cachedConfig: JobSeekerTemplateConfig | null = null;
let lastFetchTime = 0;
const CACHE_TTL_MS = 30000; // 30 seconds

/**
 * Retrieves the current job seeker linked template configuration.
 */
export async function getJobSeekerTemplateConfig(forceRefresh = false): Promise<JobSeekerTemplateConfig | null> {
  const now = Date.now();
  if (!forceRefresh && cachedConfig !== null && now - lastFetchTime < CACHE_TTL_MS) {
    return cachedConfig;
  }

  try {
    const docRef = doc(db, SETTING_DOC_PATH.collection, SETTING_DOC_PATH.docId);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      cachedConfig = null;
      lastFetchTime = now;
      return null;
    }

    const data = snap.data();
    cachedConfig = {
      templateId: data.templateId || '',
      templateName: data.templateName || '',
      templateKey: data.templateKey || data.templateId || '',
      enabled: typeof data.enabled === 'boolean' ? data.enabled : true,
      autoOpenOnRegistration: typeof data.autoOpenOnRegistration === 'boolean' ? data.autoOpenOnRegistration : false,
      updatedAt: data.updatedAt || '',
      updatedBy: data.updatedBy || '',
      updatedByName: data.updatedByName || ''
    };
    lastFetchTime = now;
    return cachedConfig;
  } catch (err) {
    console.warn('[JobSeekerTemplateConfig] Failed to fetch setting:', err);
    return cachedConfig;
  }
}

/**
 * Saves the job seeker linked template configuration to Firestore.
 */
export async function saveJobSeekerTemplateConfig(
  config: Partial<JobSeekerTemplateConfig>,
  userProfile?: UserProfile | null
): Promise<JobSeekerTemplateConfig> {
  const docRef = doc(db, SETTING_DOC_PATH.collection, SETTING_DOC_PATH.docId);
  const updatedByName = userProfile?.displayName || userProfile?.email || '관리자';
  const updatedBy = userProfile?.uid || '';
  const nowIso = new Date().toISOString();

  const payload: JobSeekerTemplateConfig = {
    templateId: config.templateId || '',
    templateName: config.templateName || '',
    templateKey: config.templateKey || config.templateId || '',
    enabled: typeof config.enabled === 'boolean' ? config.enabled : true,
    autoOpenOnRegistration: typeof config.autoOpenOnRegistration === 'boolean' ? config.autoOpenOnRegistration : false,
    updatedAt: nowIso,
    updatedBy,
    updatedByName
  };

  await setDoc(docRef, payload, { merge: true });
  cachedConfig = payload;
  lastFetchTime = Date.now();
  return payload;
}
