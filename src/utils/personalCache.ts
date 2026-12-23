/**
 * Browser personal/customer cache cleanup utilities.
 * Removes only personal/customer/session-specific localStorage entries while
 * preserving UI preferences and master reference caches (nationalities, visa types, etc.).
 */

const PERSONAL_CACHE_EXACT_KEYS = [
  'cached_tasks_list',
  'cached_customers_list',
  'cached_job_seekers_list',
  'cached_users_list',
  'cached_sns_posts',
  'pending_orphan_uploads',
  'googleAccessToken',
  'googleTokenTimestamp',
] as const;

const PERSONAL_CACHE_KEY_PREFIXES = ['cached_profile_'] as const;

let personalCacheWriteBlocked = false;

export function setPersonalCacheWriteBlocked(blocked: boolean): void {
  personalCacheWriteBlocked = blocked;
}

export function isPersonalCacheWriteBlocked(): boolean {
  return personalCacheWriteBlocked;
}

/**
 * Removes all personal/customer/session keys from localStorage:
 * - cached_tasks_list
 * - cached_customers_list
 * - cached_job_seekers_list
 * - cached_users_list
 * - cached_profile_*
 * - cached_sns_posts
 * - pending_orphan_uploads
 * - googleAccessToken
 * - googleTokenTimestamp
 *
 * UI settings and master reference caches (visa_types, nationalities, etc.) are intentionally preserved.
 */
export function clearPersonalCache(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;

  try {
    for (const key of PERSONAL_CACHE_EXACT_KEYS) {
      localStorage.removeItem(key);
    }

    const prefixedKeysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && PERSONAL_CACHE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        prefixedKeysToRemove.push(key);
      }
    }

    for (const key of prefixedKeysToRemove) {
      localStorage.removeItem(key);
    }
  } catch (e) {
    console.warn('[clearPersonalCache] Failed to clear personal cache:', e);
  }
}

/**
 * Detects whether localStorage currently holds cached profile data belonging to a different account.
 */
export function hasOtherAccountPersonalCache(currentUid: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage || !currentUid) return false;

  try {
    const expectedProfileKey = `cached_profile_${currentUid}`;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('cached_profile_') && key !== expectedProfileKey) {
        return true;
      }
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Returns the number of pending orphan uploads stored in localStorage.
 */
export function getPendingOrphanUploadsCount(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;

  try {
    const raw = localStorage.getItem('pending_orphan_uploads');
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}
