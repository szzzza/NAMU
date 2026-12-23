export interface TestAccountLike {
  uid?: string;
  isTestAccount?: boolean;
}

export interface TestRecordLike {
  createdById?: string | null;
  assignedStaffId?: string | null;
  uploadedById?: string | null;
  sourceCreatedById?: string | null;
  sourceAssignedStaffId?: string | null;
}

export function isTestAccountUser(u?: TestAccountLike | null): boolean {
  return Boolean(u?.isTestAccount);
}

export function getTestAccountUids(users?: ReadonlyArray<TestAccountLike> | null): Set<string> {
  const uids = new Set<string>();
  if (!users) return uids;
  for (const u of users) {
    if (u?.uid && isTestAccountUser(u)) {
      uids.add(u.uid);
    }
  }
  return uids;
}

export function isTestRecord(
  record: TestRecordLike | null | undefined,
  testAccountUids: ReadonlySet<string>
): boolean {
  if (!record || !testAccountUids || testAccountUids.size === 0) return false;
  const candidateIds = [
    record.createdById,
    record.assignedStaffId,
    record.uploadedById,
    record.sourceCreatedById,
    record.sourceAssignedStaffId,
  ];
  for (const id of candidateIds) {
    if (typeof id === 'string' && id && testAccountUids.has(id)) {
      return true;
    }
  }
  return false;
}

export function isRecordOwnedByUser(
  record: TestRecordLike | null | undefined,
  viewerUid?: string | null
): boolean {
  if (!record || !viewerUid) return false;
  return (
    record.createdById === viewerUid ||
    record.assignedStaffId === viewerUid ||
    record.uploadedById === viewerUid ||
    record.sourceCreatedById === viewerUid ||
    record.sourceAssignedStaffId === viewerUid
  );
}

/**
 * Determines whether a record should be visible in list views (TaskList, FinanceManagement lists).
 * - Non-test records: visible to everyone (normal rules).
 * - Test records: visible to admins (for identification & cleanup) and to the test account owner themselves,
 *   hidden from all other regular users.
 */
export function canSeeTestRecord(
  record: TestRecordLike | null | undefined,
  testAccountUids: ReadonlySet<string>,
  viewer?: { uid?: string | null; role?: string | null } | null
): boolean {
  if (!isTestRecord(record, testAccountUids)) return true;
  if (viewer?.role === 'admin') return true;
  if (viewer?.uid && isRecordOwnedByUser(record, viewer.uid)) return true;
  return false;
}
