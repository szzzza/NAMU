import { hasUsableTemplatePdf } from '../services/productionPdfTemplateService';
import { listStaffTemplatePdfs } from '../services/staffTemplatePdfService';

export const CANONICAL_TEMPLATE_KEYS_LIST = [
  'integrated_application',
  'warrant_general',
  'warrant_immigration',
  'agency_confirmation',
  'delegation_contract',
  'residence_provider',
] as const;

export type CanonicalKey = (typeof CANONICAL_TEMPLATE_KEYS_LIST)[number];

export function isCanonicalTemplateKey(key: string | null | undefined): key is CanonicalKey {
  return !!key && (CANONICAL_TEMPLATE_KEYS_LIST as readonly string[]).includes(key);
}

/**
 * Normalizes a document or template name for matching:
 * - Strips trailing "(붙임N)" / "(붙임 N)" suffixes (including full-width parentheses)
 * - Removes all whitespace
 * - Lowercases
 */
export function normalizeDocNameForMatch(raw?: string | null): string {
  if (!raw) return '';
  let s = String(raw).trim();
  // Strip repeated trailing "(붙임N)" suffixes before collapsing spaces
  while (/[(\uff08]\s*붙임\s*\d+\s*[)\uff09]\s*$/i.test(s)) {
    s = s.replace(/[(\uff08]\s*붙임\s*\d+\s*[)\uff09]\s*$/i, '').trim();
  }
  return s.replace(/\s+/g, '').toLowerCase();
}

/**
 * Checks whether a template document has a published coordinate mapping
 * ("설정 완료" in the coordinate editor).
 */
export function hasPublishedCoordinateMapping(templateDoc: any): boolean {
  if (!templateDoc) return false;
  if (
    templateDoc.mappingPublished &&
    Array.isArray(templateDoc.mappingPublished.fields) &&
    templateDoc.mappingPublished.fields.length > 0
  ) {
    return true;
  }
  if (
    templateDoc.activeVersionMapping &&
    Array.isArray(templateDoc.activeVersionMapping.fields) &&
    templateDoc.activeVersionMapping.fields.length > 0
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true if the template doc has any usable PDF (write_pdf or pdf, excluding HWP/Word)
 * or at least one registered staff individual PDF.
 */
export function hasAnyUsablePdf(templateDoc: any, hasStaffPdf?: boolean): boolean {
  if (hasStaffPdf) return true;
  return hasUsableTemplatePdf(templateDoc);
}

export type TemplateAutoFillStatus = 'canonical' | 'ready' | 'needs_coords' | 'needs_pdf';

export function getTemplateAutoFillStatus(
  templateDoc: any,
  opts?: { isCanonical?: boolean; hasStaffPdf?: boolean }
): TemplateAutoFillStatus {
  if (opts?.isCanonical) return 'canonical';
  if (!hasAnyUsablePdf(templateDoc, opts?.hasStaffPdf)) {
    return 'needs_pdf';
  }
  if (!hasPublishedCoordinateMapping(templateDoc)) {
    return 'needs_coords';
  }
  return 'ready';
}

/**
 * Matches a checklist item to a template document.
 * Priority:
 * 1. Explicit templateId (resolvedTemplateId or item.templateId) exact ID match
 * 2. Name match ignoring whitespace and trailing "(붙임N)"
 */
export function findMatchingTemplateDoc(
  item: { text?: string | null; templateId?: string | null },
  templates: any[],
  resolvedTemplateId?: string | null
): any | undefined {
  if (!Array.isArray(templates) || templates.length === 0) return undefined;

  const preferredId = (resolvedTemplateId || item?.templateId || '').trim();
  if (preferredId) {
    const byId = templates.find((t) => t?.id === preferredId);
    if (byId) return byId;
  }

  const normalizedItem = normalizeDocNameForMatch(item?.text);
  if (!normalizedItem) return undefined;

  return templates.find((t) => {
    if (!t) return false;
    if (normalizeDocNameForMatch(t.name) === normalizedItem) return true;
    if (normalizeDocNameForMatch(t.fileName) === normalizedItem) return true;
    if (Array.isArray(t.files)) {
      for (const f of t.files) {
        if (!f?.fileName) continue;
        const base = String(f.fileName).replace(/\.[^/.]+$/, '');
        if (
          normalizeDocNameForMatch(f.fileName) === normalizedItem ||
          normalizeDocNameForMatch(base) === normalizedItem
        ) {
          return true;
        }
      }
    }
    return false;
  });
}

export function isCustomInputBindingKey(key?: string | null): boolean {
  if (!key) return false;
  return key.startsWith('custom_input_') || key.startsWith('custom_check_');
}

export function isCustomCheckBindingKey(key?: string | null): boolean {
  if (!key) return false;
  return key.startsWith('custom_check_');
}

export function formatTodayParts(date: Date = new Date()) {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return {
    todayDate: `${y}-${m}-${d}`,
    todayDateDot: `${y}. ${m}. ${d}.`,
    todayYear: y,
    todayMonth: m,
    todayDay: d,
  };
}

// Lightweight cache for which template IDs have at least 1 doc in `staff_pdfs`
const staffPdfPresenceCache = new Map<string, boolean>();
const staffPdfPresenceTs = new Map<string, number>();
const CACHE_TTL_MS = 60_000;

export function invalidateStaffPdfPresenceCache(templateId?: string) {
  if (templateId) {
    staffPdfPresenceCache.delete(templateId);
    staffPdfPresenceTs.delete(templateId);
  } else {
    staffPdfPresenceCache.clear();
    staffPdfPresenceTs.clear();
  }
}

export async function loadStaffPdfTemplateIdSet(
  templateIds: string[],
  options?: { forceRefresh?: boolean }
): Promise<Set<string>> {
  const result = new Set<string>();
  const uniqueIds = Array.from(new Set(templateIds.filter(Boolean)));
  const now = Date.now();

  await Promise.all(
    uniqueIds.map(async (id) => {
      if (
        !options?.forceRefresh &&
        staffPdfPresenceCache.has(id) &&
        now - (staffPdfPresenceTs.get(id) || 0) < CACHE_TTL_MS
      ) {
        if (staffPdfPresenceCache.get(id)) result.add(id);
        return;
      }
      try {
        const map = await listStaffTemplatePdfs(id);
        const hasAny = !!map && Object.keys(map).length > 0;
        staffPdfPresenceCache.set(id, hasAny);
        staffPdfPresenceTs.set(id, now);
        if (hasAny) result.add(id);
      } catch {
        staffPdfPresenceCache.set(id, false);
        staffPdfPresenceTs.set(id, now);
      }
    })
  );

  return result;
}
