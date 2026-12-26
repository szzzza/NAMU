import { collection, getDocs, query, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { PermissionScope, Task } from '../types';
import {
  can,
  getMenuScope,
  getRuntimeCurrentProfile,
  type PermissionCheckProfile,
} from './menuPermissionUtils';

export function getCurrentStaffUid(profile?: PermissionCheckProfile | null): string {
  const effectiveProfile = profile ?? getRuntimeCurrentProfile();
  return (effectiveProfile?.uid || auth.currentUser?.uid || '').trim();
}

export function getCurrentTaskScope(profile?: PermissionCheckProfile | null): PermissionScope {
  const effectiveProfile = profile ?? getRuntimeCurrentProfile();
  if (!effectiveProfile) {
    // Fail-safe: if profile hasn't been synced yet, assume 'own' to avoid unscoped collection scans
    return 'own';
  }
  return getMenuScope(effectiveProfile, 'task-list');
}

export function isOwnTaskScope(profile?: PermissionCheckProfile | null): boolean {
  return getCurrentTaskScope(profile) === 'own';
}

export function canCurrentUserEditPaymentDates(profile?: PermissionCheckProfile | null): boolean {
  const effectiveProfile = profile ?? getRuntimeCurrentProfile();
  if (!effectiveProfile) return false;
  return (
    effectiveProfile.role === 'admin' ||
    effectiveProfile.role === 'manager' ||
    can(effectiveProfile, 'finance-income', 'edit')
  );
}

export function canCurrentUserViewFinance(profile?: PermissionCheckProfile | null): boolean {
  const effectiveProfile = profile ?? getRuntimeCurrentProfile();
  if (!effectiveProfile) return false;
  return (
    effectiveProfile.role === 'admin' ||
    can(effectiveProfile, 'finance-income', 'view') ||
    can(effectiveProfile, 'finance-expense', 'view') ||
    can(effectiveProfile, 'finance-receivable', 'view') ||
    can(effectiveProfile, 'finance-settlement', 'view')
  );
}

/**
 * Fetches all tasks assigned to the current user using a single-field index query
 * (`where('assignedStaffId', '==', uid)`) with zero composite index requirements.
 * Satisfies `firestore.rules` for `own`-scope users without risking `permission-denied`.
 */
export async function fetchOwnTasksForCurrentUser(
  profile?: PermissionCheckProfile | null
): Promise<Array<{ id: string; data: Task }>> {
  const uid = getCurrentStaffUid(profile);
  if (!uid) return [];

  const q = query(collection(db, 'tasks'), where('assignedStaffId', '==', uid));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({
    id: d.id,
    data: { id: d.id, ...(d.data() as any) } as Task,
  }));
}
