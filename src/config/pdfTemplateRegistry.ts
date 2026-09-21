import { PdfTemplateMapping } from "../types/pdfMapping";
import { warrantMapping } from "./pdfMappings/warrantMapping";
import { agencyConfirmationMapping } from "./pdfMappings/agencyConfirmationMapping";
import { delegationContractMapping } from "./pdfMappings/delegationContractMapping";
import { residenceProviderMapping } from "./pdfMappings/residenceProviderMapping";
import { integratedApplicationMapping } from "./pdfMappings/integratedApplicationMapping";

export interface PdfTemplateRegistryEntry {
  templateKey: string;
  displayName: string;
  titleKo?: string;
  pdfPath: string;
  mapping: PdfTemplateMapping;
  version: number;
  variant?: "general" | "immigration";
  pageCount?: number;
  category?: string;
  descriptionKo?: string;
}

export const pdfTemplateRegistry: PdfTemplateRegistryEntry[] = [
  {
    templateKey: "integrated_application",
    displayName: "통합신청서",
    titleKo: "통합신청서 (신고서)",
    pdfPath: "/contract/application.pdf",
    mapping: integratedApplicationMapping,
    version: integratedApplicationMapping.version,
    category: "출입국/비자",
    descriptionKo: "체류기간연장, 체류자격변경, 외국인등록 등 출입국 주요 신청서",
  },
  {
    templateKey: "warrant_immigration",
    displayName: "위임장 (출입국)",
    titleKo: "위임장 (출입국 민원 대행용)",
    pdfPath: "/contract/warrant_immigration.pdf",
    mapping: warrantMapping,
    version: warrantMapping.version,
    variant: "immigration",
    category: "위임/대행",
    descriptionKo: "출입국·외국인청 민원 접수 및 대행 처리를 위한 표준 위임장",
  },
  {
    templateKey: "agency_confirmation",
    displayName: "대행업무수행확인서",
    titleKo: "대행업무수행확인서",
    pdfPath: "/contract/Agency Certificate.pdf",
    mapping: agencyConfirmationMapping,
    version: agencyConfirmationMapping.version,
    category: "위임/대행",
    descriptionKo: "출입국 민원 대행 수임 및 진행 내역 확인서",
  },
  {
    templateKey: "warrant_general",
    displayName: "위임장 (일반)",
    titleKo: "위임장 (일반 행정용)",
    pdfPath: "/contract/warrant.pdf",
    mapping: warrantMapping,
    version: warrantMapping.version,
    variant: "general",
    category: "위임/대행",
    descriptionKo: "일반 행정업무 위임 및 권한 위임장",
  },
  {
    templateKey: "delegation_contract",
    displayName: "위임계약서",
    titleKo: "행정업무 위임계약서",
    pdfPath: "/contract/mandate.pdf",
    mapping: delegationContractMapping,
    version: delegationContractMapping.version,
    category: "계약/기타",
    descriptionKo: "행정사와 의뢰인 간의 수임료 및 업무 범위 위임계약서",
  },
  {
    templateKey: "residence_provider",
    displayName: "거주숙소제공확인서",
    titleKo: "거주/숙소제공확인서",
    pdfPath: "/contract/Confirmation_of_Residence.pdf",
    mapping: residenceProviderMapping,
    version: residenceProviderMapping.version,
    category: "출입국/비자",
    descriptionKo: "체류자격 신청 및 외국인등록 시 숙소 제공 확인 증빙 서식",
  },
];

export function getPdfTemplateRegistryEntry(templateKey: string): PdfTemplateRegistryEntry | undefined {
  if (!templateKey) return undefined;
  return pdfTemplateRegistry.find((e) => e.templateKey === templateKey);
}

