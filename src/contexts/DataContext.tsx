import React, { createContext, useContext, useState, useEffect, ReactNode, useRef, useCallback, useMemo } from 'react';
import { 
  collection, 
  doc,
  getDocs,
  onSnapshot,
  query,
  where,
  orderBy,
  limit
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, auth, subscribeQuotaExceeded, getQuotaExceeded } from '../firebase';
import { firestoreReadManager } from '../services/firestoreReadManager';
import {
  clearPersonalCache,
  hasOtherAccountPersonalCache,
  setPersonalCacheWriteBlocked,
  isPersonalCacheWriteBlocked,
} from '../utils/personalCache';
import { isTestAccountUser } from '../utils/testAccount';
import { isMergedCustomer } from '../services/customerLookupService';
import { invalidateStatusConfigCache } from '../services/jobSeekerStatusMappingService';
import { 
  UserProfile, 
  VisaType,
  Nationality,
  VisaTaskContent, 
  TaskChecklist,
  Task,
  Customer,
  Announcement,
  SNSPost,
  UserPermissionOverridesMap
} from '../types';
import { getMenuScope, RolePermissionsMap } from '../utils/menuPermissionUtils';

const SUPER_ADMIN_EMAILS = ['sangyeon.kor@gmail.com', 'mp.sangyeon@gmail.com'];

interface DataContextType {
  users: UserProfile[];
  allUsers: UserProfile[];
  visaTypes: VisaType[];
  nationalities: Nationality[];
  visaTaskContents: VisaTaskContent[];
  taskChecklists: TaskChecklist[];
  templates: any[];
  tasks: Task[];
  customers: Customer[];
  jobSeekers: any[];
  dashboardSummaryTasks: Task[];
  dashboardSummaryCustomers: Customer[];
  dashboardSummaryJobSeekers: any[];
  tasksIsFull: boolean;
  customersIsFull: boolean;
  jobSeekersIsFull: boolean;
  usersIsFull: boolean;
  tasksLoadError: boolean;
  customersLoadError: boolean;
  jobSeekersLoadError: boolean;
  usersLoadError: boolean;
  tasksLastLoadedAt: number | null;
  customersLastLoadedAt: number | null;
  jobSeekersLastLoadedAt: number | null;
  announcements: Announcement[];
  snsPosts: SNSPost[];
  categoryTaskOrder: Record<string, string[]>;
  taskChecklistOrder: Record<string, string[]>;
  badgeDescriptions: Record<string, string>;
  loading: boolean;
  quotaExceeded: boolean;
  isRealtimeDisconnected: boolean;
  reconnectRealtimeListeners: () => void;
  reloadVisaTypes: (options?: { throwOnError?: boolean }) => Promise<VisaType[]>;
  setVisaTypes: React.Dispatch<React.SetStateAction<VisaType[]>>;
  reloadTaskChecklists: (options?: { throwOnError?: boolean }) => Promise<TaskChecklist[]>;
  setTaskChecklists: React.Dispatch<React.SetStateAction<TaskChecklist[]>>;
  reloadNationalities: () => Promise<Nationality[]>;
  setNationalities: React.Dispatch<React.SetStateAction<Nationality[]>>;
  reloadTemplates: () => Promise<void>;
  setTemplates: React.Dispatch<React.SetStateAction<any[]>>;
  subscribeTasks: () => () => void;
  subscribeCustomers: () => () => void;
  subscribeJobSeekers: () => () => void;
  retryCoreDataLoad: () => void;
  loadDashboardSummary: () => Promise<void>;
  getOrFetchTask: (taskId: string) => Promise<Task | null>;
  getOrFetchCustomer: (customerId: string) => Promise<Customer | null>;
  supplementalTasks: Record<string, Task>;
  supplementalCustomers: Record<string, Customer>;
  clearSessionAndPersonalCache: (nextUid?: string | null) => void;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

export const sortVisaTypes = (docs: VisaType[]): VisaType[] => {
  return [...docs].sort((a, b) => {
    const codeA = a.code || '';
    const codeB = b.code || '';
    const partsA = codeA.match(/([a-zA-Z]+|[0-9]+)/g) || [];
    const partsB = codeB.match(/([a-zA-Z]+|[0-9]+)/g) || [];
    for (let i = 0; i < Math.max(partsA.length, partsB.length); i++) {
      const pA = partsA[i] || '';
      const pB = partsB[i] || '';
      if (pA === pB) continue;
      const isNumA = /^[0-9]+$/.test(pA);
      const isNumB = /^[0-9]+$/.test(pB);
      if (isNumA && isNumB) {
        return parseInt(pA, 10) - parseInt(pB, 10);
      }
      return pA.localeCompare(pB);
    }
    return 0;
  });
};

export function DataProvider({ children }: { children: ReactNode }) {
  const [allUsers, setAllUsers] = useState<UserProfile[]>(() => {
    try {
      const cached = localStorage.getItem('cached_users_list');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [visaTypes, setVisaTypes] = useState<VisaType[]>(() => {
    try {
      const cached = localStorage.getItem('cached_visa_types');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [nationalities, setNationalities] = useState<Nationality[]>(() => {
    try {
      const cached = localStorage.getItem('cached_nationalities');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [visaTaskContents, setVisaTaskContents] = useState<VisaTaskContent[]>(() => {
    try {
      const cached = localStorage.getItem('cached_visa_task_contents');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [taskChecklists, setTaskChecklists] = useState<TaskChecklist[]>(() => {
    try {
      const cached = localStorage.getItem('cached_task_checklists');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [templates, setTemplates] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('cached_document_templates');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });

  // 전체 데이터 전용 state (오직 전체 구독 성공 시에만 채워짐)
  const [tasks, setTasks] = useState<Task[]>(() => {
    try {
      const cached = localStorage.getItem('cached_tasks_list');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const cached = localStorage.getItem('cached_customers_list');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [jobSeekers, setJobSeekers] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('cached_job_seekers_list');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });

  // 대시보드 요약 전용 state (전체 데이터와 엄격히 분리)
  const [dashboardSummaryTasks, setDashboardSummaryTasks] = useState<Task[]>([]);
  const [dashboardSummaryCustomers, setDashboardSummaryCustomers] = useState<Customer[]>([]);
  const [dashboardSummaryJobSeekers, setDashboardSummaryJobSeekers] = useState<any[]>([]);

  // isFull 플래그 (오직 전체 구독 성공 시에만 true. 캐시가 있어도 초기값은 false)
  const [tasksIsFull, setTasksIsFull] = useState<boolean>(false);
  const [customersIsFull, setCustomersIsFull] = useState<boolean>(false);
  const [jobSeekersIsFull, setJobSeekersIsFull] = useState<boolean>(false);
  const [usersIsFull, setUsersIsFull] = useState<boolean>(false);

  // 초기 전체 로드 실패 상태
  const [tasksLoadError, setTasksLoadError] = useState<boolean>(false);
  const [customersLoadError, setCustomersLoadError] = useState<boolean>(false);
  const [jobSeekersLoadError, setJobSeekersLoadError] = useState<boolean>(false);
  const [usersLoadError, setUsersLoadError] = useState<boolean>(false);
  const [usersRetryNonce, setUsersRetryNonce] = useState<number>(0);

  // 로드 시점 타임스탬프 (실제 데이터를 받은 시각)
  const [tasksLastLoadedAt, setTasksLastLoadedAt] = useState<number | null>(null);
  const [customersLastLoadedAt, setCustomersLastLoadedAt] = useState<number | null>(null);
  const [jobSeekersLastLoadedAt, setJobSeekersLastLoadedAt] = useState<number | null>(null);

  // 로그 화면 등에서 필요한 개별 문서 보완 캐시
  const [supplementalTasks, setSupplementalTasks] = useState<Record<string, Task>>({});
  const [supplementalCustomers, setSupplementalCustomers] = useState<Record<string, Customer>>({});
  const [announcements, setAnnouncements] = useState<Announcement[]>(() => {
    try {
      const cached = localStorage.getItem('cached_announcements_list');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [snsPosts, setSnsPosts] = useState<SNSPost[]>(() => {
    try {
      const cached = localStorage.getItem('cached_sns_posts');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [categoryTaskOrder, setCategoryTaskOrder] = useState<Record<string, string[]>>({});
  const [taskChecklistOrder, setTaskChecklistOrder] = useState<Record<string, string[]>>({});
  const [badgeDescriptions, setBadgeDescriptions] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [quotaExceeded, setQuotaExceeded] = useState(() => getQuotaExceeded());
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const [rolePermsDoc, setRolePermsDoc] = useState<RolePermissionsMap | null>(null);
  const [userOverridesDoc, setUserOverridesDoc] = useState<UserPermissionOverridesMap | null>(null);
  const [permSourcesReady, setPermSourcesReady] = useState<{
    profile: boolean;
    roles: boolean;
    overrides: boolean;
  }>({ profile: false, roles: false, overrides: false });

  type CoreStreamKey = 'tasks' | 'customers' | 'jobSeekers';
  const [disconnectedStreams, setDisconnectedStreams] = useState<Record<CoreStreamKey, boolean>>({
    tasks: false,
    customers: false,
    jobSeekers: false,
  });
  const disconnectedStreamsRef = useRef<Record<CoreStreamKey, boolean>>({
    tasks: false,
    customers: false,
    jobSeekers: false,
  });
  const retryTimersRef = useRef<Record<CoreStreamKey, ReturnType<typeof setTimeout> | null>>({
    tasks: null,
    customers: null,
    jobSeekers: null,
  });
  const timerRetriedRef = useRef<Record<CoreStreamKey, boolean>>({
    tasks: false,
    customers: false,
    jobSeekers: false,
  });
  const visibilityRetriedRef = useRef<Record<CoreStreamKey, boolean>>({
    tasks: false,
    customers: false,
    jobSeekers: false,
  });

  const isRealtimeDisconnected =
    disconnectedStreams.tasks || disconnectedStreams.customers || disconnectedStreams.jobSeekers;

  const clearStreamRetryTimer = useCallback((key: CoreStreamKey) => {
    const timer = retryTimersRef.current[key];
    if (timer) {
      clearTimeout(timer);
      retryTimersRef.current[key] = null;
    }
  }, []);

  const clearAllStreamRetryTimers = useCallback(() => {
    (['tasks', 'customers', 'jobSeekers'] as CoreStreamKey[]).forEach((key) => {
      const timer = retryTimersRef.current[key];
      if (timer) {
        clearTimeout(timer);
        retryTimersRef.current[key] = null;
      }
    });
  }, []);

  const setStreamDisconnected = useCallback((key: CoreStreamKey, disconnected: boolean) => {
    disconnectedStreamsRef.current = {
      ...disconnectedStreamsRef.current,
      [key]: disconnected,
    };
    setDisconnectedStreams((prev) =>
      prev[key] === disconnected ? prev : { ...prev, [key]: disconnected }
    );
  }, []);

  useEffect(() => {
    const unsub = subscribeQuotaExceeded(setQuotaExceeded);
    return () => unsub();
  }, []);

  const masterDataFetchedRef = useRef<string | null>(null);
  const lastAuthenticatedUidRef = useRef<string | null>(null);

  // Singleton Persistent Listeners for Core Collections (Session-level Lazy Persistent)
  const tasksListenerStartedRef = useRef(false);
  const tasksListenerRequestedRef = useRef(false);
  const tasksActiveScopeRef = useRef<'own' | 'all' | null>(null);
  const tasksUnsubRef = useRef<(() => void) | null>(null);

  const customersListenerStartedRef = useRef(false);
  const customersUnsubRef = useRef<(() => void) | null>(null);

  const jobSeekersListenerStartedRef = useRef(false);
  const jobSeekersUnsubRef = useRef<(() => void) | null>(null);

  const clearSessionAndPersonalCache = useCallback((nextUid?: string | null) => {
    masterDataFetchedRef.current = null;
    clearAllStreamRetryTimers();
    disconnectedStreamsRef.current = { tasks: false, customers: false, jobSeekers: false };
    timerRetriedRef.current = { tasks: false, customers: false, jobSeekers: false };
    visibilityRetriedRef.current = { tasks: false, customers: false, jobSeekers: false };
    setDisconnectedStreams({ tasks: false, customers: false, jobSeekers: false });

    // 1. Unsubscribe all Firestore real-time listeners first so nothing writes back after clearing
    if (tasksUnsubRef.current) {
      try { tasksUnsubRef.current(); } catch {}
      tasksUnsubRef.current = null;
    }
    if (customersUnsubRef.current) {
      try { customersUnsubRef.current(); } catch {}
      customersUnsubRef.current = null;
    }
    if (jobSeekersUnsubRef.current) {
      try { jobSeekersUnsubRef.current(); } catch {}
      jobSeekersUnsubRef.current = null;
    }
    tasksListenerStartedRef.current = false;
    tasksListenerRequestedRef.current = false;
    tasksActiveScopeRef.current = null;
    customersListenerStartedRef.current = false;
    jobSeekersListenerStartedRef.current = false;
    firestoreReadManager.cleanupSessionListeners();

    // 2. Clear personal/customer lists and derived caches in memory
    setCurrentUserProfile(null);
    setRolePermsDoc(null);
    setUserOverridesDoc(null);
    setPermSourcesReady({ profile: false, roles: false, overrides: false });
    setTasksIsFull(false);
    setCustomersIsFull(false);
    setJobSeekersIsFull(false);
    setUsersIsFull(false);
    setTasksLoadError(false);
    setCustomersLoadError(false);
    setJobSeekersLoadError(false);
    setUsersLoadError(false);
    setTasksLastLoadedAt(null);
    setCustomersLastLoadedAt(null);
    setJobSeekersLastLoadedAt(null);
    setAllUsers([]);
    setTasks([]);
    setCustomers([]);
    setJobSeekers([]);
    setDashboardSummaryTasks([]);
    setDashboardSummaryCustomers([]);
    setDashboardSummaryJobSeekers([]);
    setSupplementalTasks({});
    setSupplementalCustomers({});
    setAnnouncements([]);
    setSnsPosts([]);

    // 3. Clear personal/customer localStorage cache and in-memory status config cache
    invalidateStatusConfigCache();
    clearPersonalCache();

    lastAuthenticatedUidRef.current = nextUid ?? null;
  }, [clearAllStreamRetryTimers]);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (!user) {
        setPersonalCacheWriteBlocked(true);
        setLoading(false);
        clearSessionAndPersonalCache(null);
        setCurrentUser(null);
        return;
      }

      const prevUid = lastAuthenticatedUidRef.current;
      const isSwitchedAccount =
        (prevUid !== null && prevUid !== user.uid) ||
        hasOtherAccountPersonalCache(user.uid);

      if (isSwitchedAccount) {
        clearSessionAndPersonalCache(user.uid);
      } else {
        lastAuthenticatedUidRef.current = user.uid;
      }

      setPersonalCacheWriteBlocked(false);
      setCurrentUser(user);
    });
    return () => unsubscribeAuth();
  }, [clearSessionAndPersonalCache]);

  // Listen to current user profile & permission docs so tasks queries honor effective scope before subscribing
  useEffect(() => {
    if (!currentUser) {
      setCurrentUserProfile(null);
      setRolePermsDoc(null);
      setUserOverridesDoc(null);
      setPermSourcesReady({ profile: false, roles: false, overrides: false });
      return;
    }

    const emailLower = (currentUser.email || '').toLowerCase();
    const isSuperAdmin = SUPER_ADMIN_EMAILS.includes(emailLower);
    if (isSuperAdmin) {
      setPermSourcesReady({ profile: true, roles: true, overrides: true });
    } else {
      setPermSourcesReady({ profile: false, roles: false, overrides: false });
    }

    const unsubProfile = onSnapshot(
      doc(db, 'users', currentUser.uid),
      (snap) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        setCurrentUserProfile(snap.exists() ? ({ ...snap.data(), uid: snap.id } as UserProfile) : null);
        setPermSourcesReady((prev) => (prev.profile ? prev : { ...prev, profile: true }));
      },
      () => {
        setPermSourcesReady((prev) => (prev.profile ? prev : { ...prev, profile: true }));
      }
    );

    const unsubRoles = onSnapshot(
      doc(db, 'settings', 'rolePermissions'),
      (snap) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        setRolePermsDoc(snap.exists() ? (snap.data() as RolePermissionsMap) : {});
        setPermSourcesReady((prev) => (prev.roles ? prev : { ...prev, roles: true }));
      },
      () => {
        setPermSourcesReady((prev) => (prev.roles ? prev : { ...prev, roles: true }));
      }
    );

    const unsubOverrides = onSnapshot(
      doc(db, 'settings', 'userPermissionOverrides'),
      (snap) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        setUserOverridesDoc(snap.exists() ? (snap.data() as UserPermissionOverridesMap) : {});
        setPermSourcesReady((prev) => (prev.overrides ? prev : { ...prev, overrides: true }));
      },
      () => {
        setPermSourcesReady((prev) => (prev.overrides ? prev : { ...prev, overrides: true }));
      }
    );

    return () => {
      unsubProfile();
      unsubRoles();
      unsubOverrides();
    };
  }, [currentUser]);

  const effectiveTaskScope = useMemo<'own' | 'all' | null>(() => {
    if (!currentUser) return null;
    const emailLower = (currentUser.email || '').toLowerCase();
    if (SUPER_ADMIN_EMAILS.includes(emailLower)) {
      return 'all';
    }
    if (!permSourcesReady.profile || !permSourcesReady.roles || !permSourcesReady.overrides) {
      return null;
    }
    if (!currentUserProfile) {
      return 'own';
    }
    return getMenuScope(currentUserProfile, 'task-list', {
      rolePermissionsMap: rolePermsDoc,
      userOverridesMap: userOverridesDoc,
    });
  }, [currentUser, permSourcesReady, currentUserProfile, rolePermsDoc, userOverridesDoc]);

  const effectiveTaskScopeRef = useRef<'own' | 'all' | null>(null);
  effectiveTaskScopeRef.current = effectiveTaskScope;

  // Live subscription for users collection (single source of truth for users) via firestoreReadManager
  useEffect(() => {
    if (!currentUser) return;
    setUsersLoadError(false);
    const unsub = firestoreReadManager.registerQueryListener<UserProfile>(
      'users:list',
      collection(db, 'users'),
      (docs) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        const sorted = [...docs].sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
        setAllUsers(sorted);
        setUsersIsFull(true);
        setUsersLoadError(false);
        try {
          localStorage.setItem('cached_users_list', JSON.stringify(sorted));
        } catch (e) {}
      },
      (error) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        setUsersLoadError(true);
        handleFirestoreError(error, OperationType.LIST, 'users');
      },
      { source: 'DataContext:users', isSessionPersistent: true }
    );

    return () => unsub();
  }, [currentUser, usersRetryNonce]);

  // Fetch 1-time master data (users, visa_types, nationalities, and document_templates are handled by their own single live subscriptions)
  useEffect(() => {
    if (!currentUser) return;
    if (masterDataFetchedRef.current === currentUser.uid) return;
    masterDataFetchedRef.current = currentUser.uid;

    const fetchMasterData = async () => {

      const fetchAnnouncements = async () => {
        try {
          const docs = await firestoreReadManager.getQueryOrFetch<Announcement>(
            'master:announcements',
            collection(db, 'announcements'),
            { source: 'DataContext:masterData' }
          );
          const sorted = [...docs].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setAnnouncements(sorted);
          try {
            localStorage.setItem('cached_announcements_list', JSON.stringify(sorted));
          } catch (e) {}
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'announcements');
          const cached = localStorage.getItem('cached_announcements_list');
          if (cached) {
            try { setAnnouncements(JSON.parse(cached)); } catch (e) {}
          }
        }
      };

      const fetchVisaTaskContents = async () => {
        try {
          const docs = await firestoreReadManager.getQueryOrFetch<VisaTaskContent>(
            'master:visa_task_contents',
            collection(db, 'visa_task_contents'),
            { source: 'DataContext:masterData' }
          );
          const sorted = [...docs].sort((a, b) => (a.order || 0) - (b.order || 0));
          setVisaTaskContents(sorted);
          try { localStorage.setItem('cached_visa_task_contents', JSON.stringify(sorted)); } catch (e) {}
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'visa_task_contents');
          try {
            const cached = localStorage.getItem('cached_visa_task_contents');
            if (cached) setVisaTaskContents(JSON.parse(cached));
          } catch (e) {}
        }
      };

      const fetchTaskChecklists = async () => {
        try {
          const docs = await firestoreReadManager.getQueryOrFetch<TaskChecklist>(
            'master:task_checklists',
            collection(db, 'task_checklists'),
            { source: 'DataContext:masterData' }
          );
          const sorted = [...docs].sort((a, b) => {
            const dateA = a.createdAt || '';
            const dateB = b.createdAt || '';
            return dateB.localeCompare(dateA);
          });
          setTaskChecklists(sorted);
          try { localStorage.setItem('cached_task_checklists', JSON.stringify(sorted)); } catch (e) {}
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'task_checklists');
          try {
            const cached = localStorage.getItem('cached_task_checklists');
            if (cached) setTaskChecklists(JSON.parse(cached));
          } catch (e) {}
        }
      };

      const fetchChecklistOrders = async () => {
        try {
          const data = await firestoreReadManager.getDocOrFetch<any>(
            'master:settings:checklistOrders',
            doc(db, 'settings', 'checklistOrders'),
            { source: 'DataContext:masterData' }
          );
          if (data) {
            setCategoryTaskOrder(data.categoryTaskOrder || {});
            setTaskChecklistOrder(data.taskChecklistOrder || {});
            try { localStorage.setItem('cached_checklist_orders', JSON.stringify(data)); } catch (e) {}
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, 'settings/checklistOrders');
          try {
            const cached = localStorage.getItem('cached_checklist_orders');
            if (cached) {
              const data = JSON.parse(cached);
              setCategoryTaskOrder(data.categoryTaskOrder || {});
              setTaskChecklistOrder(data.taskChecklistOrder || {});
            }
          } catch (e) {}
        }
      };

      const fetchBadgeDescriptions = async () => {
        try {
          const data = await firestoreReadManager.getDocOrFetch<Record<string, string>>(
            'master:settings:badgeDescriptions',
            doc(db, 'settings', 'badgeDescriptions'),
            { source: 'DataContext:masterData' }
          );
          if (data) {
            setBadgeDescriptions(data);
            try { localStorage.setItem('cached_badge_descriptions', JSON.stringify(data)); } catch (e) {}
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, 'settings/badgeDescriptions');
          try {
            const cached = localStorage.getItem('cached_badge_descriptions');
            if (cached) setBadgeDescriptions(JSON.parse(cached));
          } catch (e) {}
        }
      };

      try {
        await Promise.allSettled([
          fetchAnnouncements(),
          fetchVisaTaskContents(),
          fetchTaskChecklists(),
          fetchChecklistOrders(),
          fetchBadgeDescriptions(),
        ]);
      } finally {
        setLoading(false);
      }
    };

    fetchMasterData();
  }, [currentUser]);

  const reloadVisaTypes = useCallback(async (options?: { throwOnError?: boolean }) => {
    try {
      firestoreReadManager.invalidate('master:visa_types');
      try { localStorage.removeItem('cached_visa_types'); } catch (e) {}
      const docs = await firestoreReadManager.getQueryOrFetch<VisaType>(
        'master:visa_types',
        collection(db, 'visa_types'),
        { source: 'DataContext:reloadVisaTypes', forceRefresh: true }
      );
      const sorted = sortVisaTypes(docs);
      setVisaTypes(sorted);
      try { localStorage.setItem('cached_visa_types', JSON.stringify(sorted)); } catch (e) {}
      return sorted;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'visa_types');
      if (options?.throwOnError) {
        throw error;
      }
      return [];
    }
  }, []);

  const reloadTaskChecklists = useCallback(async (options?: { throwOnError?: boolean }) => {
    try {
      firestoreReadManager.invalidate('master:task_checklists');
      try { localStorage.removeItem('cached_task_checklists'); } catch (e) {}
      const docs = await firestoreReadManager.getQueryOrFetch<TaskChecklist>(
        'master:task_checklists',
        collection(db, 'task_checklists'),
        { source: 'DataContext:reloadTaskChecklists', forceRefresh: true }
      );
      const sorted = [...docs].sort((a, b) => {
        const dateA = a.createdAt || '';
        const dateB = b.createdAt || '';
        return dateB.localeCompare(dateA);
      });
      setTaskChecklists(sorted);
      try { localStorage.setItem('cached_task_checklists', JSON.stringify(sorted)); } catch (e) {}
      return sorted;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'task_checklists');
      if (options?.throwOnError) {
        throw error;
      }
      return [];
    }
  }, []);

  const reloadNationalities = useCallback(async () => {
    try {
      firestoreReadManager.invalidate('master:nationalities');
      try { localStorage.removeItem('cached_nationalities'); } catch (e) {}
      const docs = await firestoreReadManager.getQueryOrFetch<Nationality>(
        'master:nationalities',
        collection(db, 'nationalities'),
        { source: 'DataContext:reloadNationalities' }
      );
      const sorted = [...docs].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));
      setNationalities(sorted);
      try { localStorage.setItem('cached_nationalities', JSON.stringify(sorted)); } catch (e) {}
      return sorted;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'nationalities');
      return [];
    }
  }, []);

  // Real-time listener for visa_types (single source of truth; initial state uses localStorage cache)
  useEffect(() => {
    if (!currentUser) return;
    const unsub = firestoreReadManager.registerQueryListener<VisaType>(
      'visa_types:list',
      collection(db, 'visa_types'),
      (docs) => {
        const sorted = sortVisaTypes(docs);
        setVisaTypes(sorted);
        firestoreReadManager.invalidate('master:visa_types');
        try { localStorage.setItem('cached_visa_types', JSON.stringify(sorted)); } catch (e) {}
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'visa_types');
      },
      { source: 'DataContext:visaTypes', isSessionPersistent: true }
    );
    return () => unsub();
  }, [currentUser]);

  // Real-time listener for nationalities (single source of truth; initial state uses localStorage cache)
  useEffect(() => {
    if (!currentUser) return;
    const unsub = firestoreReadManager.registerQueryListener<Nationality>(
      'nationalities:list',
      collection(db, 'nationalities'),
      (docs) => {
        const sorted = [...docs].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));
        setNationalities(sorted);
        firestoreReadManager.invalidate('master:nationalities');
        try { localStorage.setItem('cached_nationalities', JSON.stringify(sorted)); } catch (e) {}
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'nationalities');
      },
      { source: 'DataContext:nationalities', isSessionPersistent: true }
    );
    return () => unsub();
  }, [currentUser]);

  const reloadTemplates = useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, 'document_templates'));
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      docs.sort((a: any, b: any) => {
        if (a.order !== b.order) {
          return (a.order || 0) - (b.order || 0);
        }
        const dateA = a.createdAt || '';
        const dateB = b.createdAt || '';
        return dateB.localeCompare(dateA);
      });
      setTemplates(docs);
      try { localStorage.setItem('cached_document_templates', JSON.stringify(docs)); } catch (e) {}
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'document_templates');
    }
  }, []);

  // Real-time listener for document_templates (single source of truth; initial state uses localStorage cache)
  useEffect(() => {
    if (!currentUser) return;
    const unsub = firestoreReadManager.registerQueryListener<any>(
      'document_templates:list',
      collection(db, 'document_templates'),
      (docs) => {
        const sorted = [...docs].sort((a: any, b: any) => {
          if (a.order !== b.order) {
            return (a.order || 0) - (b.order || 0);
          }
          const dateA = a.createdAt || '';
          const dateB = b.createdAt || '';
          return dateB.localeCompare(dateA);
        });
        setTemplates(sorted);
        try { localStorage.setItem('cached_document_templates', JSON.stringify(sorted)); } catch (e) {}
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'document_templates');
      },
      { source: 'DataContext:documentTemplates', isSessionPersistent: true }
    );
    return () => unsub();
  }, [currentUser]);

  const scheduleSingleRetryRef = useRef<(key: CoreStreamKey) => void>(() => {});

  // 1. Tasks On-Demand Lazy Persistent Subscription via firestoreReadManager (scope-aware)
  const startTasksSubscription = useCallback((scope: 'own' | 'all') => {
    if (!auth.currentUser || isPersonalCacheWriteBlocked()) {
      return;
    }
    const uid = auth.currentUser.uid;
    if (tasksListenerStartedRef.current && tasksActiveScopeRef.current === scope) {
      return;
    }

    if (tasksUnsubRef.current) {
      try { tasksUnsubRef.current(); } catch {}
      tasksUnsubRef.current = null;
    }
    if (tasksActiveScopeRef.current !== null && tasksActiveScopeRef.current !== scope) {
      setTasks([]);
      setTasksIsFull(false);
    }

    tasksListenerStartedRef.current = true;
    tasksActiveScopeRef.current = scope;
    setTasksLoadError(false);

    const queryKey = scope === 'own' ? `tasks:list:own:${uid}` : 'tasks:list:all';
    // For own-scope, avoid orderBy('createdAt', 'desc') so Firestore does not require a composite index.
    const qTasks = scope === 'own'
      ? query(collection(db, 'tasks'), where('assignedStaffId', '==', uid))
      : query(collection(db, 'tasks'), orderBy('createdAt', 'desc'));

    tasksUnsubRef.current = firestoreReadManager.registerQueryListener<Task>(
      queryKey,
      qTasks,
      (docs) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        clearStreamRetryTimer('tasks');
        timerRetriedRef.current.tasks = false;
        visibilityRetriedRef.current.tasks = false;
        setStreamDisconnected('tasks', false);
        const sorted = [...docs].sort((a, b) => {
          const valA = a.createdAt || a.serialNumber || '';
          const valB = b.createdAt || b.serialNumber || '';
          return valB.localeCompare(valA);
        });
        setTasks(sorted);
        setTasksIsFull(true);
        setTasksLoadError(false);
        setTasksLastLoadedAt(firestoreReadManager.getCacheTimestamp(queryKey) ?? Date.now());
        if (scope === 'all') {
          try {
            localStorage.setItem('cached_tasks_list', JSON.stringify(sorted));
          } catch (e) {}
        } else {
          try {
            localStorage.removeItem('cached_tasks_list');
          } catch (e) {}
        }
      },
      (error) => {
        tasksListenerStartedRef.current = false;
        tasksUnsubRef.current = null;
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        setStreamDisconnected('tasks', true);
        setTasksLoadError(true);
        scheduleSingleRetryRef.current('tasks');
        handleFirestoreError(error, OperationType.LIST, 'tasks');
        if (scope === 'all') {
          try {
            const cached = localStorage.getItem('cached_tasks_list');
            if (cached) setTasks(JSON.parse(cached));
          } catch (e) {}
        }
      },
      { source: `DataContext:tasks:${scope}`, isSessionPersistent: true }
    );
  }, [clearStreamRetryTimer, setStreamDisconnected]);

  const subscribeTasks = useCallback(() => {
    if (!auth.currentUser || isPersonalCacheWriteBlocked()) {
      return () => {};
    }
    tasksListenerRequestedRef.current = true;
    const scope = effectiveTaskScopeRef.current;
    if (scope === null) {
      return () => {};
    }
    startTasksSubscription(scope);
    return () => {};
  }, [startTasksSubscription]);

  // Start or restart tasks listener whenever effectiveTaskScope resolves or changes
  useEffect(() => {
    if (!currentUser || effectiveTaskScope === null) return;
    if (tasksActiveScopeRef.current !== null && tasksActiveScopeRef.current !== effectiveTaskScope) {
      setDashboardSummaryTasks([]);
    }
    if (!tasksListenerRequestedRef.current) return;
    if (tasksActiveScopeRef.current !== effectiveTaskScope || !tasksListenerStartedRef.current) {
      startTasksSubscription(effectiveTaskScope);
    }
  }, [currentUser, effectiveTaskScope, startTasksSubscription]);

  // 2. Customers On-Demand Lazy Persistent Subscription via firestoreReadManager
  const subscribeCustomers = useCallback(() => {
    if (!auth.currentUser || isPersonalCacheWriteBlocked()) {
      return () => {};
    }
    if (customersListenerStartedRef.current) {
      return () => {};
    }
    customersListenerStartedRef.current = true;
    setCustomersLoadError(false);
    const qCust = query(collection(db, 'customers'), orderBy('name', 'asc'));

    customersUnsubRef.current = firestoreReadManager.registerQueryListener<Customer>(
      'customers:list',
      qCust,
      (docs) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        clearStreamRetryTimer('customers');
        timerRetriedRef.current.customers = false;
        visibilityRetriedRef.current.customers = false;
        setStreamDisconnected('customers', false);
        const sorted = [...docs]
          .filter((d) => !isMergedCustomer(d))
          .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setCustomers(sorted);
        setCustomersIsFull(true);
        setCustomersLoadError(false);
        setCustomersLastLoadedAt(firestoreReadManager.getCacheTimestamp('customers:list') ?? Date.now());
        try {
          localStorage.setItem('cached_customers_list', JSON.stringify(sorted));
        } catch (e) {}
      },
      (error) => {
        customersListenerStartedRef.current = false;
        customersUnsubRef.current = null;
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        setStreamDisconnected('customers', true);
        setCustomersLoadError(true);
        scheduleSingleRetryRef.current('customers');
        handleFirestoreError(error, OperationType.LIST, 'customers');
        try {
          const cached = localStorage.getItem('cached_customers_list');
          if (cached) setCustomers(JSON.parse(cached));
        } catch (e) {}
      },
      { source: 'DataContext:customers', isSessionPersistent: true }
    );

    return () => {};
  }, [clearStreamRetryTimer, setStreamDisconnected]);

  // 3. Job Seekers On-Demand Lazy Persistent Subscription via firestoreReadManager
  const subscribeJobSeekers = useCallback(() => {
    if (!auth.currentUser || isPersonalCacheWriteBlocked()) {
      return () => {};
    }
    if (jobSeekersListenerStartedRef.current) {
      return () => {};
    }
    jobSeekersListenerStartedRef.current = true;
    setJobSeekersLoadError(false);
    const qJobSeekers = query(collection(db, 'foreign_job_seekers'), orderBy('createdAt', 'desc'));

    jobSeekersUnsubRef.current = firestoreReadManager.registerQueryListener<any>(
      'jobseekers:list',
      qJobSeekers,
      (docs) => {
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        clearStreamRetryTimer('jobSeekers');
        timerRetriedRef.current.jobSeekers = false;
        visibilityRetriedRef.current.jobSeekers = false;
        setStreamDisconnected('jobSeekers', false);
        setJobSeekers(docs);
        setJobSeekersIsFull(true);
        setJobSeekersLoadError(false);
        setJobSeekersLastLoadedAt(firestoreReadManager.getCacheTimestamp('jobseekers:list') ?? Date.now());
        try {
          localStorage.setItem('cached_job_seekers_list', JSON.stringify(docs));
        } catch (e) {}
      },
      (error) => {
        jobSeekersListenerStartedRef.current = false;
        jobSeekersUnsubRef.current = null;
        if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
        setStreamDisconnected('jobSeekers', true);
        setJobSeekersLoadError(true);
        scheduleSingleRetryRef.current('jobSeekers');
        handleFirestoreError(error, OperationType.LIST, 'foreign_job_seekers');
        try {
          const cached = localStorage.getItem('cached_job_seekers_list');
          if (cached) setJobSeekers(JSON.parse(cached));
        } catch (e) {}
      },
      { source: 'DataContext:jobSeekers', isSessionPersistent: true }
    );

    return () => {};
  }, [clearStreamRetryTimer, setStreamDisconnected]);

  const reconnectSingleStream = useCallback((key: CoreStreamKey) => {
    if (!auth.currentUser) return;
    if (key === 'tasks') {
      subscribeTasks();
    } else if (key === 'customers') {
      subscribeCustomers();
    } else if (key === 'jobSeekers') {
      subscribeJobSeekers();
    }
  }, [subscribeTasks, subscribeCustomers, subscribeJobSeekers]);

  // Schedule at most one automatic reconnect 60s after disconnect (no infinite retry loop)
  scheduleSingleRetryRef.current = (key: CoreStreamKey) => {
    if (timerRetriedRef.current[key] || retryTimersRef.current[key]) {
      return;
    }
    retryTimersRef.current[key] = setTimeout(() => {
      retryTimersRef.current[key] = null;
      if (!auth.currentUser || !disconnectedStreamsRef.current[key]) return;
      timerRetriedRef.current[key] = true;
      reconnectSingleStream(key);
    }, 60_000);
  };

  // Reconnect disconnected core listeners once when the tab becomes visible again
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || !auth.currentUser) return;
      (['tasks', 'customers', 'jobSeekers'] as CoreStreamKey[]).forEach((key) => {
        if (disconnectedStreamsRef.current[key] && !visibilityRetriedRef.current[key]) {
          visibilityRetriedRef.current[key] = true;
          reconnectSingleStream(key);
        }
      });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearAllStreamRetryTimers();
    };
  }, [reconnectSingleStream, clearAllStreamRetryTimers]);

  // Manual reconnect triggered by the banner [다시 연결] button
  const reconnectRealtimeListeners = useCallback(() => {
    if (!auth.currentUser) return;
    (['tasks', 'customers', 'jobSeekers'] as CoreStreamKey[]).forEach((key) => {
      if (disconnectedStreamsRef.current[key]) {
        clearStreamRetryTimer(key);
        timerRetriedRef.current[key] = false;
        visibilityRetriedRef.current[key] = false;
        reconnectSingleStream(key);
      }
    });
  }, [clearStreamRetryTimer, reconnectSingleStream]);

  // Retry only failed or not-yet-loaded core collections (never re-reads already loaded collections)
  const retryCoreDataLoad = useCallback(() => {
    if (!auth.currentUser || isPersonalCacheWriteBlocked()) return;
    if (!tasksIsFull) {
      clearStreamRetryTimer('tasks');
      timerRetriedRef.current.tasks = false;
      visibilityRetriedRef.current.tasks = false;
      setTasksLoadError(false);
      subscribeTasks();
    }
    if (!customersIsFull) {
      clearStreamRetryTimer('customers');
      timerRetriedRef.current.customers = false;
      visibilityRetriedRef.current.customers = false;
      setCustomersLoadError(false);
      subscribeCustomers();
    }
    if (!jobSeekersIsFull) {
      clearStreamRetryTimer('jobSeekers');
      timerRetriedRef.current.jobSeekers = false;
      visibilityRetriedRef.current.jobSeekers = false;
      setJobSeekersLoadError(false);
      subscribeJobSeekers();
    }
    if (!usersIsFull) {
      setUsersLoadError(false);
      setUsersRetryNonce((prev) => prev + 1);
    }
  }, [
    tasksIsFull,
    customersIsFull,
    jobSeekersIsFull,
    usersIsFull,
    clearStreamRetryTimer,
    subscribeTasks,
    subscribeCustomers,
    subscribeJobSeekers,
  ]);

  // 4. Dashboard Summary On-Demand Reader
  const loadDashboardSummary = useCallback(async () => {
    try {
      const promises: Promise<any>[] = [];

      if (dashboardSummaryTasks.length === 0 && effectiveTaskScope !== null && auth.currentUser) {
        const uid = auth.currentUser.uid;
        const summaryKey = effectiveTaskScope === 'own'
          ? `dashboard:summary:tasks:own:${uid}`
          : 'dashboard:summary:tasks:all';
        const qSummaryTasks = effectiveTaskScope === 'own'
          ? query(collection(db, 'tasks'), where('assignedStaffId', '==', uid))
          : query(collection(db, 'tasks'), orderBy('createdAt', 'desc'), limit(20));
        promises.push(
          firestoreReadManager.getQueryOrFetch<Task>(summaryKey, qSummaryTasks, {
            source: `Dashboard:summaryTasks:${effectiveTaskScope}`,
            ttlMs: 5 * 60 * 1000,
          }).then(docs => {
            if (docs && docs.length > 0) {
              const sorted = effectiveTaskScope === 'own'
                ? [...docs]
                    .sort((a, b) => (b.createdAt || b.serialNumber || '').localeCompare(a.createdAt || a.serialNumber || ''))
                    .slice(0, 20)
                : docs;
              setDashboardSummaryTasks(sorted);
            }
          }).catch(e => console.warn('[DataContext] Summary tasks error:', e))
        );
      }

      if (dashboardSummaryCustomers.length === 0) {
        const qSummaryCust = query(collection(db, 'customers'), orderBy('createdAt', 'desc'), limit(20));
        promises.push(
          firestoreReadManager.getQueryOrFetch<Customer>('dashboard:summary:customers', qSummaryCust, {
            source: 'Dashboard:summaryCustomers',
            ttlMs: 5 * 60 * 1000,
          }).then(docs => {
            if (docs && docs.length > 0) {
              setDashboardSummaryCustomers(docs.filter((d) => !isMergedCustomer(d)));
            }
          }).catch(e => console.warn('[DataContext] Summary cust error:', e))
        );
      }

      if (dashboardSummaryJobSeekers.length === 0) {
        const qSummarySeekers = query(collection(db, 'foreign_job_seekers'), orderBy('createdAt', 'desc'), limit(20));
        promises.push(
          firestoreReadManager.getQueryOrFetch<any>('dashboard:summary:jobSeekers', qSummarySeekers, {
            source: 'Dashboard:summaryJobSeekers',
            ttlMs: 5 * 60 * 1000,
          }).then(docs => {
            if (docs && docs.length > 0) {
              setDashboardSummaryJobSeekers(docs);
            }
          }).catch(e => console.warn('[DataContext] Summary seekers error:', e))
        );
      }

      await Promise.all(promises);
    } catch (e) {
      console.warn('[DataContext] Dashboard summary load error:', e);
    }
  }, [dashboardSummaryTasks.length, dashboardSummaryCustomers.length, dashboardSummaryJobSeekers.length, effectiveTaskScope]);

  // 5. 개별 문서 단건 조회 및 캐시 보완 (FirestoreReadManager 연동)
  const getOrFetchTask = useCallback(async (taskId: string): Promise<Task | null> => {
    if (!taskId) return null;
    const fromFull = tasks.find(t => t.id === taskId);
    if (fromFull) return fromFull;
    const fromSummary = dashboardSummaryTasks.find(t => t.id === taskId);
    if (fromSummary) return fromSummary;
    if (supplementalTasks[taskId]) return supplementalTasks[taskId];

    try {
      const fetched = await firestoreReadManager.getDocOrFetch<Task>(
        `tasks:${taskId}`,
        doc(db, 'tasks', taskId),
        { source: 'DataContext:getOrFetchTask' }
      );
      if (fetched) {
        setSupplementalTasks(prev => ({ ...prev, [taskId]: fetched }));
        return fetched;
      }
    } catch (e) {
      console.warn('[DataContext] Failed to fetch task by id:', taskId, e);
    }
    return null;
  }, [tasks, dashboardSummaryTasks, supplementalTasks]);

  const getOrFetchCustomer = useCallback(async (customerId: string): Promise<Customer | null> => {
    if (!customerId) return null;
    const fromFull = customers.find(c => c.id === customerId);
    if (fromFull) return fromFull;
    const fromSummary = dashboardSummaryCustomers.find(c => c.id === customerId);
    if (fromSummary) return fromSummary;
    if (supplementalCustomers[customerId]) return supplementalCustomers[customerId];

    try {
      const fetched = await firestoreReadManager.getDocOrFetch<Customer>(
        `customers:${customerId}`,
        doc(db, 'customers', customerId),
        { source: 'DataContext:getOrFetchCustomer' }
      );
      if (fetched) {
        setSupplementalCustomers(prev => ({ ...prev, [customerId]: fetched }));
        return fetched;
      }
    } catch (e) {
      console.warn('[DataContext] Failed to fetch customer by id:', customerId, e);
    }
    return null;
  }, [customers, dashboardSummaryCustomers, supplementalCustomers]);

  const users = useMemo(() => {
    const selfUid = currentUser?.uid || null;
    return allUsers.filter((u) => !isTestAccountUser(u) || (selfUid !== null && u.uid === selfUid));
  }, [allUsers, currentUser?.uid]);

  return (
    <DataContext.Provider value={{
      users,
      allUsers,
      visaTypes,
      nationalities,
      visaTaskContents,
      taskChecklists,
      templates,
      tasks,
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
      categoryTaskOrder,
      taskChecklistOrder,
      badgeDescriptions,
      loading,
      quotaExceeded,
      isRealtimeDisconnected,
      reconnectRealtimeListeners,
      reloadVisaTypes,
      setVisaTypes,
      reloadTaskChecklists,
      setTaskChecklists,
      reloadNationalities,
      setNationalities,
      reloadTemplates,
      setTemplates,
      subscribeTasks,
      subscribeCustomers,
      subscribeJobSeekers,
      retryCoreDataLoad,
      loadDashboardSummary,
      getOrFetchTask,
      getOrFetchCustomer,
      supplementalTasks,
      supplementalCustomers,
      clearSessionAndPersonalCache
    }}>
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const context = useContext(DataContext);
  if (context === undefined) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
}
