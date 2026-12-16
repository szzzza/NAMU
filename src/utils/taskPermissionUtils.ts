import { Task, UserProfile } from "../types";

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
 * Task edit permission:
 * - admin & manager: can edit all tasks regardless of assignee
 * - employee: can create new tasks or edit only tasks assigned to themselves
 */
export const canEditTaskForProfile = (
  profile: TaskPermissionProfile,
  task: Task | null,
): boolean => {
  if (profile.role === "admin" || profile.role === "manager") return true;
  return isOwnTaskForProfile(profile, task);
};

/**
 * Task delete permission (strictly separated from edit permission):
 * - admin: can delete any task
 * - manager & employee: can only delete tasks assigned to themselves (no expansion)
 */
export const canDeleteTaskForProfile = (
  profile: TaskPermissionProfile,
  task: Task | null,
): boolean => {
  if (!task) return false;
  if (profile.role === "admin") return true;
  return isOwnTaskForProfile(profile, task);
};

/**
 * Task document action permission (e.g. 위임계약서 작성, 업무처리부 작성):
 * - Preserves existing baseline: admin or assigned staff only
 */
export const canUseTaskDocumentsForProfile = (
  profile: TaskPermissionProfile,
  task: Task | null,
): boolean => {
  if (!task) return false;
  if (profile.role === "admin") return true;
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
 * Effective task list visibility scope within Task Management (TaskList) only:
 * - admin & manager: always view all tasks in Task Management without mutating stored permissions
 * - employee: preserves existing profile.permissions.tasksViewMode (defaulting to "own")
 */
export const getEffectiveTasksViewMode = (
  profile: Pick<UserProfile, "role" | "permissions">,
): "all" | "own" => {
  if (profile.role === "admin" || profile.role === "manager") {
    return "all";
  }
  return profile.permissions?.tasksViewMode || "own";
};
