import { PdfTemplateMappingRepository } from "./pdfTemplateMappingRepository";
import { PdfTemplateVersion } from "../types/pdfMapping";

export class InMemoryPdfTemplateMappingRepository implements PdfTemplateMappingRepository {
  public store: Record<string, any>;
  public versionStore: Record<string, Record<string, PdfTemplateVersion>>;

  constructor(initialStore: Record<string, any> = {}, initialVersions: Record<string, Record<string, PdfTemplateVersion>> = {}) {
    this.store = initialStore;
    this.versionStore = initialVersions;
  }

  async load(templateKey: string): Promise<{ data: any; id: string } | null> {
    const data = this.store[templateKey];
    if (data === undefined) {
      return null;
    }
    return { data, id: templateKey };
  }

  async saveDraft(templateKey: string, updateData: any, initialFields?: any, existingRef?: any): Promise<void> {
    const existing = this.store[templateKey] || {};
    this.store[templateKey] = {
      ...initialFields,
      ...existing,
      ...updateData
    };
  }

  async publish(templateKey: string, updateData: any, existingRef?: any): Promise<void> {
    const existing = this.store[templateKey] || {};
    this.store[templateKey] = {
      ...existing,
      ...updateData
    };
  }

  async rollback(templateKey: string, updateData: any, existingRef?: any): Promise<void> {
    const existing = this.store[templateKey] || {};
    this.store[templateKey] = {
      ...existing,
      ...updateData
    };
  }

  async loadVersion(templateId: string, versionId: string): Promise<PdfTemplateVersion | null> {
    const versions = this.versionStore[templateId];
    if (!versions || !versions[versionId]) return null;
    return versions[versionId];
  }

  async listVersions(templateId: string): Promise<PdfTemplateVersion[]> {
    const versions = this.versionStore[templateId] || {};
    const list = Object.values(versions);
    list.sort((a, b) => (b.versionNumber || 0) - (a.versionNumber || 0));
    return list;
  }

  async saveVersion(templateId: string, versionData: PdfTemplateVersion): Promise<void> {
    if (!this.versionStore[templateId]) {
      this.versionStore[templateId] = {};
    }
    this.versionStore[templateId][versionData.id] = { ...versionData };
  }

  async updateVersion(templateId: string, versionId: string, updateData: Partial<PdfTemplateVersion>): Promise<void> {
    if (!this.versionStore[templateId] || !this.versionStore[templateId][versionId]) {
      throw new Error(`Version ${versionId} not found`);
    }
    this.versionStore[templateId][versionId] = {
      ...this.versionStore[templateId][versionId],
      ...updateData,
    };
  }

  async activateVersionTransaction(
    templateId: string,
    versionId: string,
    adminUserId: string,
    adminUserName?: string
  ): Promise<{ success: boolean; error?: string; activeVersion?: PdfTemplateVersion }> {
    const parent = this.store[templateId] || {};
    const versions = this.versionStore[templateId] || {};
    const target = versions[versionId];
    if (!target) {
      return { success: false, error: "Target version not found" };
    }

    const currentActiveId = parent.activeVersionId;
    if (currentActiveId && versions[currentActiveId]) {
      versions[currentActiveId].status = "archived";
    }

    const now = new Date().toISOString();
    target.status = "active";
    target.isMappingConfirmed = true;
    target.activatedAt = now;
    target.activatedBy = adminUserId;
    target.activatedByName = adminUserName || "";

    parent.versionManagementEnabled = true;
    parent.activeVersionId = versionId;
    parent.activeVersionNumber = target.versionNumber;
    parent.activeVersionMapping = target.mapping;
    parent.activeVersionPdfSource = target.pdfSource;
    parent.hasPendingReviewVersion = false;
    parent.updatedAt = now;
    parent.updatedBy = adminUserId;

    this.store[templateId] = parent;
    return { success: true, activeVersion: target };
  }

  async enableVersionManagement(
    templateId: string,
    initialVersion: PdfTemplateVersion,
    parentMeta: any
  ): Promise<void> {
    if (!this.versionStore[templateId]) {
      this.versionStore[templateId] = {};
    }
    this.versionStore[templateId][initialVersion.id] = { ...initialVersion };
    const existing = this.store[templateId] || {};
    this.store[templateId] = {
      ...existing,
      ...parentMeta,
    };
  }
}
