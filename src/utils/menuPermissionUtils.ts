import {
  ActionOverrideValue,
  MenuActionOverride,
  MenuActionPermission,
  PermissionAction,
  PermissionScope,
  ScopeOverrideValue,
  UserPermissionOverrides,
  UserPermissionOverridesMap,
  UserPermissions,
  UserProfile,
  UserRole,
} from '../types';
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
  actions?: Record<string, MenuActionPermission>;
  dashboardCards?: Record<string, boolean>;
  [key: string]: any;
}

export type RolePermissionsMap = Partial<Record<UserRole, RolePermissionSettings>>;

export interface MenuPermissionNode {
  id: ManagedMenuKey;
  label: string;
  subItems?: Array<{ id: ManagedMenuKey; label: string }>;
}

export interface MenuActionCapabilities {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
  export: boolean;
  scope: boolean;
}

export interface PermissionCheckOptions {
  rolePermissionsMap?: RolePermissionsMap | null;
  userOverrides?: UserPermissionOverrides | null;
  userOverridesMap?: UserPermissionOverridesMap | null;
}

export type PermissionCheckProfile = Pick<UserProfile, 'uid' | 'role' | 'permissions'>;

export const PERMISSION_ACTIONS: readonly PermissionAction[] = [
  'view',
  'create',
  'edit',
  'delete',
  'export',
] as const;

export const PERMISSION_ACTION_LABELS: Record<PermissionAction | 'scope', string> = {
  view: '보기',
  create: '등록',
  edit: '수정',
  delete: '삭제',
  export: '내보내기',
  scope: '범위',
};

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
      { id: 'immigration-tasks', label: '출입국(VISA)·구인구직' },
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

/**
 * Declares which actions and scope apply to each menu.
 * Unsupported cells render as "-" in the permission settings matrix.
 */
export const MENU_ACTION_CAPABILITIES: Record<ManagedMenuKey, MenuActionCapabilities> = {
  dashboard: { view: true, create: false, edit: false, delete: false, export: false, scope: false },

  tasks: { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  'task-list': { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  'immigration-tasks': { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  'task-transfer': { view: true, create: true, edit: true, delete: true, export: false, scope: true },
  'task-guide': { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  'work-contacts': { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  'task-processing-log': { view: true, create: true, edit: true, delete: true, export: true, scope: true },

  customers: { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  'customer-list': { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  'consultation-log': { view: true, create: true, edit: true, delete: true, export: true, scope: true },

  promotion: { view: true, create: true, edit: true, delete: true, export: false, scope: false },
  sns: { view: true, create: true, edit: true, delete: true, export: false, scope: false },

  finance: { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  'finance-income': { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  'finance-expense': { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  'finance-receivable': { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  'finance-settlement': { view: true, create: false, edit: false, delete: false, export: true, scope: true },

  settings: { view: true, create: true, edit: true, delete: true, export: false, scope: false },
  'notification-settings': { view: true, create: false, edit: true, delete: false, export: false, scope: false },
  adminSettings: { view: true, create: true, edit: true, delete: true, export: false, scope: false },
};

export function getMenuCapabilities(menuKey: string): MenuActionCapabilities {
  return (
    MENU_ACTION_CAPABILITIES[menuKey as ManagedMenuKey] || {
      view: true,
      create: false,
      edit: false,
      delete: false,
      export: false,
      scope: false,
    }
  );
}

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

const TASK_SCOPED_MENUS = new Set<string>([
  'task-list',
  'task-transfer',
  'task-processing-log',
]);

const CUSTOMER_SCOPED_MENUS = new Set<string>(['customer-list', 'consultation-log']);

// ---------------------------------------------------------------------------
// Live runtime store (synced from App.tsx snapshots so `can(profile, menu, action)`
// works everywhere without needing extra props threaded through every modal).
// ---------------------------------------------------------------------------
let runtimeRolePermissionsMap: RolePermissionsMap = {};
let runtimeUserOverridesMap: UserPermissionOverridesMap = {};
let runtimeCurrentProfile: PermissionCheckProfile | null = null;

export function setRuntimePermissionSources(
  roleMap?: RolePermissionsMap | null,
  overridesMap?: UserPermissionOverridesMap | null,
  currentProfile?: PermissionCheckProfile | null
): void {
  if (roleMap !== undefined) {
    runtimeRolePermissionsMap = roleMap || {};
  }
  if (overridesMap !== undefined) {
    runtimeUserOverridesMap = overridesMap || {};
  }
  if (currentProfile !== undefined) {
    runtimeCurrentProfile = currentProfile || null;
  }
}

export function getRuntimeCurrentProfile(): PermissionCheckProfile | null {
  return runtimeCurrentProfile;
}

export function getRuntimeRolePermissionsMap(): RolePermissionsMap {
  return runtimeRolePermissionsMap;
}

export function getRuntimeUserOverridesMap(): UserPermissionOverridesMap {
  return runtimeUserOverridesMap;
}

function getEffectiveRoleMap(options?: PermissionCheckOptions): RolePermissionsMap {
  return options?.rolePermissionsMap ?? runtimeRolePermissionsMap;
}

function getEffectiveUserOverrides(
  profile: Pick<UserProfile, 'role' | 'permissions'> & { uid?: string },
  options?: PermissionCheckOptions
): UserPermissionOverrides | null {
  if (options?.userOverrides) return options.userOverrides;
  const uid = profile.uid;
  if (uid && options?.userOverridesMap?.[uid]) return options.userOverridesMap[uid];
  if (uid && runtimeUserOverridesMap?.[uid]) return runtimeUserOverridesMap[uid];
  return null;
}

// ---------------------------------------------------------------------------
// Defaults (strictly match existing app behavior before migration)
// ---------------------------------------------------------------------------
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

export function getDefaultMenuActionsForRole(
  role?: UserRole | string | null
): Record<string, MenuActionPermission> {
  const isAdmin = role === 'admin';
  const isAdminOrManager = role === 'admin' || role === 'manager';
  const defaultScope: PermissionScope = role === 'employee' ? 'own' : 'all';

  return {
    dashboard: { view: true },
    tasks: {
      view: true,
      create: true,
      edit: true,
      delete: true,
      export: true,
      scope: defaultScope,
    },
    'task-list': {
      view: true,
      create: true,
      edit: true,
      delete: true,
      export: true,
      scope: defaultScope,
    },
    'immigration-tasks': {
      view: true,
      create: true,
      edit: true,
      delete: true,
      export: true,
      scope: 'all',
    },
    'task-transfer': {
      view: true,
      create: true,
      edit: true,
      delete: true,
      scope: defaultScope,
    },
    'task-guide': {
      view: true,
      create: true,
      edit: true,
      delete: true,
      export: true,
    },
    'work-contacts': {
      view: true,
      create: true,
      edit: true,
      delete: isAdminOrManager,
      export: true,
    },
    'task-processing-log': {
      view: true,
      create: true,
      edit: true,
      delete: true,
      export: true,
      scope: defaultScope,
    },
    customers: {
      view: true,
      create: true,
      edit: true,
      delete: isAdminOrManager,
      export: true,
      scope: defaultScope,
    },
    'customer-list': {
      view: true,
      create: true,
      edit: true,
      delete: isAdminOrManager,
      export: true,
      scope: defaultScope,
    },
    'consultation-log': {
      view: true,
      create: true,
      edit: true,
      delete: true,
      export: true,
      scope: defaultScope,
    },
    promotion: {
      view: true,
      create: true,
      edit: true,
      delete: true,
    },
    sns: {
      view: true,
      create: true,
      edit: true,
      delete: true,
    },
    finance: {
      view: isAdminOrManager,
      create: isAdminOrManager,
      edit: isAdminOrManager,
      delete: isAdminOrManager,
      export: isAdminOrManager,
      scope: isAdminOrManager ? 'all' : 'own',
    },
    'finance-income': {
      view: isAdminOrManager,
      create: isAdminOrManager,
      edit: isAdminOrManager,
      delete: isAdminOrManager,
      export: isAdminOrManager,
    },
    'finance-expense': {
      view: isAdminOrManager,
      create: isAdminOrManager,
      edit: isAdminOrManager,
      delete: isAdminOrManager,
      export: isAdminOrManager,
    },
    'finance-receivable': {
      view: isAdminOrManager,
      create: isAdminOrManager,
      edit: isAdminOrManager,
      delete: isAdminOrManager,
      export: isAdminOrManager,
    },
    'finance-settlement': {
      view: isAdminOrManager,
      export: isAdminOrManager,
      scope: isAdminOrManager ? 'all' : 'own',
    },
    settings: {
      view: true,
      create: isAdmin,
      edit: true,
      delete: isAdmin,
    },
    'notification-settings': {
      view: true,
      edit: true,
    },
    adminSettings: {
      view: isAdmin,
      create: isAdmin,
      edit: isAdmin,
      delete: isAdmin,
    },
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
    actions: getDefaultMenuActionsForRole(role),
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

// ---------------------------------------------------------------------------
// Normalization & hierarchy enforcement
// ---------------------------------------------------------------------------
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

export function buildEffectiveActionsForRole(
  role: UserRole,
  savedActions?: Record<string, MenuActionPermission> | null,
  savedMenus?: Record<string, boolean> | null,
  legacyViewModes?: {
    tasksViewMode?: 'all' | 'own';
    customersViewMode?: 'all' | 'own';
  }
): Record<string, MenuActionPermission> {
  const defaultActions = getDefaultMenuActionsForRole(role);
  const effectiveMenus = buildEffectiveMenusForRole(role, savedMenus);
  const result: Record<string, MenuActionPermission> = {};

  ALL_MANAGED_MENU_KEYS.forEach((key) => {
    const caps = getMenuCapabilities(key);
    const def = defaultActions[key] || { view: true };
    const saved = savedActions?.[key];
    const entry: MenuActionPermission = {};

    // View strictly inherits from savedActions -> savedMenus -> role default
    if (typeof saved?.view === 'boolean') {
      entry.view = saved.view;
    } else {
      entry.view = effectiveMenus[key] ?? def.view ?? false;
    }

    if (role === 'admin') {
      PERMISSION_ACTIONS.forEach((act) => {
        if (caps[act]) entry[act] = true;
      });
      if (caps.scope) entry.scope = 'all';
      result[key] = entry;
      return;
    }

    // Enforce adminSettings always denied for non-admin
    if (key === 'adminSettings') {
      PERMISSION_ACTIONS.forEach((act) => {
        if (caps[act]) entry[act] = false;
      });
      result[key] = entry;
      return;
    }

    (['create', 'edit', 'delete', 'export'] as const).forEach((act) => {
      if (!caps[act]) return;
      if (entry.view === false) {
        entry[act] = false;
      } else if (typeof saved?.[act] === 'boolean') {
        entry[act] = saved[act];
      } else {
        entry[act] = def[act] ?? false;
      }
    });

    if (caps.scope) {
      if (saved?.scope === 'own' || saved?.scope === 'all') {
        entry.scope = saved.scope;
      } else if (TASK_SCOPED_MENUS.has(key) && legacyViewModes?.tasksViewMode) {
        entry.scope = legacyViewModes.tasksViewMode;
      } else if (CUSTOMER_SCOPED_MENUS.has(key) && legacyViewModes?.customersViewMode) {
        entry.scope = legacyViewModes.customersViewMode;
      } else {
        entry.scope = def.scope || (role === 'employee' ? 'own' : 'all');
      }
    }

    result[key] = entry;
  });

  // Sync parent rows with their children
  if (role !== 'admin') {
    Object.entries(MENU_CHILDREN_MAP).forEach(([parentKey, children]) => {
      const parentCaps = getMenuCapabilities(parentKey);
      const parentEntry: MenuActionPermission = { ...(result[parentKey] || {}) };

      if (parentEntry.view === false) {
        children.forEach((childKey) => {
          const childCaps = getMenuCapabilities(childKey);
          const childEntry = result[childKey] || {};
          PERMISSION_ACTIONS.forEach((act) => {
            if (childCaps[act]) childEntry[act] = false;
          });
          result[childKey] = childEntry;
        });
        PERMISSION_ACTIONS.forEach((act) => {
          if (parentCaps[act]) parentEntry[act] = false;
        });
      } else {
        const anyChildView = children.some((c) => result[c]?.view === true);
        parentEntry.view = anyChildView;
        (['create', 'edit', 'delete', 'export'] as const).forEach((act) => {
          if (!parentCaps[act]) return;
          const supporting = children.filter((c) => getMenuCapabilities(c)[act]);
          parentEntry[act] = supporting.some((c) => result[c]?.[act] === true);
        });
        if (parentCaps.scope) {
          const supporting = children.filter((c) => getMenuCapabilities(c).scope);
          parentEntry.scope = supporting.every((c) => result[c]?.scope === 'all')
            ? 'all'
            : 'own';
        }
      }

      result[parentKey] = parentEntry;
    });
  }

  return result;
}

export function normalizeRolePermissionSettings(
  role: UserRole,
  saved?: RolePermissionSettings | null
): RolePermissionSettings {
  const defaults = getDefaultRolePermissionSettings(role);
  const tasksViewMode = saved?.tasksViewMode || defaults.tasksViewMode;
  const customersViewMode = saved?.customersViewMode || defaults.customersViewMode;
  const calendarViewMode = saved?.calendarViewMode || defaults.calendarViewMode;
  const actions = buildEffectiveActionsForRole(role, saved?.actions, saved?.menus, {
    tasksViewMode,
    customersViewMode,
  });
  // Derive menus cleanly from effective actions so both stay 100% consistent
  const derivedMenus: Record<string, boolean> = { ...(saved?.menus || {}) };
  ALL_MANAGED_MENU_KEYS.forEach((key) => {
    derivedMenus[key] = actions[key]?.view === true;
  });

  return {
    ...(saved || {}),
    tasksViewMode,
    customersViewMode,
    calendarViewMode,
    menus: buildEffectiveMenusForRole(role, derivedMenus),
    actions,
    dashboardCards: {
      ...defaults.dashboardCards,
      ...(saved?.dashboardCards || {}),
    },
  };
}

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
 * without deleting unrelated user-level fields or touching separate `userPermissionOverrides`.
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
  const normalizedActions = buildEffectiveActionsForRole(role, roleSettings.actions, normalizedMenus, {
    tasksViewMode: roleSettings.tasksViewMode || existing.tasksViewMode || defaults.tasksViewMode,
    customersViewMode:
      roleSettings.customersViewMode || existing.customersViewMode || defaults.customersViewMode,
  });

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
    actions: normalizedActions,
    dashboardCards: mergedDashboardCards,
  };
}

/**
 * Updates a child menu's action permission inside an editable actions map,
 * enforcing:
 * - Turning off `view` turns off all other actions for that menu.
 * - Turning on any non-view action turns on `view` for that menu.
 * - Parent row stays in sync with its children.
 */
export function setMenuActionInDraft(
  actions: Record<string, MenuActionPermission>,
  role: UserRole,
  menuKey: ManagedMenuKey,
  action: PermissionAction,
  value: boolean
): Record<string, MenuActionPermission> {
  if (role === 'admin') return actions;
  if (menuKey === 'adminSettings') return actions;

  const next: Record<string, MenuActionPermission> = {};
  Object.entries(actions).forEach(([k, v]) => {
    next[k] = { ...v };
  });

  const children = MENU_CHILDREN_MAP[menuKey];
  if (children && children.length > 0) {
    // Parent row bulk toggle
    children.forEach((childKey) => {
      if (childKey === 'adminSettings') return;
      const childCaps = getMenuCapabilities(childKey);
      const childEntry: MenuActionPermission = { ...(next[childKey] || {}) };
      if (action === 'view') {
        childEntry.view = value;
        if (!value) {
          (['create', 'edit', 'delete', 'export'] as const).forEach((a) => {
            if (childCaps[a]) childEntry[a] = false;
          });
        }
      } else if (childCaps[action]) {
        childEntry[action] = value;
        if (value) childEntry.view = true;
      }
      next[childKey] = childEntry;
    });
  } else {
    const caps = getMenuCapabilities(menuKey);
    const entry: MenuActionPermission = { ...(next[menuKey] || {}) };
    if (action === 'view') {
      entry.view = value;
      if (!value) {
        (['create', 'edit', 'delete', 'export'] as const).forEach((a) => {
          if (caps[a]) entry[a] = false;
        });
      }
    } else if (caps[action]) {
      entry[action] = value;
      if (value) entry.view = true;
    }
    next[menuKey] = entry;
  }

  // Recompute parent rows from children
  Object.entries(MENU_CHILDREN_MAP).forEach(([parentKey, childKeys]) => {
    const parentCaps = getMenuCapabilities(parentKey);
    const parentEntry: MenuActionPermission = { ...(next[parentKey] || {}) };
    parentEntry.view = childKeys.some((c) => next[c]?.view === true);
    (['create', 'edit', 'delete', 'export'] as const).forEach((a) => {
      if (!parentCaps[a]) return;
      const supporting = childKeys.filter((c) => getMenuCapabilities(c)[a]);
      parentEntry[a] = supporting.some((c) => next[c]?.[a] === true);
    });
    if (parentCaps.scope) {
      const supporting = childKeys.filter((c) => getMenuCapabilities(c).scope);
      parentEntry.scope = supporting.every((c) => next[c]?.scope === 'all') ? 'all' : 'own';
    }
    next[parentKey] = parentEntry;
  });

  return next;
}

export function setMenuScopeInDraft(
  actions: Record<string, MenuActionPermission>,
  role: UserRole,
  menuKey: ManagedMenuKey,
  scope: PermissionScope
): Record<string, MenuActionPermission> {
  if (role === 'admin') return actions;
  const next: Record<string, MenuActionPermission> = {};
  Object.entries(actions).forEach(([k, v]) => {
    next[k] = { ...v };
  });

  const children = MENU_CHILDREN_MAP[menuKey];
  if (children && children.length > 0) {
    children.forEach((childKey) => {
      if (getMenuCapabilities(childKey).scope) {
        next[childKey] = { ...(next[childKey] || {}), scope };
      }
    });
  } else if (getMenuCapabilities(menuKey).scope) {
    next[menuKey] = { ...(next[menuKey] || {}), scope };
  }

  Object.entries(MENU_CHILDREN_MAP).forEach(([parentKey, childKeys]) => {
    if (!getMenuCapabilities(parentKey).scope) return;
    const supporting = childKeys.filter((c) => getMenuCapabilities(c).scope);
    next[parentKey] = {
      ...(next[parentKey] || {}),
      scope: supporting.every((c) => next[c]?.scope === 'all') ? 'all' : 'own',
    };
  });

  return next;
}

export function setOverrideActionInDraft(
  draft: Record<string, MenuActionOverride>,
  menuKey: ManagedMenuKey,
  action: PermissionAction,
  value: ActionOverrideValue
): Record<string, MenuActionOverride> {
  const next: Record<string, MenuActionOverride> = {};
  Object.entries(draft).forEach(([k, v]) => {
    next[k] = { ...v };
  });

  const applyToKey = (targetKey: ManagedMenuKey) => {
    if (targetKey === 'adminSettings') return;
    const caps = getMenuCapabilities(targetKey);
    if (!caps[action]) return;
    const current: MenuActionOverride = { ...(next[targetKey] || {}) };
    if (value === 'inherit') {
      delete current[action];
    } else {
      current[action] = value;
      if (action === 'view' && value === 'deny') {
        (['create', 'edit', 'delete', 'export'] as const).forEach((a) => {
          if (caps[a]) current[a] = 'deny';
        });
      }
    }
    if (Object.keys(current).length === 0) {
      delete next[targetKey];
    } else {
      next[targetKey] = current;
    }
  };

  const children = MENU_CHILDREN_MAP[menuKey];
  if (children && children.length > 0) {
    children.forEach(applyToKey);
    applyToKey(menuKey);
  } else {
    applyToKey(menuKey);
  }

  return next;
}

export function setOverrideScopeInDraft(
  draft: Record<string, MenuActionOverride>,
  menuKey: ManagedMenuKey,
  value: ScopeOverrideValue
): Record<string, MenuActionOverride> {
  const next: Record<string, MenuActionOverride> = {};
  Object.entries(draft).forEach(([k, v]) => {
    next[k] = { ...v };
  });

  const applyToKey = (targetKey: ManagedMenuKey) => {
    if (!getMenuCapabilities(targetKey).scope) return;
    const current: MenuActionOverride = { ...(next[targetKey] || {}) };
    if (value === 'inherit') {
      delete current.scope;
    } else {
      current.scope = value;
    }
    if (Object.keys(current).length === 0) {
      delete next[targetKey];
    } else {
      next[targetKey] = current;
    }
  };

  const children = MENU_CHILDREN_MAP[menuKey];
  if (children && children.length > 0) {
    children.forEach(applyToKey);
  } else {
    applyToKey(menuKey);
  }

  return next;
}

// ---------------------------------------------------------------------------
// Single unified permission evaluator: can(profile, menu, action)
// Priority: 1. 직원별 예외(overrides) -> 2. 역할 설정(rolePermissions) -> 3. 기본값
// ---------------------------------------------------------------------------
function resolveRawActionPermission(
  profile: PermissionCheckProfile | null | undefined,
  menuKey: string,
  action: PermissionAction,
  options?: PermissionCheckOptions
): boolean {
  if (!profile) return false;
  if (menuKey === 'adminSettings' && profile.role !== 'admin') return false;
  if (profile.role === 'admin') return true;

  const caps = getMenuCapabilities(menuKey);
  if (action !== 'view' && !caps[action]) return false;

  const roleMap = getEffectiveRoleMap(options);
  const overrides = getEffectiveUserOverrides(profile, options);

  // 1. Per-staff override (highest priority)
  const overrideVal = overrides?.actions?.[menuKey]?.[action];
  if (overrideVal === 'allow') return true;
  if (overrideVal === 'deny') return false;

  // 2. Role setting (granular actions saved by admin)
  const roleActionVal = roleMap?.[profile.role]?.actions?.[menuKey]?.[action];
  if (typeof roleActionVal === 'boolean') {
    return roleActionVal;
  }

  // 3. Backward-compatible fallback for `view` (saved user menus -> saved role menus)
  if (action === 'view') {
    const userMenuVal = profile.permissions?.menus?.[menuKey];
    if (typeof userMenuVal === 'boolean') return userMenuVal;

    const roleMenuVal = roleMap?.[profile.role]?.menus?.[menuKey];
    if (typeof roleMenuVal === 'boolean') return roleMenuVal;
  }

  // 4. Role default
  const defaults = getDefaultMenuActionsForRole(profile.role);
  return defaults[menuKey]?.[action] ?? false;
}

/**
 * Checks whether an explicit override or granular role action value has been configured
 * for a given `(menu, action)` pair (used to keep manager legacy defaults intact until
 * explicitly changed in the permission matrix).
 */
export function isActionExplicitlyConfigured(
  profile: PermissionCheckProfile | null | undefined,
  menuKey: string,
  action: PermissionAction,
  options?: PermissionCheckOptions
): boolean {
  if (!profile) return false;
  const roleMap = getEffectiveRoleMap(options);
  const overrides = getEffectiveUserOverrides(profile, options);
  const overrideVal = overrides?.actions?.[menuKey]?.[action];
  if (overrideVal === 'allow' || overrideVal === 'deny') return true;
  return typeof roleMap?.[profile.role]?.actions?.[menuKey]?.[action] === 'boolean';
}

/**
 * Single source of truth for menu & action authorization.
 * Precedence: 직원별 예외(overrides) > 역할 설정(rolePermissions) > 기존 저장값 > 기본값.
 * - `admin` is always allowed.
 * - If a parent menu's `view` is denied, ALL descendant menus and actions are denied.
 * - If a menu's `view` is denied, ALL non-view actions (`create`/`edit`/`delete`/`export`) are denied.
 */
export function can(
  profile: PermissionCheckProfile | null | undefined,
  menu: string,
  action: PermissionAction = 'view',
  options?: PermissionCheckOptions
): boolean {
  if (!profile) return false;
  if (menu === 'adminSettings' && profile.role !== 'admin') return false;
  if (profile.role === 'admin') {
    return action === 'view' ? true : getMenuCapabilities(menu)[action];
  }

  const resolvedMenuKey = mapNavIdToMenuKey(menu);
  if (resolvedMenuKey === 'adminSettings') return false;

  // Parent check:
  // - A per-staff override 'deny' on any ancestor always blocks.
  // - A per-staff override 'allow' on the child bypasses a role-level parent denial (exception > role).
  // - A role-level parent denial blocks children unless the child is explicitly enabled in legacy menus while the parent has no explicit denial.
  const overrides = getEffectiveUserOverrides(profile, options);
  const roleMap = getEffectiveRoleMap(options);
  const childOverrideView = overrides?.actions?.[resolvedMenuKey]?.view;
  const childHasLegacyAllow =
    profile.permissions?.menus?.[resolvedMenuKey] === true ||
    roleMap?.[profile.role]?.menus?.[resolvedMenuKey] === true;

  let parentKey: string | undefined = MENU_PARENT_MAP[resolvedMenuKey];
  while (parentKey) {
    const parentOverrideView = overrides?.actions?.[parentKey]?.view;
    if (parentOverrideView === 'deny') return false;

    const parentRoleActionView = roleMap?.[profile.role]?.actions?.[parentKey]?.view;
    const parentLegacyView =
      profile.permissions?.menus?.[parentKey] ?? roleMap?.[profile.role]?.menus?.[parentKey];
    const parentExplicitlyDeniedInRole =
      parentRoleActionView === false || (parentRoleActionView === undefined && parentLegacyView === false);

    if (parentExplicitlyDeniedInRole) {
      if (childOverrideView !== 'allow') return false;
    } else if (!resolveRawActionPermission(profile, parentKey, 'view', options)) {
      // Parent is only false via role default (not explicitly configured off)
      if (childOverrideView !== 'allow' && !childHasLegacyAllow) {
        return false;
      }
    }
    parentKey = MENU_PARENT_MAP[parentKey];
  }

  // Own view check
  const canViewSelf = resolveRawActionPermission(profile, resolvedMenuKey, 'view', options);
  if (!canViewSelf) return false;

  const children = MENU_CHILDREN_MAP[resolvedMenuKey];
  if (children && children.length > 0) {
    if (action === 'view') {
      return children.some((childKey) =>
        resolveRawActionPermission(profile, childKey, 'view', options)
      );
    }
    return children.some(
      (childKey) =>
        resolveRawActionPermission(profile, childKey, 'view', options) &&
        resolveRawActionPermission(profile, childKey, action, options)
    );
  }

  if (action === 'view') return true;
  return resolveRawActionPermission(profile, resolvedMenuKey, action, options);
}

/**
 * Returns the effective data visibility scope (`'own' | 'all'`) for a scoped menu.
 * Precedence: 직원별 예외 > 역할 설정(`actions[menu].scope`) > 기존 `tasksViewMode`/`customersViewMode` > 기본값.
 */
export function getMenuScope(
  profile: PermissionCheckProfile | null | undefined,
  menu: string,
  options?: PermissionCheckOptions
): PermissionScope {
  if (!profile) return 'own';
  if (profile.role === 'admin') return 'all';

  const resolvedMenuKey = mapNavIdToMenuKey(menu);
  if (!getMenuCapabilities(resolvedMenuKey).scope) return 'all';

  const roleMap = getEffectiveRoleMap(options);
  const overrides = getEffectiveUserOverrides(profile, options);

  // 1. Per-staff override
  const overrideScope = overrides?.actions?.[resolvedMenuKey]?.scope;
  if (overrideScope === 'own' || overrideScope === 'all') {
    return overrideScope;
  }

  // 2. Role setting (granular actions)
  const roleScope = roleMap?.[profile.role]?.actions?.[resolvedMenuKey]?.scope;
  if (roleScope === 'own' || roleScope === 'all') {
    return roleScope;
  }

  // 3. Legacy saved viewMode settings (preserved verbatim!)
  if (TASK_SCOPED_MENUS.has(resolvedMenuKey)) {
    const legacyTaskMode =
      profile.permissions?.tasksViewMode || roleMap?.[profile.role]?.tasksViewMode;
    if (legacyTaskMode === 'own' || legacyTaskMode === 'all') {
      return legacyTaskMode;
    }
  }

  if (CUSTOMER_SCOPED_MENUS.has(resolvedMenuKey)) {
    const legacyCustMode =
      profile.permissions?.customersViewMode || roleMap?.[profile.role]?.customersViewMode;
    if (legacyCustMode === 'own' || legacyCustMode === 'all') {
      return legacyCustMode;
    }
  }

  // 4. Default (immigration-tasks was previously unscoped so default to 'all')
  if (resolvedMenuKey === 'immigration-tasks') return 'all';
  return profile.role === 'employee' ? 'own' : 'all';
}

export function getEffectiveCalendarViewMode(
  profile: PermissionCheckProfile | null | undefined,
  rolePermissionsMap?: RolePermissionsMap | null
): PermissionScope {
  if (!profile) return 'own';
  if (profile.role === 'admin') return 'all';
  const roleMap = rolePermissionsMap ?? runtimeRolePermissionsMap;
  return (
    profile.permissions?.calendarViewMode ||
    roleMap?.[profile.role]?.calendarViewMode ||
    (profile.role === 'employee' ? 'own' : 'all')
  );
}

/**
 * Legacy helper kept for existing call sites; delegates directly to `can()`.
 */
export function resolveRawMenuPermission(
  profile: Pick<UserProfile, 'role' | 'permissions'> & { uid?: string } | null | undefined,
  menuKey: string,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  if (!profile) return false;
  return resolveRawActionPermission(
    profile as PermissionCheckProfile,
    menuKey,
    'view',
    { rolePermissionsMap }
  );
}

export function canAccessMenu(
  profile: Pick<UserProfile, 'role' | 'permissions'> & { uid?: string } | null | undefined,
  menuKey: string,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  if (!profile) return false;
  return can(profile as PermissionCheckProfile, menuKey, 'view', { rolePermissionsMap });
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
  profile: Pick<UserProfile, 'role' | 'permissions'> & { uid?: string } | null | undefined,
  navId: string,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  if (!profile || !navId) return false;
  const menuKey = mapNavIdToMenuKey(navId);
  return canAccessMenu(profile, menuKey, rolePermissionsMap);
}

export function getAllowedFinanceTabs(
  profile: Pick<UserProfile, 'role' | 'permissions'> & { uid?: string } | null | undefined,
  rolePermissionsMap?: RolePermissionsMap | null
): FinanceTab[] {
  if (!profile) return [];
  if (!canAccessMenu(profile, 'finance', rolePermissionsMap)) return [];

  return FINANCE_TAB_ORDER.filter((tab) =>
    canAccessMenu(profile, FINANCE_TAB_TO_MENU_KEY[tab], rolePermissionsMap)
  );
}

export function hasAnyFinanceAccess(
  profile: Pick<UserProfile, 'role' | 'permissions'> & { uid?: string } | null | undefined,
  rolePermissionsMap?: RolePermissionsMap | null
): boolean {
  return getAllowedFinanceTabs(profile, rolePermissionsMap).length > 0;
}

export function resolveAuthorizedNavTarget(
  profile: Pick<UserProfile, 'role' | 'permissions'> & { uid?: string } | null | undefined,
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

export function getFirstAccessibleNav(
  profile: Pick<UserProfile, 'role' | 'permissions'> & { uid?: string } | null | undefined,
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

export function isOwnCustomerForProfile(
  profile: PermissionCheckProfile | null | undefined,
  customer: { id?: string; assignedStaffId?: string; createdById?: string } | null | undefined,
  tasks?: Array<{ customerId?: string; assignedStaffId?: string }> | null
): boolean {
  if (!profile || !customer) return false;
  if (customer.assignedStaffId && customer.assignedStaffId === profile.uid) return true;
  if (customer.createdById && customer.createdById === profile.uid) return true;
  if (customer.id && Array.isArray(tasks)) {
    return tasks.some((t) => t.customerId === customer.id && t.assignedStaffId === profile.uid);
  }
  return false;
}
