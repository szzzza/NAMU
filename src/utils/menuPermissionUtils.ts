import { UserPermissions, UserProfile, UserRole } from '../types';
import type { FinanceTab } from '../types/finance';

export type FinanceMenuKey =
  | 'finance'
  | 'finance-income'
  | 'finance-expense'
  | 'finance-receivable'
  | 'finance-settlement';

export type ManagedMenuKey =
  | 'dashboard'
  | 'tasks'
  | 'task-list'
  | 'task-processing-log'
  | 'task-transfer'
  | 'immigration-tasks'
  | 'task-guide'
  | 'work-contacts'
  | 'customers'
  | 'customer-list'
  | 'consultation-log'
  | 'promotion'
  | 'sns'
  | FinanceMenuKey
  | 'settings'
  | 'adminSettings'
  | 'notification-settings';

export interface RolePermissionSettings {
  tasksViewMode?: 'all' | 'own';
  customersViewMode?: 'all' | 'own';
  calendarViewMode?: 'all' | 'own';
  menus?: Record<string, boolean>;
  dashboardCards?: Record<string, boolean>;
  [key: string]: any;
}

export type RolePermissionsMap = Partial<Record<UserRole, RolePermissionSettings>>;

export interface MenuPermissionNode {
  id: ManagedMenuKey;
  label: string;
  subItems?: Array<{ id: ManagedMenuKey; label: string }>;
}

export const FINANCE_SUB_MENU_KEYS: readonly FinanceMenuKey[] = [
  'finance-income',
  'finance-expense',
  'finance-receivable',
  'finance-settlement',
] as const;

export const FINANCE_MENU_KEYS: readonly FinanceMenuKey[] = [
  'finance',
  ...FINANCE_SUB_MENU_KEYS,
] as const;

export const MENU_PERMISSION_TREE: readonly MenuPermissionNode[] = [
  { id: 'dashboard', label: '대시보드' },
  {
    id: 'tasks',
    label: '업무관리',
    subItems: [
      { id: 'task-list', label: '업무목록' },
      { id: 'immigration-tasks', label: '출입국 업무' },
      { id: 'task-transfer', label: '업무이관' },
      { id: 'task-guide', label: '업무톡톡' },
      { id: 'work-contacts', label: '업무연락처' },
      { id: 'task-processing-log', label: '업무처리부' },
    ],
  },
  {
    id: 'customers',
    label: '고객관리',
    subItems: [
      { id: 'customer-list', label: '고객목록' },
      { id: 'consultation-log', label: '상담일지' },
    ],
  },
  {
    id: 'promotion',
    label: '홍보관리',
    subItems: [{ id: 'sns', label: 'SNS 콘텐츠' }],
  },
  {
    id: 'finance',
    label: '재무관리',
    subItems: [
      { id: 'finance-income', label: '수입관리' },
      { id: 'finance-expense', label: '지출관리' },
      { id: 'finance-receivable', label: '미수금관리' },
      { id: 'finance-settlement', label: '정산현황' },
    ],
  },
  {
    id: 'settings',
    label: '설정',
    subItems: [
      { id: 'notification-settings', label: '알림설정' },
      { id: 'adminSettings', label: '관리자 설정' },
    ],
  },
] as const;

export const ALL_MANAGED_MENU_KEYS: readonly ManagedMenuKey[] = MENU_PERMISSION_TREE.flatMap(
  (node) => [node.id, ...(node.subItems ? node.subItems.map((sub) => sub.id) : [])]
);

export const MENU_CHILDREN_MAP: Record<string, readonly ManagedMenuKey[]> =
  MENU_PERMISSION_TREE.reduce<Record<string, readonly ManagedMenuKey[]>>((acc, node) => {
    if (node.subItems && node.subItems.length > 0) {
      acc[node.id] = node.subItems.map((sub) => sub.id);
    }
    return acc;
  }, {});

export const MENU_PARENT_MAP: Record<string, ManagedMenuKey> = MENU_PERMISSION_TREE.reduce<
  Record<string, ManagedMenuKey>
>((acc, node) => {
  if (node.subItems) {
    node.subItems.forEach((sub) => {
      acc[sub.id] = node.id;
    });
  }
  return acc;
}, {});

export const FINANCE_TAB_ORDER: readonly FinanceTab[] = [
  'income',
  'expense',
  'receivables',
  'settlement',
] as const;

export const FINANCE_TAB_TO_MENU_KEY: Record<FinanceTab, FinanceMenuKey> = {
  income: 'finance-income',
  expense: 'finance-expense',
  receivables: 'finance-receivable',
  settlement: 'finance-settlement',
};

export const FINANCE_TAB_TO_NAV_ID: Record<FinanceTab, FinanceMenuKey> = {
  income: 'finance-income',
  expense: 'finance-expense',
  receivables: 'finance-receivable',
  settlement: 'finance-settlement',
};

export const FINANCE_NAV_ID_TO_TAB: Record<string, FinanceTab> = {
  'finance-income': 'income',
  'finance-expense': 'expense',
  'finance-receivable': 'receivables',
  'finance-settlement': 'settlement',
};

/**
 * Unified default menu permissions per role.
 * - Unregistered finance permissions for `employee` (or unknown roles) strictly default to `false`.
 * - Non-finance menu defaults preserve existing behavior across all roles.
 */
export function getDefaultMenusForRole(role?: UserRole | string | null): Record<string, boolean> {
  const isAdmin = role === 'admin';
  const isAdminOrManager = role === 'admin' || role === 'manager';

  return {
    dashboard: true,
    tasks: true,
    'task-list': true,
    'task-processing-log': true,
    'task-transfer': true,
    'immigration-tasks': true,
    'task-guide': true,
    'work-contacts': true,
    customers: true,
    'customer-list': true,
    'consultation-log': true,
    promotion: true,
    sns: true,
    finance: isAdminOrManager,
    'finance-income': isAdminOrManager,
    'finance-expense': isAdminOrManager,
    'finance-receivable': isAdminOrManager,
    'finance-settlement': isAdminOrManager,
    settings: true,
    adminSettings: isAdmin,
    'notification-settings': true,
  };
}

export function getDefaultDashboardCardsForRole(
  role?: UserRole | string | null
): Record<string, boolean> {
  const isAdmin = role === 'admin';
  return {
    totalCustomers: true,
    monthlyCustomers: !isAdmin,
    activeTasks: true,
    completedTasks: true,
    revenue: isAdmin,
    expectedSalary: false,
  };
}

export function getDefaultRolePermissionSettings(role: UserRole): RolePermissionSettings {
  const viewMode: 'all' | 'own' = role === 'employee' ? 'own' : 'all';
  return {
    tasksViewMode: viewMode,
    customersViewMode: viewMode,
    calendarViewMode: viewMode,
    menus: getDefaultMenusForRole(role),
    dashboardCards: getDefaultDashboardCardsForRole(role),
  };
}

export function getDefaultRolePermissionsMap(): Record<UserRole, RolePermissionSettings> {
  return {
    admin: getDefaultRolePermissionSettings('admin'),
    manager: getDefaultRolePermissionSettings('manager'),
    employee: getDefaultRolePermissionSettings('employee'),
  };
}

/**
 * Merges saved role menu settings with role defaults so AdminSettings UI
 * and runtime permission checks evaluate identical effective boolean values.
 * Enforces parent-blocks-children consistency without discarding unknown keys.
 */
export function buildEffectiveMenusForRole(
  role: UserRole,
  savedMenus?: Record<string, boolean> | null
): Record<string, boolean> {
  const defaults = getDefaultMenusForRole(role);
  const result: Record<string, boolean> = {};

  if (savedMenus && typeof savedMenus === 'object') {
    Object.entries(savedMenus).forEach(([key, val]) => {
      if (typeof val === 'boolean') {
        result[key] = val;
      }
    });
  }

  ALL_MANAGED_MENU_KEYS.forEach((key) => {
    if (typeof savedMenus?.[key] === 'boolean') {
      result[key] = savedMenus[key];
    } else {
      result[key] = defaults[key] ?? false;
    }
  });

  if (role !== 'admin') {
    result.adminSettings = false;
  }

  // Enforce parent-child hierarchy: parent === false blocks all children
  Object.entries(MENU_CHILDREN_MAP).forEach(([parentKey, children]) => {
    if (result[parentKey] === false) {
      children.forEach((childKey) => {
        result[childKey] = false;
      });
    } else if (children.every((childKey) => result[childKey] === false)) {
      result[parentKey] = false;
    }
  });

  return result;
}

export function normalizeRolePermissionSettings(
  role: UserRole,
  saved?: RolePermissionSettings | null
): RolePermissionSettings {
  const defaults = getDefaultRolePermissionSettings(role);
  return {
    ...(saved || {}),
    tasksViewMode: saved?.tasksViewMode || defaults.tasksViewMode,
    customersViewMode: saved?.customersViewMode || defaults.customersViewMode,
    calendarViewMode: saved?.calendarViewMode || defaults.calendarViewMode,
    menus: buildEffectiveMenusForRole(role, saved?.menus),
    dashboardCards: {
      ...defaults.dashboardCards,
      ...(saved?.dashboardCards || {}),
    },
  };
}

/**
 * Normalizes menu permissions right before persisting to Firestore so every managed menu key
 * (including `finance` and its sub-menus) is explicitly saved as boolean `true` or `false`,
 * while preserving any unrelated custom keys.
 */
export function normalizeMenuPermissionsForSave(
  menus: Record<string, boolean> | undefined | null,
  role: UserRole,
  existingMenus?: Record<string, boolean> | null
): Record<string, boolean> {
  const defaults = getDefaultMenusForRole(role);
  const normalized: Record<string, boolean> = {};

  if (existingMenus && typeof existingMenus === 'object') {
    Object.entries(existingMenus).forEach(([key, val]) => {
      if (typeof val === 'boolean') {
        normalized[key] = val;
      }
    });
  }

  if (menus && typeof menus === 'object') {
    Object.entries(menus).forEach(([key, val]) => {
      if (typeof val === 'boolean') {
        normalized[key] = val;
      }
    });
  }

  ALL_MANAGED_MENU_KEYS.forEach((key) => {
    if (typeof menus?.[key] === 'boolean') {
      normalized[key] = menus[key];
    } else if (typeof existingMenus?.[key] === 'boolean') {
      normalized[key] = existingMenus[key];
    } else {
      normalized[key] = defaults[key] ?? false;
    }
  });

  if (role !== 'admin') {
    normalized.adminSettings = false;
  }

  // Enforce hierarchy consistency on save
  Object.entries(MENU_CHILDREN_MAP).forEach(([parentKey, children]) => {
    if (normalized[parentKey] === false) {
      children.forEach((childKey) => {
        normalized[childKey] = false;
      });
    } else if (children.every((childKey) => normalized[childKey] === false)) {
      normalized[parentKey] = false;
    }
  });

  return normalized;
}

/**
 * Merges role-level permission changes onto an existing user's `permissions` object
 * without deleting unrelated user-level permission fields (e.g. `customers`, `tasks`, `sns`,
 * or custom menu/dashboardCard keys).
 */
export function mergeUserPermissionsForRoleUpdate(
  existingPermissions: UserPermissions | Record<string, any> | undefined | null,
  roleSettings: RolePermissionSettings,
  role: UserRole
): UserPermissions {
  const existing = (existingPermissions || {}) as Record<string, any>;
  const defaults = getDefaultRolePermissionSettings(role);
  const normalizedMenus = normalizeMenuPermissionsForSave(
    roleSettings.menus,
    role,
    existing.menus
  );

  const mergedDashboardCards: Record<string, boolean> = {
    ...(defaults.dashboardCards || {}),
    ...(existing.dashboardCards && typeof existing.dashboardCards === 'object'
      ? existing.dashboardCards
      : {}),
    ...(roleSettings.dashboardCards && typeof roleSettings.dashboardCards === 'object'
      ? roleSettings.dashboardCards
      : {}),
  };

  return {
    customers: existing.customers || (role === 'admin' ? 'write' : 'read'),
    tasks: existing.tasks || (role === 'admin' ? 'write' : 'read'),
    sns: existing.sns || (role === 'admin' ? 'write' : 'read'),
    ...existing,
    tasksViewMode: roleSettings.tasksViewMode || existing.tasksViewMode || defaults.tasksViewMode,
    customersViewMode:
      roleSettings.customersViewMode || existing.customersViewMode || defaults.customersViewMode,
    calendarViewMode:
      roleSettings.calendarViewMode || existing.calendarViewMode || defaults.calendarViewMode,
    menus: normalizedMenus,
    dashboardCards: mergedDashboardCards,
  };
}

/**
 * Resolves the raw boolean permission for a single menu key before parent/child checks.
 * Precedence:
 * 1. Explicit boolean on `profile.permissions.menus[menuKey]`
 * 2. Explicit boolean on `rolePermissionsMap[profile.role].menus[menuKey]`
 * 3. Unified role default (`getDefaultMenusForRole(profile.role)[menuKey] ?? false`)
 */
export function resolveRawMenuPermission(
  profile: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  menuKey: string,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  if (!profile) return false;

  const userMenus = profile.permissions?.menus;
  if (userMenus && typeof userMenus[menuKey] === 'boolean') {
    return userMenus[menuKey];
  }

  const roleMenus = rolePermissionsMap?.[profile.role]?.menus;
  if (roleMenus && typeof roleMenus[menuKey] === 'boolean') {
    return roleMenus[menuKey];
  }

  const defaults = getDefaultMenusForRole(profile.role);
  return defaults[menuKey] ?? false;
}

function isOwnMenuAllowed(
  profile: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  menuKey: string,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  if (!profile) return false;
  if (menuKey === 'adminSettings' && profile.role !== 'admin') return false;
  return resolveRawMenuPermission(profile, menuKey, rolePermissionsMap);
}

/**
 * Evaluates effective menu access with strict parent-child hierarchy enforcement:
 * - Explicit `false` always denies access.
 * - If a parent menu is blocked, ALL descendant menus are denied.
 * - If all children of a parent menu are blocked, the parent menu is denied.
 */
export function canAccessMenu(
  profile: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  menuKey: string,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  if (!profile) return false;

  // Walk up ancestor chain first: parent blocked => all descendants blocked
  let parentKey: string | undefined = MENU_PARENT_MAP[menuKey];
  while (parentKey) {
    if (!isOwnMenuAllowed(profile, parentKey, rolePermissionsMap)) {
      return false;
    }
    parentKey = MENU_PARENT_MAP[parentKey];
  }

  if (!isOwnMenuAllowed(profile, menuKey, rolePermissionsMap)) {
    return false;
  }

  // If this is a parent menu, require at least one accessible child
  const children = MENU_CHILDREN_MAP[menuKey];
  if (children && children.length > 0) {
    return children.some((childKey) => isOwnMenuAllowed(profile, childKey, rolePermissionsMap));
  }

  return true;
}

/**
 * Maps any App `NavItem` identifier to its canonical menu permission key.
 */
export function mapNavIdToMenuKey(navId: string): string {
  if (
    navId === 'immigration-tasks' ||
    navId === 'immigration-tasks-requirements' ||
    navId === 'immigration-tasks-points-calculator' ||
    navId === 'immigration-tasks-jobs-category' ||
    navId === 'immigration-tasks-jobs' ||
    navId === 'immigration-tasks-foreigners'
  ) {
    return 'immigration-tasks';
  }

  if (
    navId === 'task-guide' ||
    navId === 'guide-visa' ||
    navId === 'guide-permit' ||
    navId === 'guide-corp' ||
    navId === 'guide-land' ||
    navId === 'guide-etc'
  ) {
    return 'task-guide';
  }

  if (
    navId === 'admin-settings' ||
    navId === 'admin-settings-users' ||
    navId === 'admin-settings-visa' ||
    navId === 'admin-settings-templates' ||
    navId === 'admin-settings-dashboard' ||
    navId === 'admin-settings-ocr' ||
    navId === 'admin-settings-data'
  ) {
    return 'adminSettings';
  }

  return navId;
}

export function canAccessNavItem(
  profile: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  navId: string,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  if (!profile || !navId) return false;
  const menuKey = mapNavIdToMenuKey(navId);
  return canAccessMenu(profile, menuKey, rolePermissionsMap);
}

export function getAllowedFinanceTabs(
  profile: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  rolePermissionsMap?: RolePermissionsMap | null
): FinanceTab[] {
  if (!profile) return [];
  if (!canAccessMenu(profile, 'finance', rolePermissionsMap)) return [];

  return FINANCE_TAB_ORDER.filter((tab) =>
    canAccessMenu(profile, FINANCE_TAB_TO_MENU_KEY[tab], rolePermissionsMap)
  );
}

export function hasAnyFinanceAccess(
  profile: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  return getAllowedFinanceTabs(profile, rolePermissionsMap).length > 0;
}

/**
 * Resolves a requested navigation target into an authorized concrete NavItem,
 * or returns `null` if access is denied.
 * - Navigating to a parent container (e.g. `'finance'`, `'tasks'`) automatically selects
 *   its first authorized child screen.
 */
export function resolveAuthorizedNavTarget(
  profile: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  navId: string,
  rolePermissionsMap?: RolePermissionsMap | null
): string | null {
  if (!profile || !navId) return null;

  if (navId === 'finance') {
    const allowedTabs = getAllowedFinanceTabs(profile, rolePermissionsMap);
    return allowedTabs.length > 0 ? FINANCE_TAB_TO_NAV_ID[allowedTabs[0]] : null;
  }

  if (navId === 'tasks') {
    if (!canAccessMenu(profile, 'tasks', rolePermissionsMap)) return null;
    const taskNavOrder: Array<{ menuKey: ManagedMenuKey; navId: string }> = [
      { menuKey: 'task-list', navId: 'task-list' },
      { menuKey: 'immigration-tasks', navId: 'immigration-tasks-requirements' },
      { menuKey: 'task-transfer', navId: 'task-transfer' },
      { menuKey: 'task-guide', navId: 'guide-visa' },
      { menuKey: 'work-contacts', navId: 'work-contacts' },
      { menuKey: 'task-processing-log', navId: 'task-processing-log' },
    ];
    const firstAllowed = taskNavOrder.find((item) =>
      canAccessMenu(profile, item.menuKey, rolePermissionsMap)
    );
    return firstAllowed ? firstAllowed.navId : null;
  }

  if (navId === 'customers') {
    if (!canAccessMenu(profile, 'customers', rolePermissionsMap)) return null;
    if (canAccessMenu(profile, 'customer-list', rolePermissionsMap)) return 'customer-list';
    if (canAccessMenu(profile, 'consultation-log', rolePermissionsMap)) return 'consultation-log';
    return null;
  }

  if (navId === 'promotion') {
    return canAccessMenu(profile, 'sns', rolePermissionsMap) ? 'sns' : null;
  }

  if (navId === 'settings') {
    if (!canAccessMenu(profile, 'settings', rolePermissionsMap)) return null;
    if (canAccessMenu(profile, 'notification-settings', rolePermissionsMap)) {
      return 'notification-settings';
    }
    if (canAccessMenu(profile, 'adminSettings', rolePermissionsMap)) return 'admin-settings-users';
    return null;
  }

  if (navId === 'admin-settings') {
    return canAccessMenu(profile, 'adminSettings', rolePermissionsMap) ? 'admin-settings-users' : null;
  }

  return canAccessNavItem(profile, navId, rolePermissionsMap) ? navId : null;
}

const FALLBACK_NAV_CANDIDATES: readonly string[] = [
  'dashboard',
  'task-list',
  'immigration-tasks-requirements',
  'task-transfer',
  'guide-visa',
  'work-contacts',
  'task-processing-log',
  'customer-list',
  'consultation-log',
  'sns',
  'finance-income',
  'finance-expense',
  'finance-receivable',
  'finance-settlement',
  'notification-settings',
  'admin-settings-users',
] as const;

/**
 * Returns the first accessible navigation screen for the user (used for automatic redirect
 * when a currently active menu's permission is revoked or unavailable).
 */
export function getFirstAccessibleNav(
  profile: Pick<UserProfile, 'role' | 'permissions'> | null | undefined,
  rolePermissionsMap?: RolePermissionsMap | null
): string {
  if (!profile) return 'dashboard';

  for (const candidate of FALLBACK_NAV_CANDIDATES) {
    if (canAccessNavItem(profile, candidate, rolePermissionsMap)) {
      return candidate;
    }
  }

  return 'dashboard';
}
