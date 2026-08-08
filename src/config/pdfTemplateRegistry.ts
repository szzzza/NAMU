import { PdfTemplateMapping } from "../types/pdfMapping";
import { warrantMapping } from "./pdfMappings/warrantMapping";
import { agencyConfirmationMapping } from "./pdfMappings/agencyConfirmationMapping";
import { delegationContractMapping } from "./pdfMappings/delegationContractMapping";
import { residenceProviderMapping } from "./pdfMappings/residenceProviderMapping";
import { integratedApplicationMapping } from "./pdfMappings/integratedApplicationMapping";

export interface PdfTemplateRegistryEntry {
  templateKey: string;
  displayName: string;
  pdfPath: string;
  mapping: PdfTemplateMapping;
  version: number;
  variant?: "general" | "immigration";
}

export const pdfTemplateRegistry: PdfTemplateRegistryEntry[] = [
  {
    templateKey: "warrant_general",
    displayName: "위임장 (일반)",
    pdfPath: "/contract/warrant.pdf",
    mapping: warrantMapping,
    version: warrantMapping.version,
    variant: "general",
  },
  {
    templateKey: "warrant_immigration",
    displayName: "위임장 (출입국)",
    pdfPath: "/contract/warrant_immigration.pdf",
    mapping: warrantMapping,
    version: warrantMapping.version,
    variant: "immigration",
  },
  {
    templateKey: "agency_confirmation",
    displayName: "대행업무수행확인서",
    pdfPath: "/contract/Agency Certificate.pdf",
    mapping: agencyConfirmationMapping,
    version: agencyConfirmationMapping.version,
  },
  {
    templateKey: "delegation_contract",
    displayName: "위임계약서",
    pdfPath: "/contract/mandate.pdf",
    mapping: delegationContractMapping,
    version: delegationContractMapping.version,
  },
  {
    templateKey: "residence_provider",
    displayName: "거주숙소제공확인서",
    pdfPath: "/contract/Confirmation_of_Residence.pdf",
    mapping: residenceProviderMapping,
    version: residenceProviderMapping.version,
  },
  {
    templateKey: "integrated_application",
    displayName: "통합신청서",
    pdfPath: "/contract/application.pdf",
    mapping: integratedApplicationMapping,
    version: integratedApplicationMapping.version,
  },
];
