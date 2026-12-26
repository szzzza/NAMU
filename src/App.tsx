import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useData } from './contexts/DataContext';
// Deployment trigger comment - v2
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  signOut, 
  User as FirebaseUser,
  GoogleAuthProvider
} from 'firebase/auth';
import { 
  doc, 
  getDoc, 
  setDoc, 
  onSnapshot, 
  collection, 
  query, 
  orderBy, 
  limit,
  addDoc,
  updateDoc,
  deleteDoc,
  where,
  getDocs
} from 'firebase/firestore';
import { 
  LayoutDashboard, 
  Users, 
  Briefcase, 
  Calendar, 
  Settings, 
  LogOut, 
  Plus, 
  Search, 
  Bell, 
  Menu, 
  X,
  ChevronRight,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileText,
  Share2,
  TrendingUp,
  UserPlus,
  Send,
  ChevronDown,
  Sun,
  Moon,
  Info,
  CheckCircle,
  AlertTriangle,
  ArrowRightLeft,
  Shield,
  Leaf,
  Coins,
  Globe,
  Calculator,
  Sparkles,
  ArrowUpRight,
  ArrowDownRight,
  DollarSign,
  ClipboardList,
  Layers,
  Database,
  Phone
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db, googleProvider, handleFirestoreError, OperationType, subscribeQuotaExceeded, getQuotaExceeded, resetQuotaExceeded } from './firebase';
import { cn, formatCurrency, formatDate } from './lib/utils';
import { retryPendingOrphanUploads } from './services/unifiedFileService';
import {
  hasOtherAccountPersonalCache,
  getPendingOrphanUploadsCount,
  setPersonalCacheWriteBlocked,
  isPersonalCacheWriteBlocked,
} from './utils/personalCache';
import { initGlobalAutoHideScrollbar } from './utils/globalAutoHideScrollbar';
import { UnifiedDocumentPreviewHost } from './components/common/UnifiedDocumentPreviewModal';
import { 
  UserProfile, 
  Customer, 
  Task, 
  SNSPost, 
  TaskStatus, 
  SNSChannel, 
  SNSPostStatus,
  Notification,
  ImmigrationTaskDraft,
  TaskOpenOptions
} from './types';

// Components
import Dashboard from './components/Dashboard';
import type { FinanceTab } from './types/finance';
import Toast from './components/Toast';
import WorkFieldFloatingSubmenu from './components/WorkFieldFloatingSubmenu';
import {
  WORK_FIELDS,
  WorkField,
  WorkFieldId,
  TaskListFieldSelection,
  TaskListRecruitmentTab,
  getWorkFieldById,
  getWorkFieldByToolNavId,
  getWorkFieldToolTrail,
  workFieldToolsContainNav,
  getFirstWorkFieldToolNavId,
} from './config/workFields';
import { playNamuNotificationSound } from './utils/sound';
import {
  RolePermissionsMap,
  canAccessMenu,
  canAccessNavItem,
  getAllowedFinanceTabs,
  getFirstAccessibleNav,
  hasAnyFinanceAccess,
  resolveAuthorizedNavTarget,
  FINANCE_NAV_ID_TO_TAB,
  FINANCE_TAB_TO_NAV_ID,
} from './utils/menuPermissionUtils';

const lazyWithRetry = <T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) =>
  React.lazy(async () => {
    try {
      return await factory();
    } catch (err: any) {
      const msg = err?.message || String(err || '');
      const isDynamicFetchError =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('error loading dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        err?.name === 'ChunkLoadError';

      if (isDynamicFetchError) {
        console.warn('[lazyWithRetry] Retrying dynamic import...', msg);
        try {
          await new Promise((resolve) => setTimeout(resolve, 500));
          return await factory();
        } catch (retryErr) {
          const key = 'last_dynamic_chunk_reload';
          const lastReload = sessionStorage.getItem(key);
          const now = Date.now();
          if (!lastReload || now - parseInt(lastReload, 10) > 8000) {
            sessionStorage.setItem(key, String(now));
            window.location.reload();
            return new Promise(() => {}) as any;
          }
          throw retryErr;
        }
      }
      throw err;
    }
  });

const CustomerList = lazyWithRetry(() => import('./components/CustomerList'));
const TaskList = lazyWithRetry(() => import('./components/TaskList'));
const SNSCalendar = lazyWithRetry(() => import('./components/SNSCalendar'));
const AdminSettings = lazyWithRetry(() => import('./components/AdminSettings'));
const ProfileSettings = lazyWithRetry(() => import('./components/ProfileSettings'));
const ConsultationLogList = lazyWithRetry(() => import('./components/ConsultationLogList'));
const TaskProcessingLogList = lazyWithRetry(() => import('./components/TaskProcessingLogList'));
const TaskGuide = lazyWithRetry(() => import('./components/TaskGuide'));
const ImmigrationTaskGuide = lazyWithRetry(() => import('./components/ImmigrationTaskGuide'));
const PointsCalculator = lazyWithRetry(() => import('./components/PointsCalculator'));
const ImmigrationTasksJobs = lazyWithRetry(() => import('./components/ImmigrationTasksJobs'));
const ImmigrationTasksForeigners = lazyWithRetry(() => import('./components/ImmigrationTasksForeigners'));
const TaskTransferList = lazyWithRetry(() => import('./components/TaskTransferList'));
const ConfirmModal = lazyWithRetry(() => import('./components/ConfirmModal'));
const NotificationSettings = lazyWithRetry(() => import('./components/NotificationSettings'));
const FinanceManagement = lazyWithRetry(() => import('./components/FinanceManagement'));
const WorkContacts = lazyWithRetry(() => import('./components/WorkContacts'));

type NavItem = 'dashboard' | 'customers' | 'customer-list' | 'consultation-log' | 'tasks' | 'task-list' | 'task-processing-log' | 'task-transfer' | 'immigration-tasks' | 'immigration-tasks-requirements' | 'immigration-tasks-points-calculator' | 'immigration-tasks-jobs-category' | 'immigration-tasks-jobs' | 'immigration-tasks-foreigners' | 'task-guide' | 'guide-visa' | 'guide-permit' | 'guide-corp' | 'guide-land' | 'guide-etc' | 'work-contacts' | 'sns' | 'finance' | 'finance-income' | 'finance-expense' | 'finance-receivable' | 'finance-settlement' | 'settings' | 'admin-settings' | 'admin-settings-users' | 'admin-settings-visa' | 'admin-settings-templates' | 'admin-settings-dashboard' | 'admin-settings-ocr' | 'admin-settings-data' | 'notification-settings';

const isItemActive = (
  item: any,
  currentNav: string,
  currentTaskListField: TaskListFieldSelection,
): boolean => {
  if (item.workFields && Array.isArray(item.workFields)) {
    const fields: WorkField[] = item.workFields;
    if ((currentNav === 'task-list' || currentNav === 'tasks') && currentTaskListField !== null) {
      return fields.some((field) => field.id === currentTaskListField);
    }
    return fields.some(
      (field) =>
        (field.menuPermissionId && currentNav === field.menuPermissionId) ||
        workFieldToolsContainNav(field.tools, currentNav),
    );
  }
  if (item.id === 'task-list') {
    return (
      (currentNav === 'task-list' || currentNav === 'tasks') &&
      (currentTaskListField === null || currentTaskListField === 'recruitment')
    );
  }
  if (item.id === 'tasks') {
    if (currentNav === 'tasks' || currentNav === 'task-list') return true;
    if (getWorkFieldByToolNavId(currentNav)) return true;
  }
  if (item.id === currentNav) return true;
  if (item.subItems && Array.isArray(item.subItems)) {
    return item.subItems.some((sub: any) => isItemActive(sub, currentNav, currentTaskListField));
  }
  return false;
};

const getNavBreadcrumbs = (
  items: any[],
  currentNav: string,
  currentTaskListField: TaskListFieldSelection,
): string[] => {
  if (currentNav === 'task-list' || currentNav === 'tasks') {
    if (currentTaskListField === 'recruitment') {
      return ['업무관리', '구인구직'];
    }
    if (currentTaskListField) {
      const field = getWorkFieldById(currentTaskListField);
      if (field) {
        return ['업무관리', field.label];
      }
    }
    return ['업무관리', '업무목록'];
  }

  const toolField = getWorkFieldByToolNavId(currentNav);
  if (toolField) {
    const trail = getWorkFieldToolTrail(toolField.tools, currentNav);
    return ['업무관리', toolField.label, ...trail];
  }

  for (const item of items) {
    if (item.id === currentNav) {
      return [item.label];
    }
    if (item.subItems && Array.isArray(item.subItems)) {
      const subPath = getNavBreadcrumbs(item.subItems, currentNav, currentTaskListField);
      if (subPath.length > 0) {
        return [item.label, ...subPath];
      }
    }
  }
  return [];
};

export default function App() {

  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [rolePermissionsMap, setRolePermissionsMap] = useState<RolePermissionsMap>({});
  const hasInitializedNavRef = useRef(false);
  const [companyName, setCompanyName] = useState(() => {
    try {
      return localStorage.getItem('cached_company_name') || 'NAMU';
    } catch {
      return 'NAMU';
    }
  });
  
  const [loading, setLoading] = useState(true);
  const [activeNav, setActiveNav] = useState<NavItem>('dashboard');
  const [isPromotionOpen, setIsPromotionOpen] = useState(false);
  const [isFinanceOpen, setIsFinanceOpen] = useState(false);
  const [isTasksOpen, setIsTasksOpen] = useState(false);
  const [isTaskGuideOpen, setIsTaskGuideOpen] = useState(false);
  const [taskListField, setTaskListField] = useState<TaskListFieldSelection>(null);
  const [taskListTab, setTaskListTab] = useState<TaskListRecruitmentTab>('jobSeeker');
  const [isWorkFieldsOpen, setIsWorkFieldsOpen] = useState(false);
  const [openWorkFieldId, setOpenWorkFieldId] = useState<WorkFieldId | null>(null);
  const [workFieldTriggerEl, setWorkFieldTriggerEl] = useState<HTMLElement | null>(null);
  const [isCustomersOpen, setIsCustomersOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAdminSettingsOpen, setIsAdminSettingsOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCalendarShortcutActive, setIsCalendarShortcutActive] = useState(false);
  const pendingScrollToCalendarRef = useRef(false);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const appHeaderRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const headerEl = appHeaderRef.current;
    if (!headerEl) return;
    const updateHeaderHeight = () => {
      const h = headerEl.getBoundingClientRect().height;
      if (h > 0) {
        document.documentElement.style.setProperty('--app-header-h', `${h}px`);
      }
    };
    updateHeaderHeight();
    const observer = new ResizeObserver(updateHeaderHeight);
    observer.observe(headerEl);
    return () => {
      observer.disconnect();
    };
  }, [user, profile, loading]);

  useEffect(() => {
    return initGlobalAutoHideScrollbar();
  }, []);
  const [isProfileSettingsOpen, setIsProfileSettingsOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const [orphanLogoutCount, setOrphanLogoutCount] = useState(0);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(() => getQuotaExceeded());
  const { isRealtimeDisconnected, reconnectRealtimeListeners, clearSessionAndPersonalCache } = useData();
  const clearSessionAndPersonalCacheRef = useRef(clearSessionAndPersonalCache);
  clearSessionAndPersonalCacheRef.current = clearSessionAndPersonalCache;
  const unsubProfileDocRef = useRef<(() => void) | null>(null);
  const unsubRolePermsRef = useRef<(() => void) | null>(null);
  const unsubNotificationsRef = useRef<(() => void) | null>(null);
  const lastAppUidRef = useRef<string | null>(null);
  const [isQuotaDismissed, setIsQuotaDismissed] = useState(() => {
    try {
      const dismissedUntil = localStorage.getItem('quota_notice_dismissed_until');
      if (dismissedUntil) {
        const untilTime = parseInt(dismissedUntil, 10);
        if (Date.now() < untilTime) {
          return true;
        }
      }
    } catch (e) {}
    return false;
  });

  const handleDismissQuotaNotice = () => {
    try {
      const oneDayLater = Date.now() + 24 * 60 * 60 * 1000;
      localStorage.setItem('quota_notice_dismissed_until', String(oneDayLater));
    } catch (e) {}
    setIsQuotaDismissed(true);
    setQuotaExceeded(false);
  };

  useEffect(() => {
    const unsub = subscribeQuotaExceeded(setQuotaExceeded);
    return () => unsub();
  }, []);

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [taskToOpen, setTaskToOpen] = useState<string | null>(null);
  const [taskToOpenOptions, setTaskToOpenOptions] = useState<TaskOpenOptions | null>(null);
  const [pendingTaskDraft, setPendingTaskDraft] = useState<ImmigrationTaskDraft | null>(null);
  const [logTaskIdToOpen, setLogTaskIdToOpen] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [loadingTakingLonger, setLoadingTakingLonger] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (loading || (user && !profile)) {
        setLoadingTakingLonger(true);
      }
    }, 6000);
    return () => clearTimeout(timer);
  }, [loading, user, profile]);

  useEffect(() => {
    const idleTimer = setTimeout(() => {
      import('./components/TaskList').catch(() => {});
    }, 1200);
    return () => clearTimeout(idleTimer);
  }, []);

  const teardownAppListeners = () => {
    if (unsubProfileDocRef.current) {
      try { unsubProfileDocRef.current(); } catch {}
      unsubProfileDocRef.current = null;
    }
    if (unsubRolePermsRef.current) {
      try { unsubRolePermsRef.current(); } catch {}
      unsubRolePermsRef.current = null;
    }
    if (unsubNotificationsRef.current) {
      try { unsubNotificationsRef.current(); } catch {}
      unsubNotificationsRef.current = null;
    }
  };

  const resetAppUiStateOnLogout = () => {
    setLogoutConfirm(false);
    setOrphanLogoutCount(0);
    setRolePermissionsMap({});
    setNotifications([]);
    prevNotificationsRef.current = [];
    setActiveNav('dashboard');
    setIsTasksOpen(false);
    setTaskListField(null);
    setTaskListTab('jobSeeker');
    setIsWorkFieldsOpen(false);
    setOpenWorkFieldId(null);
    setIsCustomersOpen(false);
    setIsSettingsOpen(false);
    setIsPromotionOpen(false);
    setIsTaskGuideOpen(false);
    setIsProfileSettingsOpen(false);
    setIsNotificationsOpen(false);
    setIsMobileMenuOpen(false);
    setIsCalendarShortcutActive(false);
    pendingScrollToCalendarRef.current = false;
    setTaskToOpen(null);
    setLogTaskIdToOpen(null);
    setSelectedCustomerId(null);
  };

  const performForcedLogout = async (toastMessage?: string) => {
    setPersonalCacheWriteBlocked(true);
    teardownAppListeners();
    clearSessionAndPersonalCacheRef.current(null);
    lastAppUidRef.current = null;
    try {
      await signOut(auth);
    } catch (e) {
      console.error('Forced signOut failed:', e);
    }
    setUser(null);
    setProfile(null);
    setLoading(false);
    resetAppUiStateOnLogout();
    if (toastMessage) {
      setToast({ message: toastMessage, type: 'error' });
    }
  };

  // Subscribe live to global rolePermissions settings so role-level changes reflect immediately
  useEffect(() => {
    if (!user) {
      setRolePermissionsMap({});
      return;
    }

    const unsubRolePerms = onSnapshot(
      doc(db, 'settings', 'rolePermissions'),
      (snap) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        if (snap.exists()) {
          setRolePermissionsMap((snap.data() || {}) as RolePermissionsMap);
        } else {
          setRolePermissionsMap({});
        }
      },
      (err) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        handleFirestoreError(err, OperationType.GET, 'settings/rolePermissions');
      }
    );
    unsubRolePermsRef.current = unsubRolePerms;

    return () => {
      if (unsubRolePermsRef.current === unsubRolePerms) {
        unsubRolePermsRef.current = null;
      }
      unsubRolePerms();
    };
  }, [user]);

  // Guarded navigation handler blocking unauthorized routes and bypass links
  const handleNavigate = (
    targetNav: string,
    options?: { silent?: boolean; field?: TaskListFieldSelection; listTab?: TaskListRecruitmentTab },
  ) => {
    if (!profile) {
      if (targetNav === 'immigration-tasks-foreigners') {
        setTaskListField('recruitment');
        setTaskListTab('jobSeeker');
        setActiveNav('task-list');
        return true;
      }
      if (targetNav === 'task-list' || targetNav === 'tasks') {
        if (options?.field === 'recruitment' || options?.listTab === 'jobSeeker' || options?.listTab === 'jobs') {
          setTaskListField('recruitment');
          setTaskListTab(options?.listTab ?? 'jobSeeker');
        } else {
          setTaskListField(options && 'field' in options ? (options.field ?? null) : null);
          setTaskListTab('jobSeeker');
        }
      }
      setActiveNav(targetNav as NavItem);
      return true;
    }

    const resolvedTarget = resolveAuthorizedNavTarget(profile, targetNav, rolePermissionsMap);
    if (!resolvedTarget) {
      if (!options?.silent) {
        setToast({ message: '해당 메뉴에 대한 접근 권한이 없습니다.', type: 'error' });
      }
      return false;
    }

    if (
      resolvedTarget === 'immigration-tasks-foreigners' &&
      canAccessNavItem(profile, 'task-list', rolePermissionsMap)
    ) {
      setTaskListField('recruitment');
      setTaskListTab('jobSeeker');
      setActiveNav('task-list');
      return true;
    }

    if (resolvedTarget === 'task-list' || resolvedTarget === 'tasks') {
      if (options?.field === 'recruitment' || options?.listTab === 'jobSeeker' || options?.listTab === 'jobs') {
        setTaskListField('recruitment');
        setTaskListTab(options?.listTab ?? 'jobSeeker');
      } else {
        setTaskListField(options && 'field' in options ? (options.field ?? null) : null);
        setTaskListTab('jobSeeker');
      }
    }
    setActiveNav(resolvedTarget as NavItem);
    setIsMobileMenuOpen(false);
    if (!pendingScrollToCalendarRef.current) {
      setIsCalendarShortcutActive(false);
    }
    return true;
  };

  // Scroll smoothly to Dashboard monthly calendar when triggered from mobile bottom shortcut bar
  useEffect(() => {
    if (activeNav !== 'dashboard' || !pendingScrollToCalendarRef.current) return;
    let attempts = 0;
    const timer = setInterval(() => {
      const target = document.getElementById('dashboard-monthly-calendar');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        pendingScrollToCalendarRef.current = false;
        clearInterval(timer);
      } else if (++attempts > 25) {
        pendingScrollToCalendarRef.current = false;
        clearInterval(timer);
      }
    }, 80);
    return () => clearInterval(timer);
  }, [activeNav]);

  // Automatically redirect if active screen becomes unauthorized (e.g., live permission revocation)
  useEffect(() => {
    if (!user || !profile) {
      hasInitializedNavRef.current = false;
      return;
    }

    if (activeNav === 'finance') {
      const allowedFinanceTabs = getAllowedFinanceTabs(profile, rolePermissionsMap);
      if (allowedFinanceTabs.length > 0) {
        setActiveNav(FINANCE_TAB_TO_NAV_ID[allowedFinanceTabs[0]] as NavItem);
        hasInitializedNavRef.current = true;
        return;
      }
    }

    if (!canAccessNavItem(profile, activeNav, rolePermissionsMap)) {
      let fallbackNav: string | null = null;
      if (activeNav === 'finance' || activeNav.startsWith('finance-')) {
        const allowedFinanceTabs = getAllowedFinanceTabs(profile, rolePermissionsMap);
        if (allowedFinanceTabs.length > 0) {
          fallbackNav = FINANCE_TAB_TO_NAV_ID[allowedFinanceTabs[0]];
        }
      }
      if (!fallbackNav) {
        fallbackNav = getFirstAccessibleNav(profile, rolePermissionsMap);
      }

      if (fallbackNav !== activeNav) {
        setActiveNav(fallbackNav as NavItem);
        if (hasInitializedNavRef.current) {
          setToast({
            message: '메뉴 접근 권한이 변경되어 접근 가능한 화면으로 이동했습니다.',
            type: 'info',
          });
        }
      }
    }

    hasInitializedNavRef.current = true;
  }, [user, profile, activeNav, rolePermissionsMap]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubProfileDocRef.current) {
        try { unsubProfileDocRef.current(); } catch {}
        unsubProfileDocRef.current = null;
      }

      if (firebaseUser) {
        const prevUid = lastAppUidRef.current;
        const isSwitchedAccount =
          (prevUid !== null && prevUid !== firebaseUser.uid) ||
          hasOtherAccountPersonalCache(firebaseUser.uid);

        if (isSwitchedAccount) {
          teardownAppListeners();
          setNotifications([]);
          prevNotificationsRef.current = [];
          clearSessionAndPersonalCacheRef.current(firebaseUser.uid);
        }
        lastAppUidRef.current = firebaseUser.uid;
        setPersonalCacheWriteBlocked(false);
        setUser(firebaseUser);

        try {
          unsubProfileDocRef.current = onSnapshot(doc(db, 'users', firebaseUser.uid), (docSnap) => {
            if (!auth.currentUser || auth.currentUser.uid !== firebaseUser.uid || isPersonalCacheWriteBlocked()) return;
            if (docSnap.exists()) {
              const data = docSnap.data() as UserProfile;
              if (data.approved === false || data.status === 'disabled') {
                void performForcedLogout('⏳ 승인 대기 중: 관리자의 승인이 필요한 계정입니다.');
                return;
              }
              setProfile(data);
              try {
                localStorage.setItem(`cached_profile_${firebaseUser.uid}`, JSON.stringify(data));
              } catch (e) {
                // ignore localStorage write errors
              }
              if (data.theme) {
                setTheme(data.theme);
              }
              setLoading(false);
            }
          }, (err) => {
            if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
            handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`);
          });

          // Check if doc exists first for initial setup / fallback
          const initialSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
          if (!initialSnap.exists()) {
            // Check pre-registration by email or super admin
            const userEmail = (firebaseUser.email || '').toLowerCase().trim();
            const isSuper = userEmail === 'sangyeon.kor@gmail.com' || userEmail === 'mp.sangyeon@gmail.com';

            if (isSuper) {
              const superProfile: UserProfile = {
                uid: firebaseUser.uid,
                email: firebaseUser.email,
                displayName: firebaseUser.displayName || '최고관리자',
                photoURL: firebaseUser.photoURL || '',
                role: 'admin',
                status: 'approved',
                approved: true,
                contact: '',
                address: '',
                permissions: { customers: 'write', tasks: 'write', sns: 'write' }
              };
              try {
                await setDoc(doc(db, 'users', firebaseUser.uid), superProfile);
              } catch (e) {
                // Ignore write errors if quota exceeded
              }
              setProfile(superProfile);
              setLoading(false);
              return;
            }

            const q = query(collection(db, 'users'), where('email', '==', userEmail));
            const emailSnap = await getDocs(q);

            if (!emailSnap.empty) {
              const existingDoc = emailSnap.docs[0];
              const existingData = existingDoc.data() as UserProfile;
              if (existingData.approved === false || existingData.status === 'disabled') {
                await performForcedLogout('⏳ 승인 대기 중: 관리자의 승인이 필요한 계정입니다.');
                return;
              }
              const newProfile: UserProfile = {
                ...existingData,
                uid: firebaseUser.uid,
                email: firebaseUser.email,
                displayName: existingData.displayName || firebaseUser.displayName || '직원',
                photoURL: firebaseUser.photoURL || existingData.photoURL || '',
                status: 'approved',
                approved: true
              };
              try {
                await setDoc(doc(db, 'users', firebaseUser.uid), newProfile);
                if (existingDoc.id !== firebaseUser.uid) {
                  await deleteDoc(doc(db, 'users', existingDoc.id));
                }
              } catch (e) {
                // Ignore write errors if quota exceeded
              }
              setProfile(newProfile);
              setLoading(false);
              return;
            }

            // Not registered by Admin
            await performForcedLogout('🛑 접근 권한 거부: 관리자 설정에 등록되지 않은 이메일(아이디)입니다. 관리자에게 직원 등록을 요청하세요.');
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
          setLoading(false);

          // Fallback: cached profile or super admin fallback
          const userEmail = (firebaseUser.email || '').toLowerCase().trim();
          const isSuper = userEmail === 'sangyeon.kor@gmail.com' || userEmail === 'mp.sangyeon@gmail.com';

          const cached = localStorage.getItem(`cached_profile_${firebaseUser.uid}`);
          if (cached) {
            try {
              const parsed = JSON.parse(cached) as UserProfile;
              setProfile(parsed);
              if (parsed.theme) setTheme(parsed.theme);
              return;
            } catch (e) {
              // ignore parse error
            }
          }

          if (isSuper) {
            setProfile({
              uid: firebaseUser.uid,
              email: firebaseUser.email,
              displayName: firebaseUser.displayName || '최고관리자',
              photoURL: firebaseUser.photoURL || '',
              role: 'admin',
              status: 'approved',
              approved: true,
              permissions: { customers: 'write', tasks: 'write', sns: 'write' }
            });
          }
        }
      } else {
        setPersonalCacheWriteBlocked(true);
        teardownAppListeners();
        clearSessionAndPersonalCacheRef.current(null);
        lastAppUidRef.current = null;
        setUser(null);
        setProfile(null);
        setLoading(false);
        resetAppUiStateOnLogout();
      }
    });

    return () => {
      if (unsubProfileDocRef.current) {
        try { unsubProfileDocRef.current(); } catch {}
        unsubProfileDocRef.current = null;
      }
      unsubscribe();
    };
  }, []);

  // Auto-recovery self-healing mechanism for orphaned uploads
  useEffect(() => {
    if (user && profile) {
      retryPendingOrphanUploads().then((count) => {
        if (count > 0) {
          console.log(`[Auto-Healer] Successfully synchronized ${count} offline orphan uploads to Firestore.`);
          setToast({ message: `🔄 완료: 미처리 파일 ${count}개가 클라우드에 복구 및 저장되었습니다.`, type: 'success' });
        }
      }).catch((e) => {
        console.error('[Auto-Healer] Failed to auto-retry orphan uploads:', e);
      });

      // Background prefetching for instant page transitions
      const prefetchTimer = setTimeout(() => {
        import('./components/ImmigrationTasksForeigners');
        import('./components/ImmigrationTasksJobs');
        import('./components/TaskList');
        import('./components/CustomerList');
        import('./components/ImmigrationTaskGuide');
        import('./components/ConsultationLogList');
        import('./components/TaskProcessingLogList');
        if (hasAnyFinanceAccess(profile, rolePermissionsMap)) {
          import('./components/FinanceManagement').catch(() => {});
        }
      }, 800);
      return () => clearTimeout(prefetchTimer);
    }
  }, [user, profile, rolePermissionsMap]);

  const handleUpdateProfile = (updatedFields: Partial<UserProfile>) => {
    setProfile(prev => {
      if (!prev) return null;
      const updated = { ...prev, ...updatedFields };
      if (user?.uid && auth.currentUser?.uid === user.uid && !isPersonalCacheWriteBlocked()) {
        try {
          localStorage.setItem(`cached_profile_${user.uid}`, JSON.stringify(updated));
        } catch (e) {
          // ignore
        }
      }
      return updated;
    });
  };

  const playNotificationSound = () => {
    if (profile?.taskNotificationSound === false) return;
    const vol = profile?.taskNotificationVolume !== undefined ? profile.taskNotificationVolume : 80;
    playNamuNotificationSound(vol);
  };

  const prevNotificationsRef = useRef<Notification[]>([]);

  useEffect(() => {
    if (user) {
      const q = query(
        collection(db, 'notifications'),
        where('userId', '==', user.uid),
        orderBy('createdAt', 'desc'),
        limit(20)
      );
      const unsubscribe = onSnapshot(q, (snap) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        const newNotifications = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Notification));
        const prevList = prevNotificationsRef.current;
        
        // Play sound if new unread notification arrives
        if (newNotifications.length > prevList.length && newNotifications.some(n => !n.isRead && !prevList.find(old => old.id === n.id))) {
          playNotificationSound();
        }
        
        prevNotificationsRef.current = newNotifications;
        setNotifications(newNotifications);
      }, (error) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      });
      unsubNotificationsRef.current = unsubscribe;
      return () => {
        if (unsubNotificationsRef.current === unsubscribe) {
          unsubNotificationsRef.current = null;
        }
        unsubscribe();
      };
    }
  }, [user]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // Dashboard settings fetcher (fetch once to set logo/company name)
  useEffect(() => {
    const fetchDashboardSettings = async () => {
      try {
        const docSnap = await getDoc(doc(db, 'admin_settings', 'dashboard'));
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data.companyName) {
            setCompanyName(data.companyName);
            document.title = data.companyName;
            try {
              localStorage.setItem('cached_company_name', data.companyName);
            } catch (e) {
              // ignore
            }
          } else {
            setCompanyName('NAMU');
            document.title = 'NAMU';
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, 'admin_settings/dashboard');
        const cached = localStorage.getItem('cached_company_name');
        if (cached) {
          setCompanyName(cached);
          document.title = cached;
        }
      }
    };
    fetchDashboardSettings();
  }, []);

  const toggleTheme = async () => {
    const newTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
    if (user) {
      await updateDoc(doc(db, 'users', user.uid), { theme: newTheme });
    }
  };

  const markAsRead = async (id: string) => {
    await updateDoc(doc(db, 'notifications', id), { isRead: true });
  };

  const deleteNotification = async (id: string) => {
    await deleteDoc(doc(db, 'notifications', id));
  };

  const deleteAllNotifications = async () => {
    const promises = notifications.map(n => deleteDoc(doc(db, 'notifications', n.id)));
    await Promise.all(promises);
  };

  const handleLogin = async () => {
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    try {
      const prevUid = auth.currentUser?.uid || lastAppUidRef.current;
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, googleProvider);
      const firebaseUser = result.user;

      if ((prevUid && prevUid !== firebaseUser.uid) || hasOtherAccountPersonalCache(firebaseUser.uid)) {
        teardownAppListeners();
        setNotifications([]);
        prevNotificationsRef.current = [];
        clearSessionAndPersonalCacheRef.current(firebaseUser.uid);
      }
      lastAppUidRef.current = firebaseUser.uid;
      setPersonalCacheWriteBlocked(false);

      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        localStorage.setItem('googleAccessToken', credential.accessToken);
        localStorage.setItem('googleTokenTimestamp', Date.now().toString());
      }
      
      // Check if user is registered in 'users' collection
      const profileDoc = await getDoc(doc(db, 'users', firebaseUser.uid));
      if (!profileDoc.exists()) {
        const q = query(collection(db, 'users'), where('email', '==', (firebaseUser.email || '').toLowerCase().trim()));
        const emailSnap = await getDocs(q);
        
        if (emailSnap.empty) {
          if (firebaseUser.email === 'sangyeon.kor@gmail.com' || firebaseUser.email === 'mp.sangyeon@gmail.com') {
            await setDoc(doc(db, 'users', firebaseUser.uid), {
              uid: firebaseUser.uid,
              email: firebaseUser.email,
              displayName: firebaseUser.displayName || '최고관리자',
              photoURL: firebaseUser.photoURL || '',
              role: 'admin',
              status: 'approved',
              approved: true,
              contact: '',
              address: '',
              permissions: {
                customers: 'write',
                tasks: 'write',
                sns: 'write'
              }
            });
            setIsLoggingIn(false);
            return;
          }
          await performForcedLogout('🛑 접근 권한 거부: 관리자 설정에 등록되지 않은 이메일(아이디)입니다.');
          setIsLoggingIn(false);
          return;
        } else {
          const existingDoc = emailSnap.docs[0];
          const existingData = existingDoc.data();
          if (existingData.approved === false || existingData.status === 'disabled') {
            await performForcedLogout('⏳ 승인 대기 중: 관리자의 승인이 필요합니다.');
            setIsLoggingIn(false);
            return;
          }
          await setDoc(doc(db, 'users', firebaseUser.uid), {
            ...existingData,
            uid: firebaseUser.uid,
            displayName: existingData.displayName || firebaseUser.displayName || '이름 없음',
            photoURL: firebaseUser.photoURL || existingData.photoURL || '',
            status: 'approved',
            approved: true
          });
          if (existingDoc.id !== firebaseUser.uid) {
            await deleteDoc(doc(db, 'users', existingDoc.id));
          }
        }
      }
      setActiveNav('dashboard');
    } catch (error: any) {
      console.error('Login failed:', error);
      if (error.code === 'auth/popup-closed-by-user') {
        setToast({ message: '로그인 창이 닫혔습니다. 새 탭에서 앱을 열고 다시 시도해주세요.', type: 'error' });
      } else if (error.code === 'auth/unauthorized-domain') {
        setToast({ message: 'Firebase에 등록되지 않은 도메인입니다. Firebase Console에서 도메인을 추가해주세요.', type: 'error' });
      } else if (error.code === 'auth/popup-blocked') {
        setToast({ message: '팝업이 차단되었습니다. 브라우저 팝업 차단을 해제하거나 새 탭에서 열어주세요.', type: 'error' });
      } else if (error.message.includes('Cross-Origin-Opener-Policy')) {
        setToast({ message: '브라우저 보안 정책으로 인해 차단되었습니다. 우측 상단의 새 탭에서 열기 아이콘을 클릭하여 다시 시도하세요.', type: 'error' });
      } else {
        setToast({ message: `로그인 실패: ${error.message}. 우측 상단의 아이콘을 눌러 [새 탭에서 앱 열기]를 한 후 다시 시도해보세요.`, type: 'error' });
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const finalizeLogout = async () => {
    setIsLoggingOut(true);
    try {
      setPersonalCacheWriteBlocked(true);
      teardownAppListeners();
      clearSessionAndPersonalCacheRef.current(null);
      lastAppUidRef.current = null;
      await signOut(auth);
      setUser(null);
      setProfile(null);
      setLoading(false);
      resetAppUiStateOnLogout();
    } catch (error) {
      console.error('Logout failed:', error);
      if (auth.currentUser) {
        setPersonalCacheWriteBlocked(false);
      }
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;
    const pendingCount = getPendingOrphanUploadsCount();
    if (pendingCount > 0) {
      setIsLoggingOut(true);
      try {
        await retryPendingOrphanUploads();
      } catch (err) {
        console.error('[Logout] Failed to retry pending orphan uploads:', err);
      } finally {
        setIsLoggingOut(false);
      }

      const remainingCount = getPendingOrphanUploadsCount();
      if (remainingCount > 0) {
        setLogoutConfirm(false);
        setOrphanLogoutCount(remainingCount);
        return;
      }
    }

    await finalizeLogout();
  };

  if (loading || (user && !profile)) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-neutral-50 dark:bg-neutral-950 p-6 text-center">
        <motion.div 
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
          className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full mb-4"
        />
        {loadingTakingLonger && (
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-lg space-y-3"
          >
            <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
              데이터베이스 및 사용자 정보를 불러오는 중입니다...
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Vercel 서버리스 첫 부팅(Cold Start) 또는 Firebase 인증 연결 상태에 따라 다소 시간이 소요될 수 있습니다.
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors cursor-pointer"
              >
                페이지 새로고침
              </button>
              {user && (
                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={handleLogout}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isLoggingOut ? '로그아웃 중...' : '로그아웃 후 다시 로그인'}
                </button>
              )}
            </div>
          </motion.div>
        )}
        <ConfirmModal
          isOpen={orphanLogoutCount > 0}
          title="앱에 기록되지 않은 업로드 파일이 있어요"
          message={`재시도 후에도 앱에 기록되지 않은 업로드 파일 ${orphanLogoutCount}건이 남아 있습니다. 지금 로그아웃하면 해당 임시 기록이 삭제됩니다. 계속 로그아웃하시겠습니까?`}
          confirmText="로그아웃"
          cancelText="취소"
          onConfirm={finalizeLogout}
          onCancel={() => setOrphanLogoutCount(0)}
          type="warning"
          isLoading={isLoggingOut}
        />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-neutral-900 text-white p-6 relative">
        <AnimatePresence>
          {toast && (
            <Toast 
              message={toast.message} 
              type={toast.type} 
              onClose={() => setToast(null)} 
            />
          )}
        </AnimatePresence>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full text-center space-y-8"
        >
          <div className="space-y-3">
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight flex items-center justify-center gap-3">
              NAMU
              <Leaf className="w-9 h-9 sm:w-10 sm:h-10 text-emerald-500" />
            </h1>
            <p className="text-sm sm:text-base font-medium text-neutral-400">통합 업무 관리 시스템</p>
          </div>

          <div className="bg-neutral-800/80 p-8 rounded-2xl border border-neutral-700/70 shadow-2xl">
            <button 
              onClick={handleLogin}
              disabled={isLoggingIn}
              className="w-full flex items-center justify-center gap-3 bg-white text-black font-semibold py-3.5 px-6 rounded-xl hover:bg-neutral-200 transition-all shadow-md active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer text-sm sm:text-base"
            >
              {isLoggingIn ? (
                <motion.div 
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                  className="w-5 h-5 border-2 border-black border-t-transparent rounded-full"
                />
              ) : (
                <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-5 h-5" alt="Google" />
              )}
              {isLoggingIn ? '로그인 중...' : 'Google 계정으로 로그인'}
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  const hasMenu = (key: string) => canAccessMenu(profile, key, rolePermissionsMap);
  const allowedFinanceTabs = getAllowedFinanceTabs(profile, rolePermissionsMap);
  const canViewActiveNav = canAccessNavItem(profile, activeNav, rolePermissionsMap);
  const canAccessTaskList = hasMenu('task-list');

  const canAccessWorkField = (field: WorkField) => {
    if (field.menuPermissionId && !hasMenu(field.menuPermissionId)) {
      return false;
    }
    const hasAccessibleTool = field.tools.some((tool) =>
      tool.children && tool.children.length > 0
        ? tool.children.some((child) => canAccessNavItem(profile, child.navId, rolePermissionsMap))
        : canAccessNavItem(profile, tool.navId, rolePermissionsMap),
    );
    return canAccessTaskList || hasAccessibleTool;
  };

  const visibleMenuWorkFields = WORK_FIELDS.filter(
    (field) => field.showInMenu && canAccessWorkField(field),
  );

  const openWorkField = openWorkFieldId
    ? visibleMenuWorkFields.find((f) => f.id === openWorkFieldId) || null
    : null;

  const navItems = [
    ...(hasMenu('dashboard') ? [{ id: 'dashboard', label: companyName, icon: LayoutDashboard }] : []),
    ...(hasMenu('tasks') ? [{ 
      id: 'tasks', 
      label: '업무관리', 
      icon: Briefcase,
      subItems: [
        ...(canAccessTaskList ? [{ id: 'task-list', label: '업무목록', icon: ClipboardList }] : []),
        ...(visibleMenuWorkFields.length > 0 ? [{
          id: 'work-fields',
          label: '업무분야',
          icon: Layers,
          workFields: visibleMenuWorkFields,
        }] : []),
        ...(hasMenu('task-transfer') ? [{ id: 'task-transfer', label: '업무이관', icon: ArrowRightLeft }] : []),
        ...(hasMenu('task-guide') ? [{ id: 'task-guide', label: '업무톡톡', icon: Info }] : []),
        ...(hasMenu('work-contacts') ? [{ id: 'work-contacts', label: '업무연락처', icon: Phone }] : []),
        ...(hasMenu('task-processing-log') ? [{ id: 'task-processing-log', label: '업무처리부', icon: FileText }] : []),
      ]
    }] : []),
    ...(hasMenu('customers') ? [{ 
      id: 'customers', 
      label: '고객관리', 
      icon: Users,
      subItems: [
        ...(hasMenu('customer-list') ? [{ id: 'customer-list', label: '고객목록', icon: Users }] : []),
        ...(hasMenu('consultation-log') ? [{ id: 'consultation-log', label: '상담일지', icon: FileText }] : [])
      ]
    }] : []),
    ...(hasMenu('promotion') ? [{ 
      id: 'promotion', 
      label: '홍보관리', 
      icon: Share2,
      subItems: [
        ...(hasMenu('sns') ? [{ id: 'sns', label: 'SNS 콘텐츠', icon: Calendar }] : [])
      ]
    }] : []),
    ...(hasMenu('finance') ? [{
      id: 'finance',
      label: '재무관리',
      icon: Coins,
      subItems: [
        ...(hasMenu('finance-income') ? [{ id: 'finance-income', label: '수입관리', icon: ArrowUpRight }] : []),
        ...(hasMenu('finance-expense') ? [{ id: 'finance-expense', label: '지출관리', icon: ArrowDownRight }] : []),
        ...(hasMenu('finance-receivable') ? [{ id: 'finance-receivable', label: '미수금관리', icon: AlertCircle }] : []),
        ...(hasMenu('finance-settlement') ? [{ id: 'finance-settlement', label: '정산현황', icon: TrendingUp }] : [])
      ]
    }] : []),
    ...(hasMenu('settings') ? [{ 
      id: 'settings', 
      label: '설정', 
      icon: Settings,
      subItems: [
        ...(hasMenu('notification-settings') ? [
          { id: 'notification-settings', label: '알림설정', icon: Bell }
        ] : []),
        ...(hasMenu('adminSettings') && profile?.role === 'admin' ? [
          {
            id: 'admin-settings',
            label: '관리자 설정',
            icon: Shield,
            subItems: [
              { id: 'admin-settings-users', label: '직원관리', icon: Users },
              { id: 'admin-settings-visa', label: '업무설정', icon: Shield },
              { id: 'admin-settings-templates', label: '서식관리', icon: FileText },
              { id: 'admin-settings-dashboard', label: '대시보드 관리', icon: LayoutDashboard },
              { id: 'admin-settings-ocr', label: '문서인식', icon: Sparkles },
              { id: 'admin-settings-data', label: '데이터 관리', icon: Database }
            ]
          }
        ] : [])
      ]
    }] : [])
  ];

  const showSidebarExpanded = isMobileMenuOpen || isSidebarOpen;
  const canAccessDashboardNav = canAccessNavItem(profile, 'dashboard', rolePermissionsMap);
  const canAccessCustomersNav = canAccessNavItem(profile, 'customer-list', rolePermissionsMap);
  const canAccessTasksNav = canAccessNavItem(profile, 'task-list', rolePermissionsMap);

  const handleMobileCalendarShortcut = () => {
    if (!canAccessDashboardNav) return;
    setIsMobileMenuOpen(false);
    setIsCalendarShortcutActive(true);
    if (activeNav === 'dashboard') {
      const target = document.getElementById('dashboard-monthly-calendar');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        pendingScrollToCalendarRef.current = true;
      }
    } else {
      pendingScrollToCalendarRef.current = true;
      handleNavigate('dashboard');
    }
  };

  const handleMobileDashboardShortcut = () => {
    if (!canAccessDashboardNav) return;
    pendingScrollToCalendarRef.current = false;
    setIsCalendarShortcutActive(false);
    setIsMobileMenuOpen(false);
    if (activeNav === 'dashboard') {
      mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      handleNavigate('dashboard');
    }
  };

  const mobileNavShortcuts = [
    ...(canAccessDashboardNav
      ? [{
          id: 'mobile-dashboard',
          label: '대시보드',
          icon: LayoutDashboard,
          isActive: activeNav === 'dashboard' && !isCalendarShortcutActive && !isMobileMenuOpen,
          onClick: handleMobileDashboardShortcut,
        }]
      : []),
    ...(canAccessCustomersNav
      ? [{
          id: 'mobile-customers',
          label: '고객',
          icon: Users,
          isActive: (activeNav === 'customers' || activeNav === 'customer-list') && !isMobileMenuOpen,
          onClick: () => {
            pendingScrollToCalendarRef.current = false;
            setIsCalendarShortcutActive(false);
            handleNavigate('customer-list');
          },
        }]
      : []),
    ...(canAccessTasksNav
      ? [{
          id: 'mobile-tasks',
          label: '업무',
          icon: Briefcase,
          isActive: (activeNav === 'tasks' || activeNav === 'task-list') && !isMobileMenuOpen,
          onClick: () => {
            pendingScrollToCalendarRef.current = false;
            setIsCalendarShortcutActive(false);
            handleNavigate('task-list', { field: null });
          },
        }]
      : []),
    ...(canAccessDashboardNav
      ? [{
          id: 'mobile-calendar',
          label: '일정',
          icon: Calendar,
          isActive: activeNav === 'dashboard' && isCalendarShortcutActive && !isMobileMenuOpen,
          onClick: handleMobileCalendarShortcut,
        }]
      : []),
    {
      id: 'mobile-all',
      label: '전체',
      icon: Menu,
      isActive: isMobileMenuOpen,
      onClick: () => setIsMobileMenuOpen((prev) => !prev),
    },
  ];

  return (
    <div className={cn("flex h-screen overflow-hidden bg-neutral-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 font-sans transition-colors duration-300")}>
      {/* Mobile Sidebar Backdrop */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[1px] z-50 sm:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside 
        className={cn(
          "bg-white dark:bg-neutral-900 border-r border-neutral-200 dark:border-neutral-800 flex-col z-50 h-full shrink-0 sm:transition-[width] sm:duration-200",
          isSidebarOpen ? "sm:w-[280px]" : "sm:w-[80px]",
          isMobileMenuOpen
            ? "fixed inset-y-0 left-0 flex w-[280px] max-w-[85vw] shadow-2xl pb-[env(safe-area-inset-bottom)] sm:static sm:shadow-none sm:max-w-none sm:pb-0"
            : "hidden sm:flex"
        )}
      >
        {/* Sidebar Header (Fixed) */}
        <div className={cn(
          "flex items-center shrink-0 transition-all duration-300 border-b border-transparent w-full",
          showSidebarExpanded ? "p-6 justify-between h-20" : "h-16 justify-center px-0"
        )}>
          {showSidebarExpanded && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col"
            >
              <div className="font-bold text-xl tracking-tighter text-black dark:text-white flex items-center gap-2">
                NAMU
                <Leaf className={cn("w-5 h-5 transition-colors text-emerald-500")} />
              </div>
            </motion.div>
          )}
          <button 
            onClick={() => {
              if (window.innerWidth < 640) {
                setIsMobileMenuOpen(false);
                return;
              }
              if (isSidebarOpen) setOpenWorkFieldId(null);
              setIsSidebarOpen(!isSidebarOpen);
            }}
            title={showSidebarExpanded ? "사이드바 접기" : "사이드바 펼치기"}
            className={cn(
              "flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all dark:text-neutral-400 cursor-pointer shrink-0",
              showSidebarExpanded ? "w-10 h-10" : "w-12 h-12 mx-auto"
            )}
          >
            {showSidebarExpanded ? <X size={24} /> : <Menu size={24} />}
          </button>
        </div>

        {/* Sidebar Scrollable Menu Area (Scrolls only when overflowing) */}
        <div 
          className={cn(
            "flex-1 min-h-0 py-2 space-y-2 sidebar-scroll-container",
            showSidebarExpanded ? "px-4 is-expanded" : "px-0 flex flex-col items-center w-full"
          )}
        >
          <nav className={cn("space-y-2", !showSidebarExpanded && "w-full flex flex-col items-center")}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const hasSubItems = !!item.subItems;
              const isActive = isItemActive(item, activeNav, taskListField);
              
              const isOpen = item.id === 'promotion' ? isPromotionOpen : 
                             item.id === 'finance' ? isFinanceOpen :
                             item.id === 'tasks' ? isTasksOpen : 
                             item.id === 'customers' ? isCustomersOpen :
                             item.id === 'settings' ? isSettingsOpen : false;

              const toggleOpen = () => {
                if (item.id === 'promotion') setIsPromotionOpen(!isPromotionOpen);
                if (item.id === 'finance') setIsFinanceOpen(!isFinanceOpen);
                if (item.id === 'tasks') {
                  if (isTasksOpen) setOpenWorkFieldId(null);
                  setIsTasksOpen(!isTasksOpen);
                }
                if (item.id === 'customers') setIsCustomersOpen(!isCustomersOpen);
                if (item.id === 'settings') setIsSettingsOpen(!isSettingsOpen);
              };

              const renderSubButton = (sub: any) => {
                const childWorkFields: WorkField[] | undefined = Array.isArray(sub.workFields)
                  ? sub.workFields
                  : undefined;
                const isSubActive = isItemActive(sub, activeNav, taskListField);
                const isSelectedOrOpen = isSubActive;

                if (childWorkFields) {
                  return (
                    <div key={sub.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (isWorkFieldsOpen) setOpenWorkFieldId(null);
                          setIsWorkFieldsOpen((prev) => !prev);
                        }}
                        className={cn(
                          "w-full flex items-center gap-3 p-2 rounded-lg transition-all text-sm group cursor-pointer",
                          isSubActive
                            ? "text-neutral-900 dark:text-white font-bold bg-blue-50 dark:bg-blue-900/20"
                            : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                        )}
                      >
                        <sub.icon
                          size={16}
                          className={cn(
                            "shrink-0",
                            isSubActive ? "text-blue-600 dark:text-blue-400" : ""
                          )}
                        />
                        <span className="flex-1 text-left truncate">{sub.label}</span>
                        <ChevronDown
                          size={14}
                          className={cn(
                            "shrink-0 text-neutral-400 transition-transform duration-200",
                            isWorkFieldsOpen && "rotate-180 text-blue-600 dark:text-blue-400"
                          )}
                        />
                      </button>

                      <AnimatePresence initial={false}>
                        {isWorkFieldsOpen && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
                            exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                            transition={{ duration: 0.15 }}
                            className="pl-5 space-y-1"
                          >
                            {childWorkFields.map((field) => {
                              const FieldIcon = field.icon;
                              const isFieldActive =
                                ((activeNav === 'task-list' || activeNav === 'tasks') &&
                                  taskListField === field.id) ||
                                (!!field.menuPermissionId && activeNav === field.menuPermissionId) ||
                                workFieldToolsContainNav(field.tools, activeNav);
                              const isFieldPanelOpen = openWorkFieldId === field.id;
                              const isFieldHighlighted = isFieldActive || isFieldPanelOpen;

                              return (
                                <button
                                  key={field.id}
                                  type="button"
                                  onClick={(e) => {
                                    setWorkFieldTriggerEl(e.currentTarget);
                                    setOpenWorkFieldId((prev) => (prev === field.id ? null : field.id));
                                  }}
                                  className={cn(
                                    "w-full flex items-center gap-2.5 p-2 rounded-lg transition-all text-xs group cursor-pointer",
                                    isFieldHighlighted
                                      ? "text-neutral-900 dark:text-white font-bold bg-blue-50 dark:bg-blue-900/20"
                                      : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                                  )}
                                >
                                  <FieldIcon
                                    size={15}
                                    className={cn(
                                      "shrink-0",
                                      isFieldHighlighted ? "text-blue-600 dark:text-blue-400" : ""
                                    )}
                                  />
                                  <span className="flex-1 text-left truncate">{field.label}</span>
                                  <ChevronRight
                                    size={13}
                                    className={cn(
                                      "shrink-0 transition-all text-neutral-400 group-hover:text-neutral-700 dark:group-hover:text-neutral-200",
                                      isFieldPanelOpen && "translate-x-0.5 text-blue-600 dark:text-blue-400"
                                    )}
                                  />
                                </button>
                              );
                            })}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                }

                const nestedSubItems: any[] | undefined =
                  'subItems' in sub && Array.isArray(sub.subItems) ? sub.subItems : undefined;
                const isNestedOpen =
                  sub.id === 'admin-settings'
                    ? isAdminSettingsOpen
                    : sub.id === 'task-guide'
                      ? isTaskGuideOpen
                      : false;

                return (
                  <div key={sub.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (nestedSubItems) {
                          if (sub.id === 'task-guide') setIsTaskGuideOpen((prev) => !prev);
                          if (sub.id === 'admin-settings') setIsAdminSettingsOpen((prev) => !prev);
                        } else if (sub.id === 'task-list') {
                          setOpenWorkFieldId(null);
                          handleNavigate('task-list', { field: null });
                        } else {
                          setOpenWorkFieldId(null);
                          handleNavigate(sub.id);
                        }
                      }}
                      className={cn(
                        "w-full flex items-center gap-3 p-2 rounded-lg transition-all text-sm group cursor-pointer",
                        isSelectedOrOpen
                          ? "text-neutral-900 dark:text-white font-bold bg-blue-50 dark:bg-blue-900/20" 
                          : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                      )}
                    >
                      <sub.icon size={16} className={cn(
                        "shrink-0",
                        isSelectedOrOpen ? "text-blue-600 dark:text-blue-400" : ""
                      )} />
                      <span className="flex-1 text-left truncate">{sub.label}</span>
                      {nestedSubItems ? (
                        <ChevronDown
                          size={14}
                          className={cn(
                            "shrink-0 text-neutral-400 transition-transform duration-200",
                            isNestedOpen && "rotate-180 text-blue-600 dark:text-blue-400"
                          )}
                        />
                      ) : null}
                    </button>

                    {nestedSubItems && (
                      <AnimatePresence initial={false}>
                        {isNestedOpen && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
                            exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                            transition={{ duration: 0.15 }}
                            className="pl-5 space-y-1"
                          >
                            {nestedSubItems.map((child: any) => {
                              const ChildIcon = child.icon;
                              const isChildActive = isItemActive(child, activeNav, taskListField);
                              return (
                                <button
                                  key={child.id}
                                  type="button"
                                  onClick={() => {
                                    setOpenWorkFieldId(null);
                                    handleNavigate(child.id);
                                  }}
                                  className={cn(
                                    "w-full flex items-center gap-2.5 p-2 rounded-lg transition-all text-xs group cursor-pointer",
                                    isChildActive
                                      ? "text-neutral-900 dark:text-white font-bold bg-blue-50 dark:bg-blue-900/20"
                                      : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                                  )}
                                >
                                  <ChildIcon
                                    size={15}
                                    className={cn(
                                      "shrink-0",
                                      isChildActive ? "text-blue-600 dark:text-blue-400" : ""
                                    )}
                                  />
                                  <span className="flex-1 text-left truncate">{child.label}</span>
                                </button>
                              );
                            })}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    )}
                  </div>
                );
              };
              
              if (hasSubItems) {
                return (
                  <div key={item.id} className={cn("space-y-1", !showSidebarExpanded && "w-full flex flex-col items-center")}>
                    <button
                      onClick={() => {
                        toggleOpen();
                        if (!showSidebarExpanded) setIsSidebarOpen(true);
                        if (!isOpen && !isActive && item.subItems && item.subItems.length > 0) {
                          const firstSub: any = item.subItems[0];
                          if (firstSub.id === 'task-list') {
                            handleNavigate('task-list', { field: null });
                          } else if (Array.isArray(firstSub.workFields) && firstSub.workFields.length > 0) {
                            const firstField: WorkField = firstSub.workFields[0];
                            if (canAccessTaskList) {
                              handleNavigate('task-list', { field: firstField.id });
                            } else {
                              const firstToolNav = getFirstWorkFieldToolNavId(firstField.tools);
                              if (firstToolNav) handleNavigate(firstToolNav);
                            }
                          } else if (Array.isArray(firstSub.subItems) && firstSub.subItems.length > 0) {
                            if (firstSub.id === 'admin-settings') setIsAdminSettingsOpen(true);
                            handleNavigate(firstSub.subItems[0].id);
                          } else {
                            handleNavigate(firstSub.id);
                          }
                        }
                      }}
                      title={item.label}
                      className={cn(
                        "transition-all group cursor-pointer flex items-center justify-center rounded-xl shrink-0",
                        showSidebarExpanded ? "w-full gap-4 p-3 justify-start" : "w-12 h-12 mx-auto",
                        isActive 
                          ? "bg-blue-50 dark:bg-blue-900/20 text-neutral-900 dark:text-white font-bold" 
                          : "text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100"
                      )}
                    >
                      <Icon size={24} className={cn("shrink-0", isActive ? "text-blue-600 dark:text-blue-400" : "text-neutral-400 dark:text-neutral-500 group-hover:text-neutral-900 dark:group-hover:text-neutral-100")} />
                      {showSidebarExpanded && (
                        <>
                          <span className="truncate flex-1 text-left">{item.label}</span>
                          {item.subItems && item.subItems.length > 0 && (
                            <ChevronDown size={16} className={cn("transition-transform shrink-0", isOpen && "rotate-180")} />
                          )}
                        </>
                      )}
                    </button>
                    
                    <AnimatePresence>
                      {isOpen && showSidebarExpanded && item.subItems && item.subItems.length > 0 && (
                        <motion.div 
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
                          exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                          className="pl-10 space-y-1"
                        >
                          {item.subItems?.map(renderSubButton)}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  onClick={() => handleNavigate(item.id)}
                  title={item.label}
                  className={cn(
                    "transition-all group cursor-pointer flex items-center justify-center rounded-xl shrink-0",
                    showSidebarExpanded ? "w-full gap-4 p-3 justify-start" : "w-12 h-12 mx-auto",
                    isActive 
                      ? "bg-blue-50 dark:bg-blue-900/20 text-neutral-900 dark:text-white font-bold shadow-xs" 
                      : "text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100"
                  )}
                >
                  <Icon size={24} className={cn("shrink-0", isActive ? "text-blue-600 dark:text-blue-400" : "text-neutral-400 dark:text-neutral-500 group-hover:text-neutral-900 dark:group-hover:text-neutral-100")} />
                  {showSidebarExpanded && <span className="truncate flex-1 text-left">{item.label}</span>}
                  {isActive && showSidebarExpanded && (
                    <motion.div layoutId="activeNav" className="ml-auto w-1.5 h-1.5 bg-blue-600 dark:bg-blue-400 rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer (Fixed) */}
        <div className={cn(
          "border-t border-neutral-100 dark:border-neutral-800 shrink-0 bg-white dark:bg-neutral-900 transition-all w-full flex flex-col items-center",
          showSidebarExpanded ? "p-4 space-y-2 items-stretch" : "py-4 px-0 space-y-2"
        )}>
          <button 
            onClick={() => {
              setIsMobileMenuOpen(false);
              setIsProfileSettingsOpen(true);
            }}
            title={profile?.displayName || "프로필 설정"}
            className={cn(
              "flex items-center justify-center hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-xl transition-all cursor-pointer shrink-0",
              showSidebarExpanded ? "w-full gap-3 p-2 justify-start" : "w-12 h-12 mx-auto p-0"
            )}
          >
            <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 font-bold shrink-0 overflow-hidden">
              {profile?.photoURL ? (
                <img src={profile.photoURL || undefined} alt={profile.displayName} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                profile?.displayName?.[0] || 'U'
              )}
            </div>
            {showSidebarExpanded && (
              <div className="flex-1 min-w-0 text-left">
                <p className="text-sm font-bold truncate dark:text-white">{profile?.displayName}</p>
              </div>
            )}
          </button>
          <button 
            onClick={() => {
              setIsMobileMenuOpen(false);
              setLogoutConfirm(true);
            }}
            title="로그아웃"
            className={cn(
              "flex items-center justify-center text-neutral-500 dark:text-neutral-400 hover:bg-red-50 dark:hover:bg-red-900/10 hover:text-red-600 dark:hover:text-red-400 rounded-xl transition-all cursor-pointer shrink-0",
              showSidebarExpanded ? "w-full gap-4 p-3 justify-start" : "w-12 h-12 mx-auto"
            )}
          >
            <LogOut size={24} className="shrink-0" />
            {showSidebarExpanded && <span className="text-sm">로그아웃</span>}
          </button>
        </div>
      </aside>

      <ConfirmModal
        isOpen={logoutConfirm}
        title="로그아웃"
        message="정말 로그아웃 하시겠습니까?"
        confirmText="로그아웃"
        onConfirm={handleLogout}
        onCancel={() => setLogoutConfirm(false)}
        type="danger"
        isLoading={isLoggingOut}
      />

      <ConfirmModal
        isOpen={orphanLogoutCount > 0}
        title="앱에 기록되지 않은 업로드 파일이 있어요"
        message={`재시도 후에도 앱에 기록되지 않은 업로드 파일 ${orphanLogoutCount}건이 남아 있습니다. 지금 로그아웃하면 해당 임시 기록이 삭제됩니다. 계속 로그아웃하시겠습니까?`}
        confirmText="로그아웃"
        cancelText="취소"
        onConfirm={finalizeLogout}
        onCancel={() => setOrphanLogoutCount(0)}
        type="warning"
        isLoading={isLoggingOut}
      />

      {/* Main Content */}
      <main ref={mainScrollRef} className="flex-1 min-w-0 overflow-y-auto overflow-x-clip relative bg-neutral-50 dark:bg-neutral-950">
        <header ref={appHeaderRef} className="sticky top-0 bg-white/80 dark:bg-neutral-900/80 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-4 sm:px-8 py-2.5 sm:py-4 flex items-center justify-between gap-2 z-40">
          {(() => {
            const breadcrumbs = getNavBreadcrumbs(navItems, activeNav, taskListField);
            const mainTitle = breadcrumbs[0] || '';
            const subPath = breadcrumbs.slice(1).join(' / ');
            return (
              <h2 className="text-base sm:text-xl font-bold dark:text-white truncate min-w-0">
                {mainTitle}
                {subPath && (
                  <span className="text-neutral-400 dark:text-neutral-500 font-normal ml-2">
                    / {subPath}
                  </span>
                )}
              </h2>
            );
          })()}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button 
              onClick={toggleTheme}
              className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400 cursor-pointer"
            >
              {theme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
            </button>
            <div className="relative">
              <button 
                onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full relative dark:text-neutral-400 cursor-pointer"
              >
                <Bell size={20} />
                {notifications.some(n => !n.isRead) && (
                  <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full border-2 border-white dark:border-neutral-900" />
                )}
              </button>

              <AnimatePresence>
                {isNotificationsOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsNotificationsOpen(false)} />
                    <motion.div 
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.95 }}
                      className="absolute right-0 mt-2 w-80 bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-100 dark:border-neutral-800 z-50 overflow-hidden"
                    >
                      <div className="p-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold dark:text-white">알림</h3>
                          <span className="bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                            {notifications.filter(n => !n.isRead).length}
                          </span>
                        </div>
                        {notifications.length > 0 && (
                          <button 
                            onClick={deleteAllNotifications}
                            className="text-[10px] font-bold text-neutral-400 hover:text-red-500 transition-colors"
                          >
                            전체 삭제
                          </button>
                        )}
                      </div>
                      <div className="max-h-96 overflow-y-auto">
                        {notifications.length > 0 ? (
                          notifications.map((n, idx) => (
                            <div 
                              key={n.id || `notif-${idx}`} 
                              className={cn(
                                "p-4 border-b border-neutral-50 dark:border-neutral-800/50 flex gap-3 group relative hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors",
                                !n.isRead && "bg-blue-50/30 dark:bg-blue-900/10"
                              )}
                            >
                              <div 
                                onClick={() => {
                                  markAsRead(n.id);
                                  if (n.taskId) {
                                    if (handleNavigate('task-list')) {
                                      setTaskToOpen(n.taskId);
                                    }
                                    setIsNotificationsOpen(false);
                                  }
                                }}
                                className="flex-1 flex gap-3 cursor-pointer"
                              >
                                <div className={cn(
                                  "p-2 rounded-full h-fit",
                                  n.type === 'info' ? "bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400" :
                                  n.type === 'warning' ? "bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400" :
                                  n.type === 'success' ? "bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400" :
                                  "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400"
                                )}>
                                  {n.type === 'info' && <Info size={16} />}
                                  {n.type === 'warning' && <AlertTriangle size={16} />}
                                  {n.type === 'success' && <CheckCircle size={16} />}
                                  {n.type === 'error' && <AlertCircle size={16} />}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-bold dark:text-white truncate">{n.title}</p>
                                  <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2">{n.message}</p>
                                  <p className="text-[10px] text-neutral-400 mt-1">{formatDate(n.createdAt)}</p>
                                </div>
                              </div>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteNotification(n.id);
                                }}
                                className="opacity-0 group-hover:opacity-100 p-1 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-md transition-all text-neutral-400 hover:text-red-500"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))
                        ) : (
                          <div className="p-8 text-center text-neutral-400">
                            <Bell size={32} className="mx-auto mb-2 opacity-20" />
                            <p className="text-sm">알림이 없습니다.</p>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <div className="p-4 sm:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:pb-8 max-w-7xl mx-auto min-w-0 overflow-x-clip">
          {isRealtimeDisconnected && (
            <div className="mb-4 px-4 py-2.5 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
                  실시간 갱신이 멈췄어요. 저장은 됐을 수 있으니 다시 등록하지 마세요.
                </p>
              </div>
              <button
                type="button"
                onClick={reconnectRealtimeListeners}
                className="px-3 py-1.5 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors shrink-0 cursor-pointer"
              >
                다시 연결
              </button>
            </div>
          )}
          {!isQuotaDismissed && quotaExceeded && (user?.email?.toLowerCase() === 'mp.sangyeon@gmail.com' || profile?.email?.toLowerCase() === 'mp.sangyeon@gmail.com') && (
            <div className="mb-6 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-2xl p-4 flex items-start gap-4 shadow-xs">
              <div className="p-2.5 bg-red-100 dark:bg-red-900/40 rounded-full text-red-600 dark:text-red-400 shrink-0 mt-0.5">
                <AlertTriangle size={22} />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-red-900 dark:text-red-200 text-base">
                    Firestore 일일 무료 읽기 한도 초과 안내
                  </h3>
                  <span className="text-xs bg-red-200 text-red-800 dark:bg-red-800/60 dark:text-red-200 px-2 py-0.5 rounded-full font-medium">
                    일일 할당량 소진 (로컬 캐시 작동 중)
                  </span>
                </div>
                <div className="text-sm text-red-700 dark:text-red-300 mt-2 space-y-2 leading-relaxed">
                  <p>
                    Firestore 일일 무료 읽기 한도(50,000건)가 소진되어 실시간 서버 조회가 일시 제한되었습니다. 현재 브라우저에 저장된 <strong>로컬 캐시 데이터</strong>가 안전하게 표시되고 있습니다.
                  </p>
                  <div className="p-3 bg-white/70 dark:bg-neutral-900/70 rounded-xl border border-red-200/80 dark:border-red-800/80 text-xs text-neutral-700 dark:text-neutral-300">
                    <p className="font-semibold text-neutral-900 dark:text-white mb-1">💡 Blaze(종량제) 플랜으로 전환하셨는데도 아직 조회가 안 되시나요?</p>
                    <ul className="list-disc pl-4 space-y-1">
                      <li><strong>오늘 소진된 일일 무료 한도 리셋 대기:</strong> Google Cloud 정책상 당일 소진된 무료 쿼터는 <strong>매일 한국 시간 오후 4시~5시경(태평양 자정)</strong>에 0으로 자동 초기화된 후 종량제 과금 세션으로 원활하게 연결됩니다.</li>
                      <li><strong>GCP 콘솔 지출 한도 확인:</strong> Firebase 콘솔의 [프로젝트 설정 &gt; 사용량 및 결제] 또는 Google Cloud 콘솔에서 일일 예산 한도($0 등)가 걸려 있는지 확인해 주세요.</li>
                      <li><strong>콘솔 할당량 확인:</strong> Google Cloud 콘솔(console.cloud.google.com) &gt; [IAM 및 관리자 &gt; 할당량 및 시스템 한도]에서 Cloud Firestore API 할당량 설정을 확인하실 수 있습니다.</li>
                    </ul>
                  </div>
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-3">
                  <button 
                    onClick={() => {
                      resetQuotaExceeded();
                      window.location.reload();
                    }}
                    className="text-xs font-bold bg-red-600 text-white px-4 py-2 rounded-xl hover:bg-red-700 transition-colors shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <span>할당량 상태 리셋 후 새로고침</span>
                  </button>
                  <button 
                    onClick={handleDismissQuotaNotice}
                    className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline px-2 py-1 cursor-pointer"
                  >
                    알림 닫기
                  </button>
                </div>
              </div>
            </div>
          )}
          {connectionError && (
            <div className="mb-6 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex items-start gap-4">
              <div className="p-2 bg-amber-100 dark:bg-amber-900/40 rounded-full text-amber-600 dark:text-amber-400">
                <AlertTriangle size={20} />
              </div>
              <div className="flex-1">
                <h3 className="font-bold text-amber-900 dark:text-amber-200">Firebase 연결 확인 필요</h3>
                <p className="text-sm text-amber-700 dark:text-amber-400 mt-1">
                  데이터베이스에 연결할 수 없습니다. 앱을 리믹스하셨다면 Firebase 설정을 다시 진행해야 합니다. 
                  (오류: {connectionError})
                </p>
                <div className="mt-3 flex gap-3">
                  <button 
                    onClick={() => window.location.reload()}
                    className="text-xs font-bold bg-amber-200 dark:bg-amber-800 px-3 py-1.5 rounded-lg hover:bg-amber-300 dark:hover:bg-amber-700 transition-colors"
                  >
                    새로고침
                  </button>
                </div>
              </div>
            </div>
          )}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeNav}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              <Suspense fallback={<div className="p-8 flex items-center justify-center min-h-[300px]"><div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin"></div></div>}>
                {!canViewActiveNav ? (
                  <div className="p-12 text-center bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-sm space-y-3">
                    <Shield size={36} className="mx-auto text-neutral-400" />
                    <p className="text-base font-bold text-neutral-800 dark:text-neutral-200">
                      해당 메뉴에 대한 접근 권한이 없습니다.
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      관리자 설정에서 메뉴 권한이 변경되었거나 접근이 제한된 화면입니다.
                    </p>
                  </div>
                ) : (
                  <>
                {activeNav === 'dashboard' && canAccessNavItem(profile, 'dashboard', rolePermissionsMap) && (
                <Dashboard 
                  profile={profile!} 
                  theme={theme}
                  rolePermissionsMap={rolePermissionsMap}
                  onTaskClick={(taskId) => {
                    if (handleNavigate('task-list')) {
                      setPendingTaskDraft(null);
                      setTaskToOpen(taskId);
                    }
                  }} 
                  onCustomerClick={(customerId) => {
                    if (handleNavigate('customer-list')) {
                      setSelectedCustomerId(customerId);
                    }
                  }}
                  onViewAllTasks={() => handleNavigate('task-list')}
                  setActiveNav={(nav) => handleNavigate(nav)}
                />
              )}
              {(activeNav === 'customers' || activeNav === 'customer-list') && canAccessNavItem(profile, 'customer-list', rolePermissionsMap) && (
                <CustomerList 
                  profile={profile!} 
                  initialSelectedCustomerId={selectedCustomerId || undefined}
                  onCustomerOpened={() => setSelectedCustomerId(null)}
                  onNavigateToTask={(taskId) => {
                    if (handleNavigate('task-list')) {
                      setPendingTaskDraft(null);
                      setTaskToOpen(taskId);
                    }
                  }}
                />
              )}
              {activeNav === 'consultation-log' && canAccessNavItem(profile, 'consultation-log', rolePermissionsMap) && <ConsultationLogList profile={profile!} />}
              {(activeNav === 'tasks' || activeNav === 'task-list') && canAccessNavItem(profile, 'task-list', rolePermissionsMap) && (
                <TaskList 
                  profile={profile!} 
                  rolePermissionsMap={rolePermissionsMap}
                  selectedFieldId={taskListField}
                  onChangeFieldId={(fieldId) => setTaskListField(fieldId)}
                  selectedListTab={taskListTab}
                  onChangeListTab={(tab) => setTaskListTab(tab)}
                  taskToOpen={taskToOpen} 
                  taskToOpenOptions={taskToOpenOptions}
                  onTaskOpened={() => {
                    setTaskToOpen(null);
                    setTaskToOpenOptions(null);
                  }}
                  taskDraft={pendingTaskDraft}
                  onTaskDraftConsumed={() => setPendingTaskDraft(null)}
                  onNavigateToLogs={(taskId) => {
                    if (handleNavigate('task-processing-log')) {
                      setLogTaskIdToOpen(taskId);
                    }
                  }}
                />
              )}
              {activeNav === 'work-contacts' && canAccessNavItem(profile, 'work-contacts', rolePermissionsMap) && (
                <WorkContacts profile={profile!} />
              )}
              {activeNav === 'task-processing-log' && canAccessNavItem(profile, 'task-processing-log', rolePermissionsMap) && (
                <TaskProcessingLogList 
                  profile={profile!} 
                  initialTaskId={logTaskIdToOpen}
                  onLogCreated={() => setLogTaskIdToOpen(null)}
                />
              )}
              {activeNav === 'task-transfer' && canAccessNavItem(profile, 'task-transfer', rolePermissionsMap) && (
                <TaskTransferList 
                  profile={profile!} 
                  onTaskClick={(taskId) => {
                    if (handleNavigate('task-list')) {
                      setPendingTaskDraft(null);
                      setTaskToOpen(taskId);
                    }
                  }}
                />
              )}
              {(activeNav === 'immigration-tasks' || activeNav === 'immigration-tasks-requirements') && canAccessNavItem(profile, 'immigration-tasks-requirements', rolePermissionsMap) && (
                <ImmigrationTaskGuide 
                  profile={profile!} 
                  rolePermissionsMap={rolePermissionsMap}
                  onRegisterTask={(draft) => {
                    if (handleNavigate('task-list')) {
                      setTaskToOpen(null);
                      setPendingTaskDraft(draft);
                    }
                  }}
                />
              )}
              {activeNav === 'immigration-tasks-points-calculator' && canAccessNavItem(profile, 'immigration-tasks-points-calculator', rolePermissionsMap) && (
                <PointsCalculator profile={profile!} />
              )}
              {activeNav === 'immigration-tasks-jobs' && canAccessNavItem(profile, 'immigration-tasks-jobs', rolePermissionsMap) && (
                <ImmigrationTasksJobs />
              )}
              {activeNav === 'immigration-tasks-foreigners' && canAccessNavItem(profile, 'immigration-tasks-foreigners', rolePermissionsMap) && (
                <ImmigrationTasksForeigners
                  profile={profile!}
                  rolePermissionsMap={rolePermissionsMap}
                  onRegisterJobSeeker={() => {
                    if (!handleNavigate('task-list')) return false;
                    setTaskToOpen(null);
                    setTaskToOpenOptions(null);
                    setPendingTaskDraft({
                      draftId: `job-seeker-${Date.now()}`,
                      type: '출입국(VISA)',
                      visaType: '',
                      targetVisaType: '',
                      taskContent: '',
                      sourceChecklistId: '',
                      requirements: [],
                      requiredDocuments: [],
                      selectedRequirementIds: [],
                      createdAt: new Date().toISOString(),
                      customerType: 'foreigner',
                      isJobSeeker: true,
                      initialTab: 'jobSeeker',
                    });
                    return true;
                  }}
                  onEditLinkedTask={(taskId, options) => {
                    if (!handleNavigate('task-list')) return false;
                    setPendingTaskDraft(null);
                    setTaskToOpen(taskId);
                    setTaskToOpenOptions(options || { initialTab: 'jobSeeker', readOnly: false });
                    return true;
                  }}
                />
              )}
              {activeNav === 'task-guide' && canAccessNavItem(profile, 'task-guide', rolePermissionsMap) && <TaskGuide profile={profile!} />}
              {activeNav === 'sns' && canAccessNavItem(profile, 'sns', rolePermissionsMap) && <SNSCalendar profile={profile!} />}
              {(activeNav === 'finance' || activeNav === 'finance-income' || activeNav === 'finance-expense' || activeNav === 'finance-receivable' || activeNav === 'finance-settlement') && allowedFinanceTabs.length > 0 && canAccessNavItem(profile, activeNav, rolePermissionsMap) && (
                <FinanceManagement 
                  profile={profile!}
                  rolePermissionsMap={rolePermissionsMap}
                  activeSubTab={
                    (() => {
                      const requestedTab = FINANCE_NAV_ID_TO_TAB[activeNav];
                      if (requestedTab && allowedFinanceTabs.includes(requestedTab)) {
                        return requestedTab;
                      }
                      return allowedFinanceTabs[0];
                    })()
                  }
                  onNavigateSubTab={(tab) => {
                    handleNavigate(FINANCE_TAB_TO_NAV_ID[tab]);
                  }}
                  onNavigateToTask={(taskId) => {
                    if (handleNavigate('task-list')) {
                      setPendingTaskDraft(null);
                      setTaskToOpen(taskId);
                    }
                  }}
                />
              )}
              {(activeNav === 'admin-settings' ||
                activeNav === 'admin-settings-users' ||
                activeNav === 'admin-settings-visa' ||
                activeNav === 'admin-settings-templates' ||
                activeNav === 'admin-settings-dashboard' ||
                activeNav === 'admin-settings-ocr' ||
                activeNav === 'admin-settings-data') && profile && (
                canAccessNavItem(profile, activeNav, rolePermissionsMap) ? (
                  <AdminSettings
                    profile={profile}
                    initialTab={
                      activeNav === 'admin-settings-visa'
                        ? 'visa'
                        : activeNav === 'admin-settings-templates'
                          ? 'templates'
                          : activeNav === 'admin-settings-dashboard'
                            ? 'dashboard'
                            : activeNav === 'admin-settings-ocr'
                              ? 'ocr'
                              : activeNav === 'admin-settings-data'
                                ? 'data'
                                : 'users'
                    }
                  />
                ) : (
                  <div className="p-12 text-center text-red-500 font-bold">관리자 권한이 필요합니다.</div>
                )
              )}
              {activeNav === 'notification-settings' && profile && canAccessNavItem(profile, 'notification-settings', rolePermissionsMap) && (
                <NotificationSettings profile={profile} />
              )}
              {activeNav === 'settings' && (
                canAccessNavItem(profile, 'notification-settings', rolePermissionsMap)
                  ? <NotificationSettings profile={profile!} />
                  : canAccessNavItem(profile, 'admin-settings-users', rolePermissionsMap)
                    ? <AdminSettings profile={profile!} initialTab="users" />
                    : null
              )}
                  </>
                )}
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <AnimatePresence>
        {isProfileSettingsOpen && (
          <Suspense fallback={null}>
            <ProfileSettings 
              profile={profile!} 
              onClose={() => setIsProfileSettingsOpen(false)} 
              onLogout={handleLogout}
              onUpdateProfile={handleUpdateProfile}
            />
          </Suspense>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {toast && (
          <Toast 
            message={toast.message} 
            type={toast.type} 
            onClose={() => setToast(null)} 
          />
        )}
      </AnimatePresence>

      {/* Floating Submenu for Work Fields */}
      <WorkFieldFloatingSubmenu
        field={openWorkField}
        isOpen={!!openWorkField}
        onClose={() => setOpenWorkFieldId(null)}
        triggerElement={workFieldTriggerEl}
        activeNav={activeNav}
        activeFieldId={taskListField === 'recruitment' ? null : taskListField}
        canAccessTaskList={canAccessTaskList}
        canAccessTool={(navId) => canAccessNavItem(profile, navId, rolePermissionsMap)}
        onSelectFieldTaskList={(field) => {
          handleNavigate('task-list', { field: field.id });
          setOpenWorkFieldId(null);
        }}
        onSelectNav={(navId) => {
          handleNavigate(navId);
          setOpenWorkFieldId(null);
        }}
      />
      {/* Mobile Bottom Shortcut Bar (<640px only) */}
      <nav
        aria-label="하단 바로가기"
        className="fixed bottom-0 left-0 right-0 z-40 sm:hidden bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-stretch h-14 px-1">
          {mobileNavShortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                aria-current={item.isActive ? 'page' : undefined}
                className={cn(
                  "flex-1 min-w-0 min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors cursor-pointer",
                  item.isActive
                    ? "text-blue-600 dark:text-blue-400 font-bold"
                    : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
                )}
              >
                <Icon size={20} strokeWidth={item.isActive ? 2.4 : 1.9} className="shrink-0" />
                <span className="text-[11px] leading-none whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <UnifiedDocumentPreviewHost />
    </div>
  );
}
