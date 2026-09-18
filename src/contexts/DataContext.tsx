import React, { createContext, useContext, useState, useEffect, ReactNode, useRef } from 'react';
import { 
  collection, 
  onSnapshot, 
  doc,
  getDoc,
  getDocs
} from 'firebase/firestore';
import { onAuthStateChanged, User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, auth } from '../firebase';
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
import { reconcileAllJobSeekerTaskStatuses } from '../services/jobSeekerTaskSyncService';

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
  announcements: Announcement[];
  snsPosts: SNSPost[];
  categoryTaskOrder: Record<string, string[]>;
  taskChecklistOrder: Record<string, string[]>;
  badgeDescriptions: Record<string, string>;
  loading: boolean;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

export function DataProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [visaTypes, setVisaTypes] = useState<VisaType[]>([]);
  const [nationalities, setNationalities] = useState<Nationality[]>([]);
  const [visaTaskContents, setVisaTaskContents] = useState<VisaTaskContent[]>([]);
  const [taskChecklists, setTaskChecklists] = useState<TaskChecklist[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [jobSeekers, setJobSeekers] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [snsPosts, setSnsPosts] = useState<SNSPost[]>([]);
  const [categoryTaskOrder, setCategoryTaskOrder] = useState<Record<string, string[]>>({});
  const [taskChecklistOrder, setTaskChecklistOrder] = useState<Record<string, string[]>>({});
  const [badgeDescriptions, setBadgeDescriptions] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<User | null>(null);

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
      // Users
      try {
        const snap = await getDocs(collection(db, 'users'));
        const docs = snap.docs.map(doc => ({ ...doc.data(), uid: doc.id } as UserProfile));
        docs.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
        setUsers(docs);
        try {
          localStorage.setItem('cached_users_list', JSON.stringify(docs));
        } catch (e) {
          // ignore localStorage error
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'users');
        const cached = localStorage.getItem('cached_users_list');
        if (cached) {
          try {
            setUsers(JSON.parse(cached));
          } catch (e) {
            // ignore parse error
          }
        }
      } finally {
        setLoading(false);
      }

      // Announcements
      try {
        const snap = await getDocs(collection(db, 'announcements'));
        const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Announcement));
        docs.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setAnnouncements(docs);
        try {
          localStorage.setItem('cached_announcements_list', JSON.stringify(docs));
        } catch (e) {
          // ignore localStorage error
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'announcements');
        const cached = localStorage.getItem('cached_announcements_list');
        if (cached) {
          try {
            setAnnouncements(JSON.parse(cached));
          } catch (e) {
            // ignore parse error
          }
        }
      }

      // Visa Types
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

      // Nationalities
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

      // Visa Task Contents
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

      // Task Checklists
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

      // Document Templates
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

      // Checklist Orders Settings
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

      // Badge Descriptions Settings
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

    fetchMasterData();
  }, [currentUser]);

  // Real-time listeners for active data only (tasks, customers)
  useEffect(() => {
    if (!currentUser) return;

    // 1. Tasks listener (realtime)
    const unsubTasks = onSnapshot(collection(db, 'tasks'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Task));
      docs.sort((a, b) => {
        const valA = a.createdAt || a.serialNumber || '';
        const valB = b.createdAt || b.serialNumber || '';
        return valB.localeCompare(valA);
      });
      setTasks(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'tasks');
    });

    // 2. Customers listener (realtime)
    const unsubCustomers = onSnapshot(collection(db, 'customers'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Customer));
      docs.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      setCustomers(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'customers');
    });

    // 3. Job Seekers listener (realtime)
    const unsubJobSeekers = onSnapshot(collection(db, 'foreign_job_seekers'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      setJobSeekers(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'foreign_job_seekers');
    });

    // Background reconciliation for job seeker and task status alignment
    reconcileAllJobSeekerTaskStatuses().catch(e => {
      console.warn('[DataContext] Background job seeker status reconciliation error:', e);
    });

    return () => {
      unsubTasks();
      unsubCustomers();
      unsubJobSeekers();
    };
  }, [currentUser]);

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
      announcements,
      snsPosts,
      categoryTaskOrder,
      taskChecklistOrder,
      badgeDescriptions,
      loading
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
