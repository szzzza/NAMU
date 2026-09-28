import { db } from "../firebase";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  setDoc,
  updateDoc,
  orderBy,
  runTransaction
} from "firebase/firestore";
import { pdfTemplateRegistry } from "../config/pdfTemplateRegistry";
import { PdfTemplateVersion } from "../types/pdfMapping";

/**
 * Recursively removes any `undefined` values from an object or array before passing to Firestore.
 * In Firestore, `undefined` field values cause Transaction / set / update operations to throw an error.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof data === "object") {
    if (data instanceof Date) {
      return data.toISOString() as unknown as T;
    }
    const sanitized: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        sanitized[key] = sanitizeForFirestore(value);
      }
    }
    return sanitized as T;
  }
  return data;
}

export interface PdfTemplateMappingRepository {
  load(templateKey: string): Promise<{ data: any; ref?: any; id: string } | null>;
  saveDraft(templateKey: string, updateData: any, initialFields?: any, existingRef?: any): Promise<void>;
  publish(templateKey: string, updateData: any, existingRef?: any): Promise<void>;
  rollback(templateKey: string, updateData: any, existingRef?: any): Promise<void>;
  
  // Versioning operations
  loadVersion(templateId: string, versionId: string): Promise<PdfTemplateVersion | null>;
  listVersions(templateId: string): Promise<PdfTemplateVersion[]>;
  saveVersion(templateId: string, versionData: PdfTemplateVersion): Promise<void>;
  updateVersion(templateId: string, versionId: string, updateData: Partial<PdfTemplateVersion>): Promise<void>;
  activateVersionTransaction(
    templateId: string,
    versionId: string,
    adminUserId: string,
    adminUserName?: string
  ): Promise<{ success: boolean; error?: string; activeVersion?: PdfTemplateVersion }>;
  enableVersionManagement(
    templateId: string,
    initialVersion: PdfTemplateVersion,
    parentMeta: any
  ): Promise<void>;
}

export class FirestorePdfTemplateMappingRepository implements PdfTemplateMappingRepository {
  /**
   * Resolves the canonical document reference and ID in Firestore.
   */
  async getResolvedDocInfo(templateKeyOrId: string): Promise<{ data: any; ref: any; id: string }> {
    const loaded = await this.load(templateKeyOrId);
    if (loaded && loaded.id && loaded.ref) {
      return loaded;
    }
    const directRef = doc(db, "document_templates", templateKeyOrId);
    return { id: templateKeyOrId, ref: directRef, data: null };
  }

  async load(templateKey: string): Promise<{ data: any; ref: any; id: string } | null> {
    const collectionName = "document_templates";

    // 1. Try fetching by document ID directly (if document ID is templateKey)
    const docRef = doc(db, collectionName, templateKey);
    try {
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        return { ref: docRef, data: docSnap.data(), id: docSnap.id };
      }
    } catch (err) {
      // Ignore and proceed to query
    }

    // 2. Query by templateKey field
    try {
      const q = query(collection(db, collectionName), where("templateKey", "==", templateKey));
      const querySnapshot = await getDocs(q);
      if (!querySnapshot.empty) {
        const firstDoc = querySnapshot.docs[0];
        return { ref: firstDoc.ref, data: firstDoc.data(), id: firstDoc.id };
      }
    } catch (err) {
      // Ignore and proceed
    }

    // 3. Fallback: Search all templates for fileName or id match
    const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
    const expectedFileName = registryEntry?.pdfPath.split("/").pop()?.toLowerCase().trim();

    try {
      const querySnapshot = await getDocs(collection(db, collectionName));
      for (const docSnap of querySnapshot.docs) {
        const data = docSnap.data();
        if (data.templateKey === templateKey || docSnap.id === templateKey) {
          return { ref: docSnap.ref, data, id: docSnap.id };
        }
        if (expectedFileName) {
          const files = data.files || [];
          const hasMatchingFile =
            files.some(
              (f: any) => f.fileName && f.fileName.toLowerCase().trim() === expectedFileName
            ) || (data.fileName && data.fileName.toLowerCase().trim() === expectedFileName);

          if (hasMatchingFile) {
            return { ref: docSnap.ref, data, id: docSnap.id };
          }
        }
      }
    } catch (err) {
      // Ignore and proceed
    }

    return null;
  }

  async saveDraft(templateKey: string, updateData: any, initialFields?: any, existingRef?: any): Promise<void> {
    const cleanUpdate = sanitizeForFirestore(updateData);
    
    // Always persist to local cache for instant resilience
    try {
      if (typeof window !== "undefined" && window.localStorage && cleanUpdate.mappingDraft) {
        localStorage.setItem(`cached_pdf_draft_${templateKey}`, JSON.stringify(cleanUpdate.mappingDraft));
      }
    } catch (e) {}

    if (existingRef) {
      await setDoc(existingRef, cleanUpdate, { merge: true });
    } else {
      const docInfo = await this.getResolvedDocInfo(templateKey);
      if (docInfo && docInfo.ref) {
        await setDoc(docInfo.ref, cleanUpdate, { merge: true });
      } else {
        const newDocRef = doc(db, "document_templates", templateKey);
        await setDoc(
          newDocRef,
          sanitizeForFirestore({
            ...initialFields,
            ...updateData,
          }),
          { merge: true }
        );
      }
    }
  }

  async publish(templateKey: string, updateData: any, existingRef?: any): Promise<void> {
    const cleanUpdate = sanitizeForFirestore(updateData);
    
    // Sync to local cache
    try {
      if (typeof window !== "undefined" && window.localStorage && cleanUpdate.mappingPublished) {
        localStorage.setItem(`cached_pdf_published_${templateKey}`, JSON.stringify(cleanUpdate.mappingPublished));
      }
    } catch (e) {}

    if (existingRef) {
      await setDoc(existingRef, cleanUpdate, { merge: true });
    } else {
      const docInfo = await this.getResolvedDocInfo(templateKey);
      if (!docInfo || !docInfo.ref) {
        throw new Error("서식 템플릿 문서를 찾을 수 없습니다.");
      }
      await setDoc(docInfo.ref, cleanUpdate, { merge: true });
    }
  }

  async rollback(templateKey: string, updateData: any, existingRef?: any): Promise<void> {
    const cleanUpdate = sanitizeForFirestore(updateData);
    if (existingRef) {
      await setDoc(existingRef, cleanUpdate, { merge: true });
    } else {
      const docInfo = await this.getResolvedDocInfo(templateKey);
      if (!docInfo || !docInfo.ref) {
        throw new Error("서식 템플릿 문서를 찾을 수 없습니다.");
      }
      await setDoc(docInfo.ref, cleanUpdate, { merge: true });
    }
  }

  // Versioning operations
  async loadVersion(templateId: string, versionId: string): Promise<PdfTemplateVersion | null> {
    try {
      const docInfo = await this.getResolvedDocInfo(templateId);
      const versionDocRef = doc(db, "document_templates", docInfo.id, "versions", versionId);
      const snap = await getDoc(versionDocRef);
      if (snap.exists()) {
        const ver = { ...snap.data(), id: snap.id } as PdfTemplateVersion;
        return ver;
      }
    } catch (err) {
      console.error(`Failed to load version ${versionId} for template ${templateId}:`, err);
    }

    // Local storage fallback
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const cachedStr = localStorage.getItem(`cached_pdf_version_${templateId}_${versionId}`);
        if (cachedStr) {
          return JSON.parse(cachedStr) as PdfTemplateVersion;
        }
      }
    } catch (e) {}

    return null;
  }

  async listVersions(templateId: string): Promise<PdfTemplateVersion[]> {
    try {
      const docInfo = await this.getResolvedDocInfo(templateId);
      const versionsCol = collection(db, "document_templates", docInfo.id, "versions");
      
      // Load on demand ordered by versionNumber descending
      let list: PdfTemplateVersion[] = [];
      try {
        const q = query(versionsCol, orderBy("versionNumber", "desc"));
        const snap = await getDocs(q);
        list = snap.docs.map((d) => ({
          ...d.data(),
          id: d.id,
        } as PdfTemplateVersion));
      } catch (err) {
        // Fallback without orderBy
        const snap = await getDocs(versionsCol);
        list = snap.docs.map((d) => ({
          ...d.data(),
          id: d.id,
        } as PdfTemplateVersion));
        list.sort((a, b) => (b.versionNumber || 0) - (a.versionNumber || 0));
      }

      if (list.length > 0) {
        try {
          if (typeof window !== "undefined" && window.localStorage) {
            localStorage.setItem(`cached_pdf_versions_${templateId}`, JSON.stringify(list));
          }
        } catch (e) {}
        return list;
      }
    } catch (err) {
      console.error(`Failed to list versions for template ${templateId}:`, err);
    }

    // Local storage fallback
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const cached = localStorage.getItem(`cached_pdf_versions_${templateId}`);
        if (cached) {
          return JSON.parse(cached) as PdfTemplateVersion[];
        }
      }
    } catch (e) {}

    return [];
  }

  async saveVersion(templateId: string, versionData: PdfTemplateVersion): Promise<void> {
    const docInfo = await this.getResolvedDocInfo(templateId);
    const versionDocRef = doc(db, "document_templates", docInfo.id, "versions", versionData.id);
    const sanitized = sanitizeForFirestore(versionData);
    await setDoc(versionDocRef, sanitized, { merge: true });

    // Local storage sync
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        localStorage.setItem(`cached_pdf_version_${templateId}_${versionData.id}`, JSON.stringify(versionData));
      }
    } catch (e) {}
  }

  async updateVersion(templateId: string, versionId: string, updateData: Partial<PdfTemplateVersion>): Promise<void> {
    const docInfo = await this.getResolvedDocInfo(templateId);
    const versionDocRef = doc(db, "document_templates", docInfo.id, "versions", versionId);
    const sanitized = sanitizeForFirestore(updateData);
    await setDoc(versionDocRef, sanitized as any, { merge: true });

    // Local storage sync
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const cached = this.loadVersion(templateId, versionId);
        cached.then(ver => {
          if (ver) {
            localStorage.setItem(`cached_pdf_version_${templateId}_${versionId}`, JSON.stringify({ ...ver, ...updateData }));
          }
        });
      }
    } catch (e) {}
  }

  async activateVersionTransaction(
    templateId: string,
    versionId: string,
    adminUserId: string,
    adminUserName?: string
  ): Promise<{ success: boolean; error?: string; activeVersion?: PdfTemplateVersion }> {
    try {
      const docInfo = await this.getResolvedDocInfo(templateId);
      const parentRef = docInfo.ref;
      const targetVersionRef = doc(db, "document_templates", docInfo.id, "versions", versionId);

      const result = await runTransaction(db, async (transaction) => {
        const parentSnap = await transaction.get(parentRef);
        const parentData = parentSnap.exists() ? (parentSnap.data() as any) : ({} as any);

        const targetVersionSnap = await transaction.get(targetVersionRef);
        if (!targetVersionSnap.exists()) {
          throw new Error("활성화하려는 버전 문서를 찾을 수 없습니다.");
        }
        const targetVersionData = targetVersionSnap.data() as PdfTemplateVersion;

        // Archive current active version if exists and different
        const currentActiveVersionId = parentData?.activeVersionId;
        if (currentActiveVersionId && currentActiveVersionId !== versionId) {
          const prevVersionRef = doc(db, "document_templates", docInfo.id, "versions", currentActiveVersionId);
          const prevSnap = await transaction.get(prevVersionRef);
          if (prevSnap.exists()) {
            transaction.update(prevVersionRef, sanitizeForFirestore({
              status: "archived",
              updatedAt: new Date().toISOString(),
              updatedBy: adminUserId,
            }));
          }
        }

        const now = new Date().toISOString();
        const updatedTargetVersion: PdfTemplateVersion = {
          ...targetVersionData,
          id: versionId,
          status: "active",
          isMappingConfirmed: true,
          activatedAt: now,
          activatedBy: adminUserId,
          activatedByName: adminUserName || "",
          updatedAt: now,
          updatedBy: adminUserId,
        };

        // Update target version to active
        transaction.set(targetVersionRef, sanitizeForFirestore(updatedTargetVersion), { merge: true });

        // Update parent template document
        const parentUpdates = sanitizeForFirestore({
          templateKey: templateId,
          versionManagementEnabled: true,
          activeVersionId: versionId,
          activeVersionNumber: targetVersionData.versionNumber,
          activeVersionMapping: targetVersionData.mapping,
          activeVersionPdfSource: targetVersionData.pdfSource,
          mappingPublished: targetVersionData.mapping,
          mappingDraft: targetVersionData.mapping,
          hasPendingReviewVersion: false,
          updatedAt: now,
          updatedBy: adminUserId,
        });

        if (!parentSnap.exists()) {
          transaction.set(parentRef, parentUpdates, { merge: true });
        } else {
          transaction.update(parentRef, parentUpdates);
        }

        return updatedTargetVersion;
      });

      // Update local storage
      try {
        if (typeof window !== "undefined" && window.localStorage && result?.mapping) {
          localStorage.setItem(`cached_pdf_published_${templateId}`, JSON.stringify(result.mapping));
          localStorage.setItem(`cached_pdf_draft_${templateKeyOrId(templateId)}`, JSON.stringify(result.mapping));
        }
      } catch (e) {}

      return { success: true, activeVersion: result };
    } catch (err: any) {
      console.error(`Transaction failed activating version ${versionId} for template ${templateId}:`, err);
      return { success: false, error: err.message || String(err) };
    }
  }

  async enableVersionManagement(
    templateId: string,
    initialVersion: PdfTemplateVersion,
    parentMeta: any
  ): Promise<void> {
    const docInfo = await this.getResolvedDocInfo(templateId);
    const parentRef = docInfo.ref;
    const versionRef = doc(db, "document_templates", docInfo.id, "versions", initialVersion.id);

    await runTransaction(db, async (transaction) => {
      const parentSnap = await transaction.get(parentRef);
      const isInitialConfirmed = !!initialVersion.isMappingConfirmed;

      const parentDataToSave = sanitizeForFirestore({
        ...parentMeta,
        templateKey: templateId,
        versionManagementEnabled: true,
        activeVersionId: isInitialConfirmed ? initialVersion.id : null,
        activeVersionNumber: isInitialConfirmed ? initialVersion.versionNumber : null,
        latestVersionNumber: initialVersion.versionNumber,
        versionCount: 1,
        hasPendingReviewVersion: !isInitialConfirmed,
        activeVersionMapping: isInitialConfirmed ? initialVersion.mapping : null,
        activeVersionPdfSource: isInitialConfirmed ? initialVersion.pdfSource : null,
        mappingDraft: initialVersion.mapping,
        mappingPublished: isInitialConfirmed ? initialVersion.mapping : null,
        updatedAt: new Date().toISOString(),
      });

      if (!parentSnap.exists()) {
        transaction.set(parentRef, parentDataToSave, { merge: true });
      } else {
        transaction.update(parentRef, parentDataToSave);
      }
      transaction.set(versionRef, sanitizeForFirestore(initialVersion), { merge: true });
    });

    try {
      if (typeof window !== "undefined" && window.localStorage) {
        localStorage.setItem(`cached_pdf_version_${templateId}_${initialVersion.id}`, JSON.stringify(initialVersion));
        localStorage.setItem(`cached_pdf_versions_${templateId}`, JSON.stringify([initialVersion]));
      }
    } catch (e) {}
  }
}

function templateKeyOrId(t: string) {
  return t;
}
