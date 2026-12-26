import React, { useState, useEffect, useMemo } from 'react';
import { 
  Plus, 
  Minus,
  Search, 
  Filter, 
  Download, 
  Trash2, 
  Edit2, 
  Calendar, 
  CreditCard, 
  FileText, 
  TrendingUp, 
  TrendingDown, 
  AlertCircle, 
  CheckCircle2, 
  Briefcase, 
  Users, 
  ArrowUpRight, 
  ArrowDownRight, 
  ChevronDown, 
  ChevronUp, 
  PieChart as PieChartIcon, 
  DollarSign, 
  X, 
  Save, 
  RefreshCw,
  Wallet,
  Receipt,
  Building,
  Check,
  Coins,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileSpreadsheet,
  Loader2,
  UserCheck,
  RotateCcw,
  User,
  ShieldCheck
} from 'lucide-react';
import { FinanceDataAuditModal } from './FinanceDataAuditModal';
import { motion, AnimatePresence } from 'motion/react';
import { 
  collection, 
  onSnapshot, 
  addDoc, 
  updateDoc,
  setDoc,
  doc, 
  deleteDoc, 
  query, 
  where, 
  orderBy,
  getDocs
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useData } from '../contexts/DataContext';
import { UserProfile, Task, Customer } from '../types';
import { getTestAccountUids, isTestRecord, canSeeTestRecord } from '../utils/testAccount';
import { getTaskContentLabel } from '../utils/taskContentUtils';
import { FinancialTransaction, FinanceTab, ExpensePayerType } from '../types/finance';
import { ExpensePayerSelect } from './ExpensePayerSelect';
import { cn, formatCurrency, formatDate, formatKoreanMoneyUnit } from '../lib/utils';
import * as XLSX from 'xlsx';
import {
  exportSettlementToPdf,
  exportSettlementToExcel,
  buildFinanceExportSummary,
  buildEmployeeSettlementSummary
} from '../services/financeExportService';
import { calculateCanonicalFinanceSummary } from '../services/financeAccountingService';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip
} from 'recharts';
import {
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_EXPENSE_CATEGORIES,
  getFinanceCategoriesSync,
  subscribeFinanceCategories,
  normalizeIncomeCategory
} from '../services/financeCategoryService';
import {
  RolePermissionsMap,
  getAllowedFinanceTabs,
  can,
  getMenuScope,
} from '../utils/menuPermissionUtils';

export type { FinanceTab };

const formatLocalDate = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

interface FinanceManagementProps {
  profile: UserProfile;
  rolePermissionsMap?: RolePermissionsMap;
  activeSubTab?: FinanceTab;
  onNavigateSubTab?: (tab: FinanceTab) => void;
  onNavigateToTask?: (taskId: string) => void;
  companyName?: string;
}

export default function FinanceManagement({
  profile,
  rolePermissionsMap,
  activeSubTab = 'income',
  onNavigateSubTab,
  onNavigateToTask,
  companyName
}: FinanceManagementProps) {
  const { 
    tasks: contextTasks, 
    customers: contextCustomers, 
    jobSeekers: contextJobSeekers,
    users: contextUsers,
    allUsers,
    tasksIsFull,
    customersIsFull,
    jobSeekersIsFull,
    subscribeTasks,
    subscribeCustomers,
    subscribeJobSeekers
  } = useData();

  const testAccountUids = useMemo(() => getTestAccountUids(allUsers), [allUsers]);

  const allowedTabs = useMemo(
    () => getAllowedFinanceTabs(profile, rolePermissionsMap),
    [profile, rolePermissionsMap]
  );
  const hasFinanceAccess = allowedTabs.length > 0;
  const canAccessIncome = allowedTabs.includes('income');
  const canAccessExpense = allowedTabs.includes('expense');
  const canAccessReceivables = allowedTabs.includes('receivables');
  const canAccessSettlement = allowedTabs.includes('settlement');

  const canCreateIncome = can(profile, 'finance-income', 'create', { rolePermissionsMap });
  const canEditIncome = can(profile, 'finance-income', 'edit', { rolePermissionsMap });
  const canDeleteIncome = can(profile, 'finance-income', 'delete', { rolePermissionsMap });
  const canExportIncome = can(profile, 'finance-income', 'export', { rolePermissionsMap });

  const canCreateExpense = can(profile, 'finance-expense', 'create', { rolePermissionsMap });
  const canEditExpense = can(profile, 'finance-expense', 'edit', { rolePermissionsMap });
  const canDeleteExpense = can(profile, 'finance-expense', 'delete', { rolePermissionsMap });
  const canExportExpense = can(profile, 'finance-expense', 'export', { rolePermissionsMap });

  const canEditReceivables = can(profile, 'finance-receivable', 'edit', { rolePermissionsMap });
  const canExportReceivables = can(profile, 'finance-receivable', 'export', { rolePermissionsMap });

  const canExportSettlement = can(profile, 'finance-settlement', 'export', { rolePermissionsMap });
  const settlementScope = getMenuScope(profile, 'finance-settlement', { rolePermissionsMap });

  // State
  const [currentTab, setCurrentTab] = useState<FinanceTab>(() =>
    allowedTabs.includes(activeSubTab) ? activeSubTab : (allowedTabs[0] || activeSubTab)
  );
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);

  // Dynamic Income / Expense Categories
  const [incomeCategories, setIncomeCategories] = useState<string[]>(
    () => getFinanceCategoriesSync().incomeCategories || [...DEFAULT_INCOME_CATEGORIES]
  );
  const [expenseCategories, setExpenseCategories] = useState<string[]>(
    () => getFinanceCategoriesSync().expenseCategories || [...DEFAULT_EXPENSE_CATEGORIES]
  );

  useEffect(() => {
    const unsub = subscribeFinanceCategories((cfg) => {
      if (cfg.incomeCategories && cfg.incomeCategories.length > 0) {
        setIncomeCategories(cfg.incomeCategories);
      }
      if (cfg.expenseCategories && cfg.expenseCategories.length > 0) {
        setExpenseCategories(cfg.expenseCategories);
      }
    });
    return () => unsub();
  }, []);

  // Helper to resolve customer name with Korean name as default
  const getDisplayCustomerName = (tx: FinancialTransaction) => {
    if (tx.customerNameKor?.trim()) {
      return tx.customerNameKor.trim();
    }
    if (tx.taskId) {
      const linkedTask = tasks.find(t => t.id === tx.taskId);
      if (linkedTask?.customerNameKor?.trim()) {
        return linkedTask.customerNameKor.trim();
      }
    }
    if (tx.customerId) {
      const linkedCustomer = customers.find(c => c.id === tx.customerId);
      if (linkedCustomer?.nameKor?.trim()) {
        return linkedCustomer.nameKor.trim();
      }
    }
    if (tx.jobSeekerId) {
      const linkedSeeker = jobSeekers.find(s => s.id === tx.jobSeekerId);
      if (linkedSeeker?.nameKor?.trim()) {
        return linkedSeeker.nameKor.trim();
      }
    }
    if (tx.customerName) {
      const foundCust = customers.find(c => c.name === tx.customerName || c.nameKor === tx.customerName);
      if (foundCust?.nameKor?.trim()) {
        return foundCust.nameKor.trim();
      }
      const foundTask = tasks.find(t => t.customerName === tx.customerName && t.customerNameKor?.trim());
      if (foundTask?.customerNameKor?.trim()) {
        return foundTask.customerNameKor.trim();
      }
      const foundSeeker = jobSeekers.find(s => s.name === tx.customerName && s.nameKor?.trim());
      if (foundSeeker?.nameKor?.trim()) {
        return foundSeeker.nameKor.trim();
      }
      return tx.customerName;
    }
    return '-';
  };

  const getDisplayCounterpartyName = (tx: FinancialTransaction) => {
    if (tx.counterpartyName?.trim()) {
      return tx.counterpartyName.trim();
    }
    return getDisplayCustomerName(tx);
  };

  // 재무관리는 정확한 전체 업무 및 고객 데이터가 필요함
  useEffect(() => {
    if (!hasFinanceAccess) return;
    if (!tasksIsFull) {
      const unsubscribe = subscribeTasks();
      return () => {
        unsubscribe();
      };
    }
  }, [hasFinanceAccess, tasksIsFull, subscribeTasks]);

  useEffect(() => {
    if (!hasFinanceAccess) return;
    if (!customersIsFull) {
      const unsubscribe = subscribeCustomers();
      return () => {
        unsubscribe();
      };
    }
  }, [hasFinanceAccess, customersIsFull, subscribeCustomers]);

  // 미수금 탭 진입 시 구직자 미수금 계산을 위해 구직자 데이터 필요 시 구독
  useEffect(() => {
    if (!hasFinanceAccess || !canAccessReceivables) return;
    if (currentTab === 'receivables' && !jobSeekersIsFull) {
      const unsubscribe = subscribeJobSeekers();
      return () => {
        unsubscribe();
      };
    }
  }, [hasFinanceAccess, canAccessReceivables, currentTab, jobSeekersIsFull, subscribeJobSeekers]);

  // Derived tasks, customers, jobSeekers from DataContext
  const tasks = useMemo(() => contextTasks.filter(t => !t.isDeleted), [contextTasks]);
  const customers = useMemo(() => (contextCustomers as Customer[]).filter(c => !(c as any).isDeleted), [contextCustomers]);
  const jobSeekers = useMemo(() => (contextJobSeekers as any[]).filter(s => !s.isDeleted), [contextJobSeekers]);

  // Filter States
  const [settlementViewMode, setSettlementViewMode] = useState<'table' | 'chart'>('chart');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return formatLocalDate(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    return formatLocalDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  });
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('all');

  // Sort States for Income / Expense
  type SortField = 'date' | 'category' | 'customer' | 'amount';
  type SortDirection = 'asc' | 'desc';

  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  // Sort States for Receivables
  type RcvSortField = 'dueDate' | 'customerName' | 'amount' | 'feeLabel' | 'totalFee';
  type RcvSortDirection = 'asc' | 'desc';

  const [rcvSortField, setRcvSortField] = useState<RcvSortField>('dueDate');
  const [rcvSortDirection, setRcvSortDirection] = useState<RcvSortDirection>('desc');

  // Unified Settlement Itemized Details Filter & Sort
  const [unifiedTypes, setUnifiedTypes] = useState<('income' | 'expense' | 'receivable')[]>([
    'income',
    'expense',
    'receivable'
  ]);
  const [unifiedSortDirection, setUnifiedSortDirection] = useState<'desc' | 'asc'>('desc');
  const [unifiedSearchTerm, setUnifiedSearchTerm] = useState('');

  // Export State & Dropdown Ref
  const [isExporting, setIsExporting] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [includeEmployeeSettlement, setIncludeEmployeeSettlement] = useState(false);
  const [isEmployeeSettlementExpanded, setIsEmployeeSettlementExpanded] = useState(true);
  const exportMenuRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    if (exportMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [exportMenuOpen]);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<FinancialTransaction | null>(null);
  const [modalType, setModalType] = useState<'income' | 'expense'>('income');
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  // Customer search & selection state in modal
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null);
  const [isCustomerSearchFocused, setIsCustomerSearchFocused] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    type: 'income' as 'income' | 'expense',
    category: '',
    amount: 0,
    date: formatLocalDate(new Date()),
    paymentMethod: 'bank_transfer' as 'cash' | 'bank_transfer' | 'card' | 'other',
    bankAccount: '',
    expensePayerType: '' as ExpensePayerType | '',
    expensePayerId: '',
    expensePayerName: '',
    memo: '',
    taskId: '',
    taskSerialNumber: '',
    taskContent: '',
    customerId: '',
    customerName: '',
    customerNameKor: '',
    counterpartyName: '',
    status: 'completed' as 'completed' | 'pending' | 'cancelled' | 'CANCELLED'
  });

  // Candidate customers aggregation for transaction modal
  const customerListWithTasks = useMemo(() => {
    const map = new Map<string, {
      id: string;
      name: string;
      nameKor?: string;
      phone?: string;
      companyName?: string;
      nationality?: string;
      taskCount: number;
    }>();

    // 1. Add all registered customers from context
    customers.forEach(c => {
      const key = c.id || c.name;
      const cTasks = tasks.filter(t => t.customerId === c.id || t.customerName === c.name || (c.nameKor && (t.customerName === c.nameKor || t.customerNameKor === c.nameKor)));
      map.set(key, {
        id: c.id,
        name: c.name || '',
        nameKor: c.nameKor || '',
        phone: c.contact || (c as any).phone || '',
        companyName: c.workplace || (c as any).companyName || '',
        nationality: c.nationality || '',
        taskCount: cTasks.length
      });
    });

    // 2. Add customers who exist on tasks but might not be in customers collection
    tasks.forEach(t => {
      const custName = (t.customerNameKor && t.customerNameKor.trim()) ? t.customerNameKor.trim() : t.customerName;
      if (!custName) return;
      const existingKey = t.customerId || custName;
      if (!map.has(existingKey)) {
        const cTasks = tasks.filter(other => (t.customerId && other.customerId === t.customerId) || other.customerName === custName || (t.customerNameKor && other.customerNameKor === custName));
        map.set(existingKey, {
          id: t.customerId || `task-cust-${custName}`,
          name: t.customerName || custName,
          nameKor: t.customerNameKor || '',
          phone: '',
          companyName: '',
          nationality: '',
          taskCount: cTasks.length
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      if (b.taskCount !== a.taskCount) return b.taskCount - a.taskCount;
      const nameA = a.nameKor || a.name;
      const nameB = b.nameKor || b.name;
      return nameA.localeCompare(nameB, 'ko');
    });
  }, [customers, tasks]);

  // Filtered customer candidates by search term
  const filteredCustomerCandidates = useMemo(() => {
    if (!customerSearchTerm.trim()) {
      return customerListWithTasks.slice(0, 15);
    }
    const term = customerSearchTerm.toLowerCase().replace(/\s+/g, '');
    const cleanNumberTerm = customerSearchTerm.replace(/[^0-9]/g, '');
    return customerListWithTasks.filter(c => {
      const n = (c.name || '').toLowerCase().replace(/\s+/g, '');
      const nk = (c.nameKor || '').toLowerCase().replace(/\s+/g, '');
      const p = (c.phone || '').replace(/[^0-9]/g, '');
      const comp = (c.companyName || '').toLowerCase().replace(/\s+/g, '');
      return n.includes(term) || nk.includes(term) || comp.includes(term) || (cleanNumberTerm && p.includes(cleanNumberTerm));
    }).slice(0, 20);
  }, [customerListWithTasks, customerSearchTerm]);

  // Tasks belonging to the selected customer
  const customerTasks = useMemo(() => {
    if (!selectedCustomer) return [];
    return tasks.filter(t => {
      if (selectedCustomer.id && t.customerId === selectedCustomer.id) return true;
      if (selectedCustomer.name && t.customerName === selectedCustomer.name) return true;
      if (selectedCustomer.nameKor && (t.customerName === selectedCustomer.nameKor || t.customerNameKor === selectedCustomer.nameKor)) return true;
      return false;
    });
  }, [tasks, selectedCustomer]);

  // Keep parent subTab in sync and strictly enforce allowed sub-tabs
  useEffect(() => {
    if (!hasFinanceAccess) return;

    if (activeSubTab && allowedTabs.includes(activeSubTab)) {
      if (activeSubTab !== currentTab) {
        setCurrentTab(activeSubTab);
      }
      return;
    }

    if (!allowedTabs.includes(currentTab) && allowedTabs.length > 0) {
      const fallbackTab = allowedTabs[0];
      setCurrentTab(fallbackTab);
      if (onNavigateSubTab) {
        onNavigateSubTab(fallbackTab);
      }
    }
  }, [activeSubTab, allowedTabs, currentTab, hasFinanceAccess, onNavigateSubTab]);

  const handleTabChange = (tab: FinanceTab) => {
    if (!allowedTabs.includes(tab)) return;
    setCurrentTab(tab);
    if (onNavigateSubTab) {
      onNavigateSubTab(tab);
    }
  };

  // Firestore Subscriptions (현재 조회기간 startDate ~ endDate 범위로 제한된 트랜잭션 구독)
  useEffect(() => {
    if (!hasFinanceAccess) {
      setTransactions([]);
      setLoading(false);
      return;
    }
    if (!startDate || !endDate) return;

    const mapDocToTransaction = (docId: string, d: any): FinancialTransaction => {
      const isRefundTx =
        d.type === 'refund' ||
        d.incomeType === '환불/매출조정' ||
        d.expenseType === '환불/매출조정' ||
        d.category?.includes('환불') ||
        d.category?.includes('매출조정') ||
        d.memo?.includes('환불') ||
        d.memo?.includes('매출조정');

      const catStr = String(d.category || '').trim();
      const memoStr = String(d.memo || '').trim();
      const isExplicitIncome =
        d.incomeType === '수임료' ||
        catStr.includes('수임료') ||
        catStr.includes('계약금') ||
        catStr.includes('착수금') ||
        catStr.includes('잔금') ||
        catStr.includes('미수금');

      const isExpenseTx =
        d.type === 'expense' ||
        d.expenseType === '정산비용' ||
        (!isExplicitIncome && (
          catStr.includes('지출') ||
          catStr.includes('정산') ||
          catStr.includes('글로벌링크') ||
          memoStr.includes('지출') ||
          memoStr.includes('정산') ||
          memoStr.includes('글로벌링크')
        ));

      const finalType = isRefundTx ? 'expense' : (isExpenseTx ? 'expense' : (d.type || 'income'));
      const finalCategory = isRefundTx
        ? (d.category || '환불/매출조정')
        : isExpenseTx
        ? (d.category || '정산 지출')
        : normalizeIncomeCategory(d.category);
      return {
        id: docId,
        ...d,
        type: finalType,
        category: finalCategory,
        memo: d.memo ? String(d.memo)
          .replace(/\[(업무|구직자)?\s*(착수금|계약금)\]/g, '[계약금]')
          .replace(/\[(업무|구직자)?\s*잔금\]/g, '[잔금]')
          .replace(/(업무|구직자)\s*착수금/g, '계약금')
          .replace(/(업무|구직자)\s*계약금/g, '계약금')
          .replace(/(업무|구직자)\s*잔금/g, '잔금')
          : d.memo
      } as FinancialTransaction;
    };

    const qTx = query(
      collection(db, 'financial_transactions'),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
      orderBy('date', 'desc')
    );
    const unsubTx = onSnapshot(qTx, (snap) => {
      const items = snap.docs
        .map(docSnap => mapDocToTransaction(docSnap.id, docSnap.data()))
        .filter(item => !item.isDeleted);
      setTransactions(items);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching transactions:', err);
      handleFirestoreError(err, OperationType.LIST, 'financial_transactions');
      setLoading(false);
    });

    return () => {
      unsubTx();
    };
  }, [hasFinanceAccess, startDate, endDate]);

  // Quick Date Range Filter Presets (Uses full local month start to month end)
  const setDatePreset = (preset: 'thisMonth' | 'lastMonth' | 'thisQuarter' | 'thisYear' | 'all') => {
    const now = new Date();
    if (preset === 'thisMonth') {
      setStartDate(formatLocalDate(new Date(now.getFullYear(), now.getMonth(), 1)));
      setEndDate(formatLocalDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
    } else if (preset === 'lastMonth') {
      setStartDate(formatLocalDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setEndDate(formatLocalDate(new Date(now.getFullYear(), now.getMonth(), 0)));
    } else if (preset === 'thisQuarter') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      setStartDate(formatLocalDate(new Date(now.getFullYear(), qMonth, 1)));
      setEndDate(formatLocalDate(new Date(now.getFullYear(), qMonth + 3, 0)));
    } else if (preset === 'thisYear') {
      setStartDate(formatLocalDate(new Date(now.getFullYear(), 0, 1)));
      setEndDate(formatLocalDate(new Date(now.getFullYear(), 11, 31)));
    } else if (preset === 'all') {
      setStartDate('2020-01-01');
      setEndDate('2099-12-31');
    }
  };

  // Open modal for Create/Edit
  const handleOpenModal = (type: 'income' | 'expense', tx?: FinancialTransaction) => {
    if ((type === 'income' && !canAccessIncome) || (type === 'expense' && !canAccessExpense)) {
      return;
    }
    const isEdit = Boolean(tx);
    if (type === 'income') {
      if (isEdit ? !canEditIncome : !canCreateIncome) {
        alert(isEdit ? '수입 수정 권한이 없습니다.' : '수입 등록 권한이 없습니다.');
        return;
      }
    } else {
      if (isEdit ? !canEditExpense : !canCreateExpense) {
        alert(isEdit ? '지출 수정 권한이 없습니다.' : '지출 등록 권한이 없습니다.');
        return;
      }
    }
    setModalType(type);
    setIsCustomerSearchFocused(false);
    if (tx) {
      setEditingTransaction(tx);
      const normalizedCat = normalizeIncomeCategory(tx.category) || (type === 'income' ? incomeCategories[0] : expenseCategories[0]);
      setFormData({
        type: tx.type,
        category: normalizedCat,
        amount: tx.amount || 0,
        date: tx.date || formatLocalDate(new Date()),
        paymentMethod: tx.paymentMethod || 'bank_transfer',
        bankAccount: tx.bankAccount || '',
        expensePayerType: tx.expensePayerType || '',
        expensePayerId: tx.expensePayerId || '',
        expensePayerName: tx.expensePayerName || '',
        memo: tx.memo ? String(tx.memo)
          .replace(/\[(업무|구직자)?\s*(착수금|계약금)\]/g, '[계약금]')
          .replace(/\[(업무|구직자)?\s*잔금\]/g, '[잔금]')
          .replace(/(업무|구직자)\s*착수금/g, '계약금')
          .replace(/(업무|구직자)\s*계약금/g, '계약금')
          .replace(/(업무|구직자)\s*잔금/g, '잔금')
          : '',
        taskId: tx.taskId || '',
        taskSerialNumber: tx.taskSerialNumber || '',
        taskContent: tx.taskContent || '',
        customerId: tx.customerId || '',
        customerName: tx.customerName || '',
        customerNameKor: tx.customerNameKor || '',
        counterpartyName: tx.counterpartyName || '',
        status: tx.status || 'completed'
      });

      // Find matched customer
      let foundCust: any = null;
      if (tx.customerId) {
        foundCust = customers.find(c => c.id === tx.customerId);
      }
      if (!foundCust && tx.taskId) {
        const t = tasks.find(item => item.id === tx.taskId);
        if (t?.customerId) {
          foundCust = customers.find(c => c.id === t.customerId);
        }
        if (!foundCust && t) {
          foundCust = {
            id: t.customerId || `cust-${t.customerName}`,
            name: t.customerName || '',
            nameKor: t.customerNameKor || '',
            phone: '',
            companyName: '',
            taskCount: 1
          };
        }
      }
      if (!foundCust && (tx.customerName || tx.customerNameKor)) {
        foundCust = customers.find(c => c.name === tx.customerName || c.nameKor === tx.customerName || (tx.customerNameKor && (c.nameKor === tx.customerNameKor || c.name === tx.customerNameKor)));
        if (!foundCust) {
          foundCust = {
            id: tx.customerId || `cust-${tx.customerName}`,
            name: tx.customerName || '',
            nameKor: tx.customerNameKor || '',
            phone: '',
            companyName: '',
            taskCount: 1
          };
        }
      }
      setSelectedCustomer(foundCust || null);
      setCustomerSearchTerm(foundCust?.nameKor || foundCust?.name || tx.customerName || '');
    } else {
      setEditingTransaction(null);
      setSelectedCustomer(null);
      setCustomerSearchTerm('');
      setFormData({
        type,
        category: type === 'income' ? incomeCategories[0] : expenseCategories[0],
        amount: 0,
        date: formatLocalDate(new Date()),
        paymentMethod: 'bank_transfer',
        bankAccount: '',
        expensePayerType: '',
        expensePayerId: '',
        expensePayerName: '',
        memo: '',
        taskId: '',
        taskSerialNumber: '',
        taskContent: '',
        customerId: '',
        customerName: '',
        customerNameKor: '',
        counterpartyName: '',
        status: 'completed'
      });
    }
    setIsModalOpen(true);
  };

  // Handle Save
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const isIncome = formData.type === 'income';
    const isEdit = Boolean(editingTransaction);
    if (isIncome ? (isEdit ? !canEditIncome : !canCreateIncome) : (isEdit ? !canEditExpense : !canCreateExpense)) {
      alert('저장 권한이 없습니다.');
      return;
    }
    if (!formData.amount || formData.amount <= 0) {
      alert('금액을 올바르게 입력해주세요.');
      return;
    }

    // 신규 지출 등록 시 비용 부담자 선택 필수 (특정 사원 자동 기본값 금지)
    if (formData.type === 'expense' && !editingTransaction && !formData.expensePayerType) {
      alert('비용 부담자를 선택해주세요.');
      return;
    }
    if (
      formData.type === 'expense' &&
      formData.expensePayerType === 'EMPLOYEE' &&
      !formData.expensePayerId
    ) {
      alert('비용 부담 사원을 선택해주세요.');
      return;
    }

    try {
      const payload: any = {
        type: formData.type,
        category: formData.category,
        amount: Number(formData.amount),
        date: formData.date,
        paymentMethod: formData.paymentMethod,
        bankAccount: formData.bankAccount,
        memo: formData.memo,
        status: formData.status,
        taskId: formData.taskId || null,
        taskSerialNumber: formData.taskSerialNumber || null,
        taskContent: formData.taskContent || null,
        customerId: formData.customerId || null,
        customerName: formData.customerName || null,
        customerNameKor: formData.customerNameKor || null,
        counterpartyName: formData.counterpartyName?.trim() || '',
        updatedAt: new Date().toISOString()
      };

      if (formData.type === 'expense' && formData.expensePayerType) {
        payload.expensePayerType = formData.expensePayerType;
        if (formData.expensePayerType === 'EMPLOYEE') {
          payload.expensePayerId = formData.expensePayerId || null;
          payload.expensePayerName = formData.expensePayerName || null;
        } else {
          payload.expensePayerId = null;
          payload.expensePayerName = null;
        }
      }

      if (editingTransaction) {
        if (editingTransaction.id.startsWith('virtual_')) {
          payload.sourceFeeId = (editingTransaction as any).sourceFeeId || editingTransaction.id;
          payload.createdById = profile.uid;
          payload.createdByName = profile.displayName || '관리자';
          payload.createdAt = new Date().toISOString();
          payload.isDeleted = false;
          await setDoc(doc(db, 'financial_transactions', editingTransaction.id), payload, { merge: true });
        } else {
          await updateDoc(doc(db, 'financial_transactions', editingTransaction.id), payload);
        }
      } else {
        payload.createdById = profile.uid;
        payload.createdByName = profile.displayName || '관리자';
        payload.createdAt = new Date().toISOString();
        payload.isDeleted = false;
        await addDoc(collection(db, 'financial_transactions'), payload);
      }

      setIsModalOpen(false);
    } catch (err) {
      console.error('Save transaction error:', err);
      alert('저장 중 오류가 발생했습니다.');
    }
  };

  // Handle Delete
  const handleDelete = async () => {
    if (!deleteTargetId) return;
    const targetTxForPerm = allCombinedTransactions.find(t => t.id === deleteTargetId);
    const isIncomeDel = targetTxForPerm ? targetTxForPerm.type === 'income' : currentTab === 'income';
    if (isIncomeDel ? !canDeleteIncome : !canDeleteExpense) {
      alert('삭제 권한이 없습니다.');
      setIsDeleteConfirmOpen(false);
      setDeleteTargetId(null);
      return;
    }
    try {
      if (deleteTargetId.startsWith('virtual_')) {
        const targetTx = allCombinedTransactions.find(t => t.id === deleteTargetId);
        const sourceFeeId = (targetTx as any)?.sourceFeeId;
        const targetAmount = targetTx?.amount;
        const targetLabel = targetTx?.category;
        const targetCustomer = targetTx?.customerName;

        // 1. Mark transaction as deleted in financial_transactions collection using setDoc
        await setDoc(doc(db, 'financial_transactions', deleteTargetId), {
          type: targetTx?.type || 'expense',
          category: targetTx?.category || '지출',
          amount: targetTx?.amount || 0,
          date: targetTx?.date || formatLocalDate(new Date()),
          sourceFeeId: sourceFeeId || deleteTargetId,
          taskId: targetTx?.taskId || null,
          jobSeekerId: (targetTx as any)?.jobSeekerId || null,
          isDeleted: true,
          status: 'CANCELLED',
          updatedAt: new Date().toISOString(),
          createdById: profile.uid,
          createdByName: profile.displayName || '관리자',
          createdAt: new Date().toISOString()
        }, { merge: true });

        // Helper to check if a fee item matches
        const isMatchingFee = (f: any) => {
          if (sourceFeeId && f.id === sourceFeeId) return true;
          if (targetAmount && Number(f.amount) === targetAmount && (f.label === targetLabel || (targetLabel?.includes(f.label || '')))) return true;
          return false;
        };

        // 2. Remove matching fee item from Tasks
        const matchingTasks = tasks.filter(t => 
          (targetTx?.taskId && t.id === targetTx.taskId) || 
          (targetCustomer && (t.customerName === targetCustomer || t.customerNameKor === targetCustomer))
        );
        for (const taskObj of matchingTasks) {
          if (Array.isArray(taskObj.itemizedFees)) {
            const hasFee = taskObj.itemizedFees.some(isMatchingFee);
            if (hasFee) {
              const updatedFees = taskObj.itemizedFees.filter(f => !isMatchingFee(f));
              await updateDoc(doc(db, 'tasks', taskObj.id), {
                itemizedFees: updatedFees,
                updatedAt: new Date().toISOString()
              });
            }
          }
        }

        // 3. Remove matching fee item from JobSeekers
        const matchingSeekers = jobSeekers.filter(s => 
          ((targetTx as any)?.jobSeekerId && s.id === (targetTx as any).jobSeekerId) || 
          (targetCustomer && (s.name === targetCustomer || s.nameKor === targetCustomer || s.customerName === targetCustomer))
        );
        for (const seekerObj of matchingSeekers) {
          if (Array.isArray(seekerObj.itemizedFees)) {
            const hasFee = seekerObj.itemizedFees.some(isMatchingFee);
            if (hasFee) {
              const updatedFees = seekerObj.itemizedFees.filter(f => !isMatchingFee(f));
              await updateDoc(doc(db, 'jobSeekers', seekerObj.id), {
                itemizedFees: updatedFees,
                updatedAt: new Date().toISOString()
              });
            }
          }
        }
      } else {
        await updateDoc(doc(db, 'financial_transactions', deleteTargetId), {
          isDeleted: true,
          status: 'CANCELLED',
          updatedAt: new Date().toISOString()
        });
      }
      setIsDeleteConfirmOpen(false);
      setDeleteTargetId(null);
    } catch (err) {
      console.error('Delete transaction error:', err);
      alert('삭제 중 오류가 발생했습니다.');
    }
  };

  // Select Customer in modal
  const handleSelectCustomer = (customer: any) => {
    setSelectedCustomer(customer);
    const preferredName = (customer.nameKor && customer.nameKor.trim()) ? customer.nameKor.trim() : (customer.name || '');
    setCustomerSearchTerm(preferredName);
    
    // Check if customer has tasks
    const matchedTasks = tasks.filter(t => 
      (customer.id && t.customerId === customer.id) || 
      (customer.name && t.customerName === customer.name) || 
      (customer.nameKor && (t.customerName === customer.nameKor || t.customerNameKor === customer.nameKor))
    );

    if (matchedTasks.length === 1) {
      const singleTask = matchedTasks[0];
      setFormData(prev => ({
        ...prev,
        customerId: customer.id || singleTask.customerId || '',
        customerName: preferredName,
        customerNameKor: customer.nameKor || singleTask.customerNameKor || '',
        taskId: singleTask.id,
        taskSerialNumber: singleTask.serialNumber || '',
        taskContent: getTaskContentLabel(singleTask.taskContent, singleTask.customTaskContent),
        amount: prev.amount === 0 ? (singleTask.balance || singleTask.totalFee || 0) : prev.amount
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        customerId: customer.id || '',
        customerName: preferredName,
        customerNameKor: customer.nameKor || '',
        taskId: '',
        taskSerialNumber: '',
        taskContent: ''
      }));
    }
  };

  // When a task is selected in modal, auto-fill customer info
  const handleSelectTask = (taskId: string) => {
    if (!taskId) {
      setFormData(prev => ({
        ...prev,
        taskId: '',
        taskSerialNumber: '',
        taskContent: ''
      }));
      return;
    }
    const found = tasks.find(t => t.id === taskId);
    if (found) {
      const preferredName = (found.customerNameKor && found.customerNameKor.trim())
        ? found.customerNameKor.trim()
        : (found.customerName || '');

      if (!selectedCustomer) {
        let cust: any = customers.find(c => c.id === found.customerId || c.name === found.customerName || (found.customerNameKor && c.nameKor === found.customerNameKor));
        if (!cust) {
          cust = {
            id: found.customerId || `cust-${found.customerName}`,
            name: found.customerName || '',
            nameKor: found.customerNameKor || '',
            phone: '',
            companyName: '',
            taskCount: 1
          };
        }
        setSelectedCustomer(cust);
        setCustomerSearchTerm(preferredName);
      }

      setFormData(prev => ({
        ...prev,
        taskId: found.id,
        taskSerialNumber: found.serialNumber || '',
        taskContent: getTaskContentLabel(found.taskContent, found.customTaskContent),
        customerId: found.customerId || prev.customerId || '',
        customerName: preferredName,
        customerNameKor: found.customerNameKor || prev.customerNameKor || '',
        amount: prev.amount === 0 ? (found.balance || found.totalFee || 0) : prev.amount
      }));
    }
  };

  // Clear customer and task linkage
  const handleClearLinkage = () => {
    setSelectedCustomer(null);
    setCustomerSearchTerm('');
    setFormData(prev => ({
      ...prev,
      taskId: '',
      taskSerialNumber: '',
      taskContent: '',
      customerId: '',
      customerName: '',
      customerNameKor: ''
    }));
  };

  // Shared mapper for combining Firestore transactions with un-synced itemized fees from Tasks and Job Seekers
  const combineWithVirtualFees = (baseTransactions: FinancialTransaction[]): FinancialTransaction[] => {
    const result: FinancialTransaction[] = [...baseTransactions];
    const existingSourceFeeIds = new Set<string>();
    const existingFeeSignatures = new Set<string>(); // customerName + date + amount + category

    baseTransactions.forEach(tx => {
      const sId = (tx as any).sourceFeeId;
      if (sId) {
        existingSourceFeeIds.add(sId);
      }
      if (tx.customerName && tx.date && tx.amount) {
        const sig = `${tx.customerName.trim()}_${tx.date}_${tx.amount}_${(tx.category || '').trim()}`;
        existingFeeSignatures.add(sig);
      }
    });

    const normalizeDateStr = (dStr?: string): string => {
      if (!dStr) return '';
      return String(dStr).trim().replace(/\./g, '-');
    };

    // 1. Tasks itemized fees
    tasks.forEach(t => {
      if (Array.isArray(t.itemizedFees)) {
        t.itemizedFees.forEach((it: any, idx: number) => {
          const feeId = it.id || `task_${t.id}_item_${idx}`;
          if (existingSourceFeeIds.has(feeId)) return;

          const dateStr = normalizeDateStr(it.date || it.depositDate || it.dueDate || t.contractDate || t.receptionDate);
          if (!dateStr) return;

          const labelStr = String(it.label || '').trim();
          const labelUpper = labelStr.toUpperCase();
          const typeUpper = String(it.feeType || '').toUpperCase();

          const isExp =
            it.isExpense === true ||
            typeUpper === 'EXPENSE' ||
            labelUpper.includes('지출') ||
            labelUpper.includes('정산') ||
            labelUpper.includes('글로벌링크');

          const isRef =
            it.isRefund === true ||
            labelUpper.includes('환불') ||
            labelUpper.includes('매출조정');

          const isRec =
            typeUpper === 'RECEIVABLE' ||
            it.isReceivable === true ||
            labelUpper.includes('미수금');

          if (isRec) return; // Handled separately in Receivables tab

          const custName = (t.customerNameKor && t.customerNameKor.trim()) ? t.customerNameKor.trim() : (t.customerName || '');
          const amt = Number(it.amount) || 0;
          const category = isRef ? '환불/매출조정' : (isExp ? (it.label || '정산 지출') : normalizeIncomeCategory(it.label));
          const sig = `${custName}_${dateStr}_${amt}_${category}`;

          if (existingFeeSignatures.has(sig)) return;

          existingSourceFeeIds.add(feeId);
          if (it.id) existingSourceFeeIds.add(it.id);
          existingFeeSignatures.add(sig);

          const virtualTx: FinancialTransaction = {
            id: `virtual_task_${t.id}_${feeId}`,
            type: (isExp || isRef) ? 'expense' : 'income',
            category,
            amount: amt,
            date: dateStr,
            paymentMethod: (it.paymentMethod as any) || 'bank_transfer',
            memo: `[${t.serialNumber || '업무'}] ${it.label || ''} ${it.memo || ''}`.trim(),
            status: 'completed',
            taskId: t.id,
            jobSeekerId: t.jobSeekerId || null,
            taskSerialNumber: t.serialNumber || '',
            taskContent: getTaskContentLabel(t.taskContent, t.customTaskContent),
            customerId: t.customerId || '',
            customerName: custName,
            customerNameKor: t.customerNameKor || '',
            counterpartyName: (it.counterparty || '').trim(),
            bankAccount: (it.bankAccount || it.payer || '').trim(),
            expensePayerType: it.expensePayerType || undefined,
            expensePayerId: it.expensePayerId || undefined,
            expensePayerName: it.expensePayerName || undefined,
            sourceFeeId: feeId,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            createdById: (t as any).createdById || t.assignedStaffId || '',
            createdByName: (t as any).createdByName || t.assignedStaffName || '시스템',
            assignedStaffId: t.assignedStaffId || ''
          } as any;

          result.push(virtualTx);
        });
      }
    });

    // 2. Job Seekers itemized fees
    jobSeekers.forEach(s => {
      if (Array.isArray(s.itemizedFees)) {
        s.itemizedFees.forEach((it: any, idx: number) => {
          const feeId = it.id || `seeker_${s.id}_item_${idx}`;
          if (existingSourceFeeIds.has(feeId)) return;

          const dateStr = normalizeDateStr(it.date || it.depositDate || it.dueDate || s.registrationDate);
          if (!dateStr) return;

          const labelStr = String(it.label || '').trim();
          const labelUpper = labelStr.toUpperCase();
          const typeUpper = String(it.feeType || '').toUpperCase();

          const isExp =
            it.isExpense === true ||
            typeUpper === 'EXPENSE' ||
            labelUpper.includes('지출') ||
            labelUpper.includes('정산') ||
            labelUpper.includes('글로벌링크');

          const isRef =
            it.isRefund === true ||
            labelUpper.includes('환불') ||
            labelUpper.includes('매출조정');

          const isRec =
            typeUpper === 'RECEIVABLE' ||
            it.isReceivable === true ||
            labelUpper.includes('미수금');

          if (isRec) return;

          const seekerName = (s.nameKor && s.nameKor.trim()) ? s.nameKor.trim() : (s.name || s.customerName || '');
          const amt = Number(it.amount) || 0;
          const category = isRef ? '환불/매출조정' : (isExp ? (it.label || '정산 지출') : normalizeIncomeCategory(it.label));
          const sig = `${seekerName}_${dateStr}_${amt}_${category}`;

          if (existingFeeSignatures.has(sig)) return;

          existingSourceFeeIds.add(feeId);
          if (it.id) existingSourceFeeIds.add(it.id);
          existingFeeSignatures.add(sig);

          const virtualTx: FinancialTransaction = {
            id: `virtual_seeker_${s.id}_${feeId}`,
            type: (isExp || isRef) ? 'expense' : 'income',
            category,
            amount: amt,
            date: dateStr,
            paymentMethod: (it.paymentMethod as any) || 'bank_transfer',
            memo: `[구직자 ${s.serialNumber || ''}] ${it.label || ''} ${it.memo || ''}`.trim(),
            status: 'completed',
            jobSeekerId: s.id,
            taskId: s.taskId || null,
            customerId: s.customerId || '',
            customerName: seekerName,
            customerNameKor: s.nameKor || '',
            counterpartyName: (it.counterparty || '').trim(),
            bankAccount: (it.bankAccount || it.payer || '').trim(),
            expensePayerType: it.expensePayerType || undefined,
            expensePayerId: it.expensePayerId || undefined,
            expensePayerName: it.expensePayerName || undefined,
            sourceFeeId: feeId,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            createdById: (s as any).createdById || (s as any).assignedStaffId || '',
            createdByName: (s as any).createdByName || (s as any).assignedStaffName || '시스템',
            assignedStaffId: (s as any).assignedStaffId || ''
          } as any;

          result.push(virtualTx);
        });
      }
    });

    return result;
  };

  // Combine Firestore transactions with un-synced itemized fees from Tasks and Job Seekers
  const allCombinedTransactions = useMemo(
    () => combineWithVirtualFees(transactions),
    [transactions, tasks, jobSeekers]
  );

  const nonTestCombinedTransactions = useMemo(
    () => allCombinedTransactions.filter(tx => !isTestRecord(tx as any, testAccountUids)),
    [allCombinedTransactions, testAccountUids]
  );

  const nonTestTasks = useMemo(
    () => tasks.filter(t => !isTestRecord(t as any, testAccountUids)),
    [tasks, testAccountUids]
  );

  const nonTestJobSeekers = useMemo(
    () => jobSeekers.filter(s => !isTestRecord(s as any, testAccountUids)),
    [jobSeekers, testAccountUids]
  );

  const filteredTransactions = useMemo(() => {
    return allCombinedTransactions.filter(t => {
      if (!canSeeTestRecord(t as any, testAccountUids, profile)) {
        return false;
      }
      const status = (t.status as string) || '';
      if (
        t.isDeleted ||
        status === 'CANCELLED' ||
        status === 'cancelled' ||
        status === '취소' ||
        status === 'CANCEL' ||
        (t as any).isActive === false
      ) {
        return false;
      }

      const isRef =
        (t as any).type === 'refund' ||
        (t as any).incomeType === '환불/매출조정' ||
        (t as any).expenseType === '환불/매출조정' ||
        t.category?.includes('환불') ||
        t.category?.includes('매출조정') ||
        t.memo?.includes('환불') ||
        t.memo?.includes('매출조정');

      // Tab matching
      if (currentTab === 'income') {
        if (t.type !== 'income' || isRef) return false;
      }
      if (currentTab === 'expense') {
        if (t.type !== 'expense' && !isRef) return false;
      }
      
      // Date range
      const txDate = t.date || (t as any).depositDate || '';
      if (startDate && txDate < startDate) return false;
      if (endDate && txDate > endDate) return false;

      // Category filter
      if (selectedCategory !== 'all') {
        if (selectedCategory === '환불/매출조정') {
          if (!isRef && t.category !== '환불/매출조정') return false;
        } else if (t.category !== selectedCategory) {
          return false;
        }
      }

      // Payment method
      if (selectedPaymentMethod !== 'all' && t.paymentMethod !== selectedPaymentMethod) return false;

      // Search term
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase().trim();
        const displayName = getDisplayCounterpartyName(t).toLowerCase();
        const matchName =
          (t.counterpartyName || '').toLowerCase().includes(query) ||
          (t.customerName || '').toLowerCase().includes(query) ||
          displayName.includes(query);
        const matchContent = (t.taskContent || '').toLowerCase().includes(query);
        const matchMemo = (t.memo || '').toLowerCase().includes(query);
        const matchCat = (t.category || '').toLowerCase().includes(query);
        const matchSerial = (t.taskSerialNumber || '').toLowerCase().includes(query);
        if (!matchName && !matchContent && !matchMemo && !matchCat && !matchSerial) {
          return false;
        }
      }

      return true;
    });
  }, [allCombinedTransactions, testAccountUids, profile, currentTab, startDate, endDate, selectedCategory, selectedPaymentMethod, searchTerm]);

  // Sorted Filtered Transactions (Income / Expense)
  const sortedFilteredTransactions = useMemo(() => {
    return [...filteredTransactions].sort((a, b) => {
      let comparison = 0;
      if (sortField === 'date') {
        comparison = (a.date || '').localeCompare(b.date || '');
      } else if (sortField === 'category') {
        comparison = (a.category || '').localeCompare(b.category || '', 'ko');
      } else if (sortField === 'customer') {
        const nameA = (getDisplayCounterpartyName(a) || a.customerName || '').toLowerCase();
        const nameB = (getDisplayCounterpartyName(b) || b.customerName || '').toLowerCase();
        comparison = nameA.localeCompare(nameB, 'ko');
      } else if (sortField === 'amount') {
        comparison = (a.amount || 0) - (b.amount || 0);
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [filteredTransactions, sortField, sortDirection]);

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'date' || field === 'amount' ? 'desc' : 'asc');
    }
  };

  // Helper to determine if an itemizedFee item is a user-added receivable item
  const isReceivableFeeItem = (it: any) => {
    if (!it) return false;
    if (it.feeType === 'RECEIVABLE' || it.isReceivable === true) return true;
    if (typeof it.label === 'string' && it.label.trim().includes('미수금')) return true;
    return false;
  };

  // Helper to check if a receivable fee item is unpaid
  const isFeeItemUnpaid = (it: any) => {
    if (!it) return false;
    if (it.isPaid === true) return false;
    return (Number(it.amount) || 0) > 0;
  };

  // Receivables (미수금 목록) Calculation: Only user-added receivable items from Tasks and Job Seekers
  const receivablesData = useMemo(() => {
    const list: Array<{
      id: string;
      sourceType: 'task' | 'job_seeker';
      sourceId: string;
      serialNumber: string;
      managementNo: string;
      customerName: string;
      taskContent: string;
      feeLabel: string;
      amount: number;
      totalFee: number;
      paidFee: number;
      dueDate: string;
      unpaidStatus: string;
      contractDate: string;
      staffName: string;
      feeItem: any;
      task?: Task;
      seeker?: any;
      isTest?: boolean;
    }> = [];
    const processedFeeIds = new Set<string>();

    // 1. Collect from Tasks
    tasks.forEach(t => {
      if (!canSeeTestRecord(t as any, testAccountUids, profile)) return;
      const isTest = isTestRecord(t as any, testAccountUids);
      if (Array.isArray(t.itemizedFees)) {
        t.itemizedFees.forEach((it: any, idx: number) => {
          if (isReceivableFeeItem(it) && isFeeItemUnpaid(it)) {
            const feeId = it.id || `task_${t.id}_item_${idx}`;
            processedFeeIds.add(feeId);

            const downPaid = (t.isDownPaymentPaid || t.downPaymentDate) ? (t.downPayment || 0) : 0;
            const balPaid = (t.isBalancePaid || t.balanceDate) ? (t.balance || 0) : 0;
            const otherPaid = t.itemizedFees
              ?.filter((other: any) => other.id !== it.id && (other.isPaid || other.date))
              .reduce((s: number, other: any) => s + (Number(other.amount) || 0), 0) || 0;
            const paid = downPaid + balPaid + otherPaid;

            list.push({
              id: feeId,
              sourceType: 'task',
              sourceId: t.id,
              serialNumber: t.serialNumber || '',
              managementNo: t.managementNo || '',
              customerName: (t.customerNameKor && t.customerNameKor.trim()) ? t.customerNameKor.trim() : (t.customerName || '고객 미상'),
              taskContent: getTaskContentLabel(t.taskContent, t.customTaskContent) || t.type || '업무',
              feeLabel: it.label || '미수금',
              amount: Number(it.amount) || 0,
              totalFee: t.totalFee || 0,
              paidFee: paid,
              dueDate: it.dueDate || it.date || '',
              unpaidStatus: '미수금',
              contractDate: t.contractDate || t.receptionDate || '',
              staffName: t.assignedStaffName || '미지정',
              feeItem: it,
              task: t,
              isTest
            });
          }
        });
      }
    });

    // 2. Collect from Foreign Job Seekers
    jobSeekers.forEach(s => {
      if (!canSeeTestRecord(s as any, testAccountUids, profile)) return;
      const isTest = isTestRecord(s as any, testAccountUids);
      if (Array.isArray(s.itemizedFees)) {
        s.itemizedFees.forEach((it: any, idx: number) => {
          const feeId = it.id || `seeker_${s.id}_item_${idx}`;
          if (processedFeeIds.has(feeId)) return; // Prevent duplicate if already collected from task

          if (isReceivableFeeItem(it) && isFeeItemUnpaid(it)) {
            processedFeeIds.add(feeId);

            const downPaid = (s.isDownPaymentPaid || s.downPaymentDate) ? (s.downPayment || 0) : 0;
            const balPaid = (s.isBalancePaid || s.balanceDate) ? (s.balance || 0) : 0;
            const otherPaid = s.itemizedFees
              ?.filter((other: any) => other.id !== it.id && (other.isPaid || other.date))
              .reduce((sum: number, other: any) => sum + (Number(other.amount) || 0), 0) || 0;
            const paid = downPaid + balPaid + otherPaid;

            list.push({
              id: feeId,
              sourceType: 'job_seeker',
              sourceId: s.id,
              serialNumber: s.serialNumber || '',
              managementNo: s.managementNo || '',
              customerName: (s.nameKor && s.nameKor.trim()) ? s.nameKor.trim() : (s.name || s.customerName || '구직자'),
              taskContent: s.desiredJob1 || s.desiredJob2 || '구직자 등록 관리',
              feeLabel: it.label || '미수금',
              amount: Number(it.amount) || 0,
              totalFee: s.totalFee || 0,
              paidFee: paid,
              dueDate: it.dueDate || it.date || '',
              unpaidStatus: '미수금',
              contractDate: s.registrationDate || s.contractDate || '',
              staffName: s.assignedStaffName || s.assignedStaff || '미지정',
              feeItem: it,
              seeker: s,
              isTest
            });
          }
        });
      }
    });

    return list.filter(item => {
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const matchName = (item.customerName || '').toLowerCase().includes(q);
        const matchContent = (item.taskContent || '').toLowerCase().includes(q);
        const matchSerial = (item.serialNumber || '').toLowerCase().includes(q);
        const matchMgmt = (item.managementNo || '').toLowerCase().includes(q);
        const matchLabel = (item.feeLabel || '').toLowerCase().includes(q);
        const matchStaff = (item.staffName || '').toLowerCase().includes(q);
        if (!matchName && !matchContent && !matchSerial && !matchMgmt && !matchLabel && !matchStaff) {
          return false;
        }
      }
      return true;
    });
  }, [tasks, jobSeekers, testAccountUids, profile, searchTerm]);

  // Sorted Receivables
  const sortedReceivablesData = useMemo(() => {
    return [...receivablesData].sort((a, b) => {
      let comparison = 0;
      if (rcvSortField === 'dueDate') {
        comparison = (a.dueDate || a.contractDate || '').localeCompare(b.dueDate || b.contractDate || '');
      } else if (rcvSortField === 'customerName') {
        comparison = (a.customerName || '').localeCompare(b.customerName || '', 'ko');
      } else if (rcvSortField === 'amount') {
        comparison = (a.amount || 0) - (b.amount || 0);
      } else if (rcvSortField === 'feeLabel') {
        comparison = (a.feeLabel || '').localeCompare(b.feeLabel || '', 'ko');
      } else if (rcvSortField === 'totalFee') {
        comparison = (a.totalFee || 0) - (b.totalFee || 0);
      }
      return rcvSortDirection === 'asc' ? comparison : -comparison;
    });
  }, [receivablesData, rcvSortField, rcvSortDirection]);

  const handleToggleRcvSort = (field: RcvSortField) => {
    if (rcvSortField === field) {
      setRcvSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setRcvSortField(field);
      setRcvSortDirection(field === 'amount' || field === 'totalFee' ? 'desc' : 'asc');
    }
  };

  // Settlement (정산현황) Calculation (excludes test account records)
  const settlementStats = useMemo(() => {
    // Canonical summary for selected date range
    const canonicalSummary = calculateCanonicalFinanceSummary(nonTestCombinedTransactions, { startDate, endDate });
    const inRangeIncome = canonicalSummary.totalIncome;
    const inRangeExpense = canonicalSummary.totalExpense;
    const netProfit = canonicalSummary.netProfit;
    const profitMargin = canonicalSummary.profitMargin;

    // Total Uncollected Receivables overall (Only sum user-added receivable fee items from Tasks and Job Seekers)
    const processedFeeIds = new Set<string>();
    let totalReceivables = 0;

    nonTestTasks.forEach(t => {
      if (Array.isArray(t.itemizedFees)) {
        t.itemizedFees.forEach((it: any, idx: number) => {
          if (isReceivableFeeItem(it) && isFeeItemUnpaid(it)) {
            const feeId = it.id || `task_${t.id}_item_${idx}`;
            if (!processedFeeIds.has(feeId)) {
              processedFeeIds.add(feeId);
              totalReceivables += (Number(it.amount) || 0);
            }
          }
        });
      }
    });

    nonTestJobSeekers.forEach(s => {
      if (Array.isArray(s.itemizedFees)) {
        s.itemizedFees.forEach((it: any, idx: number) => {
          const feeId = it.id || `seeker_${s.id}_item_${idx}`;
          if (!processedFeeIds.has(feeId)) {
            if (isReceivableFeeItem(it) && isFeeItemUnpaid(it)) {
              processedFeeIds.add(feeId);
              totalReceivables += (Number(it.amount) || 0);
            }
          }
        });
      }
    });

    // Monthly breakdown (Last 6 months)
    const monthlyData: { month: string; income: number; expense: number; net: number }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const monthPrefix = `${yyyy}-${mm}`;
      
      const mSummary = calculateCanonicalFinanceSummary(nonTestCombinedTransactions, { monthStr: monthPrefix });

      monthlyData.push({
        month: `${yyyy}.${mm}`,
        income: mSummary.totalIncome,
        expense: mSummary.totalExpense,
        net: mSummary.netProfit
      });
    }

    // Category breakdown
    const incomeByCategory: Record<string, number> = {};
    const expenseByCategory: Record<string, number> = {};

    nonTestCombinedTransactions.forEach(t => {
      const status = (t.status as string) || '';
      if (
        t.isDeleted ||
        status === 'CANCELLED' ||
        status === 'cancelled' ||
        status === '취소' ||
        status === 'CANCEL' ||
        (t as any).isActive === false
      ) {
        return;
      }
      if ((!startDate || t.date >= startDate) && (!endDate || t.date <= endDate)) {
        const isTxRefund =
          (t as any).type === 'refund' ||
          (t as any).incomeType === '환불/매출조정' ||
          (t as any).expenseType === '환불/매출조정' ||
          t.category?.includes('환불') ||
          t.category?.includes('매출조정') ||
          t.memo?.includes('환불') ||
          t.memo?.includes('매출조정');

        if (isTxRefund || t.type === 'expense') {
          const cat = t.category || '환불/매출조정';
          expenseByCategory[cat] = (expenseByCategory[cat] || 0) + (Number(t.amount) || 0);
        } else if (t.type === 'income') {
          const cat = normalizeIncomeCategory(t.category) || '수임료';
          incomeByCategory[cat] = (incomeByCategory[cat] || 0) + (Number(t.amount) || 0);
        }
      }
    });

    return {
      inRangeIncome,
      inRangeExpense,
      netProfit,
      profitMargin,
      totalReceivables,
      monthlyData,
      incomeByCategory,
      expenseByCategory
    };
  }, [nonTestCombinedTransactions, nonTestTasks, nonTestJobSeekers, startDate, endDate]);

  // Toggle individual type in unified filter
  const toggleUnifiedType = (type: 'income' | 'expense' | 'receivable') => {
    setUnifiedTypes(prev => {
      if (prev.includes(type)) {
        return prev.filter(t => t !== type);
      } else {
        return [...prev, type];
      }
    });
  };

  interface UnifiedFinanceItem {
    id: string;
    type: 'income' | 'expense' | 'receivable';
    date: string;
    displayTypeLabel: string;
    badgeStyle: string;
    customerOrTaskName: string;
    itemLabel: string;
    amount: number;
    status: string;
    depositOrPaymentDate: string;
    memo: string;
    sourceType?: 'transaction' | 'task' | 'job_seeker';
    taskId?: string;
  }

  // Unified Itemized Details (통합 상세내역) Calculation
  const { unifiedSettlementItems, unifiedSettlementSummary } = useMemo(() => {
    const list: UnifiedFinanceItem[] = [];
    let inRangeIncomeTotal = 0;
    let inRangeExpenseTotal = 0;
    let inRangeReceivableTotal = 0;

    const isTxRefund = (t: any) =>
      (t as any).type === 'refund' ||
      (t as any).incomeType === '환불/매출조정' ||
      (t as any).expenseType === '환불/매출조정' ||
      t.category?.includes('환불') ||
      t.category?.includes('매출조정') ||
      t.memo?.includes('환불') ||
      t.memo?.includes('매출조정');

    const isTxCancelled = (t: any) =>
      t.isDeleted ||
      t.status === 'CANCELLED' ||
      t.status === 'cancelled' ||
      t.status === '취소' ||
      t.status === 'CANCEL' ||
      t.isActive === false;

    // 1. Income Transactions in Range (환불/매출조정은 지출에 포함되므로 수입에서 제외, 테스트 계정 기록 제외)
    const incomeTxList = nonTestCombinedTransactions.filter(
      t => !isTxCancelled(t) && t.type === 'income' && !isTxRefund(t) && (!startDate || t.date >= startDate) && (!endDate || t.date <= endDate)
    );
    incomeTxList.forEach(t => {
      inRangeIncomeTotal += Number(t.amount || 0);
      if (unifiedTypes.includes('income')) {
        list.push({
          id: `inc_${t.id}`,
          type: 'income',
          date: t.date || '-',
          displayTypeLabel: '수입',
          badgeStyle: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400 border border-blue-200 dark:border-blue-800/60',
          customerOrTaskName: getDisplayCounterpartyName(t) || t.taskContent || '-',
          itemLabel: normalizeIncomeCategory(t.category) || '수임료',
          amount: Number(t.amount) || 0,
          status: t.status === 'completed' ? '완료' : t.status === 'pending' ? '예정' : t.status === 'cancelled' ? '취소' : '완료',
          depositOrPaymentDate: t.depositDate || t.date || '-',
          memo: t.memo || (t.bankAccount ? `계좌: ${t.bankAccount}` : '-'),
          sourceType: 'transaction',
          taskId: t.taskId
        });
      }
    });

    // 2. Expense Transactions in Range (일반 지출 및 환불/매출조정 포함, 테스트 계정 기록 제외)
    const expenseTxList = nonTestCombinedTransactions.filter(
      t => !isTxCancelled(t) && (t.type === 'expense' || isTxRefund(t)) && (!startDate || t.date >= startDate) && (!endDate || t.date <= endDate)
    );
    expenseTxList.forEach(t => {
      inRangeExpenseTotal += Number(t.amount || 0);
      const isRef = isTxRefund(t);
      if (unifiedTypes.includes('expense')) {
        list.push({
          id: `exp_${t.id}`,
          type: 'expense',
          date: t.date || '-',
          displayTypeLabel: isRef ? '환불' : '지출',
          badgeStyle: isRef
            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60'
            : 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60',
          customerOrTaskName: getDisplayCounterpartyName(t) || t.taskContent || '-',
          itemLabel: t.category || (isRef ? '환불/매출조정' : '지출'),
          amount: Number(t.amount) || 0,
          status: t.status === 'completed' ? '완료' : t.status === 'pending' ? '예정' : t.status === 'cancelled' ? '취소' : '완료',
          depositOrPaymentDate: t.depositDate || t.date || '-',
          memo: t.memo || (t.bankAccount ? `계좌/카드: ${t.bankAccount}` : '-'),
          sourceType: 'transaction',
          taskId: t.taskId
        });
      }
    });

    // 3. Receivables in Range (from receivablesData, excluding test records)
    const receivableList = receivablesData.filter(r => {
      if (r.isTest) return false;
      const rDate = r.dueDate || r.contractDate;
      if (!rDate) return true;
      return (!startDate || rDate >= startDate) && (!endDate || rDate <= endDate);
    });
    receivableList.forEach(r => {
      inRangeReceivableTotal += Number(r.amount || 0);
      if (unifiedTypes.includes('receivable')) {
        list.push({
          id: `rcv_${r.id}`,
          type: 'receivable',
          date: r.dueDate || r.contractDate || '-',
          displayTypeLabel: '미수금',
          badgeStyle: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60',
          customerOrTaskName: r.customerName || (r.task?.customerNameKor || r.task?.customerName) || '-',
          itemLabel: r.feeLabel || r.taskContent || '미수금',
          amount: Number(r.amount) || 0,
          status: r.unpaidStatus || '미수금',
          depositOrPaymentDate: r.dueDate ? `기한: ${r.dueDate}` : (r.contractDate ? `계약: ${r.contractDate}` : '-'),
          memo: r.taskContent ? `업무: ${r.taskContent}` : (r.feeItem?.memo || '-'),
          sourceType: r.sourceType,
          taskId: r.sourceId
        });
      }
    });

    // Search filter within unified list
    let filtered = list;
    if (unifiedSearchTerm.trim()) {
      const q = unifiedSearchTerm.toLowerCase().trim();
      filtered = filtered.filter(item =>
        item.customerOrTaskName.toLowerCase().includes(q) ||
        item.itemLabel.toLowerCase().includes(q) ||
        item.memo.toLowerCase().includes(q) ||
        item.date.includes(q) ||
        item.displayTypeLabel.includes(q) ||
        item.status.toLowerCase().includes(q)
      );
    }

    // Sort by Date (Default: Descending)
    filtered.sort((a, b) => {
      const dateA = a.date === '-' ? '' : a.date;
      const dateB = b.date === '-' ? '' : b.date;
      if (unifiedSortDirection === 'desc') {
        return dateB.localeCompare(dateA);
      } else {
        return dateA.localeCompare(dateB);
      }
    });

    const netProfit = inRangeIncomeTotal - inRangeExpenseTotal;

    return {
      unifiedSettlementItems: filtered,
      unifiedSettlementSummary: {
        totalIncome: inRangeIncomeTotal,
        totalExpense: inRangeExpenseTotal,
        totalReceivable: inRangeReceivableTotal,
        netProfit,
        incomeCount: incomeTxList.length,
        expenseCount: expenseTxList.length,
        receivableCount: receivableList.length,
      }
    };
  }, [nonTestCombinedTransactions, receivablesData, unifiedTypes, startDate, endDate, unifiedSortDirection, unifiedSearchTerm]);

  // Employee Settlement (사원별 정산) Summary Calculation (excludes test accounts & test records)
  const employeeSettlementSummary = useMemo(() => {
    const isTxRefund = (t: any) =>
      (t as any).type === 'refund' ||
      (t as any).incomeType === '환불/매출조정' ||
      (t as any).expenseType === '환불/매출조정' ||
      t.category?.includes('환불') ||
      t.category?.includes('매출조정') ||
      t.memo?.includes('환불') ||
      t.memo?.includes('매출조정');

    const isTxCancelled = (t: any) =>
      t.isDeleted ||
      t.status === 'CANCELLED' ||
      t.status === 'cancelled' ||
      t.status === '취소' ||
      t.status === 'CANCEL' ||
      t.isActive === false;

    const inRangeExpenseTxList = nonTestCombinedTransactions.filter(
      t => !isTxCancelled(t) && (t.type === 'expense' || isTxRefund(t)) && (!startDate || t.date >= startDate) && (!endDate || t.date <= endDate)
    );

    const canonicalSummary = calculateCanonicalFinanceSummary(nonTestCombinedTransactions, { startDate, endDate });

    const scopedUsers = settlementScope === 'own'
      ? contextUsers.filter(u => u.uid === profile.uid)
      : contextUsers;

    return buildEmployeeSettlementSummary({
      users: scopedUsers,
      netProfit: canonicalSummary.netProfit,
      expenseTransactions: inRangeExpenseTxList,
      excludedTestUids: testAccountUids
    });
  }, [contextUsers, nonTestCombinedTransactions, testAccountUids, startDate, endDate, settlementScope, profile.uid]);

  // Export to PDF for Settlement tab
  const handleDownloadSettlementPdf = async () => {
    if (!canExportSettlement) {
      alert('정산현황 보고서 내보내기 권한이 없습니다.');
      return;
    }
    if (isExporting) return;
    setIsExporting(true);
    setExportMenuOpen(false);
    try {
      const latestOfficeName =
        (typeof localStorage !== 'undefined' && localStorage.getItem('cached_company_name')?.trim()) ||
        companyName;

      // Ensure full base-month + previous-month financial_transactions are available
      // even when the on-screen date filter only covers part of those two calendar months.
      let comparisonTransactions = nonTestCombinedTransactions;
      const needsComparison = unifiedTypes.includes('income') || unifiedTypes.includes('expense');
      if (needsComparison) {
        const endMatch = String(endDate || '').trim().match(/^(\d{4})[-./](\d{1,2})/);
        const now = new Date();
        const baseYear = endMatch ? Number(endMatch[1]) : now.getFullYear();
        const baseMonth = endMatch ? Number(endMatch[2]) : now.getMonth() + 1;
        const prevYear = baseMonth === 1 ? baseYear - 1 : baseYear;
        const prevMonth = baseMonth === 1 ? 12 : baseMonth - 1;
        const baseLastDay = new Date(baseYear, baseMonth, 0).getDate();
        const cmpStart = `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`;
        const cmpEnd = `${baseYear}-${String(baseMonth).padStart(2, '0')}-${String(baseLastDay).padStart(2, '0')}`;

        const loadedCoversRange = Boolean(startDate && endDate && startDate <= cmpStart && endDate >= cmpEnd);
        if (!loadedCoversRange) {
          const snap = await getDocs(
            query(
              collection(db, 'financial_transactions'),
              where('date', '>=', cmpStart),
              where('date', '<=', cmpEnd),
              orderBy('date', 'desc')
            )
          );
          const fetchedTx = snap.docs
            .map(docSnap => {
              const d = docSnap.data() as any;
              const isRefundTx =
                d.type === 'refund' ||
                d.incomeType === '환불/매출조정' ||
                d.expenseType === '환불/매출조정' ||
                d.category?.includes('환불') ||
                d.category?.includes('매출조정') ||
                d.memo?.includes('환불') ||
                d.memo?.includes('매출조정');
              const catStr = String(d.category || '').trim();
              const memoStr = String(d.memo || '').trim();
              const isExplicitIncome =
                d.incomeType === '수임료' ||
                catStr.includes('수임료') ||
                catStr.includes('계약금') ||
                catStr.includes('착수금') ||
                catStr.includes('잔금') ||
                catStr.includes('미수금');
              const isExpenseTx =
                d.type === 'expense' ||
                d.expenseType === '정산비용' ||
                (!isExplicitIncome && (
                  catStr.includes('지출') ||
                  catStr.includes('정산') ||
                  catStr.includes('글로벌링크') ||
                  memoStr.includes('지출') ||
                  memoStr.includes('정산') ||
                  memoStr.includes('글로벌링크')
                ));
              const finalType = isRefundTx ? 'expense' : (isExpenseTx ? 'expense' : (d.type || 'income'));
              const finalCategory = isRefundTx
                ? (d.category || '환불/매출조정')
                : isExpenseTx
                ? (d.category || '정산 지출')
                : normalizeIncomeCategory(d.category);
              return {
                id: docSnap.id,
                ...d,
                type: finalType,
                category: finalCategory
              } as FinancialTransaction;
            })
            .filter(item => !item.isDeleted);

          comparisonTransactions = combineWithVirtualFees(fetchedTx).filter(
            tx => !isTestRecord(tx as any, testAccountUids)
          );
        }
      }

      await exportSettlementToPdf({
        items: unifiedSettlementItems,
        selectedTypes: unifiedTypes,
        startDate,
        endDate,
        includeEmployeeSettlement,
        employeeSettlementSummary,
        companyName: latestOfficeName,
        comparisonTransactions,
        excludedTestUids: testAccountUids
      });
    } catch (err) {
      console.error('Failed to export settlement PDF:', err);
      alert('PDF 보고서 다운로드 중 오류가 발생했습니다.');
    } finally {
      setIsExporting(false);
    }
  };

  // Export to Excel for Settlement tab
  const handleDownloadSettlementExcel = async () => {
    if (!canExportSettlement) {
      alert('정산현황 Excel 내보내기 권한이 없습니다.');
      return;
    }
    if (isExporting) return;
    setIsExporting(true);
    setExportMenuOpen(false);
    try {
      const latestOfficeName =
        (typeof localStorage !== 'undefined' && localStorage.getItem('cached_company_name')?.trim()) ||
        companyName;
      await exportSettlementToExcel({
        items: unifiedSettlementItems,
        selectedTypes: unifiedTypes,
        startDate,
        endDate,
        includeEmployeeSettlement,
        employeeSettlementSummary,
        companyName: latestOfficeName
      });
    } catch (err) {
      console.error('Failed to export settlement Excel:', err);
      alert('Excel 파일 다운로드 중 오류가 발생했습니다.');
    } finally {
      setIsExporting(false);
    }
  };

  // Generic Export Handler
  const handleExportExcel = () => {
    if (currentTab === 'settlement') {
      handleDownloadSettlementExcel();
      return;
    }
    if (
      (currentTab === 'income' && !canExportIncome) ||
      (currentTab === 'expense' && !canExportExpense) ||
      (currentTab === 'receivables' && !canExportReceivables)
    ) {
      alert('엑셀 내보내기 권한이 없습니다.');
      return;
    }

    let sheetData: any[] = [];
    let fileName = `재무관리_${currentTab}_${formatLocalDate(new Date())}.xlsx`;

    if (currentTab === 'income' || currentTab === 'expense') {
      sheetData = sortedFilteredTransactions.map(t => ({
        '구분': t.type === 'income' ? '수입' : '지출',
        '거래일자': t.date,
        '카테고리': t.category,
        '금액(원)': t.amount,
        '결제수단': t.paymentMethod === 'bank_transfer' ? '계좌이체' : t.paymentMethod === 'card' ? '카드' : t.paymentMethod === 'cash' ? '현금' : '기타',
        '고객명': t.type === 'income' ? getDisplayCounterpartyName(t) : (t.counterpartyName?.trim() || t.customerName || ''),
        '업무내용': t.taskContent || '',
        '업무번호': t.taskSerialNumber || '',
        '비고/메모': t.memo || '',
        '등록자': t.createdByName || ''
      }));
    } else if (currentTab === 'receivables') {
      sheetData = sortedReceivablesData.map(r => ({
        '구분': r.sourceType === 'task' ? '업무' : '구직자',
        '일련/관리번호': r.serialNumber || r.managementNo || '',
        '고객명': r.customerName || '',
        '업무내용': r.taskContent || '',
        '미수금항목': r.feeLabel,
        '미수금액(원)': r.amount,
        '총수임료(원)': r.totalFee,
        '기납부액(원)': r.paidFee,
        '예정/등록일': r.dueDate || r.contractDate,
        '담당자': r.staffName
      }));
    }

    const ws = XLSX.utils.json_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, currentTab);
    XLSX.writeFile(wb, fileName);
  };

  // Quick mark receivable item as collected (create income transaction & update itemizedFees in task / seeker)
  const handleCollectReceivable = async (item: typeof receivablesData[0]) => {
    if (!canEditReceivables) {
      alert('미수금 수납 처리 권한이 없습니다.');
      return;
    }
    const confirmCollect = window.confirm(
      `[${item.customerName}] 고객의 [${item.feeLabel}] 미수금 ${formatCurrency(item.amount)}원을 수납 처리하시겠습니까?\n수입 내역에 자동으로 등록되고 해당 카드의 미수금 항목이 수납 완료로 처리됩니다.`
    );
    if (!confirmCollect) return;

    try {
      const today = formatLocalDate(new Date());
      
      // 1. Add Income Transaction
      await addDoc(collection(db, 'financial_transactions'), {
        type: 'income',
        category: '수임료 (미수금)',
        amount: item.amount,
        date: today,
        paymentMethod: 'bank_transfer',
        taskId: item.sourceType === 'task' ? item.sourceId : (item.seeker?.taskId || ''),
        taskSerialNumber: item.serialNumber || '',
        taskContent: item.taskContent || '',
        customerId: item.task?.customerId || item.seeker?.customerId || '',
        customerName: item.customerName || '',
        memo: `미수금관리 화면에서 빠른 수납 처리 (${item.feeLabel} 수납 완료)`,
        status: 'completed',
        createdById: profile.uid,
        createdByName: profile.displayName || '관리자',
        createdAt: new Date().toISOString(),
        isDeleted: false
      });

      // 2. Update itemizedFees in Task or ForeignJobSeeker
      if (item.sourceType === 'task' && item.task) {
        const updatedItemized = (item.task.itemizedFees || []).map((it: any) => {
          if (it.id === item.feeItem?.id) {
            return {
              ...it,
              isPaid: true,
              date: it.date || today
            };
          }
          return it;
        });

        await updateDoc(doc(db, 'tasks', item.sourceId), {
          itemizedFees: updatedItemized,
          updatedAt: new Date().toISOString()
        });

        // Sync with linked job seeker if exists
        const seekerId = item.task.foreignJobSeekerId || item.task.jobSeekerId;
        const matchedSeeker = jobSeekers.find(s => 
          (seekerId && s.id === seekerId) || 
          (item.task?.managementNo && s.managementNo === item.task.managementNo)
        );
        if (matchedSeeker) {
          const updatedSeekerFees = (matchedSeeker.itemizedFees || []).map((it: any) => {
            if (it.id === item.feeItem?.id) {
              return { ...it, isPaid: true, date: it.date || today };
            }
            return it;
          });
          await updateDoc(doc(db, 'foreign_job_seekers', matchedSeeker.id), {
            itemizedFees: updatedSeekerFees,
            updatedAt: new Date().toISOString()
          });
        }
      } else if (item.sourceType === 'job_seeker' && item.seeker) {
        const updatedItemized = (item.seeker.itemizedFees || []).map((it: any) => {
          if (it.id === item.feeItem?.id) {
            return {
              ...it,
              isPaid: true,
              date: it.date || today
            };
          }
          return it;
        });

        await updateDoc(doc(db, 'foreign_job_seekers', item.sourceId), {
          itemizedFees: updatedItemized,
          updatedAt: new Date().toISOString()
        });

        // Sync with linked task if exists
        const matchedTask = tasks.find(t => 
          (item.seeker.taskId && t.id === item.seeker.taskId) ||
          (item.seeker.managementNo && t.managementNo === item.seeker.managementNo)
        );
        if (matchedTask) {
          const updatedTaskFees = (matchedTask.itemizedFees || []).map((it: any) => {
            if (it.id === item.feeItem?.id) {
              return { ...it, isPaid: true, date: it.date || today };
            }
            return it;
          });
          await updateDoc(doc(db, 'tasks', matchedTask.id), {
            itemizedFees: updatedTaskFees,
            updatedAt: new Date().toISOString()
          });
        }
      }

      alert('미수금 수납 처리가 완료되었습니다.');
    } catch (err) {
      console.error('Error collecting receivable:', err);
      alert('수납 처리 중 오류가 발생했습니다.');
    }
  };

  if (!hasFinanceAccess) {
    return (
      <div className="p-12 text-center bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-3">
        <AlertCircle size={36} className="mx-auto text-neutral-400" />
        <p className="text-base font-bold text-neutral-800 dark:text-neutral-200">
          재무관리 메뉴에 대한 접근 권한이 없습니다.
        </p>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          권한이 필요한 경우 관리자에게 문의하세요.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header Card */}
      <div className="bg-white dark:bg-neutral-900 p-6 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-sm">
              <Coins size={26} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-neutral-900 dark:text-white">
                재무관리
              </h1>
              <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
                수입, 지출, 미수금 현황을 통합 관리하고 실시간 정산 지표를 확인합니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            {/* 0. 관리자 전용 읽기 전용 데이터 검증 */}
            {profile?.role === 'admin' && (
            <div className="relative group">
              <button
                type="button"
                onClick={() => setIsAuditModalOpen(true)}
                aria-label="재무 데이터 검증 (읽기 전용)"
                title="재무 데이터 검증 (읽기 전용)"
                className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-800/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 active:scale-95 flex items-center justify-center shadow-sm transition-all cursor-pointer"
              >
                <ShieldCheck size={19} className="stroke-[2.2]" />
              </button>
              <div className="pointer-events-none absolute -bottom-8 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-[11px] font-semibold rounded-md shadow-md whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30">
                데이터 검증 (읽기 전용)
              </div>
            </div>
            )}

            {/* 1. 수입 등록 */}
            {canAccessIncome && canCreateIncome && (
            <div className="relative group">
              <button
                type="button"
                onClick={() => handleOpenModal('income')}
                aria-label="수입 등록"
                title="수입 등록"
                className="w-11 h-11 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white flex items-center justify-center shadow-sm transition-all cursor-pointer"
              >
                <Plus size={20} className="stroke-[2.5]" />
              </button>
              <div className="pointer-events-none absolute -bottom-8 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-[11px] font-semibold rounded-md shadow-md whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30">
                수입 등록
              </div>
            </div>
            )}

            {/* 2. 지출 등록 */}
            {canAccessExpense && canCreateExpense && (
            <div className="relative group">
              <button
                type="button"
                onClick={() => handleOpenModal('expense')}
                aria-label="지출 등록"
                title="지출 등록"
                className="w-11 h-11 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 text-white flex items-center justify-center shadow-sm transition-all cursor-pointer"
              >
                <Minus size={20} className="stroke-[2.5]" />
              </button>
              <div className="pointer-events-none absolute -bottom-8 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-[11px] font-semibold rounded-md shadow-md whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30">
                지출 등록
              </div>
            </div>
            )}

            {/* 3. 다운로드 버튼 (정산현황: PDF/Excel 드롭다운, 기타: 엑셀 다운로드) */}
            {((currentTab === 'income' && canExportIncome) ||
              (currentTab === 'expense' && canExportExpense) ||
              (currentTab === 'receivables' && canExportReceivables) ||
              (currentTab === 'settlement' && canExportSettlement)) && (
            <div className="relative group" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => {
                  if (currentTab === 'settlement') {
                    setExportMenuOpen(prev => !prev);
                  } else {
                    handleExportExcel();
                  }
                }}
                disabled={isExporting}
                aria-label={currentTab === 'settlement' ? '보고서 다운로드 (PDF / Excel)' : '엑셀 다운로드'}
                title={currentTab === 'settlement' ? '보고서 다운로드 (PDF / Excel)' : '엑셀 다운로드'}
                className={cn(
                  "w-11 h-11 rounded-xl flex items-center justify-center shadow-sm transition-all cursor-pointer",
                  isExporting
                    ? "bg-neutral-100 dark:bg-neutral-800 text-neutral-400 cursor-not-allowed"
                    : "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 active:scale-95"
                )}
              >
                {isExporting ? (
                  <Loader2 size={18} className="animate-spin text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Download size={18} className="stroke-[2.2]" />
                )}
              </button>

              {/* Hover Tooltip when menu closed */}
              {!exportMenuOpen && (
                <div className="pointer-events-none absolute -bottom-8 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-[11px] font-semibold rounded-md shadow-md whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30">
                  {currentTab === 'settlement' ? '보고서 다운로드' : '엑셀 다운로드'}
                </div>
              )}

              {/* Settlement Export Dropdown Menu */}
              {currentTab === 'settlement' && exportMenuOpen && (
                <div className="absolute right-0 top-12 w-56 bg-white dark:bg-neutral-900 rounded-2xl shadow-xl border border-neutral-200 dark:border-neutral-800 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3.5 py-1.5 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider border-b border-neutral-100 dark:border-neutral-800">
                    정산현황 보고서 다운로드
                  </div>

                  {/* Option: 사원별 정산내역 포함 Checkbox */}
                  <label className="flex items-center gap-2 px-3.5 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 cursor-pointer border-b border-neutral-100 dark:border-neutral-800 text-xs font-semibold text-neutral-700 dark:text-neutral-300 select-none">
                    <input
                      type="checkbox"
                      checked={includeEmployeeSettlement}
                      onChange={(e) => setIncludeEmployeeSettlement(e.target.checked)}
                      className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-blue-500 border-neutral-300 dark:border-neutral-700"
                    />
                    <span>사원별 정산내역 포함</span>
                  </label>
                  
                  {/* PDF 보고서 */}
                  <button
                    type="button"
                    onClick={handleDownloadSettlementPdf}
                    disabled={isExporting}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-neutral-700 dark:text-neutral-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                      <FileText size={15} />
                    </div>
                    <div>
                      <span className="block leading-tight">PDF 보고서</span>
                      <span className="text-[10px] text-neutral-400 font-normal block">A4 가로형 보고서</span>
                    </div>
                  </button>

                  {/* Excel 다운로드 */}
                  <button
                    type="button"
                    onClick={handleDownloadSettlementExcel}
                    disabled={isExporting}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-neutral-700 dark:text-neutral-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <FileSpreadsheet size={15} />
                    </div>
                    <div>
                      <span className="block leading-tight">Excel 다운로드</span>
                      <span className="text-[10px] text-neutral-400 font-normal block">.xlsx 통합 상세내역</span>
                    </div>
                  </button>
                </div>
              )}
            </div>
            )}
          </div>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-neutral-900 p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider">조회기간 총 수입</p>
            <p className="text-xl font-extrabold text-blue-600 dark:text-blue-400 mt-1">
              {formatCurrency(settlementStats.inRangeIncome)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 flex items-center justify-center">
            <TrendingUp size={20} />
          </div>
        </div>

        <div className="bg-white dark:bg-neutral-900 p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider">조회기간 총 지출</p>
            <p className="text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-1">
              {formatCurrency(settlementStats.inRangeExpense)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-900/30 text-rose-600 flex items-center justify-center">
            <TrendingDown size={20} />
          </div>
        </div>

        <div className="bg-white dark:bg-neutral-900 p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider">당기 순이익</p>
            <p className={cn(
              "text-xl font-extrabold mt-1",
              settlementStats.netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
            )}>
              {formatCurrency(settlementStats.netProfit)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 flex items-center justify-center">
            <DollarSign size={20} />
          </div>
        </div>

        <div className="bg-white dark:bg-neutral-900 p-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-neutral-400 uppercase tracking-wider">총 미수금 잔액</p>
            <p className="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">
              {formatCurrency(settlementStats.totalReceivables)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 flex items-center justify-center">
            <AlertCircle size={20} />
          </div>
        </div>
      </div>

      {/* Filter Bar (Only for Income, Expense, Settlement) */}
      <div className="bg-white dark:bg-neutral-900 p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <div className="flex items-center gap-1.5 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl text-xs font-bold">
            <button
              onClick={() => setDatePreset('thisMonth')}
              className="px-2.5 py-1.5 rounded-lg hover:bg-white dark:hover:bg-neutral-700 transition-colors"
            >
              이번달
            </button>
            <button
              onClick={() => setDatePreset('lastMonth')}
              className="px-2.5 py-1.5 rounded-lg hover:bg-white dark:hover:bg-neutral-700 transition-colors"
            >
              지난달
            </button>
            <button
              onClick={() => setDatePreset('thisQuarter')}
              className="px-2.5 py-1.5 rounded-lg hover:bg-white dark:hover:bg-neutral-700 transition-colors"
            >
              분기
            </button>
            <button
              onClick={() => setDatePreset('thisYear')}
              className="px-2.5 py-1.5 rounded-lg hover:bg-white dark:hover:bg-neutral-700 transition-colors"
            >
              올해
            </button>
            <button
              onClick={() => setDatePreset('all')}
              className="px-2.5 py-1.5 rounded-lg hover:bg-white dark:hover:bg-neutral-700 transition-colors"
            >
              전체
            </button>
          </div>

          <div className="flex items-center gap-1 text-xs">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
            />
            <span className="text-neutral-400">~</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          {(currentTab === 'income' || currentTab === 'expense') && (
            <>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white font-medium"
              >
                <option value="all">전체 카테고리</option>
                {(currentTab === 'income' ? incomeCategories : expenseCategories).map((cat, cIdx) => (
                  <option key={`fin-cat-flt-${cat}-${cIdx}`} value={cat}>{cat}</option>
                ))}
              </select>

              <select
                value={`${sortField}-${sortDirection}`}
                onChange={(e) => {
                  const [f, d] = e.target.value.split('-') as [SortField, SortDirection];
                  setSortField(f);
                  setSortDirection(d);
                }}
                className="p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white font-medium cursor-pointer"
              >
                <option value="date-desc">정렬: 거래일자 (최신순)</option>
                <option value="date-asc">정렬: 거래일자 (오래된순)</option>
                <option value="category-asc">정렬: 카테고리 (가나다순)</option>
                <option value="category-desc">정렬: 카테고리 (역순)</option>
                <option value="customer-asc">정렬: 고객명/거래처 (가나다순)</option>
                <option value="customer-desc">정렬: 고객명/거래처 (역순)</option>
                <option value="amount-desc">정렬: 금액 (높은순)</option>
                <option value="amount-asc">정렬: 금액 (낮은순)</option>
              </select>
            </>
          )}

          {currentTab === 'receivables' && (
            <select
              value={`${rcvSortField}-${rcvSortDirection}`}
              onChange={(e) => {
                const [f, d] = e.target.value.split('-') as [RcvSortField, RcvSortDirection];
                setRcvSortField(f);
                setRcvSortDirection(d);
              }}
              className="p-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white font-medium cursor-pointer"
            >
              <option value="dueDate-desc">정렬: 등록/예정일 (최신순)</option>
              <option value="dueDate-asc">정렬: 등록/예정일 (오래된순)</option>
              <option value="customerName-asc">정렬: 고객명 (가나다순)</option>
              <option value="customerName-desc">정렬: 고객명 (역순)</option>
              <option value="amount-desc">정렬: 미수금액 (높은순)</option>
              <option value="amount-asc">정렬: 미수금액 (낮은순)</option>
              <option value="feeLabel-asc">정렬: 미수항목명 (가나다순)</option>
            </select>
          )}

          <div className="relative flex-1 md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={16} />
            <input
              type="text"
              placeholder="고객명, 업무명, 메모 검색..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
            />
            {searchTerm && (
              <button 
                onClick={() => setSearchTerm('')} 
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tab 1: 수입관리 (Income) */}
      {currentTab === 'income' && canAccessIncome && (
        <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold dark:text-white">수입 내역</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">총 {filteredTransactions.length}건의 수입이 조회되었습니다.</p>
            </div>
            {canCreateIncome && (
              <button
                type="button"
                onClick={() => handleOpenModal('income')}
                title="수입 추가"
                aria-label="수입 추가"
                className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <Plus size={20} />
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/50 text-neutral-400 font-bold uppercase tracking-wider">
                  <th 
                    onClick={() => handleToggleSort('date')} 
                    className="py-3 px-4 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>거래일자</span>
                      <span className={sortField === 'date' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {sortField === 'date' ? (
                          sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleToggleSort('category')} 
                    className="py-3 px-4 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>카테고리</span>
                      <span className={sortField === 'category' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {sortField === 'category' ? (
                          sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleToggleSort('customer')} 
                    className="py-3 px-4 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>고객명</span>
                      <span className={sortField === 'customer' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {sortField === 'customer' ? (
                          sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th className="py-3 px-4">연동 업무</th>
                  <th className="py-3 px-4">결제수단</th>
                  <th 
                    onClick={() => handleToggleSort('amount')} 
                    className="py-3 px-4 text-right cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5 justify-end w-full">
                      <span>금액</span>
                      <span className={sortField === 'amount' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {sortField === 'amount' ? (
                          sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th className="py-3 px-4">메모</th>
                  <th className="py-3 px-4 text-center">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {sortedFilteredTransactions.map((tx, txIdx) => (
                  <tr key={tx.id ? `tx-inc-${tx.id}-${txIdx}` : `tx-inc-${txIdx}`} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-medium text-neutral-700 dark:text-neutral-300">
                      {tx.date}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="inline-flex items-center gap-1.5 flex-wrap">
                        <span className="px-2.5 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg font-bold text-[11px]">
                          {tx.category}
                        </span>
                        {isTestRecord(tx as any, testAccountUids) && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                            테스트
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-white">
                      {getDisplayCounterpartyName(tx)}
                    </td>
                    <td className="py-3.5 px-4">
                      {tx.taskId ? (
                        <button
                          onClick={() => onNavigateToTask && onNavigateToTask(tx.taskId!)}
                          className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-medium"
                        >
                          <Briefcase size={13} />
                          <span className="truncate max-w-[180px]">{tx.taskContent || '업무 바로가기'}</span>
                        </button>
                      ) : (
                        <span className="text-neutral-400">-</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-neutral-600 dark:text-neutral-400">
                      {tx.paymentMethod === 'bank_transfer' ? '계좌이체' : tx.paymentMethod === 'card' ? '신용카드' : tx.paymentMethod === 'cash' ? '현금' : '기타'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-extrabold text-blue-600 dark:text-blue-400 font-mono text-sm">
                      +{formatCurrency(tx.amount)}
                    </td>
                    <td className="py-3.5 px-4 text-neutral-500 dark:text-neutral-400 max-w-[200px] truncate">
                      {tx.memo || '-'}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {canEditIncome && (
                          <button
                            onClick={() => handleOpenModal('income', tx)}
                            className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-400 hover:text-blue-600 transition-colors"
                            title="수정"
                          >
                            <Edit2 size={14} />
                          </button>
                        )}
                        {canDeleteIncome && (
                          <button
                            onClick={() => {
                              setDeleteTargetId(tx.id);
                              setIsDeleteConfirmOpen(true);
                            }}
                            className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
                            title="삭제"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredTransactions.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-neutral-400">
                      조회된 수입 내역이 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: 지출관리 (Expense) */}
      {currentTab === 'expense' && canAccessExpense && (
        <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold dark:text-white">지출 내역</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">총 {filteredTransactions.length}건의 지출이 조회되었습니다.</p>
            </div>
            {canCreateExpense && (
              <button
                type="button"
                onClick={() => handleOpenModal('expense')}
                title="지출 추가"
                aria-label="지출 추가"
                className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <Plus size={20} />
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/50 text-neutral-400 font-bold uppercase tracking-wider">
                  <th 
                    onClick={() => handleToggleSort('date')} 
                    className="py-3 px-4 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>거래일자</span>
                      <span className={sortField === 'date' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {sortField === 'date' ? (
                          sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleToggleSort('category')} 
                    className="py-3 px-4 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>카테고리</span>
                      <span className={sortField === 'category' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {sortField === 'category' ? (
                          sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleToggleSort('customer')} 
                    className="py-3 px-4 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>거래처 / 용도</span>
                      <span className={sortField === 'customer' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {sortField === 'customer' ? (
                          sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th className="py-3 px-4">연동 업무</th>
                  <th className="py-3 px-4">결제수단</th>
                  <th 
                    onClick={() => handleToggleSort('amount')} 
                    className="py-3 px-4 text-right cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5 justify-end w-full">
                      <span>금액</span>
                      <span className={sortField === 'amount' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {sortField === 'amount' ? (
                          sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th className="py-3 px-4">메모</th>
                  <th className="py-3 px-4 text-center">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {sortedFilteredTransactions.map((tx, txIdx) => (
                  <tr key={tx.id ? `tx-exp-${tx.id}-${txIdx}` : `tx-exp-${txIdx}`} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-medium text-neutral-700 dark:text-neutral-300">
                      {tx.date}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="inline-flex items-center gap-1.5 flex-wrap">
                        <span className="px-2.5 py-1 bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 rounded-lg font-bold text-[11px]">
                          {tx.category}
                        </span>
                        {isTestRecord(tx as any, testAccountUids) && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                            테스트
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-white">
                      {tx.counterpartyName?.trim() || tx.customerName || '-'}
                    </td>
                    <td className="py-3.5 px-4">
                      {tx.taskId ? (
                        <button
                          onClick={() => onNavigateToTask && onNavigateToTask(tx.taskId!)}
                          className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-medium"
                        >
                          <Briefcase size={13} />
                          <span className="truncate max-w-[180px]">{tx.taskContent || '업무 바로가기'}</span>
                        </button>
                      ) : (
                        <span className="text-neutral-400">-</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-neutral-600 dark:text-neutral-400">
                      {tx.paymentMethod === 'bank_transfer' ? '계좌이체' : tx.paymentMethod === 'card' ? '신용카드' : tx.paymentMethod === 'cash' ? '현금' : '기타'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-extrabold text-rose-600 dark:text-rose-400 font-mono text-sm">
                      -{formatCurrency(tx.amount)}
                    </td>
                    <td className="py-3.5 px-4 text-neutral-500 dark:text-neutral-400 max-w-[200px] truncate">
                      {tx.memo || '-'}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {canEditExpense && (
                          <button
                            onClick={() => handleOpenModal('expense', tx)}
                            className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-400 hover:text-blue-600 transition-colors"
                            title="수정"
                          >
                            <Edit2 size={14} />
                          </button>
                        )}
                        {canDeleteExpense && (
                          <button
                            onClick={() => {
                              setDeleteTargetId(tx.id);
                              setIsDeleteConfirmOpen(true);
                            }}
                            className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-neutral-400 hover:text-red-600 transition-colors"
                            title="삭제"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredTransactions.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-neutral-400">
                      조회된 지출 내역이 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: 미수금관리 (Receivables) */}
      {currentTab === 'receivables' && canAccessReceivables && (
        <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold dark:text-white">미수금 현황</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                업무 및 구직자 카드에서 추가된 미수금 항목 {receivablesData.length}건
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs text-neutral-400 block">총 미수금액</span>
              <span className="text-lg font-extrabold text-amber-600 dark:text-amber-400">
                {formatCurrency(receivablesData.filter(cur => !cur.isTest).reduce((acc, cur) => acc + cur.amount, 0))}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/50 text-neutral-400 font-bold uppercase tracking-wider">
                  <th className="py-3 px-4">구분</th>
                  <th className="py-3 px-4">일련/관리번호</th>
                  <th 
                    onClick={() => handleToggleRcvSort('customerName')} 
                    className="py-3 px-4 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>고객명</span>
                      <span className={rcvSortField === 'customerName' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {rcvSortField === 'customerName' ? (
                          rcvSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th className="py-3 px-4">업무 내용 / 직종</th>
                  <th 
                    onClick={() => handleToggleRcvSort('feeLabel')} 
                    className="py-3 px-4 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>미수금 항목</span>
                      <span className={rcvSortField === 'feeLabel' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {rcvSortField === 'feeLabel' ? (
                          rcvSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleToggleRcvSort('amount')} 
                    className="py-3 px-4 text-right cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5 justify-end w-full">
                      <span>미수금액</span>
                      <span className={rcvSortField === 'amount' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {rcvSortField === 'amount' ? (
                          rcvSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleToggleRcvSort('totalFee')} 
                    className="py-3 px-4 text-right cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors group"
                  >
                    <div className="inline-flex items-center gap-1.5 justify-end w-full">
                      <span>총 수임료</span>
                      <span className={rcvSortField === 'totalFee' ? "text-blue-600 dark:text-blue-400 font-bold" : "text-neutral-300 dark:text-neutral-600 group-hover:text-neutral-500"}>
                        {rcvSortField === 'totalFee' ? (
                          rcvSortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                        ) : (
                          <ArrowUpDown size={12} />
                        )}
                      </span>
                    </div>
                  </th>
                  <th className="py-3 px-4 text-center">상태</th>
                  <th className="py-3 px-4">담당 직원</th>
                  <th className="py-3 px-4 text-center">수납처리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {sortedReceivablesData.map((item, iIdx) => (
                  <tr key={`rcv-${item.id}-${iIdx}`} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="inline-flex items-center gap-1 flex-wrap">
                        <span className={cn(
                          "px-2 py-0.5 rounded-md font-bold text-[10px]",
                          item.sourceType === 'task' 
                            ? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200 dark:border-blue-900/50"
                            : "bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400 border border-purple-200 dark:border-purple-900/50"
                        )}>
                          {item.sourceType === 'task' ? '업무' : '구직자'}
                        </span>
                        {item.isTest && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                            테스트
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-medium text-neutral-500">
                      {item.serialNumber || item.managementNo || '-'}
                    </td>
                    <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-white">
                      {item.customerName || '-'}
                    </td>
                    <td className="py-3.5 px-4">
                      {item.sourceType === 'task' && item.task?.id ? (
                        <button
                          onClick={() => onNavigateToTask && onNavigateToTask(item.task!.id)}
                          className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-medium text-left"
                        >
                          <Briefcase size={13} className="shrink-0" />
                          <span className="truncate max-w-[180px]">{item.taskContent || '업무 바로가기'}</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1 text-neutral-700 dark:text-neutral-300">
                          <Users size={13} className="shrink-0 text-neutral-400" />
                          <span className="truncate max-w-[180px]">{item.taskContent || '-'}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 px-2 py-0.5 rounded">
                        {item.feeLabel || '미수금'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-extrabold text-red-600 dark:text-red-400 text-sm">
                      {formatCurrency(item.amount)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-medium text-neutral-500 dark:text-neutral-400">
                      {formatCurrency(item.totalFee)}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border border-red-200 dark:border-red-900/40">
                        {item.unpaidStatus}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-neutral-500">
                      {item.staffName}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      {canEditReceivables ? (
                        <button
                          onClick={() => handleCollectReceivable(item)}
                          className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                        >
                          완납 수납
                        </button>
                      ) : (
                        <span className="text-neutral-300 dark:text-neutral-600">-</span>
                      )}
                    </td>
                  </tr>
                ))}
                {receivablesData.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-neutral-400">
                      현재 등록된 미수금 항목이 없습니다. (업무카드 또는 구직자 등록카드에서 [+ 미수금] 버튼으로 추가한 항목만 표시됩니다)
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: 정산현황 (Settlement) */}
      {currentTab === 'settlement' && canAccessSettlement && (
        <div className="space-y-6">
          {/* Monthly Trend Card (Table & Chart) */}
          <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
              <div>
                <h3 className="text-lg font-bold dark:text-white">최근 6개월 수입/지출/순익 추이</h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">월별 수지 분석 및 결산 데이터</p>
              </div>

              {/* Segmented Tab: [ 표 ] [ 그래프 ] */}
              <div className="inline-flex items-center p-1 bg-neutral-100 dark:bg-neutral-800/80 rounded-xl text-xs font-semibold self-start sm:self-auto border border-neutral-200/50 dark:border-neutral-700/50">
                <button
                  type="button"
                  onClick={() => setSettlementViewMode('table')}
                  className={cn(
                    "px-3.5 py-1.5 rounded-lg transition-all cursor-pointer select-none",
                    settlementViewMode === 'table'
                      ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 font-bold shadow-xs"
                      : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
                  )}
                >
                  표
                </button>
                <button
                  type="button"
                  onClick={() => setSettlementViewMode('chart')}
                  className={cn(
                    "px-3.5 py-1.5 rounded-lg transition-all cursor-pointer select-none",
                    settlementViewMode === 'chart'
                      ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 font-bold shadow-xs"
                      : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
                  )}
                >
                  그래프
                </button>
              </div>
            </div>

            {settlementViewMode === 'table' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/50 text-neutral-400 font-bold uppercase tracking-wider">
                      <th className="py-3 px-4">년월</th>
                      <th className="py-3 px-4 text-right">총 수입</th>
                      <th className="py-3 px-4 text-right">총 지출</th>
                      <th className="py-3 px-4 text-right">순이익</th>
                      <th className="py-3 px-4 text-right">수익률</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {settlementStats.monthlyData.map((m, mIdx) => {
                      const margin = m.income > 0 ? ((m.net / m.income) * 100).toFixed(1) : '0';
                      return (
                        <tr key={`m-stat-${m.month}-${mIdx}`} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 transition-colors">
                          <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-white font-mono">
                            {m.month}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-blue-600 dark:text-blue-400">
                            {formatCurrency(m.income)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
                            {formatCurrency(m.expense)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-extrabold text-sm">
                            <span className={m.net >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>
                              {formatCurrency(m.net)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-neutral-500">
                            {margin}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Chart Container */}
                <div className="w-full h-80 pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={settlementStats.monthlyData}
                      margin={{ top: 12, right: 20, left: 0, bottom: 6 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" className="dark:opacity-20" />
                      <XAxis
                        dataKey="month"
                        stroke="#9ca3af"
                        fontSize={12}
                        tickLine={false}
                        axisLine={{ stroke: '#e5e7eb' }}
                        dy={6}
                      />
                      <YAxis
                        stroke="#9ca3af"
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(val) => {
                          if (val === 0) return '0';
                          if (Math.abs(val) >= 100000000) return `${(val / 100000000).toFixed(1)}억`;
                          if (Math.abs(val) >= 10000) return `${Math.round(val / 10000).toLocaleString()}만`;
                          return `${val.toLocaleString()}원`;
                        }}
                      />
                      <RechartsTooltip
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload as {
                              month: string;
                              income: number;
                              expense: number;
                              net: number;
                            };
                            const income = data.income || 0;
                            const expense = data.expense || 0;
                            const net = data.net || 0;
                            const margin = income > 0 ? ((net / income) * 100).toFixed(1) : '0.0';

                            return (
                              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-3.5 shadow-xl text-xs space-y-2.5 min-w-[200px]">
                                <div className="font-bold text-neutral-900 dark:text-neutral-100 border-b border-neutral-100 dark:border-neutral-800 pb-1.5 font-mono text-sm">
                                  {label}
                                </div>
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-3">
                                    <span className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-medium">
                                      <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
                                      총 수입
                                    </span>
                                    <span className="font-bold font-mono text-neutral-800 dark:text-neutral-200">
                                      {formatCurrency(income)}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-3">
                                    <span className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-medium">
                                      <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" />
                                      총 지출
                                    </span>
                                    <span className="font-bold font-mono text-neutral-800 dark:text-neutral-200">
                                      {formatCurrency(expense)}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-dashed border-neutral-200 dark:border-neutral-800">
                                    <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
                                      순이익
                                    </span>
                                    <span className={cn("font-bold font-mono", net >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                                      {formatCurrency(net)}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-3 pt-1 text-neutral-500 dark:text-neutral-400">
                                    <span>수익률</span>
                                    <span className="font-bold font-mono text-neutral-800 dark:text-neutral-200">
                                      {margin}%
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="income"
                        name="총 수입"
                        stroke="#2563eb"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#2563eb', strokeWidth: 1, stroke: '#ffffff' }}
                        activeDot={{ r: 6, stroke: '#2563eb', strokeWidth: 2 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="expense"
                        name="총 지출"
                        stroke="#e11d48"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#e11d48', strokeWidth: 1, stroke: '#ffffff' }}
                        activeDot={{ r: 6, stroke: '#e11d48', strokeWidth: 2 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="net"
                        name="순이익"
                        stroke="#059669"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#059669', strokeWidth: 1, stroke: '#ffffff' }}
                        activeDot={{ r: 6, stroke: '#059669', strokeWidth: 2 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                {/* Legend Indicator */}
                <div className="flex flex-wrap items-center justify-center gap-6 pt-2 text-xs font-semibold text-neutral-600 dark:text-neutral-400 border-t border-neutral-100 dark:border-neutral-800/80">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-blue-600 inline-block shadow-xs" />
                    <span>총 수입</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-rose-600 inline-block shadow-xs" />
                    <span>총 지출</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-emerald-600 inline-block shadow-xs" />
                    <span>순이익</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Category Breakdown Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Income by Category */}
            <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm p-6">
              <h4 className="font-bold text-neutral-900 dark:text-white mb-4 flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                카테고리별 수입 비중
              </h4>
              <div className="space-y-3">
                {Object.entries(settlementStats.incomeByCategory).map(([cat, amt], cIdx) => {
                  const pct = settlementStats.inRangeIncome > 0 ? ((amt / settlementStats.inRangeIncome) * 100).toFixed(1) : '0';
                  return (
                    <div key={`inc-cat-${cat}-${cIdx}`} className="space-y-1">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="text-neutral-700 dark:text-neutral-300">{cat}</span>
                        <span className="text-blue-600 dark:text-blue-400">{formatCurrency(amt)} ({pct}%)</span>
                      </div>
                      <div className="w-full h-2 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
                {Object.keys(settlementStats.incomeByCategory).length === 0 && (
                  <p className="text-center py-8 text-neutral-400 text-xs">수입 데이터가 없습니다.</p>
                )}
              </div>
            </div>

            {/* Expense by Category */}
            <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm p-6">
              <h4 className="font-bold text-neutral-900 dark:text-white mb-4 flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                카테고리별 지출 비중
              </h4>
              <div className="space-y-3">
                {Object.entries(settlementStats.expenseByCategory).map(([cat, amt], cIdx) => {
                  const pct = settlementStats.inRangeExpense > 0 ? ((amt / settlementStats.inRangeExpense) * 100).toFixed(1) : '0';
                  return (
                    <div key={`exp-cat-${cat}-${cIdx}`} className="space-y-1">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="text-neutral-700 dark:text-neutral-300">{cat}</span>
                        <span className="text-rose-600 dark:text-rose-400">{formatCurrency(amt)} ({pct}%)</span>
                      </div>
                      <div className="w-full h-2 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                        <div className="h-full bg-rose-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
                {Object.keys(settlementStats.expenseByCategory).length === 0 && (
                  <p className="text-center py-8 text-neutral-400 text-xs">지출 데이터가 없습니다.</p>
                )}
              </div>
            </div>
          </div>

          {/* Unified Itemized Details (통합 상세내역) Section */}
          <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden p-6 space-y-5">
            {/* Header & Filter Controls */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-neutral-100 dark:border-neutral-800 pb-5">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="text-lg font-bold dark:text-white">통합 상세내역</h3>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                    총 {unifiedSettlementItems.length}건
                  </span>
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  조회기간({startDate || '전체'} ~ {endDate || '전체'}) 내 수입, 지출 및 미수금 전체 거래 내역
                </p>
              </div>

              {/* Multi-Select Type Filters & Search */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Multi-select Buttons: 수입, 지출, 미수금 */}
                <div className="inline-flex items-center p-1 bg-neutral-100 dark:bg-neutral-800/80 rounded-2xl border border-neutral-200/60 dark:border-neutral-700/60 gap-1 text-xs">
                  {/* 수입 Filter Button */}
                  <button
                    type="button"
                    onClick={() => toggleUnifiedType('income')}
                    className={cn(
                      "px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5 cursor-pointer select-none",
                      unifiedTypes.includes('income')
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white hover:bg-neutral-200/50 dark:hover:bg-neutral-700/50"
                    )}
                  >
                    <div className={cn(
                      "w-2 h-2 rounded-full",
                      unifiedTypes.includes('income') ? "bg-white" : "bg-blue-500"
                    )} />
                    <span>수입</span>
                    <span className={cn(
                      "text-[10px] px-1.5 py-0.2 rounded-full",
                      unifiedTypes.includes('income') ? "bg-white/20 text-white" : "bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400"
                    )}>
                      {unifiedSettlementSummary.incomeCount}
                    </span>
                  </button>

                  {/* 지출 Filter Button */}
                  <button
                    type="button"
                    onClick={() => toggleUnifiedType('expense')}
                    className={cn(
                      "px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5 cursor-pointer select-none",
                      unifiedTypes.includes('expense')
                        ? "bg-rose-600 text-white shadow-xs"
                        : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white hover:bg-neutral-200/50 dark:hover:bg-neutral-700/50"
                    )}
                  >
                    <div className={cn(
                      "w-2 h-2 rounded-full",
                      unifiedTypes.includes('expense') ? "bg-white" : "bg-rose-500"
                    )} />
                    <span>지출</span>
                    <span className={cn(
                      "text-[10px] px-1.5 py-0.2 rounded-full",
                      unifiedTypes.includes('expense') ? "bg-white/20 text-white" : "bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400"
                    )}>
                      {unifiedSettlementSummary.expenseCount}
                    </span>
                  </button>

                  {/* 미수금 Filter Button */}
                  <button
                    type="button"
                    onClick={() => toggleUnifiedType('receivable')}
                    className={cn(
                      "px-3 py-1.5 rounded-xl font-bold transition-all flex items-center gap-1.5 cursor-pointer select-none",
                      unifiedTypes.includes('receivable')
                        ? "bg-amber-600 text-white shadow-xs"
                        : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white hover:bg-neutral-200/50 dark:hover:bg-neutral-700/50"
                    )}
                  >
                    <div className={cn(
                      "w-2 h-2 rounded-full",
                      unifiedTypes.includes('receivable') ? "bg-white" : "bg-amber-500"
                    )} />
                    <span>미수금</span>
                    <span className={cn(
                      "text-[10px] px-1.5 py-0.2 rounded-full",
                      unifiedTypes.includes('receivable') ? "bg-white/20 text-white" : "bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400"
                    )}>
                      {unifiedSettlementSummary.receivableCount}
                    </span>
                  </button>
                </div>

                {/* Quick Search inside unified details */}
                <div className="relative min-w-[170px] sm:min-w-[200px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    value={unifiedSearchTerm}
                    onChange={(e) => setUnifiedSearchTerm(e.target.value)}
                    placeholder="고객/업무/항목/메모 검색..."
                    className="w-full pl-9 pr-3 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  />
                  {unifiedSearchTerm && (
                    <button
                      type="button"
                      onClick={() => setUnifiedSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Quick Export Action Buttons for Unified Details */}
                {canExportSettlement && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200/60 dark:border-neutral-700/60 rounded-xl text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-700/50 transition-colors">
                      <input
                        type="checkbox"
                        checked={includeEmployeeSettlement}
                        onChange={(e) => setIncludeEmployeeSettlement(e.target.checked)}
                        className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-blue-500 border-neutral-300 dark:border-neutral-700"
                      />
                      <span>사원정산 포함</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleDownloadSettlementPdf}
                      disabled={isExporting}
                      title="정산현황 PDF 보고서 다운로드 (A4 가로형)"
                      className="px-3 py-2 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 text-blue-600 dark:text-blue-400 border border-blue-200/80 dark:border-blue-800/60 rounded-xl text-xs font-bold active:scale-95 transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-xs"
                    >
                      {isExporting ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
                      <span>PDF 보고서</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadSettlementExcel}
                      disabled={isExporting}
                      title="정산현황 Excel 다운로드 (.xlsx)"
                      aria-label="정산현황 Excel 다운로드 (.xlsx)"
                      className="flex items-center justify-center p-2 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      {isExporting ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Summary Mini Stat Bar */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-2xl bg-blue-50/60 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/40">
                <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 block">조회기간 수입 합계</span>
                <span className="text-sm sm:text-base font-extrabold text-blue-700 dark:text-blue-300 font-mono mt-0.5 block">
                  {formatCurrency(unifiedSettlementSummary.totalIncome)}
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-rose-50/60 dark:bg-rose-900/20 border border-rose-100 dark:border-rose-900/40">
                <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 block">조회기간 지출 합계</span>
                <span className="text-sm sm:text-base font-extrabold text-rose-700 dark:text-rose-300 font-mono mt-0.5 block">
                  {formatCurrency(unifiedSettlementSummary.totalExpense)}
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-emerald-50/60 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40">
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">정산 순이익 (수입 - 지출)</span>
                <span className={cn(
                  "text-sm sm:text-base font-extrabold font-mono mt-0.5 block",
                  unifiedSettlementSummary.netProfit >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"
                )}>
                  {formatCurrency(unifiedSettlementSummary.netProfit)}
                </span>
              </div>
              <div className="p-3.5 rounded-2xl bg-amber-50/60 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/40">
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 block">미수금 합계 (별도)</span>
                <span className="text-sm sm:text-base font-extrabold text-amber-700 dark:text-amber-300 font-mono mt-0.5 block">
                  {formatCurrency(unifiedSettlementSummary.totalReceivable)}
                </span>
              </div>
            </div>

            {/* Unified Table */}
            <div className="overflow-x-auto rounded-2xl border border-neutral-100 dark:border-neutral-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-800/60 text-neutral-400 font-bold uppercase tracking-wider">
                    <th 
                      onClick={() => setUnifiedSortDirection(prev => prev === 'desc' ? 'asc' : 'desc')}
                      className="py-3 px-4 cursor-pointer select-none hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>날짜</span>
                        {unifiedSortDirection === 'desc' ? <ArrowDown size={12} className="text-blue-600" /> : <ArrowUp size={12} className="text-blue-600" />}
                      </div>
                    </th>
                    <th className="py-3 px-4">구분</th>
                    <th className="py-3 px-4">고객/업무명</th>
                    <th className="py-3 px-4">항목</th>
                    <th className="py-3 px-4 text-right">금액</th>
                    <th className="py-3 px-4 text-center">상태</th>
                    <th className="py-3 px-4">입금/지급일</th>
                    <th className="py-3 px-4">메모</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {unifiedSettlementItems.map((item, idx) => {
                    return (
                      <tr 
                        key={`unified-item-${item.id}-${idx}`}
                        className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 transition-colors"
                      >
                        {/* 날짜 */}
                        <td className="py-3 px-4 font-mono font-medium text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                          {item.date}
                        </td>

                        {/* 구분 */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={cn(
                            "text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1",
                            item.badgeStyle
                          )}>
                            <span className={cn(
                              "w-1.5 h-1.5 rounded-full",
                              item.type === 'income' ? "bg-blue-600" : item.type === 'expense' ? "bg-rose-600" : "bg-amber-600"
                            )} />
                            {item.displayTypeLabel}
                          </span>
                        </td>

                        {/* 고객/업무명 */}
                        <td className="py-3 px-4 font-medium text-neutral-900 dark:text-white max-w-[200px] truncate">
                          {item.taskId && onNavigateToTask ? (
                            <button
                              type="button"
                              onClick={() => onNavigateToTask(item.taskId!)}
                              className="text-left font-bold hover:underline hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer truncate max-w-full block"
                              title={item.customerOrTaskName}
                            >
                              {item.customerOrTaskName}
                            </button>
                          ) : (
                            <span title={item.customerOrTaskName} className="truncate block">
                              {item.customerOrTaskName}
                            </span>
                          )}
                        </td>

                        {/* 항목 */}
                        <td className="py-3 px-4 text-neutral-600 dark:text-neutral-400 max-w-[160px] truncate">
                          <span className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 font-medium">
                            {item.itemLabel}
                          </span>
                        </td>

                        {/* 금액 */}
                        <td className="py-3 px-4 text-right font-mono font-bold whitespace-nowrap">
                          <span className={cn(
                            item.type === 'income' ? "text-blue-600 dark:text-blue-400" :
                            item.type === 'expense' ? "text-rose-600 dark:text-rose-400" :
                            "text-amber-600 dark:text-amber-400"
                          )}>
                            {item.type === 'income' ? `+${formatCurrency(item.amount)}` :
                             item.type === 'expense' ? `-${formatCurrency(item.amount)}` :
                             formatCurrency(item.amount)}
                          </span>
                        </td>

                        {/* 상태 */}
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <span className={cn(
                            "text-[10px] font-bold px-2 py-0.5 rounded-full",
                            item.status === '완료' ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400" :
                            item.status === '예정' ? "bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400" :
                            item.status === '취소' ? "bg-neutral-100 dark:bg-neutral-800 text-neutral-400" :
                            "bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400"
                          )}>
                            {item.status}
                          </span>
                        </td>

                        {/* 입금/지급일 */}
                        <td className="py-3 px-4 font-mono text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                          {item.depositOrPaymentDate}
                        </td>

                        {/* 메모 */}
                        <td className="py-3 px-4 text-neutral-500 dark:text-neutral-400 max-w-[200px] truncate" title={item.memo}>
                          {item.memo}
                        </td>
                      </tr>
                    );
                  })}

                  {unifiedSettlementItems.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-14 text-center text-neutral-400 text-xs">
                        <Coins size={24} className="mx-auto mb-2 opacity-40" />
                        선택된 조건에 해당하는 상세내역이 없습니다.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Collapsible Employee Settlement (사원별 정산) Section */}
          <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden p-6 space-y-5">
            {/* Header with Collapsible toggle & Summary Badges */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-100 dark:border-neutral-800 pb-5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsEmployeeSettlementExpanded(prev => !prev)}
                  className="w-8 h-8 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-600 dark:text-neutral-300 transition-colors cursor-pointer"
                  aria-label="사원별 정산 접기/펼치기"
                >
                  {isEmployeeSettlementExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </button>
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-lg font-bold dark:text-white">사원별 정산</h3>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                      총 {employeeSettlementSummary.employees.length}명
                    </span>
                    {!employeeSettlementSummary.isRateValid && (
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 flex items-center gap-1">
                        <AlertCircle size={12} />
                        배분율 합계: {employeeSettlementSummary.totalDistributionRate}% (100% 불일치)
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                    기본 정산액(순이익 × 배분율) + 개인지출 환급액 = 최종 정산액
                  </p>
                </div>
              </div>

              {/* Download Option Toggle on Section Header */}
              <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200/80 dark:border-neutral-700/80 rounded-xl text-xs font-semibold text-neutral-700 dark:text-neutral-300 cursor-pointer select-none hover:bg-neutral-100 dark:hover:bg-neutral-700/60 transition-colors">
                <input
                  type="checkbox"
                  checked={includeEmployeeSettlement}
                  onChange={(e) => setIncludeEmployeeSettlement(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-blue-500 border-neutral-300 dark:border-neutral-700"
                />
                <span>보고서 다운로드 시 사원별 정산내역 포함</span>
              </label>
            </div>

            {isEmployeeSettlementExpanded && (
              <div className="space-y-4 animate-in fade-in duration-150">
                {/* Warning Alert if distribution rate is not 100% */}
                {!employeeSettlementSummary.isRateValid && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                    <AlertCircle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">사원 배분율 합계가 100%가 아닙니다 ({employeeSettlementSummary.totalDistributionRate}%)</p>
                      <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                        임의 보정을 수행하지 않으며, 정확한 정산을 위해 [관리자 설정 &gt; 직원관리]에서 각 사원의 배분율을 확인 및 조정해 주시기 바랍니다.
                      </p>
                    </div>
                  </div>
                )}

                {/* Notice for legacy expenses without confirmed expensePayerType / expensePayerId */}
                {employeeSettlementSummary.unidentifiedExpenseCount > 0 && (
                  <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/20 border border-indigo-200/80 dark:border-indigo-900/40 text-xs text-indigo-900 dark:text-indigo-200 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle size={16} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">
                          비용 부담자 미확인 기존 지출: {employeeSettlementSummary.unidentifiedExpenseCount}건 (합계 {formatCurrency(employeeSettlementSummary.unidentifiedExpenseAmount)})
                        </p>
                        <p className="text-[11px] text-indigo-700/90 dark:text-indigo-300/80 mt-0.5">
                          전체 사업 지출 집계에는 정상 포함되며, 기존 거래는 승인 전까지 자동 변경되지 않습니다. 신규 지출은 비용 부담자 UID 기준으로 정확히 집계됩니다.
                        </p>
                      </div>
                    </div>
                    {profile?.role === 'admin' && (
                      <button
                        type="button"
                        onClick={() => setIsAuditModalOpen(true)}
                        className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer shrink-0"
                      >
                        비용 부담자 검증 보기
                      </button>
                    )}
                  </div>
                )}

                {/* Employee Settlement Table */}
                <div className="overflow-x-auto rounded-2xl border border-neutral-100 dark:border-neutral-800">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-800/60 text-neutral-400 font-bold uppercase tracking-wider">
                        <th className="py-3 px-4">사원명</th>
                        <th className="py-3 px-4 text-center">배분율</th>
                        <th className="py-3 px-4 text-right">기본 정산액</th>
                        <th className="py-3 px-4 text-right">개인지출 환급액</th>
                        <th className="py-3 px-4 text-right">최종 정산액</th>
                        <th className="py-3 px-4">은행</th>
                        <th className="py-3 px-4">계좌번호</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                      {employeeSettlementSummary.employees.map((emp) => (
                        <tr key={`emp-settle-${emp.uid}`} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/50 transition-colors">
                          <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-white whitespace-nowrap">
                            {emp.name}
                          </td>
                          <td className="py-3.5 px-4 text-center font-mono font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                            {emp.distributionRate}%
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                            {formatCurrency(emp.baseSettlementAmount)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-medium text-rose-600 dark:text-rose-400 whitespace-nowrap">
                            {emp.personalExpenseAmount > 0 ? `+${formatCurrency(emp.personalExpenseAmount)}` : '0원'}
                            {emp.expenseCount > 0 && (
                              <span className="text-[10px] text-neutral-400 ml-1 font-normal">({emp.expenseCount}건)</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm whitespace-nowrap">
                            {formatCurrency(emp.finalSettlementAmount)}
                          </td>
                          <td className="py-3.5 px-4 text-neutral-600 dark:text-neutral-400 font-medium whitespace-nowrap">
                            {emp.bankName}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                            {emp.accountNumber}
                          </td>
                        </tr>
                      ))}
                      {employeeSettlementSummary.employees.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-neutral-400 text-xs">
                            등록된 사원 정보가 없습니다.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {employeeSettlementSummary.employees.length > 0 && (
                      <tfoot>
                        <tr className="border-t border-neutral-200 dark:border-neutral-700 bg-neutral-50/80 dark:bg-neutral-800/80 font-bold text-neutral-900 dark:text-white">
                          <td className="py-3.5 px-4">합계</td>
                          <td className="py-3.5 px-4 text-center font-mono text-blue-600 dark:text-blue-400">
                            {employeeSettlementSummary.totalDistributionRate}%
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono">
                            {formatCurrency(employeeSettlementSummary.totalBaseSettlement)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-rose-600 dark:text-rose-400">
                            {formatCurrency(employeeSettlementSummary.totalPersonalExpense)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-emerald-600 dark:text-emerald-400 text-sm">
                            {formatCurrency(employeeSettlementSummary.totalFinalSettlement)}
                          </td>
                          <td className="py-3.5 px-4 text-neutral-400 font-normal">-</td>
                          <td className="py-3.5 px-4 text-neutral-400 font-normal">-</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Transaction Create / Edit Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className={cn(
                    "w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white",
                    formData.type === 'income' ? "bg-blue-600" : "bg-rose-600"
                  )}>
                    {formData.type === 'income' ? <ArrowUpRight size={20} /> : <ArrowDownRight size={20} />}
                  </div>
                  <div>
                    <h3 className="text-lg font-bold dark:text-white">
                      {editingTransaction ? `${formData.type === 'income' ? '수입' : '지출'} 수정` : `신규 ${formData.type === 'income' ? '수입' : '지출'} 등록`}
                    </h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">금액 및 거래처 정보를 입력하세요.</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400 cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
                {/* Type Selection */}
                <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setFormData(prev => ({
                        ...prev,
                        type: 'income',
                        category: incomeCategories[0] || '계약금'
                      }));
                    }}
                    className={cn(
                      "flex-1 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer",
                      formData.type === 'income' ? "bg-blue-600 text-white shadow-sm" : "text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                    )}
                  >
                    수입 (Income)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormData(prev => ({
                        ...prev,
                        type: 'expense',
                        category: expenseCategories[0] || '기타 경비'
                      }));
                    }}
                    className={cn(
                      "flex-1 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer",
                      formData.type === 'expense' ? "bg-rose-600 text-white shadow-sm" : "text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                    )}
                  >
                    지출 (Expense)
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  {/* Date */}
                  <div>
                    <label className="block text-xs font-bold text-neutral-500 mb-1">거래일자 *</label>
                    <input
                      type="date"
                      required
                      value={formData.date}
                      onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                      className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
                    />
                  </div>

                  {/* Category */}
                  <div>
                    <label className="block text-xs font-bold text-neutral-500 mb-1">카테고리 *</label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white font-medium"
                    >
                      {(formData.type === 'income' ? incomeCategories : expenseCategories).map((cat, cIdx) => (
                        <option key={`form-fin-cat-${cat}-${cIdx}`} value={cat}>{cat}</option>
                      ))}
                      {formData.category && !(formData.type === 'income' ? incomeCategories : expenseCategories).includes(formData.category) && (
                        <option value={formData.category}>{formData.category} (기존)</option>
                      )}
                    </select>
                  </div>
                </div>

                {/* Amount */}
                <div>
                  <label className="block text-xs font-bold text-neutral-500 mb-1">금액 (원) *</label>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={formData.amount ? formData.amount.toLocaleString() : ''}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9]/g, '');
                        const num = raw ? parseInt(raw, 10) : 0;
                        setFormData(prev => ({ ...prev, amount: num }));
                      }}
                      placeholder="0"
                      className="w-full p-3 pl-8 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm font-extrabold text-neutral-900 dark:text-white"
                    />
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 font-bold">₩</span>
                  </div>
                  {formData.amount > 0 && (
                    <p className="text-[11px] text-blue-600 dark:text-blue-400 font-bold mt-1 text-right">
                      ₩{formData.amount.toLocaleString()}원 | {formatKoreanMoneyUnit(formData.amount)}
                    </p>
                  )}
                </div>

                {/* Optional Task Linking with Customer Search */}
                <div className="p-4 bg-neutral-50 dark:bg-neutral-850 rounded-2xl border border-neutral-200/80 dark:border-neutral-700/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
                      <Briefcase size={14} className="text-blue-600 dark:text-blue-400" />
                      업무 연동 (선택사항)
                    </label>
                    {(formData.taskId || selectedCustomer) && (
                      <button
                        type="button"
                        onClick={handleClearLinkage}
                        className="text-[11px] font-bold text-red-500 hover:text-red-700 dark:text-red-400 flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <RotateCcw size={12} />
                        연동 초기화
                      </button>
                    )}
                  </div>

                  {/* Step 1: Customer Selection */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-neutral-600 dark:text-neutral-400 flex items-center gap-1">
                        <User size={12} className="text-neutral-500" />
                        1. 고객 검색 및 선택
                      </label>
                      {selectedCustomer && (
                        <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold">
                          선택됨
                        </span>
                      )}
                    </div>

                    {!selectedCustomer ? (
                      <div className="relative">
                        <div className="relative flex items-center">
                          <Search size={14} className="absolute left-3 text-neutral-400 pointer-events-none" />
                          <input
                            type="text"
                            value={customerSearchTerm}
                            onChange={(e) => {
                              setCustomerSearchTerm(e.target.value);
                              setIsCustomerSearchFocused(true);
                            }}
                            onFocus={() => setIsCustomerSearchFocused(true)}
                            placeholder="고객명, 한글명, 연락처, 상호명으로 검색..."
                            className="w-full p-2.5 pl-8 pr-8 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          {customerSearchTerm && (
                            <button
                              type="button"
                              onClick={() => setCustomerSearchTerm('')}
                              className="absolute right-2.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 p-1"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>

                        {/* Customer Search Dropdown */}
                        {isCustomerSearchFocused && (
                          <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-2xl shadow-xl max-h-56 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800">
                            <div className="p-2 bg-neutral-50 dark:bg-neutral-800/80 text-[10px] font-bold text-neutral-500 flex justify-between items-center sticky top-0 backdrop-blur-sm">
                              <span>{customerSearchTerm ? `검색 결과 (${filteredCustomerCandidates.length}명)` : '고객 목록 (클릭하여 선택)'}</span>
                              <button
                                type="button"
                                onClick={() => setIsCustomerSearchFocused(false)}
                                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 font-normal text-[10px] px-1 cursor-pointer"
                              >
                                닫기
                              </button>
                            </div>
                            {filteredCustomerCandidates.length === 0 ? (
                              <div className="p-4 text-center text-xs text-neutral-400">
                                일치하는 고객이 없습니다.
                              </div>
                            ) : (
                              filteredCustomerCandidates.map((cust) => {
                                const displayName = (cust.nameKor && cust.nameKor.trim()) ? cust.nameKor : cust.name;
                                const subName = (cust.nameKor && cust.name && cust.nameKor !== cust.name) ? cust.name : '';
                                return (
                                  <button
                                    key={`cand-cust-${cust.id}`}
                                    type="button"
                                    onClick={() => {
                                      handleSelectCustomer(cust);
                                      setIsCustomerSearchFocused(false);
                                    }}
                                    className="w-full text-left p-2.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors flex items-center justify-between gap-2 group cursor-pointer"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-bold text-neutral-800 dark:text-neutral-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate">
                                          {displayName}
                                        </span>
                                        {subName && (
                                          <span className="text-[10px] text-neutral-400 truncate">
                                            ({subName})
                                          </span>
                                        )}
                                        {cust.companyName && (
                                          <span className="text-[10px] bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 px-1.5 py-0.5 rounded font-medium truncate">
                                            {cust.companyName}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 text-[10px] text-neutral-400 mt-0.5">
                                        {cust.phone && <span>{cust.phone}</span>}
                                        {cust.nationality && <span>{cust.nationality}</span>}
                                      </div>
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                                        cust.taskCount > 0 
                                          ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300' 
                                          : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
                                      }`}>
                                        업무 {cust.taskCount}건
                                      </span>
                                    </div>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Selected Customer Card */
                      <div className="p-3 bg-white dark:bg-neutral-900 border border-blue-200 dark:border-blue-900/60 rounded-xl flex items-center justify-between gap-2 shadow-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 font-bold text-xs">
                            <UserCheck size={16} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                                {selectedCustomer.nameKor || selectedCustomer.name}
                              </span>
                              {selectedCustomer.nameKor && selectedCustomer.name && selectedCustomer.nameKor !== selectedCustomer.name && (
                                <span className="text-[10px] text-neutral-400 truncate">
                                  ({selectedCustomer.name})
                                </span>
                              )}
                              {selectedCustomer.companyName && (
                                <span className="text-[10px] bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 px-1.5 py-0.5 rounded font-medium">
                                  {selectedCustomer.companyName}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[10px] text-neutral-500 dark:text-neutral-400">
                              {selectedCustomer.phone && <span>{selectedCustomer.phone}</span>}
                              <span className="text-blue-600 dark:text-blue-400 font-semibold">
                                등록 업무 {customerTasks.length}건
                              </span>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomer(null);
                            setCustomerSearchTerm('');
                            setFormData(prev => ({
                              ...prev,
                              taskId: '',
                              taskSerialNumber: '',
                              taskContent: ''
                            }));
                          }}
                          className="text-xs font-bold text-neutral-600 dark:text-neutral-400 hover:text-blue-600 dark:hover:text-blue-400 px-2 py-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shrink-0 cursor-pointer"
                        >
                          고객 변경
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Step 2: Customer's Tasks Selection */}
                  {selectedCustomer && (
                    <div className="space-y-1.5 pt-1">
                      <label className="block text-[11px] font-bold text-neutral-600 dark:text-neutral-400">
                        2. 해당 고객의 업무 선택 ({customerTasks.length}건)
                      </label>

                      {customerTasks.length === 0 ? (
                        <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                          <AlertCircle size={14} className="shrink-0 text-amber-600" />
                          <span>해당 고객으로 등록된 업무가 없습니다. (고객명만 거래에 연동됩니다)</span>
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                          {customerTasks.map((t) => {
                            const isSelected = formData.taskId === t.id;
                            return (
                              <button
                                key={`cust-task-${t.id}`}
                                type="button"
                                onClick={() => handleSelectTask(t.id)}
                                className={cn(
                                  "w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer",
                                  isSelected
                                    ? "bg-blue-50/90 dark:bg-blue-950/40 border-blue-400 dark:border-blue-600 ring-2 ring-blue-500/20 shadow-xs"
                                    : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 hover:border-neutral-300 dark:hover:border-neutral-600"
                                )}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 mb-1">
                                    <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                                      {t.serialNumber || '번호없음'}
                                    </span>
                                    <span className="text-xs font-bold text-neutral-800 dark:text-neutral-100 truncate">
                                      {getTaskContentLabel(t.taskContent, t.customTaskContent) || '업무'}
                                    </span>
                                    {t.status && (
                                      <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                                        {t.status}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-2">
                                    <span>총 수임료: <strong className="text-neutral-700 dark:text-neutral-200">{formatCurrency(t.totalFee || 0)}</strong></span>
                                    {(t.balance !== undefined && t.balance > 0) && (
                                      <span>(잔금: <strong className="text-rose-600 dark:text-rose-400">{formatCurrency(t.balance)}</strong>)</span>
                                    )}
                                  </div>
                                </div>

                                <div className="shrink-0 flex items-center">
                                  <div className={cn(
                                    "w-5 h-5 rounded-full flex items-center justify-center border transition-all",
                                    isSelected
                                      ? "bg-blue-600 border-blue-600 text-white shadow-xs"
                                      : "border-neutral-300 dark:border-neutral-600 text-transparent"
                                  )}>
                                    <Check size={12} strokeWidth={3} />
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Customer / Payee Name */}
                <div>
                  <label className="block text-xs font-bold text-neutral-500 mb-1">
                    {formData.type === 'income' ? '고객 / 입금자명' : '거래처 / 사용처'}
                  </label>
                  <input
                    type="text"
                    value={
                      formData.taskId || formData.customerId || editingTransaction?.counterpartyName
                        ? formData.counterpartyName
                        : formData.customerName
                    }
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      if (formData.taskId || formData.customerId || editingTransaction?.counterpartyName) {
                        setFormData({ ...formData, counterpartyName: nextVal });
                      } else {
                        setFormData({ ...formData, customerName: nextVal, counterpartyName: '' });
                      }
                    }}
                    placeholder={
                      (formData.taskId || formData.customerId) && formData.customerName
                        ? formData.customerName
                        : formData.type === 'income'
                          ? '예: 홍길동, (주)나무'
                          : '예: 다이소, 출입국관리사무소, 교보문고'
                    }
                    className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
                  />
                </div>

                {/* Expense Payer (지출 등록/수정 전용 필수 항목) */}
                {formData.type === 'expense' && (
                  <div>
                    <label className="block text-xs font-bold text-neutral-500 mb-1">
                      비용 부담자 <span className="text-rose-500">*</span>
                    </label>
                    <ExpensePayerSelect
                      users={contextUsers}
                      expensePayerType={formData.expensePayerType}
                      expensePayerId={formData.expensePayerId}
                      expensePayerName={formData.expensePayerName}
                      required={!editingTransaction}
                      onChange={(next) =>
                        setFormData((prev) => ({
                          ...prev,
                          expensePayerType: next.expensePayerType,
                          expensePayerId: next.expensePayerId,
                          expensePayerName: next.expensePayerName,
                        }))
                      }
                    />
                    <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1">
                      사원 선택 시 해당 사원의 개인지출 환급 정산에 고유 ID 기준으로 자동 집계됩니다.
                    </p>
                  </div>
                )}

                {/* Payment Method & Bank Account */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-500 mb-1">결제수단</label>
                    <select
                      value={formData.paymentMethod}
                      onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value as any })}
                      className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
                    >
                      <option value="bank_transfer">계좌이체</option>
                      <option value="card">신용/체크카드</option>
                      <option value="cash">현금</option>
                      <option value="other">기타</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-500 mb-1">
                      계좌 / 카드정보 <span className="font-normal text-neutral-400">(선택)</span>
                    </label>
                    <input
                      type="text"
                      value={formData.bankAccount}
                      onChange={(e) => setFormData({ ...formData, bankAccount: e.target.value })}
                      placeholder="예: 신한은행, 법인카드"
                      className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
                    />
                  </div>
                </div>

                {/* Memo */}
                <div>
                  <label className="block text-xs font-bold text-neutral-500 mb-1">메모 / 비고</label>
                  <textarea
                    rows={2}
                    value={formData.memo}
                    onChange={(e) => setFormData({ ...formData, memo: e.target.value })}
                    placeholder="상세 내역이나 특이사항을 적어주세요."
                    className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
                  />
                </div>

                {/* Actions */}
                <div className="pt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-3.5 rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-xs"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    className={cn(
                      "flex-1 text-white font-bold py-3.5 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 text-xs",
                      formData.type === 'income' ? "bg-blue-600 hover:bg-blue-700 shadow-blue-200 dark:shadow-none" : "bg-rose-600 hover:bg-rose-700 shadow-rose-200 dark:shadow-none"
                    )}
                  >
                    <Save size={16} />
                    저장하기
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {isDeleteConfirmOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-sm rounded-3xl p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 flex items-center justify-center mx-auto">
                <Trash2 size={24} />
              </div>
              <div>
                <h4 className="font-bold text-lg dark:text-white">거래 내역 삭제</h4>
                <p className="text-xs text-neutral-500 mt-1">이 거래 내역을 삭제하시겠습니까? 삭제된 내역은 정산에서 제외됩니다.</p>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => setIsDeleteConfirmOpen(false)}
                  className="flex-1 py-2.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-xl text-xs"
                >
                  취소
                </button>
                <button
                  onClick={handleDelete}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs shadow-md"
                >
                  삭제하기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Admin-only Read-Only Financial Data Verification Modal */}
      {profile?.role === 'admin' && (
        <FinanceDataAuditModal
          isOpen={isAuditModalOpen}
          onClose={() => setIsAuditModalOpen(false)}
          startDate={startDate}
          endDate={endDate}
          tasks={nonTestTasks}
          jobSeekers={nonTestJobSeekers as any[]}
          users={contextUsers}
          jobSeekersIsFull={jobSeekersIsFull}
          excludedTestUids={testAccountUids}
        />
      )}
    </div>
  );
}
