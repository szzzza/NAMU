import fs from "fs";
import path from "path";
import { getAdminDb } from "../firebaseAdmin.js";
import { sendStaffAuthError, type StaffAuthSuccess } from "./verifyStaffRequest.js";

export type ServerPermissionAction = "view" | "create" | "edit" | "delete" | "export";
export type ServerPermissionScope = "own" | "all";

interface MenuCapabilities {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
  export: boolean;
  scope: boolean;
}

const MENU_CAPABILITIES: Record<string, MenuCapabilities> = {
  dashboard: { view: true, create: false, edit: false, delete: false, export: false, scope: false },
  tasks: { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  "task-list": { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  "immigration-tasks": { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  "task-transfer": { view: true, create: true, edit: true, delete: true, export: false, scope: true },
  "task-guide": { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  "work-contacts": { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  "task-processing-log": { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  customers: { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  "customer-list": { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  "consultation-log": { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  promotion: { view: true, create: true, edit: true, delete: true, export: false, scope: false },
  sns: { view: true, create: true, edit: true, delete: true, export: false, scope: false },
  finance: { view: true, create: true, edit: true, delete: true, export: true, scope: true },
  "finance-income": { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  "finance-expense": { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  "finance-receivable": { view: true, create: true, edit: true, delete: true, export: true, scope: false },
  "finance-settlement": { view: true, create: false, edit: false, delete: false, export: true, scope: true },
  settings: { view: true, create: true, edit: true, delete: true, export: false, scope: false },
  "notification-settings": { view: true, create: false, edit: true, delete: false, export: false, scope: false },
  adminSettings: { view: true, create: true, edit: true, delete: true, export: false, scope: false },
};

const MENU_PARENT_MAP: Record<string, string> = {
  "task-list": "tasks",
  "immigration-tasks": "tasks",
  "task-transfer": "tasks",
  "task-guide": "tasks",
  "work-contacts": "tasks",
  "task-processing-log": "tasks",
  "customer-list": "customers",
  "consultation-log": "customers",
  sns: "promotion",
  "finance-income": "finance",
  "finance-expense": "finance",
  "finance-receivable": "finance",
  "finance-settlement": "finance",
  "notification-settings": "settings",
  adminSettings: "settings",
};

const TASK_SCOPED_MENUS = new Set(["task-list", "task-transfer", "task-processing-log"]);
const CUSTOMER_SCOPED_MENUS = new Set(["customer-list", "consultation-log"]);

export interface ServerPermissionContext {
  uid: string;
  email: string;
  role: string;
  userPermissions: Record<string, any>;
  rolePermissionsMap: Record<string, any>;
  userOverrides: Record<string, any> | null;
}

function getDefaultAction(role: string, menuKey: string, action: ServerPermissionAction): boolean {
  const isAdmin = role === "admin";
  const isAdminOrManager = role === "admin" || role === "manager";
  if (isAdmin) return action === "view" ? true : Boolean(MENU_CAPABILITIES[menuKey]?.[action]);
  if (menuKey === "adminSettings") return false;

  if (
    menuKey === "finance" ||
    menuKey === "finance-income" ||
    menuKey === "finance-expense" ||
    menuKey === "finance-receivable" ||
    menuKey === "finance-settlement"
  ) {
    if (!MENU_CAPABILITIES[menuKey]?.[action]) return false;
    return isAdminOrManager;
  }

  if (menuKey === "customer-list" || menuKey === "customers" || menuKey === "work-contacts") {
    if (action === "delete") return isAdminOrManager;
    return Boolean(MENU_CAPABILITIES[menuKey]?.[action]);
  }

  if (menuKey === "settings") {
    if (action === "create" || action === "delete") return isAdmin;
    return Boolean(MENU_CAPABILITIES[menuKey]?.[action]);
  }

  if (menuKey === "notification-settings") {
    return action === "view" || action === "edit";
  }

  return Boolean(MENU_CAPABILITIES[menuKey]?.[action]);
}

function resolveRawAction(
  ctx: ServerPermissionContext,
  menuKey: string,
  action: ServerPermissionAction
): boolean {
  if (menuKey === "adminSettings" && ctx.role !== "admin") return false;
  if (ctx.role === "admin") {
    return action === "view" ? true : Boolean(MENU_CAPABILITIES[menuKey]?.[action]);
  }
  const caps = MENU_CAPABILITIES[menuKey];
  if (!caps || (action !== "view" && !caps[action])) return false;

  // 1. Per-staff override (highest priority)
  const overrideVal = ctx.userOverrides?.actions?.[menuKey]?.[action];
  if (overrideVal === "allow") return true;
  if (overrideVal === "deny") return false;

  // 2. Role granular setting
  const roleActionVal = ctx.rolePermissionsMap?.[ctx.role]?.actions?.[menuKey]?.[action];
  if (typeof roleActionVal === "boolean") return roleActionVal;

  // 3. Legacy menu visibility fallback for `view`
  if (action === "view") {
    const userMenuVal = ctx.userPermissions?.menus?.[menuKey];
    if (typeof userMenuVal === "boolean") return userMenuVal;
    const roleMenuVal = ctx.rolePermissionsMap?.[ctx.role]?.menus?.[menuKey];
    if (typeof roleMenuVal === "boolean") return roleMenuVal;
  }

  // 4. Role default
  return getDefaultAction(ctx.role, menuKey, action);
}

/**
 * Pure server-side permission evaluator mirroring `src/utils/menuPermissionUtils.ts`.
 * Precedence: 직원별 예외 > 역할 설정 > 기존 저장값 > 기본값.
 */
export function canServer(
  ctx: ServerPermissionContext | null | undefined,
  menuKey: string,
  action: ServerPermissionAction = "view"
): boolean {
  if (!ctx) return false;
  if (menuKey === "adminSettings" && ctx.role !== "admin") return false;
  if (ctx.role === "admin") {
    return action === "view" ? true : Boolean(MENU_CAPABILITIES[menuKey]?.[action]);
  }

  const childOverrideView = ctx.userOverrides?.actions?.[menuKey]?.view;
  const childHasLegacyAllow =
    ctx.userPermissions?.menus?.[menuKey] === true ||
    ctx.rolePermissionsMap?.[ctx.role]?.menus?.[menuKey] === true;

  let parentKey: string | undefined = MENU_PARENT_MAP[menuKey];
  while (parentKey) {
    const parentOverrideView = ctx.userOverrides?.actions?.[parentKey]?.view;
    if (parentOverrideView === "deny") return false;

    const parentRoleActionView = ctx.rolePermissionsMap?.[ctx.role]?.actions?.[parentKey]?.view;
    const parentLegacyView =
      ctx.userPermissions?.menus?.[parentKey] ??
      ctx.rolePermissionsMap?.[ctx.role]?.menus?.[parentKey];
    const parentExplicitlyDeniedInRole =
      parentRoleActionView === false ||
      (parentRoleActionView === undefined && parentLegacyView === false);

    if (parentExplicitlyDeniedInRole) {
      if (childOverrideView !== "allow") return false;
    } else if (!resolveRawAction(ctx, parentKey, "view")) {
      if (childOverrideView !== "allow" && !childHasLegacyAllow) {
        return false;
      }
    }
    parentKey = MENU_PARENT_MAP[parentKey];
  }

  if (!resolveRawAction(ctx, menuKey, "view")) return false;
  if (action === "view") return true;
  return resolveRawAction(ctx, menuKey, action);
}

/**
 * Pure server-side scope evaluator (`own` | `all`).
 * Precedence: 직원별 예외 > 역할 설정 > 기존 tasksViewMode/customersViewMode > 기본값.
 */
export function getServerMenuScope(
  ctx: ServerPermissionContext | null | undefined,
  menuKey: string
): ServerPermissionScope {
  if (!ctx) return "own";
  if (ctx.role === "admin") return "all";
  if (!MENU_CAPABILITIES[menuKey]?.scope) return "all";

  const overrideScope = ctx.userOverrides?.actions?.[menuKey]?.scope;
  if (overrideScope === "own" || overrideScope === "all") return overrideScope;

  const roleScope = ctx.rolePermissionsMap?.[ctx.role]?.actions?.[menuKey]?.scope;
  if (roleScope === "own" || roleScope === "all") return roleScope;

  if (TASK_SCOPED_MENUS.has(menuKey)) {
    const legacyTaskMode =
      ctx.userPermissions?.tasksViewMode || ctx.rolePermissionsMap?.[ctx.role]?.tasksViewMode;
    if (legacyTaskMode === "own" || legacyTaskMode === "all") return legacyTaskMode;
  }

  if (CUSTOMER_SCOPED_MENUS.has(menuKey)) {
    const legacyCustMode =
      ctx.userPermissions?.customersViewMode ||
      ctx.rolePermissionsMap?.[ctx.role]?.customersViewMode;
    if (legacyCustMode === "own" || legacyCustMode === "all") return legacyCustMode;
  }

  if (menuKey === "immigration-tasks") return "all";
  return ctx.role === "employee" ? "own" : "all";
}

function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("booleanValue" in val) return val.booleanValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("nullValue" in val) return null;
  if ("arrayValue" in val) {
    const values = val.arrayValue?.values;
    return Array.isArray(values) ? values.map(decodeFirestoreRestValue) : [];
  }
  if ("mapValue" in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreRestDoc(docJson: any): Record<string, any> {
  const fields = docJson?.fields || {};
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreRestValue(v);
  }
  return out;
}

function getRuntimeFirebaseConfig(): { projectId: string; databaseId: string } {
  let fileProjectId = "";
  let fileDatabaseId = "";
  try {
    const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf-8"));
      fileProjectId = String(parsed?.projectId || "").trim();
      fileDatabaseId = String(parsed?.firestoreDatabaseId || "").trim();
    }
  } catch {
    // Ignore read error
  }
  return {
    projectId: (
      process.env.FIREBASE_PROJECT_ID ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      fileProjectId ||
      "gen-lang-client-0366722618"
    ).trim(),
    databaseId: (
      process.env.FIREBASE_DATABASE_ID ||
      process.env.VITE_FIREBASE_DATABASE_ID ||
      fileDatabaseId ||
      "(default)"
    ).trim(),
  };
}

function extractBearerToken(req: any): string | null {
  const raw = req?.headers?.authorization || req?.headers?.Authorization || "";
  if (typeof raw !== "string") return null;
  const m = raw.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

async function fetchRestDoc(
  docPath: string,
  idToken: string,
  projectId: string,
  databaseId: string
): Promise<Record<string, any> | null> {
  const dbSegment = encodeURIComponent(databaseId || "(default)");
  const encodedPath = docPath.split("/").map(encodeURIComponent).join("/");
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${dbSegment}/documents/${encodedPath}`;
  const resp = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!resp.ok) return null;
  return decodeFirestoreRestDoc(await resp.json());
}

/**
 * Loads the caller's full permission context (`users/{uid}`, `settings/rolePermissions`,
 * `settings/userPermissionOverrides`) using Admin SDK (preferred) or caller Bearer token REST fallback.
 */
export async function loadServerPermissionContext(
  req: any,
  authResult: StaffAuthSuccess
): Promise<ServerPermissionContext> {
  const role = (authResult.role || "").trim().toLowerCase();
  if (role === "admin") {
    return {
      uid: authResult.uid,
      email: authResult.email,
      role: "admin",
      userPermissions: {},
      rolePermissionsMap: {},
      userOverrides: null,
    };
  }

  // 1. Prefer Admin SDK
  try {
    const db = getAdminDb();
    if (db) {
      const [userSnap, roleSnap, overrideSnap] = await Promise.all([
        db.collection("users").doc(authResult.uid).get(),
        db.collection("settings").doc("rolePermissions").get(),
        db.collection("settings").doc("userPermissionOverrides").get(),
      ]);
      const userData = userSnap.exists ? userSnap.data() || {} : {};
      const roleData = roleSnap.exists ? roleSnap.data() || {} : {};
      const overridesData = overrideSnap.exists ? overrideSnap.data() || {} : {};
      const userOverrides =
        overridesData && typeof overridesData[authResult.uid] === "object"
          ? overridesData[authResult.uid]
          : null;
      return {
        uid: authResult.uid,
        email: authResult.email,
        role: String(userData.role || role).trim().toLowerCase(),
        userPermissions: userData.permissions || {},
        rolePermissionsMap: roleData,
        userOverrides,
      };
    }
  } catch (err: any) {
    console.warn("[permissionEvaluator] Admin SDK read failed, falling back to REST:", err?.message || err);
  }

  // 2. Fallback: REST fetch using caller's verified Firebase ID token
  const idToken = extractBearerToken(req);
  if (idToken) {
    try {
      const { projectId, databaseId } = getRuntimeFirebaseConfig();
      const [userData, roleData, overridesData] = await Promise.all([
        fetchRestDoc(`users/${authResult.uid}`, idToken, projectId, databaseId),
        fetchRestDoc("settings/rolePermissions", idToken, projectId, databaseId),
        fetchRestDoc("settings/userPermissionOverrides", idToken, projectId, databaseId),
      ]);
      const userOverrides =
        overridesData && typeof overridesData[authResult.uid] === "object"
          ? overridesData[authResult.uid]
          : null;
      return {
        uid: authResult.uid,
        email: authResult.email,
        role: String(userData?.role || role).trim().toLowerCase(),
        userPermissions: userData?.permissions || {},
        rolePermissionsMap: roleData || {},
        userOverrides,
      };
    } catch (err: any) {
      console.warn("[permissionEvaluator] REST read failed:", err?.message || err);
    }
  }

  // Fail closed with minimal permissions (only defaults derived from verified role)
  return {
    uid: authResult.uid,
    email: authResult.email,
    role,
    userPermissions: {},
    rolePermissionsMap: {},
    userOverrides: null,
  };
}

export function requireAnyPermission(
  res: any,
  ctx: ServerPermissionContext,
  checks: Array<{ menu: string; action: ServerPermissionAction }>,
  errorMessage = "해당 작업을 수행할 권한이 없습니다."
): boolean {
  const allowed = checks.some((c) => canServer(ctx, c.menu, c.action));
  if (allowed) return true;
  sendStaffAuthError(res, {
    ok: false,
    status: 403,
    code: "FORBIDDEN",
    message: errorMessage,
  });
  return false;
}
