import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

export function normalizeIncomeCategory(name: any): string {
  const s = String(name || '').trim();
  if (s.includes('착수금') || s.includes('계약금')) return '계약금';
  if (s.includes('잔금')) return '잔금';
  if (s === '업무 수임료 (완납)' || s === '구직자 수임료 (완납)') return '수임료 (완납)';
  if (s === '업무 수임료 (미수금)' || s === '구직자 수임료 (미수금)') return '수임료 (미수금)';
  if (s === '업무 수임료 (미수금 입금)' || s === '구직자 수임료 (미수금 입금)') return '수임료 (미수금 입금)';
  if (s === '업무 수임료 (분할입금)' || s === '구직자 수임료 (분할입금)') return '수임료 (분할입금)';
  return s;
}

export const DEFAULT_INCOME_CATEGORIES: string[] = [
  '계약금',
  '잔금',
  '수임료 (완납)',
  '서류 작성 대행료',
  '출입국 자문료',
  '번역/공증 수수료',
  '기타 수입'
];

export const DEFAULT_EXPENSE_CATEGORIES: string[] = [
  '환불/매출조정',
  '정산 지출 (협력사/타사)',
  '수수료 정산 지출',
  '인지대 / 증지대 (출입국)',
  '번역 및 공증비',
  '공과금 및 세금',
  '사무실 임대료 / 관리비',
  '인건비 / 급여',
  '여비교통비 (출장/외근)',
  '식대 및 복리후생',
  '통신비 및 인터넷',
  '사무용품 및 비품비',
  '마케팅 / 광고홍보비',
  '소프트웨어 / 시스템 이용료',
  '기타 경비'
];

export interface FinanceCategoriesConfig {
  incomeCategories: string[];
  expenseCategories: string[];
  updatedAt?: string;
  updatedBy?: string;
}

const LOCAL_STORAGE_KEY = 'namu_finance_custom_categories_v1';
const SETTING_DOC_PATH = ['settings', 'financeCategories'] as const;
export const FINANCE_CATEGORIES_UPDATED_EVENT = 'namu_finance_categories_updated';

// In-memory cache for fast synchronous access
let cachedConfig: FinanceCategoriesConfig = loadFromStorage();

function loadFromStorage(): FinanceCategoriesConfig {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.incomeCategories) && Array.isArray(parsed.expenseCategories)) {
        const expCats = parsed.expenseCategories.filter((c: any) => typeof c === 'string' && c.trim().length > 0);
        if (!expCats.includes('환불/매출조정')) {
          expCats.unshift('환불/매출조정');
        }
        return {
          incomeCategories: Array.from(new Set(
            parsed.incomeCategories
              .map((c: any) => normalizeIncomeCategory(c))
              .filter((c: any) => typeof c === 'string' && c.length > 0)
          )),
          expenseCategories: expCats,
          updatedAt: parsed.updatedAt,
          updatedBy: parsed.updatedBy
        };
      }
    }
  } catch (err) {
    console.warn('Failed to parse cached finance categories from localStorage:', err);
  }
  return {
    incomeCategories: [...DEFAULT_INCOME_CATEGORIES],
    expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES]
  };
}

function saveToStorage(config: FinanceCategoriesConfig) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config));
    cachedConfig = config;
    window.dispatchEvent(new CustomEvent(FINANCE_CATEGORIES_UPDATED_EVENT, { detail: config }));
  } catch (err) {
    console.warn('Failed to write finance categories to localStorage:', err);
  }
}

/**
 * Synchronously returns the latest cached categories (from in-memory or localStorage)
 */
export function getFinanceCategoriesSync(): FinanceCategoriesConfig {
  return cachedConfig;
}

/**
 * Asynchronously loads finance categories from Firestore (falling back to cache/defaults)
 */
export async function getFinanceCategories(): Promise<FinanceCategoriesConfig> {
  try {
    const docRef = doc(db, SETTING_DOC_PATH[0], SETTING_DOC_PATH[1]);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data();
      const income = Array.isArray(data.incomeCategories) && data.incomeCategories.length > 0
        ? Array.from(new Set(data.incomeCategories.map((c: any) => normalizeIncomeCategory(c)).filter(Boolean)))
        : [...DEFAULT_INCOME_CATEGORIES];
      const expense = Array.isArray(data.expenseCategories) && data.expenseCategories.length > 0
        ? data.expenseCategories.map((c: any) => String(c).trim()).filter(Boolean)
        : [...DEFAULT_EXPENSE_CATEGORIES];

      const config: FinanceCategoriesConfig = {
        incomeCategories: income,
        expenseCategories: expense,
        updatedAt: data.updatedAt || new Date().toISOString(),
        updatedBy: data.updatedBy || ''
      };

      saveToStorage(config);
      return config;
    }
  } catch (error) {
    console.error('Error fetching finance categories from Firestore:', error);
  }

  // Fallback to cached or defaults
  return cachedConfig;
}

/**
 * Saves modified categories to both Firestore and localStorage
 */
export async function saveFinanceCategories(params: {
  incomeCategories: string[];
  expenseCategories: string[];
  updatedBy?: string;
}): Promise<FinanceCategoriesConfig> {
  const cleanIncome = Array.from(new Set(params.incomeCategories.map(c => c.trim()).filter(Boolean)));
  const cleanExpense = Array.from(new Set(params.expenseCategories.map(c => c.trim()).filter(Boolean)));

  const finalIncome = cleanIncome.length > 0 ? cleanIncome : [...DEFAULT_INCOME_CATEGORIES];
  const finalExpense = cleanExpense.length > 0 ? cleanExpense : [...DEFAULT_EXPENSE_CATEGORIES];

  const config: FinanceCategoriesConfig = {
    incomeCategories: finalIncome,
    expenseCategories: finalExpense,
    updatedAt: new Date().toISOString(),
    updatedBy: params.updatedBy || 'admin'
  };

  // Immediate local update
  saveToStorage(config);

  // Firestore remote update
  try {
    const docRef = doc(db, SETTING_DOC_PATH[0], SETTING_DOC_PATH[1]);
    await setDoc(docRef, config, { merge: true });
  } catch (error) {
    console.error('Error saving finance categories to Firestore:', error);
    // Don't re-throw if offline, local storage will keep it
  }

  return config;
}

/**
 * Resets the categories back to the default predefined list
 */
export async function resetFinanceCategoriesToDefault(updatedBy?: string): Promise<FinanceCategoriesConfig> {
  return saveFinanceCategories({
    incomeCategories: [...DEFAULT_INCOME_CATEGORIES],
    expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
    updatedBy: updatedBy || 'admin'
  });
}

/**
 * Real-time listener for category changes across all clients
 */
export function subscribeFinanceCategories(
  callback: (config: FinanceCategoriesConfig) => void
): () => void {
  // Fire initial cached data immediately
  callback(cachedConfig);

  // 1. Listen for local window event
  const handleLocalEvent = (e: Event) => {
    const customEvent = e as CustomEvent<FinanceCategoriesConfig>;
    if (customEvent.detail) {
      callback(customEvent.detail);
    }
  };
  window.addEventListener(FINANCE_CATEGORIES_UPDATED_EVENT, handleLocalEvent);

  // 2. Listen to Firestore snapshot
  let unsubFirestore: (() => void) | null = null;
  try {
    const docRef = doc(db, SETTING_DOC_PATH[0], SETTING_DOC_PATH[1]);
    unsubFirestore = onSnapshot(docRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        const income = Array.isArray(data.incomeCategories) && data.incomeCategories.length > 0
          ? Array.from(new Set(data.incomeCategories.map((c: any) => normalizeIncomeCategory(c)).filter(Boolean)))
          : [...DEFAULT_INCOME_CATEGORIES];
        const expense = Array.isArray(data.expenseCategories) && data.expenseCategories.length > 0
          ? data.expenseCategories.map((c: any) => String(c).trim()).filter(Boolean)
          : [...DEFAULT_EXPENSE_CATEGORIES];

        const config: FinanceCategoriesConfig = {
          incomeCategories: income,
          expenseCategories: expense,
          updatedAt: data.updatedAt || new Date().toISOString(),
          updatedBy: data.updatedBy || ''
        };

        cachedConfig = config;
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config));
        callback(config);
      }
    }, (error) => {
      console.warn('Finance categories subscription error:', error);
    });
  } catch (err) {
    console.warn('Failed to attach Firestore snapshot listener for finance categories:', err);
  }

  return () => {
    window.removeEventListener(FINANCE_CATEGORIES_UPDATED_EVENT, handleLocalEvent);
    if (unsubFirestore) {
      unsubFirestore();
    }
  };
}
