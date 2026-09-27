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

  // Fetch 1-time master data
  useEffect(() => {
    if (!currentUser) return;
    if (masterDataFetchedRef.current === currentUser.uid) return;
    masterDataFetchedRef.current = currentUser.uid;

    const fetchMasterData = async () => {
      const fetchUsers = async () => {
        try {
          const snap = await getDocs(collection(db, 'users'));
          const docs = snap.docs.map(doc => ({ ...doc.data(), uid: doc.id } as UserProfile));
          docs.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
          setUsers(docs);
          try {
            localStorage.setItem('cached_users_list', JSON.stringify(docs));
          } catch (e) {}
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'users');
          const cached = localStorage.getItem('cached_users_list');
          if (cached) {
            try { setUsers(JSON.parse(cached)); } catch (e) {}
          }
        }
      };

      const fetchAnnouncements = async () => {
        try {
          const snap = await getDocs(collection(db, 'announcements'));
          const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Announcement));
          docs.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setAnnouncements(docs);
          try {
            localStorage.setItem('cached_announcements_list', JSON.stringify(docs));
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
          const snap = await getDocs(collection(db, 'visa_types'));
          const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as VisaType));
          docs.sort((a, b) => {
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
          setVisaTypes(docs);
          try { localStorage.setItem('cached_visa_types', JSON.stringify(docs)); } catch (e) {}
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
          const snap = await getDocs(collection(db, 'nationalities'));
          const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Nationality));
          docs.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));
          setNationalities(docs);
          try { localStorage.setItem('cached_nationalities', JSON.stringify(docs)); } catch (e) {}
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
          const snap = await getDocs(collection(db, 'visa_task_contents'));
          const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as VisaTaskContent));
          docs.sort((a, b) => (a.order || 0) - (b.order || 0));
          setVisaTaskContents(docs);
          try { localStorage.setItem('cached_visa_task_contents', JSON.stringify(docs)); } catch (e) {}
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
          const snap = await getDocs(collection(db, 'task_checklists'));
          const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as TaskChecklist));
          docs.sort((a, b) => {
            const dateA = a.createdAt || '';
            const dateB = b.createdAt || '';
            return dateB.localeCompare(dateA);
          });
          setTaskChecklists(docs);
          try { localStorage.setItem('cached_task_checklists', JSON.stringify(docs)); } catch (e) {}
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, 'task_checklists');
          try {
            const cached = localStorage.getItem('cached_task_checklists');
            if (cached) setTaskChecklists(JSON.parse(cached));
          } catch (e) {}
        }
      };

      const fetchTemplates = async () => {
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
          try {
            const cached = localStorage.getItem('cached_document_templates');
            if (cached) setTemplates(JSON.parse(cached));
          } catch (e) {}
        }
      };

      const fetchChecklistOrders = async () => {
        try {
          const snap = await getDoc(doc(db, 'settings', 'checklistOrders'));
          if (snap.exists()) {
            const data = snap.data();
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
          const snap = await getDoc(doc(db, 'settings', 'badgeDescriptions'));
          if (snap.exists()) {
            const data = snap.data() as Record<string, string>;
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
          fetchUsers(),
          fetchAnnouncements(),
          fetchVisaTypes(),
          fetchNationalities(),
          fetchVisaTaskContents(),
          fetchTaskChecklists(),
          fetchTemplates(),
          fetchChecklistOrders(),
          fetchBadgeDescriptions(),
        ]);
      } finally {
        setLoading(false);
      }
    };

    fetchMasterData();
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

  // Active listeners reference counting
  const tasksSubscribersRef = useRef(0);
  const tasksUnsubRef = useRef<(() => void) | null>(null);

  const customersSubscribersRef = useRef(0);
  const customersUnsubRef = useRef<(() => void) | null>(null);

  const jobSeekersSubscribersRef = useRef(0);
  const jobSeekersUnsubRef = useRef<(() => void) | null>(null);

  // 1. Tasks On-Demand Subscription
  const subscribeTasks = useCallback(() => {
    tasksSubscribersRef.current += 1;
    if (tasksSubscribersRef.current === 1 && !tasksUnsubRef.current) {
      const qTasks = query(collection(db, 'tasks'), orderBy('createdAt', 'desc'));
      tasksUnsubRef.current = onSnapshot(qTasks, (snap) => {
        const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Task));
        docs.sort((a, b) => {
          const valA = a.createdAt || a.serialNumber || '';
          const valB = b.createdAt || b.serialNumber || '';
          return valB.localeCompare(valA);
        });
        setTasks(docs);
        setTasksIsFull(true);
        setTasksLastLoadedAt(Date.now());
        try {
          localStorage.setItem('cached_tasks_list', JSON.stringify(docs));
        } catch (e) {}
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'tasks');
        try {
          const cached = localStorage.getItem('cached_tasks_list');
          if (cached) setTasks(JSON.parse(cached));
        } catch (e) {}
      });
    }

    return () => {
      tasksSubscribersRef.current = Math.max(0, tasksSubscribersRef.current - 1);
      if (tasksSubscribersRef.current === 0 && tasksUnsubRef.current) {
        tasksUnsubRef.current();
        tasksUnsubRef.current = null;
      }
    };
  }, []);

  // 2. Customers On-Demand Subscription
  const subscribeCustomers = useCallback(() => {
    customersSubscribersRef.current += 1;
    if (customersSubscribersRef.current === 1 && !customersUnsubRef.current) {
      const qCust = query(collection(db, 'customers'), orderBy('name', 'asc'));
      customersUnsubRef.current = onSnapshot(qCust, (snap) => {
        const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Customer));
        docs.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setCustomers(docs);
        setCustomersIsFull(true);
        setCustomersLastLoadedAt(Date.now());
        try {
          localStorage.setItem('cached_customers_list', JSON.stringify(docs));
        } catch (e) {}
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'customers');
        try {
          const cached = localStorage.getItem('cached_customers_list');
          if (cached) setCustomers(JSON.parse(cached));
        } catch (e) {}
      });
    }

    return () => {
      customersSubscribersRef.current = Math.max(0, customersSubscribersRef.current - 1);
      if (customersSubscribersRef.current === 0 && customersUnsubRef.current) {
        customersUnsubRef.current();
        customersUnsubRef.current = null;
      }
    };
  }, []);

  // 3. Job Seekers On-Demand Subscription
  const subscribeJobSeekers = useCallback(() => {
    jobSeekersSubscribersRef.current += 1;
    if (jobSeekersSubscribersRef.current === 1 && !jobSeekersUnsubRef.current) {
      const qJobSeekers = query(collection(db, 'foreign_job_seekers'), orderBy('createdAt', 'desc'));
      jobSeekersUnsubRef.current = onSnapshot(qJobSeekers, (snap) => {
        const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
        setJobSeekers(docs);
        setJobSeekersIsFull(true);
        setJobSeekersLastLoadedAt(Date.now());
        try {
          localStorage.setItem('cached_job_seekers_list', JSON.stringify(docs));
        } catch (e) {}
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'foreign_job_seekers');
        try {
          const cached = localStorage.getItem('cached_job_seekers_list');
          if (cached) setJobSeekers(JSON.parse(cached));
        } catch (e) {}
      });
    }

    return () => {
      jobSeekersSubscribersRef.current = Math.max(0, jobSeekersSubscribersRef.current - 1);
      if (jobSeekersSubscribersRef.current === 0 && jobSeekersUnsubRef.current) {
        jobSeekersUnsubRef.current();
        jobSeekersUnsubRef.current = null;
      }
    };
  }, []);

  // 4. Dashboard Summary On-Demand Reader (전체 데이터와 완전히 분리된 요약 전용 로더)
  const loadDashboardSummary = useCallback(async () => {
    try {
      const promises: Promise<any>[] = [];

      if (dashboardSummaryTasks.length === 0) {
        const qSummaryTasks = query(collection(db, 'tasks'), orderBy('createdAt', 'desc'), limit(20));
        promises.push(
          getDocs(qSummaryTasks).then(snap => {
            if (!snap.empty) {
              const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Task));
              setDashboardSummaryTasks(docs);
            }
          }).catch(e => console.warn('[DataContext] Summary tasks error:', e))
        );
      }

      if (dashboardSummaryCustomers.length === 0) {
        const qSummaryCust = query(collection(db, 'customers'), orderBy('createdAt', 'desc'), limit(20));
        promises.push(
          getDocs(qSummaryCust).then(snap => {
            if (!snap.empty) {
              const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Customer));
              setDashboardSummaryCustomers(docs);
            }
          }).catch(e => console.warn('[DataContext] Summary cust error:', e))
        );
      }

      if (dashboardSummaryJobSeekers.length === 0) {
        const qSummarySeekers = query(collection(db, 'foreign_job_seekers'), orderBy('createdAt', 'desc'), limit(20));
        promises.push(
          getDocs(qSummarySeekers).then(snap => {
            if (!snap.empty) {
              const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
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

  // 5. 개별 문서 단건 조회 및 캐시 보완 (로그/상세 화면에서 누락된 데이터 보완용)
  const getOrFetchTask = useCallback(async (taskId: string): Promise<Task | null> => {
    if (!taskId) return null;
    const fromFull = tasks.find(t => t.id === taskId);
    if (fromFull) return fromFull;
    const fromSummary = dashboardSummaryTasks.find(t => t.id === taskId);
    if (fromSummary) return fromSummary;
    if (supplementalTasks[taskId]) return supplementalTasks[taskId];

    try {
      const snap = await getDoc(doc(db, 'tasks', taskId));
      if (snap.exists()) {
        const fetched = { ...snap.data(), id: snap.id } as Task;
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
      const snap = await getDoc(doc(db, 'customers', customerId));
      if (snap.exists()) {
        const fetched = { ...snap.data(), id: snap.id } as Customer;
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
