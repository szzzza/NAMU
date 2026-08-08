import { PdfTemplateMappingRepository } from "./pdfTemplateMappingRepository";

export class InMemoryPdfTemplateMappingRepository implements PdfTemplateMappingRepository {
  public store: Record<string, any>;

  constructor(initialStore: Record<string, any> = {}) {
    this.store = initialStore;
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
}
