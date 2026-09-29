import React, { useState, useEffect, useRef, useCallback } from "react";
import { doc, getDoc, setDoc, onSnapshot } from "firebase/firestore";
import { db, auth, handleFirestoreError, OperationType } from "../../firebase";
import { 
  Upload, 
  Trash2, 
  RotateCw, 
  Save, 
  CheckCircle2, 
  AlertCircle, 
  ZoomIn, 
  ZoomOut, 
  Maximize2, 
  Search, 
  Layers, 
  Sparkles, 
  Code, 
  Info, 
  FileText,
  User,
  Building,
  Building2,
  Briefcase,
  Calendar,
  CreditCard,
  Hash,
  Eye,
  EyeOff,
  ChevronRight,
  CheckSquare,
  Play,
  Copy,
  Check,
  Zap,
  PenTool,
  FileSpreadsheet,
  CheckCheck,
  Tag,
  Type,
  X
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "../../lib/utils";
import ConfirmModal from "../ConfirmModal";
import { analyzeRegionForGender, GenderDetectionResult } from "../../utils/ocrMarkDetector";
import { testSingleRegionRecognition, OcrTestFieldResult } from "../../utils/ocrRegionTester";
import { OcrBatchTestModal } from "./OcrBatchTestModal";

export type FieldRecognitionMode = "text" | "choice" | "date" | "number" | "table";

export interface OcrRegionNormalized {
  x: number; // 0.0 ~ 1.0
  y: number; // 0.0 ~ 1.0
  w: number; // 0.0 ~ 1.0
  h: number; // 0.0 ~ 1.0
  type?: "text" | "number" | "date" | "checkbox" | "table" | "choice";
  recognitionMode?: "text" | "choice"; // text (텍스트/손글씨 판독) vs choice (체크/동그라미 마킹 선택)
  choiceOptions?: string[]; // e.g. ["남", "여"], ["결혼", "미혼"], ["유", "무"], ["상", "중", "하"]
  label?: string;
}

export interface DocumentRecognitionConfig {
  documentType: string;
  templateWidth: number;
  templateHeight: number;
  templateImageUrl?: string;
  regions: Record<string, OcrRegionNormalized>;
  version: number;
  updatedAt: string;
  updatedBy: string;
}

export interface TaskFormFieldDefinition {
  key: string;
  label: string;
  category: "header" | "personal" | "prevWork1" | "prevWork2" | "desiredConditions" | "notesAndSign";
  type: "text" | "number" | "date" | "checkbox" | "table" | "choice";
  description?: string;
  defaultMode?: "text" | "choice";
  defaultOptions?: string[];
  choiceOptions?: string[];
}

export const TASK_FORM_FIELDS: TaskFormFieldDefinition[] = [
  // 1. 상단 관리 및 신체조건 (header)
  { key: "fillDate", label: "작성일자", category: "header", type: "date", defaultMode: "text", description: "구직자 체크리스트 작성일자 (예: 2026.08.12)" },
  { key: "bodyHeight", label: "키", category: "header", type: "text", defaultMode: "text", description: "키 (예: 165 cm)" },
  { key: "bodyWeight", label: "체중 (몸무게)", category: "header", type: "text", defaultMode: "text", description: "체중 (예: 76 kg)" },
  { key: "managementNo", label: "관리번호", category: "header", type: "text", defaultMode: "text", description: "구직자 관리번호 (예: 260812-102)" },

  // 2. 인적사항 및 체류 정보 (personal)
  { key: "customerName", label: "성명 (위임인)", category: "personal", type: "text", defaultMode: "text", description: "구직자 성명 / 위임인 성명 (예: SUNAR NISAN (니산))" },
  { key: "registrationNumber", label: "외국인등록번호 / 나이", category: "personal", type: "text", defaultMode: "text", description: "외국인등록번호 및 연령 (예: 880701-5200047 (38세))" },
  { key: "nationality", label: "국적", category: "personal", type: "text", defaultMode: "text", description: "구직자 국적 (예: 네팔)" },
  { key: "customerGender", label: "성별 (남/여)", category: "personal", type: "choice", defaultMode: "choice", defaultOptions: ["남", "여"], description: "성별 동그라미/체크 마킹 (남 / 여)" },
  { key: "customerContact", label: "연락처", category: "personal", type: "text", defaultMode: "text", description: "휴대폰 연락처 (예: 010-6499-7701)" },
  { key: "marriageStatus", label: "결혼여부 / 동반가족", category: "personal", type: "choice", defaultMode: "choice", defaultOptions: ["결혼", "미혼"], description: "결혼 여부 및 동반가족 (예: 결혼 (배우자 1, 아이 1) / 미혼)" },
  { key: "currentVisa", label: "현재 체류자격", category: "personal", type: "text", defaultMode: "text", description: "현재 소지 비자 자격 (예: E-9)" },
  { key: "targetVisa", label: "희망 체류자격", category: "personal", type: "text", defaultMode: "text", description: "신청/희망 비자 자격 (예: E-7-4R)" },
  { key: "education", label: "최종학력", category: "personal", type: "choice", defaultMode: "choice", defaultOptions: ["고졸", "전문학사", "학사", "석사", "박사"], description: "최종학력 라인의 앞쪽 칸 (고졸 / 전문학사 / 학사 / 석사 / 박사)" },
  { key: "schoolName", label: "최종학교명", category: "personal", type: "text", defaultMode: "text", description: "최종학력 라인의 뒤쪽 칸 (출신 학교명)" },
  { key: "stayPeriod", label: "국내 체류기간", category: "personal", type: "text", defaultMode: "text", description: "국내 체류 시작일 ~ 만료일 (예: 2022.08.25 ~ 2027.06.25)" },
  { key: "drivingLicense", label: "국내 운전면허", category: "personal", type: "choice", defaultMode: "choice", defaultOptions: ["유", "무"], description: "국내 운전면허 소지 여부 (유 / 무)" },
  { key: "certificates", label: "자격증", category: "personal", type: "text", defaultMode: "text", description: "취득 자격증 명칭" },
  { key: "jobSeekingPeriod", label: "구직기간 만료일", category: "personal", type: "text", defaultMode: "text", description: "구직기간 만료일 (예: 2026.12.31, YYYY.MM.DD ~ YYYY.MM.DD 표기시 뒤쪽 만료일 날짜)" },
  { key: "koreanTopik", label: "한국어능력 (TOPIK)", category: "personal", type: "text", defaultMode: "text", description: "TOPIK 등급 (예: TOPIK ( )급)" },
  { key: "koreanKiip", label: "사회통합프로그램 (KIIP)", category: "personal", type: "text", defaultMode: "text", description: "사회통합프로그램 단계 (예: ( )단계)" },
  { key: "koreanLevel", label: "한국어 구사수준 (상/중/하)", category: "personal", type: "choice", defaultMode: "choice", defaultOptions: ["상", "중", "하"], description: "한국어 소통 수준 (상 / 중 / 하)" },
  { key: "customerAddress", label: "주소", category: "personal", type: "text", defaultMode: "text", description: "현재 거주지 도로명/지번 주소 (예: 대구광역시 달성군 구지면 내리길 39-8)" },

  // 3. 직전 근무처 (prevWork1)
  { key: "prevCompany1_name", label: "직전 근무처 - 업체명", category: "prevWork1", type: "text", defaultMode: "text", description: "직전 근무처 회사명 (예: 주식회사 삼영테크)" },
  { key: "prevCompany1_ceo", label: "직전 근무처 - 대표자", category: "prevWork1", type: "text", defaultMode: "text", description: "직전 근무처 대표자 성명" },
  { key: "prevCompany1_job", label: "직전 근무처 - 직무", category: "prevWork1", type: "text", defaultMode: "text", description: "직전 근무처 담당 직무 (예: 프레스·단조)" },
  { key: "prevCompany1_phone", label: "직전 근무처 - 연락처", category: "prevWork1", type: "text", defaultMode: "text", description: "직전 근무처 전화번호 (예: 053-585-9450)" },
  { key: "prevCompany1_period", label: "직전 근무처 - 재직기간", category: "prevWork1", type: "text", defaultMode: "text", description: "직전 근무처 재직기간 (예: 2024.01.25 ~ 재직 중)" },
  { key: "prevCompany1_wage", label: "직전 근무처 - 급여", category: "prevWork1", type: "text", defaultMode: "text", description: "직전 근무처 수령 급여 (예: 300. 만원)" },
  { key: "prevCompany1_location", label: "직전 근무처 - 소재지", category: "prevWork1", type: "text", defaultMode: "text", description: "직전 근무처 사업장 소재지" },

  // 4. 이전 근무처 (prevWork2)
  { key: "prevCompany2_name", label: "이전 근무처 - 업체명", category: "prevWork2", type: "text", defaultMode: "text", description: "이전 근무처 회사명 (예: (주) 다원씨엔에스)" },
  { key: "prevCompany2_ceo", label: "이전 근무처 - 대표자", category: "prevWork2", type: "text", defaultMode: "text", description: "이전 근무처 대표자 성명" },
  { key: "prevCompany2_job", label: "이전 근무처 - 직무", category: "prevWork2", type: "text", defaultMode: "text", description: "이전 근무처 담당 직무 (예: 로봇용접)" },
  { key: "prevCompany2_phone", label: "이전 근무처 - 연락처", category: "prevWork2", type: "text", defaultMode: "text", description: "이전 근무처 전화번호 (예: 054-334-9435)" },
  { key: "prevCompany2_period", label: "이전 근무처 - 재직기간", category: "prevWork2", type: "text", defaultMode: "text", description: "이전 근무처 재직기간 (예: 2022.12.29 ~ 2023.11.01)" },
  { key: "prevCompany2_wage", label: "이전 근무처 - 급여", category: "prevWork2", type: "text", defaultMode: "text", description: "이전 근무처 수령 급여" },
  { key: "prevCompany2_location", label: "이전 근무처 - 소재지", category: "prevWork2", type: "text", defaultMode: "text", description: "이전 근무처 사업장 소재지" },

  // 5. 근무처 희망조건 (desiredConditions)
  { key: "desiredJob", label: "희망조건 - 희망직종", category: "desiredConditions", type: "text", defaultMode: "text", description: "희망하는 업종/직무 (예: 무관.)" },
  { key: "desiredLocation", label: "희망조건 - 근무지역", category: "desiredConditions", type: "text", defaultMode: "text", description: "희망 근무 지역 (예: 무관.)" },
  { key: "desiredSalary", label: "희망조건 - 급여", category: "desiredConditions", type: "text", defaultMode: "text", description: "희망 급여 조건" },
  { key: "desiredBonus", label: "희망조건 - 상여금", category: "desiredConditions", type: "text", defaultMode: "text", description: "상여금 조건" },
  { key: "workDays", label: "희망조건 - 근무일수", category: "desiredConditions", type: "text", defaultMode: "text", description: "희망 근무일수 (예: 주 5~6 일)" },
  { key: "workShift", label: "희망조건 - 근무형태(주/야)", category: "desiredConditions", type: "choice", defaultMode: "choice", defaultOptions: ["주", "야", "주/야"], description: "주간/야간 근무 형태 (예: 주 / 야)" },
  { key: "shiftRotation", label: "희망조건 - 교대근무", category: "desiredConditions", type: "choice", defaultMode: "choice", defaultOptions: ["O", "X"], description: "교대근무 가능 여부 (예: O / X)" },
  { key: "mealsProvided", label: "희망조건 - 식사제공", category: "desiredConditions", type: "choice", defaultMode: "choice", defaultOptions: ["조식", "중식", "석식"], description: "제공 식사 종류 (조식 / 중식 / 석식)" },
  { key: "dormitory", label: "희망조건 - 기숙사", category: "desiredConditions", type: "choice", defaultMode: "choice", defaultOptions: ["O", "X", "관계없음"], description: "기숙사 제공 필요 여부 (O / X / 관계없음)" },
  { key: "holidayPreference", label: "희망조건 - 휴일", category: "desiredConditions", type: "choice", defaultMode: "choice", defaultOptions: ["일요일", "공휴일", "매주 토요일", "격주 토요일", "기타"], description: "휴일 및 휴무 조건" },

  // 6. 특이사항 (notesAndSign)
  { key: "specialNotes", label: "특이사항 (비고)", category: "notesAndSign", type: "text", defaultMode: "text", description: "특이사항 및 자가차량 운전 등 (예: (부전자) 자가차 운전.)" }
];

export const DEFAULT_CHECKLIST_REGIONS: Record<string, OcrRegionNormalized> = {
  // 1. 상단 관리 및 신체조건
  fillDate: { x: 0.095, y: 0.086, w: 0.125, h: 0.024, type: "date", recognitionMode: "text", label: "작성일자" },
  bodyHeight: { x: 0.285, y: 0.078, w: 0.100, h: 0.030, type: "text", recognitionMode: "text", label: "키" },
  bodyWeight: { x: 0.385, y: 0.078, w: 0.100, h: 0.030, type: "text", recognitionMode: "text", label: "체중 (몸무게)" },
  managementNo: { x: 0.770, y: 0.084, w: 0.150, h: 0.026, type: "text", recognitionMode: "text", label: "관리번호" },

  // 2. 인적사항 및 체류 정보
  customerName: { x: 0.225, y: 0.106, w: 0.320, h: 0.030, type: "text", recognitionMode: "text", label: "성명 (위임인)" },
  registrationNumber: { x: 0.700, y: 0.106, w: 0.270, h: 0.030, type: "text", recognitionMode: "text", label: "외국인등록번호 / 나이" },
  nationality: { x: 0.225, y: 0.136, w: 0.240, h: 0.028, type: "text", recognitionMode: "text", label: "국적" },
  customerGender: { x: 0.470, y: 0.136, w: 0.080, h: 0.028, type: "choice", recognitionMode: "choice", choiceOptions: ["남", "여"], label: "성별 (남/여)" },
  customerContact: { x: 0.700, y: 0.136, w: 0.200, h: 0.028, type: "text", recognitionMode: "text", label: "연락처" },
  marriageStatus: { x: 0.225, y: 0.165, w: 0.320, h: 0.030, type: "choice", recognitionMode: "choice", choiceOptions: ["결혼", "미혼"], label: "결혼여부 / 동반가족" },
  currentVisa: { x: 0.700, y: 0.165, w: 0.200, h: 0.028, type: "text", recognitionMode: "text", label: "현재 체류자격" },
  education: { x: 0.225, y: 0.194, w: 0.160, h: 0.028, type: "choice", recognitionMode: "choice", choiceOptions: ["고졸", "전문학사", "학사", "석사", "박사"], label: "최종학력" },
  schoolName: { x: 0.385, y: 0.194, w: 0.160, h: 0.028, type: "text", recognitionMode: "text", label: "최종학교명" },
  targetVisa: { x: 0.700, y: 0.194, w: 0.200, h: 0.028, type: "text", recognitionMode: "text", label: "희망 체류자격" },
  drivingLicense: { x: 0.225, y: 0.222, w: 0.320, h: 0.028, type: "choice", recognitionMode: "choice", choiceOptions: ["유", "무"], label: "국내 운전면허" },
  stayPeriod: { x: 0.700, y: 0.222, w: 0.205, h: 0.032, type: "text", recognitionMode: "text", label: "국내 체류기간" },
  certificates: { x: 0.225, y: 0.255, w: 0.320, h: 0.028, type: "text", recognitionMode: "text", label: "자격증" },
  jobSeekingPeriod: { x: 0.700, y: 0.255, w: 0.200, h: 0.028, type: "text", recognitionMode: "text", label: "구직기간 만료일" },
  koreanTopik: { x: 0.225, y: 0.284, w: 0.180, h: 0.028, type: "text", recognitionMode: "text", label: "한국어능력 (TOPIK)" },
  koreanKiip: { x: 0.415, y: 0.284, w: 0.250, h: 0.028, type: "text", recognitionMode: "text", label: "사회통합프로그램 (KIIP)" },
  koreanLevel: { x: 0.700, y: 0.284, w: 0.200, h: 0.028, type: "choice", recognitionMode: "choice", choiceOptions: ["상", "중", "하"], label: "한국어 구사수준 (상/중/하)" },
  customerAddress: { x: 0.225, y: 0.313, w: 0.675, h: 0.032, type: "text", recognitionMode: "text", label: "주소" },

  // 3. 직전 근무처
  prevCompany1_name: { x: 0.305, y: 0.350, w: 0.245, h: 0.024, type: "text", recognitionMode: "text", label: "직전 근무처 - 업체명" },
  prevCompany1_ceo: { x: 0.705, y: 0.350, w: 0.195, h: 0.024, type: "text", recognitionMode: "text", label: "직전 근무처 - 대표자" },
  prevCompany1_job: { x: 0.305, y: 0.374, w: 0.245, h: 0.024, type: "text", recognitionMode: "text", label: "직전 근무처 - 직무" },
  prevCompany1_phone: { x: 0.705, y: 0.374, w: 0.195, h: 0.024, type: "text", recognitionMode: "text", label: "직전 근무처 - 연락처" },
  prevCompany1_period: { x: 0.305, y: 0.398, w: 0.245, h: 0.024, type: "text", recognitionMode: "text", label: "직전 근무처 - 재직기간" },
  prevCompany1_wage: { x: 0.705, y: 0.398, w: 0.195, h: 0.024, type: "text", recognitionMode: "text", label: "직전 근무처 - 급여" },
  prevCompany1_location: { x: 0.305, y: 0.522, w: 0.595, h: 0.024, type: "text", recognitionMode: "text", label: "직전 근무처 - 소재지" },

  // 4. 이전 근무처
  prevCompany2_name: { x: 0.305, y: 0.450, w: 0.245, h: 0.024, type: "text", recognitionMode: "text", label: "이전 근무처 - 업체명" },
  prevCompany2_ceo: { x: 0.705, y: 0.450, w: 0.195, h: 0.024, type: "text", recognitionMode: "text", label: "이전 근무처 - 대표자" },
  prevCompany2_job: { x: 0.305, y: 0.474, w: 0.245, h: 0.024, type: "text", recognitionMode: "text", label: "이전 근무처 - 직무" },
  prevCompany2_phone: { x: 0.705, y: 0.474, w: 0.195, h: 0.024, type: "text", recognitionMode: "text", label: "이전 근무처 - 연락처" },
  prevCompany2_period: { x: 0.305, y: 0.498, w: 0.245, h: 0.024, type: "text", recognitionMode: "text", label: "이전 근무처 - 재직기간" },
  prevCompany2_wage: { x: 0.705, y: 0.498, w: 0.195, h: 0.024, type: "text", recognitionMode: "text", label: "이전 근무처 - 급여" },
  prevCompany2_location: { x: 0.305, y: 0.522, w: 0.595, h: 0.024, type: "text", recognitionMode: "text", label: "이전 근무처 - 소재지" },

  // 5. 근무처 희망조건
  desiredJob: { x: 0.305, y: 0.555, w: 0.395, h: 0.027, type: "text", recognitionMode: "text", label: "희망조건 - 희망직종" },
  desiredLocation: { x: 0.305, y: 0.582, w: 0.395, h: 0.027, type: "text", recognitionMode: "text", label: "희망조건 - 근무지역" },
  desiredSalary: { x: 0.305, y: 0.609, w: 0.395, h: 0.027, type: "text", recognitionMode: "text", label: "희망조건 - 급여" },
  desiredBonus: { x: 0.305, y: 0.636, w: 0.395, h: 0.027, type: "text", recognitionMode: "text", label: "희망조건 - 상여금" },
  workDays: { x: 0.305, y: 0.662, w: 0.200, h: 0.027, type: "text", recognitionMode: "text", label: "희망조건 - 근무일수" },
  workShift: { x: 0.515, y: 0.662, w: 0.185, h: 0.027, type: "choice", recognitionMode: "choice", choiceOptions: ["주", "야", "주/야"], label: "희망조건 - 근무형태(주/야)" },
  shiftRotation: { x: 0.725, y: 0.662, w: 0.175, h: 0.027, type: "choice", recognitionMode: "choice", choiceOptions: ["O", "X"], label: "희망조건 - 교대근무" },
  mealsProvided: { x: 0.305, y: 0.689, w: 0.595, h: 0.027, type: "choice", recognitionMode: "choice", choiceOptions: ["조식", "중식", "석식"], label: "희망조건 - 식사제공" },
  dormitory: { x: 0.305, y: 0.716, w: 0.595, h: 0.027, type: "choice", recognitionMode: "choice", choiceOptions: ["O", "X", "관계없음"], label: "희망조건 - 기숙사" },
  holidayPreference: { x: 0.305, y: 0.743, w: 0.595, h: 0.034, type: "choice", recognitionMode: "choice", choiceOptions: ["일요일", "공휴일", "유급", "무급", "매주 토요일", "격주 토요일", "기타"], label: "희망조건 - 휴일" },

  // 6. 특이사항
  specialNotes: { x: 0.225, y: 0.785, w: 0.675, h: 0.040, type: "text", recognitionMode: "text", label: "특이사항 (비고)" }
};

export const CATEGORY_NAMES: Record<string, { label: string; icon: any; color: string }> = {
  header: { label: "상단 관리 정보", icon: FileSpreadsheet, color: "text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/40" },
  personal: { label: "인적사항 및 체류", icon: User, color: "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40" },
  prevWork1: { label: "직전 근무처", icon: Building, color: "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40" },
  prevWork2: { label: "이전 근무처", icon: Building2, color: "text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/40" },
  desiredConditions: { label: "근무처 희망조건", icon: Briefcase, color: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40" },
  notesAndSign: { label: "특이사항 (비고)", icon: PenTool, color: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40" }
};

interface WorkChecklistOcrSettingsProps {
  userEmail?: string;
}

/**
 * Helper to compress image dataUrl safely for Firestore storage (< 1MB document limit).
 * Target compressed size is under 450KB to leave ample room for coordinates and metadata.
 */
async function compressImageForFirestore(
  rawSrc: string,
  maxDimension = 1600,
  initialQuality = 0.75
): Promise<{ compressedDataUrl: string; width: number; height: number; sizeBytes: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const origWidth = img.naturalWidth || img.width;
      const origHeight = img.naturalHeight || img.height;
      let targetWidth = origWidth;
      let targetHeight = origHeight;

      // Scale down proportionally if larger than maxDimension
      if (targetWidth > maxDimension || targetHeight > maxDimension) {
        if (targetWidth > targetHeight) {
          targetHeight = Math.round((targetHeight * maxDimension) / targetWidth);
          targetWidth = maxDimension;
        } else {
          targetWidth = Math.round((targetWidth * maxDimension) / targetHeight);
          targetHeight = maxDimension;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return resolve({
          compressedDataUrl: rawSrc,
          width: origWidth,
          height: origHeight,
          sizeBytes: rawSrc.length
        });
      }

      // Fill white background for transparent PNGs
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      let quality = initialQuality;
      let dataUrl = canvas.toDataURL("image/jpeg", quality);

      // Progressive reduction if still over 450KB (approx 460,000 characters)
      let attempts = 0;
      while (dataUrl.length > 450000 && attempts < 5) {
        attempts++;
        quality = Math.max(0.35, quality - 0.1);
        dataUrl = canvas.toDataURL("image/jpeg", quality);
      }

      resolve({
        compressedDataUrl: dataUrl,
        width: origWidth,
        height: origHeight,
        sizeBytes: dataUrl.length
      });
    };
    img.onerror = (err) => reject(err);
    img.src = rawSrc;
  });
}

export function WorkChecklistOcrSettings({ userEmail }: WorkChecklistOcrSettingsProps) {
  const [regions, setRegions] = useState<Record<string, OcrRegionNormalized>>({});
  const [selectedFieldKey, setSelectedFieldKey] = useState<string>("customerName");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageNaturalSize, setImageNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [savedMeta, setSavedMeta] = useState<{ updatedAt?: string; updatedBy?: string; version?: number } | null>(null);

  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [currentDragRect, setCurrentDragRect] = useState<OcrRegionNormalized | null>(null);
  const [showOnlySelectedRegion, setShowOnlySelectedRegion] = useState<boolean>(true);

  const [showJsonPreview, setShowJsonPreview] = useState<boolean>(false);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Choice mode options draft text for reliable comma & typing support
  const [choiceOptionsDraft, setChoiceOptionsDraft] = useState<string>("");

  // Gender detection testing state
  const [genderTestResult, setGenderTestResult] = useState<GenderDetectionResult | null>(null);
  const [isAnalyzingGender, setIsAnalyzingGender] = useState<boolean>(false);

  // Single Field & Batch OCR Test States
  const [ocrEngine, setOcrEngine] = useState<"auto" | "gemini" | "tesseract">("gemini");
  const [singleFieldTestResult, setSingleFieldTestResult] = useState<OcrTestFieldResult | null>(null);
  const [isTestingCurrentField, setIsTestingCurrentField] = useState<boolean>(false);
  const [copiedSingleText, setCopiedSingleText] = useState<boolean>(false);

  const [isBatchModalOpen, setIsBatchModalOpen] = useState<boolean>(false);
  const [isBatchTesting, setIsBatchTesting] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<number>(0);
  const [batchCurrentFieldLabel, setBatchCurrentFieldLabel] = useState<string>("");
  const [batchResults, setBatchResults] = useState<OcrTestFieldResult[]>([]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (text: string, type: "success" | "error" = "success") => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Load from Firestore
  useEffect(() => {
    setIsLoading(true);
    const docRef = doc(db, "documentRecognitionSettings", "workChecklist");
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        setIsLoading(false);
        if (docSnap.exists()) {
          const data = docSnap.data() as DocumentRecognitionConfig;
          if (data.regions) {
            setRegions(data.regions);
          }
          if (data.templateImageUrl) {
            setImageUrl(data.templateImageUrl);
          }
          if (data.templateWidth && data.templateHeight) {
            setImageNaturalSize({ width: data.templateWidth, height: data.templateHeight });
          }
          setSavedMeta({
            updatedAt: data.updatedAt,
            updatedBy: data.updatedBy,
            version: data.version || 1
          });
        }
      },
      (error) => {
        setIsLoading(false);
        handleFirestoreError(error, OperationType.GET, "documentRecognitionSettings/workChecklist");
      }
    );

    return () => unsubscribe();
  }, []);

  // Sync choice options draft whenever selected field changes or when regions first load
  useEffect(() => {
    const currentRegion = regions[selectedFieldKey];
    const fieldDef = TASK_FORM_FIELDS.find((f) => f.key === selectedFieldKey);
    const opts = currentRegion?.choiceOptions || fieldDef?.choiceOptions || fieldDef?.defaultOptions || [];
    setChoiceOptionsDraft(opts.join(", "));
  }, [selectedFieldKey]);

  // Handle file upload (JPG or PNG only) with automatic high-quality compression for Firestore
  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Strict validation: Reject PDF and non-images
    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      showToast("PDF는 빈 양식 이미지로 사용할 수 없습니다. JPG 또는 PNG 파일을 업로드해주세요.", "error");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (!file.type.startsWith("image/")) {
      showToast("JPG 또는 PNG 이미지 파일만 지원됩니다.", "error");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      const rawDataUrl = event.target?.result as string;
      try {
        // Automatically compress/optimize the template image to safe Firestore storage size (< 450KB)
        const { compressedDataUrl, width, height, sizeBytes } = await compressImageForFirestore(rawDataUrl, 1600, 0.78);
        setImageUrl(compressedDataUrl);
        setImageNaturalSize({ width, height });
        showToast(`양식 이미지를 최적화하여 불러왔습니다. (${width} × ${height}px, ${(sizeBytes / 1024).toFixed(0)}KB)`);
      } catch (err: any) {
        console.error("Image load/compress error:", err);
        // Fallback to raw if compression fails
        setImageUrl(rawDataUrl);
        const img = new Image();
        img.onload = () => {
          setImageNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
          showToast(`양식 이미지를 불러왔습니다. (${img.naturalWidth} × ${img.naturalHeight}px)`);
        };
        img.src = rawDataUrl;
      }
    };
    reader.readAsDataURL(file);
  };

  // Convert client pointer coordinates to 0~1 normalized relative to displayed image
  const getNormalizedPoint = useCallback((clientX: number, clientY: number) => {
    if (!imageRef.current) return null;
    const rect = imageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const relX = (clientX - rect.left) / rect.width;
    const relY = (clientY - rect.top) / rect.height;

    return {
      x: Math.max(0, Math.min(1, Number(relX.toFixed(4)))),
      y: Math.max(0, Math.min(1, Number(relY.toFixed(4))))
    };
  }, []);

  // Pointer drag to draw new region on canvas
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imageUrl || !selectedFieldKey || !imageRef.current) return;
    
    // Don't initiate canvas drawing if clicking directly on a handle
    const target = e.target as HTMLElement;
    if (target.dataset.handle) return;

    e.preventDefault();
    e.stopPropagation();

    const point = getNormalizedPoint(e.clientX, e.clientY);
    if (!point) return;

    const canvasElement = e.currentTarget;
    try {
      canvasElement.setPointerCapture(e.pointerId);
    } catch (_) {}

    setIsDrawing(true);
    setDragStart(point);

    const fieldDef = TASK_FORM_FIELDS.find(f => f.key === selectedFieldKey);
    const initialRect: OcrRegionNormalized = {
      x: point.x,
      y: point.y,
      w: 0,
      h: 0,
      type: fieldDef?.type || "text",
      label: fieldDef?.label || selectedFieldKey
    };
    setCurrentDragRect(initialRect);

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!imageRef.current) return;
      const currentPoint = getNormalizedPoint(moveEvent.clientX, moveEvent.clientY);
      if (!currentPoint) return;

      const minX = Math.min(point.x, currentPoint.x);
      const minY = Math.min(point.y, currentPoint.y);
      const width = Math.abs(currentPoint.x - point.x);
      const height = Math.abs(currentPoint.y - point.y);

      setCurrentDragRect({
        x: Number(minX.toFixed(4)),
        y: Number(minY.toFixed(4)),
        w: Number(width.toFixed(4)),
        h: Number(height.toFixed(4)),
        type: fieldDef?.type || "text",
        label: fieldDef?.label || selectedFieldKey
      });
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      try {
        canvasElement.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}

      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);

      setIsDrawing(false);
      setDragStart(null);

      if (imageRef.current) {
        const finalPoint = getNormalizedPoint(upEvent.clientX, upEvent.clientY);
        if (finalPoint) {
          const minX = Math.min(point.x, finalPoint.x);
          const minY = Math.min(point.y, finalPoint.y);
          const width = Math.abs(finalPoint.x - point.x);
          const height = Math.abs(finalPoint.y - point.y);

          if (width > 0.005 && height > 0.005) {
            const finalRect: OcrRegionNormalized = {
              x: Number(minX.toFixed(4)),
              y: Number(minY.toFixed(4)),
              w: Number(width.toFixed(4)),
              h: Number(height.toFixed(4)),
              type: fieldDef?.type || "text",
              label: fieldDef?.label || selectedFieldKey
            };
            setRegions(prev => ({
              ...prev,
              [selectedFieldKey]: finalRect
            }));
            showToast(`'${fieldDef?.label || selectedFieldKey}' 영역이 지정되었습니다.`);
          }
        }
      }
      setCurrentDragRect(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  // Drag handles (move, resize) for already selected active region
  const handleBoxPointerDown = (e: React.PointerEvent, handleType: string) => {
    e.preventDefault();
    e.stopPropagation();

    if (!regions[selectedFieldKey] || !imageRef.current) return;
    const rect = imageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const initialBox = { ...regions[selectedFieldKey] };

    const target = e.currentTarget as HTMLElement;
    try {
      target.setPointerCapture(e.pointerId);
    } catch (_) {}

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaX = (moveEvent.clientX - startClientX) / rect.width;
      const deltaY = (moveEvent.clientY - startClientY) / rect.height;

      const MIN_SIZE = 0.005;
      let newBox = { ...initialBox };

      if (handleType === "move") {
        let x = initialBox.x + deltaX;
        let y = initialBox.y + deltaY;
        x = Math.max(0, Math.min(1 - initialBox.w, x));
        y = Math.max(0, Math.min(1 - initialBox.h, y));
        newBox = { ...initialBox, x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
      } else {
        let curLeft = initialBox.x;
        let curTop = initialBox.y;
        let curRight = initialBox.x + initialBox.w;
        let curBottom = initialBox.y + initialBox.h;

        if (handleType.includes("l")) curLeft += deltaX;
        if (handleType.includes("r")) curRight += deltaX;
        if (handleType.includes("t")) curTop += deltaY;
        if (handleType.includes("b")) curBottom += deltaY;

        if (handleType.includes("l")) curLeft = Math.max(0, Math.min(curRight - MIN_SIZE, curLeft));
        if (handleType.includes("r")) curRight = Math.max(curLeft + MIN_SIZE, Math.min(1, curRight));
        if (handleType.includes("t")) curTop = Math.max(0, Math.min(curBottom - MIN_SIZE, curTop));
        if (handleType.includes("b")) curBottom = Math.max(curTop + MIN_SIZE, Math.min(1, curBottom));

        newBox = {
          ...initialBox,
          x: Number(curLeft.toFixed(4)),
          y: Number(curTop.toFixed(4)),
          w: Number((curRight - curLeft).toFixed(4)),
          h: Number((curBottom - curTop).toFixed(4))
        };
      }

      setRegions(prev => ({
        ...prev,
        [selectedFieldKey]: newBox
      }));
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      try {
        target.releasePointerCapture(upEvent.pointerId);
      } catch (_) {}
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  // Manual coordinate adjustments
  const handleManualCoordChange = (field: "x" | "y" | "w" | "h", valueStr: string) => {
    const num = parseFloat(valueStr);
    if (isNaN(num)) return;
    const clamped = Math.max(0, Math.min(1, Number(num.toFixed(4))));
    const fieldDef = TASK_FORM_FIELDS.find(f => f.key === selectedFieldKey);

    setRegions(prev => {
      const current = prev[selectedFieldKey] || {
        x: 0.1,
        y: 0.1,
        w: 0.2,
        h: 0.05,
        type: fieldDef?.type || "text",
        label: fieldDef?.label || selectedFieldKey,
        recognitionMode: fieldDef?.defaultMode || "text",
        choiceOptions: fieldDef?.choiceOptions,
      };
      return {
        ...prev,
        [selectedFieldKey]: {
          ...current,
          [field]: clamped
        }
      };
    });
  };

  // Toggle recognition mode ("text" | "choice") for selected field
  const handleRecognitionModeChange = (mode: "text" | "choice") => {
    const fieldDef = TASK_FORM_FIELDS.find((f) => f.key === selectedFieldKey);
    const defaultOpts = fieldDef?.choiceOptions || fieldDef?.defaultOptions || ["예", "아니오"];

    setRegions((prev) => {
      const current = prev[selectedFieldKey] || {
        x: 0.1,
        y: 0.1,
        w: 0.2,
        h: 0.05,
        type: fieldDef?.type || "text",
        label: fieldDef?.label || selectedFieldKey,
      };
      const existingOpts = current.choiceOptions && current.choiceOptions.length > 0 ? current.choiceOptions : defaultOpts;
      return {
        ...prev,
        [selectedFieldKey]: {
          ...current,
          recognitionMode: mode,
          choiceOptions: mode === "choice" ? existingOpts : current.choiceOptions,
        },
      };
    });

    if (mode === "choice") {
      const currentRegion = regions[selectedFieldKey];
      const opts = currentRegion?.choiceOptions && currentRegion.choiceOptions.length > 0 ? currentRegion.choiceOptions : defaultOpts;
      setChoiceOptionsDraft(opts.join(", "));
    }

    showToast(`'${fieldDef?.label || selectedFieldKey}' 인식 방식이 [${mode === "choice" ? "체크/선택 인식" : "텍스트 인식"}]으로 설정되었습니다.`);
  };

  // Update choice options text draft & parsed list in real-time
  const handleChoiceOptionsTextChange = (rawText: string) => {
    setChoiceOptionsDraft(rawText);
    const options = rawText
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const fieldDef = TASK_FORM_FIELDS.find((f) => f.key === selectedFieldKey);

    setRegions((prev) => {
      const current = prev[selectedFieldKey] || {
        x: 0.1,
        y: 0.1,
        w: 0.2,
        h: 0.05,
        type: fieldDef?.type || "text",
        label: fieldDef?.label || selectedFieldKey,
      };
      return {
        ...prev,
        [selectedFieldKey]: {
          ...current,
          choiceOptions: options,
        },
      };
    });
  };

  // Remove a single option tag
  const handleRemoveChoiceOption = (indexToRemove: number) => {
    const currentRegion = regions[selectedFieldKey];
    const fieldDef = TASK_FORM_FIELDS.find((f) => f.key === selectedFieldKey);
    const currentOpts = currentRegion?.choiceOptions || fieldDef?.choiceOptions || fieldDef?.defaultOptions || [];
    const updated = currentOpts.filter((_, idx) => idx !== indexToRemove);
    const newDraft = updated.join(", ");
    setChoiceOptionsDraft(newDraft);

    setRegions((prev) => {
      const current = prev[selectedFieldKey] || {
        x: 0.1,
        y: 0.1,
        w: 0.2,
        h: 0.05,
        type: fieldDef?.type || "text",
        label: fieldDef?.label || selectedFieldKey,
      };
      return {
        ...prev,
        [selectedFieldKey]: {
          ...current,
          choiceOptions: updated,
        },
      };
    });
  };

  // Apply a preset list of options
  const handleApplyPresetOptions = (preset: string[]) => {
    const newDraft = preset.join(", ");
    setChoiceOptionsDraft(newDraft);
    const fieldDef = TASK_FORM_FIELDS.find((f) => f.key === selectedFieldKey);

    setRegions((prev) => {
      const current = prev[selectedFieldKey] || {
        x: 0.1,
        y: 0.1,
        w: 0.2,
        h: 0.05,
        type: fieldDef?.type || "text",
        label: fieldDef?.label || selectedFieldKey,
      };
      return {
        ...prev,
        [selectedFieldKey]: {
          ...current,
          choiceOptions: preset,
        },
      };
    });
    showToast(`선택 옵션이 [${newDraft}] 로 설정되었습니다.`);
  };

  // Delete region for current field
  const handleDeleteCurrentRegion = () => {
    if (!regions[selectedFieldKey]) {
      showToast("삭제할 지정 영역이 없습니다.", "error");
      return;
    }
    setRegions(prev => {
      const copy = { ...prev };
      delete copy[selectedFieldKey];
      return copy;
    });
    showToast(`'${TASK_FORM_FIELDS.find(f => f.key === selectedFieldKey)?.label || selectedFieldKey}' 영역이 삭제되었습니다.`);
  };

  // Reset all regions
  const handleResetAll = () => {
    setRegions({});
    setShowResetConfirm(false);
    showToast("모든 영역 설정이 초기화되었습니다.");
  };

  // Apply default standard checklist regions (46 fields matching standard image)
  const handleApplyDefaultRegions = () => {
    setRegions(DEFAULT_CHECKLIST_REGIONS);
    showToast("구직자 체크리스트 양식(46개 전 항목)의 표준 좌표가 적용되었습니다.");
  };

  // Test Current Selected Field OCR Recognition
  const handleTestCurrentField = async (targetKey?: string) => {
    const key = targetKey || selectedFieldKey;
    const region = regions[key];
    const fieldDef = TASK_FORM_FIELDS.find((f) => f.key === key);
    const label = fieldDef?.label || key;

    if (!region) {
      showToast(`'${label}' 영역이 지정되지 않았습니다. 먼저 드래그하여 영역을 지정해주세요.`, "error");
      return;
    }
    if (!imageUrl) {
      showToast("양식 이미지가 로드되지 않았습니다. 양식 이미지를 먼저 업로드해주세요.", "error");
      return;
    }

    setIsTestingCurrentField(true);
    setSingleFieldTestResult(null);

    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = imageUrl;
      await new Promise((resolve, reject) => {
        if (img.complete) resolve(true);
        else {
          img.onload = () => resolve(true);
          img.onerror = reject;
        }
      });

      const recognitionMode = region.recognitionMode || fieldDef?.defaultMode || (fieldDef?.type === "choice" ? "choice" : "text");
      const choiceOptions = region.choiceOptions || fieldDef?.choiceOptions;

      const res = await testSingleRegionRecognition(
        img,
        region,
        key,
        label,
        fieldDef?.type as any,
        ocrEngine,
        recognitionMode,
        choiceOptions
      );

      setSingleFieldTestResult(res);

      if (key === "customerGender" && res.genderResult) {
        setGenderTestResult(res.genderResult);
      }

      if (res.status === "success") {
        showToast(`'${label}' 인식 성공: "${res.parsedValue || res.recognizedText}" (${res.executionTimeMs}ms)`);
      } else if (res.status === "warning") {
        showToast(`'${label}' 인식 완료 (내용이 공란이거나 확인이 필요합니다)`, "error");
      } else {
        showToast(`'${label}' 인식 실패: ${res.error || "문자를 찾지 못했습니다."}`, "error");
      }
    } catch (err: any) {
      console.error("Test OCR Error:", err);
      showToast(`인식 테스트 오류: ${err.message || "오류가 발생했습니다."}`, "error");
    } finally {
      setIsTestingCurrentField(false);
    }
  };

  // Run Batch OCR Test on all configured fields
  const handleRunBatchTest = async () => {
    const configuredKeys = TASK_FORM_FIELDS.filter((f) => !!regions[f.key]);
    if (configuredKeys.length === 0) {
      showToast("지정된 인식 영역이 없습니다. 먼저 최소 1개 이상의 영역을 지정해주세요.", "error");
      return;
    }
    if (!imageUrl) {
      showToast("양식 이미지가 로드되지 않았습니다. 양식 이미지를 먼저 업로드해주세요.", "error");
      return;
    }

    setIsBatchModalOpen(true);
    setIsBatchTesting(true);
    setBatchProgress(0);
    setBatchResults([]);

    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = imageUrl;
      await new Promise((resolve, reject) => {
        if (img.complete) resolve(true);
        else {
          img.onload = () => resolve(true);
          img.onerror = reject;
        }
      });

      const accumulatedResults: OcrTestFieldResult[] = [];
      const total = configuredKeys.length;

      for (let i = 0; i < total; i++) {
        const field = configuredKeys[i];
        const region = regions[field.key];
        setBatchCurrentFieldLabel(field.label);
        setBatchProgress((i) / total);

        try {
          const recognitionMode = region.recognitionMode || field.defaultMode || (field.type === "choice" ? "choice" : "text");
          const choiceOptions = region.choiceOptions || field.choiceOptions;

          const res = await testSingleRegionRecognition(
            img,
            region,
            field.key,
            field.label,
            field.type as any,
            ocrEngine,
            recognitionMode,
            choiceOptions
          );
          accumulatedResults.push(res);
        } catch (fieldErr: any) {
          accumulatedResults.push({
            fieldKey: field.key,
            label: field.label,
            cropDataUrl: "",
            cropWidth: 0,
            cropHeight: 0,
            recognizedText: "",
            parsedValue: "",
            confidence: 0,
            executionTimeMs: 0,
            status: "error",
            engine: "Tesseract.js (Client)",
            error: fieldErr?.message || "인식 실패",
          });
        }

        setBatchResults([...accumulatedResults]);
      }

      setBatchProgress(1.0);
      showToast(`총 ${total}개 지정 영역의 OCR 인식 테스트가 완료되었습니다!`);
    } catch (err: any) {
      console.error("Batch OCR Test Error:", err);
      showToast(`일괄 인식 테스트 오류: ${err.message || "오류가 발생했습니다."}`, "error");
    } finally {
      setIsBatchTesting(false);
    }
  };

  // Test Gender Circle Detection algorithm on current image & region
  const handleTestGenderDetection = async () => {
    handleTestCurrentField("customerGender");
  };

  // Save to Firestore (ensuring payload stays well under Firestore's 1MB limit)
  const handleSaveToFirestore = async () => {
    setIsSaving(true);
    try {
      const user = auth.currentUser;
      let finalImageUrl = imageUrl || "";

      // If imageUrl exists and is a base64 string, ensure it's safely compressed under 450KB
      if (finalImageUrl && finalImageUrl.startsWith("data:image/")) {
        if (finalImageUrl.length > 450000) {
          try {
            const { compressedDataUrl } = await compressImageForFirestore(finalImageUrl, 1400, 0.72);
            finalImageUrl = compressedDataUrl;
            setImageUrl(compressedDataUrl);
          } catch (compressErr) {
            console.warn("Failed to re-compress image before save, attempting to save original:", compressErr);
          }
        }
      }

      const payload: DocumentRecognitionConfig = {
        documentType: "workChecklist",
        templateWidth: imageNaturalSize?.width || 0,
        templateHeight: imageNaturalSize?.height || 0,
        templateImageUrl: finalImageUrl,
        regions: regions,
        version: (savedMeta?.version || 0) + 1,
        updatedAt: new Date().toISOString(),
        updatedBy: userEmail || user?.email || user?.uid || "admin"
      };

      await setDoc(doc(db, "documentRecognitionSettings", "workChecklist"), payload, { merge: true });
      showToast("문서 인식 설정(좌표 및 최적화 양식)이 Firestore에 성공적으로 저장되었습니다!");
    } catch (error: any) {
      console.error("Save error:", error);
      showToast(`저장 실패: ${error.message || "권한이 없거나 네트워크 오류입니다."}`, "error");
    } finally {
      setIsSaving(false);
    }
  };

  // Filter fields
  const filteredFields = TASK_FORM_FIELDS.filter(field => {
    const matchesCategory = categoryFilter === "all" || field.category === categoryFilter;
    const matchesSearch = field.label.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          field.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (field.description && field.description.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  const savedCount = Object.keys(regions).length;
  const activeRegion = currentDragRect || regions[selectedFieldKey];
  const selectedFieldDef = TASK_FORM_FIELDS.find(f => f.key === selectedFieldKey);

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={cn(
              "fixed top-6 right-6 z-50 px-5 py-3 rounded-2xl shadow-xl border text-sm font-bold flex items-center gap-2",
              toastMessage.type === "success"
                ? "bg-emerald-600 text-white border-emerald-500 shadow-emerald-900/20"
                : "bg-rose-600 text-white border-rose-500 shadow-rose-900/20"
            )}
          >
            {toastMessage.type === "success" ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span>{toastMessage.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Header & Overview */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <div>
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-6 h-6 text-blue-600 dark:text-blue-400" />
              업무 체크리스트 문서 인식 설정
            </h3>
            <span className="px-3 py-1 text-xs font-bold rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200/50 dark:border-blue-900/50">
              Firestore 공용 설정
            </span>
          </div>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            체크리스트 양식 이미지(JPG/PNG)를 불러와 각 입력항목의 OCR 추출 좌표(0~1 정규화)를 드래그하여 지정합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunBatchTest}
            disabled={isBatchTesting || !imageUrl || Object.keys(regions).length === 0}
            className="px-4 py-2.5 text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800/60 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
            title="지정된 모든 영역의 OCR 인식 테스트를 실행합니다."
          >
            <Zap size={14} className={isBatchTesting ? "animate-spin text-indigo-600" : "text-indigo-600 dark:text-indigo-400"} />
            {isBatchTesting ? "일괄 분석 중..." : "전체 인식 테스트"}
          </button>

          <button
            type="button"
            onClick={handleApplyDefaultRegions}
            className="px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/60 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            title="구직자 체크리스트 원본 양식의 46개 표준 좌표를 일괄 적용합니다."
          >
            <CheckCheck size={14} className="text-emerald-600 dark:text-emerald-400" />
            양식 표준 좌표 자동 적용
          </button>

          <button
            type="button"
            onClick={() => setShowJsonPreview(!showJsonPreview)}
            className="px-4 py-2.5 text-xs font-bold text-neutral-700 dark:text-neutral-300 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
          >
            <Code size={14} />
            JSON 좌표 확인
          </button>
          
          <button
            type="button"
            onClick={() => setShowResetConfirm(true)}
            className="px-4 py-2.5 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-900/40 border border-rose-200 dark:border-rose-900/40 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCw size={14} />
            전체 영역 초기화
          </button>

          <button
            type="button"
            onClick={handleSaveToFirestore}
            disabled={isSaving}
            className="px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 rounded-xl transition flex items-center gap-1.5 shadow-md shadow-blue-200 dark:shadow-none cursor-pointer"
          >
            <Save size={15} />
            {isSaving ? "저장 중..." : "Firestore에 영역 저장"}
          </button>
        </div>
      </div>

      {/* Info & Status Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <Layers size={20} />
            </div>
            <div>
              <p className="text-xs text-neutral-400 font-medium">저장된 영역 개수</p>
              <p className="text-lg font-black text-neutral-900 dark:text-white">
                <span className="text-blue-600 dark:text-blue-400">{savedCount}</span> / {TASK_FORM_FIELDS.length} 개 항목
              </p>
            </div>
          </div>
          <span className={cn(
            "text-xs px-2.5 py-1 rounded-full font-bold",
            savedCount > 0 ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400" : "bg-neutral-100 text-neutral-500 dark:bg-neutral-800"
          )}>
            {savedCount > 0 ? "설정 활성" : "미설정"}
          </span>
        </div>

        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
              <FileText size={20} />
            </div>
            <div>
              <p className="text-xs text-neutral-400 font-medium">현재 양식 이미지</p>
              <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200 truncate max-w-[180px]">
                {imageNaturalSize ? `${imageNaturalSize.width} × ${imageNaturalSize.height} px` : "이미지 없음"}
              </p>
            </div>
          </div>
          <label className="text-xs px-3 py-1.5 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 font-bold rounded-xl text-neutral-700 dark:text-neutral-200 cursor-pointer transition flex items-center gap-1">
            <Upload size={13} />
            양식 불러오기
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
              className="hidden"
              onChange={handleImageFileChange}
            />
          </label>
        </div>

        <div className="p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
              <CheckCircle2 size={20} />
            </div>
            <div>
              <p className="text-xs text-neutral-400 font-medium">마지막 저장 정보</p>
              <p className="text-xs font-bold text-neutral-800 dark:text-neutral-200">
                {savedMeta?.updatedAt ? new Date(savedMeta.updatedAt).toLocaleDateString() : "기록 없음"}
              </p>
              <p className="text-[11px] text-neutral-400 truncate max-w-[150px]">
                {savedMeta?.updatedBy || "미저장"}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* JSON Schema Preview Modal/Drawer */}
      <AnimatePresence>
        {showJsonPreview && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="p-5 bg-neutral-900 text-neutral-100 rounded-2xl border border-neutral-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-neutral-400 flex items-center gap-1.5">
                  <Code size={14} className="text-blue-400" />
                  Firestore 문서 저장 데이터 (documentRecognitionSettings/workChecklist)
                </span>
                <button
                  type="button"
                  onClick={() => setShowJsonPreview(false)}
                  className="text-neutral-400 hover:text-white text-xs font-bold cursor-pointer"
                >
                  닫기
                </button>
              </div>
              <pre className="text-xs font-mono bg-black/50 p-4 rounded-xl overflow-x-auto max-h-60 text-emerald-400">
                {JSON.stringify(
                  {
                    documentType: "workChecklist",
                    templateWidth: imageNaturalSize?.width || 0,
                    templateHeight: imageNaturalSize?.height || 0,
                    regions: regions,
                    version: savedMeta?.version || 1,
                    updatedAt: savedMeta?.updatedAt || new Date().toISOString(),
                    updatedBy: savedMeta?.updatedBy || userEmail || "admin"
                  },
                  null,
                  2
                )}
              </pre>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Workspace (Split Grid: Left Input List / Right Canvas) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Side: Field Selection List (4 Cols) */}
        <div className="lg:col-span-4 space-y-4 bg-white dark:bg-neutral-900 p-5 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-neutral-900 dark:text-white text-sm flex items-center gap-2">
              <ListIcon size={16} className="text-blue-600 dark:text-blue-400" />
              업무 폼 입력항목 목록
            </h4>
            <span className="text-xs font-bold text-neutral-400">
              {filteredFields.length}개 표시
            </span>
          </div>

          {/* Search & Filter */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                placeholder="항목명 또는 필드 키 검색..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/60 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 font-medium"
              />
            </div>

            {/* Category Filter Chips */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setCategoryFilter("all")}
                className={cn(
                  "px-2.5 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer",
                  categoryFilter === "all"
                    ? "bg-blue-600 text-white"
                    : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200"
                )}
              >
                전체 ({TASK_FORM_FIELDS.length})
              </button>
              {Object.entries(CATEGORY_NAMES).map(([catKey, cat]) => (
                <button
                  key={catKey}
                  type="button"
                  onClick={() => setCategoryFilter(catKey)}
                  className={cn(
                    "px-2.5 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer",
                    categoryFilter === catKey
                      ? "bg-blue-600 text-white"
                      : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200"
                  )}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Field Selection Cards */}
          <div className="max-h-[560px] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
            {filteredFields.map((field) => {
              const isSelected = selectedFieldKey === field.key;
              const hasRegion = !!regions[field.key];
              const regionData = regions[field.key];

              return (
                <div
                  key={field.key}
                  onClick={() => setSelectedFieldKey(field.key)}
                  className={cn(
                    "p-3 rounded-2xl border transition-all cursor-pointer text-left relative",
                    isSelected
                      ? "bg-blue-50/80 dark:bg-blue-950/30 border-blue-500 ring-2 ring-blue-500/20"
                      : hasRegion
                      ? "bg-emerald-50/30 dark:bg-emerald-950/10 border-emerald-300/50 dark:border-emerald-900/40 hover:bg-neutral-50 dark:hover:bg-neutral-800/40"
                      : "bg-neutral-50/50 dark:bg-neutral-800/30 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100/70 dark:hover:bg-neutral-800/60"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={cn(
                        "w-2 h-2 rounded-full shrink-0",
                        isSelected ? "bg-blue-600 animate-pulse" : hasRegion ? "bg-emerald-500" : "bg-neutral-300 dark:bg-neutral-600"
                      )} />
                      <span className="font-bold text-xs text-neutral-900 dark:text-white">
                        {field.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {hasRegion ? (
                        <>
                          <span
                            className={cn(
                              "px-1.5 py-0.5 text-[9px] font-bold rounded",
                              (regionData?.recognitionMode === "choice" || field.type === "choice")
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                            )}
                          >
                            {(regionData?.recognitionMode === "choice" || field.type === "choice") ? "체크/마킹" : "텍스트"}
                          </span>
                          <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50 flex items-center gap-1">
                            <CheckCircle2 size={10} />
                            지정됨
                          </span>
                        </>
                      ) : (
                        <span className="text-[10px] font-medium text-neutral-400">
                          미지정
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-1 flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
                    <code className="font-mono text-[10px] text-neutral-400 bg-neutral-100 dark:bg-neutral-800 px-1 rounded">
                      {field.key}
                    </code>
                    {hasRegion && regionData && (
                      <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                        x: {regionData.x.toFixed(2)}, y: {regionData.y.toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Field Details & Quick Actions */}
          {selectedFieldDef && (
            <div className="p-4 bg-neutral-50 dark:bg-neutral-800/40 rounded-2xl border border-neutral-200 dark:border-neutral-700/60 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1">
                  <Sparkles size={13} />
                  현재 선택 항목
                </span>
                {regions[selectedFieldKey] && (
                  <button
                    type="button"
                    onClick={handleDeleteCurrentRegion}
                    className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 size={12} />
                    현재 영역 삭제
                  </button>
                )}
              </div>

              <div>
                <p className="font-bold text-sm text-neutral-900 dark:text-white">
                  {selectedFieldDef.label}
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {selectedFieldDef.description}
                </p>
              </div>

              {regions[selectedFieldKey] ? (
                <div className="space-y-3">
                  {/* Recognition Type Switcher (Text vs Mark/Checkbox) */}
                  <div className="p-3 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                        <Tag size={13} className="text-blue-600 dark:text-blue-400" />
                        인식 모드 유형 선택
                      </span>
                      <span className="text-[10px] text-neutral-400">
                        {regions[selectedFieldKey].recognitionMode === "choice" ? "체크박스/마킹 모드" : "텍스트/손글씨 모드"}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800/80 rounded-xl">
                      <button
                        type="button"
                        onClick={() => handleRecognitionModeChange("text")}
                        className={cn(
                          "py-1.5 px-2.5 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer",
                          (regions[selectedFieldKey].recognitionMode !== "choice")
                            ? "bg-white dark:bg-neutral-900 text-blue-700 dark:text-blue-400 shadow-xs"
                            : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                        )}
                      >
                        <Type size={13} />
                        <span>텍스트 인식</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRecognitionModeChange("choice")}
                        className={cn(
                          "py-1.5 px-2.5 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer",
                          (regions[selectedFieldKey].recognitionMode === "choice")
                            ? "bg-amber-500 text-white shadow-xs"
                            : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                        )}
                      >
                        <CheckSquare size={13} />
                        <span>체크 / 선택 인식</span>
                      </button>
                    </div>

                    {/* If Choice Mode is active, allow quick editing/viewing of choices */}
                    {regions[selectedFieldKey].recognitionMode === "choice" && (
                      <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-bold text-amber-700 dark:text-amber-300 block">
                            선택 옵션 목록 (쉼표 , 로 구분 입력):
                          </label>
                          <span className="text-[9px] text-neutral-400">
                            {(regions[selectedFieldKey].choiceOptions || []).length}개 옵션
                          </span>
                        </div>

                        <input
                          type="text"
                          value={choiceOptionsDraft}
                          onChange={(e) => handleChoiceOptionsTextChange(e.target.value)}
                          placeholder="예: 남, 여 또는 결혼, 미혼"
                          className="w-full text-xs font-medium px-2.5 py-1.5 bg-amber-50/60 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-900/80 rounded-xl text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-hidden focus:ring-2 focus:ring-amber-500/50"
                        />

                        {/* Live Option Chips Preview with (X) remove button */}
                        {(regions[selectedFieldKey].choiceOptions || []).length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {(regions[selectedFieldKey].choiceOptions || []).map((opt, idx) => (
                              <span
                                key={`${opt}-${idx}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                              >
                                {opt}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveChoiceOption(idx)}
                                  className="text-amber-600 hover:text-amber-900 dark:text-amber-400 dark:hover:text-amber-100 hover:bg-amber-200 dark:hover:bg-amber-900/80 rounded-full p-0.5 transition-colors cursor-pointer"
                                  title="옵션 삭제"
                                >
                                  <X size={10} />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Quick Presets */}
                        <div className="pt-1.5 space-y-1 border-t border-neutral-100 dark:border-neutral-800/80">
                          <span className="text-[9px] font-bold text-neutral-400 block">⚡ 빠른 프리셋 적용:</span>
                          <div className="flex flex-wrap gap-1">
                            {[
                              { label: "남, 여", items: ["남", "여"] },
                              { label: "결혼, 미혼", items: ["결혼", "미혼"] },
                              { label: "유, 무", items: ["유", "무"] },
                              { label: "상, 중, 하", items: ["상", "중", "하"] },
                              { label: "O, X", items: ["O", "X"] },
                              { label: "조식, 중식, 석식", items: ["조식", "중식", "석식"] },
                              { label: "휴일 전체 (일요일/공휴일/토요일)", items: ["일요일", "공휴일", "유급", "무급", "매주 토요일", "격주 토요일", "기타"] },
                            ].map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => handleApplyPresetOptions(preset.items)}
                                className="px-1.5 py-0.5 text-[9px] font-medium bg-neutral-100 dark:bg-neutral-800 hover:bg-amber-100 dark:hover:bg-amber-950/80 text-neutral-600 dark:text-neutral-300 hover:text-amber-800 dark:hover:text-amber-200 rounded border border-neutral-200 dark:border-neutral-700 transition-colors cursor-pointer"
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <p className="text-[10px] text-neutral-500 dark:text-neutral-400 leading-tight">
                          💡 쉼표(,)를 입력하여 옵션을 나열하거나 빠른 프리셋을 클릭하세요.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-4 gap-2 font-mono text-xs text-center bg-white dark:bg-neutral-900 p-3 rounded-2xl border border-neutral-200 dark:border-neutral-800">
                    <div className="p-1.5 bg-neutral-50 dark:bg-neutral-800/80 rounded-xl">
                      <span className="text-neutral-400 block text-[10px] font-bold">X (시작)</span>
                      <input
                        type="number"
                        step="0.005"
                        min="0"
                        max="1"
                        value={regions[selectedFieldKey].x}
                        onChange={(e) => handleManualCoordChange("x", e.target.value)}
                        className="w-full text-center font-bold text-neutral-900 dark:text-white bg-transparent border-0 focus:ring-1 focus:ring-blue-500 rounded p-0 text-xs"
                      />
                    </div>
                    <div className="p-1.5 bg-neutral-50 dark:bg-neutral-800/80 rounded-xl">
                      <span className="text-neutral-400 block text-[10px] font-bold">Y (상단)</span>
                      <input
                        type="number"
                        step="0.005"
                        min="0"
                        max="1"
                        value={regions[selectedFieldKey].y}
                        onChange={(e) => handleManualCoordChange("y", e.target.value)}
                        className="w-full text-center font-bold text-neutral-900 dark:text-white bg-transparent border-0 focus:ring-1 focus:ring-blue-500 rounded p-0 text-xs"
                      />
                    </div>
                    <div className="p-1.5 bg-neutral-50 dark:bg-neutral-800/80 rounded-xl">
                      <span className="text-neutral-400 block text-[10px] font-bold">W (너비)</span>
                      <input
                        type="number"
                        step="0.005"
                        min="0.005"
                        max="1"
                        value={regions[selectedFieldKey].w}
                        onChange={(e) => handleManualCoordChange("w", e.target.value)}
                        className="w-full text-center font-bold text-neutral-900 dark:text-white bg-transparent border-0 focus:ring-1 focus:ring-blue-500 rounded p-0 text-xs"
                      />
                    </div>
                    <div className="p-1.5 bg-neutral-50 dark:bg-neutral-800/80 rounded-xl">
                      <span className="text-neutral-400 block text-[10px] font-bold">H (높이)</span>
                      <input
                        type="number"
                        step="0.005"
                        min="0.005"
                        max="1"
                        value={regions[selectedFieldKey].h}
                        onChange={(e) => handleManualCoordChange("h", e.target.value)}
                        className="w-full text-center font-bold text-neutral-900 dark:text-white bg-transparent border-0 focus:ring-1 focus:ring-blue-500 rounded p-0 text-xs"
                      />
                    </div>
                  </div>

                  {/* Universal Region OCR Recognition Tester */}
                  <div className="p-3.5 bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-950/40 dark:to-indigo-950/40 border border-blue-200 dark:border-blue-800/60 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-blue-950 dark:text-blue-200 flex items-center gap-1.5">
                        <Sparkles size={14} className="text-blue-600 dark:text-blue-400" />
                        지정 영역 OCR 실시간 인식기
                      </span>
                      <button
                        type="button"
                        onClick={() => handleTestCurrentField()}
                        disabled={isTestingCurrentField || !imageUrl}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                      >
                        <Play size={12} className={isTestingCurrentField ? "animate-spin" : ""} />
                        {isTestingCurrentField ? "분석 중..." : "인식 테스트"}
                      </button>
                    </div>

                    {/* OCR Engine Mode Selector */}
                    <div className="flex items-center gap-1 p-1 bg-white/80 dark:bg-black/40 rounded-xl border border-blue-100 dark:border-blue-900/40 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setOcrEngine("gemini")}
                        className={`flex-1 py-1 px-2 rounded-lg font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
                          ocrEngine === "gemini"
                            ? "bg-blue-600 text-white shadow-xs"
                            : "text-neutral-600 dark:text-neutral-300 hover:bg-blue-50 dark:hover:bg-neutral-800"
                        }`}
                        title="Google Gemini Vision AI를 기본으로 정밀 손글씨/서식 판독을 진행합니다."
                      >
                        <Sparkles size={11} />
                        <span>Gemini Vision AI (기본)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setOcrEngine("auto")}
                        className={`flex-1 py-1 px-2 rounded-lg font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
                          ocrEngine === "auto"
                            ? "bg-blue-600 text-white shadow-xs"
                            : "text-neutral-600 dark:text-neutral-300 hover:bg-blue-50 dark:hover:bg-neutral-800"
                        }`}
                        title="Gemini AI 1차 판독 후 실패 항목에 대해서만 Tesseract로 보완합니다."
                      >
                        <Zap size={11} />
                        <span>AI 1차 + Tesseract 보완</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setOcrEngine("tesseract")}
                        className={`flex-1 py-1 px-2 rounded-lg font-bold transition flex items-center justify-center gap-1 cursor-pointer ${
                          ocrEngine === "tesseract"
                            ? "bg-blue-600 text-white shadow-xs"
                            : "text-neutral-600 dark:text-neutral-300 hover:bg-blue-50 dark:hover:bg-neutral-800"
                        }`}
                        title="브라우저 로컬 Tesseract.js 엔진 전용으로 동작합니다."
                      >
                        <span>Tesseract 전용</span>
                      </button>
                    </div>

                    {/* Gender-specific hint */}
                    {selectedFieldKey === "customerGender" && (
                      <p className="text-[11px] text-indigo-700 dark:text-indigo-300 leading-relaxed bg-white/60 dark:bg-black/30 p-2 rounded-xl border border-indigo-100 dark:border-indigo-900/40">
                        💡 '남'과 '여' 두 글자가 모두 들어가도록 영역을 잡으세요. 시스템이 좌/우 잉크 밀도와 동그라미 획을 자동 비교하여 판별합니다.
                      </p>
                    )}

                    {/* Marriage-specific hint */}
                    {(selectedFieldKey === "marriageStatus" || selectedFieldKey === "maritalStatus") && (
                      <p className="text-[11px] text-rose-700 dark:text-rose-300 leading-relaxed bg-white/60 dark:bg-black/30 p-2 rounded-xl border border-rose-100 dark:border-rose-900/40">
                        💡 '결혼'과 '미혼' 체크박스/글자가 모두 들어가도록 영역을 지정하세요. 앞쪽 체크박스(V, X, O) 마킹 여부 및 동반가족 기재 내용을 AI/컴퓨터비전이 자동 판별합니다.
                      </p>
                    )}

                    {/* Single Field Test Result Box */}
                    {singleFieldTestResult && singleFieldTestResult.fieldKey === selectedFieldKey && (
                      <div className="pt-2 border-t border-blue-200/60 dark:border-blue-800/60 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-neutral-700 dark:text-neutral-300">
                            인식 결과:
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-black ${
                              singleFieldTestResult.status === "success"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : singleFieldTestResult.status === "warning"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                            }`}
                          >
                            {singleFieldTestResult.status === "success"
                              ? "인식 성공"
                              : singleFieldTestResult.status === "warning"
                              ? "확인 필요"
                              : "인식 실패"}
                          </span>
                        </div>

                        {/* Cropped Image Thumbnail */}
                        {singleFieldTestResult.cropDataUrl && (
                          <div className="p-1.5 bg-white dark:bg-neutral-900 rounded-xl border border-blue-100 dark:border-blue-900/50 flex items-center justify-center">
                            <img
                              src={singleFieldTestResult.cropDataUrl}
                              alt="잘라낸 영역"
                              className="max-h-16 object-contain rounded-lg"
                            />
                          </div>
                        )}

                        {/* Extracted Value with Copy */}
                        <div className="p-2.5 bg-white dark:bg-neutral-900 rounded-xl border border-blue-100 dark:border-blue-900/50 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[10px] text-neutral-400 block font-medium">추출된 값:</span>
                            <span className="font-mono text-xs font-black text-blue-700 dark:text-blue-300 break-all select-all">
                              {singleFieldTestResult.parsedValue || singleFieldTestResult.recognizedText || "(인식된 내용 없음)"}
                            </span>
                          </div>
                          {singleFieldTestResult.parsedValue && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(singleFieldTestResult.parsedValue);
                                setCopiedSingleText(true);
                                setTimeout(() => setCopiedSingleText(false), 2000);
                              }}
                              className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-white transition shrink-0 cursor-pointer"
                              title="복사"
                            >
                              {copiedSingleText ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                            </button>
                          )}
                        </div>

                        <div className="flex items-center justify-between text-[10px] text-neutral-400 font-mono">
                          <span>엔진: {singleFieldTestResult.engine}</span>
                          <span>소요: {singleFieldTestResult.executionTimeMs}ms</span>
                        </div>

                        {/* Gender Specific Ratios */}
                        {singleFieldTestResult.genderResult && (
                          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono text-neutral-600 dark:text-neutral-400 bg-white/70 dark:bg-black/30 p-1.5 rounded-lg">
                            <div>좌측(남): {(singleFieldTestResult.genderResult.leftInkRatio * 100).toFixed(1)}%</div>
                            <div>우측(여): {(singleFieldTestResult.genderResult.rightInkRatio * 100).toFixed(1)}%</div>
                          </div>
                        )}

                        {/* Marriage Specific Ratios */}
                        {singleFieldTestResult.marriageResult && (
                          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono text-neutral-600 dark:text-neutral-400 bg-white/70 dark:bg-black/30 p-1.5 rounded-lg">
                            <div>좌측(결혼): {(singleFieldTestResult.marriageResult.leftInkRatio * 100).toFixed(1)}%</div>
                            <div>우측(미혼): {(singleFieldTestResult.marriageResult.rightInkRatio * 100).toFixed(1)}%</div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                    <Info size={12} className="text-blue-500 shrink-0" />
                    수치를 직접 입력하거나 우측 캔버스에서 드래그/핸들 조절 가능합니다.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-2xl border border-amber-200/50 dark:border-amber-900/50 leading-relaxed">
                  👉 우측 캔버스 위에서 마우스 또는 터치로 드래그하여 인식 영역을 지정하세요.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Right Side: Interactive Canvas Editor (8 Cols) */}
        <div className="lg:col-span-8 space-y-4">
          {/* Canvas Controls Bar */}
          <div className="flex flex-wrap items-center justify-between p-4 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                캔버스 뷰어
              </span>
              
              {/* Focus Mode Toggle */}
              <button
                type="button"
                onClick={() => setShowOnlySelectedRegion(prev => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs ${
                  showOnlySelectedRegion
                    ? "bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800"
                    : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                }`}
                title={showOnlySelectedRegion ? "클릭 시 모든 영역을 함께 표시합니다." : "클릭 시 선택된 영역만 집중 표시합니다."}
              >
                {showOnlySelectedRegion ? <Eye size={14} /> : <EyeOff size={14} />}
                <span>{showOnlySelectedRegion ? "선택 영역만 보기 (집중 모드)" : "모든 영역 표시 중"}</span>
              </button>

              {/* Batch Test Action on Canvas */}
              <button
                type="button"
                onClick={handleRunBatchTest}
                disabled={isBatchTesting || !imageUrl || Object.keys(regions).length === 0}
                className="px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 disabled:opacity-50"
                title="지정된 모든 영역의 인식을 한번에 테스트합니다."
              >
                <Zap size={14} className={isBatchTesting ? "animate-spin text-indigo-600" : "text-indigo-600 dark:text-indigo-400"} />
                <span>{isBatchTesting ? "일괄 분석 중..." : "전체 일괄 인식 테스트"}</span>
              </button>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                {selectedFieldDef && (
                  <span className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-bold">
                    <span className="w-2.5 h-2.5 rounded bg-blue-500 border border-blue-600 inline-block" />
                    선택: {selectedFieldDef.label}
                  </span>
                )}
                {!showOnlySelectedRegion && (
                  <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                    <span className="w-2.5 h-2.5 rounded bg-emerald-500 border border-emerald-600 inline-block" />
                    저장된 다른 영역
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomLevel(prev => Math.max(0.4, Number((prev - 0.1).toFixed(2))))}
                className="p-2 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition cursor-pointer"
                title="축소"
              >
                <ZoomOut size={16} />
              </button>
              <span className="text-xs font-mono font-bold text-neutral-600 dark:text-neutral-300 px-1 min-w-[45px] text-center">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoomLevel(prev => Math.min(2.5, Number((prev + 0.1).toFixed(2))))}
                className="p-2 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition cursor-pointer"
                title="확대"
              >
                <ZoomIn size={16} />
              </button>
              <button
                type="button"
                onClick={() => setZoomLevel(1)}
                className="p-2 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition cursor-pointer"
                title="100% 크기"
              >
                <Maximize2 size={16} />
              </button>
            </div>
          </div>

          {/* Interactive Canvas Board with True Top-to-Bottom Scrollable Layout */}
          <div
            ref={containerRef}
            className="w-full min-h-[640px] max-h-[820px] bg-neutral-950 rounded-3xl border border-neutral-800 overflow-auto p-6 flex flex-col items-center relative select-none"
            style={{ touchAction: "none" }}
          >
            {imageUrl ? (
              <div
                ref={imageRef}
                className="relative shadow-2xl rounded-xl overflow-hidden cursor-crosshair shrink-0 my-auto transition-all"
                style={{
                  width: `${Math.round((imageNaturalSize ? Math.min(850, imageNaturalSize.width) : 800) * zoomLevel)}px`,
                  maxWidth: "none",
                  height: "auto",
                }}
                onPointerDown={handleCanvasPointerDown}
              >
                {/* Template Image */}
                <img
                  src={imageUrl}
                  alt="Checklist Form Template"
                  className="w-full h-auto block pointer-events-none select-none"
                  draggable={false}
                />

                {/* Render All Saved Inactive Regions (Green) - Only when not in focus mode */}
                {!showOnlySelectedRegion && Object.entries(regions).map(([fieldKey, reg]) => {
                  const isCurrent = fieldKey === selectedFieldKey;
                  if (isCurrent) return null; // Render active one with handles

                  const fieldDef = TASK_FORM_FIELDS.find(f => f.key === fieldKey);

                  return (
                    <div
                      key={fieldKey}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedFieldKey(fieldKey);
                      }}
                      className="absolute border-2 border-emerald-500 bg-emerald-500/20 rounded transition-colors group cursor-pointer hover:bg-emerald-500/30"
                      style={{
                        left: `${reg.x * 100}%`,
                        top: `${reg.y * 100}%`,
                        width: `${reg.w * 100}%`,
                        height: `${reg.h * 100}%`
                      }}
                    >
                      <div className="absolute -top-5 left-0 px-1.5 py-0.5 bg-emerald-600 text-white font-bold text-[9px] rounded shadow-md whitespace-nowrap pointer-events-none">
                        {fieldDef?.label || fieldKey}
                      </div>
                    </div>
                  );
                })}

                {/* Render Active / Currently Drawing Region */}
                {currentDragRect && isDrawing && (
                  <div
                    className="absolute border-2 border-blue-500 bg-blue-500/30 rounded z-30 pointer-events-none shadow-lg shadow-blue-500/30"
                    style={{
                      left: `${currentDragRect.x * 100}%`,
                      top: `${currentDragRect.y * 100}%`,
                      width: `${currentDragRect.w * 100}%`,
                      height: `${currentDragRect.h * 100}%`
                    }}
                  >
                    <div className="absolute -top-6 left-0 px-2 py-0.5 bg-blue-600 text-white font-black text-[10px] rounded shadow-md whitespace-nowrap flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                      {selectedFieldDef?.label || selectedFieldKey}
                    </div>
                  </div>
                )}

                {/* Render Saved Active Selected Region (with Interactive Handles) */}
                {!isDrawing && regions[selectedFieldKey] && (
                  <div
                    className="absolute border-2 border-blue-600 bg-blue-600/25 rounded z-30 shadow-lg shadow-blue-500/20"
                    style={{
                      left: `${regions[selectedFieldKey].x * 100}%`,
                      top: `${regions[selectedFieldKey].y * 100}%`,
                      width: `${regions[selectedFieldKey].w * 100}%`,
                      height: `${regions[selectedFieldKey].h * 100}%`
                    }}
                  >
                    {/* Move Box Handle (Center) */}
                    <div
                      data-handle="move"
                      className="absolute inset-0 cursor-move"
                      onPointerDown={(e) => handleBoxPointerDown(e, "move")}
                    />

                    {/* Visual Guides for Binary Choice Fields (Left/Right) */}
                    {selectedFieldKey === "customerGender" ? (
                      <div className="absolute inset-0 flex pointer-events-none">
                        <div className="w-1/2 h-full border-r border-dashed border-blue-400/80 flex items-center justify-center">
                          <span className="text-[10px] font-black text-blue-800 dark:text-blue-200 bg-white/70 dark:bg-black/60 px-1 py-0.5 rounded shadow-xs">
                            남
                          </span>
                        </div>
                        <div className="w-1/2 h-full flex items-center justify-center">
                          <span className="text-[10px] font-black text-blue-800 dark:text-blue-200 bg-white/70 dark:bg-black/60 px-1 py-0.5 rounded shadow-xs">
                            여
                          </span>
                        </div>
                      </div>
                    ) : (selectedFieldKey === "marriageStatus" || selectedFieldKey === "maritalStatus") ? (
                      <div className="absolute inset-0 flex pointer-events-none">
                        <div className="w-1/2 h-full border-r border-dashed border-rose-400/80 flex items-center justify-center">
                          <span className="text-[10px] font-black text-rose-800 dark:text-rose-200 bg-white/80 dark:bg-black/70 px-1.5 py-0.5 rounded shadow-xs">
                            결혼 (기혼)
                          </span>
                        </div>
                        <div className="w-1/2 h-full flex items-center justify-center">
                          <span className="text-[10px] font-black text-emerald-800 dark:text-emerald-200 bg-white/80 dark:bg-black/70 px-1.5 py-0.5 rounded shadow-xs">
                            미혼
                          </span>
                        </div>
                      </div>
                    ) : null}

                    <div className="absolute -top-6 left-0 px-2 py-0.5 bg-blue-600 text-white font-black text-[10px] rounded shadow-md whitespace-nowrap flex items-center gap-1 pointer-events-none">
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                      {selectedFieldDef?.label || selectedFieldKey}
                    </div>

                    {/* Corner Handles */}
                    <div
                      data-handle="tl"
                      className="absolute -top-1.5 -left-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-sm cursor-nwse-resize z-40"
                      onPointerDown={(e) => handleBoxPointerDown(e, "tl")}
                    />
                    <div
                      data-handle="tr"
                      className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-sm cursor-nesw-resize z-40"
                      onPointerDown={(e) => handleBoxPointerDown(e, "tr")}
                    />
                    <div
                      data-handle="bl"
                      className="absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-sm cursor-nesw-resize z-40"
                      onPointerDown={(e) => handleBoxPointerDown(e, "bl")}
                    />
                    <div
                      data-handle="br"
                      className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-white border-2 border-blue-600 rounded-sm cursor-nwse-resize z-40"
                      onPointerDown={(e) => handleBoxPointerDown(e, "br")}
                    />

                    {/* Edge Handles */}
                    <div
                      data-handle="l"
                      className="absolute top-0 bottom-0 -left-1 w-2 cursor-ew-resize z-30"
                      onPointerDown={(e) => handleBoxPointerDown(e, "l")}
                    />
                    <div
                      data-handle="r"
                      className="absolute top-0 bottom-0 -right-1 w-2 cursor-ew-resize z-30"
                      onPointerDown={(e) => handleBoxPointerDown(e, "r")}
                    />
                    <div
                      data-handle="t"
                      className="absolute left-0 right-0 -top-1 h-2 cursor-ns-resize z-30"
                      onPointerDown={(e) => handleBoxPointerDown(e, "t")}
                    />
                    <div
                      data-handle="b"
                      className="absolute left-0 right-0 -bottom-1 h-2 cursor-ns-resize z-30"
                      onPointerDown={(e) => handleBoxPointerDown(e, "b")}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center p-12 text-center text-neutral-400 space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-neutral-800 flex items-center justify-center text-neutral-300">
                  <Upload size={32} />
                </div>
                <div className="space-y-1">
                  <p className="font-bold text-neutral-200">
                    체크리스트 빈 양식 이미지를 불러와주세요
                  </p>
                  <p className="text-xs text-neutral-400 max-w-sm">
                    스캔하거나 저장된 빈 양식 이미지(JPG 또는 PNG)를 업로드하면 Canvas 위에서 직접 드래그하여 인식 영역을 지정할 수 있습니다.
                  </p>
                </div>
                <label className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer transition shadow-lg shadow-blue-900/30 flex items-center gap-2">
                  <Upload size={14} />
                  JPG / PNG 양식 파일 선택
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                    className="hidden"
                    onChange={handleImageFileChange}
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Resetting All Regions */}
      <ConfirmModal
        isOpen={showResetConfirm}
        title="전체 영역 초기화"
        message="지정된 모든 항목의 인식 영역 설정을 초기화하시겠습니까? (이 작업 후 'Firestore에 저장'을 눌러야 최종 반영됩니다.)"
        confirmText="초기화"
        onConfirm={handleResetAll}
        onCancel={() => setShowResetConfirm(false)}
        type="danger"
      />

      {/* OCR Batch Test Modal */}
      <OcrBatchTestModal
        isOpen={isBatchModalOpen}
        onClose={() => setIsBatchModalOpen(false)}
        isRunning={isBatchTesting}
        progress={batchProgress}
        currentFieldLabel={batchCurrentFieldLabel}
        results={batchResults}
        onRerun={handleRunBatchTest}
        onSelectField={(fieldKey) => {
          setSelectedFieldKey(fieldKey);
          setShowOnlySelectedRegion(true);
        }}
      />
    </div>
  );
}

function ListIcon(props: any) {
  return <Layers {...props} />;
}
