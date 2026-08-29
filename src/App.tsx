import React, { useState, useEffect } from 'react';
// Deployment trigger comment - v2
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  signOut, 
  User as FirebaseUser,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword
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
  Mail,
  Lock,
  UserCheck,
  UserX
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import { cn, formatCurrency, formatDate } from './lib/utils';
import { 
  UserProfile, 
  Customer, 
  Task, 
  SNSPost, 
  TaskStatus, 
  SNSChannel, 
  SNSPostStatus,
  Notification,
  Message
} from './types';

// Components
import Dashboard from './components/Dashboard';
import CustomerList from './components/CustomerList';
import TaskList from './components/TaskList';
import SNSCalendar from './components/SNSCalendar';
import AdminSettings from './components/AdminSettings';
import ProfileSettings from './components/ProfileSettings';
import ConsultationLogList from './components/ConsultationLogList';
import TaskProcessingLogList from './components/TaskProcessingLogList';
import Messenger from './components/Messenger';
import TaskGuide from './components/TaskGuide';
import ImmigrationTaskGuide from './components/ImmigrationTaskGuide';
import PointsCalculator from './components/PointsCalculator';
import ImmigrationTasksJobs from './components/ImmigrationTasksJobs';
import ImmigrationTasksForeigners from './components/ImmigrationTasksForeigners';
import TaskTransferList from './components/TaskTransferList';
import ConfirmModal from './components/ConfirmModal';
import Toast from './components/Toast';
import NotificationSettings from './components/NotificationSettings';
import { playNamuNotificationSound, playNamuMessageSound } from './utils/sound';

type NavItem = 'dashboard' | 'customers' | 'customer-list' | 'consultation-log' | 'tasks' | 'task-list' | 'task-processing-log' | 'task-transfer' | 'immigration-tasks' | 'immigration-tasks-requirements' | 'immigration-tasks-points-calculator' | 'immigration-tasks-jobs-category' | 'immigration-tasks-jobs' | 'immigration-tasks-foreigners' | 'task-guide' | 'guide-visa' | 'guide-permit' | 'guide-corp' | 'guide-land' | 'guide-etc' | 'sns' | 'messenger' | 'settings' | 'admin-settings' | 'admin-settings-ocr' | 'notification-settings';

const isItemActive = (item: any, currentNav: string): boolean => {
  if (item.id === currentNav) return true;
  if (item.subItems && Array.isArray(item.subItems)) {
    return item.subItems.some((sub: any) => isItemActive(sub, currentNav));
  }
  return false;
};

const getNavBreadcrumbs = (items: any[], currentNav: string): string[] => {
  for (const item of items) {
    if (item.id === currentNav) {
      return [item.label];
    }
    if (item.subItems && Array.isArray(item.subItems)) {
      const subPath = getNavBreadcrumbs(item.subItems, currentNav);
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
  const [companyName, setCompanyName] = useState('백야(BAEKYA)');
  
  const [loading, setLoading] = useState(true);
  const [activeNav, setActiveNav] = useState<NavItem>('dashboard');
  const [isPromotionOpen, setIsPromotionOpen] = useState(false);
  const [isTasksOpen, setIsTasksOpen] = useState(false);
  const [isTaskGuideOpen, setIsTaskGuideOpen] = useState(false);
  const [isImmigrationTasksOpen, setIsImmigrationTasksOpen] = useState(false);
  const [isJobsCategoryOpen, setIsJobsCategoryOpen] = useState(false);
  const [isCustomersOpen, setIsCustomersOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isProfileSettingsOpen, setIsProfileSettingsOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [taskToOpen, setTaskToOpen] = useState<string | null>(null);
  const [logTaskIdToOpen, setLogTaskIdToOpen] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const [loginTab, setLoginTab] = useState<'google' | 'email'>('google');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  useEffect(() => {
    let profileUnsubscribe: (() => void) | null = null;

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      
      // Clean up previous profile listener
      if (profileUnsubscribe) {
        profileUnsubscribe();
        profileUnsubscribe = null;
      }

      if (firebaseUser) {
        // Real-time listener for user profile
        profileUnsubscribe = onSnapshot(doc(db, 'users', firebaseUser.uid), async (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as UserProfile;
            if (data.approved === false || data.status === 'disabled') {
              await signOut(auth);
              setUser(null);
              setProfile(null);
              setLoading(false);
              setToast({ message: '⏳ 승인 대기 중: 관리자의 승인이 필요한 계정입니다.', type: 'error' });
              return;
            }
            setProfile(data);
            if (data.theme) {
              setTheme(data.theme);
            }
            setLoading(false);
          } else {
            // Check pre-registration by email or super admin
            const userEmail = (firebaseUser.email || '').toLowerCase().trim();
            const isSuper = userEmail === 'sangyeon.kor@gmail.com' || userEmail === 'mp.sangyeon@gmail.com';

            if (isSuper) {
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
                permissions: { customers: 'write', tasks: 'write', sns: 'write' }
              });
              return;
            }

            const q = query(collection(db, 'users'), where('email', '==', userEmail));
            const emailSnap = await getDocs(q);

            if (!emailSnap.empty) {
              const existingDoc = emailSnap.docs[0];
              const existingData = existingDoc.data() as UserProfile;
              if (existingData.approved === false || existingData.status === 'disabled') {
                await signOut(auth);
                setUser(null);
                setProfile(null);
                setLoading(false);
                setToast({ message: '⏳ 승인 대기 중: 관리자의 승인이 필요한 계정입니다.', type: 'error' });
                return;
              }
              await setDoc(doc(db, 'users', firebaseUser.uid), {
                ...existingData,
                uid: firebaseUser.uid,
                email: firebaseUser.email,
                displayName: existingData.displayName || firebaseUser.displayName || '직원',
                photoURL: firebaseUser.photoURL || existingData.photoURL || '',
                status: 'approved',
                approved: true
              });
              if (existingDoc.id !== firebaseUser.uid) {
                await deleteDoc(doc(db, 'users', existingDoc.id));
              }
              return;
            }

            // Not registered by Admin
            await signOut(auth);
            setUser(null);
            setProfile(null);
            setLoading(false);
            setToast({ message: '🛑 접근 권한 거부: 관리자 설정에 등록되지 않은 이메일(아이디)입니다. 관리자에게 직원 등록을 요청하세요.', type: 'error' });
          }
        }, (error) => {
          console.error('Profile listener error:', error);
          setLoading(false);
          setToast({ message: '프로필 정보를 불러오는 중 오류가 발생했습니다.', type: 'error' });
        });
      } else {
        setProfile(null);
        setLoading(false);
        setActiveNav('dashboard');
        setIsTasksOpen(false);
        setIsCustomersOpen(false);
        setIsSettingsOpen(false);
        setIsPromotionOpen(false);
        setIsTaskGuideOpen(false);
        setIsProfileSettingsOpen(false);
        setIsNotificationsOpen(false);
        setTaskToOpen(null);
        setLogTaskIdToOpen(null);
        setSelectedCustomerId(null);
      }
    });

    return () => {
      unsubscribe();
      if (profileUnsubscribe) profileUnsubscribe();
    };
  }, []);

  const playNotificationSound = () => {
    if (profile?.taskNotificationSound === false) return;
    const vol = profile?.taskNotificationVolume !== undefined ? profile.taskNotificationVolume : 80;
    playNamuNotificationSound(vol);
  };

  const playMessengerSound = () => {
    if (profile?.messageNotificationSound === false) return;
    const vol = profile?.messageNotificationVolume !== undefined ? profile.messageNotificationVolume : 80;
    playNamuMessageSound(vol);
  };

  useEffect(() => {
    if (user) {
      const q = query(
        collection(db, 'notifications'),
        where('userId', '==', user.uid),
        orderBy('createdAt', 'desc'),
        limit(20)
      );
      const unsubscribe = onSnapshot(q, (snap) => {
        const newNotifications = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Notification));
        
        // Play sound if new unread notification arrives
        if (newNotifications.length > notifications.length && newNotifications.some(n => !n.isRead && !notifications.find(old => old.id === n.id))) {
          playNotificationSound();
        }
        
        setNotifications(newNotifications);
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      });
      return () => unsubscribe();
    }
  }, [user, notifications.length]);

  // Messenger sound listener
  useEffect(() => {
    if (user) {
      const q = query(
        collection(db, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(1)
      );
      const unsubscribe = onSnapshot(q, (snap) => {
        if (!snap.empty) {
          const msg = snap.docs[0].data() as Message;
          if (msg.senderId !== user.uid && (msg.recipientId === 'all' || msg.recipientId === user.uid)) {
            // Only play if it's a new message (within last 5 seconds to avoid playing on initial load)
            const msgTime = new Date(msg.createdAt).getTime();
            const now = new Date().getTime();
            if (now - msgTime < 5000) {
              playMessengerSound();
            }
          }
        }
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'messages');
      });
      return () => unsubscribe();
    }
  }, [user]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // Dashboard settings listener
  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(doc(db, 'admin_settings', 'dashboard'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.companyName) {
          setCompanyName(data.companyName);
        } else {
          setCompanyName('백야(BAEKYA)');
        }
      } else {
        setCompanyName('백야(BAEKYA)');
      }
    }, (error) => {
      console.error('Error fetching dashboard settings:', error);
    });
    return () => unsub();
  }, [user]);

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

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingIn) return;
    if (!emailInput.trim() || !passwordInput.trim()) {
      setToast({ message: '이메일(아이디)과 비밀번호를 입력해 주세요.', type: 'error' });
      return;
    }
    setIsLoggingIn(true);
    const targetEmail = emailInput.trim().toLowerCase();
    try {
      const isSuper = targetEmail === 'sangyeon.kor@gmail.com' || targetEmail === 'mp.sangyeon@gmail.com';
      const q = query(collection(db, 'users'), where('email', '==', targetEmail));
      const userSnap = await getDocs(q);

      if (userSnap.empty && !isSuper) {
        setToast({ message: '🛑 접근 권한 거부: 관리자 설정에 등록되지 않은 이메일(아이디)입니다. 관리자에게 직원 등록을 요청하세요.', type: 'error' });
        setIsLoggingIn(false);
        return;
      }

      if (!userSnap.empty) {
        const uData = userSnap.docs[0].data();
        if (uData.approved === false || uData.status === 'disabled') {
          setToast({ message: '⏳ 승인 대기 중: 관리자의 승인이 필요한 계정입니다.', type: 'error' });
          setIsLoggingIn(false);
          return;
        }
      }

      try {
        await signInWithEmailAndPassword(auth, targetEmail, passwordInput);
      } catch (authErr: any) {
        if (authErr.code === 'auth/user-not-found' || authErr.code === 'auth/invalid-credential') {
          try {
            await createUserWithEmailAndPassword(auth, targetEmail, passwordInput);
          } catch (createErr: any) {
            if (createErr.code === 'auth/email-already-in-use') {
              setToast({ message: '비밀번호가 올바르지 않습니다. 다시 확인해 주세요.', type: 'error' });
            } else {
              setToast({ message: `로그인 실패: ${createErr.message}`, type: 'error' });
            }
          }
        } else if (authErr.code === 'auth/wrong-password') {
          setToast({ message: '비밀번호가 올바르지 않습니다. 다시 확인해 주세요.', type: 'error' });
        } else {
          setToast({ message: `로그인 실패: ${authErr.message}`, type: 'error' });
        }
      }
    } catch (err: any) {
      console.error('Email login error:', err);
      setToast({ message: `로그인 실패: ${err.message}`, type: 'error' });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogin = async () => {
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, googleProvider);
      
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        localStorage.setItem('googleAccessToken', credential.accessToken);
        localStorage.setItem('googleTokenTimestamp', Date.now().toString());
      }
      
      const firebaseUser = result.user;
      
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
          await signOut(auth);
          setToast({ message: '🛑 접근 권한 거부: 관리자 설정에 등록되지 않은 이메일(아이디)입니다.', type: 'error' });
          setIsLoggingIn(false);
          return;
        } else {
          const existingDoc = emailSnap.docs[0];
          const existingData = existingDoc.data();
          if (existingData.approved === false || existingData.status === 'disabled') {
            await signOut(auth);
            setToast({ message: '⏳ 승인 대기 중: 관리자의 승인이 필요합니다.', type: 'error' });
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

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setLogoutConfirm(false);
      setActiveNav('dashboard');
      setIsTasksOpen(false);
      setIsCustomersOpen(false);
      setIsSettingsOpen(false);
      setIsPromotionOpen(false);
      setIsTaskGuideOpen(false);
      setIsProfileSettingsOpen(false);
      setIsNotificationsOpen(false);
      setTaskToOpen(null);
      setLogTaskIdToOpen(null);
      setSelectedCustomerId(null);
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  if (loading || (user && !profile)) {
    return (
      <div className="flex items-center justify-center h-screen bg-neutral-50 dark:bg-neutral-950">
        <motion.div 
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
          className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full"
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
          className="max-w-md w-full text-center space-y-6"
        >
          <div className="space-y-3">
            <h1 className="text-4xl font-extrabold tracking-tight flex items-center justify-center gap-3">
              NAMU
              <Leaf className="w-9 h-9 text-emerald-500" />
            </h1>
            <p className="text-sm font-medium text-neutral-400">등록 회원 전용 통합 업무 시스템</p>
          </div>

          <div className="bg-neutral-800 p-6 rounded-3xl border border-neutral-700 shadow-2xl space-y-5 text-left">
            <div className="flex border-b border-neutral-700 pb-3 gap-2">
              <button
                type="button"
                onClick={() => setLoginTab('google')}
                className={cn(
                  "flex-1 py-2 rounded-xl font-bold text-xs transition-colors text-center",
                  loginTab === 'google' ? "bg-blue-600 text-white" : "bg-neutral-700 text-neutral-300 hover:bg-neutral-600"
                )}
              >
                Google 계정 로그인
              </button>
              <button
                type="button"
                onClick={() => setLoginTab('email')}
                className={cn(
                  "flex-1 py-2 rounded-xl font-bold text-xs transition-colors text-center",
                  loginTab === 'email' ? "bg-blue-600 text-white" : "bg-neutral-700 text-neutral-300 hover:bg-neutral-600"
                )}
              >
                아이디/이메일 로그인
              </button>
            </div>

            {loginTab === 'google' ? (
              <div className="space-y-4 py-2">
                <p className="text-xs text-neutral-400 text-center">
                  관리자에 의해 사전 등록된 Google 계정으로 1초 만에 안전하게 접속합니다.
                </p>
                <button 
                  onClick={handleLogin}
                  disabled={isLoggingIn}
                  className="w-full flex items-center justify-center gap-3 bg-white text-black font-semibold py-3 px-6 rounded-xl hover:bg-neutral-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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
            ) : (
              <form onSubmit={handleEmailLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-neutral-400 mb-1 flex items-center gap-1.5">
                    <Mail size={14} /> 이메일 (등록된 아이디)
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="example@gmail.com"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    className="w-full p-3 bg-neutral-900 border border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-400 mb-1 flex items-center gap-1.5">
                    <Lock size={14} /> 비밀번호
                  </label>
                  <input
                    type="password"
                    required
                    placeholder="••••••••"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    className="w-full p-3 bg-neutral-900 border border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-sm text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-6 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isLoggingIn ? (
                    <motion.div 
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
                      className="w-5 h-5 border-2 border-white border-t-transparent rounded-full"
                    />
                  ) : (
                    '로그인'
                  )}
                </button>
              </form>
            )}

            <div className="pt-3 border-t border-neutral-700/60 flex items-start gap-2.5 text-xs text-neutral-400 bg-neutral-900/40 p-3 rounded-xl">
              <Shield size={16} className="text-emerald-400 shrink-0 mt-0.5" />
              <span>
                [관리자 설정]에 등록 및 승인된 아이디만 로그인할 수 있습니다. 어느 디바이스의 웹 주소창에서나 URL을 검색해 접속할 수 있습니다.
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  const defaultMenus = {
    'dashboard': true,
    'tasks': true,
    'task-list': true,
    'task-processing-log': true,
    'task-transfer': true,
    'immigration-tasks': true,
    'task-guide': true,
    'customers': true,
    'customer-list': true,
    'consultation-log': true,
    'promotion': true,
    'sns': true,
    'settings': true,
    'adminSettings': profile?.role === 'admin',
    'notification-settings': true,
  };

  const menuPermissions = profile?.permissions?.menus || {};

  const hasMenu = (key: keyof typeof defaultMenus) => {
    return menuPermissions[key] ?? defaultMenus[key] ?? false;
  };

  const navItems = [
    ...(hasMenu('dashboard') ? [{ id: 'dashboard', label: companyName, icon: LayoutDashboard }] : []),
    ...(hasMenu('tasks') ? [{ 
      id: 'tasks', 
      label: '업무관리', 
      icon: Briefcase,
      subItems: [
        ...(hasMenu('task-list') ? [{ id: 'task-list', label: '업무목록', icon: Briefcase }] : []),
        ...(hasMenu('task-processing-log') ? [{ id: 'task-processing-log', label: '업무처리부', icon: FileText }] : []),
        ...(hasMenu('task-transfer') ? [{ id: 'task-transfer', label: '업무이관', icon: ArrowRightLeft }] : []),
        ...(hasMenu('task-guide') ? [{ id: 'task-guide', label: '업무톡톡', icon: Info }] : []),
        ...(hasMenu('immigration-tasks') ? [{ 
          id: 'immigration-tasks', 
          label: '출입국 업무', 
          icon: Globe,
          subItems: [
            { id: 'immigration-tasks-requirements', label: '요건 및 제출서류', icon: FileText },
            { id: 'immigration-tasks-points-calculator', label: '점수제 계산기', icon: Calculator },
            { 
              id: 'immigration-tasks-jobs-category', 
              label: '구인구직', 
              icon: UserPlus,
              subItems: [
                { id: 'immigration-tasks-jobs', label: '채용정보', icon: Briefcase },
                { id: 'immigration-tasks-foreigners', label: '구직 외국인', icon: Users }
              ]
            }
          ]
        }] : [])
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
    ...(hasMenu('settings') ? [{ 
      id: 'settings', 
      label: '설정', 
      icon: Settings,
      subItems: [
        ...(hasMenu('adminSettings') && profile?.role === 'admin' ? [
          { id: 'admin-settings', label: '관리자 설정', icon: Shield }
        ] : []),
        ...(hasMenu('notification-settings') ? [
          { id: 'notification-settings', label: '알림 설정', icon: Bell }
        ] : [])
      ]
    }] : [])
  ];

  return (
    <div className={cn("flex h-screen overflow-hidden bg-neutral-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 font-sans transition-colors duration-300")}>
      {/* Sidebar */}
      <motion.aside 
        initial={false}
        animate={{ width: isSidebarOpen ? 280 : 80 }}
        className="bg-white dark:bg-neutral-900 border-r border-neutral-200 dark:border-neutral-800 flex flex-col z-50 h-full"
      >
        <div className={cn("p-6 flex items-center justify-between shrink-0 transition-all duration-300", !isSidebarOpen && "px-0 justify-center h-20")}>
          {isSidebarOpen && (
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
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className={cn(
              "w-10 h-10 flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-all dark:text-neutral-400 cursor-pointer",
              !isSidebarOpen && "mt-2"
            )}
          >
            {isSidebarOpen ? <X size={22} /> : <Menu size={24} />}
          </button>
        </div>

        <nav className="flex-1 px-4 space-y-2 overflow-y-visible flex flex-col">
          <div className="flex-1 space-y-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const hasSubItems = !!item.subItems;
              const isActive = isItemActive(item, activeNav);
              
              const isOpen = item.id === 'promotion' ? isPromotionOpen : 
                             item.id === 'tasks' ? isTasksOpen : 
                             item.id === 'customers' ? isCustomersOpen :
                             item.id === 'settings' ? isSettingsOpen : false;

              const toggleOpen = () => {
                if (item.id === 'promotion') setIsPromotionOpen(!isPromotionOpen);
                if (item.id === 'tasks') setIsTasksOpen(!isTasksOpen);
                if (item.id === 'customers') setIsCustomersOpen(!isCustomersOpen);
                if (item.id === 'settings') setIsSettingsOpen(!isSettingsOpen);
              };
              
              if (hasSubItems) {
                return (
                  <div key={item.id} className="space-y-1">
                    <button
                      onClick={() => {
                        toggleOpen();
                        if (!isSidebarOpen) setIsSidebarOpen(true);
                        if (!isOpen && !isActive && item.subItems) {
                          setActiveNav(item.subItems[0].id as NavItem);
                        }
                      }}
                      className={cn(
                        "w-full flex items-center gap-4 p-3 rounded-xl transition-all group cursor-pointer",
                        isActive 
                          ? "bg-blue-50 dark:bg-blue-900/20 text-neutral-900 dark:text-neutral-50 font-semibold" 
                          : "text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100"
                      )}
                    >
                      <Icon size={22} className={cn(isActive ? "text-blue-600 dark:text-blue-400" : "text-neutral-400 dark:text-neutral-500 group-hover:text-neutral-900 dark:group-hover:text-neutral-100")} />
                      {isSidebarOpen && (
                        <>
                          <span className="truncate flex-1 text-left">{item.label}</span>
                          <ChevronDown size={16} className={cn("transition-transform", isOpen && "rotate-180")} />
                        </>
                      )}
                    </button>
                    
                    <AnimatePresence>
                      {isOpen && isSidebarOpen && (
                        <motion.div 
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
                          exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                          className="pl-10 space-y-1"
                        >
                          {item.subItems?.map(sub => (
                            <div key={sub.id} className={cn("space-y-1", sub.id === 'immigration-tasks' && "relative")}>
                              <button
                                onClick={() => {
                                  if ('subItems' in sub && sub.subItems) {
                                    // Toggle nested sub-items
                                    if (sub.id === 'task-guide') setIsTaskGuideOpen(!isTaskGuideOpen);
                                    if (sub.id === 'immigration-tasks') setIsImmigrationTasksOpen(!isImmigrationTasksOpen);
                                  } else {
                                    setActiveNav(sub.id as NavItem);
                                  }
                                }}
                                className={cn(
                                  "w-full flex items-center gap-3 p-2 rounded-lg transition-all text-sm group cursor-pointer",
                                  isItemActive(sub, activeNav)
                                    ? "text-neutral-900 dark:text-neutral-50 font-bold" 
                                    : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
                                )}
                              >
                                <sub.icon size={16} className={cn(
                                  isItemActive(sub, activeNav)
                                    ? "text-blue-600 dark:text-blue-400" : ""
                                )} />
                                <span className="flex-1 text-left">{sub.label}</span>
                                {'subItems' in sub && sub.subItems && (
                                  sub.id === 'immigration-tasks' ? (
                                    <ChevronRight size={14} className={cn("transition-all opacity-0 group-hover:opacity-100", isImmigrationTasksOpen && "opacity-100")} />
                                  ) : (
                                    <ChevronDown size={14} className={cn("transition-transform", (sub.id === 'task-guide' ? isTaskGuideOpen : isImmigrationTasksOpen) && "rotate-180")} />
                                  )
                                )}
                              </button>
                              
                              {sub.id === 'immigration-tasks' && isImmigrationTasksOpen && (
                                <div className="fixed inset-0 z-50" onClick={(e) => { e.stopPropagation(); setIsImmigrationTasksOpen(false); }} />
                              )}

                              <AnimatePresence>
                                {'subItems' in sub && sub.subItems && ((sub.id === 'task-guide' && isTaskGuideOpen) || (sub.id === 'immigration-tasks' && isImmigrationTasksOpen)) && (
                                  <motion.div
                                    initial={sub.id === 'immigration-tasks' ? { opacity: 0, x: -10 } : { height: 0, opacity: 0 }}
                                    animate={sub.id === 'immigration-tasks' ? { opacity: 1, x: 0 } : { height: 'auto', opacity: 1 }}
                                    exit={sub.id === 'immigration-tasks' ? { opacity: 0, x: -10 } : { height: 0, opacity: 0 }}
                                    className={cn(
                                      sub.id === 'immigration-tasks'
                                        ? "absolute left-full top-0 ml-2 w-56 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-lg p-2 z-[60]"
                                        : "overflow-hidden pl-6 space-y-1"
                                    )}
                                  >
                                    {(sub.subItems as any[]).map(nested => {
                                      if (nested.isDivider) {
                                        return <div key={nested.id} className="h-px bg-neutral-200 dark:bg-neutral-800 my-2" />;
                                      }

                                      if (nested.subItems && nested.subItems.length > 0) {
                                        const isCatActive = isItemActive(nested, activeNav);
                                        return (
                                          <div key={nested.id} className="space-y-1 my-1">
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setIsJobsCategoryOpen(!isJobsCategoryOpen);
                                              }}
                                              className={cn(
                                                "w-full flex items-center justify-between p-1.5 px-2 rounded-lg transition-all text-sm cursor-pointer",
                                                isJobsCategoryOpen ? "font-bold" : "font-normal",
                                                isCatActive 
                                                  ? "text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-900/20" 
                                                  : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                              )}
                                            >
                                              <div className="flex items-center gap-2">
                                                <nested.icon size={16} className={cn(isCatActive ? "text-blue-600 dark:text-blue-400" : "text-neutral-500")} />
                                                <span>{nested.label}</span>
                                              </div>
                                              <ChevronDown size={14} className={cn("transition-transform duration-200", isJobsCategoryOpen && "rotate-180")} />
                                            </button>

                                            <AnimatePresence>
                                              {isJobsCategoryOpen && (
                                                <motion.div
                                                  initial={{ height: 0, opacity: 0 }}
                                                  animate={{ height: "auto", opacity: 1 }}
                                                  exit={{ height: 0, opacity: 0 }}
                                                  className="overflow-hidden pl-3 space-y-1"
                                                >
                                                  {nested.subItems.map((child: any) => (
                                                    <button
                                                      key={child.id}
                                                      type="button"
                                                      onClick={() => {
                                                        setActiveNav(child.id as NavItem);
                                                        if (sub.id === 'immigration-tasks') setIsImmigrationTasksOpen(false);
                                                      }}
                                                      className={cn(
                                                        "w-full flex items-center gap-2 p-1.5 rounded-lg transition-all text-sm cursor-pointer",
                                                        activeNav === child.id 
                                                          ? "text-neutral-900 dark:text-neutral-50 font-bold bg-neutral-100 dark:bg-neutral-800" 
                                                          : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                                      )}
                                                    >
                                                      <child.icon size={15} className={cn(
                                                        activeNav === child.id ? "text-blue-600 dark:text-blue-400" : ""
                                                      )} />
                                                      <span>{child.label}</span>
                                                    </button>
                                                  ))}
                                                </motion.div>
                                              )}
                                            </AnimatePresence>
                                          </div>
                                        );
                                      }

                                      return (
                                        <button
                                          key={nested.id}
                                          onClick={() => {
                                            setActiveNav(nested.id as NavItem);
                                            if (sub.id === 'immigration-tasks') setIsImmigrationTasksOpen(false);
                                          }}
                                          className={cn(
                                            "w-full flex items-center gap-2 p-1.5 rounded-lg transition-all text-sm cursor-pointer",
                                            activeNav === nested.id 
                                              ? "text-neutral-900 dark:text-neutral-50 font-bold bg-neutral-100 dark:bg-neutral-800" 
                                              : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                          )}
                                        >
                                          <nested.icon size={16} className={cn(
                                            activeNav === nested.id ? "text-blue-600 dark:text-blue-400" : ""
                                          )} />
                                          <span>{nested.label}</span>
                                        </button>
                                      );
                                    })}
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  onClick={() => setActiveNav(item.id as NavItem)}
                  className={cn(
                    "w-full flex items-center gap-4 p-3 rounded-xl transition-all group cursor-pointer",
                    isActive 
                      ? "bg-blue-50 dark:bg-blue-900/20 text-neutral-900 dark:text-neutral-50 font-semibold shadow-sm" 
                      : "text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100"
                  )}
                >
                  <Icon size={22} className={cn(isActive ? "text-blue-600 dark:text-blue-400" : "text-neutral-400 dark:text-neutral-500 group-hover:text-neutral-900 dark:group-hover:text-neutral-100")} />
                  {isSidebarOpen && <span className="truncate">{item.label}</span>}
                  {isActive && isSidebarOpen && (
                    <motion.div layoutId="activeNav" className="ml-auto w-1.5 h-1.5 bg-blue-600 dark:bg-blue-400 rounded-full" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-8 pt-4 border-t border-neutral-100 dark:border-neutral-800 pb-4">
            <button 
              onClick={() => setIsProfileSettingsOpen(true)}
              className={cn("w-full flex items-center gap-3 p-2 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-xl transition-all cursor-pointer", !isSidebarOpen && "justify-center")}
            >
              <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 font-bold shrink-0 overflow-hidden">
                {profile?.photoURL ? (
                  <img src={profile.photoURL || undefined} alt={profile.displayName} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  profile?.displayName?.[0] || 'U'
                )}
              </div>
              {isSidebarOpen && (
                <div className="flex-1 min-w-0 text-left">
                  <p className="text-sm font-bold truncate dark:text-white">{profile?.displayName}</p>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    행정사
                  </p>
                </div>
              )}
            </button>
            <button 
              onClick={() => setLogoutConfirm(true)}
              className={cn(
                "w-full mt-2 flex items-center gap-4 p-3 text-neutral-500 dark:text-neutral-400 hover:bg-red-50 dark:hover:bg-red-900/10 hover:text-red-600 dark:hover:text-red-400 rounded-xl transition-all cursor-pointer",
                !isSidebarOpen && "justify-center"
              )}
            >
              <LogOut size={20} />
              {isSidebarOpen && <span className="text-sm">로그아웃</span>}
            </button>
          </div>
        </nav>
      </motion.aside>

      <ConfirmModal
        isOpen={logoutConfirm}
        title="로그아웃"
        message="정말 로그아웃 하시겠습니까?"
        confirmText="로그아웃"
        onConfirm={handleLogout}
        onCancel={() => setLogoutConfirm(false)}
        type="danger"
      />

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto relative bg-neutral-50 dark:bg-neutral-950">
        <header className="sticky top-0 bg-white/80 dark:bg-neutral-900/80 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-8 py-4 flex items-center justify-between z-40">
          {(() => {
            const breadcrumbs = getNavBreadcrumbs(navItems, activeNav);
            const mainTitle = breadcrumbs[0] || '';
            const subPath = breadcrumbs.slice(1).join(' / ');
            return (
              <h2 className="text-xl font-bold dark:text-white">
                {mainTitle}
                {subPath && (
                  <span className="text-neutral-400 dark:text-neutral-500 font-normal ml-2">
                    / {subPath}
                  </span>
                )}
              </h2>
            );
          })()}
          <div className="flex items-center gap-2">
            <button 
              onClick={() => {
                const shareUrl = "https://ais-pre-4aloaqrttmbq2546exmo75-124583848525.asia-northeast1.run.app";
                navigator.clipboard.writeText(shareUrl);
                setToast({ message: "앱 접속 URL이 복사되었습니다! 어느 디바이스의 웹 주소창에서나 이 링크로 접속하세요.", type: "success" });
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-400 dark:hover:bg-blue-900/50 text-xs font-bold transition-all cursor-pointer border border-blue-200/50 dark:border-blue-800/40 mr-1"
              title="어느 디바이스에서나 접속 가능한 웹 주소 복사"
            >
              <Share2 size={14} />
              <span>접속 URL 복사</span>
            </button>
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
                          notifications.map(n => (
                            <div 
                              key={n.id} 
                              className={cn(
                                "p-4 border-b border-neutral-50 dark:border-neutral-800/50 flex gap-3 group relative hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors",
                                !n.isRead && "bg-blue-50/30 dark:bg-blue-900/10"
                              )}
                            >
                              <div 
                                onClick={() => {
                                  markAsRead(n.id);
                                  if (n.taskId) {
                                    setTaskToOpen(n.taskId);
                                    setActiveNav('task-list');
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

        <div className="p-8 max-w-7xl mx-auto">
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
              {activeNav === 'dashboard' && (
                <Dashboard 
                  profile={profile!} 
                  theme={theme} 
                  onTaskClick={(taskId) => {
                    setTaskToOpen(taskId);
                    setActiveNav('task-list');
                  }} 
                  onCustomerClick={(customerId) => {
                    setSelectedCustomerId(customerId);
                    setActiveNav('customer-list');
                  }}
                  onViewAllTasks={() => setActiveNav('task-list')}
                  setActiveNav={(nav) => setActiveNav(nav as any)}
                />
              )}
              {(activeNav === 'customers' || activeNav === 'customer-list') && (
                <CustomerList 
                  profile={profile!} 
                  initialSelectedCustomerId={selectedCustomerId || undefined}
                  onCustomerOpened={() => setSelectedCustomerId(null)}
                  onNavigateToTask={(taskId) => {
                    setTaskToOpen(taskId);
                    setActiveNav('task-list');
                  }}
                />
              )}
              {activeNav === 'consultation-log' && <ConsultationLogList profile={profile!} />}
              {(activeNav === 'tasks' || activeNav === 'task-list') && (
                <TaskList 
                  profile={profile!} 
                  taskToOpen={taskToOpen} 
                  onTaskOpened={() => setTaskToOpen(null)}
                  onNavigateToLogs={(taskId) => {
                    setLogTaskIdToOpen(taskId);
                    setActiveNav('task-processing-log');
                  }}
                />
              )}
              {activeNav === 'task-processing-log' && (
                <TaskProcessingLogList 
                  profile={profile!} 
                  initialTaskId={logTaskIdToOpen}
                  onLogCreated={() => setLogTaskIdToOpen(null)}
                />
              )}
              {activeNav === 'task-transfer' && (
                <TaskTransferList 
                  profile={profile!} 
                  onTaskClick={(taskId) => {
                    setTaskToOpen(taskId);
                    setActiveNav('task-list');
                  }}
                />
              )}
              {(activeNav === 'immigration-tasks' || activeNav === 'immigration-tasks-requirements') && (
                <ImmigrationTaskGuide profile={profile!} />
              )}
              {activeNav === 'immigration-tasks-points-calculator' && (
                <PointsCalculator profile={profile!} />
              )}
              {activeNav === 'immigration-tasks-jobs' && (
                <ImmigrationTasksJobs />
              )}
              {activeNav === 'immigration-tasks-foreigners' && (
                <ImmigrationTasksForeigners />
              )}
              {activeNav === 'task-guide' && <TaskGuide profile={profile!} />}
              {activeNav === 'sns' && <SNSCalendar profile={profile!} />}
              {activeNav === 'admin-settings' && profile && (profile.role === 'admin' ? <AdminSettings profile={profile} /> : <div className="p-12 text-center text-red-500 font-bold">관리자 권한이 필요합니다.</div>)}
              {activeNav === 'admin-settings-ocr' && profile && (profile.role === 'admin' ? <AdminSettings profile={profile} initialTab="ocr" /> : <div className="p-12 text-center text-red-500 font-bold">관리자 권한이 필요합니다.</div>)}
              {activeNav === 'notification-settings' && profile && (
                <NotificationSettings profile={profile} />
              )}
              {activeNav === 'settings' && (profile?.role === 'admin' ? <AdminSettings profile={profile} /> : <NotificationSettings profile={profile!} />)}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <Messenger profile={profile!} />

      <AnimatePresence>
        {isProfileSettingsOpen && (
          <ProfileSettings 
            profile={profile!} 
            onClose={() => setIsProfileSettingsOpen(false)} 
            onLogout={handleLogout}
          />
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
    </div>
  );
}
