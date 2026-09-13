export interface FileDirtyCheckInput {
  // Attached files
  profilePhotoFile?: File | null;
  passportFile?: File | null;
  arcFrontFile?: File | null;
  arcBackFile?: File | null;
  arcFile?: File | null;
  checklistFile?: File | null;
  commonFiles?: File[] | null;
  additionalFiles?: { file: File; name: string }[] | null;
  pendingFiles?: any[] | null;

  // Change tracking flags / arrays
  filesAdded?: boolean;
  filesRemoved?: boolean;
  filesReplaced?: boolean;
  profilePhotoChanged?: boolean;
  fileScopeChanged?: boolean;
  removedFileIds?: string[] | null;
  replacedFileIds?: string[] | null;

  // Target Drive folder change requirement
  targetFolderChanged?: boolean;
}

/**
 * Common file dirty checker used by Job Seeker registration and Task creation/update.
 * Returns true if ANY file operation (upload, replace, delete, move, category change) is required.
 * If false, ALL Google Drive operations (folder creation, folder check, file upload, move, trash, reconcile)
 * can be safely skipped to ensure instant saving.
 */
export function isFileDirty(input: FileDirtyCheckInput): boolean {
  if (!input) return false;

  // Direct boolean flags
  if (
    input.filesAdded ||
    input.filesRemoved ||
    input.filesReplaced ||
    input.profilePhotoChanged ||
    input.fileScopeChanged ||
    input.targetFolderChanged
  ) {
    return true;
  }

  // Check individual single file inputs
  if (
    input.profilePhotoFile ||
    input.passportFile ||
    input.arcFrontFile ||
    input.arcBackFile ||
    input.arcFile ||
    input.checklistFile
  ) {
    return true;
  }

  // Check array inputs
  if (input.commonFiles && input.commonFiles.length > 0) return true;
  if (input.additionalFiles && input.additionalFiles.length > 0) return true;

  // Check pendingFiles array (e.g. in TaskList modal)
  if (input.pendingFiles && input.pendingFiles.length > 0) {
    for (const pf of input.pendingFiles) {
      if (pf) {
        // If item is a File instance, or has un-uploaded local file, or missing driveFileId
        if (pf instanceof File || pf.rawFile || pf.file || !pf.driveFileId) {
          return true;
        }
      }
    }
  }

  // Check removed or replaced ID lists
  if (input.removedFileIds && input.removedFileIds.length > 0) return true;
  if (input.replacedFileIds && input.replacedFileIds.length > 0) return true;

  return false;
}
