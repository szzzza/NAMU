export type ExpensePayerType = 'COMPANY' | 'EMPLOYEE' | 'EXCLUDED';

export interface FinancialTransaction {
  id: string;
  type: 'income' | 'expense'; // 수입 | 지출
  category: string; // 수입 카테고리 (수임료, 자문료, 서류대행, 기타 등) or 지출 카테고리 (인지대/증지대, 번역비, 공과금, 임대료, 인건비, 사무용품비, 식대, 여비교통비, 통신비, 마케팅/홍보비, 기타 등)
  amount: number; // 금액
  date: string; // 거래일자 (YYYY-MM-DD)
  
  // 연동 정보 (선택)
  taskId?: string; // 업무 연동 ID
  taskSerialNumber?: string; // 업무 일련번호
  taskContent?: string; // 업무 내용
  customerId?: string; // 고객 연동 ID
  customerName?: string; // 고객/거래처명
  customerNameKor?: string; // 고객 한글명
  counterpartyName?: string; // 거래처 / 사용처 또는 입금자명 (업무 수임료 상세 연동)
  
  // 상세 정보
  paymentMethod: 'cash' | 'bank_transfer' | 'card' | 'other'; // 결제수단 (현금, 계좌이체, 카드, 기타)
  bankAccount?: string; // 계좌정보 / 결제정보
  expensePayerType?: ExpensePayerType; // 비용 부담 유형 (사무소 공용자금 | 사원 | 개인환급 제외)
  expensePayerId?: string | null; // 비용 부담 사원 고유 UID (expensePayerType === 'EMPLOYEE' 시)
  expensePayerName?: string | null; // 거래 당시 비용 부담 사원 성명 스냅샷
  memo?: string; // 비고/메모
  receiptUrl?: string; // 영수증/증빙 파일 URL
  receiptFileName?: string;
  
  // 수임료 연동 정보
  sourceType?: 'TASK' | 'JOB_SEEKER';
  sourceId?: string;
  sourceFeeId?: string;
  incomeType?: string;
  depositDate?: string;
  managementNo?: string;
  jobSeekerId?: string;
  isActive?: boolean;

  // 처리 상태
  status?: 'completed' | 'pending' | 'cancelled' | 'CANCELLED'; // 완료, 예정, 취소
  
  // 등록/수정자 정보
  createdById: string;
  createdByName: string;
  createdAt: string;
  updatedAt?: string;
  isDeleted?: boolean;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  isDefault?: boolean;
  order?: number;
}

export interface IncomeCategory {
  id: string;
  name: string;
  isDefault?: boolean;
  order?: number;
}

export interface FinancialReceivable {
  id: string;
  customerId?: string;
  customerName?: string;
  customerNameKor?: string;
  taskId?: string;
  jobSeekerId?: string;
  managementNo?: string;
  taskSerialNumber?: string;
  taskContent?: string;
  sourceType: 'TASK' | 'JOB_SEEKER';
  sourceId: string;
  sourceFeeId: string;
  itemName: string;
  amount: number;
  dueDate?: string;
  depositDate?: string;
  status: 'UNPAID' | 'PAID' | 'COMPLETED' | 'CANCELLED';
  createdAt: string;
  updatedAt: string;
  createdById?: string;
  createdByName?: string;
  isDeleted?: boolean;
  isActive?: boolean;
}

export type FinanceTab = 'income' | 'expense' | 'receivables' | 'settlement';

