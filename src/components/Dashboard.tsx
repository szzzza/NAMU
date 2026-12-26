import React, { useEffect, useState, useMemo, useRef } from 'react';
import { fetchAuthenticatedApi } from '../utils/apiAuthClient';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  orderBy, 
  limit,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDoc,
  setDoc
} from 'firebase/firestore';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie
} from 'recharts';
import { 
  Users, 
  Briefcase, 
  TrendingUp, 
  Clock,
  AlertCircle,
  CheckCircle2,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Coins,
  Eye,
  EyeOff,
  Download,
  FileText,
  PhoneCall,
  ExternalLink,
  Receipt,
  Wallet,
  DollarSign
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useData } from '../contexts/DataContext';
import { firestoreReadManager } from '../services/firestoreReadManager';
import { UserProfile, Task, Customer, Announcement, SNSPost, DashboardSettings } from '../types';
import { formatCurrency, formatCompactKoreanMoney, formatSettlementMoneyWithFloor, formatDate, formatDateTime, cn, stripMarkdown, escapeMarkdownLists, getTaskCustomerDisplayName, isDateInMonth, parseDateToTime } from '../lib/utils';
import {
  calculateEmployeeSettlementAmounts,
  isExpenseAttributedToEmployee,
} from '../services/expensePayerService';
import {
  getPreviousMonthStr,
  buildCombinedDashboardFinanceTransactions,
  calculateDashboardCardSummary,
} from '../utils/dashboardStatsUtils';
import CalendarView from './CalendarView';
import ConfirmModal from './ConfirmModal';
import Toast from './Toast';
import { getMenuScope, getEffectiveCalendarViewMode } from '../utils/menuPermissionUtils';
import { Megaphone, Plus, X, Save, Trash2, Edit2, Share2, RefreshCw, User, Check } from 'lucide-react';
import Markdown from 'react-markdown';
import { parseDateTime } from './ContactScheduleSection';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

const ForeignJobSeekerDetailModal = React.lazy(() => import('./ForeignJobSeekerDetailModal'));
import {
  getFullStatusConfig,
  FullStatusConfig,
  TaskStatusItem,
  isTaskCompleted,
  DEFAULT_TASK_STATUSES,
} from '../services/jobSeekerStatusMappingService';
import { RolePermissionsMap, hasAnyFinanceAccess } from '../utils/menuPermissionUtils';
import { getTaskContentLabel } from '../utils/taskContentUtils';
import { getTestAccountUids, isTestRecord } from '../utils/testAccount';

interface DashboardProps {
  profile: UserProfile;
  theme: 'light' | 'dark';
  rolePermissionsMap?: RolePermissionsMap;
  onTaskClick: (taskId: string) => void;
  onCustomerClick: (customerId: string) => void;
  onViewAllTasks: () => void;
  setActiveNav: (nav: string) => void;
}

export default function Dashboard({ profile, theme, rolePermissionsMap, onTaskClick, onCustomerClick, onViewAllTasks, setActiveNav }: DashboardProps) {
  const { 
    users, 
    allUsers,
    tasks: allTasks, 
    customers, 
    jobSeekers,
    dashboardSummaryTasks,
    dashboardSummaryCustomers,
    dashboardSummaryJobSeekers,
    tasksIsFull,
    customersIsFull,
    jobSeekersIsFull,
    usersIsFull,
    tasksLoadError,
    customersLoadError,
    jobSeekersLoadError,
    usersLoadError,
    tasksLastLoadedAt,
    customersLastLoadedAt,
    jobSeekersLastLoadedAt,
    announcements, 
    snsPosts,
    subscribeTasks,
    subscribeCustomers,
    subscribeJobSeekers,
    retryCoreDataLoad,
  } = useData();

  const testAccountUids = useMemo(() => getTestAccountUids(allUsers), [allUsers]);
  const nonTestTasks = useMemo(
    () => allTasks.filter((t) => !isTestRecord(t as any, testAccountUids)),
    [allTasks, testAccountUids]
  );
  const nonTestSummaryTasks = useMemo(
    () => dashboardSummaryTasks.filter((t) => !isTestRecord(t as any, testAccountUids)),
    [dashboardSummaryTasks, testAccountUids]
  );
  const nonTestJobSeekers = useMemo(
    () => (jobSeekers || []).filter((s) => !isTestRecord(s as any, testAccountUids)),
    [jobSeekers, testAccountUids]
  );
  const nonTestSummaryJobSeekers = useMemo(
    () => (dashboardSummaryJobSeekers || []).filter((s) => !isTestRecord(s as any, testAccountUids)),
    [dashboardSummaryJobSeekers, testAccountUids]
  );
  const nonTestCustomers = useMemo(
    () => customers.filter((c) => !isTestRecord(c as any, testAccountUids)),
    [customers, testAccountUids]
  );
  const nonTestSummaryCustomers = useMemo(
    () => dashboardSummaryCustomers.filter((c) => !isTestRecord(c as any, testAccountUids)),
    [dashboardSummaryCustomers, testAccountUids]
  );

  // 대시보드 마운트 시 고객·업무·구직자 전체 데이터를 1회 불러오기 (이미 구독 중이면 기존 세션 캐시 재사용)
  useEffect(() => {
    firestoreReadManager.setScreen('Dashboard');
    subscribeCustomers();
    subscribeTasks();
    subscribeJobSeekers();
  }, [subscribeCustomers, subscribeTasks, subscribeJobSeekers, profile.uid, usersIsFull]);

  const [recentTasks, setRecentTasks] = useState<Task[]>([]);
  const [expiringVisas, setExpiringVisas] = useState<Customer[]>([]);
  const [upcomingSubmissionDeadlines, setUpcomingSubmissionDeadlines] = useState<Task[]>([]);
  const [upcomingSNS, setUpcomingSNS] = useState<SNSPost[]>([]);
  const [taskStatusData, setTaskStatusData] = useState<any[]>([]);
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string | null>(null);
  const [taskStatuses, setTaskStatuses] = useState<TaskStatusItem[]>([]);
  const [statusConfig, setStatusConfig] = useState<FullStatusConfig | null>(null);
  const [statusConfigLoaded, setStatusConfigLoaded] = useState(false);
  const [statusConfigError, setStatusConfigError] = useState(false);
  const [statusConfigRetryNonce, setStatusConfigRetryNonce] = useState(0);

  useEffect(() => {
    let active = true;
    const loadTaskStatuses = async () => {
      setStatusConfigError(false);
      try {
        const config = await getFullStatusConfig();
        if (!active) return;
        setStatusConfig(config);
        if (Array.isArray(config.taskStatuses) && config.taskStatuses.length > 0) {
          setTaskStatuses(config.taskStatuses);
        }
        setStatusConfigLoaded(true);
      } catch (e) {
        console.error('Failed to load status config in Dashboard:', e);
        if (active) {
          setStatusConfigError(true);
        }
      }
    };
    loadTaskStatuses();
    return () => {
      active = false;
    };
  }, [statusConfigRetryNonce]);
  
  const [dashboardSettings, setDashboardSettings] = useState<DashboardSettings>(() => {
    let cachedName: string | undefined;
    try {
      cachedName = localStorage.getItem('cached_company_name') || undefined;
    } catch {}
    return {
      companyName: cachedName,
      visaExpiryMonths: 3,
      deadlineDays: 3,
      snsDays: 7,
      hikoreaShortcuts: [
        { id: "1", title: "전자민원", url: "https://www.hikorea.go.kr/cvlappl/CvlapplStep1.pt" },
        { id: "2", title: "방문예약", url: "https://www.hikorea.go.kr/resv/ResvIntroR.pt" }
      ]
    };
  });

  useEffect(() => {
    const fetchDashboardSettings = async () => {
      try {
        const data = await firestoreReadManager.getDocOrFetch<any>(
          'admin_settings:dashboard',
          doc(db, 'admin_settings', 'dashboard'),
          { source: 'Dashboard:settings', ttlMs: 10 * 60 * 1000 }
        );
        if (data) {
          setDashboardSettings({
            companyName: data.companyName,
            visaExpiryMonths: data.visaExpiryMonths ?? 3,
            deadlineDays: data.deadlineDays ?? 3,
            snsDays: data.snsDays ?? 7,
            hikoreaShortcuts: data.hikoreaShortcuts || [
              { id: "1", title: "전자민원", url: "https://www.hikorea.go.kr/cvlappl/CvlapplStep1.pt" },
              { id: "2", title: "방문예약", url: "https://www.hikorea.go.kr/resv/ResvIntroR.pt" }
            ]
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, 'admin_settings/dashboard');
      }
    };
    fetchDashboardSettings();
  }, []);
  
  // Announcement Modal States
  const [isAnnouncementModalOpen, setIsAnnouncementModalOpen] = useState(false);
  const [viewingAnnouncement, setViewingAnnouncement] = useState<Announcement | null>(null);
  const [isSNSModalOpen, setIsSNSModalOpen] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<Announcement | null>(null);
  const [selectedSNSPost, setSelectedSNSPost] = useState<SNSPost | null>(null);
  const [announcementFormData, setAnnouncementFormData] = useState({ title: '', content: '', isPinned: false });
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [saveConfirm, setSaveConfirm] = useState(false);
  const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' } | null>(null);

  // New states for month filter and collapsible sections
  const [selectedMonth, setSelectedMonth] = useState<string>(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [dbTransactions, setDbTransactions] = useState<any[]>([]);
  const [financeTxLoaded, setFinanceTxLoaded] = useState(false);
  const [financeTxError, setFinanceTxError] = useState(false);
  const [financeTxLastLoadedAt, setFinanceTxLastLoadedAt] = useState<number | null>(null);
  const [financeTxRetryNonce, setFinanceTxRetryNonce] = useState(0);
  const [isSettlementDetailModalOpen, setIsSettlementDetailModalOpen] = useState(false);
  const [settlementModalTab, setSettlementModalTab] = useState<'myExpenses' | 'allExpenses' | 'allIncome'>('myExpenses');

  const canViewRevenueCard = useMemo(() => {
    if (profile.permissions?.dashboardCards && typeof profile.permissions.dashboardCards.revenue === 'boolean') {
      return profile.permissions.dashboardCards.revenue;
    }
    return profile.role === 'admin';
  }, [profile]);

  const canAccessFinanceMenu = useMemo(
    () => hasAnyFinanceAccess(profile, rolePermissionsMap),
    [profile, rolePermissionsMap]
  );

  // Firestore query listener for financial_transactions (only when revenue card is enabled; session-persistent to reuse cache)
  useEffect(() => {
    if (!canViewRevenueCard) {
      setDbTransactions([]);
      setFinanceTxLoaded(true);
      setFinanceTxError(false);
      setFinanceTxLastLoadedAt(null);
      return;
    }

    const lastMonthStr = getPreviousMonthStr(selectedMonth);
    const rangeStart = `${lastMonthStr}-01`;
    const rangeEnd = `${selectedMonth}-31\uf8ff`;
    const queryKey = `finance_tx:range:${rangeStart}:${rangeEnd}`;

    const hasCached = firestoreReadManager.hasCachedData(queryKey);
    if (!hasCached) {
      setDbTransactions([]);
      setFinanceTxLoaded(false);
    }
    setFinanceTxError(false);

    const qTx = query(
      collection(db, 'financial_transactions'),
      where('date', '>=', rangeStart),
      where('date', '<=', rangeEnd),
      orderBy('date', 'desc')
    );

    const unsub = firestoreReadManager.registerQueryListener(
      queryKey,
      qTx,
      (allTransactions) => {
        setDbTransactions(allTransactions || []);
        setFinanceTxLoaded(true);
        setFinanceTxError(false);
        setFinanceTxLastLoadedAt(firestoreReadManager.getCacheTimestamp(queryKey) ?? Date.now());
      },
      (err) => {
        console.warn('[Dashboard] financial_transactions subscription error:', err);
        setFinanceTxError(true);
        setFinanceTxLoaded(false);
      },
      { source: 'Dashboard:financialTransactions', isSessionPersistent: true }
    );

    return () => unsub();
  }, [selectedMonth, canViewRevenueCard, financeTxRetryNonce]);

  const isCoreDataReady =
    customersIsFull && tasksIsFull && jobSeekersIsFull && usersIsFull && statusConfigLoaded;
  const hasCoreDataError =
    (!customersIsFull && customersLoadError) ||
    (!tasksIsFull && tasksLoadError) ||
    (!jobSeekersIsFull && jobSeekersLoadError) ||
    (!usersIsFull && usersLoadError) ||
    (!statusConfigLoaded && statusConfigError);

  const isRevenueCardReady = isCoreDataReady && financeTxLoaded;
  const hasRevenueCardError = hasCoreDataError || (!financeTxLoaded && financeTxError);

  const handleRetryDashboardData = () => {
    retryCoreDataLoad();
    if (!statusConfigLoaded) {
      setStatusConfigError(false);
      setStatusConfigRetryNonce((prev) => prev + 1);
    }
    if (canViewRevenueCard && !financeTxLoaded) {
      setFinanceTxError(false);
      setFinanceTxRetryNonce((prev) => prev + 1);
    }
  };

  const lastDataUpdatedAt = useMemo(() => {
    const timestamps = [
      tasksLastLoadedAt,
      customersLastLoadedAt,
      jobSeekersLastLoadedAt,
      canViewRevenueCard ? financeTxLastLoadedAt : null,
    ].filter((ts): ts is number => typeof ts === 'number' && ts > 0);
    if (timestamps.length === 0) return null;
    return Math.max(...timestamps);
  }, [
    tasksLastLoadedAt,
    customersLastLoadedAt,
    jobSeekersLastLoadedAt,
    canViewRevenueCard,
    financeTxLastLoadedAt,
  ]);

  // Combine dbTransactions with full Tasks & JobSeekers itemizedFees
  const combinedFinanceTransactions = useMemo(
    () =>
      buildCombinedDashboardFinanceTransactions({
        dbTransactions,
        tasks: nonTestTasks,
        jobSeekers: nonTestJobSeekers,
        testAccountUids,
      }),
    [dbTransactions, nonTestTasks, nonTestJobSeekers, testAccountUids]
  );

  // Single UI-independent card summary calculation (portable to a future server summary endpoint)
  const cardSummary = useMemo(
    () =>
      calculateDashboardCardSummary({
        customers,
        tasks: allTasks,
        jobSeekers,
        dbTransactions,
        users,
        allUsers,
        profile,
        selectedMonth,
        taskStatuses,
        statusConfig,
        rolePermissionsMap,
      }),
    [
      customers,
      allTasks,
      jobSeekers,
      dbTransactions,
      users,
      allUsers,
      profile,
      selectedMonth,
      taskStatuses,
      statusConfig,
      rolePermissionsMap,
    ]
  );

  const stats = cardSummary;
  const monthlyExpense = cardSummary.monthlyExpense;
  const myMonthlyExpense = cardSummary.myMonthlyExpense;
  const expectedSalary = cardSummary.expectedSalary;

  // Derived detail lists for settlement modal
  const curUserName = (profile?.displayName || (profile as any)?.name || '').trim();

  // 1. My Expense Settlement Items (본인 귀속 지출정산 내역 — 공통 귀속 판단 함수 사용)
  const myExpenseItems = useMemo(() => {
    if (!profile?.uid) return [];
    return combinedFinanceTransactions.filter((data: any) => {
      if (!data.date || !data.date.startsWith(selectedMonth)) return false;
      return isExpenseAttributedToEmployee(data, profile.uid, users || [], 'TRANSITION_COMPAT');
    });
  }, [combinedFinanceTransactions, selectedMonth, profile?.uid, users]);

  // 2. All Monthly Expenses (당월 전체 지출 내역)
  const curMonthExpenseItems = useMemo(() => {
    return combinedFinanceTransactions.filter((data: any) => {
      const isExp = data.type === 'expense' || data.type === 'refund' || data.incomeType === '환불/매출조정' || data.category?.includes('환불');
      return (
        !data.isDeleted &&
        data.status !== 'CANCELLED' &&
        data.status !== 'cancelled' &&
        data.status !== '취소' &&
        data.status !== 'CANCEL' &&
        data.isActive !== false &&
        isExp &&
        data.date &&
        data.date.startsWith(selectedMonth)
      );
    });
  }, [combinedFinanceTransactions, selectedMonth]);

  // 3. All Monthly Income (당월 전체 수입 내역)
  const curMonthIncomeItems = useMemo(() => {
    return combinedFinanceTransactions.filter((data: any) => {
      const isRef = data.type === 'refund' || data.incomeType === '환불/매출조정' || data.category?.includes('환불');
      return (
        !data.isDeleted &&
        data.status !== 'CANCELLED' &&
        data.status !== 'cancelled' &&
        data.status !== '취소' &&
        data.status !== 'CANCEL' &&
        data.isActive !== false &&
        data.type === 'income' &&
        !isRef &&
        data.date &&
        data.date.startsWith(selectedMonth)
      );
    });
  }, [combinedFinanceTransactions, selectedMonth]);

  const [contactReminders, setContactReminders] = useState<any[]>([]);
  const [isContactReminderExpanded, setIsContactReminderExpanded] = useState(true);
  const [selectedSeekerIdForModal, setSelectedSeekerIdForModal] = useState<string | null>(null);

  const [isVisaExpanded, setIsVisaExpanded] = useState(false);
  const [isSubmissionDeadlineExpanded, setIsSubmissionDeadlineExpanded] = useState(false);
  const [isSNSExpanded, setIsSNSExpanded] = useState(false);
  
  const [isSalaryHidden, setIsSalaryHidden] = useState(() => {
    return localStorage.getItem('isSalaryHidden') === 'true';
  });

  const [hikoreaNotices, setHikoreaNotices] = useState<any[]>([]);
  const [hikoreaManuals, setHikoreaManuals] = useState<any[]>([]);
  const [hikoreaLastFetchTime, setHikoreaLastFetchTime] = useState<number | null>(null);
  const [isHikoreaOpen, setIsHikoreaOpen] = useState(true);
  const [isManualsDropdownOpen, setIsManualsDropdownOpen] = useState(false);
  const [isShortcutsDropdownOpen, setIsShortcutsDropdownOpen] = useState(false);
  const [isRefreshingHikorea, setIsRefreshingHikorea] = useState(false);
  const isFetchingHikoreaRef = useRef(false);

  // 출입국·외국인정책본부 보도자료 State
  const [immigrationPressItems, setImmigrationPressItems] = useState<{
    id: string;
    title: string;
    department: string;
    date: string;
    detailUrl: string;
  }[]>(() => {
    try {
      const cachedStr = localStorage.getItem('immigrationPress_frontend_cache');
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        if (Array.isArray(parsed.items) && parsed.items.length > 0) return parsed.items;
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [isImmigrationPressOpen, setIsImmigrationPressOpen] = useState(true);
  const [isRefreshingImmigrationPress, setIsRefreshingImmigrationPress] = useState(false);
  const [isImmigrationPressLoading, setIsImmigrationPressLoading] = useState(false);
  const [immigrationPressError, setImmigrationPressError] = useState<string | null>(null);
  const [immigrationPressLastFetchTime, setImmigrationPressLastFetchTime] = useState<number | null>(() => {
    try {
      const cachedStr = localStorage.getItem('immigrationPress_frontend_cache');
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        return parsed.lastFetchTime || null;
      }
    } catch (e) {}
    return null;
  });

  const DEFAULT_IMMIGRATION_PRESS_FALLBACK = [
    {
      id: "1",
      title: "출입국·외국인정책본부 보도자료 바로가기",
      department: "출입국·외국인정책본부",
      date: new Date().toISOString().split("T")[0].replace(/-/g, "."),
      detailUrl: "https://www.immigration.go.kr/immigration/1502/subview.do",
    }
  ];

  const formatHikoreaTimestamp = (ts: number | null) => {
    if (!ts) return '';
    const d = new Date(ts);
    const yy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${yy}.${mm}.${dd}. ${hh}:${min}`;
  };

  const fetchHikorea = async (force: boolean = false) => {
    if (isFetchingHikoreaRef.current) return;
    isFetchingHikoreaRef.current = true;
    setIsRefreshingHikorea(true);
    try {
      let hasCachedData = false;
      let cachedLocalManuals: any[] = hikoreaManuals;
      let cachedLocalNotices: any[] = hikoreaNotices;
      let cachedLocalLastFetchTime: number | null = hikoreaLastFetchTime;

      if (!force) {
        try {
          const cacheDoc = await getDoc(doc(db, 'system_cache', 'hikorea'));
          if (cacheDoc.exists()) {
            const data = cacheDoc.data();
            if (data) {
              if (Array.isArray(data.notices) && data.notices.length > 0) {
                const sliced = data.notices.slice(0, 5);
                setHikoreaNotices(sliced);
                cachedLocalNotices = sliced;
                hasCachedData = true;
              }
              if (Array.isArray(data.manuals) && data.manuals.length > 0) {
                setHikoreaManuals(data.manuals);
                cachedLocalManuals = data.manuals;
                hasCachedData = true;
              }
              if (typeof data.lastFetchTime === 'number') {
                setHikoreaLastFetchTime(data.lastFetchTime);
                cachedLocalLastFetchTime = data.lastFetchTime;
              } else if (hasCachedData && typeof data.timestamp === 'number') {
                setHikoreaLastFetchTime(data.timestamp);
                cachedLocalLastFetchTime = data.timestamp;
              }
            }
          }
        } catch (e) {
          handleFirestoreError(e, OperationType.GET, 'system_cache/hikorea');
        }

        const cachedStr = localStorage.getItem('hikoreaNotices_frontend_cache');
        if (!hasCachedData && cachedStr) {
          try {
            const cached = JSON.parse(cachedStr);
            if (cached?.notices && Array.isArray(cached.notices) && cached.notices.length > 0) {
              setHikoreaNotices(cached.notices);
              cachedLocalNotices = cached.notices;
              hasCachedData = true;
            }
            if (cached?.manuals && Array.isArray(cached.manuals) && cached.manuals.length > 0) {
              setHikoreaManuals(cached.manuals);
              cachedLocalManuals = cached.manuals;
              hasCachedData = true;
            }
            if (typeof cached?.lastFetchTime === 'number') {
              setHikoreaLastFetchTime(cached.lastFetchTime);
              cachedLocalLastFetchTime = cached.lastFetchTime;
            }
          } catch {}
        }
      }

      const res = await fetchAuthenticatedApi(`/api/hikorea-notices${force ? '?force=true' : ''}`);
      if (res.ok) {
        const text = await res.text();
        let data: any = null;
        try {
          data = JSON.parse(text);
        } catch {
          console.warn('[HiKorea Notices] Received non-JSON response from server:', text.slice(0, 100));
        }

        if (data) {
          const notices = Array.isArray(data.notices) ? data.notices : [];
          const manuals = Array.isArray(data.manuals) ? data.manuals : [];
          const fetchTime = typeof data.lastFetchTime === 'number' ? data.lastFetchTime : null;
          const noticesUpdated = Boolean(data.noticesUpdated);
          const manualsUpdated = Boolean(data.manualsUpdated);

          const nextNotices = notices.length > 0 ? notices.slice(0, 5) : cachedLocalNotices;
          const nextManuals = manuals.length > 0 ? manuals : cachedLocalManuals;
          const nextLastFetchTime =
            fetchTime !== null ? fetchTime : cachedLocalLastFetchTime;

          if (notices.length > 0) {
            setHikoreaNotices(nextNotices);
          }
          if (manuals.length > 0) {
            setHikoreaManuals(nextManuals);
          }
          if (nextLastFetchTime !== null) {
            setHikoreaLastFetchTime(nextLastFetchTime);
          }

          try {
            localStorage.setItem(
              'hikoreaNotices_frontend_cache',
              JSON.stringify({
                notices: nextNotices,
                manuals: nextManuals,
                lastFetchTime: nextLastFetchTime,
              })
            );
          } catch {}

          // Persist fresh updates to Firestore only when server actually fetched new data (never overwrite with empty/stale fallback)
          if (noticesUpdated || manualsUpdated) {
            try {
              const checkedAt = typeof data.lastCheckedAt === 'number' ? data.lastCheckedAt : Date.now();
              const cacheWrite: Record<string, any> = {
                lastCheckedAt: checkedAt,
              };
              if (noticesUpdated) {
                cacheWrite.notices = nextNotices;
              }
              if (manualsUpdated) {
                cacheWrite.manuals = nextManuals;
              }
              if (nextLastFetchTime !== null) {
                cacheWrite.lastFetchTime = nextLastFetchTime;
                cacheWrite.timestamp = nextLastFetchTime;
              }
              await setDoc(doc(db, 'system_cache', 'hikorea'), cacheWrite, { merge: true });
            } catch (e) {
              handleFirestoreError(e, OperationType.WRITE, 'system_cache/hikorea');
            }
          }
        }
      }
    } catch (err: any) {
      console.warn('Failed to fetch HiKorea notices:', err);
    } finally {
      isFetchingHikoreaRef.current = false;
      setIsRefreshingHikorea(false);
    }
  };

  const fetchImmigrationPress = async (force: boolean = false) => {
    try {
      if (force) {
        setIsRefreshingImmigrationPress(true);
      } else {
        setIsImmigrationPressLoading(true);
      }
      setImmigrationPressError(null);

      let hasFreshData = false;
      let currentCacheFetchTime = 0;

      if (!force) {
        // 1. Try Firestore single doc cache (system_cache/immigration_press)
        try {
          const cacheDoc = await getDoc(doc(db, 'system_cache', 'immigration_press'));
          if (cacheDoc.exists()) {
            const data = cacheDoc.data();
            if (data && Array.isArray(data.items) && data.items.length > 0) {
              setImmigrationPressItems(data.items.slice(0, 5));
              const lastFetch = data.fetchedAt || data.lastFetchTime || null;
              if (lastFetch) {
                setImmigrationPressLastFetchTime(lastFetch);
                currentCacheFetchTime = lastFetch;
              }
              hasFreshData = true;
            }
          }
        } catch (e) {
          handleFirestoreError(e, OperationType.GET, 'system_cache/immigration_press');
        }

        // 2. Try localStorage cache
        const cachedStr = localStorage.getItem('immigrationPress_frontend_cache');
        if (!hasFreshData && cachedStr) {
          try {
            const cached = JSON.parse(cachedStr);
            if (cached.items && Array.isArray(cached.items) && cached.items.length > 0) {
              setImmigrationPressItems(cached.items.slice(0, 5));
              if (cached.lastFetchTime && cached.lastFetchTime > currentCacheFetchTime) {
                setImmigrationPressLastFetchTime(cached.lastFetchTime);
                currentCacheFetchTime = cached.lastFetchTime;
              }
              hasFreshData = true;
            }
          } catch (e) {}
        }
      }

      // 3. Fetch from API endpoint /api/hikorea-notices?source=immigrationPress
      const res = await fetchAuthenticatedApi(`/api/hikorea-notices?source=immigrationPress${force ? '&force=true' : ''}`);
      if (res.ok) {
        const text = await res.text();
        let data: any = null;
        try {
          data = JSON.parse(text);
        } catch (jsonErr) {
          console.warn('[Immigration Press] Received non-JSON response from server:', text.slice(0, 100));
        }

        if (data && Array.isArray(data.items) && data.items.length > 0) {
          const items = data.items.slice(0, 5);
          const fetchTime = data.lastFetchTime || Date.now();
          setImmigrationPressItems(items);
          setImmigrationPressLastFetchTime(fetchTime);

          try {
            localStorage.setItem('immigrationPress_frontend_cache', JSON.stringify({
              items,
              lastFetchTime: fetchTime,
            }));
          } catch (e) {}
        } else if (!hasFreshData) {
          setImmigrationPressItems(DEFAULT_IMMIGRATION_PRESS_FALLBACK);
        }
      } else {
        if (!hasFreshData) {
          setImmigrationPressItems(DEFAULT_IMMIGRATION_PRESS_FALLBACK);
        }
      }
    } catch (err: any) {
      console.warn('Failed to fetch Immigration press releases:', err);
      if (immigrationPressItems.length === 0) {
        setImmigrationPressItems(DEFAULT_IMMIGRATION_PRESS_FALLBACK);
      }
    } finally {
      setIsRefreshingImmigrationPress(false);
      setIsImmigrationPressLoading(false);
    }
  };

  useEffect(() => {
    fetchHikorea();
    fetchImmigrationPress();
  }, []);

  const toggleSalaryVisibility = () => {
    const newState = !isSalaryHidden;
    setIsSalaryHidden(newState);
    localStorage.setItem('isSalaryHidden', String(newState));
  };

  const changeMonth = (delta: number) => {
    const [year, month] = selectedMonth.split('-').map(Number);
    const date = new Date(year, month - 1 + delta);
    setSelectedMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
  };

  const adminIds = useMemo(() => 
    users.filter(u => u.role === 'admin').map(u => u.uid),
    [users]
  );

  // 만료 예정 비자 목록 (전체 고객 데이터 사용, 테스트 계정 기록 제외)
  useEffect(() => {
    const sourceCustomers = customersIsFull ? nonTestCustomers : nonTestSummaryCustomers;
    const customersViewMode = getMenuScope(profile, 'customer-list', { rolePermissionsMap });
    let viewableCustomers = sourceCustomers;
    
    if (customersViewMode === 'own') {
      const ownCustomerKeys = nonTestTasks
        .filter(t => t.assignedStaffId === profile.uid)
        .map(t => `${t.customerName}_${t.customerContact}`);
      viewableCustomers = sourceCustomers.filter(c => ownCustomerKeys.includes(`${c.name}_${c.contact}`));
    }

    const threeMonthsFromNow = new Date();
    threeMonthsFromNow.setMonth(threeMonthsFromNow.getMonth() + (dashboardSettings.visaExpiryMonths || 3));
    
    const expiring = viewableCustomers.filter(c => 
      c.type === 'foreigner' && 
      c.visaExpiryDate && 
      new Date(c.visaExpiryDate) <= threeMonthsFromNow &&
      new Date(c.visaExpiryDate) >= new Date()
    ).sort((a, b) => new Date(a.visaExpiryDate!).getTime() - new Date(b.visaExpiryDate!).getTime());
    
    setExpiringVisas(expiring);
  }, [nonTestCustomers, nonTestSummaryCustomers, customersIsFull, nonTestTasks, profile, dashboardSettings.visaExpiryMonths, rolePermissionsMap]);

  // 5. 최근 업무, 마감일정, 상태 분포 (요약 데이터 또는 전체 데이터 사용, 테스트 계정 기록 제외)
  useEffect(() => {
    const sourceTasks = tasksIsFull ? nonTestTasks : nonTestSummaryTasks;
    const tasksViewMode = getMenuScope(profile, 'task-list', { rolePermissionsMap });
    const viewableTasks = tasksViewMode === 'all' ? sourceTasks : sourceTasks.filter(t => t.assignedStaffId === profile.uid);
    const currentStatuses = taskStatuses.length > 0 ? taskStatuses : DEFAULT_TASK_STATUSES;

    // Submission Deadlines
    const threeDaysFromNow = new Date();
    threeDaysFromNow.setDate(threeDaysFromNow.getDate() + (dashboardSettings.deadlineDays || 3));

    const submissionDeadlines = viewableTasks.filter(t => {
      if (t.isDeleted) return false;
      
      // Check main submissionDeadline
      const deadlineDate = t.submissionDeadline ? new Date(t.submissionDeadline) : null;
      const isMainDeadlineSoon = deadlineDate && deadlineDate >= new Date() && deadlineDate <= threeDaysFromNow;
      
      // Check schedules for 'deadline' type
      const hasSoonSchedule = t.schedules?.some(s => {
        if (s.type !== 'deadline' || s.completed) return false;
        const sDate = new Date(s.date);
        return sDate >= new Date() && sDate <= threeDaysFromNow;
      });

      return isMainDeadlineSoon || hasSoonSchedule;
    }).sort((a, b) => {
      const getEarliestDeadline = (task: Task) => {
        const dates = [];
        if (task.submissionDeadline) dates.push(new Date(task.submissionDeadline).getTime());
        task.schedules?.forEach(s => {
          if (s.type === 'deadline' && !s.completed) dates.push(new Date(s.date).getTime());
        });
        return dates.length > 0 ? Math.min(...dates) : Infinity;
      };
      return getEarliestDeadline(a) - getEarliestDeadline(b);
    });
    setUpcomingSubmissionDeadlines(submissionDeadlines);

    // Recent Tasks
    const sortedTasks = [...viewableTasks].sort((a, b) => {
      const timeA = parseDateToTime(a.contractDate || a.createdAt);
      const timeB = parseDateToTime(b.contractDate || b.createdAt);
      return timeB - timeA;
    });
    const filteredTasks = sortedTasks; // viewableTasks already filters by roles
    setRecentTasks(filteredTasks.slice(0, 5));

    // Status distribution for chart - grouped & ordered by taskStatuses sortOrder
    const statusCounts: Record<string, number> = {};
    viewableTasks.forEach(t => {
      if (t.isDeleted) return;
      const key = (t.status || '').trim();
      statusCounts[key] = (statusCounts[key] || 0) + 1;
    });

    const statusMap = new Map<string, number>();
    currentStatuses.forEach(ts => {
      statusMap.set(ts.label, 0);
    });

    Object.entries(statusCounts).forEach(([rawStatus, count]) => {
      const matched = currentStatuses.find(ts => 
        ts.key.toLowerCase() === rawStatus.toLowerCase() || 
        ts.label.toLowerCase() === rawStatus.toLowerCase() ||
        ts.id.toLowerCase() === rawStatus.toLowerCase()
      );
      const label = matched ? matched.label : rawStatus;
      statusMap.set(label, (statusMap.get(label) || 0) + count);
    });

    setTaskStatusData(Array.from(statusMap.entries()).map(([name, value]) => ({
      name,
      value
    })));
  }, [nonTestTasks, nonTestSummaryTasks, tasksIsFull, selectedMonth, profile, dashboardSettings.deadlineDays, taskStatuses, jobSeekers, statusConfig, rolePermissionsMap]);

  // 5-1. 연락 요망 알림 (예정일 1일 전 / 당일 / 경과, 테스트 계정 기록 제외)
  useEffect(() => {
    const sourceTasks = tasksIsFull ? nonTestTasks : nonTestSummaryTasks;
    const tasksViewMode = getMenuScope(profile, 'task-list', { rolePermissionsMap });
    const viewableTasks = tasksViewMode === 'all' ? sourceTasks : sourceTasks.filter(t => t.assignedStaffId === profile.uid);

    const now = new Date();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const reminders: any[] = [];

    // 1) From Tasks
    viewableTasks.forEach((t) => {
      if (t.isDeleted) return;
      if (t.isContactRequired && t.nextContactDate) {
        const rawDate = t.nextContactDate.trim();
        const normDate = rawDate.includes('T') ? rawDate : rawDate.replace(' ', 'T');
        const targetDate = new Date(normDate);
        if (isNaN(targetDate.getTime())) return;

        const isPastDateTime = now.getTime() >= targetDate.getTime();
        // 해당 일시가 지난 경우에 완료된(체크된) 알림카드는 삭제(제외 - 클리어)
        if (t.isContactCompleted && isPastDateTime) {
          return;
        }

        const targetDay = new Date(targetDate);
        targetDay.setHours(0, 0, 0, 0);

        const diffDays = Math.round((targetDay.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        // 하루 전에 알려주도록 해줘 => 1일 전(1), 당일(0), 경과(<0)
        if (diffDays <= 1) {
          reminders.push({
            id: t.id,
            sourceType: 'task',
            taskId: t.id,
            customerId: t.customerId,
            targetName: getTaskCustomerDisplayName(t, customers),
            contact: t.customerContact || '',
            typeOrContent: getTaskContentLabel(t.taskContent, t.customTaskContent) || t.type || '',
            lastContactAt: t.lastContactAt,
            nextContactDate: t.nextContactDate,
            isContactCompleted: Boolean(t.isContactCompleted),
            isPastDateTime,
            dDay: diffDays,
            assignedStaffName: t.assignedStaffName,
            visaType: t.visaType || t.targetVisaType || '',
          });
        }
      }
    });

    // 2) From Foreign Job Seekers (excluding test account job seekers)
    const sourceSeekers = jobSeekersIsFull ? nonTestJobSeekers : (nonTestJobSeekers && nonTestJobSeekers.length > 0 ? nonTestJobSeekers : nonTestSummaryJobSeekers);
    (sourceSeekers || []).forEach((s: any) => {
      if (!s || s.isDeleted) return;
      if (s.isContactRequired && s.nextContactDate) {
        // 이미 연계된 업무 알림이 존재하는 경우 중복 방지
        const alreadyInTask = reminders.some(r => r.taskId && (r.taskId === s.taskId || r.id === s.taskId || r.jobSeekerId === s.id));
        if (alreadyInTask) return;

        const rawDate = s.nextContactDate.trim();
        const normDate = rawDate.includes('T') ? rawDate : rawDate.replace(' ', 'T');
        const targetDate = new Date(normDate);
        if (isNaN(targetDate.getTime())) return;

        const isPastDateTime = now.getTime() >= targetDate.getTime();
        // 해당 일시가 지난 경우에 완료된(체크된) 알림카드는 삭제(제외 - 클리어)
        if (s.isContactCompleted && isPastDateTime) {
          return;
        }

        const targetDay = new Date(targetDate);
        targetDay.setHours(0, 0, 0, 0);

        const diffDays = Math.round((targetDay.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays <= 1) {
          reminders.push({
            id: s.id,
            sourceType: 'job_seeker',
            taskId: s.taskId,
            jobSeekerId: s.id,
            customerId: s.customerId,
            targetName: s.name ? `${s.name}${s.nameKor ? ` (${s.nameKor})` : ''}` : '이름 미입력',
            contact: s.contact || '',
            typeOrContent: s.desiredJob1 || s.desiredJobNotes || `구직자 (${s.status || '등록'})`,
            lastContactAt: s.lastContactAt,
            nextContactDate: s.nextContactDate,
            isContactCompleted: Boolean(s.isContactCompleted),
            isPastDateTime,
            dDay: diffDays,
            assignedStaffName: s.consultant,
            visaType: s.visaType || s.desiredVisaType || '',
          });
        }
      }
    });

    reminders.sort((a, b) => {
      if (a.isContactCompleted !== b.isContactCompleted) {
        return a.isContactCompleted ? 1 : -1;
      }
      return a.dDay - b.dDay;
    });
    setContactReminders(reminders);
  }, [nonTestTasks, nonTestSummaryTasks, tasksIsFull, nonTestJobSeekers, nonTestSummaryJobSeekers, jobSeekersIsFull, customers, profile]);

  const handleToggleContactComplete = async (item: any) => {
    const newStatus = !item.isContactCompleted;
    
    // 해당 일시가 지났는지 여부 확인
    const rawDate = item.nextContactDate?.trim();
    const targetDate = rawDate ? parseDateTime(rawDate) : null;
    const isPast = targetDate ? new Date().getTime() >= targetDate.getTime() : false;

    // 1) 즉각 UI 반영 (지연 없는 반응성)
    setContactReminders((prev) => {
      if (newStatus && isPast) {
        // 일시가 지난 상태에서 체크 시 알림카드 삭제 (클리어)
        return prev.filter((r) => !(r.id === item.id && r.sourceType === item.sourceType));
      }
      return prev.map((r) => {
        if (r.id === item.id && r.sourceType === item.sourceType) {
          return { ...r, isContactCompleted: newStatus };
        }
        return r;
      });
    });

    // 2) Firestore 영구 저장
    try {
      const updates: any = {
        isContactCompleted: newStatus,
        updatedAt: new Date().toISOString(),
      };
      // 일시가 지난 상태에서 완료 체크한 경우 연락 요망 플래그도 해제 (클리어)
      if (newStatus && isPast) {
        updates.isContactRequired = false;
      }

      if (item.sourceType === 'task') {
        await updateDoc(doc(db, 'tasks', item.id), updates);
        if (item.jobSeekerId) {
          try {
            await updateDoc(doc(db, 'foreign_job_seekers', item.jobSeekerId), updates);
          } catch {}
        }
      } else {
        await updateDoc(doc(db, 'foreign_job_seekers', item.id), updates);
        if (item.taskId) {
          try {
            await updateDoc(doc(db, 'tasks', item.taskId), updates);
          } catch {}
        }
      }
    } catch (err) {
      console.error('Failed to toggle contact completion:', err);
    }
  };

  useEffect(() => {
    // Upcoming SNS
    const sevenDaysFromNow = new Date();
    sevenDaysFromNow.setDate(sevenDaysFromNow.getDate() + (dashboardSettings.snsDays || 7));
    
    const sns = snsPosts.filter(p => {
      if (!p.uploadDate || p.status === 'uploaded') return false;
      const pDate = new Date(p.uploadDate);
      return pDate >= new Date() && pDate <= sevenDaysFromNow;
    }).sort((a, b) => new Date(a.uploadDate).getTime() - new Date(b.uploadDate).getTime());
    setUpcomingSNS(sns);
  }, [snsPosts, dashboardSettings.snsDays]);

  const displayedRecentTasks = useMemo(() => {
    const sourceTasks = (nonTestTasks && nonTestTasks.length > 0) ? nonTestTasks : (nonTestSummaryTasks || []);
    const tasksViewMode = getMenuScope(profile, 'task-list', { rolePermissionsMap });
    const viewableTasks = tasksViewMode === 'all' ? sourceTasks : sourceTasks.filter(t => t.assignedStaffId === profile.uid);
    const currentStatuses = taskStatuses.length > 0 ? taskStatuses : DEFAULT_TASK_STATUSES;

    const sortedTasks = [...viewableTasks].filter(t => !t.isDeleted).sort((a, b) => {
      const timeA = parseDateToTime(a.contractDate || a.createdAt);
      const timeB = parseDateToTime(b.contractDate || b.createdAt);
      return timeB - timeA;
    });

    if (!selectedStatusFilter) {
      return sortedTasks.slice(0, 5);
    }

    return sortedTasks.filter(t => {
      const rawStatus = (t.status || '').trim();
      const matched = currentStatuses.find(ts => 
        ts.key.toLowerCase() === rawStatus.toLowerCase() || 
        ts.label.toLowerCase() === rawStatus.toLowerCase() ||
        ts.id.toLowerCase() === rawStatus.toLowerCase()
      );
      const label = matched ? matched.label : (rawStatus || '상담');
      return label.toLowerCase() === selectedStatusFilter.toLowerCase();
    });
  }, [selectedStatusFilter, nonTestTasks, nonTestSummaryTasks, profile, taskStatuses, rolePermissionsMap]);

  const filteredTasksForCalendar = useMemo(() => {
    const viewMode = getEffectiveCalendarViewMode(profile, rolePermissionsMap);
    if (viewMode === 'all') return nonTestTasks;
    // 'own' mode: Staff sees their own tasks
    return nonTestTasks.filter(t => t.assignedStaffId === profile.uid);
  }, [nonTestTasks, profile, rolePermissionsMap]);

  const cards = [
    { id: 'totalCustomers', label: '전체 고객', value: stats.totalCustomers, icon: Users, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-50 dark:bg-blue-900/20' },
    { id: 'monthlyCustomers', label: '월간 고객', value: stats.monthlyCustomers, icon: Users, color: 'text-teal-600 dark:text-teal-400', bg: 'bg-teal-50 dark:bg-teal-900/20' },
    { id: 'activeTasks', label: '진행 중 업무', value: stats.activeTasks, icon: Briefcase, color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-50 dark:bg-orange-900/20' },
    { id: 'completedTasks', label: '월간 완료 업무', value: stats.completedTasks, icon: CheckCircle2, color: 'text-emerald-500 dark:text-emerald-400', bg: 'bg-emerald-50 dark:bg-emerald-900/20' },
    { id: 'revenue', label: '월간 총 수임료', value: formatCurrency(stats.revenue), icon: TrendingUp, color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-50 dark:bg-purple-900/20' },
    { id: 'expectedSalary', label: '월간 예상 급여액', value: isSalaryHidden ? '***' : formatCurrency(expectedSalary), icon: Coins, color: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-50 dark:bg-indigo-900/20' },
  ];

  const visibleCards = cards.filter(card => {
    if (card.id === 'monthlyCustomers') return false;
    
    // If permissions explicitly has settings for dashboardCards, use it.
    if (profile.permissions?.dashboardCards && typeof profile.permissions.dashboardCards[card.id] === 'boolean') {
      return profile.permissions.dashboardCards[card.id];
    }
    
    // Otherwise, use the user's role-based defaults:
    if (profile.role === 'admin') {
      return ['totalCustomers', 'activeTasks', 'completedTasks', 'revenue'].includes(card.id);
    } else {
      return ['totalCustomers', 'activeTasks', 'completedTasks'].includes(card.id);
    }
  });

  const handleOpenAnnouncementModal = (announcement?: Announcement) => {
    if (announcement) {
      setSelectedAnnouncement(announcement);
      setAnnouncementFormData({ title: announcement.title, content: announcement.content, isPinned: !!announcement.isPinned });
    } else {
      setSelectedAnnouncement(null);
      setAnnouncementFormData({ title: '', content: '', isPinned: false });
    }
    setIsAnnouncementModalOpen(true);
  };

  const handleSaveAnnouncement = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    
    if (!saveConfirm) {
      setSaveConfirm(true);
      return;
    }

    if (isSaving) return;
    setIsSaving(true);
    try {
      const data = {
        ...announcementFormData,
        createdById: profile.uid,
        createdByName: profile.displayName,
        createdAt: selectedAnnouncement ? selectedAnnouncement.createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      if (selectedAnnouncement) {
        await updateDoc(doc(db, 'announcements', selectedAnnouncement.id), data);
        setToast({ message: '공지사항이 수정되었습니다.', type: 'success' });
      } else {
        await addDoc(collection(db, 'announcements'), data);
        setToast({ message: '공지사항이 등록되었습니다.', type: 'success' });
      }
      setIsAnnouncementModalOpen(false);
      setSaveConfirm(false);
    } catch (error) {
      console.error('Error saving announcement:', error);
      setToast({ message: '저장 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'announcements', id));
      setDeleteConfirmId(null);
      setToast({ message: '공지사항이 삭제되었습니다.', type: 'success' });
    } catch (error) {
      console.error('Error deleting announcement:', error);
      setToast({ message: '삭제 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  const lastUpdatedText =
    hasCoreDataError || (canViewRevenueCard && hasRevenueCardError)
      ? '불러오기 실패'
      : isCoreDataReady && (!canViewRevenueCard || financeTxLoaded) && lastDataUpdatedAt
        ? new Date(lastDataUpdatedAt).toLocaleTimeString()
        : '불러오는 중...';

  return (
    <div className="space-y-6 sm:space-y-8 min-w-0 max-w-full">
      {/* Welcome Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold dark:text-white break-keep">안녕하세요, {profile.displayName}님! 👋</h1>
          <p className="text-sm sm:text-base text-neutral-500 dark:text-neutral-400">오늘의 업무 현황을 확인하세요.</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4 w-full sm:w-auto min-w-0">
          <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto bg-white dark:bg-neutral-900 px-3 sm:px-4 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 shadow-sm min-w-0">
            <button onClick={() => changeMonth(-1)} className="p-1.5 sm:p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg dark:text-neutral-400 shrink-0"><ChevronLeft size={18} /></button>
            <div className="flex items-center justify-center gap-2 min-w-0 flex-1 sm:flex-initial">
              <CalendarIcon size={18} className="text-neutral-500 dark:text-neutral-400 shrink-0" />
              <input 
                type="month" 
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent border-none outline-none text-sm font-bold dark:text-white cursor-pointer min-w-0"
              />
            </div>
            <button onClick={() => changeMonth(1)} className="p-1.5 sm:p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg dark:text-neutral-400 shrink-0"><ChevronRight size={18} /></button>
          </div>
          <p className="sm:hidden text-[11px] text-neutral-400 dark:text-neutral-500 px-1">
            마지막 업데이트: {lastUpdatedText}
          </p>
          <div className="text-right hidden sm:block">
            <p className="text-sm font-medium text-neutral-500 dark:text-neutral-400">{formatDate(new Date())}</p>
            <p className="text-xs text-neutral-400 dark:text-neutral-500">
              마지막 업데이트: {lastUpdatedText}
            </p>
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-5 lg:gap-6">
        {visibleCards.map((card, i) => {
          const isCardReady = card.id === 'revenue' ? isRevenueCardReady : isCoreDataReady;
          const hasCardError = card.id === 'revenue' ? hasRevenueCardError : hasCoreDataError;

          const renderCardRetryButton = () => (
            <button
              type="button"
              onClick={handleRetryDashboardData}
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 px-2.5 py-1 rounded-lg transition-colors cursor-pointer w-fit"
            >
              <RefreshCw size={12} className="shrink-0" />
              <span>다시 시도</span>
            </button>
          );

          const renderCardLoadingValue = (compact = false) => (
            <div
              aria-label="불러오는 중"
              className={cn(
                'mt-1.5 rounded-md bg-neutral-200/80 dark:bg-neutral-800 animate-pulse',
                compact ? 'h-6 w-20' : 'h-7 w-16'
              )}
            />
          );

          const renderTrendBadge = (currentVal: number, lastVal: number) => {
            if (lastVal === 0) {
              if (currentVal > 0) {
                return (
                  <span className="inline-flex items-center text-[10px] sm:text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                    ▲ 100%
                  </span>
                );
              }
              return (
                <span className="inline-flex items-center text-[10px] sm:text-[11px] font-semibold text-neutral-400 dark:text-neutral-500 bg-neutral-100/80 dark:bg-neutral-800/60 border border-neutral-200/60 dark:border-neutral-700/60 px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                  -
                </span>
              );
            }
            const diff = currentVal - lastVal;
            const pct = (diff / lastVal) * 100;
            const formattedPct = pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(1);
            if (diff > 0) {
              return (
                <span className="inline-flex items-center text-[10px] sm:text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                  ▲ {formattedPct}%
                </span>
              );
            } else if (diff < 0) {
              const absPctStr = Math.abs(pct) % 1 === 0 ? Math.abs(pct).toFixed(0) : Math.abs(pct).toFixed(1);
              return (
                <span className="inline-flex items-center text-[10px] sm:text-[11px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-50/90 dark:bg-blue-950/40 border border-blue-200/70 dark:border-blue-900/50 px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                  ▼ {absPctStr}%
                </span>
              );
            }
            return (
              <span className="inline-flex items-center text-[10px] sm:text-[11px] font-semibold text-neutral-400 dark:text-neutral-500 bg-neutral-100/80 dark:bg-neutral-800/60 border border-neutral-200/60 dark:border-neutral-700/60 px-1.5 sm:px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                -
              </span>
            );
          };

          if (card.id === 'totalCustomers') {
            return (
              <div key={`stat-card-${card.id || i}`} className="bg-white dark:bg-neutral-900 p-3.5 sm:p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-xs hover:shadow-md transition-shadow relative group flex flex-col justify-between min-w-0">
                <div className="flex items-center sm:items-start justify-between gap-1.5 sm:gap-2 mb-2.5 sm:mb-3.5 min-w-0">
                  <div className={cn("p-2 sm:p-3 rounded-xl shrink-0", card.bg)}>
                    <card.icon className={card.color} size={20} />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
                    {isCardReady && expiringVisas.length > 0 && (
                      <span 
                        title={`만료예정 비자: ${expiringVisas.length}건`}
                        className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50/90 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 animate-pulse"
                      >
                        <AlertCircle size={11} className="shrink-0" />
                        <span>만료예정 {expiringVisas.length}</span>
                      </span>
                    )}
                    {isCardReady && renderTrendBadge(stats.monthlyCustomers, stats.lastMonthCustomers)}
                  </div>
                </div>

                {!isCardReady && hasCardError ? (
                  <div className="pt-0.5 sm:pt-1 min-w-0">
                    <p className="text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">
                      <span className="sm:hidden">전체 고객</span>
                      <span className="hidden sm:inline">전체 고객 · 등록 고객</span>
                    </p>
                    {renderCardRetryButton()}
                  </div>
                ) : (
                  <>
                    {/* Mobile (<640px): single stacked layout */}
                    <div className="sm:hidden flex flex-col min-w-0 pt-0.5">
                      <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">전체 고객</p>
                      {isCardReady ? (
                        <>
                          <h3 className="text-2xl font-bold mt-1 dark:text-white leading-tight tabular-nums break-words">{stats.totalCustomers}</h3>
                          <p className="mt-1.5 text-[11px] leading-snug text-neutral-500 dark:text-neutral-400 break-keep tabular-nums">
                            이번 달 등록 {stats.monthlyCustomers}
                            <span aria-hidden="true"> · </span>
                            <span className={expiringVisas.length > 0 ? "text-rose-600 dark:text-rose-400 font-semibold" : undefined}>
                              만료예정 {expiringVisas.length}
                            </span>
                          </p>
                        </>
                      ) : (
                        renderCardLoadingValue()
                      )}
                    </div>

                    {/* Desktop / Tablet (sm:+): original 2-column layout */}
                    <div className="hidden sm:grid sm:grid-cols-2 gap-2 divide-x divide-neutral-200 dark:divide-neutral-800 pt-1">
                      {/* Left: 전체 고객 */}
                      <div className="flex flex-col min-w-0 pr-2">
                        <p className="text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">전체 고객</p>
                        {isCardReady ? (
                          <h3 className="text-xl sm:text-2xl font-bold mt-1 dark:text-white leading-snug tabular-nums break-words">{stats.totalCustomers}</h3>
                        ) : (
                          renderCardLoadingValue()
                        )}
                      </div>

                      {/* Right: 등록 고객 */}
                      <div className="flex flex-col min-w-0 pl-3 sm:pl-4">
                        <p className="text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">등록 고객</p>
                        {isCardReady ? (
                          <h3 className="text-xl sm:text-2xl font-bold mt-1 dark:text-white leading-snug tabular-nums break-words">{stats.monthlyCustomers}</h3>
                        ) : (
                          renderCardLoadingValue()
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          }

          if (card.id === 'revenue') {
            const netProfit = cardSummary.netProfit;
            const distRate = profile?.distributionRate;
            const distAmount = cardSummary.baseSettlementAmount;
            const totalSettlement = cardSummary.finalSettlementAmount;

            return (
              <div key={`stat-card-${card.id || i}`} className="bg-white dark:bg-neutral-900 p-3.5 sm:p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-xs hover:shadow-md transition-shadow relative group flex flex-col justify-between min-w-0">
                <div className="flex items-center sm:items-start justify-between gap-1.5 sm:gap-2 mb-2.5 sm:mb-3.5 min-w-0">
                  <div className="relative group/icon shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (!isCardReady) return;
                        setIsSettlementDetailModalOpen(true);
                      }}
                      disabled={!isCardReady}
                      className={cn(
                        "p-2 sm:p-3 rounded-xl transition-all shadow-xs focus:outline-none focus:ring-2 focus:ring-purple-400",
                        isCardReady
                          ? "cursor-pointer hover:scale-105 active:scale-95 group-hover/icon:ring-2 group-hover/icon:ring-purple-300"
                          : "cursor-default opacity-80",
                        card.bg
                      )}
                      title="순수익 및 지출정산액 상세내역 보기 (클릭)"
                    >
                      <card.icon className={card.color} size={20} />
                    </button>

                    {/* 배분율 계산 금액 및 지출정산 툴팁 (호버 표시 & 클릭 안내) */}
                    {isCardReady && (
                      <div className="absolute top-full left-0 mt-2 hidden sm:group-hover/icon:flex flex-col items-start z-50 pointer-events-none whitespace-nowrap animate-in fade-in zoom-in-95 duration-150">
                        <div className="w-2.5 h-2.5 bg-neutral-900/95 dark:bg-neutral-800/95 rotate-45 ml-3.5 -mb-1.5 border-l border-t border-neutral-700/80 dark:border-neutral-600/80 z-10"></div>
                        <div className="bg-neutral-900/95 dark:bg-neutral-800/95 text-white p-3 rounded-xl shadow-xl border border-neutral-700/80 dark:border-neutral-600/80 text-xs font-medium space-y-2 min-w-[260px]">
                          <div className="flex items-center justify-between gap-2 text-purple-300 dark:text-purple-300 font-bold border-b border-neutral-700/80 dark:border-neutral-600/80 pb-1.5">
                            <div className="flex items-center gap-1.5">
                              <TrendingUp size={13} className="text-purple-400" />
                              <span>당월 순이익 배분 ({distRate || 0}%)</span>
                            </div>
                          </div>
                          <div className="space-y-1.5 pt-0.5 text-xs">
                            <div className="flex items-center justify-between gap-3 text-neutral-300">
                              <span className="text-neutral-400">순이익:</span>
                              <span className="font-bold text-emerald-400">{formatSettlementMoneyWithFloor(distAmount)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 text-neutral-300">
                              <span className="text-neutral-400">지출정산액:</span>
                              <span className="font-bold text-sky-400">{formatSettlementMoneyWithFloor(myMonthlyExpense)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 text-neutral-100 border-t border-neutral-700/60 pt-1.5 mt-1">
                              <span className="font-bold text-white">총 정산액:</span>
                              <span className="font-bold text-amber-300">{formatSettlementMoneyWithFloor(totalSettlement)}</span>
                            </div>
                          </div>
                          <div className="pt-1.5 border-t border-neutral-700/60 text-[10px] text-purple-300 text-center font-normal flex items-center justify-center gap-1">
                            <span>아이콘 클릭 시 상세 내역 확인</span>
                            <ExternalLink size={10} />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
                    {isCardReady && renderTrendBadge(stats.revenue, stats.lastMonthRevenue)}
                  </div>
                </div>

                {!isCardReady && hasCardError ? (
                  <div className="pt-0.5 sm:pt-1 min-w-0">
                    <p className="text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">당월 매출 · 당월 순이익</p>
                    {renderCardRetryButton()}
                  </div>
                ) : (
                  <>
                    {/* Mobile (<640px): vertically stacked revenue & net profit */}
                    <div className="sm:hidden flex flex-col gap-2 pt-0.5 min-w-0">
                      <div className="flex flex-col min-w-0" title={isCardReady ? `당월 매출: ${formatCurrency(stats.revenue)}` : undefined}>
                        <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">당월 매출</p>
                        {isCardReady ? (
                          <h3 className="text-[15px] tracking-tight font-bold mt-0.5 dark:text-white leading-snug tabular-nums break-words">
                            {formatCurrency(stats.revenue)}
                          </h3>
                        ) : (
                          renderCardLoadingValue(true)
                        )}
                      </div>
                      <div className="flex flex-col min-w-0 pt-2 border-t border-neutral-100 dark:border-neutral-800" title={isCardReady ? `당월 순이익: ${formatCurrency(netProfit)}` : undefined}>
                        <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">당월 순이익</p>
                        {isCardReady ? (
                          <h3 className={cn(
                            "text-[14px] tracking-tight font-bold mt-0.5 leading-snug tabular-nums break-words",
                            netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                          )}>
                            {formatCurrency(netProfit)}
                          </h3>
                        ) : (
                          renderCardLoadingValue(true)
                        )}
                      </div>
                    </div>

                    {/* Desktop / Tablet (sm:+): original 2-column layout */}
                    <div className="hidden sm:grid sm:grid-cols-2 gap-2 divide-x divide-neutral-200 dark:divide-neutral-800 pt-1">
                      {/* Left: 당월 매출 */}
                      <div className="flex flex-col min-w-0 pr-2" title={isCardReady ? `당월 매출: ${formatCurrency(stats.revenue)}` : undefined}>
                        <p className="text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">당월 매출</p>
                        {isCardReady ? (
                          <h3 className="text-[15px] sm:text-lg font-bold mt-1 dark:text-white leading-snug tabular-nums break-words">
                            <span className="hidden xl:inline font-bold">
                              {formatCompactKoreanMoney(stats.revenue)}
                            </span>
                            <span className="inline xl:hidden font-bold">
                              {formatCurrency(stats.revenue)}
                            </span>
                          </h3>
                        ) : (
                          renderCardLoadingValue(true)
                        )}
                      </div>

                      {/* Right: 당월 순이익 */}
                      <div className="flex flex-col min-w-0 pl-3 sm:pl-4" title={isCardReady ? `당월 순이익: ${formatCurrency(netProfit)}` : undefined}>
                        <p className="text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">당월 순이익</p>
                        {isCardReady ? (
                          <h3 className={cn(
                            "text-[15px] sm:text-lg font-bold mt-1 leading-snug tabular-nums break-words",
                            netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                          )}>
                            <span className="hidden xl:inline font-bold">
                              {formatCompactKoreanMoney(netProfit)}
                            </span>
                            <span className="inline xl:hidden font-bold">
                              {formatCurrency(netProfit)}
                            </span>
                          </h3>
                        ) : (
                          renderCardLoadingValue(true)
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          }

          return (
            <div key={`stat-card-${card.id || i}`} className="bg-white dark:bg-neutral-900 p-3.5 sm:p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-xs hover:shadow-md transition-shadow relative group flex flex-col justify-between min-w-0">
              {card.label === '월간 예상 급여액' && (
                <button 
                  onClick={toggleSalaryVisibility}
                  className="absolute top-3 right-3 sm:top-4 sm:right-4 p-1.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 focus:outline-none"
                  title={isSalaryHidden ? "급여액 숨김 해제" : "급여액 숨기기"}
                >
                  {isSalaryHidden ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              )}
              <div className="flex items-center sm:items-start justify-between gap-1.5 sm:gap-2 mb-2.5 sm:mb-3.5 min-w-0">
                <div className={cn("p-2 sm:p-3 rounded-xl shrink-0", card.bg)}>
                  <card.icon className={card.color} size={20} />
                </div>
                {card.label !== '월간 예상 급여액' && isCardReady && (
                  <div className="flex flex-wrap items-center justify-end min-w-0">
                    {(() => {
                      let currentVal = 0;
                      let lastVal = 0;
                      
                      if (card.id === 'activeTasks') {
                        currentVal = stats.activeTasks;
                        lastVal = stats.lastMonthActiveTasks;
                      } else if (card.id === 'completedTasks') {
                        currentVal = stats.completedTasks;
                        lastVal = stats.lastMonthCompletedTasks;
                      } else if (card.id === 'revenue') {
                        currentVal = stats.revenue;
                        lastVal = stats.lastMonthRevenue;
                      }
                      
                      return renderTrendBadge(currentVal, lastVal);
                    })()}
                  </div>
                )}
              </div>
              <div className="min-w-0 pt-0.5 sm:pt-1">
                <p className="text-xs sm:text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-normal break-keep">{card.label}</p>
                {isCardReady ? (
                  <h3 className="text-xl sm:text-2xl tracking-tight font-bold mt-1 dark:text-white leading-tight sm:leading-snug tabular-nums break-words">{card.value}</h3>
                ) : hasCardError ? (
                  renderCardRetryButton()
                ) : (
                  renderCardLoadingValue()
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Announcements Section */}
      <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 min-w-0">
            <Megaphone size={20} className="shrink-0" />
            <h3 className="font-bold truncate">공지사항</h3>
          </div>
          {(profile.role === 'admin' || profile.role === 'manager') && (
            <button
              type="button"
              onClick={() => handleOpenAnnouncementModal()}
              title="공지 작성"
              aria-label="공지 작성"
              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
            >
              <Plus size={14} />
            </button>
          )}
        </div>
        <div className="p-4 sm:p-6 min-w-0">
          {(hikoreaNotices.length > 0 || hikoreaManuals.length > 0 || Boolean(hikoreaLastFetchTime)) && (
            <div className="mb-6 p-3.5 sm:p-4 rounded-xl border border-blue-100 dark:border-blue-900/30 bg-blue-50/50 dark:bg-blue-900/10 shadow-sm min-w-0">
              <div 
                className="w-full flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 cursor-pointer group min-w-0"
                onClick={() => setIsHikoreaOpen(!isHikoreaOpen)}
              >
                <div className="flex items-center gap-1.5 group-hover:opacity-85 transition-opacity min-w-0">
                  <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0"></span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-bold text-black dark:text-white">하이코리아 공지사항</span>
                    {hikoreaLastFetchTime && (
                      <span className="text-[11px] text-neutral-400 dark:text-neutral-500 font-normal">
                        마지막 확인 {formatHikoreaTimestamp(hikoreaLastFetchTime)}
                      </span>
                    )}
                    <span onClick={(e) => e.stopPropagation()} className="inline-flex">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isRefreshingHikorea || isFetchingHikoreaRef.current) return;
                          fetchHikorea(true);
                        }}
                        disabled={isRefreshingHikorea}
                        aria-busy={isRefreshingHikorea}
                        className="flex items-center justify-center p-1 text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed hover:bg-neutral-200/50 dark:hover:bg-neutral-800 rounded-md -ml-0.5"
                        title="새로고침"
                      >
                        <RefreshCw size={12} className={cn(isRefreshingHikorea && "animate-spin")} />
                      </button>
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap md:flex-nowrap justify-end">
                  {/* 바로가기 Dropdown */}
                  {dashboardSettings.hikoreaShortcuts && dashboardSettings.hikoreaShortcuts.length > 0 && (
                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => {
                          setIsShortcutsDropdownOpen(!isShortcutsDropdownOpen);
                          setIsManualsDropdownOpen(false);
                        }}
                        className="flex items-center gap-1 text-[11px] font-bold text-neutral-600 dark:text-neutral-400 px-2 py-1 rounded-md border border-neutral-200 dark:border-neutral-700 hover:bg-white/80 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-200 transition-colors bg-white/50 dark:bg-neutral-900/50"
                      >
                        바로가기
                        <ChevronDown size={14} className={cn("transition-transform", isShortcutsDropdownOpen && "rotate-180")} />
                      </button>
                      <AnimatePresence>
                        {isShortcutsDropdownOpen && (
                          <motion.div
                            initial={{ opacity: 0, y: -5 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -5 }}
                            className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 z-50 w-[260px] max-w-[calc(100vw-3.5rem)] bg-white dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700/80 rounded-xl shadow-xl overflow-hidden"
                          >
                            <div className="p-1.5 space-y-0.5">
                                {dashboardSettings.hikoreaShortcuts.map((shortcut, sIdx) => (
                                  <a
                                    key={shortcut.id ? `sc-${shortcut.id}-${sIdx}` : `sc-${sIdx}`}
                                    href={shortcut.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => setIsShortcutsDropdownOpen(false)}
                                    className="flex items-center justify-between px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-700/50 rounded-lg transition-all duration-155 group/shortcut"
                                  >
                                    <div className="flex items-center min-w-0">
                                      <span className="text-[13px] font-normal text-neutral-600 dark:text-neutral-400 group-hover/shortcut:font-bold group-hover/shortcut:text-neutral-900 dark:group-hover/shortcut:text-white transition-all truncate">
                                        {shortcut.title}
                                      </span>
                                    </div>
                                    <ChevronRight size={14} className="text-neutral-300 dark:text-neutral-600 group-hover/shortcut:text-neutral-900 dark:group-hover/shortcut:text-white transition-colors shrink-0 ml-2" />
                                  </a>
                                ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}

                  {hikoreaManuals.length > 0 && (
                    <div className="relative" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => {
                          setIsManualsDropdownOpen(!isManualsDropdownOpen);
                          setIsShortcutsDropdownOpen(false);
                        }}
                        className="flex items-center gap-1 text-[11px] font-bold text-neutral-600 dark:text-neutral-400 px-2 py-1 rounded-md border border-neutral-200 dark:border-neutral-700 hover:bg-white/80 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-200 transition-colors bg-white/50 dark:bg-neutral-900/50"
                      >
                        체류자격별 통합 안내 매뉴얼
                        <ChevronDown size={14} className={cn("transition-transform", isManualsDropdownOpen && "rotate-180")} />
                      </button>
                      <AnimatePresence>
                        {isManualsDropdownOpen && (
                          <motion.div
                            initial={{ opacity: 0, y: -5 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -5 }}
                            className="absolute left-0 sm:left-auto sm:right-0 mt-1 z-50 w-[240px] max-w-[calc(100vw-3.5rem)] sm:w-[320px] max-h-[300px] overflow-y-auto bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg shadow-xl"
                          >
                            <div className="p-1">
                              {hikoreaManuals.map((manual, idx) => (
                                <a
                                  key={`manual-${idx}-${encodeURIComponent(manual.title || '')}`}
                                  href={manual.link || "#"}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => setIsManualsDropdownOpen(false)}
                                  className="flex items-start gap-2 px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-700/50 rounded-md transition-all duration-155 group/manual"
                                >
                                  <FileText size={12} className="text-blue-400 mt-0.5 min-w-[12px]" />
                                  <span className="text-[12px] leading-snug font-normal text-neutral-600 dark:text-neutral-400 group-hover/manual:font-bold group-hover/manual:text-neutral-900 dark:group-hover/manual:text-white transition-all">
                                    {manual.title}
                                  </span>
                                </a>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                  <a 
                    href="https://www.hikorea.go.kr/board/BoardListR.pt?BBS_SEQ=1&BBS_GB_CD=1" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-[11px] font-bold text-blue-600/80 dark:text-blue-400/80 px-2.5 py-1 rounded-md border border-transparent hover:bg-white/60 dark:hover:bg-blue-900/40 hover:border-blue-200/50 dark:hover:border-blue-800/50 hover:text-blue-700 dark:hover:text-blue-300 transition-all"
                  >
                    + 더보기
                  </a>
                  <div className="text-neutral-500 group-hover:text-neutral-700 dark:group-hover:text-neutral-300 transition-colors">
                    {isHikoreaOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </div>
                </div>
              </div>

              <AnimatePresence>
                {isHikoreaOpen && hikoreaNotices.length > 0 && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden space-y-3 pt-4 pb-1"
                  >
                    {hikoreaNotices.map((notice, idx) => (
                      <a 
                        key={`hikorea-${idx}`}
                        href={notice.link || "#"}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-white dark:bg-neutral-900 rounded-lg border border-blue-100 dark:border-blue-900/50 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-sm transition-all shadow-sm"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {notice.isNotice && (
                            <span className="bg-blue-500 text-white text-[10px] px-2 py-0.5 rounded-full font-bold flex-shrink-0 shadow-sm">공지</span>
                          )}
                          <span className="text-sm font-medium text-blue-950 dark:text-blue-100 truncate" title={notice.title}>{notice.title}</span>
                        </div>
                        <span className="text-xs text-blue-800/60 dark:text-blue-300/60 flex-shrink-0 font-medium">{notice.date}</span>
                      </a>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* 출입국·외국인정책본부 보도자료 (항상 렌더링) */}
          <div className="mb-6 p-3.5 sm:p-4 rounded-xl border border-purple-200 dark:border-purple-900/40 bg-purple-50/50 dark:bg-purple-900/10 shadow-sm min-w-0">
            <div 
              className="w-full flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 cursor-pointer group min-w-0"
              onClick={() => setIsImmigrationPressOpen(!isImmigrationPressOpen)}
            >
              <div className="flex items-center gap-1.5 group-hover:opacity-85 transition-opacity min-w-0">
                <span className="w-2 h-2 rounded-full bg-purple-600 shrink-0"></span>
                <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                  <span className="text-sm font-bold text-black dark:text-white break-keep">출입국·외국인정책본부 보도자료</span>
                  {immigrationPressLastFetchTime && (
                    <span className="text-[11px] text-neutral-400 dark:text-neutral-500 font-normal">
                      {(() => {
                        const d = new Date(immigrationPressLastFetchTime);
                        const yy = d.getFullYear();
                        const mm = String(d.getMonth() + 1).padStart(2, '0');
                        const dd = String(d.getDate()).padStart(2, '0');
                        const hh = String(d.getHours()).padStart(2, '0');
                        const min = String(d.getMinutes()).padStart(2, '0');
                        return `${yy}.${mm}.${dd}. ${hh}:${min}`;
                      })()}
                    </span>
                  )}
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      fetchImmigrationPress(true);
                    }}
                    disabled={isRefreshingImmigrationPress}
                    className="flex items-center justify-center p-1 text-purple-400 hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-200 transition-colors disabled:opacity-50 hover:bg-purple-200/50 dark:hover:bg-purple-900/40 rounded-md -ml-0.5"
                    title="새로고침"
                  >
                    <RefreshCw size={12} className={cn(isRefreshingImmigrationPress && "animate-spin")} />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 justify-end">
                <a 
                  href="https://www.immigration.go.kr/immigration/1502/subview.do" 
                  target="_blank" 
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="text-[11px] font-bold text-purple-600/90 dark:text-purple-400/90 px-2.5 py-1 rounded-md border border-transparent hover:bg-white/60 dark:hover:bg-purple-900/40 hover:border-purple-200/50 dark:hover:border-purple-800/50 hover:text-purple-700 dark:hover:text-purple-300 transition-all"
                >
                  + 더보기
                </a>
                <div className="text-neutral-500 group-hover:text-neutral-700 dark:group-hover:text-neutral-300 transition-colors">
                  {isImmigrationPressOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </div>
              </div>
            </div>

            <AnimatePresence>
              {isImmigrationPressOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden space-y-2 pt-4 pb-1"
                >
                  {isImmigrationPressLoading && immigrationPressItems.length === 0 && (
                    <div className="py-6 text-center text-xs text-purple-700/70 dark:text-purple-300/70 flex items-center justify-center gap-2">
                      <RefreshCw size={14} className="animate-spin text-purple-600" />
                      <span>보도자료를 불러오는 중입니다.</span>
                    </div>
                  )}

                  {!isImmigrationPressLoading && immigrationPressError && immigrationPressItems.length === 0 && (
                    <div className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                      보도자료를 불러오지 못했습니다.
                    </div>
                  )}

                  {!isImmigrationPressLoading && !immigrationPressError && immigrationPressItems.length === 0 && (
                    <div className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                      등록된 보도자료가 없습니다.
                    </div>
                  )}

                  {immigrationPressItems.slice(0, 5).map((item, idx) => (
                    <a 
                      key={item.id ? `press-${item.id}-${idx}` : `press-${idx}`}
                      href={item.detailUrl || "https://www.immigration.go.kr/immigration/1502/subview.do"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-white dark:bg-neutral-900 rounded-lg border border-purple-100 dark:border-purple-900/50 hover:border-purple-300 dark:hover:border-purple-700 hover:shadow-sm transition-all shadow-sm group/item"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-purple-500 flex-shrink-0"></span>
                        <span 
                          className="text-sm font-medium text-purple-950 dark:text-purple-100 truncate group-hover/item:text-purple-700 dark:group-hover/item:text-purple-300 transition-colors" 
                          title={item.title}
                        >
                          {item.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0 justify-between sm:justify-end">
                        {item.department && (
                          <span className="text-[11px] text-purple-600/70 dark:text-purple-400/70 font-medium">
                            {item.department}
                          </span>
                        )}
                        <span className="text-xs text-purple-800/60 dark:text-purple-300/60 font-medium">
                          {item.date}
                        </span>
                      </div>
                    </a>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {announcements.length > 0 ? (
            <div className="space-y-3">
              {announcements.map((ann, aIdx) => (
                <div 
                  key={ann.id ? `ann-${ann.id}-${aIdx}` : `ann-${aIdx}`} 
                  onClick={() => setViewingAnnouncement(ann)}
                  className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 bg-neutral-50 dark:bg-neutral-800/20 hover:bg-neutral-100 dark:hover:bg-neutral-800/50 rounded-xl border border-neutral-200 dark:border-neutral-800/80 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-xs transition-all group cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {ann.isPinned && (
                      <span className="bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 text-[10px] px-2 py-0.5 rounded-full font-bold flex-shrink-0">중요</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-sm md:text-base text-neutral-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                        {ann.title}
                      </h4>
                      <p className="text-xs text-neutral-500 dark:text-neutral-450 line-clamp-1 mt-0.5">
                        {stripMarkdown(ann.content)}
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-between md:justify-end gap-4 shrink-0 border-t md:border-t-0 border-neutral-150/40 dark:border-neutral-800/40 pt-2.5 md:pt-0">
                    <div className="flex items-center gap-3 text-xs text-neutral-400 dark:text-neutral-500 font-semibold">
                      <span>{ann.createdByName}</span>
                      <span className="text-[10px]">•</span>
                      <span>{formatDate(ann.createdAt)}</span>
                    </div>
                    
                    {(profile.role === 'admin' || profile.role === 'manager') && (
                      <div className="flex gap-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                        <button 
                          onClick={() => handleOpenAnnouncementModal(ann)}
                          className="p-1.5 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-blue-500 transition-colors"
                          title="수정"
                        >
                          <Edit2 size={13} />
                        </button>
                        <button 
                          onClick={() => setDeleteConfirmId(ann.id)}
                          className="p-1.5 hover:bg-white dark:hover:bg-neutral-700 rounded-lg text-neutral-400 hover:text-rose-500 transition-colors"
                          title="삭제"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-neutral-400">
              <p className="text-sm">등록된 공지사항이 없습니다.</p>
            </div>
          )}
        </div>
      </div>

      {/* 0. 연락 요망 알림 (Accordion) */}
      {contactReminders.length > 0 && (
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200/90 dark:border-amber-800/50 rounded-2xl overflow-hidden mb-6 shadow-xs"
        >
          <button 
            onClick={() => setIsContactReminderExpanded(!isContactReminderExpanded)}
            className="w-full p-4 sm:p-6 flex items-center justify-between gap-2 text-left hover:bg-amber-100/50 dark:hover:bg-amber-900/30 transition-colors"
          >
            <div className="flex items-center gap-2 sm:gap-2.5 text-amber-700 dark:text-amber-400 min-w-0">
              <PhoneCall size={20} className="animate-pulse shrink-0" />
              <h3 className="font-bold text-sm sm:text-base break-keep">연락 요망 알림 (예정일 1일 전 / 당일 / 경과) - {contactReminders.length}건</h3>
            </div>
            <div className="text-amber-700 dark:text-amber-400 shrink-0">
              {isContactReminderExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </div>
          </button>
          
          {isContactReminderExpanded && (
            <div className="px-4 pb-4 sm:px-6 sm:pb-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {contactReminders.map((item, idx) => {
                const isOverdue = item.dDay < 0;
                const isToday = item.dDay === 0;
                const isCompleted = Boolean(item.isContactCompleted);

                return (
                  <div 
                    key={`contact-rem-${item.sourceType}-${item.id}-${idx}`} 
                    onClick={() => {
                      if (item.sourceType === 'task' || item.taskId) {
                        onTaskClick(item.taskId || item.id);
                      } else {
                        setSelectedSeekerIdForModal(item.id);
                      }
                    }}
                    className={cn(
                      "p-4 rounded-xl border shadow-xs flex flex-col justify-between cursor-pointer transition-all group relative",
                      isCompleted 
                        ? "bg-neutral-100/70 dark:bg-neutral-800/40 border-neutral-200 dark:border-neutral-700/60 opacity-60 hover:opacity-85"
                        : isOverdue 
                        ? "bg-white dark:bg-neutral-900 border-rose-300 dark:border-rose-900/60 hover:border-rose-500 hover:shadow-md" 
                        : isToday 
                        ? "bg-white dark:bg-neutral-900 border-amber-300 dark:border-amber-700 hover:border-amber-500 hover:shadow-md"
                        : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:border-amber-400 hover:shadow-md"
                    )}
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span className={cn(
                            "text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0",
                            isCompleted
                              ? "bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300"
                              : item.sourceType === 'task'
                              ? "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          )}>
                            {item.sourceType === 'task' ? '업무' : '외국인구직자'}
                          </span>
                          <p className={cn(
                            "font-bold text-sm truncate transition-colors",
                            isCompleted
                              ? "text-neutral-500 dark:text-neutral-400 line-through decoration-neutral-400"
                              : "dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400"
                          )}>
                            {item.targetName}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isCompleted ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold shadow-2xs bg-neutral-200/80 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 border border-neutral-300 dark:border-neutral-600">
                              비활성 (완료)
                            </span>
                          ) : (
                            <span className={cn(
                              "px-2 py-0.5 rounded-full text-[11px] font-bold font-mono shrink-0 shadow-xs",
                              isOverdue 
                                ? "bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-300 dark:border-rose-800" 
                                : isToday 
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300 dark:border-amber-700" 
                                : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                            )}>
                              {isOverdue 
                                ? `D+${Math.abs(item.dDay)} (지연)` 
                                : isToday 
                                ? 'D-Day (오늘)' 
                                : 'D-1 (내일)'}
                            </span>
                          )}

                          {/* 작은 체크 아이콘 버튼 */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleContactComplete(item);
                            }}
                            title={isCompleted ? "체크 해제 (활성화)" : "연락 완료 체크 (클리어)"}
                            className={cn(
                              "w-5 h-5 rounded-[5px] flex items-center justify-center transition-all cursor-pointer shadow-2xs",
                              isCompleted
                                ? "bg-emerald-500 border border-emerald-600 text-white hover:bg-emerald-600"
                                : "border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-800 text-neutral-400 hover:border-amber-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            )}
                          >
                            <Check size={12} strokeWidth={isCompleted ? 3.5 : 2.5} />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400 min-w-0">
                        <span className="truncate min-w-0 flex-1">{item.typeOrContent}</span>
                        {item.contact && (
                          <span className="font-mono text-neutral-600 dark:text-neutral-300 shrink-0">{item.contact}</span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-[11px]">
                      <span className="text-neutral-400 dark:text-neutral-500 truncate">
                        마지막: {item.lastContactAt || '기록 없음'}
                      </span>
                      <span className={cn(
                        "font-mono shrink-0 ml-2 font-bold",
                        isCompleted
                          ? "text-neutral-400 dark:text-neutral-500"
                          : "text-amber-700 dark:text-amber-400"
                      )}>
                        예정: {item.nextContactDate}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </motion.div>
      )}

      {/* Submission Deadlines Alerts */}
      {upcomingSubmissionDeadlines.length > 0 && (
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-purple-50 dark:bg-purple-900/10 border border-purple-100 dark:border-purple-900/20 rounded-2xl overflow-hidden mb-6"
        >
          <button 
            onClick={() => setIsSubmissionDeadlineExpanded(!isSubmissionDeadlineExpanded)}
            className="w-full p-4 sm:p-6 flex items-center justify-between gap-2 text-left hover:bg-purple-100/50 dark:hover:bg-purple-900/20 transition-colors"
          >
            <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 min-w-0">
              <Clock size={20} className="shrink-0" />
              <h3 className="font-bold text-sm sm:text-base break-keep">제출마감 예정 알림 ({dashboardSettings.deadlineDays}일 이내) - {upcomingSubmissionDeadlines.length}건</h3>
            </div>
            <div className="text-purple-600 dark:text-purple-400 shrink-0">
              {isSubmissionDeadlineExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </div>
          </button>
          
          {isSubmissionDeadlineExpanded && (
            <div className="px-4 pb-4 sm:px-6 sm:pb-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {upcomingSubmissionDeadlines.map((task, idx) => {
                const deadlineInfo = (() => {
                  const items: { date: Date, isAllDay: boolean }[] = [];
                  if (task.submissionDeadline) {
                    // Default submission deadline is treated as all day
                    items.push({ date: new Date(task.submissionDeadline), isAllDay: true });
                  }
                  task.schedules?.forEach(s => {
                    if (s.type === 'deadline' && !s.completed) {
                      const d = new Date(s.date);
                      if (s.time && !s.isAllDay) {
                        const [hours, minutes] = s.time.split(':').map(Number);
                        d.setHours(hours, minutes);
                      } else {
                        d.setHours(0, 0, 0, 0);
                      }
                      items.push({ date: d, isAllDay: s.isAllDay });
                    }
                  });
                  if (items.length === 0) return null;
                  return items.sort((a, b) => a.date.getTime() - b.date.getTime())[0];
                })();

                const deadlineDate = deadlineInfo?.date;
                const isAllDay = deadlineInfo?.isAllDay;
                const dDay = deadlineDate ? Math.ceil((deadlineDate.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)) : NaN;

                return (
                  <div 
                    key={task.id ? `sub-${task.id}-${idx}` : `sub-${idx}`} 
                    onClick={() => onTaskClick(task.id)}
                    className="bg-white dark:bg-neutral-900 p-4 rounded-xl border border-purple-100 dark:border-purple-900/20 shadow-sm flex items-center justify-between cursor-pointer hover:border-purple-400 dark:hover:border-purple-500 transition-all group"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm dark:text-white truncate group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">{getTaskCustomerDisplayName(task, customers)}</p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{getTaskContentLabel(task.taskContent, task.customTaskContent) || task.type}</p>
                    </div>
                    <div className="text-right ml-4 shrink-0">
                      <p className="text-xs font-bold text-purple-600 dark:text-purple-400">
                        마감: {deadlineDate ? (isAllDay ? formatDate(deadlineDate) : formatDateTime(deadlineDate)) : '-'}
                      </p>
                      <p className="text-[10px] text-neutral-400 dark:text-neutral-500">D-{isNaN(dDay) ? '?' : dDay}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </motion.div>
      )}

      {/* Visa Expiry Alerts */}
      {expiringVisas.length > 0 && (
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-rose-50 dark:bg-rose-900/10 border border-rose-100 dark:border-rose-900/20 rounded-2xl overflow-hidden"
        >
          <button 
            onClick={() => setIsVisaExpanded(!isVisaExpanded)}
            className="w-full p-4 sm:p-6 flex items-center justify-between gap-2 text-left hover:bg-rose-100/50 dark:hover:bg-rose-900/20 transition-colors"
          >
            <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 min-w-0">
              <AlertCircle size={20} className="shrink-0" />
              <h3 className="font-bold text-sm sm:text-base break-keep">체류자격 만료 예정 알림 ({dashboardSettings.visaExpiryMonths}개월 이내) - {expiringVisas.length}명</h3>
            </div>
            <div className="text-rose-600 dark:text-rose-400 shrink-0">
              {isVisaExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </div>
          </button>
          
          {isVisaExpanded && (
            <div className="px-4 pb-4 sm:px-6 sm:pb-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {expiringVisas.map((customer, idx) => (
                <div 
                  key={customer.id ? `visa-${customer.id}-${idx}` : `visa-${idx}`} 
                  onClick={() => {
                    onCustomerClick(customer.id);
                  }}
                  className="bg-white dark:bg-neutral-900 p-4 rounded-xl border border-rose-100 dark:border-rose-900/20 shadow-sm flex items-center justify-between gap-2 min-w-0 cursor-pointer hover:border-rose-400 dark:hover:border-rose-500 transition-all"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm dark:text-white truncate">{customer.name}</p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{customer.visaType} | {customer.contact}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-bold text-rose-600 dark:text-rose-400">만료: {formatDate(customer.visaExpiryDate!)}</p>
                    <p className="text-[10px] text-neutral-400 dark:text-neutral-500">D-{Math.ceil((new Date(customer.visaExpiryDate!).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      )}

      {/* Monthly Calendar */}
      <div id="dashboard-monthly-calendar" className="space-y-4 scroll-mt-20 min-w-0">
        <div className="flex items-center gap-2">
          <CalendarIcon className="text-blue-600 dark:text-blue-400 shrink-0" size={24} />
          <h3 className="text-xl font-bold dark:text-white">월간 일정</h3>
        </div>
        <CalendarView tasks={filteredTasksForCalendar} profile={profile} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Task Status Chart */}
        <div className="lg:col-span-2 bg-white dark:bg-neutral-900 p-4 sm:p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-bold dark:text-white">업무 진행 현황</h3>
                {selectedStatusFilter && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 font-bold border border-blue-200 dark:border-blue-800/80 animate-in fade-in duration-150">
                    '{selectedStatusFilter}' 선택됨
                  </span>
                )}
              </div>
              {selectedStatusFilter && (
                <button
                  type="button"
                  onClick={() => setSelectedStatusFilter(null)}
                  className="text-xs text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-white font-medium hover:underline cursor-pointer"
                >
                  전체 초기화
                </button>
              )}
            </div>
            <div className="relative h-72 select-none outline-none [&_*]:outline-none [&_*]:focus:outline-none [&_*]:focus-visible:outline-none [&_svg]:outline-none [&_.recharts-surface]:outline-none [&_.recharts-wrapper]:outline-none">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart 
                  data={taskStatusData}
                  margin={{ top: 10, right: 10, left: -20, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={theme === 'dark' ? '#333' : '#f0f0f0'} />
                  <XAxis 
                    dataKey="name" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fontSize: 12, fill: theme === 'dark' ? '#999' : '#666' }}
                  />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: theme === 'dark' ? '#999' : '#666' }} />
                  <Tooltip 
                    cursor={{ 
                      fill: theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)', 
                      radius: 8,
                      style: { pointerEvents: 'none' } 
                    }}
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        const data = payload[0];
                        const name = data.payload?.name || label || '';
                        const count = data.value;
                        return (
                          <div className="px-3 py-2 bg-white dark:bg-neutral-850 rounded-xl shadow-xl border border-neutral-200/80 dark:border-neutral-700 text-xs pointer-events-none select-none">
                            <p className="font-bold text-neutral-900 dark:text-white">{name} {count}건</p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar 
                    dataKey="value" 
                    fill="#3b82f6" 
                    radius={[6, 6, 0, 0]} 
                    barSize={38}
                  >
                    {taskStatusData.map((entry, index) => {
                      const isSelected = selectedStatusFilter === entry.name;
                      const isAnySelected = Boolean(selectedStatusFilter);
                      const baseColors = ['#3b82f6', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#6366f1'];
                      const fill = baseColors[index % baseColors.length];
                      return (
                        <Cell 
                          key={`cell-${index}`} 
                          fill={fill}
                          fillOpacity={isAnySelected ? (isSelected ? 1 : 0.25) : 1}
                          className="transition-all duration-200"
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>

              {/* 100% Reliable HTML overlay click columns */}
              {taskStatusData.length > 0 && (
                <div 
                  className="absolute top-2 bottom-7 right-2 flex pointer-events-auto z-10"
                  style={{ left: '32px' }}
                >
                  {taskStatusData.map((st, sIdx) => (
                    <button
                      key={`clickzone-${st.name}-${sIdx}`}
                      type="button"
                      onClick={() => {
                        setSelectedStatusFilter(prev => prev === st.name ? null : st.name);
                        subscribeTasks();
                      }}
                      title={`${st.name} (${st.value}건) 클릭하여 최근 업무 보기`}
                      className="flex-1 h-full cursor-pointer bg-transparent hover:bg-neutral-500/5 active:bg-neutral-500/10 transition-colors focus:outline-none rounded-lg"
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Quick Filter Pill Buttons under Chart */}
          <div className="flex items-center gap-1.5 flex-wrap pt-3 border-t border-neutral-100 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => setSelectedStatusFilter(null)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer",
                !selectedStatusFilter 
                  ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-2xs"
                  : "bg-neutral-100 hover:bg-neutral-200 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:text-white"
              )}
            >
              전체
            </button>
            {taskStatusData.map((st, idx) => {
              const isSelected = selectedStatusFilter === st.name;
              const baseColors = ['#3b82f6', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#6366f1'];
              const color = baseColors[idx % baseColors.length];
              return (
                <button
                  key={`status-filter-${st.name}-${idx}`}
                  type="button"
                  onClick={() => {
                    setSelectedStatusFilter(prev => prev === st.name ? null : st.name);
                    subscribeTasks();
                  }}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs",
                    isSelected
                      ? "text-white shadow-xs"
                      : "bg-neutral-50 hover:bg-neutral-100 text-neutral-700 dark:bg-neutral-850 dark:hover:bg-neutral-800 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700"
                  )}
                  style={isSelected ? { backgroundColor: color } : {}}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: isSelected ? '#ffffff' : color }} />
                  <span>{st.name}</span>
                  <span className={cn("text-[10px] px-1 rounded font-bold", isSelected ? "bg-black/20 text-white" : "bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300")}>
                    {st.value}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Recent Tasks / Filtered Tasks List */}
        <div className="bg-white dark:bg-neutral-900 p-4 sm:p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 shadow-sm flex flex-col min-w-0">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-neutral-100 dark:border-neutral-800">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-lg font-bold dark:text-white truncate">
                {selectedStatusFilter ? `${selectedStatusFilter}` : '최근 업무'}
              </h3>
              {selectedStatusFilter && (
                <span className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 rounded-full text-xs font-bold shrink-0">
                  {displayedRecentTasks.length}건
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {selectedStatusFilter ? (
                <button 
                  type="button"
                  onClick={() => setSelectedStatusFilter(null)}
                  className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  전체보기
                </button>
              ) : (
                <button 
                  type="button"
                  onClick={onViewAllTasks}
                  className="text-sm text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer"
                >
                  전체보기
                </button>
              )}
            </div>
          </div>
          <div className="space-y-3 overflow-y-auto max-h-[310px] pr-1">
            {displayedRecentTasks.map((task, idx) => (
              <div 
                key={task.id ? `rec-${task.id}-${idx}` : `rec-${idx}`} 
                onClick={() => onTaskClick(task.id)}
                className="flex items-start gap-3 p-3 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer border border-transparent hover:border-neutral-200 dark:hover:border-neutral-700 shadow-2xs"
              >
                <div className={cn(
                  "mt-1 w-2.5 h-2.5 rounded-full shrink-0",
                  isTaskCompleted(task.status, taskStatuses.length > 0 ? taskStatuses : DEFAULT_TASK_STATUSES) ? "bg-emerald-500" : "bg-blue-500"
                )} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold truncate dark:text-white">{task.type}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{getTaskCustomerDisplayName(task, customers)}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-medium text-neutral-400 dark:text-neutral-500">{formatDate(task.contractDate || task.createdAt)}</p>
                  <p className={cn(
                    "text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mt-1",
                    isTaskCompleted(task.status, taskStatuses.length > 0 ? taskStatuses : DEFAULT_TASK_STATUSES)
                      ? "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-500 dark:text-emerald-400" 
                      : "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400"
                  )}>
                    {(() => {
                      const curStatuses = taskStatuses.length > 0 ? taskStatuses : DEFAULT_TASK_STATUSES;
                      const matched = curStatuses.find(ts => 
                        ts.key.toLowerCase() === (task.status || '').toLowerCase() || 
                        ts.label.toLowerCase() === (task.status || '').toLowerCase() ||
                        ts.id.toLowerCase() === (task.status || '').toLowerCase()
                      );
                      return matched ? matched.label : (task.status || '상담');
                    })()}
                  </p>
                </div>
              </div>
            ))}
            {displayedRecentTasks.length === 0 && (
              <div className="text-center py-8 text-neutral-400">
                <Clock size={32} className="mx-auto mb-2 opacity-20" />
                <p className="text-sm">
                  {selectedStatusFilter ? `'${selectedStatusFilter}' 상태의 업무가 없습니다.` : '최근 업무가 없습니다.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Upcoming SNS Content Alerts */}
      {upcomingSNS.length > 0 && (
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-indigo-50 dark:bg-indigo-900/10 border border-indigo-100 dark:border-indigo-900/20 rounded-2xl overflow-hidden mt-8"
        >
          <button 
            onClick={() => setIsSNSExpanded(!isSNSExpanded)}
            className="w-full p-4 sm:p-6 flex items-center justify-between gap-2 text-left hover:bg-indigo-100/50 dark:hover:bg-indigo-900/20 transition-colors"
          >
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 min-w-0">
              <Share2 size={20} className="shrink-0" />
              <h3 className="font-bold text-sm sm:text-base break-keep">업로드 예정 콘텐츠 ({dashboardSettings.snsDays}일 이내) - {upcomingSNS.length}건</h3>
            </div>
            <div className="text-indigo-600 dark:text-indigo-400 shrink-0">
              {isSNSExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </div>
          </button>
          
          {isSNSExpanded && (
            <div className="px-4 pb-4 sm:px-6 sm:pb-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {upcomingSNS.map((post, idx) => (
                <div 
                  key={post.id ? `sns-${post.id}-${idx}` : `sns-${idx}`} 
                  onClick={() => {
                    setSelectedSNSPost(post);
                    setIsSNSModalOpen(true);
                  }}
                  className="bg-white dark:bg-neutral-900 p-4 rounded-xl border border-indigo-100 dark:border-indigo-900/20 shadow-sm flex items-center justify-between cursor-pointer hover:border-indigo-400 dark:hover:border-indigo-500 transition-all"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={cn(
                        "text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase",
                        post.channel === 'blog' ? "bg-emerald-50 text-emerald-500 border-emerald-200" :
                        post.channel === 'youtube' ? "bg-red-50 text-red-600 border-red-200" :
                        "bg-pink-50 text-pink-600 border-pink-200"
                      )}>
                        {post.channel}
                      </span>
                      <p className="font-bold text-sm dark:text-white truncate">{post.title}</p>
                    </div>
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400">담당자: {post.createdByName}</p>
                  </div>
                  <div className="text-right ml-4 shrink-0">
                    <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400">예정: {formatDate(post.uploadDate)}</p>
                    <p className="text-[10px] text-neutral-400 dark:text-neutral-500">D-{Math.ceil((new Date(post.uploadDate).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      )}
      {/* SNS Post Modal */}
      <AnimatePresence>
        {isSNSModalOpen && selectedSNSPost && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">콘텐츠 상세</h3>
                <button onClick={() => setIsSNSModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
              </div>
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <span className={cn(
                    "text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase",
                    selectedSNSPost.channel === 'blog' ? "bg-emerald-50 text-emerald-500 border-emerald-200" :
                    selectedSNSPost.channel === 'youtube' ? "bg-red-50 text-red-600 border-red-200" :
                    "bg-pink-50 text-pink-600 border-pink-200"
                  )}>
                    {selectedSNSPost.channel}
                  </span>
                  <h4 className="font-bold text-lg dark:text-white">{selectedSNSPost.title}</h4>
                </div>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap">{selectedSNSPost.content}</p>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  <p>업로드 예정일: {formatDate(selectedSNSPost.uploadDate)}</p>
                  <p>담당자: {selectedSNSPost.createdByName}</p>
                </div>
              </div>
              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800">
                <button 
                  onClick={() => setIsSNSModalOpen(false)}
                  className="w-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Announcement Modal */}
      <AnimatePresence>
        {isAnnouncementModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold dark:text-white">{selectedAnnouncement ? '공지사항 수정' : '공지사항 작성'}</h3>
                <button onClick={() => setIsAnnouncementModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
              </div>
              <form onSubmit={handleSaveAnnouncement} className="p-6 space-y-6">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">제목</label>
                  <input 
                    required
                    type="text" 
                    placeholder="공지 제목을 입력하세요"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    value={announcementFormData.title}
                    onChange={(e) => setAnnouncementFormData({ ...announcementFormData, title: e.target.value })}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">내용</label>
                  <textarea
                    required
                    rows={6}
                    value={announcementFormData.content}
                    onChange={(e) => setAnnouncementFormData({ ...announcementFormData, content: e.target.value })}
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all dark:text-white resize-none"
                    placeholder="공지 내용을 상세히 작성하세요."
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input 
                    type="checkbox" 
                    id="isPinned"
                    checked={announcementFormData.isPinned}
                    onChange={(e) => setAnnouncementFormData({ ...announcementFormData, isPinned: e.target.checked })}
                    className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500"
                  />
                  <label htmlFor="isPinned" className="text-sm font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer">상단 고정 (중요 공지)</label>
                </div>

                <div className="pt-6 flex gap-3">
                  <button 
                    type="button"
                    onClick={() => setIsAnnouncementModalOpen(false)}
                    className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    취소
                  </button>
                  <button 
                    type="submit"
                    disabled={isSaving}
                    className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl hover:bg-blue-700 transition-colors shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {isSaving ? '저장 중...' : (
                      <>
                        <Save size={20} />
                        저장
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Announcement Detail View Modal */}
      <AnimatePresence>
        {viewingAnnouncement && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 flex flex-col max-h-[85vh]"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span>
                  <h3 className="text-lg font-bold dark:text-white">공지사항 상세</h3>
                  {viewingAnnouncement.isPinned && (
                    <span className="bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 text-xs px-2 py-0.5 rounded-full font-bold ml-2">중요</span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {(profile.role === 'admin' || profile.role === 'manager') && (
                    <div className="flex gap-1.5">
                      <button 
                        onClick={() => {
                          const target = viewingAnnouncement;
                          setViewingAnnouncement(null);
                          handleOpenAnnouncementModal(target);
                        }}
                        className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl text-neutral-500 hover:text-blue-500 transition-colors"
                        title="수정"
                      >
                        <Edit2 size={18} />
                      </button>
                      <button 
                        onClick={() => {
                          setDeleteConfirmId(viewingAnnouncement.id);
                          setViewingAnnouncement(null);
                        }}
                        className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl text-neutral-500 hover:text-rose-500 transition-colors"
                        title="삭제"
                      >
                        <Trash2 size={18} />
                      </button>
                    </div>
                  )}
                  <button 
                    onClick={() => setViewingAnnouncement(null)} 
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-250 transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-8 space-y-6">
                <div>
                  <h1 className="text-2xl font-bold text-neutral-900 dark:text-white mb-4 leading-snug">
                    {viewingAnnouncement.title}
                  </h1>
                  <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-800/40 p-3 rounded-xl">
                    <User size={16} className="text-neutral-400" />
                    <span className="font-bold text-neutral-800 dark:text-neutral-200">
                      {viewingAnnouncement.createdByName}
                    </span>
                    <span>•</span>
                    <span className="text-xs text-neutral-400">
                      공지일: {formatDate(viewingAnnouncement.createdAt)}
                    </span>
                  </div>
                </div>

                <div className="prose dark:prose-invert max-w-none text-neutral-800 dark:text-neutral-200 text-sm sm:text-base leading-relaxed whitespace-pre-wrap py-4 border-t border-neutral-150/60 dark:border-neutral-800/60 font-medium font-sans">
                  <Markdown 
                    remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]}
                    components={{
                      a: ({node, ...props}) => (
                        <a 
                          {...props} 
                          target="_blank" 
                          rel="noopener noreferrer" 
                          className="text-gray-500 dark:text-gray-400 font-bold no-underline hover:text-black dark:hover:text-white transition-all"
                        />
                      )
                    }}
                  >
                    {escapeMarkdownLists(viewingAnnouncement.content || '')}
                  </Markdown>
                </div>
              </div>

              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/50 flex justify-end">
                <button 
                  onClick={() => setViewingAnnouncement(null)}
                  className="px-6 py-2.5 bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 font-bold rounded-xl transition-all"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmModal
        isOpen={saveConfirm}
        title="공지사항 저장"
        message="입력하신 내용으로 공지사항을 저장하시겠습니까?"
        confirmText="저장"
        onConfirm={() => handleSaveAnnouncement()}
        onCancel={() => setSaveConfirm(false)}
        type="info"
        isLoading={isSaving}
      />

      <ConfirmModal
        isOpen={!!deleteConfirmId}
        title="공지사항 삭제"
        message="정말 이 공지사항을 삭제하시겠습니까? 삭제된 내용은 복구할 수 없습니다."
        confirmText="삭제"
        onConfirm={() => deleteConfirmId && handleDeleteAnnouncement(deleteConfirmId)}
        onCancel={() => setDeleteConfirmId(null)}
        type="danger"
        isLoading={isDeleting}
      />

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {selectedSeekerIdForModal && (
        <React.Suspense fallback={null}>
          <ForeignJobSeekerDetailModal
            isOpen={true}
            seekerId={selectedSeekerIdForModal}
            onClose={() => setSelectedSeekerIdForModal(null)}
            initialViewMode={true}
          />
        </React.Suspense>
      )}

      {/* 순이익 및 지출정산 내역 상세 모달 */}
      <AnimatePresence>
        {isSettlementDetailModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="p-5 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between bg-neutral-50/60 dark:bg-neutral-800/40">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 rounded-2xl shadow-xs">
                    <TrendingUp size={22} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                        순이익 및 지출정산 상세내역
                      </h3>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300 font-mono">
                        {selectedMonth}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      정산 대상자: <span className="font-semibold text-neutral-800 dark:text-neutral-200">{curUserName || '본인'}</span>
                      {profile?.distributionRate ? ` (순이익 배분율: ${profile.distributionRate}%)` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettlementDetailModalOpen(false)}
                  className="p-2 rounded-xl text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
                {/* 4 Summary Stat Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {/* Card 1: 당월 총 매출 */}
                  <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50">
                    <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 block">당월 총 매출 (수입)</span>
                    <span className="text-base sm:text-lg font-extrabold text-blue-700 dark:text-blue-300 font-mono mt-0.5 block">
                      {formatCurrency(stats.revenue)}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1 block">
                      총 {curMonthIncomeItems.length}건 수입 거래
                    </span>
                  </div>

                  {/* Card 2: 당월 총 지출 */}
                  <div className="p-3.5 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-100 dark:border-rose-900/50">
                    <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 block">당월 총 지출 (전체)</span>
                    <span className="text-base sm:text-lg font-extrabold text-rose-700 dark:text-rose-300 font-mono mt-0.5 block">
                      {formatCurrency(monthlyExpense)}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1 block">
                      총 {curMonthExpenseItems.length}건 지출 항목
                    </span>
                  </div>

                  {/* Card 3: 당월 순이익 */}
                  <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50">
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 block">당월 순이익 (매출 - 지출)</span>
                    <span className={cn(
                      "text-base sm:text-lg font-extrabold font-mono mt-0.5 block",
                      (stats.revenue - monthlyExpense) >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"
                    )}>
                      {formatCurrency(stats.revenue - monthlyExpense)}
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1 block">
                      순이익률: {stats.revenue > 0 ? (((stats.revenue - monthlyExpense) / stats.revenue) * 100).toFixed(1) : 0}%
                    </span>
                  </div>

                  {/* Card 4: 최종 총 정산액 */}
                  <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-700 dark:text-amber-300">최종 총 정산액</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-200/60 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-bold">
                        지급 예정
                      </span>
                    </div>
                    {(() => {
                      const modalSettlement = calculateEmployeeSettlementAmounts(
                        stats.revenue - monthlyExpense,
                        profile?.distributionRate || 0,
                        myMonthlyExpense
                      );
                      return (
                        <>
                          <span className="text-base sm:text-lg font-extrabold text-amber-800 dark:text-amber-300 font-mono mt-0.5 block">
                            {formatSettlementMoneyWithFloor(modalSettlement.finalSettlementAmount)}
                          </span>
                          <div className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-1 leading-tight">
                            배분: {formatSettlementMoneyWithFloor(modalSettlement.baseSettlementAmount)}
                            <br />+ 지출정산: {formatSettlementMoneyWithFloor(modalSettlement.personalExpenseAmount)}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Tab Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 dark:border-neutral-800 pb-3">
                  <div className="inline-flex items-center p-1 bg-neutral-100 dark:bg-neutral-800 rounded-2xl gap-1 text-xs">
                    {/* Tab 1: 지출정산액 내역 (본인 귀속) */}
                    <button
                      type="button"
                      onClick={() => setSettlementModalTab('myExpenses')}
                      className={cn(
                        "px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5",
                        settlementModalTab === 'myExpenses'
                          ? "bg-sky-600 text-white shadow-xs"
                          : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                      )}
                    >
                      <Receipt size={14} />
                      <span>지출정산액 내역 (본인 귀속)</span>
                      <span className={cn(
                        "text-[10px] px-1.5 py-0.2 rounded-full",
                        settlementModalTab === 'myExpenses' ? "bg-white/20 text-white" : "bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300"
                      )}>
                        {myExpenseItems.length}건
                      </span>
                    </button>

                    {/* Tab 2: 당월 전체 지출 내역 */}
                    <button
                      type="button"
                      onClick={() => setSettlementModalTab('allExpenses')}
                      className={cn(
                        "px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5",
                        settlementModalTab === 'allExpenses'
                          ? "bg-rose-600 text-white shadow-xs"
                          : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                      )}
                    >
                      <span>당월 전체 지출</span>
                      <span className={cn(
                        "text-[10px] px-1.5 py-0.2 rounded-full",
                        settlementModalTab === 'allExpenses' ? "bg-white/20 text-white" : "bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300"
                      )}>
                        {curMonthExpenseItems.length}건
                      </span>
                    </button>

                    {/* Tab 3: 당월 전체 수입 내역 */}
                    <button
                      type="button"
                      onClick={() => setSettlementModalTab('allIncome')}
                      className={cn(
                        "px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer flex items-center gap-1.5",
                        settlementModalTab === 'allIncome'
                          ? "bg-blue-600 text-white shadow-xs"
                          : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                      )}
                    >
                      <span>당월 전체 수입</span>
                      <span className={cn(
                        "text-[10px] px-1.5 py-0.2 rounded-full",
                        settlementModalTab === 'allIncome' ? "bg-white/20 text-white" : "bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300"
                      )}>
                        {curMonthIncomeItems.length}건
                      </span>
                    </button>
                  </div>

                  <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    {settlementModalTab === 'myExpenses' && (
                      <span>본인 정산 합계: <strong className="text-sky-600 dark:text-sky-400 font-mono text-sm">{formatCurrency(myMonthlyExpense)}</strong></span>
                    )}
                    {settlementModalTab === 'allExpenses' && (
                      <span>전체 지출 합계: <strong className="text-rose-600 dark:text-rose-400 font-mono text-sm">{formatCurrency(monthlyExpense)}</strong></span>
                    )}
                    {settlementModalTab === 'allIncome' && (
                      <span>전체 수입 합계: <strong className="text-blue-600 dark:text-blue-400 font-mono text-sm">{formatCurrency(stats.revenue)}</strong></span>
                    )}
                  </div>
                </div>

                {/* Table Breakdown */}
                <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden shadow-xs">
                  <div className="overflow-x-auto max-h-[360px]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-neutral-50 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold">일자</th>
                          <th className="py-2.5 px-3 font-semibold">구분 / 항목</th>
                          <th className="py-2.5 px-3 font-semibold">고객명 / 업무</th>
                          <th className="py-2.5 px-3 font-semibold text-right">금액</th>
                          <th className="py-2.5 px-3 font-semibold">계좌 / 담당</th>
                          <th className="py-2.5 px-3 font-semibold">메모 / 비고</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                        {settlementModalTab === 'myExpenses' && myExpenseItems.map((item: any, idx: number) => (
                          <tr key={`my-exp-${item.id || idx}`} className="hover:bg-sky-50/50 dark:hover:bg-sky-950/20 transition-colors">
                            <td className="py-2.5 px-3 font-mono font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                              {item.date || '-'}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="px-2 py-0.5 rounded-md font-bold text-[11px] bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                                {item.category || '정산 지출'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-medium text-neutral-900 dark:text-white">
                              <div>{item.customerName || '-'}</div>
                              {item.taskContent && (
                                <div className="text-[11px] text-neutral-400 truncate max-w-[180px]">{item.taskContent}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                              -{formatCurrency(item.amount)}
                            </td>
                            <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                              <span className="px-1.5 py-0.5 bg-neutral-100 dark:bg-neutral-800 rounded text-[11px] font-medium">
                                {item.bankAccount || '-'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-neutral-500 dark:text-neutral-400 max-w-[200px] truncate">
                              {item.memo || '-'}
                            </td>
                          </tr>
                        ))}

                        {settlementModalTab === 'myExpenses' && myExpenseItems.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-neutral-400">
                              본인 명의 또는 본인 담당으로 등록된 당월 지출정산 내역이 없습니다.
                            </td>
                          </tr>
                        )}

                        {settlementModalTab === 'allExpenses' && curMonthExpenseItems.map((item: any, idx: number) => (
                          <tr key={`all-exp-${item.id || idx}`} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors">
                            <td className="py-2.5 px-3 font-mono font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                              {item.date || '-'}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="px-2 py-0.5 rounded-md font-bold text-[11px] bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
                                {item.category || '지출'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-medium text-neutral-900 dark:text-white">
                              <div>{item.customerName || '-'}</div>
                              {item.taskContent && (
                                <div className="text-[11px] text-neutral-400 truncate max-w-[180px]">{item.taskContent}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                              -{formatCurrency(item.amount)}
                            </td>
                            <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                              {item.bankAccount || '-'}
                            </td>
                            <td className="py-2.5 px-3 text-neutral-500 dark:text-neutral-400 max-w-[200px] truncate">
                              {item.memo || '-'}
                            </td>
                          </tr>
                        ))}

                        {settlementModalTab === 'allExpenses' && curMonthExpenseItems.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-neutral-400">
                              당월 전체 지출 내역이 없습니다.
                            </td>
                          </tr>
                        )}

                        {settlementModalTab === 'allIncome' && curMonthIncomeItems.map((item: any, idx: number) => (
                          <tr key={`all-inc-${item.id || idx}`} className="hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors">
                            <td className="py-2.5 px-3 font-mono font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                              {item.date || '-'}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="px-2 py-0.5 rounded-md font-bold text-[11px] bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                                {item.category || '수임료'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-medium text-neutral-900 dark:text-white">
                              <div>{item.customerName || '-'}</div>
                              {item.taskContent && (
                                <div className="text-[11px] text-neutral-400 truncate max-w-[180px]">{item.taskContent}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                              +{formatCurrency(item.amount)}
                            </td>
                            <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                              {item.bankAccount || (item.paymentMethod === 'bank_transfer' ? '계좌이체' : item.paymentMethod === 'card' ? '카드' : item.paymentMethod || '-')}
                            </td>
                            <td className="py-2.5 px-3 text-neutral-500 dark:text-neutral-400 max-w-[200px] truncate">
                              {item.memo || '-'}
                            </td>
                          </tr>
                        ))}

                        {settlementModalTab === 'allIncome' && curMonthIncomeItems.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-neutral-400">
                              당월 전체 수입 내역이 없습니다.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="p-4 sm:p-5 border-t border-neutral-100 dark:border-neutral-800 flex flex-col sm:flex-row items-center justify-between gap-3 bg-neutral-50/50 dark:bg-neutral-800/50 text-xs">
                <div className="text-neutral-500 dark:text-neutral-400">
                  💡 지출정산액은 본인 명의 계좌/카드 결제 건 및 본인 담당 업무에서 지출된 환급 대상 비용의 합계입니다.
                </div>
                <div className="flex items-center gap-2">
                  {canAccessFinanceMenu && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettlementDetailModalOpen(false);
                      setActiveNav('finance');
                    }}
                    className="px-3.5 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 font-bold rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>재무관리 상세 바로가기</span>
                    <ExternalLink size={13} />
                  </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsSettlementDetailModalOpen(false)}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
                  >
                    닫기
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
