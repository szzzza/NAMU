export const OTHER_TASK_CONTENT = '기타';

export function isOtherTaskContent(content?: string | null): boolean {
  return (content || '').trim() === OTHER_TASK_CONTENT;
}

export function getTaskContentLabel(
  taskContent?: string | null,
  customTaskContent?: string | null,
): string {
  const base = (taskContent || '').trim();
  if (!base) return '';
  if (isOtherTaskContent(base)) {
    const custom = (customTaskContent || '').trim();
    return custom ? `${OTHER_TASK_CONTENT} · ${custom}` : OTHER_TASK_CONTENT;
  }
  return base;
}

export function sanitizeDriveFolderSegment(value?: string | null): string {
  return (value || '')
    .replace(/[\/\\:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getTaskDriveFolderContent(
  taskContent?: string | null,
  customTaskContent?: string | null,
): string {
  const raw = isOtherTaskContent(taskContent)
    ? (customTaskContent || '').trim() || OTHER_TASK_CONTENT
    : (taskContent || '').trim();
  return sanitizeDriveFolderSegment(raw);
}
