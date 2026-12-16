import React, { createContext, useContext, useState, useEffect, ReactNode, useRef, useCallback } from 'react';
import { 
  collection, 
  onSnapshot, 
  doc,
  getDoc,
  getDocs,
  query,
  orderBy,
  limit
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, auth, subscribeQuotaExceeded, getQuotaExceeded } from '../firebase';
import { firestoreReadManager } from '../services/firestoreReadManager';
import { 
  UserProfile, 
  VisaType,
  Nationality,
  VisaTaskContent, 
  TaskChecklist,
  Task,
  Customer,
  Announcement,
  SNSPost
} from '../types';

interface DataContextType {
  users: UserProfile[];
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
  loadDashboardSummary: () => Promise<void>;
  getOrFetchTask: (taskId: string) => Promise<Task | null>;
  getOrFetchCustomer: (customerId: string) => Promise<Customer | null>;
  supplementalTasks: Record<string, Task>;
  supplementalCustomers: Record<string, Customer>;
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
  const [users, setUsers] = useState<UserProfile[]>(() => {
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

  // 로드 시점 타임스탬프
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

  useEffect(() => {
    const unsub = subscribeQuotaExceeded(setQuotaExceeded);
    return () => unsub();
  }, []);

  const masterDataFetchedRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      if (!user) {
        masterDataFetchedRef.current = null;
        setLoading(false);
        // Clean up all persistent singleton listeners in read manager on logout
        firestoreReadManager.cleanupSessionListeners();
        if (tasksUnsubRef.current) {
          tasksUnsubRef.current();
          tasksUnsubRef.current = null;
        }
        if (customersUnsubRef.current) {
          customersUnsubRef.current();
          customersUnsubRef.current = null;
        }
        if (jobSeekersUnsubRef.current) {
          jobSeekersUnsubRef.current();
          jobSeekersUnsubRef.current = null;
        }
        tasksListenerStartedRef.current = false;
        customersListenerStartedRef.current = false;
        jobSeekersListenerStartedRef.current = false;
        setTasksIsFull(false);
        setCustomersIsFull(false);
        setJobSeekersIsFull(false);

        // Clear data if logged out
        setUsers([]);
        setVisaTypes([]);
        setNationalities([]);
        setVisaTaskContents([]);
        setTaskChecklists([]);
        setTemplates([]);
        setTasks([]);
        setCustomers([]);
        setJobSeekers([]);
        setAnnouncements([]);
        setSnsPosts([]);
        setCategoryTaskOrder({});
        setTaskChecklistOrder({});
        setBadgeDescriptions({});
      }
    });
    return () => unsubscribeAuth();
  }, []);

  // Live subscription for users collection (single source of truth for users) via firestoreReadManager
  useEffect(() => {
    if (!currentUser) return;
    const unsub = firestoreReadManager.registerQueryListener<UserProfile>(
      'users:list',
      collection(db, 'users'),
      (docs) => {
        const sorted = [...docs].sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
        setUsers(sorted);
        try {
          localStorage.setItem('cached_users_list', JSON.stringify(sorted));
        } catch (e) {}
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'users');
      },
      { source: 'DataContext:users', isSessionPersistent: true }
    );

    return () => unsub();
  }, [currentUser]);

  // Fetch 1-time master data (users and document_templates are handled by their own single live subscriptions)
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

      const fetchVisaTypes = async () => {
        try {
          const docs = await firestoreReadManager.getQueryOrFetch<VisaType>(
            'master:visa_types',
            collection(db, 'visa_types'),
            { source: 'DataContext:masterData' }
          );
          const sorted = [...docs].sort((a, b) => {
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
          setVisaTypes(sorted);
          try { localStorage.setItem('cached_visa_types', JSON.stringify(sorted)); } catch (e) {}
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'visa_types');
          try {
            const cached = localStorage.getItem('cached_visa_types');
            if (cached) setVisaTypes(JSON.parse(cached));
          } catch (e) {}
        }
      };

      const fetchNationalities = async () => {
        try {
          const docs = await firestoreReadManager.getQueryOrFetch<Nationality>(
            'master:nationalities',
            collection(db, 'nationalities'),
            { source: 'DataContext:masterData' }
          );
          const sorted = [...docs].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));
          setNationalities(sorted);
          try { localStorage.setItem('cached_nationalities', JSON.stringify(sorted)); } catch (e) {}
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'nationalities');
          try {
            const cached = localStorage.getItem('cached_nationalities');
            if (cached) setNationalities(JSON.parse(cached));
          } catch (e) {}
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
          fetchVisaTypes(),
          fetchNationalities(),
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

  // Real-time listener for visa_types changes
  useEffect(() => {
    if (!currentUser) return;
    const unsub = onSnapshot(
      collection(db, 'visa_types'),
      (snap) => {
        const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id })) as VisaType[];
        const sorted = sortVisaTypes(docs);
        setVisaTypes(sorted);
        firestoreReadManager.invalidate('master:visa_types');
        try { localStorage.setItem('cached_visa_types', JSON.stringify(sorted)); } catch (e) {}
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'visa_types');
      }
    );
    return () => unsub();
  }, [currentUser]);

  // Real-time listener for nationalities changes
  useEffect(() => {
    if (!currentUser) return;
    const unsub = onSnapshot(
      collection(db, 'nationalities'),
      (snap) => {
        const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id })) as Nationality[];
        const sorted = [...docs].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));
        setNationalities(sorted);
        firestoreReadManager.invalidate('master:nationalities');
        try { localStorage.setItem('cached_nationalities', JSON.stringify(sorted)); } catch (e) {}
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'nationalities');
      }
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

  // Real-time listener for document templates changes
  useEffect(() => {
    if (!currentUser) return;
    const unsub = onSnapshot(
      collection(db, 'document_templates'),
      (snap) => {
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
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'document_templates');
      }
    );
    return () => unsub();
  }, [currentUser]);

  // Singleton Persistent Listeners for Core Collections (Session-level Lazy Persistent)
  const tasksListenerStartedRef = useRef(false);
  const tasksUnsubRef = useRef<(() => void) | null>(null);

  const customersListenerStartedRef = useRef(false);
  const customersUnsubRef = useRef<(() => void) | null>(null);

  const jobSeekersListenerStartedRef = useRef(false);
  const jobSeekersUnsubRef = useRef<(() => void) | null>(null);

  // 1. Tasks On-Demand Lazy Persistent Subscription via firestoreReadManager
  const subscribeTasks = useCallback(() => {
    if (tasksListenerStartedRef.current) {
      return () => {};
    }
    tasksListenerStartedRef.current = true;
    const qTasks = query(collection(db, 'tasks'), orderBy('createdAt', 'desc'));

    tasksUnsubRef.current = firestoreReadManager.registerQueryListener<Task>(
      'tasks:list',
      qTasks,
      (docs) => {
        const sorted = [...docs].sort((a, b) => {
          const valA = a.createdAt || a.serialNumber || '';
          const valB = b.createdAt || b.serialNumber || '';
          return valB.localeCompare(valA);
        });
        setTasks(sorted);
        setTasksIsFull(true);
        setTasksLastLoadedAt(Date.now());
        try {
          localStorage.setItem('cached_tasks_list', JSON.stringify(sorted));
        } catch (e) {}
      },
      (error) => {
        tasksListenerStartedRef.current = false;
        tasksUnsubRef.current = null;
        handleFirestoreError(error, OperationType.LIST, 'tasks');
        try {
          const cached = localStorage.getItem('cached_tasks_list');
          if (cached) setTasks(JSON.parse(cached));
        } catch (e) {}
      },
      { source: 'DataContext:tasks', isSessionPersistent: true }
    );

    return () => {};
  }, []);

  // 2. Customers On-Demand Lazy Persistent Subscription via firestoreReadManager
  const subscribeCustomers = useCallback(() => {
    if (customersListenerStartedRef.current) {
      return () => {};
    }
    customersListenerStartedRef.current = true;
    const qCust = query(collection(db, 'customers'), orderBy('name', 'asc'));

    customersUnsubRef.current = firestoreReadManager.registerQueryListener<Customer>(
      'customers:list',
      qCust,
      (docs) => {
        const sorted = [...docs].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setCustomers(sorted);
        setCustomersIsFull(true);
        setCustomersLastLoadedAt(Date.now());
        try {
          localStorage.setItem('cached_customers_list', JSON.stringify(sorted));
        } catch (e) {}
      },
      (error) => {
        customersListenerStartedRef.current = false;
        customersUnsubRef.current = null;
        handleFirestoreError(error, OperationType.LIST, 'customers');
        try {
          const cached = localStorage.getItem('cached_customers_list');
          if (cached) setCustomers(JSON.parse(cached));
        } catch (e) {}
      },
      { source: 'DataContext:customers', isSessionPersistent: true }
    );

    return () => {};
  }, []);

  // 3. Job Seekers On-Demand Lazy Persistent Subscription via firestoreReadManager
  const subscribeJobSeekers = useCallback(() => {
    if (jobSeekersListenerStartedRef.current) {
      return () => {};
    }
    jobSeekersListenerStartedRef.current = true;
    const qJobSeekers = query(collection(db, 'foreign_job_seekers'), orderBy('createdAt', 'desc'));

    jobSeekersUnsubRef.current = firestoreReadManager.registerQueryListener<any>(
      'jobseekers:list',
      qJobSeekers,
      (docs) => {
        setJobSeekers(docs);
        setJobSeekersIsFull(true);
        setJobSeekersLastLoadedAt(Date.now());
        try {
          localStorage.setItem('cached_job_seekers_list', JSON.stringify(docs));
        } catch (e) {}
      },
      (error) => {
        jobSeekersListenerStartedRef.current = false;
        jobSeekersUnsubRef.current = null;
        handleFirestoreError(error, OperationType.LIST, 'foreign_job_seekers');
        try {
          const cached = localStorage.getItem('cached_job_seekers_list');
          if (cached) setJobSeekers(JSON.parse(cached));
        } catch (e) {}
      },
      { source: 'DataContext:jobSeekers', isSessionPersistent: true }
    );

    return () => {};
  }, []);

  // 4. Dashboard Summary On-Demand Reader
  const loadDashboardSummary = useCallback(async () => {
    try {
      const promises: Promise<any>[] = [];

      if (dashboardSummaryTasks.length === 0) {
        const qSummaryTasks = query(collection(db, 'tasks'), orderBy('createdAt', 'desc'), limit(20));
        promises.push(
          firestoreReadManager.getQueryOrFetch<Task>('dashboard:summary:tasks', qSummaryTasks, {
            source: 'Dashboard:summaryTasks',
            ttlMs: 5 * 60 * 1000,
          }).then(docs => {
            if (docs && docs.length > 0) {
              setDashboardSummaryTasks(docs);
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
              setDashboardSummaryCustomers(docs);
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
  }, [dashboardSummaryTasks.length, dashboardSummaryCustomers.length, dashboardSummaryJobSeekers.length]);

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

  return (
    <DataContext.Provider value={{
      users,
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
      loadDashboardSummary,
      getOrFetchTask,
      getOrFetchCustomer,
      supplementalTasks,
      supplementalCustomers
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
