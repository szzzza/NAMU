export interface PointCategoryItem {
  id: string;
  name: string;
  points: number;
  description?: string;
  isDefault?: boolean;
}

export interface PointCategory {
  id: string;
  name: string;
  type: 'basic' | 'bonus' | 'deduction';
  description?: string;
  maxPoints?: number;
  selectionType?: 'single' | 'multiple';
  items: PointCategoryItem[];
}

export interface PointsCalculatorItem {
  id: string;
  visaCode: string;
  title: string;
  description: string;
  passThreshold: number;
  maxScore: number;
  bonusLimit: number;
  notice: string;
  updatedAt: string;
  categories?: PointCategory[];
}

export type PointsSectionKind = '기본' | '필수' | '선택' | '가점' | '감점';
export type PointsSelectMode = '하나만' | '여러개' | '건수';
export type PointsVerifyStatus = '확정' | '추정' | '미확인';

export interface PointsItemV2 {
  id: string;
  name: string;
  points: number | null;        // 감점은 음수. 미확인이면 null
  maxCount?: number | null;     // 선택방식 '건수'일 때 최대 건수
  note?: string;
  source?: string;
  status: PointsVerifyStatus;
  statusReason?: string;
  order: number;
}

export interface PointsSectionV2 {
  id: string;
  parentId: string;             // 최상위는 ''
  name: string;
  kind: PointsSectionKind;
  cap: number | null;           // 상한(감점은 절댓값 기준). 없으면 null
  selectMode: PointsSelectMode;
  description?: string;
  source?: string;
  order: number;
  items: PointsItemV2[];
}

export interface PointsRuleV2 {
  id: string;
  kind: '총점이상' | '묶음이상' | '필수개수';
  targetSectionId: string;      // 총점이상이면 ''
  value: number;
  when: string;                 // '' | '스위치켬:ID' | '스위치끔:ID'
  orGroup: string;
  branch: string;
  description?: string;
  source?: string;
}

export interface PointsSwitchV2 {
  id: string;
  name: string;
  description?: string;
  source?: string;
}

export interface PointsPeriodV2 {
  order: number;
  stage: string;
  when: string;
  minTotal: number | null;
  maxTotal: number | null;
  orSectionId: string;
  orSectionMin: number | null;
  period: string;
  note?: string;
  source?: string;
}

export interface PointsPrereqV2 {
  id: string;
  kind: '기본요건' | '제외대상' | '점수제면제';
  text: string;
  source?: string;
}

export interface PointsLinkV2 {
  visaCode: string;       // 체류자격 약호 (예: "E-7-4", "D-10-2"). 대소문자·공백 무시하고 정확히 일치
  taskKeyword: string;    // 업무내용에 포함되면 매칭 (예: "체류자격 변경"). 빈 칸이면 해당 체류자격의 모든 업무
  switchOn: string;       // 매칭 시 자동으로 켤 스위치ID (예: "d10_sw_tech"). 없으면 ""
  note?: string;
}

export type PointsAutoInput =
  | '나이'
  | '학력'
  | 'TOPIK'
  | 'KIIP'
  | '연소득'
  | '현근무기간'
  | '국내체류기간'
  | '운전면허';

export interface PointsAutoRuleV2 {
  itemId: string;               // 항목 시트의 항목ID
  input: PointsAutoInput;
  min: number | null;           // 이상 (숫자형 입력일 때)
  maxExclusive: number | null;  // 미만 (숫자형 입력일 때)
  equals: string;               // 정확히 일치 (문자형 입력일 때: 학력·운전면허)
  mode: '자동' | '후보';
  note?: string;
}

export interface PointsCalculatorV2 {
  id: string;
  visaCode: string;
  title: string;
  taskScope: string;
  maxScore: number | null;
  passSummary: string;
  notice: string;
  source: string;
  order: number;
  enabled: boolean;
  sections: PointsSectionV2[];
  rules: PointsRuleV2[];
  switches: PointsSwitchV2[];
  periods: PointsPeriodV2[];
  prereqs: PointsPrereqV2[];
  links?: PointsLinkV2[];
  autoRules?: PointsAutoRuleV2[];
  updatedAt: string;
  updatedBy?: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  isMandatory: boolean;
  description?: string;
  groupId?: string; // OR 그룹 (여러 개 중 하나 선택)
  requiredIfGroupId?: string; // 특정 요건 그룹이 선택되었을 때만 필수
  templateId?: string; // 연동된 서식 ID
  isHeader?: boolean; // 구분 제목 여부
  isWrittenDoc?: boolean; // 작성서류 여부
  isAttachedDoc?: boolean; // 첨부서류 여부
  _group?: string; // UI rendering temporary group
  _isCommonInGroup?: boolean; // UI rendering temporary common flag
}

export interface TaskChecklist {
  id: string;
  category?: string; // 업무 카테고리 (출입국(VISA), 인허가, 기업인증, 토지보상, 기타)
  taskContent: string;
  visaCode?: string; // 특정 체류자격과 연동될 경우 코드 저장
  requirements: ChecklistItem[];
  requiredDocuments: ChecklistItem[];
  maxExtensionPeriod?: string; // 체류기간 연장허가 시 최대 연장기간
  defaultFee?: number; // 기본 셋팅 수임료
  createdAt: string;
  updatedAt?: string;
}

export interface ImmigrationTaskDraft {
  draftId: string;
  type: '출입국(VISA)';
  visaType: string;
  targetVisaType: string;
  taskContent: string;
  sourceChecklistId: string;
  requirements: ChecklistItem[];
  requiredDocuments: ChecklistItem[];
  selectedRequirementIds: string[];
  createdAt: string;
  customerType?: 'domestic' | 'foreigner';
  isJobSeeker?: boolean;
  initialTab?: 'task' | 'jobSeeker' | 'fee' | 'schedule';
}

export interface TaskOpenOptions {
  initialTab?: 'task' | 'jobSeeker' | 'fee' | 'schedule';
  readOnly?: boolean;
}

export type UserRole = 'admin' | 'manager' | 'employee';

export interface DashboardSettings {
  companyName?: string;
  visaExpiryMonths: number;
  deadlineDays: number;
  snsDays: number;
  hikoreaShortcuts?: Array<{ id: string; title: string; url: string }>;
}

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'export';
export type PermissionScope = 'own' | 'all';
export type ActionOverrideValue = 'inherit' | 'allow' | 'deny';
export type ScopeOverrideValue = 'inherit' | 'own' | 'all';

export interface MenuActionPermission {
  view?: boolean;
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
  export?: boolean;
  scope?: PermissionScope;
}

export interface MenuActionOverride {
  view?: ActionOverrideValue;
  create?: ActionOverrideValue;
  edit?: ActionOverrideValue;
  delete?: ActionOverrideValue;
  export?: ActionOverrideValue;
  scope?: ScopeOverrideValue;
}

export interface UserPermissionOverrides {
  actions?: Record<string, MenuActionOverride>;
  updatedAt?: string;
  updatedBy?: string;
}

export type UserPermissionOverridesMap = Record<string, UserPermissionOverrides>;

export interface UserPermissions {
  customers: 'read' | 'write' | 'none';
  tasks: 'read' | 'write' | 'none';
  sns: 'read' | 'write' | 'none';
  tasksViewMode?: 'all' | 'own';
  customersViewMode?: 'all' | 'own';
  calendarViewMode?: 'all' | 'own';
  menus?: Record<string, boolean>;
  actions?: Record<string, MenuActionPermission>;
  dashboardCards?: Record<string, boolean>;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
  isPinned?: boolean;
}

export interface GuideComment {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  content: string;
  createdAt: string;
  updatedAt?: string;
}

export interface GuideDriveFolders {
  categoryFolderId?: string;
  categoryName?: string;
  postFolderId?: string;
  postFolderName?: string;
  attachmentFolderId?: string;
  contentImageFolderId?: string;
}

export interface GuideAttachment {
  name: string;
  data: string;
  size: number;
  type: string;
  driveFileId?: string;
  driveFolderId?: string;
  webViewLink?: string;
}

export interface GuidePost {
  id: string;
  category: 'visa' | 'permit' | 'corp' | 'land' | 'etc' | string;
  categoryName?: string;
  title: string;
  content: string;
  createdById: string;
  createdByName: string;
  authorPhoto?: string;
  createdAt: string;
  updatedAt?: string;
  attachments?: GuideAttachment[];
  driveFolders?: GuideDriveFolders;
  driveFolderId?: string;
  dateFolder?: string;
  comments?: GuideComment[];
}

export interface TaskTransferRequest {
  id: string;
  taskId: string;
  customerName: string;
  taskType: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  status: 'pending' | 'accepted' | 'rejected';
  message?: string;
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  permissions: UserPermissions;
  theme?: 'light' | 'dark';
  contact?: string;
  birthDate?: string;
  zipCode?: string;
  address?: string;
  detailAddress?: string;
  photoURL?: string;
  joinDate?: string;
  notificationSound?: boolean;
  taskNotificationSound?: boolean;
  messageNotificationSound?: boolean;
  taskNotificationVolume?: number;
  messageNotificationVolume?: number;
  baseSalary?: number;
  incentivePercentage?: number;
  distributionRate?: number;
  bankName?: string;
  accountNumber?: string;
  status?: 'approved' | 'pending' | 'disabled';
  approved?: boolean;
  isTestAccount?: boolean;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'success' | 'error';
  createdAt: string;
  isRead: boolean;
  userId: string;
  taskId?: string;
}

export interface ResidenceProvider {
  id: string;
  name: string;
  nationality: string;
  gender: 'male' | 'female';
  registrationNumber: string;
  contact: string;
  relationship: 'relative' | 'employer' | 'other';
  relationshipOther?: string;
  ownershipType: 'self' | 'rent' | 'other';
  ownershipTypeOther?: string;
  housingType: 'house' | 'dormitory' | 'lodging' | 'other';
  housingTypeOther?: string;
  providerDate: string;
  foreignerName?: string;
  foreignerRegistrationNumber?: string;
  foreignerNationality?: string;
  foreignerContact?: string;
  foreignerAddress?: string;
  companyName?: string;
}

export interface IdentityGuarantor {
  id: string;
  name: string;
  nationality: string;
  gender: 'male' | 'female';
  birthDate: string;
  passportNumber: string;
  contact: string;
  guaranteePeriodStart: string;
  guaranteePeriodEnd: string;
  address: string;
  zipCode?: string;
  detailedAddress?: string;
  relationship: string;
  workplace: string;
  workplaceAddress: string;
  workplaceZipCode?: string;
  workplaceDetailedAddress?: string;
}

export interface JobSearchInfo {
  jobSeekExpiryDate?: string;
  maritalStatus?: 'married' | 'single';
  educationLevel?: 'high' | 'associate' | 'bachelor' | 'master' | 'doctor' | string;
  finalSchoolName?: string;
  hasDriverLicense?: 'yes' | 'no';
  certifications?: string;
  height?: string; // 키 (cm)
  weight?: string; // 몸무게 (kg)
  residencePeriod?: string; // 국내 체류기간
  desiredVisaType?: string; // 희망 체류자격
  careers?: {
    id: string;
    startDate?: string;
    endDate?: string;
    companyName?: string;
    jobRole?: string;
    sourceId?: string; // 동기화 출처 ID (직전근무처는 'prevWorkplace1', 이전근무처는 해당 id)
  }[]; // 경력사항
  koreanLevel?: {
    topik?: string;
    kiip?: string;
    general?: 'high' | 'mid' | 'low';
  };
  prevWorkplace1?: {
    companyName?: string;
    representative?: string;
    jobRole?: string;
    contact?: string;
    period?: string;
    startDate?: string;
    endDate?: string;
    salary?: string;
    location?: string;
    detailedAddress?: string;
  };
  prevWorkplace2?: {
    companyName?: string;
    representative?: string;
    jobRole?: string;
    contact?: string;
    period?: string;
    startDate?: string;
    endDate?: string;
    salary?: string;
    location?: string;
    detailedAddress?: string;
  };
  prevWorkplaces?: {
    id: string;
    companyName?: string;
    representative?: string;
    jobRole?: string;
    contact?: string;
    period?: string;
    startDate?: string;
    endDate?: string;
    salary?: string;
    location?: string;
    detailedAddress?: string;
  }[]; // 추가 이전 근무처들 (Section 04 동적 리스트)
  desiredJobConditions?: {
    desiredJobType?: string;
    desiredWorkArea?: string;
    desiredSalary?: string;
    desiredBonus?: string;
    workDaysPerWeek?: string;
    dayNightShift?: 'day' | 'night' | 'none'; // 주간 / 야간 / 관계없음
    rotationShift?: 'possible' | 'impossible'; // 교대근무: 가능 / 불가
    workingHoursStart?: string; // 근무시간 시작
    workingHoursEnd?: string; // 근무시간 종료
    mealsProvided?: {
      breakfast?: boolean;
      lunch?: boolean;
      dinner?: boolean;
    };
    dormitoryStatus?: 'yes' | 'no' | 'none';
    holidays?: {
      sunday?: boolean;
      holiday?: boolean;
      holidayType?: 'paid' | 'unpaid';
      weeklySaturday?: boolean;
      biweeklySaturday?: boolean;
      other?: string;
    };
  };
  specialNotes?: string;
  accounts?: {
    id: string;
    title?: string;
    username?: string;
    password?: string;
  }[]; // 연동 계정 정보
  consent?: boolean; // 구직상담 대행 동의 여부
  delegationDate?: string; // 위임일자
  delegatorName?: string; // 위임인 성명
}

export interface Customer {
  id: string;
  name: string;
  nameKor?: string;
  normalizedName?: string;
  type: 'domestic' | 'foreigner';
  registrationNumber?: string;
  passportNumber?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  visaType?: string; // Add back
  visaExpiryDate?: string; // Add back
  jobSeekExpiryDate?: string;
  stayStartDate?: string;
  bankName?: string;
  accountNumber?: string;
  contact: string;
  email?: string;
  birthDate?: string;
  gender?: 'male' | 'female';
  address?: string;
  zipCode?: string;
  detailedAddress?: string;
  nationality?: string;
  job?: string;
  annualIncome?: string;
  schoolStatus?: 'none' | 'preschool' | 'elementary' | 'middle' | 'high'; // 무직, 미취학, 초, 중, 고
  schoolType?: 'accredited' | 'non-accredited'; // 인가, 비인가
  workplace?: string;
  isJobSeeker?: boolean;
  schoolName?: string;
  schoolPhoneNumber?: string;
  residenceProvider?: ResidenceProvider;
  identityGuarantor?: IdentityGuarantor;
  jobSearchInfo?: JobSearchInfo;
  photoUrl?: string;
  profilePhotoUrl?: string;
  profilePhotoFileId?: string;
  profilePhotoUpdatedAt?: number;
  driveFolderId?: string;
  activeSignature?: CustomerActiveSignature | null;
  signatureVersionCount?: number;
  createdAt: string;
  updatedAt?: string;
  mergedInto?: string;
  mergedAt?: string;
  mergedByUid?: string;
  mergedByName?: string;
  mergeLogId?: string;
}

export interface CustomerActiveSignature {
  fileId: string;
  fileName?: string;
  webViewLink?: string;
  version: number;
  capturedAt: string;
  updatedAt: string;
  consentAt: string;
  consentVersion: string;
}

export interface SignatureToken {
  token: string;
  customerId: string;
  customerName: string;
  createdAt: string;
  expiresAt: number;
  usedAt?: number | null;
  status: 'PENDING' | 'COMPLETED' | 'EXPIRED';
  fileId?: string;
  version?: number;
}

export type ConsultationType = 'phone' | 'kakao' | 'sms' | 'email';

export interface ConsultationLog {
  id: string;
  customerId: string;
  date: string;
  time: string;
  type: ConsultationType;
  direction?: 'IN' | 'OUT';
  content: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
}

export type TaskStatus = 'consultation' | 'contract' | 'preparation' | 'submission' | 'supplement' | 'completion';

export type ScheduleType = 'meeting' | 'submission' | 'supplement' | 'deadline' | 'receipt';

export interface TaskSchedule {
  id: string;
  label: string;
  date: string;
  time?: string;
  isAllDay: boolean;
  type: ScheduleType;
  memo?: string;
  createdById: string;
  createdByName: string;
  completed?: boolean;
}

export interface TaskProcessingLog {
  id: string;
  taskId: string;
  date: string;
  content: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
}

export interface TaskFile {
  id: string;
  taskId: string;
  name: string;
  size: number;
  type: string;
  data: string; // base64
  uploadedById: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface Task {
  id: string;
  serialNumber: string;
  // Customer details directly in Task
  customerName: string;
  customerNameKor?: string;
  customerContact: string;
  customerEmail?: string;
  customerBirthDate: string;
  customerGender: 'male' | 'female';
  customerAddress: string;
  customerAddressDetail?: string;
  customerPostalCode?: string;
  customerType: 'domestic' | 'foreigner';
  registrationNumber?: string;
  passportNumber?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  visaType?: string;
  bankName?: string;
  accountNumber?: string;
  targetVisaType?: string;
  stayStartDate?: string;
  stayEndDate?: string;
  jobSeekExpiryDate?: string;
  nationality?: string;
  nationalityId?: string;
  job?: string;
  annualIncome?: string;
  annualIncomePrevYear2?: string;
  schoolStatus?: 'none' | 'preschool' | 'elementary' | 'middle' | 'high';
  schoolType?: 'accredited' | 'non-accredited';
  workplace?: string;
  isJobSeeker?: boolean;
  foreignJobSeekerId?: string;
  jobSeekerId?: string;
  managementNo?: string;
  schoolName?: string;
  schoolPhoneNumber?: string;
  residenceProvider?: ResidenceProvider;
  identityGuarantor?: IdentityGuarantor;
  jobSearchInfo?: JobSearchInfo;
  photoUrl?: string;
  customerPhotoUrl?: string;
  
  type: '출입국(VISA)' | '인허가' | '기업인증' | '토지보상' | '기타';
  taskContent?: string;
  customTaskContent?: string;
  additionalTasks?: { 
    id: string;
    type: string; 
    taskContent?: string; 
    customTaskContent?: string;
    targetVisaType?: string;
    description?: string;
    requirements?: ChecklistItem[];
    requiredDocuments?: ChecklistItem[];
    checklistProgress?: { requirements: string[], requiredDocuments: string[] };
  }[];
  requirements?: ChecklistItem[];
  requiredDocuments?: ChecklistItem[];
  immigrationOfficeId?: string;
  jobCenterId?: string;
  status: TaskStatus;
  contractDate: string;
  receptionDate: string;
  totalFee: number;
  downPayment: number;
  balance: number;
  isDownPaymentPaid: boolean;
  downPaymentDate?: string;
  isBalancePaid: boolean;
  balanceDate?: string;
  itemizedFees?: { id: string; label: string; amount: number; isPaid?: boolean; date?: string; dueDate?: string; feeType?: 'INCOME' | 'RECEIVABLE' | 'EXPENSE' | 'REFUND' | string; counterparty?: string; paymentMethod?: string; bankAccount?: string; expensePayerType?: 'COMPANY' | 'EMPLOYEE' | 'EXCLUDED' | ''; expensePayerId?: string; expensePayerName?: string; memo?: string; excludeFromRevenue?: boolean; }[];
  submissionDeadline?: string;
  completedAt?: string;
  assignedStaffId: string;
  assignedStaffName?: string;
  schedules: TaskSchedule[];
  lastContactAt?: string;
  nextContactDate?: string;
  isContactRequired?: boolean;
  isContactCompleted?: boolean;
  expiryDate?: string;
  description?: string;
  isDeleted?: boolean;
  processingOtherMatters?: string;
  driveFolderId?: string;
  driveFolderWebViewLink?: string;
  driveFolderName?: string;
  checklistProgress?: {
    requirements: string[];
    requiredDocuments: string[];
  };
  warrantFormData?: any;
  contractFormData?: {
    gapName: string;
    gapRepresentative: string;
    gapAddress: string;
    eulName: string;
    eulRepresentative: string;
    eulAddress: string;
    article1: string;
    amount: string;
    payYear: string;
    payMonth: string;
    payDay: string;
    article14: string[];
    contractYear: string;
    contractMonth: string;
    contractDay: string;
  };
  personalDetails?: {
    job: string;
    annualIncome: string;
    accountNumber: string;
    nationality: string;
    alienRegistrationNumber: string;
    passportNumber: string;
    passportIssueDate: string;
    passportExpiryDate: string;
    address: string;
    homeCountryAddress: string;
    phoneNumber: string;
    homeCountryPhoneNumber: string;
    mobilePhoneNumber: string;
    academicInfo: {
        isEnrolled: boolean;
        schoolName: string;
        schoolPhoneNumber: string;
        schoolType: string;
    };
    workplaceInfo: {
        currentWorkplace: {
            name: string;
            businessRegistrationNumber: string;
            phoneNumber: string;
        };
        plannedWorkplace: {
            name: string;
            businessRegistrationNumber: string;
            phoneNumber: string;
        }
    };
  };
  createdAt?: string;
  customerId?: string;
  linkedDocuments?: {
    passport?: LinkedCustomerDocRef;
    profile_image?: LinkedCustomerDocRef;
    alien_registration_card?: LinkedCustomerDocRef & {
      front?: LinkedCustomerDocRef;
      back?: LinkedCustomerDocRef;
    };
  };
}

export interface LinkedCustomerDocRef {
  customerDocumentId: string;
  version: number;
  linkedAt: string;
  documentSide?: 'front' | 'back';
}

export type SNSChannel = 'blog' | 'youtube' | 'instagram';
export type SNSPostStatus = 'idea' | 'writing' | 'uploaded';

export interface SNSPost {
  id: string;
  channel: SNSChannel;
  uploadDate: string;
  status: SNSPostStatus;
  title: string;
  content?: string;
  createdById: string;
  createdByName: string;
}

export interface Nationality {
  id: string;
  name: string;
  englishName?: string;
  mrzCode?: string;
  isHighRisk?: boolean;
  isTuberculosisRisk?: boolean;
  isApostille?: boolean;
}

export interface NationalityMatchResult {
  matchedNationality: Nationality;
  dropdownValue: string; // Existing dropdown value (name in this app)
  displayLabel: string;  // Formatted display label, e.g. "Name (EnglishName)" or "Name"
  originalMrzCode: string;
}

export interface OcrNationalityCandidate {
  id: string;
  name: string;
  englishName?: string;
  mrzCode?: string;
}

export interface OcrNationalitySelectionState {
  mrzCode: string;
  candidates: OcrNationalityCandidate[];
  selectedCandidateId: string | null;
  manualSelectionRequired: boolean;
}

export interface VisaType {
  id: string;
  code: string; // 신약호
  category: string; // 분류
  name: string; // 체류자격명
  description: string; // 체류자격 설명
  activityScope?: string; // 활동범위
  applicablePersons?: string; // 해당자
  stayPeriod?: string; // 체류기간 상한
  stayType?: 'long' | 'short'; // 체류 기간 유형
  parentCode?: string; // 실제 상위 체류자격 약호
  checklistFallbackBlockedTaskContents?: string[]; // 상위 체크리스트를 적용하면 안 되는 업무 목록
  createdAt?: string;
  updatedAt?: string;
}

export interface GniSetting {
  id: string;
  amount: number; // in 10,000 KRW
  startDate: string;
  endDate: string;
}

export interface VisaTaskContent {
  id: string;
  content: string;
  order: number;
  defaultTemplateId?: string;
  defaultTemplateKey?: string;
  defaultTemplateName?: string;
}

export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  recipientId: string; // 'all' or specific uid
  content: string;
  type: 'text' | 'file';
  fileData?: string; // base64 for small files or placeholder
  fileName?: string;
  fileSize?: number;
  driveFileId?: string;
  driveFolderId?: string;
  createdAt: string;
  updatedAt?: string;
  readBy?: string[]; // Array of user UIDs who read the message
  isDeleted?: boolean;
}

export interface CustomerDocument {
  id: string;
  customerId: string;
  documentType: 'passport' | 'alien_registration_card' | 'profile_image';
  fileName: string;
  driveFileId: string;
  webViewLink: string;
  size: number;
  mimeType: string;
  version: number;
  isCurrent: boolean;
  status: string; // e.g. 'active'
  uploadedById: string;
  uploadedByName: string;
  uploadedAt: string;
  issueDate?: string;
  expiryDate?: string;
  ocrData: {
    fullName?: string;
    surname?: string;
    givenNames?: string;
    birthDate?: string;
    nationality?: string;
    sex?: string;
    passportNumber?: string;
    passportIssueDate?: string;
    passportExpiryDate?: string;
    alienRegistrationNumber?: string;
    visaType?: string;
    stayExpiryDate?: string;
    cardIssueDate?: string;
    mrzRaw?: string;
    rawText?: string;
    // For backwards compatibility:
    name?: string;
  } | null;
  ocrStatus: 'not_started' | 'pending' | 'processing' | 'completed' | 'failed' | 'needs_review' | null;
  ocrConfidence?: number | null;
  ocrFieldConfidence?: {
    [fieldName: string]: number;
  } | null;
  ocrProcessedAt?: string;
  ocrEngine?: string;
  ocrErrorCode?: string;
  documentExpiryDate: string | null;
  lastUsedTaskId: string | null;
  lastUsedAt: string | null;
}

export type WorkContactCategory = 'government' | 'immigration' | 'jobcenter';

export type ImmigrationOfficeType = '' | '청' | '사무소' | '출장소';

export interface WorkContactPhone {
  label: string;
  number: string;
}

export interface WorkContactJurisdiction {
  sido: string;
  sigungu?: string;
}

export interface WorkContact {
  id: string;
  category: WorkContactCategory;
  organizationName: string;
  department?: string;
  duties?: string;
  address?: string;
  memo?: string;
  phones: WorkContactPhone[];
  officeType?: ImmigrationOfficeType;
  jurisdictions?: WorkContactJurisdiction[];
  agencyCounterDays?: string;
  agencyCounterHours?: string;
  agencyCounterNote?: string;
  createdAt?: string;
  updatedAt?: string;
  createdById?: string;
  updatedById?: string;
}

export type EApplicationRuleResult = 'possible' | 'impossible';

export type EApplicationMethod = '' | 'e_only';

export type EApplicationDayOfWeekPolicy = '' | 'birth_year_5day';

export interface EApplicationRule {
  id: string;
  taskContent: string;
  currentVisaTypes: string[];
  targetVisaTypes: string[];
  result: EApplicationRuleResult;
  applicationMethod?: EApplicationMethod;
  dayOfWeekPolicy?: EApplicationDayOfWeekPolicy;
  createdAt?: string;
  updatedAt?: string;
  createdById?: string;
  updatedById?: string;
}

export interface EApplicationHolidayYearDoc {
  year: string;
  dates: string[];
  labels?: Record<string, string>;
  updatedAt?: string;
  updatedById?: string;
}
