import type { IncomingMessage, ServerResponse } from "http";
import { getAdminDb } from "../server/firebaseAdmin.js";
import {
  sendStaffAuthError,
  verifyStaffRequest,
  type StaffAuthSuccess,
} from "../server/auth/verifyStaffRequest.js";
import {
  canServer,
  getServerMenuScope,
  loadServerPermissionContext,
  requireAnyPermission,
  type ServerPermissionContext,
} from "../server/auth/permissionEvaluator.js";
import {
  executeAdminClearTestData,
  executeCustomerHardDelete,
  executeTaskHardDelete,
} from "../server/handlers/hardDeleteAndReset.js";

// ---------------------------------------------------------------------------
// Constants & Shared Helpers
// ---------------------------------------------------------------------------

const MAX_BATCH_OPS = 400;

const SHARED_PERSON_FIELDS = [
  { key: "name", task: "customerName", seeker: "name", customer: "name" },
  { key: "nameKor", task: "customerNameKor", seeker: "nameKor", customer: "nameKor" },
  { key: "gender", task: "customerGender", seeker: "gender", customer: "gender" },
  { key: "birthDate", task: "customerBirthDate", seeker: "birthDate", customer: "birthDate" },
  { key: "registrationNumber", task: "registrationNumber", seeker: "registrationNumber", customer: "registrationNumber" },
  { key: "passportNumber", task: "passportNumber", seeker: "passportNumber", customer: "passportNumber" },
  { key: "contact", task: "customerContact", seeker: "contact", customer: "contact" },
  { key: "email", task: "customerEmail", seeker: "email", customer: "email" },
  { key: "nationality", task: "nationality", seeker: "nationality", customer: "nationality" },
  { key: "postalCode", task: "customerPostalCode", seeker: "postalCode", customer: "zipCode" },
  { key: "address", task: "customerAddress", seeker: "residence", customer: "address" },
  { key: "addressDetail", task: "customerAddressDetail", seeker: "detailedResidence", customer: "detailedAddress" },
  { key: "visaType", task: "visaType", seeker: "visaType", customer: "visaType" },
  { key: "stayEndDate", task: "stayEndDate", seeker: "visaExpiryDate", customer: "visaExpiryDate" },
] as const;

type SharedEntity = "task" | "seeker" | "customer";
type SharedFieldKey = (typeof SHARED_PERSON_FIELDS)[number]["key"];

const ALLOWED_COMMON_DOC_TYPES = new Set([
  "passport",
  "alien_registration_card",
  "profile_image",
]);

const PAYMENT_DATE_FIELDS = new Set([
  "downPaymentDate",
  "balanceDate",
  "isDownPaymentPaid",
  "isBalancePaid",
]);

const ALLOWED_JOB_SEEKER_TASK_FIELDS = new Set([
  ...SHARED_PERSON_FIELDS.map((f) => f.task),
  "workplace",
  "job",
  "isJobSeeker",
  "jobSeekExpiryDate",
  "jobSearchInfo",
  "targetVisaType",
  "annualIncome",
  "annualIncomePrevYear2",
  "managementNo",
  "foreignJobSeekerId",
  "jobSeekerId",
  "customerId",
  "customerPhotoUrl",
  "photoUrl",
  "schedules",
  "totalFee",
  "downPayment",
  "downPaymentDate",
  "isDownPaymentPaid",
  "balance",
  "balanceDate",
  "isBalancePaid",
  "itemizedFees",
  "contractDate",
  "status",
]);

const CUSTOMER_REFERENCE_COLLECTIONS: Array<{
  collection: string;
  category: "tasks" | "seekers" | "docs" | "signatures" | "finance" | "consultations";
  hasScopeKey?: boolean;
}> = [
  { collection: "tasks", category: "tasks" },
  { collection: "foreign_job_seekers", category: "seekers" },
  { collection: "customer_documents", category: "docs" },
  { collection: "task_files", category: "docs", hasScopeKey: true },
  { collection: "signature_tokens", category: "signatures" },
  { collection: "financial_transactions", category: "finance" },
  { collection: "financial_receivables", category: "finance" },
  { collection: "consultation_logs", category: "consultations" },
];

const ALLOWED_MERGE_COLLECTIONS = new Set(
  CUSTOMER_REFERENCE_COLLECTIONS.map((c) => c.collection)
);

const DEFAULT_JOB_SEEKER_STATUS_MAPPINGS: Record<string, string> = {
  "진행": "contract",
  "면접": "contract",
  "등록": "consultation",
  "보류": "consultation",
  "서류": "preparation",
  "완료(자사)": "completion",
  "완료(타사)": "completion",
};

const VALID_TASK_STATUSES = new Set([
  "consultation",
  "contract",
  "preparation",
  "application",
  "completion",
  "hold",
  "cancelled",
]);

function sendJson(res: any, status: number, payload: Record<string, any>): void {
  if (typeof res?.status === "function" && typeof res?.json === "function") {
    res.status(status).json(payload);
    return;
  }
  res.statusCode = status;
  if (typeof res?.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }
  res.end(JSON.stringify(payload));
}

function cleanStr(val: unknown, maxLen = 500): string {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}

function normalizeNameForSearch(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

function normalizeAlphaNum(v?: string | null): string {
  return String(v || "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

function normalizeBirthKey(v?: string | null): string {
  return String(v || "").replace(/[^0-9]/g, "");
}

function isTaskCompleted(status?: string | null): boolean {
  if (!status) return false;
  const s = String(status).trim().toLowerCase();
  return s === "completion" || s === "completed" || s === "완료";
}

function normalizeTaskStatus(raw?: string | null): string {
  if (!raw) return "";
  const s = String(raw).trim().toLowerCase();
  if (s === "상담" || s === "consultation") return "consultation";
  if (s === "계약" || s === "진행" || s === "contract") return "contract";
  if (s === "서류준비" || s === "서류" || s === "preparation") return "preparation";
  if (s === "접수" || s === "신청" || s === "application") return "application";
  if (s === "완료" || s === "completed" || s === "completion") return "completion";
  if (s === "보류" || s === "hold") return "hold";
  if (s === "취소" || s === "cancelled" || s === "canceled") return "cancelled";
  return s;
}

function removeUndefinedDeep(val: any): any {
  if (val === undefined) return undefined;
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) {
    return val.map(removeUndefinedDeep).filter((v) => v !== undefined);
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    if (v !== undefined) {
      const cleaned = removeUndefinedDeep(v);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
  }
  return out;
}

function applyIfValid(newVal: any, existingVal?: any): any {
  if (newVal !== undefined && newVal !== null && String(newVal).trim() !== "") {
    return typeof newVal === "string" ? newVal.trim() : newVal;
  }
  return existingVal;
}

function normalizeSharedFieldValue(key: SharedFieldKey, raw: unknown): any {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (key === "gender") {
      const lower = trimmed.toLowerCase();
      if (lower === "male" || lower === "female") return lower;
      return undefined;
    }
    return trimmed;
  }
  return raw;
}

function normalizeSharedCompare(key: SharedFieldKey, raw: unknown): string {
  const n = normalizeSharedFieldValue(key, raw);
  if (n === undefined || n === null) return "";
  return typeof n === "string" ? n : String(n).trim();
}

function buildSharedPersonPatch(params: {
  from: SharedEntity;
  to: SharedEntity;
  source: Record<string, any>;
  targetExisting?: Record<string, any>;
  meta?: {
    mode?: string;
    changedKeys?: string[];
    allowClearing?: boolean;
    skipNameOverwrite?: boolean;
  };
  excludeKeys?: string[];
}): Record<string, any> {
  const { from, to, source, targetExisting, meta, excludeKeys } = params;
  const patch: Record<string, any> = {};
  if (!source || typeof source !== "object") return patch;

  const mode = meta?.mode || "fill-empty-only";
  const changedSet = new Set<string>(Array.isArray(meta?.changedKeys) ? meta!.changedKeys : []);
  const excludeSet = new Set<string>(Array.isArray(excludeKeys) ? excludeKeys : []);
  const skipNameOverwrite = Boolean(meta?.skipNameOverwrite);
  const allowClearing =
    meta?.allowClearing !== undefined ? meta.allowClearing : mode === "existing-source";

  for (const field of SHARED_PERSON_FIELDS) {
    if (excludeSet.has(field.key)) continue;

    const fromKey = field[from];
    const toKey = field[to];
    const srcVal = normalizeSharedCompare(field.key, source?.[fromKey]);
    const targetVal = normalizeSharedCompare(field.key, targetExisting?.[toKey]);
    const isChanged = changedSet.has(field.key);

    if (skipNameOverwrite && (field.key === "name" || field.key === "nameKor")) {
      continue;
    }

    let nextValue: string | undefined;

    if (mode === "existing-source") {
      if (isChanged) {
        if (srcVal !== "") nextValue = srcVal;
        else if (allowClearing && field.key !== "name" && field.key !== "gender") nextValue = "";
      } else if (field.key !== "gender" && targetVal === "" && srcVal !== "") {
        nextValue = srcVal;
      }
    } else if (mode === "new-source-existing-customer") {
      if (isChanged && srcVal !== "") nextValue = srcVal;
    } else if (mode === "propagate-changed-only") {
      if (isChanged) {
        if (srcVal !== "") nextValue = srcVal;
        else if (allowClearing && field.key !== "name" && field.key !== "gender") nextValue = "";
      }
    } else if (mode === "pick-all") {
      if (srcVal !== "") nextValue = srcVal;
    } else {
      if (field.key !== "gender" && targetVal === "" && srcVal !== "") {
        nextValue = srcVal;
      }
    }

    if (nextValue === undefined || nextValue === targetVal) continue;
    patch[toKey] = nextValue;
  }

  return patch;
}

function stableSerialize(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(",")}}`;
}

function areValuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const aEmpty = a === undefined || a === null || (typeof a === "string" && a.trim() === "");
  const bEmpty = b === undefined || b === null || (typeof b === "string" && b.trim() === "");
  if (aEmpty && bEmpty) return true;
  if (typeof a === "string" && typeof b === "string") return a.trim() === b.trim();
  if (a && b && typeof a === "object" && typeof b === "object") {
    return stableSerialize(a) === stableSerialize(b);
  }
  return false;
}

function diffUpdates(
  existingDoc: Record<string, any> | null | undefined,
  candidate: Record<string, any>,
  ignoreKeys: string[] = ["updatedAt"]
): Record<string, any> {
  const ignoreSet = new Set(ignoreKeys);
  const diff: Record<string, any> = {};
  for (const [k, v] of Object.entries(candidate || {})) {
    if (ignoreSet.has(k) || v === undefined) continue;
    if (!areValuesEqual(existingDoc?.[k], v)) {
      diff[k] = v;
    }
  }
  return diff;
}

function canEditPaymentDates(ctx: ServerPermissionContext): boolean {
  return (
    ctx.role === "admin" ||
    ctx.role === "manager" ||
    canServer(ctx, "finance-income", "edit")
  );
}

function stripDisallowedTaskFields(
  payload: Record<string, any>,
  ctx: ServerPermissionContext
): Record<string, any> {
  const allowPaymentDates = canEditPaymentDates(ctx);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (!ALLOWED_JOB_SEEKER_TASK_FIELDS.has(k)) continue;
    if (!allowPaymentDates && PAYMENT_DATE_FIELDS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function isDirectSeekerTaskLink(
  seeker: { id?: string; taskId?: string; taskSerialNumber?: string },
  task: {
    id?: string;
    serialNumber?: string;
    jobSeekerId?: string;
    foreignJobSeekerId?: string;
    isDeleted?: boolean;
  }
): boolean {
  if (!task || task.isDeleted) return false;
  if (seeker.taskId && task.id && seeker.taskId === task.id) return true;
  if (
    seeker.id &&
    (task.jobSeekerId === seeker.id || task.foreignJobSeekerId === seeker.id)
  ) {
    return true;
  }
  if (
    seeker.taskSerialNumber &&
    task.serialNumber &&
    seeker.taskSerialNumber.trim() === task.serialNumber.trim()
  ) {
    return true;
  }
  return false;
}

async function commitBatchedUpdates(
  db: any,
  ops: Array<{ ref: any; data: Record<string, any> }>
): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = db.batch();
    for (const op of chunk) {
      batch.update(op.ref, op.data);
    }
    await batch.commit();
  }
}

async function findLinkedTasksAdmin(
  db: any,
  seekerData: Record<string, any>,
  excludeTaskId?: string
): Promise<Map<string, Record<string, any>>> {
  const tasksMap = new Map<string, Record<string, any>>();
  const addSnap = (snap: any) => {
    if (!snap || snap.empty) return;
    for (const d of snap.docs) {
      if (excludeTaskId && d.id === excludeTaskId) continue;
      tasksMap.set(d.id, d.data() || {});
    }
  };

  const taskId = cleanStr(seekerData.taskId, 128);
  const seekerId = cleanStr(seekerData.id || seekerData.jobSeekerId, 128);
  const taskSerial = cleanStr(seekerData.taskSerialNumber, 128);
  const managementNo = cleanStr(seekerData.managementNo, 128);
  const customerId = cleanStr(seekerData.customerId, 128);
  const registrationNumber = cleanStr(seekerData.registrationNumber, 128);
  const name = cleanStr(seekerData.name, 128);
  const nameKor = cleanStr(seekerData.nameKor, 128);
  const contact = cleanStr(seekerData.contact, 128);

  if (taskId && taskId !== excludeTaskId) {
    const tSnap = await db.collection("tasks").doc(taskId).get();
    if (tSnap.exists) {
      tasksMap.set(tSnap.id, tSnap.data() || {});
    }
  }
  if (taskSerial) {
    addSnap(await db.collection("tasks").where("serialNumber", "==", taskSerial).get());
  }
  if (seekerId) {
    addSnap(await db.collection("tasks").where("foreignJobSeekerId", "==", seekerId).get());
    addSnap(await db.collection("tasks").where("jobSeekerId", "==", seekerId).get());
  }
  if (managementNo) {
    addSnap(await db.collection("tasks").where("managementNo", "==", managementNo).get());
  }
  if (customerId) {
    addSnap(await db.collection("tasks").where("customerId", "==", customerId).get());
  }

  if (tasksMap.size === 0) {
    if (registrationNumber) {
      addSnap(
        await db.collection("tasks").where("registrationNumber", "==", registrationNumber).get()
      );
    }
    if (tasksMap.size === 0 && name) {
      addSnap(await db.collection("tasks").where("customerName", "==", name).get());
    }
    if (tasksMap.size === 0 && nameKor) {
      addSnap(await db.collection("tasks").where("customerNameKor", "==", nameKor).get());
    }
    if (tasksMap.size === 0 && contact) {
      addSnap(await db.collection("tasks").where("customerContact", "==", contact).get());
    }
  }

  return tasksMap;
}

// ---------------------------------------------------------------------------
// Task Linked Document Helpers (exact mirror of unifiedFileService.ts)
// ---------------------------------------------------------------------------

function parseTaskCreatedAtMs(val: any): number | null {
  if (!val) return null;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const t = Date.parse(val);
    return Number.isFinite(t) ? t : null;
  }
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?._seconds === "number") return val._seconds * 1000;
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  return null;
}

function buildPrevLinkedEntry(documentType: string, prevCurrentDocs: any): any {
  if (!prevCurrentDocs || typeof prevCurrentDocs !== "object") return null;
  if (documentType === "alien_registration_card") {
    if (prevCurrentDocs.front || prevCurrentDocs.back) {
      const entry: Record<string, any> = {};
      if (prevCurrentDocs.front) entry.front = prevCurrentDocs.front;
      if (prevCurrentDocs.back) entry.back = prevCurrentDocs.back;
      return entry;
    }
    if (prevCurrentDocs.single) return prevCurrentDocs.single;
    return null;
  }
  return prevCurrentDocs.single || null;
}

function buildNewLinkedDocEntry(
  documentType: string,
  existingEntry: any,
  newDoc: any,
  documentSide?: "front" | "back"
): any {
  if (documentType === "alien_registration_card" && documentSide) {
    const prevObj =
      existingEntry && (existingEntry.front || existingEntry.back) ? { ...existingEntry } : {};
    prevObj[documentSide] = newDoc;
    return prevObj;
  }
  return newDoc;
}

function computeTaskLinkActionsServer(params: {
  tasks: Array<{ id: string; [key: string]: any }>;
  uploadingTaskId?: string;
  documentType: string;
  documentSide?: "front" | "back";
  newDoc: Record<string, any>;
  prevCurrentDocs: Record<string, any>;
}) {
  const { tasks, uploadingTaskId, documentType, documentSide, newDoc, prevCurrentDocs } = params;
  const uploadingTask = uploadingTaskId ? tasks.find((t) => t.id === uploadingTaskId) : undefined;
  const refTime = uploadingTask ? parseTaskCreatedAtMs(uploadingTask.createdAt) : null;
  const prevEntry = buildPrevLinkedEntry(documentType, prevCurrentDocs);

  const actions: Array<{
    taskId: string;
    action: string;
    nextLinkedDocuments?: Record<string, any>;
  }> = [];

  for (const task of tasks) {
    if (task.deleted || task.isDeleted) continue;

    const existingLinked = task.linkedDocuments || {};
    const existingDocEntry = existingLinked[documentType];
    const hasExistingLink = Boolean(
      existingDocEntry &&
        (existingDocEntry.customerDocumentId ||
          existingDocEntry.front?.customerDocumentId ||
          existingDocEntry.back?.customerDocumentId)
    );

    if (!uploadingTaskId) {
      if (!hasExistingLink && prevEntry) {
        actions.push({
          taskId: task.id,
          action: "pin_previous",
          nextLinkedDocuments: { ...existingLinked, [documentType]: prevEntry },
        });
      }
      continue;
    }

    if (task.id === uploadingTaskId) {
      const nextEntry = buildNewLinkedDocEntry(documentType, existingDocEntry, newDoc, documentSide);
      actions.push({
        taskId: task.id,
        action: "update_new",
        nextLinkedDocuments: { ...existingLinked, [documentType]: nextEntry },
      });
      continue;
    }

    if (task.status === "completion") {
      if (!hasExistingLink && prevEntry) {
        actions.push({
          taskId: task.id,
          action: "pin_previous",
          nextLinkedDocuments: { ...existingLinked, [documentType]: prevEntry },
        });
      }
      continue;
    }

    const taskTime = parseTaskCreatedAtMs(task.createdAt);
    const isStrictlyLater = refTime !== null && taskTime !== null && taskTime > refTime;

    if (isStrictlyLater) {
      const nextEntry = buildNewLinkedDocEntry(documentType, existingDocEntry, newDoc, documentSide);
      actions.push({
        taskId: task.id,
        action: "update_new",
        nextLinkedDocuments: { ...existingLinked, [documentType]: nextEntry },
      });
    } else if (!hasExistingLink && prevEntry) {
      actions.push({
        taskId: task.id,
        action: "pin_previous",
        nextLinkedDocuments: { ...existingLinked, [documentType]: prevEntry },
      });
    }
  }

  return actions;
}

function canExecuteCustomerMerge(ctx: ServerPermissionContext): boolean {
  if (ctx.role === "admin") return true;
  if (canServer(ctx, "adminSettings", "edit")) return true;
  return (
    canServer(ctx, "customer-list", "edit") &&
    canServer(ctx, "customer-list", "delete") &&
    getServerMenuScope(ctx, "customer-list") === "all"
  );
}

// ---------------------------------------------------------------------------
// Action Handlers (exported for direct unit testing as well)
// ---------------------------------------------------------------------------

export async function executeEntitySyncAction(params: {
  action: string;
  body: Record<string, any>;
  ctx: ServerPermissionContext;
  db: any;
}): Promise<{ status: number; payload: Record<string, any> }> {
  const { action, body, ctx, db } = params;

  switch (action) {
    // -----------------------------------------------------------------------
    // 1. SYNC_CUSTOMER_NAME
    // -----------------------------------------------------------------------
    case "SYNC_CUSTOMER_NAME": {
      const allowed =
        canServer(ctx, "customer-list", "edit") ||
        canServer(ctx, "task-list", "edit") ||
        canServer(ctx, "immigration-tasks", "edit");
      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "고객 이름 동기화 권한이 없습니다." },
        };
      }

      const customerId = cleanStr(body.customerId, 128);
      const cleanName = cleanStr(body.name, 100);
      const cleanNameKor = cleanStr(body.nameKor, 100);
      const excludeTaskId = cleanStr(body.excludeTaskId, 128);
      const updateCustomerDoc = body.updateCustomerDoc !== false;
      const shouldWriteNameKor = cleanNameKor !== "" || body.allowClearNameKor !== false;
      const extraSeekerIds: string[] = Array.isArray(body.extraSeekerIds)
        ? body.extraSeekerIds.map((s: any) => cleanStr(s, 128)).filter(Boolean)
        : [];

      if (!customerId || !cleanName) {
        return {
          status: 200,
          payload: { ok: true, updatedTasksCount: 0, updatedSeekersCount: 0 },
        };
      }

      const ops: Array<{ ref: any; data: Record<string, any> }> = [];
      if (updateCustomerDoc) {
        const custRef = db.collection("customers").doc(customerId);
        const custSnap = await custRef.get();
        if (custSnap.exists) {
          ops.push({
            ref: custRef,
            data: {
              name: cleanName,
              ...(shouldWriteNameKor ? { nameKor: cleanNameKor } : {}),
              normalizedName: normalizeNameForSearch(cleanName),
              updatedAt: new Date().toISOString(),
            },
          });
        }
      }

      const tasksSnap = await db.collection("tasks").where("customerId", "==", customerId).get();
      let updatedTasksCount = 0;
      for (const tDoc of tasksSnap.docs) {
        if (excludeTaskId && tDoc.id === excludeTaskId) continue;
        const tData = tDoc.data() || {};
        if (tData.isDeleted === true) continue;

        const existingName = typeof tData.customerName === "string" ? tData.customerName : "";
        const existingNameKor =
          typeof tData.customerNameKor === "string" ? tData.customerNameKor : "";
        const nextNameKor = shouldWriteNameKor ? cleanNameKor : existingNameKor;

        if (existingName !== cleanName || existingNameKor !== nextNameKor) {
          ops.push({
            ref: db.collection("tasks").doc(tDoc.id),
            data: {
              customerName: cleanName,
              ...(shouldWriteNameKor ? { customerNameKor: cleanNameKor } : {}),
            },
          });
          updatedTasksCount += 1;
        }
      }

      const seekerMap = new Map<string, Record<string, any>>();
      const seekersSnap = await db
        .collection("foreign_job_seekers")
        .where("customerId", "==", customerId)
        .get();
      for (const sDoc of seekersSnap.docs) {
        seekerMap.set(sDoc.id, sDoc.data() || {});
      }
      for (const sId of extraSeekerIds) {
        if (seekerMap.has(sId)) continue;
        const sSnap = await db.collection("foreign_job_seekers").doc(sId).get();
        if (sSnap.exists) {
          seekerMap.set(sSnap.id, sSnap.data() || {});
        }
      }

      let updatedSeekersCount = 0;
      for (const [sId, sData] of seekerMap.entries()) {
        const existingName = typeof sData.name === "string" ? sData.name : "";
        const existingNameKor = typeof sData.nameKor === "string" ? sData.nameKor : "";
        const nextNameKor = shouldWriteNameKor ? cleanNameKor : existingNameKor;
        if (existingName !== cleanName || existingNameKor !== nextNameKor) {
          ops.push({
            ref: db.collection("foreign_job_seekers").doc(sId),
            data: {
              name: cleanName,
              ...(shouldWriteNameKor ? { nameKor: cleanNameKor } : {}),
            },
          });
          updatedSeekersCount += 1;
        }
      }

      await commitBatchedUpdates(db, ops);
      return {
        status: 200,
        payload: { ok: true, updatedTasksCount, updatedSeekersCount },
      };
    }

    // -----------------------------------------------------------------------
    // 2. SYNC_CUSTOMER_SHARED_FIELDS
    // -----------------------------------------------------------------------
    case "SYNC_CUSTOMER_SHARED_FIELDS": {
      const allowed =
        canServer(ctx, "customer-list", "create") ||
        canServer(ctx, "customer-list", "edit") ||
        canServer(ctx, "task-list", "create") ||
        canServer(ctx, "task-list", "edit") ||
        canServer(ctx, "immigration-tasks", "create") ||
        canServer(ctx, "immigration-tasks", "edit");
      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "고객 공통정보 동기화 권한이 없습니다." },
        };
      }

      const customerId = cleanStr(body.customerId, 128);
      const from: SharedEntity =
        body.from === "task" || body.from === "seeker" ? body.from : "customer";
      const source = body.source && typeof body.source === "object" ? body.source : null;
      const meta = body.meta && typeof body.meta === "object" ? body.meta : undefined;
      const excludeTaskId = cleanStr(body.excludeTaskId, 128);
      const excludeKeys: string[] = Array.isArray(body.excludeKeys) ? body.excludeKeys : [];
      const fallbackName = cleanStr(body.fallbackName, 120);
      const fallbackBirthKey = normalizeBirthKey(body.fallbackBirthDate);
      const fallbackRegKey = normalizeAlphaNum(body.fallbackRegistrationNumber);

      if (!source || (!customerId && !fallbackName)) {
        return { status: 200, payload: { ok: true, updatedCount: 0 } };
      }

      const tasksToUpdate = new Map<string, Record<string, any>>();
      if (customerId) {
        const snap = await db.collection("tasks").where("customerId", "==", customerId).get();
        for (const d of snap.docs) {
          tasksToUpdate.set(d.id, d.data() || {});
        }
      }

      if (
        tasksToUpdate.size === 0 &&
        fallbackName &&
        (fallbackBirthKey.length >= 6 || fallbackRegKey.length >= 6)
      ) {
        const snap = await db.collection("tasks").where("customerName", "==", fallbackName).get();
        for (const d of snap.docs) {
          const data = d.data() || {};
          const regMatch =
            fallbackRegKey.length >= 6 && normalizeAlphaNum(data.registrationNumber) === fallbackRegKey;
          const birthMatch =
            fallbackBirthKey.length >= 6 &&
            normalizeBirthKey(data.customerBirthDate) === fallbackBirthKey;
          if (regMatch || birthMatch) {
            tasksToUpdate.set(d.id, data);
          }
        }
      }

      const ops: Array<{ ref: any; data: Record<string, any> }> = [];
      const nowIso = new Date().toISOString();

      for (const [tId, tData] of tasksToUpdate.entries()) {
        if (excludeTaskId && tId === excludeTaskId) continue;
        if (tData.isDeleted || isTaskCompleted(tData.status)) continue;

        const patch = buildSharedPersonPatch({
          from,
          to: "task",
          source,
          targetExisting: tData,
          meta: meta || { mode: "pick-all" },
          excludeKeys,
        });

        const candidate: Record<string, any> = { ...patch };
        if (typeof body.isJobSeeker === "boolean") {
          candidate.isJobSeeker = body.isJobSeeker;
        }
        const jobSeekExpiryDate = cleanStr(body.jobSeekExpiryDate, 40);
        if (jobSeekExpiryDate) {
          candidate.jobSeekExpiryDate = applyIfValid(jobSeekExpiryDate, tData.jobSeekExpiryDate);
        }

        const safeCandidate = stripDisallowedTaskFields(removeUndefinedDeep(candidate), ctx);
        const diff = diffUpdates(tData, safeCandidate);
        if (Object.keys(diff).length === 0) continue;

        ops.push({
          ref: db.collection("tasks").doc(tId),
          data: { ...diff, updatedAt: nowIso },
        });
      }

      await commitBatchedUpdates(db, ops);
      return { status: 200, payload: { ok: true, updatedCount: ops.length } };
    }

    // -----------------------------------------------------------------------
    // 3. SYNC_JOB_SEEKER_TO_TASKS
    // -----------------------------------------------------------------------
    case "SYNC_JOB_SEEKER_TO_TASKS": {
      const allowed =
        canServer(ctx, "immigration-tasks", "create") ||
        canServer(ctx, "immigration-tasks", "edit") ||
        canServer(ctx, "task-list", "create") ||
        canServer(ctx, "task-list", "edit");
      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "구직자-업무 동기화 권한이 없습니다." },
        };
      }

      const seekerData =
        body.seekerData && typeof body.seekerData === "object" ? body.seekerData : {};
      const seekerId = cleanStr(body.seekerId || seekerData.id, 128);
      const excludeTaskId = cleanStr(body.excludeTaskId, 128);
      const mode = cleanStr(body.mode, 32) || "full";
      const allowPaymentDates = canEditPaymentDates(ctx);

      const tasksMap = await findLinkedTasksAdmin(
        db,
        { ...seekerData, id: seekerId },
        excludeTaskId || undefined
      );

      let firstMatchedTaskId = "";
      let firstMatchedTaskSerial = "";
      const ops: Array<{ ref: any; data: Record<string, any> }> = [];
      const nowIso = new Date().toISOString();

      if (mode === "photoOnly") {
        const photoUrl = cleanStr(body.photoUrl || seekerData.photoUrl, 1000);
        if (photoUrl) {
          for (const [tId, tData] of tasksMap.entries()) {
            if (tData.isDeleted) continue;
            if (!firstMatchedTaskId) firstMatchedTaskId = tId;
            if (!firstMatchedTaskSerial && tData.serialNumber) {
              firstMatchedTaskSerial = String(tData.serialNumber);
            }
            const diff = diffUpdates(tData, {
              customerPhotoUrl: photoUrl,
              photoUrl,
            });
            if (Object.keys(diff).length > 0) {
              ops.push({
                ref: db.collection("tasks").doc(tId),
                data: { ...diff, updatedAt: nowIso },
              });
            }
          }
        }
        await commitBatchedUpdates(db, ops);
        return {
          status: 200,
          payload: {
            ok: true,
            updatedCount: ops.length,
            firstMatchedTaskId,
            firstMatchedTaskSerial,
          },
        };
      }

      if (mode === "linkedActiveOnly") {
        const rawUpdates = body.updates && typeof body.updates === "object" ? body.updates : {};
        const sharedTaskKeySet = new Set<string>(SHARED_PERSON_FIELDS.map((f) => f.task));
        const nonSharedUpdates: Record<string, any> = {};
        for (const [k, v] of Object.entries(rawUpdates)) {
          if (!sharedTaskKeySet.has(k) && k !== "sharedPersonSyncMeta") {
            nonSharedUpdates[k] = v;
          }
        }

        const effectiveSharedMeta = body.sharedPersonSyncMeta
          ? { ...body.sharedPersonSyncMeta, mode: "propagate-changed-only" }
          : { mode: "fill-empty-only", changedKeys: [] };
        const sharedFrom: SharedEntity =
          body.sharedSource?.from === "task" || body.sharedSource?.from === "customer"
            ? body.sharedSource.from
            : "seeker";
        const sharedSourceObj = body.sharedSource?.source || seekerData || rawUpdates;

        for (const [tId, tData] of tasksMap.entries()) {
          if (tData.isDeleted || isTaskCompleted(tData.status)) continue;
          if (!firstMatchedTaskId) firstMatchedTaskId = tId;
          if (!firstMatchedTaskSerial && tData.serialNumber) {
            firstMatchedTaskSerial = String(tData.serialNumber);
          }

          const sharedPatch = buildSharedPersonPatch({
            from: sharedFrom,
            to: "task",
            source: sharedSourceObj,
            targetExisting: tData,
            meta: effectiveSharedMeta,
            excludeKeys: Array.isArray(body.excludeSharedKeys) ? body.excludeSharedKeys : undefined,
          });

          const candidate: Record<string, any> = {
            ...nonSharedUpdates,
            ...sharedPatch,
          };
          if (seekerId) {
            candidate.jobSeekerId = seekerId;
            candidate.foreignJobSeekerId = seekerId;
          }
          const mgmt = cleanStr(rawUpdates.managementNo || tData.managementNo || seekerData.managementNo, 128);
          if (mgmt) candidate.managementNo = mgmt;
          const cust = cleanStr(rawUpdates.customerId || tData.customerId || seekerData.customerId, 128);
          if (cust) candidate.customerId = cust;
          if (rawUpdates.jobSearchInfo || tData.jobSearchInfo) {
            candidate.jobSearchInfo = {
              ...(tData.jobSearchInfo || {}),
              ...(rawUpdates.jobSearchInfo || {}),
            };
          }

          const safeCandidate = stripDisallowedTaskFields(removeUndefinedDeep(candidate), ctx);
          const diff = diffUpdates(tData, safeCandidate);
          if (Object.keys(diff).length === 0) continue;

          ops.push({
            ref: db.collection("tasks").doc(tId),
            data: { ...diff, updatedAt: nowIso },
          });
        }

        await commitBatchedUpdates(db, ops);
        return {
          status: 200,
          payload: {
            ok: true,
            updatedCount: ops.length,
            firstMatchedTaskId,
            firstMatchedTaskSerial,
          },
        };
      }

      // Default: mode === "full" (mirrors entitySync.ts syncFromJobSeeker step 1)
      const sharedMeta = seekerData.sharedPersonSyncMeta;
      const activeTaskSharedMeta = sharedMeta
        ? { ...sharedMeta, mode: "propagate-changed-only" }
        : { mode: "fill-empty-only", changedKeys: [] };
      const jobSeekExpDate = cleanStr(
        seekerData.jobSeekExpiryDate || seekerData.jobSearchInfo?.jobSeekExpiryDate,
        40
      );
      const managementNo = cleanStr(seekerData.managementNo, 128);
      const customerId = cleanStr(seekerData.customerId, 128);
      const taskId = cleanStr(seekerData.taskId, 128);

      for (const [tId, existingTaskData] of tasksMap.entries()) {
        if (existingTaskData?.isDeleted) continue;
        if (!firstMatchedTaskId) firstMatchedTaskId = tId;
        if (!firstMatchedTaskSerial && existingTaskData?.serialNumber) {
          firstMatchedTaskSerial = String(existingTaskData.serialNumber);
        }

        const isDirectlyLinkedTask = isDirectSeekerTaskLink(
          {
            id: seekerId,
            taskId,
            taskSerialNumber: seekerData.taskSerialNumber,
          },
          {
            id: tId,
            serialNumber: existingTaskData?.serialNumber,
            jobSeekerId: existingTaskData?.jobSeekerId,
            foreignJobSeekerId: existingTaskData?.foreignJobSeekerId,
            isDeleted: existingTaskData?.isDeleted,
          }
        );

        const clearAction =
          seekerData.downPaymentClearAction === "revert" ||
          seekerData.downPaymentClearAction === "keep"
            ? seekerData.downPaymentClearAction
            : undefined;
        const clearedDateKey = String(seekerData.clearedDownPaymentDate || "")
          .trim()
          .replace(/\./g, "-");
        const existingContractKey = String(existingTaskData?.contractDate || "")
          .trim()
          .replace(/\./g, "-");

        if (isTaskCompleted(existingTaskData.status)) {
          if (isDirectlyLinkedTask && clearAction && allowPaymentDates) {
            const completedClearUpdates: Record<string, any> = {
              downPaymentDate: "",
              isDownPaymentPaid: false,
            };
            if (clearAction === "revert") {
              completedClearUpdates.status = "consultation";
              if (clearedDateKey && existingContractKey === clearedDateKey) {
                completedClearUpdates.contractDate = "";
              }
            }
            const clearDiff = diffUpdates(
              existingTaskData,
              stripDisallowedTaskFields(removeUndefinedDeep(completedClearUpdates), ctx)
            );
            if (Object.keys(clearDiff).length > 0) {
              ops.push({
                ref: db.collection("tasks").doc(tId),
                data: { ...clearDiff, updatedAt: nowIso },
              });
            }
          }
          continue;
        }

        const updates: Record<string, any> = {
          ...buildSharedPersonPatch({
            from: "seeker",
            to: "task",
            source: seekerData,
            targetExisting: existingTaskData,
            meta: activeTaskSharedMeta,
          }),
          workplace: applyIfValid(seekerData.currentWorkplace, existingTaskData?.workplace) || "",
          job: applyIfValid(seekerData.desiredJob1, existingTaskData?.job) || "",
          isJobSeeker: true,
          jobSeekExpiryDate: applyIfValid(jobSeekExpDate, existingTaskData?.jobSeekExpiryDate) || "",
        };

        if (jobSeekExpDate || seekerData.jobSearchInfo) {
          updates.jobSearchInfo = {
            ...(existingTaskData?.jobSearchInfo || {}),
            ...(seekerData.jobSearchInfo || {}),
            jobSeekExpiryDate: jobSeekExpDate,
          };
        }
        if (seekerData.desiredVisaType) {
          updates.targetVisaType = cleanStr(seekerData.desiredVisaType, 60);
        }
        const syncedAnnualIncome = applyIfValid(
          seekerData.annualIncome,
          existingTaskData?.annualIncome
        );
        if (syncedAnnualIncome !== undefined) updates.annualIncome = syncedAnnualIncome;
        const syncedAnnualIncomePrevYear2 = applyIfValid(
          seekerData.annualIncomePrevYear2,
          existingTaskData?.annualIncomePrevYear2
        );
        if (syncedAnnualIncomePrevYear2 !== undefined) {
          updates.annualIncomePrevYear2 = syncedAnnualIncomePrevYear2;
        }
        if (managementNo) updates.managementNo = managementNo;
        if (seekerId) {
          updates.foreignJobSeekerId = seekerId;
          updates.jobSeekerId = seekerId;
        }
        if (customerId) updates.customerId = customerId;

        if (seekerData.totalFee !== undefined) {
          if (isDirectlyLinkedTask || !clearAction) {
            updates.totalFee = Number(seekerData.totalFee) || 0;
            updates.downPayment = Number(seekerData.downPayment) || 0;
            updates.balance = Number(seekerData.balance) || 0;
            updates.itemizedFees = Array.isArray(seekerData.itemizedFees)
              ? seekerData.itemizedFees
              : [];
            if (allowPaymentDates) {
              updates.downPaymentDate = cleanStr(seekerData.downPaymentDate, 40);
              updates.isDownPaymentPaid = Boolean(updates.downPaymentDate);
              updates.balanceDate = cleanStr(seekerData.balanceDate, 40);
              updates.isBalancePaid = Boolean(updates.balanceDate);
            }
          }

          if (allowPaymentDates && isDirectlyLinkedTask && clearAction === "revert") {
            updates.downPaymentDate = "";
            updates.isDownPaymentPaid = false;
            updates.status = "consultation";
            if (clearedDateKey && existingContractKey === clearedDateKey) {
              updates.contractDate = "";
            }
          } else if (allowPaymentDates && isDirectlyLinkedTask && clearAction === "keep") {
            updates.downPaymentDate = "";
            updates.isDownPaymentPaid = false;
          } else if (allowPaymentDates && isDirectlyLinkedTask) {
            const prevDp = cleanStr(existingTaskData?.downPaymentDate, 40);
            const nextDp = cleanStr(seekerData.downPaymentDate, 40);
            const isNewlyChanged =
              Boolean(nextDp) && (seekerData.downPaymentDateChanged === true || nextDp !== prevDp);
            if (isNewlyChanged) {
              if (!existingTaskData?.contractDate) {
                updates.contractDate = nextDp;
              }
              const existingStatusNorm = normalizeTaskStatus(existingTaskData?.status);
              if (existingStatusNorm === "consultation") {
                updates.status = "contract";
              }
            }
          }
        }

        if (seekerData.photoUrl) {
          updates.customerPhotoUrl = cleanStr(seekerData.photoUrl, 1000);
          updates.photoUrl = cleanStr(seekerData.photoUrl, 1000);
        }
        if (Array.isArray(seekerData.schedules)) {
          updates.schedules = seekerData.schedules;
        }

        const safeCandidate = stripDisallowedTaskFields(removeUndefinedDeep(updates), ctx);
        const diff = diffUpdates(existingTaskData, safeCandidate);
        if (Object.keys(diff).length === 0) continue;

        ops.push({
          ref: db.collection("tasks").doc(tId),
          data: { ...diff, updatedAt: nowIso },
        });
      }

      await commitBatchedUpdates(db, ops);

      // Backlink firstMatchedTaskId to seeker doc if missing
      if (seekerId && firstMatchedTaskId && !taskId) {
        try {
          const backlink: Record<string, any> = { taskId: firstMatchedTaskId };
          if (firstMatchedTaskSerial) backlink.taskSerialNumber = firstMatchedTaskSerial;
          await db.collection("foreign_job_seekers").doc(seekerId).update(backlink);
        } catch {
          // Ignore backlink error if seeker does not exist yet
        }
      }

      return {
        status: 200,
        payload: {
          ok: true,
          updatedCount: ops.length,
          firstMatchedTaskId,
          firstMatchedTaskSerial,
        },
      };
    }

    // -----------------------------------------------------------------------
    // 4. SYNC_JOB_SEEKER_STATUS
    // -----------------------------------------------------------------------
    case "SYNC_JOB_SEEKER_STATUS": {
      const allowed =
        canServer(ctx, "immigration-tasks", "create") ||
        canServer(ctx, "immigration-tasks", "edit") ||
        canServer(ctx, "task-list", "edit");
      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "구직자 상태 동기화 권한이 없습니다." },
        };
      }

      const seekerData =
        body.seekerData && typeof body.seekerData === "object" ? body.seekerData : {};
      const targetSeekerStatus = cleanStr(body.newStatus || seekerData.status, 60);
      if (!targetSeekerStatus) {
        return {
          status: 200,
          payload: {
            ok: true,
            updatedCount: 0,
            targetTaskStatus: null,
            targetTaskLabel: null,
            linkedTasksCount: 0,
          },
        };
      }

      // Resolve mapping from settings/jobSeekerStatusMapping (or safe defaults)
      let mappedTaskStatus = "";
      let mappedLabel = "";
      try {
        const [mappingSnap, taskStatusesSnap] = await Promise.all([
          db.collection("settings").doc("jobSeekerStatusMapping").get(),
          db.collection("admin_settings").doc("task_statuses").get(),
        ]);
        const mappingDoc = mappingSnap.exists ? mappingSnap.data() || {} : {};
        const mappings: any[] = Array.isArray(mappingDoc.mappings) ? mappingDoc.mappings : [];
        const taskStatuses: any[] = taskStatusesSnap.exists && Array.isArray(taskStatusesSnap.data()?.statuses)
          ? taskStatusesSnap.data()!.statuses
          : [];

        const foundRule = mappings.find(
          (m) =>
            String(m?.jobSeekerStatus || m?.seekerStatus || "").trim() === targetSeekerStatus
        );
        if (foundRule) {
          mappedTaskStatus = normalizeTaskStatus(
            foundRule.taskStatus || foundRule.targetTaskStatus || foundRule.taskStatusKey
          );
        } else {
          mappedTaskStatus = normalizeTaskStatus(
            DEFAULT_JOB_SEEKER_STATUS_MAPPINGS[targetSeekerStatus]
          );
        }

        if (mappedTaskStatus) {
          const item = taskStatuses.find(
            (s) => normalizeTaskStatus(s?.key || s?.id || s?.label) === mappedTaskStatus
          );
          mappedLabel = item?.label || mappedTaskStatus;
        }
      } catch {
        mappedTaskStatus = normalizeTaskStatus(
          DEFAULT_JOB_SEEKER_STATUS_MAPPINGS[targetSeekerStatus]
        );
        mappedLabel = mappedTaskStatus;
      }

      if (mappedTaskStatus && !VALID_TASK_STATUSES.has(mappedTaskStatus)) {
        mappedTaskStatus = "";
      }

      const tasksMap = await findLinkedTasksAdmin(db, seekerData);
      const linkedEntries = Array.from(tasksMap.entries()).filter(
        ([, data]) => data?.isDeleted !== true
      );

      if (linkedEntries.length === 0) {
        return {
          status: 200,
          payload: {
            ok: true,
            updatedCount: 0,
            targetTaskStatus: mappedTaskStatus || null,
            targetTaskLabel: mappedLabel || null,
            linkedTasksCount: 0,
          },
        };
      }

      const ops: Array<{ ref: any; data: Record<string, any> }> = [];
      const todayStr = new Date().toISOString().split("T")[0];
      const nowIso = new Date().toISOString();
      const seekerId = cleanStr(seekerData.id, 128);
      const managementNo = cleanStr(seekerData.managementNo, 128);
      const customerId = cleanStr(seekerData.customerId, 128);

      for (const [tId, taskData] of linkedEntries) {
        if (!mappedTaskStatus) continue;
        const currentNorm = normalizeTaskStatus(taskData.status);
        const updates: Record<string, any> = {};

        if (seekerId && (!taskData.jobSeekerId || !taskData.foreignJobSeekerId)) {
          updates.jobSeekerId = seekerId;
          updates.foreignJobSeekerId = seekerId;
        }
        if (managementNo && !taskData.managementNo) updates.managementNo = managementNo;
        if (customerId && !taskData.customerId) updates.customerId = customerId;
        if (!taskData.isJobSeeker) updates.isJobSeeker = true;

        if (currentNorm !== mappedTaskStatus) {
          updates.status = mappedTaskStatus;
          if (mappedTaskStatus === "contract" && !taskData.contractDate) {
            updates.contractDate = todayStr;
          }
          if (mappedTaskStatus === "completion" && !taskData.completedAt) {
            updates.completedAt = todayStr;
          }
          if (mappedTaskStatus !== "completion" && taskData.completedAt) {
            updates.completedAt = "";
          }
        }

        if (Object.keys(updates).length > 0) {
          ops.push({
            ref: db.collection("tasks").doc(tId),
            data: { ...updates, updatedAt: nowIso },
          });
        }
      }

      await commitBatchedUpdates(db, ops);

      // Backlink seeker doc if needed
      if (seekerId && linkedEntries.length > 0) {
        const [primaryId, primaryData] = linkedEntries[0];
        const seekerDocUpdates: Record<string, any> = {};
        if (!seekerData.taskId && primaryId) seekerDocUpdates.taskId = primaryId;
        if (!seekerData.taskSerialNumber && primaryData?.serialNumber) {
          seekerDocUpdates.taskSerialNumber = primaryData.serialNumber;
        }
        if (targetSeekerStatus && seekerData.status !== targetSeekerStatus) {
          seekerDocUpdates.status = targetSeekerStatus;
          seekerDocUpdates.updatedAt = nowIso;
        }
        if (Object.keys(seekerDocUpdates).length > 0) {
          try {
            await db.collection("foreign_job_seekers").doc(seekerId).update(seekerDocUpdates);
          } catch {
            // ignore
          }
        }
      }

      return {
        status: 200,
        payload: {
          ok: true,
          updatedCount: ops.length,
          targetTaskStatus: mappedTaskStatus || null,
          targetTaskLabel: mappedLabel || null,
          linkedTasksCount: linkedEntries.length,
        },
      };
    }

    // -----------------------------------------------------------------------
    // 5. SYNC_SCHEDULE_UPDATE / SYNC_SCHEDULE_DELETE
    // -----------------------------------------------------------------------
    case "SYNC_SCHEDULE_UPDATE":
    case "SYNC_SCHEDULE_DELETE": {
      const isDelete = action === "SYNC_SCHEDULE_DELETE";
      const allowed = isDelete
        ? canServer(ctx, "task-list", "edit") ||
          canServer(ctx, "task-list", "delete") ||
          canServer(ctx, "immigration-tasks", "edit") ||
          canServer(ctx, "immigration-tasks", "delete")
        : canServer(ctx, "task-list", "edit") ||
          canServer(ctx, "immigration-tasks", "edit");

      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "일정 동기화 권한이 없습니다." },
        };
      }

      const scheduleId = cleanStr(body.scheduleId || body.updatedSchedule?.id, 128);
      const taskId = cleanStr(body.taskId, 128);
      if (!scheduleId) {
        return { status: 200, payload: { ok: true, tasksUpdated: 0, seekersUpdated: 0 } };
      }

      const taskScope = getServerMenuScope(ctx, "task-list");

      let jobSeekerId = "";
      let managementNo = "";
      let customerId = "";
      let registrationNumber = "";
      let tasksUpdated = 0;
      let seekersUpdated = 0;
      const nowIso = new Date().toISOString();

      // 1. Primary task (with strict ownership enforcement when taskScope === 'own')
      if (taskId) {
        const primaryRef = db.collection("tasks").doc(taskId);
        const primarySnap = await primaryRef.get();
        if (primarySnap.exists) {
          const tData = primarySnap.data() || {};
          if (taskScope === "own" && tData.assignedStaffId !== ctx.uid) {
            return {
              status: 403,
              payload: {
                ok: false,
                code: "FORBIDDEN",
                error: "본인 담당 업무의 일정만 수정/삭제할 수 있습니다.",
              },
            };
          }
          const curSchedules = Array.isArray(tData.schedules) ? tData.schedules : [];
          const nextSchedules = isDelete
            ? curSchedules.filter((s: any) => s?.id !== scheduleId)
            : curSchedules.some((s: any) => s?.id === scheduleId)
              ? curSchedules.map((s: any) =>
                  s?.id === scheduleId ? { ...s, ...body.updatedSchedule } : s
                )
              : [...curSchedules, body.updatedSchedule];

          await primaryRef.update({ schedules: nextSchedules, updatedAt: nowIso });
          tasksUpdated += 1;

          jobSeekerId = cleanStr(tData.jobSeekerId || tData.foreignJobSeekerId, 128);
          managementNo = cleanStr(tData.managementNo, 128);
          customerId = cleanStr(tData.customerId, 128);
          registrationNumber = cleanStr(tData.registrationNumber, 128);
        }
      }

      // 2. Linked foreign_job_seekers (targeted queries, avoiding full collection scan when possible)
      const seekerIds = new Set<string>();
      if (jobSeekerId) seekerIds.add(jobSeekerId);
      if (taskId) {
        const sSnap = await db.collection("foreign_job_seekers").where("taskId", "==", taskId).get();
        sSnap.forEach((d: any) => seekerIds.add(d.id));
      }
      if (managementNo) {
        const sSnap = await db
          .collection("foreign_job_seekers")
          .where("managementNo", "==", managementNo)
          .get();
        sSnap.forEach((d: any) => seekerIds.add(d.id));
      }
      if (customerId) {
        const sSnap = await db
          .collection("foreign_job_seekers")
          .where("customerId", "==", customerId)
          .get();
        sSnap.forEach((d: any) => seekerIds.add(d.id));
      }
      if (registrationNumber) {
        const sSnap = await db
          .collection("foreign_job_seekers")
          .where("registrationNumber", "==", registrationNumber)
          .get();
        sSnap.forEach((d: any) => seekerIds.add(d.id));
      }

      for (const sId of seekerIds) {
        const sRef = db.collection("foreign_job_seekers").doc(sId);
        const sSnap = await sRef.get();
        if (!sSnap.exists) continue;
        const sData = sSnap.data() || {};
        const curSchedules = Array.isArray(sData.schedules) ? sData.schedules : [];
        const hasMatch = curSchedules.some((s: any) => s?.id === scheduleId);
        if (isDelete && !hasMatch) continue;

        const nextSchedules = isDelete
          ? curSchedules.filter((s: any) => s?.id !== scheduleId)
          : hasMatch
            ? curSchedules.map((s: any) =>
                s?.id === scheduleId ? { ...s, ...body.updatedSchedule } : s
              )
            : [...curSchedules, body.updatedSchedule];

        await sRef.update({ schedules: nextSchedules, updatedAt: nowIso });
        seekersUpdated += 1;

        if (!jobSeekerId) jobSeekerId = sId;
        if (!managementNo && sData.managementNo) managementNo = cleanStr(sData.managementNo, 128);
        if (!customerId && sData.customerId) customerId = cleanStr(sData.customerId, 128);
      }

      // 3. Other linked tasks (by jobSeekerId / foreignJobSeekerId / managementNo / customerId)
      const otherTaskIds = new Set<string>();
      const collectOtherTasks = async (field: string, value: string) => {
        if (!value) return;
        const snap = await db.collection("tasks").where(field, "==", value).get();
        snap.forEach((d: any) => {
          if (d.id !== taskId) otherTaskIds.add(d.id);
        });
      };
      await collectOtherTasks("jobSeekerId", jobSeekerId);
      await collectOtherTasks("foreignJobSeekerId", jobSeekerId);
      await collectOtherTasks("managementNo", managementNo);
      await collectOtherTasks("customerId", customerId);

      for (const oId of otherTaskIds) {
        const oRef = db.collection("tasks").doc(oId);
        const oSnap = await oRef.get();
        if (!oSnap.exists) continue;
        const oData = oSnap.data() || {};
        const curSchedules = Array.isArray(oData.schedules) ? oData.schedules : [];
        if (!curSchedules.some((s: any) => s?.id === scheduleId)) continue;

        const nextSchedules = isDelete
          ? curSchedules.filter((s: any) => s?.id !== scheduleId)
          : curSchedules.map((s: any) =>
              s?.id === scheduleId ? { ...s, ...body.updatedSchedule } : s
            );

        await oRef.update({ schedules: nextSchedules, updatedAt: nowIso });
        tasksUpdated += 1;
      }

      return {
        status: 200,
        payload: { ok: true, tasksUpdated, seekersUpdated },
      };
    }

    // -----------------------------------------------------------------------
    // 6. SYNC_CUSTOMER_DOC_LINK
    // -----------------------------------------------------------------------
    case "SYNC_CUSTOMER_DOC_LINK": {
      const allowed =
        canServer(ctx, "customer-list", "create") ||
        canServer(ctx, "customer-list", "edit") ||
        canServer(ctx, "task-list", "create") ||
        canServer(ctx, "task-list", "edit") ||
        canServer(ctx, "immigration-tasks", "create") ||
        canServer(ctx, "immigration-tasks", "edit");
      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "공통서류 연결 권한이 없습니다." },
        };
      }

      const customerId = cleanStr(body.customerId, 128);
      const documentType = cleanStr(body.documentType, 60);
      const documentSide =
        body.documentSide === "front" || body.documentSide === "back"
          ? body.documentSide
          : undefined;
      const uploadingTaskId = cleanStr(body.uploadingTaskId, 128) || undefined;
      const newDoc = body.newDoc && typeof body.newDoc === "object" ? body.newDoc : null;
      const prevCurrentDocs =
        body.prevCurrentDocs && typeof body.prevCurrentDocs === "object"
          ? body.prevCurrentDocs
          : {};

      if (!customerId || !ALLOWED_COMMON_DOC_TYPES.has(documentType) || !newDoc?.customerDocumentId) {
        return {
          status: 400,
          payload: { ok: false, error: "유효하지 않은 공통서류 연결 요청입니다." },
        };
      }

      const tasksSnap = await db.collection("tasks").where("customerId", "==", customerId).get();
      const candidates = tasksSnap.docs.map((d: any) => ({
        id: d.id,
        ...(d.data() || {}),
      }));

      const actions = computeTaskLinkActionsServer({
        tasks: candidates,
        uploadingTaskId,
        documentType,
        documentSide,
        newDoc: {
          customerDocumentId: cleanStr(newDoc.customerDocumentId, 128),
          version: Number(newDoc.version) || 1,
          linkedAt: cleanStr(newDoc.linkedAt, 60) || new Date().toISOString(),
          ...(documentSide ? { documentSide } : {}),
        },
        prevCurrentDocs,
      });

      const ops: Array<{ ref: any; data: Record<string, any> }> = [];
      for (const act of actions) {
        if (
          (act.action === "update_new" || act.action === "pin_previous") &&
          act.nextLinkedDocuments
        ) {
          ops.push({
            ref: db.collection("tasks").doc(act.taskId),
            data: { linkedDocuments: act.nextLinkedDocuments },
          });
        }
      }

      await commitBatchedUpdates(db, ops);
      return { status: 200, payload: { ok: true, updatedCount: ops.length } };
    }

    // -----------------------------------------------------------------------
    // 7. UNLINK_CUSTOMER_DOC
    // -----------------------------------------------------------------------
    case "UNLINK_CUSTOMER_DOC": {
      const allowed =
        canServer(ctx, "customer-list", "edit") ||
        canServer(ctx, "customer-list", "delete") ||
        canServer(ctx, "task-list", "edit") ||
        canServer(ctx, "task-list", "delete") ||
        canServer(ctx, "immigration-tasks", "edit") ||
        canServer(ctx, "immigration-tasks", "delete");
      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "공통서류 연결 해제 권한이 없습니다." },
        };
      }

      const customerId = cleanStr(body.customerId, 128);
      const documentType = cleanStr(body.documentType, 60);
      const deletedDocId = cleanStr(body.deletedDocId, 128);
      const newCurrentDocId = cleanStr(body.newCurrentDocId, 128);
      const newVersion = Number(body.newVersion) || 0;

      if (!customerId || !ALLOWED_COMMON_DOC_TYPES.has(documentType) || !deletedDocId) {
        return {
          status: 400,
          payload: { ok: false, error: "유효하지 않은 공통서류 연결 해제 요청입니다." },
        };
      }

      const tasksSnap = await db.collection("tasks").where("customerId", "==", customerId).get();
      const ops: Array<{ ref: any; data: Record<string, any> }> = [];

      for (const tDoc of tasksSnap.docs) {
        const tData = tDoc.data() || {};
        if (tData.status === "completion") continue;
        const linkedDocs = tData.linkedDocuments || {};
        if (linkedDocs[documentType]?.customerDocumentId === deletedDocId) {
          const updatedLinked = { ...linkedDocs };
          if (newCurrentDocId) {
            updatedLinked[documentType] = {
              customerDocumentId: newCurrentDocId,
              version: newVersion || 1,
              linkedAt: new Date().toISOString(),
            };
          } else {
            delete updatedLinked[documentType];
          }
          ops.push({
            ref: db.collection("tasks").doc(tDoc.id),
            data: { linkedDocuments: updatedLinked },
          });
        }
      }

      await commitBatchedUpdates(db, ops);
      return { status: 200, payload: { ok: true, updatedCount: ops.length } };
    }

    // -----------------------------------------------------------------------
    // 8. COUNT_DOC_LINKED_TASKS
    // -----------------------------------------------------------------------
    case "COUNT_DOC_LINKED_TASKS": {
      const allowed =
        canServer(ctx, "customer-list", "view") ||
        canServer(ctx, "task-list", "view") ||
        canServer(ctx, "immigration-tasks", "view");
      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "서류 사용 업무 조회 권한이 없습니다." },
        };
      }

      const customerId = cleanStr(body.customerId, 128);
      const customerDocumentId = cleanStr(body.customerDocumentId, 128);
      const driveFileId = cleanStr(body.driveFileId, 128);
      const excludeTaskId = cleanStr(body.excludeTaskId, 128);

      if (!customerId) {
        return { status: 200, payload: { ok: true, count: 0, taskTitles: [], taskIds: [] } };
      }

      const targetDocIds = new Set<string>();
      if (customerDocumentId) targetDocIds.add(customerDocumentId);
      if (driveFileId) {
        const snapDocs = await db
          .collection("customer_documents")
          .where("customerId", "==", customerId)
          .where("driveFileId", "==", driveFileId)
          .get();
        snapDocs.docs.forEach((d: any) => targetDocIds.add(d.id));
      }

      if (targetDocIds.size === 0) {
        return { status: 200, payload: { ok: true, count: 0, taskTitles: [], taskIds: [] } };
      }

      const taskScope = getServerMenuScope(ctx, "task-list");
      const snapTasks = await db.collection("tasks").where("customerId", "==", customerId).get();
      const taskIds: string[] = [];
      const taskTitles: string[] = [];

      for (const tDoc of snapTasks.docs) {
        if (excludeTaskId && tDoc.id === excludeTaskId) continue;
        const data = tDoc.data() || {};
        if (data.deleted || data.isDeleted) continue;

        const linked = data.linkedDocuments || {};
        const referencedIds: string[] = [
          linked.passport?.customerDocumentId,
          linked.profile_image?.customerDocumentId,
          linked.alien_registration_card?.customerDocumentId,
          linked.alien_registration_card?.front?.customerDocumentId,
          linked.alien_registration_card?.back?.customerDocumentId,
        ].filter(Boolean);

        if (referencedIds.some((id) => targetDocIds.has(id))) {
          const isOwned = taskScope === "all" || data.assignedStaffId === ctx.uid;
          taskIds.push(isOwned ? tDoc.id : "other-staff-task");
          const label = isOwned
            ? String(
                data.serialNumber || data.managementNo || data.taskContent || data.title || tDoc.id
              )
            : "타 직원 담당 업무";
          taskTitles.push(label);
        }
      }

      return {
        status: 200,
        payload: { ok: true, count: taskIds.length, taskTitles, taskIds },
      };
    }

    // -----------------------------------------------------------------------
    // 9. CHECK_TASK_DUPLICATE
    // -----------------------------------------------------------------------
    case "CHECK_TASK_DUPLICATE": {
      const allowed =
        canServer(ctx, "task-list", "create") ||
        canServer(ctx, "immigration-tasks", "create");
      if (!allowed) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "중복 업무 확인 권한이 없습니다." },
        };
      }

      const customerId = cleanStr(body.customerId, 128);
      const jobSeekerId = cleanStr(body.jobSeekerId, 128);
      const taskContentKeyword = cleanStr(body.taskContentKeyword, 200);

      if (!customerId || !jobSeekerId) {
        return { status: 200, payload: { ok: true, duplicate: false } };
      }

      const snap = await db
        .collection("tasks")
        .where("customerId", "==", customerId)
        .where("jobSeekerId", "==", jobSeekerId)
        .where("isDeleted", "==", false)
        .get();

      const duplicate = snap.docs.some((d: any) => {
        const content = String(d.data()?.taskContent || "");
        return (
          content.includes(taskContentKeyword) ||
          (content.length > 0 && taskContentKeyword.includes(content))
        );
      });

      return { status: 200, payload: { ok: true, duplicate } };
    }

    // -----------------------------------------------------------------------
    // 10. CUSTOMER_MERGE_* (Strictly Admin or Customer-List All-Scope Edit+Delete)
    // -----------------------------------------------------------------------
    case "CUSTOMER_MERGE_LINKED_COUNTS": {
      if (!canExecuteCustomerMerge(ctx)) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "고객 합치기 조회 권한이 없습니다." },
        };
      }
      const customerId = cleanStr(body.customerId, 128);
      if (!customerId) {
        return { status: 400, payload: { ok: false, error: "customerId가 필요합니다." } };
      }

      const counts: any = {
        tasks: 0,
        seekers: 0,
        docs: 0,
        signatures: 0,
        finance: 0,
        consultations: 0,
        total: 0,
        byCollection: {},
      };

      await Promise.all(
        CUSTOMER_REFERENCE_COLLECTIONS.map(async (spec) => {
          const snap = await db
            .collection(spec.collection)
            .where("customerId", "==", customerId)
            .get();
          counts.byCollection[spec.collection] = snap.size;
          counts[spec.category] += snap.size;
          counts.total += snap.size;
        })
      );

      return { status: 200, payload: { ok: true, counts } };
    }

    case "CUSTOMER_MERGE_COLLECT_DOCS": {
      if (!canExecuteCustomerMerge(ctx)) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "고객 합치기 조회 권한이 없습니다." },
        };
      }
      const customerIds: string[] = Array.isArray(body.customerIds)
        ? body.customerIds.map((id: any) => cleanStr(id, 128)).filter(Boolean)
        : [];
      const requestedCols: string[] = Array.isArray(body.collections)
        ? body.collections.filter((c: any) => ALLOWED_MERGE_COLLECTIONS.has(String(c)))
        : Array.from(ALLOWED_MERGE_COLLECTIONS);

      const recordsByCustomer: Record<string, Record<string, any[]>> = {};
      for (const cid of customerIds.slice(0, 50)) {
        const byCol: Record<string, any[]> = {};
        await Promise.all(
          requestedCols.map(async (colName) => {
            const snap = await db.collection(colName).where("customerId", "==", cid).get();
            byCol[colName] = snap.docs.map((d: any) => ({ id: d.id, ...(d.data() || {}) }));
          })
        );
        recordsByCustomer[cid] = byCol;
      }

      return { status: 200, payload: { ok: true, recordsByCustomer } };
    }

    case "CUSTOMER_MERGE_REASSIGN": {
      if (!canExecuteCustomerMerge(ctx)) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "고객 합치기 실행 권한이 없습니다." },
        };
      }

      const keepId = cleanStr(body.keepId, 128);
      const mergedIds: string[] = Array.isArray(body.mergedIds)
        ? body.mergedIds.map((id: any) => cleanStr(id, 128)).filter((id: string) => id && id !== keepId)
        : [];

      if (!keepId || mergedIds.length === 0) {
        return { status: 400, payload: { ok: false, error: "유효한 고객 합치기 대상이 없습니다." } };
      }

      const movedDocs: Array<{
        collection: string;
        docId: string;
        prevCustomerId: string;
        prevScopeKey?: string;
      }> = [];
      const ops: Array<{ ref: any; data: Record<string, any> }> = [];

      for (const dupId of mergedIds) {
        for (const spec of CUSTOMER_REFERENCE_COLLECTIONS) {
          const snap = await db
            .collection(spec.collection)
            .where("customerId", "==", dupId)
            .get();
          for (const d of snap.docs) {
            const docData = d.data() || {};
            const updatePayload: Record<string, any> = { customerId: keepId };
            const movedEntry: {
              collection: string;
              docId: string;
              prevCustomerId: string;
              prevScopeKey?: string;
            } = {
              collection: spec.collection,
              docId: d.id,
              prevCustomerId: dupId,
            };

            if (spec.hasScopeKey && typeof docData.scopeKey === "string") {
              if (docData.scopeKey === `CUSTOMER_${dupId}` || docData.scopeKey === dupId) {
                updatePayload.scopeKey =
                  docData.scopeKey === dupId ? keepId : `CUSTOMER_${keepId}`;
                movedEntry.prevScopeKey = docData.scopeKey;
              }
            }

            movedDocs.push(movedEntry);
            ops.push({
              ref: db.collection(spec.collection).doc(d.id),
              data: updatePayload,
            });
          }
        }
      }

      if (body.commit !== false) {
        await commitBatchedUpdates(db, ops);
      }

      return { status: 200, payload: { ok: true, movedDocs, updatedCount: ops.length } };
    }

    case "CUSTOMER_MERGE_RESTORE": {
      if (!canExecuteCustomerMerge(ctx)) {
        return {
          status: 403,
          payload: { ok: false, code: "FORBIDDEN", error: "고객 합치기 되돌리기 권한이 없습니다." },
        };
      }

      const movedDocs: any[] = Array.isArray(body.movedDocs) ? body.movedDocs : [];
      const taskLinkedDocSnapshots: any[] = Array.isArray(body.taskLinkedDocSnapshots)
        ? body.taskLinkedDocSnapshots
        : [];
      const ops: Array<{ ref: any; data: Record<string, any> }> = [];

      for (const m of movedDocs) {
        const colName = cleanStr(m?.collection, 60);
        const docId = cleanStr(m?.docId, 128);
        const prevCustomerId = cleanStr(m?.prevCustomerId, 128);
        if (!ALLOWED_MERGE_COLLECTIONS.has(colName) || !docId || !prevCustomerId) continue;

        const restorePayload: Record<string, any> = { customerId: prevCustomerId };
        if (typeof m?.prevScopeKey === "string" && m.prevScopeKey) {
          restorePayload.scopeKey = m.prevScopeKey;
        }
        ops.push({
          ref: db.collection(colName).doc(docId),
          data: restorePayload,
        });
      }

      for (const snap of taskLinkedDocSnapshots) {
        const taskId = cleanStr(snap?.taskId, 128);
        if (!taskId) continue;
        ops.push({
          ref: db.collection("tasks").doc(taskId),
          data: { linkedDocuments: snap.prevLinkedDocuments || {} },
        });
      }

      await commitBatchedUpdates(db, ops);
      return { status: 200, payload: { ok: true, restoredCount: ops.length } };
    }

    default:
      return {
        status: 400,
        payload: { ok: false, error: `지원하지 않는 동기화 작업입니다: ${action}` },
      };
  }
}

// ---------------------------------------------------------------------------
// HTTP Handler (Express & Vercel compatible)
// ---------------------------------------------------------------------------

async function parseRequestJsonBody(req: any): Promise<Record<string, any>> {
  if (req?.body && typeof req.body === "object") {
    return req.body;
  }
  if (typeof req?.body === "string" && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk: any) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === "object" ? parsed : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

function resolveEntitySyncAction(req: any, body: Record<string, any>): string {
  const fromBody = cleanStr(body?.action, 64).toUpperCase();
  if (fromBody) return fromBody;

  try {
    const urlObj = new URL(req?.url || "", "http://localhost");
    const fromQuery = cleanStr(urlObj.searchParams.get("action"), 64).toUpperCase();
    if (fromQuery) return fromQuery;
  } catch {
    // Ignore URL parse issues
  }

  const rawPath = String(req?.originalUrl || req?.url || "").split("?")[0];
  if (rawPath.endsWith("/customer-hard-delete")) return "CUSTOMER_HARD_DELETE";
  if (rawPath.endsWith("/task-hard-delete")) return "TASK_HARD_DELETE";
  if (rawPath.endsWith("/admin/clear-test-data")) return "ADMIN_CLEAR_TEST_DATA";
  return "";
}

export default async function entitySyncHandler(
  req: IncomingMessage | any,
  res: ServerResponse | any
) {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, {
      ok: false,
      code: "METHOD_NOT_ALLOWED",
      error: "POST 요청만 허용됩니다.",
    });
    return;
  }

  const existingAuth = (req as any).staffAuth as StaffAuthSuccess | undefined;
  const authResult = existingAuth?.ok ? existingAuth : await verifyStaffRequest(req);
  if (!authResult.ok) {
    sendStaffAuthError(res, authResult);
    return;
  }

  const db = getAdminDb();
  if (!db) {
    sendJson(res, 503, {
      ok: false,
      code: "SERVICE_UNAVAILABLE",
      error: "서버 데이터베이스 연결이 준비되지 않았습니다.",
    });
    return;
  }

  const body = await parseRequestJsonBody(req);
  const action = resolveEntitySyncAction(req, body);
  if (!action) {
    sendJson(res, 400, { ok: false, error: "action 파라미터가 필요합니다." });
    return;
  }

  try {
    if (action === "ADMIN_CLEAR_TEST_DATA") {
      const result = await executeAdminClearTestData({ authResult, db });
      sendJson(res, result.status, result.payload);
      return;
    }

    const ctx = await loadServerPermissionContext(req, authResult);

    if (action === "TASK_HARD_DELETE") {
      const result = await executeTaskHardDelete({ body, authResult, ctx, db });
      sendJson(res, result.status, result.payload);
      return;
    }

    if (action === "CUSTOMER_HARD_DELETE") {
      const result = await executeCustomerHardDelete({ body, authResult, ctx, db });
      sendJson(res, result.status, result.payload);
      return;
    }

    const result = await executeEntitySyncAction({ action, body, ctx, db });
    sendJson(res, result.status, result.payload);
  } catch (err: any) {
    console.error(`[entity-sync] Error in ${action}:`, err?.message || err);
    sendJson(res, 500, {
      ok: false,
      code: "INTERNAL_ERROR",
      error: "데이터 동기화 처리 중 오류가 발생했습니다.",
    });
  }
}
