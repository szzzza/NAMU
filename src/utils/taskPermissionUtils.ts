import { Task, UserProfile } from "../types";
import {
  can,
  getMenuScope,
  isActionExplicitlyConfigured,
  PermissionCheckOptions,
} from "./menuPermissionUtils";

export type TaskPermissionProfile = Pick<
  UserProfile,
  "uid" | "displayName" | "role" | "permissions"
>;

/**
 * Checks whether the task is assigned to the given user profile.
 */
export const isOwnTaskForProfile = (
  profile: TaskPermissionProfile,
  task: Task | null,
): boolean => {
  if (!task) return true;
  return (
    task.assignedStaffId === profile.uid ||
    task.assignedStaffName === profile.displayName
  );
};

/**
 * Task edit/create permission via unified `can()`:
 * - admin: always allowed
 * - task === null: checks `can(profile, 'task-list', 'create')`
 * - existing task: checks `can(profile, 'task-list', 'edit')` and respects scope
 */
export const canEditTaskForProfile = (
  profile: TaskPermissionProfile,
  task: Task | null,
  options?: PermissionCheckOptions,
): boolean => {
  if (profile.role === "admin") return true;
  if (!task) return can(profile, "task-list", "create", options);
  if (!can(profile, "task-list", "edit", options)) return false;

  const scope = getMenuScope(profile, "task-list", options);
  if (scope === "all") return true;
  return isOwnTaskForProfile(profile, task);
};

/**
 * Task delete permission via unified `can()`:
 * - admin: always allowed
 * - manager: preserves legacy own-only delete until `task-list.delete` is explicitly configured
 * - employee: checks `can(profile, 'task-list', 'delete')` and respects scope
 */
export const canDeleteTaskForProfile = (
  profile: TaskPermissionProfile,
  task: Task | null,
  options?: PermissionCheckOptions,
): boolean => {
  if (!task) return false;
  if (profile.role === "admin") return true;
  if (!can(profile, "task-list", "delete", options)) return false;

  const scope = getMenuScope(profile, "task-list", options);
  if (
    profile.role === "manager" &&
    !isActionExplicitlyConfigured(profile, "task-list", "delete", options)
  ) {
    return isOwnTaskForProfile(profile, task);
  }
  if (scope === "all") return true;
  return isOwnTaskForProfile(profile, task);
};

/**
 * Task document action permission (e.g. 위임계약서 작성, 업무처리부 작성):
 * - Requires task edit or export access and preserves baseline ownership check
 */
export const canUseTaskDocumentsForProfile = (
  profile: TaskPermissionProfile,
  task: Task | null,
  options?: PermissionCheckOptions,
): boolean => {
  if (!task) return false;
  if (profile.role === "admin") return true;
  if (
    !can(profile, "task-list", "edit", options) &&
    !can(profile, "task-list", "export", options)
  ) {
    return false;
  }
  return isOwnTaskForProfile(profile, task);
};

/**
 * Fee & payment (계약금/잔금/수임료) management permission:
 * - admin & manager: allowed
 * - employee: not allowed
 */
export const canManageTaskFeeForProfile = (
  profile: Pick<UserProfile, "role">,
): boolean => {
  return profile.role === "admin" || profile.role === "manager";
};

/**
 * Effective task list visibility scope within Task Management (TaskList):
 * Delegates to unified `getMenuScope(profile, 'task-list')`.
 * - admin: always `'all'`
 * - manager / employee: respects override -> role action scope -> saved `tasksViewMode` -> default
 */
export const getEffectiveTasksViewMode = (
  profile: Pick<UserProfile, "uid" | "role" | "permissions">,
  options?: PermissionCheckOptions,
): "all" | "own" => {
  return getMenuScope(profile, "task-list", options);
};
