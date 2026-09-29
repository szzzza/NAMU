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
  ArrowDown
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  collection, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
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
import { FinancialTransaction, FinanceTab } from '../types/finance';
import { cn, formatCurrency, formatDate, formatKoreanMoneyUnit } from '../lib/utils';
import * as XLSX from 'xlsx';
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
  subscribeFinanceCategories
} from '../services/financeCategoryService';

export type { FinanceTab };

interface FinanceManagementProps {
  profile: UserProfile;
  activeSubTab?: FinanceTab;
  onNavigateSubTab?: (tab: FinanceTab) => void;
  onNavigateToTask?: (taskId: string) => void;
}

export default function FinanceManagement({
  profile,
  activeSubTab = 'income',
  onNavigateSubTab,
  onNavigateToTask
}: FinanceManagementProps) {
  const { 
    tasks: contextTasks, 
    customers: contextCustomers, 
    jobSeekers: contextJobSeekers,
    tasksIsFull,
    jobSeekersIsFull,
    subscribeTasks,
    subscribeJobSeekers
  } = useData();

  // State
  const [currentTab, setCurrentTab] = useState<FinanceTab>(activeSubTab);
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [loading, setLoading] = useState(true);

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

  // 재무관리는 정확한 전체 업무 데이터가 필요함
  // tasksIsFull === false 이면 subscribeTasks() 실행
  // 화면 이탈 시 listener 해제하되 읽어온 full cache는 Context에 유지
  useEffect(() => {
    if (!tasksIsFull) {
      const unsubscribe = subscribeTasks();
      return () => {
        unsubscribe();
      };
    }
  }, [tasksIsFull, subscribeTasks]);

  // 미수금 탭 진입 시 구직자 미수금 계산을 위해 구직자 데이터 필요 시 구독
  useEffect(() => {
    if (currentTab === 'receivables' && !jobSeekersIsFull) {
      const unsubscribe = subscribeJobSeekers();
      return () => {
        unsubscribe();
      };
    }
  }, [currentTab, jobSeekersIsFull, subscribeJobSeekers]);

  // Derived tasks, customers, jobSeekers from DataContext
  const tasks = useMemo(() => contextTasks.filter(t => !t.isDeleted), [contextTasks]);
  const customers = useMemo(() => (contextCustomers as Customer[]).filter(c => !(c as any).isDeleted), [contextCustomers]);
  const jobSeekers = useMemo(() => (contextJobSeekers as any[]).filter(s => !s.isDeleted), [contextJobSeekers]);

  // Filter States
  const [settlementViewMode, setSettlementViewMode] = useState<'table' | 'chart'>('chart');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().split('T')[0];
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

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<FinancialTransaction | null>(null);
  const [modalType, setModalType] = useState<'income' | 'expense'>('income');
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  // Form State
  const [formData, setFormData] = useState({
    type: 'income' as 'income' | 'expense',
    category: '',
    amount: 0,
    date: new Date().toISOString().split('T')[0],
    paymentMethod: 'bank_transfer' as 'cash' | 'bank_transfer' | 'card' | 'other',
    bankAccount: '',
    memo: '',
    taskId: '',
    taskSerialNumber: '',
    taskContent: '',
    customerId: '',
    customerName: '',
    customerNameKor: '',
    status: 'completed' as 'completed' | 'pending' | 'cancelled' | 'CANCELLED'
  });

  // Keep parent subTab in sync
  useEffect(() => {
    if (activeSubTab && activeSubTab !== currentTab) {
      setCurrentTab(activeSubTab);
    }
  }, [activeSubTab]);

  const handleTabChange = (tab: FinanceTab) => {
    setCurrentTab(tab);
    if (onNavigateSubTab) {
      onNavigateSubTab(tab);
    }
  };

  // Firestore Subscriptions (Transactions only - tasks, customers, and jobSeekers are reused from DataContext)
  useEffect(() => {
    // 1. Transactions subscription
    const qTx = query(
      collection(db, 'financial_transactions'),
      orderBy('date', 'desc')
    );
    const unsubTx = onSnapshot(qTx, (snap) => {
      const items = snap.docs
        .map(doc => ({ id: doc.id, ...doc.data() } as FinancialTransaction))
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
  }, []);

  // Quick Date Range Filter Presets
  const setDatePreset = (preset: 'thisMonth' | 'lastMonth' | 'thisQuarter' | 'thisYear' | 'all') => {
    const now = new Date();
    if (preset === 'thisMonth') {
      setStartDate(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]);
      setEndDate(new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0]);
    } else if (preset === 'lastMonth') {
      setStartDate(new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().split('T')[0]);
      setEndDate(new Date(now.getFullYear(), now.getMonth(), 0).toISOString().split('T')[0]);
    } else if (preset === 'thisQuarter') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      setStartDate(new Date(now.getFullYear(), qMonth, 1).toISOString().split('T')[0]);
      setEndDate(new Date(now.getFullYear(), qMonth + 3, 0).toISOString().split('T')[0]);
    } else if (preset === 'thisYear') {
      setStartDate(new Date(now.getFullYear(), 0, 1).toISOString().split('T')[0]);
      setEndDate(new Date(now.getFullYear(), 11, 31).toISOString().split('T')[0]);
    } else if (preset === 'all') {
      setStartDate('2020-01-01');
      setEndDate('2099-12-31');
    }
  };

  // Open modal for Create/Edit
  const handleOpenModal = (type: 'income' | 'expense', tx?: FinancialTransaction) => {
    setModalType(type);
    if (tx) {
      setEditingTransaction(tx);
      setFormData({
        type: tx.type,
        category: tx.category || (type === 'income' ? incomeCategories[0] : expenseCategories[0]),
        amount: tx.amount || 0,
        date: tx.date || new Date().toISOString().split('T')[0],
        paymentMethod: tx.paymentMethod || 'bank_transfer',
        bankAccount: tx.bankAccount || '',
        memo: tx.memo || '',
        taskId: tx.taskId || '',
        taskSerialNumber: tx.taskSerialNumber || '',
        taskContent: tx.taskContent || '',
        customerId: tx.customerId || '',
        customerName: tx.customerName || '',
        customerNameKor: tx.customerNameKor || '',
        status: tx.status || 'completed'
      });
    } else {
      setEditingTransaction(null);
      setFormData({
        type,
        category: type === 'income' ? incomeCategories[0] : expenseCategories[0],
        amount: 0,
        date: new Date().toISOString().split('T')[0],
        paymentMethod: 'bank_transfer',
        bankAccount: '',
        memo: '',
        taskId: '',
        taskSerialNumber: '',
        taskContent: '',
        customerId: '',
        customerName: '',
        customerNameKor: '',
        status: 'completed'
      });
    }
    setIsModalOpen(true);
  };

  // Handle Save
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.amount || formData.amount <= 0) {
      alert('금액을 올바르게 입력해주세요.');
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
        updatedAt: new Date().toISOString()
      };

      if (editingTransaction) {
        await updateDoc(doc(db, 'financial_transactions', editingTransaction.id), payload);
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
    try {
      await updateDoc(doc(db, 'financial_transactions', deleteTargetId), {
        isDeleted: true,
        updatedAt: new Date().toISOString()
      });
      setIsDeleteConfirmOpen(false);
      setDeleteTargetId(null);
    } catch (err) {
      console.error('Delete transaction error:', err);
      alert('삭제 중 오류가 발생했습니다.');
    }
  };

  // When a task is selected in modal, auto-fill customer info
  const handleSelectTask = (taskId: string) => {
    if (!taskId) {
      setFormData(prev => ({
        ...prev,
        taskId: '',
        taskSerialNumber: '',
        taskContent: '',
        customerId: '',
        customerName: '',
        customerNameKor: ''
      }));
      return;
    }
    const found = tasks.find(t => t.id === taskId);
    if (found) {
      const preferredName = (found.customerNameKor && found.customerNameKor.trim())
        ? found.customerNameKor.trim()
        : (found.customerName || '');
      setFormData(prev => ({
        ...prev,
        taskId: found.id,
        taskSerialNumber: found.serialNumber || '',
        taskContent: found.taskContent || '',
        customerId: found.customerId || '',
        customerName: preferredName,
        customerNameKor: found.customerNameKor || '',
        amount: prev.amount === 0 ? (found.balance || found.totalFee || 0) : prev.amount
      }));
    }
  };

  // Filtered Transactions
  const filteredTransactions = useMemo(() => {
    return transactions.filter(t => {
      // Tab matching
      if (currentTab === 'income' && t.type !== 'income') return false;
      if (currentTab === 'expense' && t.type !== 'expense') return false;
      
      // Date range
      if (startDate && t.date < startDate) return false;
      if (endDate && t.date > endDate) return false;

      // Category filter
      if (selectedCategory !== 'all' && t.category !== selectedCategory) return false;

      // Payment method
      if (selectedPaymentMethod !== 'all' && t.paymentMethod !== selectedPaymentMethod) return false;

      // Search term
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase().trim();
        const displayName = getDisplayCustomerName(t).toLowerCase();
        const matchName = (t.customerName || '').toLowerCase().includes(query) || displayName.includes(query);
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
  }, [transactions, currentTab, startDate, endDate, selectedCategory, selectedPaymentMethod, searchTerm]);

  // Sorted Filtered Transactions (Income / Expense)
  const sortedFilteredTransactions = useMemo(() => {
    return [...filteredTransactions].sort((a, b) => {
      let comparison = 0;
      if (sortField === 'date') {
        comparison = (a.date || '').localeCompare(b.date || '');
      } else if (sortField === 'category') {
        comparison = (a.category || '').localeCompare(b.category || '', 'ko');
      } else if (sortField === 'customer') {
        const nameA = (getDisplayCustomerName(a) || a.customerName || '').toLowerCase();
        const nameB = (getDisplayCustomerName(b) || b.customerName || '').toLowerCase();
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
    }> = [];
    const processedFeeIds = new Set<string>();

    // 1. Collect from Tasks
    tasks.forEach(t => {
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
              taskContent: t.taskContent || t.type || '업무',
              feeLabel: it.label || '미수금',
              amount: Number(it.amount) || 0,
              totalFee: t.totalFee || 0,
              paidFee: paid,
              dueDate: it.dueDate || it.date || '',
              unpaidStatus: '미수금',
              contractDate: t.contractDate || t.receptionDate || '',
              staffName: t.assignedStaffName || '미지정',
              feeItem: it,
              task: t
            });
          }
        });
      }
    });

    // 2. Collect from Foreign Job Seekers
    jobSeekers.forEach(s => {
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
              seeker: s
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
  }, [tasks, jobSeekers, searchTerm]);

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

  // Settlement (정산현황) Calculation
  const settlementStats = useMemo(() => {
    // Total Income in range
    const inRangeIncome = transactions
      .filter(t => t.type === 'income' && (!startDate || t.date >= startDate) && (!endDate || t.date <= endDate))
      .reduce((acc, cur) => acc + (cur.amount || 0), 0);

    // Total Expense in range
    const inRangeExpense = transactions
      .filter(t => t.type === 'expense' && (!startDate || t.date >= startDate) && (!endDate || t.date <= endDate))
      .reduce((acc, cur) => acc + (cur.amount || 0), 0);

    // Net Profit
    const netProfit = inRangeIncome - inRangeExpense;
    const profitMargin = inRangeIncome > 0 ? ((netProfit / inRangeIncome) * 100).toFixed(1) : '0';

    // Total Uncollected Receivables overall (Only sum user-added receivable fee items from Tasks and Job Seekers)
    const processedFeeIds = new Set<string>();
    let totalReceivables = 0;

    tasks.forEach(t => {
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

    jobSeekers.forEach(s => {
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
      
      const mIncome = transactions
        .filter(t => t.type === 'income' && t.date.startsWith(monthPrefix))
        .reduce((acc, cur) => acc + (cur.amount || 0), 0);
        
      const mExpense = transactions
        .filter(t => t.type === 'expense' && t.date.startsWith(monthPrefix))
        .reduce((acc, cur) => acc + (cur.amount || 0), 0);

      monthlyData.push({
        month: `${yyyy}.${mm}`,
        income: mIncome,
        expense: mExpense,
        net: mIncome - mExpense
      });
    }

    // Category breakdown
    const incomeByCategory: Record<string, number> = {};
    const expenseByCategory: Record<string, number> = {};

    transactions.forEach(t => {
      if ((!startDate || t.date >= startDate) && (!endDate || t.date <= endDate)) {
        if (t.type === 'income') {
          incomeByCategory[t.category] = (incomeByCategory[t.category] || 0) + t.amount;
        } else {
          expenseByCategory[t.category] = (expenseByCategory[t.category] || 0) + t.amount;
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
  }, [transactions, tasks, jobSeekers, startDate, endDate]);

  // Export to Excel
  const handleExportExcel = () => {
    let sheetData: any[] = [];
    let fileName = `재무관리_${currentTab}_${new Date().toISOString().split('T')[0]}.xlsx`;

    if (currentTab === 'income' || currentTab === 'expense') {
      sheetData = sortedFilteredTransactions.map(t => ({
        '구분': t.type === 'income' ? '수입' : '지출',
        '거래일자': t.date,
        '카테고리': t.category,
        '금액(원)': t.amount,
        '결제수단': t.paymentMethod === 'bank_transfer' ? '계좌이체' : t.paymentMethod === 'card' ? '카드' : t.paymentMethod === 'cash' ? '현금' : '기타',
        '고객명': t.type === 'income' ? getDisplayCustomerName(t) : (t.customerName || ''),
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
    } else if (currentTab === 'settlement') {
      sheetData = settlementStats.monthlyData.map(m => ({
        '년월': m.month,
        '총수입(원)': m.income,
        '총지출(원)': m.expense,
        '순이익(원)': m.net
      }));
    }

    const ws = XLSX.utils.json_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, currentTab);
    XLSX.writeFile(wb, fileName);
  };

  // Quick mark receivable item as collected (create income transaction & update itemizedFees in task / seeker)
  const handleCollectReceivable = async (item: typeof receivablesData[0]) => {
    const confirmCollect = window.confirm(
      `[${item.customerName}] 고객의 [${item.feeLabel}] 미수금 ${formatCurrency(item.amount)}원을 수납 처리하시겠습니까?\n수입 내역에 자동으로 등록되고 해당 카드의 미수금 항목이 수납 완료로 처리됩니다.`
    );
    if (!confirmCollect) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      
      // 1. Add Income Transaction
      await addDoc(collection(db, 'financial_transactions'), {
        type: 'income',
        category: item.sourceType === 'task' ? '업무 수임료 (미수금)' : '구직자 수임료 (미수금)',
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
            {/* 1. 수입 등록 */}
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

            {/* 2. 지출 등록 */}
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

            {/* 3. 엑셀 다운로드 */}
            <div className="relative group">
              <button
                type="button"
                onClick={handleExportExcel}
                aria-label="엑셀 다운로드"
                title="엑셀 다운로드"
                className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 active:scale-95 flex items-center justify-center shadow-sm transition-all cursor-pointer"
              >
                <Download size={18} className="stroke-[2.2]" />
              </button>
              <div className="pointer-events-none absolute -bottom-8 left-1/2 -translate-x-1/2 px-2.5 py-1 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-[11px] font-semibold rounded-md shadow-md whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-30">
                엑셀 다운로드
              </div>
            </div>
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
      {currentTab === 'income' && (
        <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold dark:text-white">수입 내역</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">총 {filteredTransactions.length}건의 수입이 조회되었습니다.</p>
            </div>
            <button
              onClick={() => handleOpenModal('income')}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Plus size={16} />
              수입 추가
            </button>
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
                      <span className="px-2.5 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg font-bold text-[11px]">
                        {tx.category}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-white">
                      {getDisplayCustomerName(tx)}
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
                        <button
                          onClick={() => handleOpenModal('income', tx)}
                          className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-400 hover:text-blue-600 transition-colors"
                          title="수정"
                        >
                          <Edit2 size={14} />
                        </button>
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
      {currentTab === 'expense' && (
        <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
            <div>
              <h3 className="text-lg font-bold dark:text-white">지출 내역</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">총 {filteredTransactions.length}건의 지출이 조회되었습니다.</p>
            </div>
            <button
              onClick={() => handleOpenModal('expense')}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Plus size={16} />
              지출 추가
            </button>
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
                      <span className="px-2.5 py-1 bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 rounded-lg font-bold text-[11px]">
                        {tx.category}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-white">
                      {tx.customerName || '-'}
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
                        <button
                          onClick={() => handleOpenModal('expense', tx)}
                          className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-neutral-400 hover:text-blue-600 transition-colors"
                          title="수정"
                        >
                          <Edit2 size={14} />
                        </button>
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
      {currentTab === 'receivables' && (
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
                {formatCurrency(receivablesData.reduce((acc, cur) => acc + cur.amount, 0))}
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
                      <span className={cn(
                        "px-2 py-0.5 rounded-md font-bold text-[10px]",
                        item.sourceType === 'task' 
                          ? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200 dark:border-blue-900/50"
                          : "bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400 border border-purple-200 dark:border-purple-900/50"
                      )}>
                        {item.sourceType === 'task' ? '업무' : '구직자'}
                      </span>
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
                      <button
                        onClick={() => handleCollectReceivable(item)}
                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                      >
                        완납 수납
                      </button>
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
      {currentTab === 'settlement' && (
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
                        category: incomeCategories[0] || '업무 수임료 (착수금)'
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

                {/* Optional Task Linking */}
                <div className="p-4 bg-neutral-50 dark:bg-neutral-800/40 rounded-2xl border border-neutral-100 dark:border-neutral-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                      <Briefcase size={14} className="text-blue-600" />
                      업무 연동 (선택사항)
                    </label>
                    {formData.taskId && (
                      <button
                        type="button"
                        onClick={() => handleSelectTask('')}
                        className="text-[10px] text-red-500 hover:underline"
                      >
                        연동 해제
                      </button>
                    )}
                  </div>

                  <select
                    value={formData.taskId}
                    onChange={(e) => handleSelectTask(e.target.value)}
                    className="w-full p-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
                  >
                    <option value="">연동할 업무를 선택하세요</option>
                    {tasks.map((t, tIdx) => (
                      <option key={t.id ? `fin-task-${t.id}-${tIdx}` : `fin-task-${tIdx}`} value={t.id}>
                        [{t.serialNumber || '번호없음'}] {(t.customerNameKor && t.customerNameKor.trim()) ? t.customerNameKor : t.customerName} - {t.taskContent || '업무'} (총 {formatCurrency(t.totalFee || 0)})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Customer / Payee Name */}
                <div>
                  <label className="block text-xs font-bold text-neutral-500 mb-1">
                    {formData.type === 'income' ? '고객 / 입금자명' : '거래처 / 사용처'}
                  </label>
                  <input
                    type="text"
                    value={formData.customerName}
                    onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                    placeholder={formData.type === 'income' ? '예: 홍길동, (주)나무' : '예: 다이소, 출입국관리사무소, 교보문고'}
                    className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white"
                  />
                </div>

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
                    <label className="block text-xs font-bold text-neutral-500 mb-1">계좌 / 카드정보</label>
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
    </div>
  );
}
