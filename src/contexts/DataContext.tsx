import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { 
  collection, 
  onSnapshot, 
  query, 
  orderBy,
  doc,
  getDoc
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

interface DataContextType {
  users: UserProfile[];
  visaTypes: VisaType[];
  nationalities: Nationality[];
  visaTaskContents: VisaTaskContent[];
  taskChecklists: TaskChecklist[];
  templates: any[];
  tasks: Task[];
  customers: Customer[];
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
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [snsPosts, setSnsPosts] = useState<SNSPost[]>([]);
  const [categoryTaskOrder, setCategoryTaskOrder] = useState<Record<string, string[]>>({});
  const [taskChecklistOrder, setTaskChecklistOrder] = useState<Record<string, string[]>>({});
  const [badgeDescriptions, setBadgeDescriptions] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      if (!user) {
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
        setAnnouncements([]);
        setSnsPosts([]);
        setCategoryTaskOrder({});
        setTaskChecklistOrder({});
        setBadgeDescriptions({});
      }
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!currentUser) return;

    setLoading(true);

    // Users listener
    const unsubUsers = onSnapshot(collection(db, 'users'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), uid: doc.id } as UserProfile));
      docs.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
      setUsers(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'users');
    });

    // Visa Types listener
    const unsubVisaTypes = onSnapshot(collection(db, 'visa_types'), (snap) => {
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
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'visa_types');
    });

    // Nationalities listener
    const unsubNationalities = onSnapshot(collection(db, 'nationalities'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Nationality));
      docs.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko-KR'));
      setNationalities(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'nationalities');
    });

    // Visa Task Contents listener
    const unsubVisaContents = onSnapshot(collection(db, 'visa_task_contents'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as VisaTaskContent));
      docs.sort((a, b) => (a.order || 0) - (b.order || 0));
      setVisaTaskContents(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'visa_task_contents');
    });

    // Task Checklists listener
    const unsubChecklists = onSnapshot(collection(db, 'task_checklists'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as TaskChecklist));
      docs.sort((a, b) => {
        const dateA = a.createdAt || '';
        const dateB = b.createdAt || '';
        return dateB.localeCompare(dateA);
      });
      setTaskChecklists(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'task_checklists');
    });

    // Document Templates listener
    const unsubTemplates = onSnapshot(collection(db, 'document_templates'), (snap) => {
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
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'document_templates');
    });

    // Tasks listener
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

    // Customers listener
    const unsubCustomers = onSnapshot(collection(db, 'customers'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Customer));
      docs.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      setCustomers(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'customers');
    });

    // Announcements listener
    const unsubAnnouncements = onSnapshot(collection(db, 'announcements'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Announcement));
      docs.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setAnnouncements(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'announcements');
    });

    // SNS Posts listener
    const unsubSNS = onSnapshot(collection(db, 'sns_posts'), (snap) => {
      const docs = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as SNSPost));
      docs.sort((a, b) => (b.uploadDate || '').localeCompare(a.uploadDate || ''));
      setSnsPosts(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'sns_posts');
    });

    // Settings listener (checklist orders)
    const unsubSettings = onSnapshot(doc(db, 'settings', 'checklistOrders'), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setCategoryTaskOrder(data.categoryTaskOrder || {});
        setTaskChecklistOrder(data.taskChecklistOrder || {});
      }
      setLoading(false);
    }, (error) => {
      console.error('Error fetching settings:', error);
      setLoading(false);
    });

    const unsubBadgeSettings = onSnapshot(doc(db, 'settings', 'badgeDescriptions'), (snap) => {
      if (snap.exists()) {
        setBadgeDescriptions(snap.data() as Record<string, string>);
      }
    }, (error) => {
      console.error('Error fetching badge settings:', error);
    });

    return () => {
      unsubUsers();
      unsubVisaTypes();
      unsubNationalities();
      unsubVisaContents();
      unsubChecklists();
      unsubTemplates();
      unsubTasks();
      unsubCustomers();
      unsubAnnouncements();
      unsubSNS();
      unsubSettings();
      unsubBadgeSettings();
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
