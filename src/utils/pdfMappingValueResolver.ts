import { PdfFieldMapping } from "../types/pdfMapping";

/**
 * Resolves the value of a PDF mapping field from the fieldValues dictionary.
 * 
 * Required priority:
 * 1. fieldValues[mapping.fieldKey]
 * 2. fieldValues[mapping.bindingKey], when bindingKey exists
 * 3. undefined
 */
export function resolvePdfMappingValue(
  mapping: PdfFieldMapping,
  fieldValues: Record<string, any>
): any {
  if (fieldValues[mapping.fieldKey] !== undefined) {
    return fieldValues[mapping.fieldKey];
  }
  if (mapping.bindingKey && fieldValues[mapping.bindingKey] !== undefined) {
    return fieldValues[mapping.bindingKey];
  }
  return undefined;
}
