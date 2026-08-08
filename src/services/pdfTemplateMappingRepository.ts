import { db } from "../firebase";
import { collection, doc, getDoc, getDocs, query, where, setDoc } from "firebase/firestore";
import { pdfTemplateRegistry } from "../config/pdfTemplateRegistry";

export interface PdfTemplateMappingRepository {
  load(templateKey: string): Promise<{ data: any; ref?: any; id: string } | null>;
  saveDraft(templateKey: string, updateData: any, initialFields?: any, existingRef?: any): Promise<void>;
  publish(templateKey: string, updateData: any, existingRef?: any): Promise<void>;
  rollback(templateKey: string, updateData: any, existingRef?: any): Promise<void>;
}

export class FirestorePdfTemplateMappingRepository implements PdfTemplateMappingRepository {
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

    // 3. Fallback: Search all templates for fileName match (from registry)
    const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
    if (registryEntry) {
      const expectedFileName = registryEntry.pdfPath.split("/").pop()?.toLowerCase().trim();
      if (expectedFileName) {
        try {
          const querySnapshot = await getDocs(collection(db, collectionName));
          for (const docSnap of querySnapshot.docs) {
            const data = docSnap.data();
            if (data.templateKey === templateKey || docSnap.id === templateKey) {
              return { ref: docSnap.ref, data, id: docSnap.id };
            }
            // Match by fileName or nested files
            const files = data.files || [];
            const hasMatchingFile =
              files.some(
                (f: any) => f.fileName && f.fileName.toLowerCase().trim() === expectedFileName
              ) || (data.fileName && data.fileName.toLowerCase().trim() === expectedFileName);

            if (hasMatchingFile) {
              return { ref: docSnap.ref, data, id: docSnap.id };
            }
          }
        } catch (err) {
          // Ignore and proceed
        }
      }
    }

    return null;
  }

  async saveDraft(templateKey: string, updateData: any, initialFields?: any, existingRef?: any): Promise<void> {
    if (existingRef) {
      await setDoc(existingRef, updateData, { merge: true });
    } else {
      const docInfo = await this.load(templateKey);
      if (docInfo && docInfo.ref) {
        await setDoc(docInfo.ref, updateData, { merge: true });
      } else {
        const newDocRef = doc(db, "document_templates", templateKey);
        await setDoc(
          newDocRef,
          {
            ...initialFields,
            ...updateData,
          },
          { merge: true }
        );
      }
    }
  }

  async publish(templateKey: string, updateData: any, existingRef?: any): Promise<void> {
    if (existingRef) {
      await setDoc(existingRef, updateData, { merge: true });
    } else {
      const docInfo = await this.load(templateKey);
      if (!docInfo || !docInfo.ref) {
        throw new Error("서식 템플릿 문서를 찾을 수 없습니다.");
      }
      await setDoc(docInfo.ref, updateData, { merge: true });
    }
  }

  async rollback(templateKey: string, updateData: any, existingRef?: any): Promise<void> {
    if (existingRef) {
      await setDoc(existingRef, updateData, { merge: true });
    } else {
      const docInfo = await this.load(templateKey);
      if (!docInfo || !docInfo.ref) {
        throw new Error("서식 템플릿 문서를 찾을 수 없습니다.");
      }
      await setDoc(docInfo.ref, updateData, { merge: true });
    }
  }
}
