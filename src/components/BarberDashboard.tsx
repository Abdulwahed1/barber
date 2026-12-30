import React, { useEffect, useMemo, useState } from 'react';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bell,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  LogOut,
  MessageCircle,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  banCustomerTransaction,
  BookingBusinessError,
  createWalkInBookingTransaction,
  DEFAULT_REMINDERS_CONFIG,
  DEFAULT_SHOP_CONFIG,
  DEVELOPER_CREDIT,
  finishBookingTransaction,
  isAuthorizedBarberUid,
  isDeveloperUid,
  markBookingOutcomeTransaction,
  normalizeShopConfig,
  saveShopBreaks,
  saveShopConfig,
  seedInitialBarberConfig,
  startBookingTransaction,
  unbanCustomerTransaction,
} from '../lib/bookingService';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  findNearestAvailableSlot,
  formatBanDateAr,
  formatDateAr,
  formatMinutes12h,
  formatWhatsApp90,
  getIstanbulDateAfterDays,
  getIstanbulNow,
  isValidPhone,
  normalizePhone,
  normalizeServiceName,
} from '../lib/istanbulTime';
import type {
  BlockedUser,
  Booking,
  BreakItem,
  DaySchedule,
  ServiceItem,
  ShopBreaksDoc,
  ShopConfig,
} from '../types';
import { CustomerRemindersSettings } from './CustomerRemindersSettings';
import { BouncingFootball, RoyalCrownIcon } from './RoyalIcons';

interface BarberDashboardProps {
  authReady: boolean;
  user: User | null;
  onNavigateCustomer: () => void;
}

const WEEKDAY_NAMES = [
  { id: 0, label: 'الأحد' },
  { id: 1, label: 'الإثنين' },
  { id: 2, label: 'الثلاثاء' },
  { id: 3, label: 'الأربعاء' },
  { id: 4, label: 'الخميس' },
  { id: 5, label: 'الجمعة' },
  { id: 6, label: 'السبت' },
];

const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => i * 30);
const WHATSAPP_ALERT_TEXT = 'قرّب دورك، تعال الآن. التأخير أكثر من 5 دقائق يلغي الحجز';

function buildWhatsAppUrl(phone: string): string | null {
  const num90 = formatWhatsApp90(phone);
  if (!num90) return null;
  return `https://wa.me/${num90}?text=${encodeURIComponent(WHATSAPP_ALERT_TEXT)}`;
}

export const BarberDashboard: React.FC<BarberDashboardProps> = ({
  authReady,
  user,
  onNavigateCustomer,
}) => {
  const [authError, setAuthError] = useState<string | null>(null);
  const [unauthorizedUid, setUnauthorizedUid] = useState<string | null>(null);
  const [copiedUid, setCopiedUid] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState<boolean>(false);
  const [checkingAccess, setCheckingAccess] = useState<boolean>(true);

  const [tab, setTab] = useState<'queue' | 'services' | 'hours' | 'breaks' | 'blocked' | 'reminders'>('queue');
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 20000);
    return () => clearInterval(id);
  }, []);
  const nowIstanbul = useMemo(() => getIstanbulNow(new Date(nowTick)), [nowTick]);

  const [selectedDateStr, setSelectedDateStr] = useState<string>(() => getIstanbulNow().dateStr);
  const [shopConfig, setShopConfig] = useState<ShopConfig>(DEFAULT_SHOP_CONFIG);
  const [draftConfig, setDraftConfig] = useState<ShopConfig>(DEFAULT_SHOP_CONFIG);
  const [breaks, setBreaks] = useState<BreakItem[]>([]);
  const [daySchedule, setDaySchedule] = useState<DaySchedule | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [tomorrowBookings, setTomorrowBookings] = useState<Booking[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [blockedSearch, setBlockedSearch] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [actionMessage, setActionMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Separate confirmation modals ("لم يحضر" vs "إلغاء")
  const [noShowTarget, setNoShowTarget] = useState<Booking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);

  // Manual ban form & confirmation state
  const [banName, setBanName] = useState('');
  const [banPhone, setBanPhone] = useState('');
  const [banReason, setBanReason] = useState('');
  const [banDays, setBanDays] = useState<1 | 3 | 7 | 30>(7);
  const [banDeviceId, setBanDeviceId] = useState('');
  const [banCustomerUid, setBanCustomerUid] = useState('');
  const [confirmBanPending, setConfirmBanPending] = useState<{
    name: string;
    phone: string;
    reason: string;
    days: 1 | 3 | 7 | 30;
    deviceId: string;
    customerUid: string;
    untilStr: string;
  } | null>(null);

  // Walk-in modal
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInServiceId, setWalkInServiceId] = useState('hair');
  const [walkInScrub, setWalkInScrub] = useState(false);

  // Add Service form state
  const [addServiceOpen, setAddServiceOpen] = useState(false);
  const [newSvcName, setNewSvcName] = useState('');
  const [newSvcPrice, setNewSvcPrice] = useState('400');
  const [newSvcDuration, setNewSvcDuration] = useState('30');
  const [newSvcAllowsScrub, setNewSvcAllowsScrub] = useState(false);

  // Edit Service state
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [editSvcName, setEditSvcName] = useState('');
  const [editSvcPrice, setEditSvcPrice] = useState('');
  const [editSvcDuration, setEditSvcDuration] = useState('');
  const [editSvcAllowsScrub, setEditSvcAllowsScrub] = useState(false);

  // Break form
  const [breakTitle, setBreakTitle] = useState('');
  const [breakType, setBreakType] = useState<'daily' | 'date' | 'sudden'>('daily');
  const [breakDateStr, setBreakDateStr] = useState(() => getIstanbulNow().dateStr);
  const [breakStartMin, setBreakStartMin] = useState(780);
  const [breakEndMin, setBreakEndMin] = useState(840);

  // Closed date input
  const [newClosedDate, setNewClosedDate] = useState('');

  // Verify barber UID authorization (strictly authorized UID allowlist; auto sign-out otherwise)
  useEffect(() => {
    if (!authReady) return;
    if (!user || user.isAnonymous) {
      setIsAuthorized(false);
      setCheckingAccess(false);
      return;
    }

    if (!isAuthorizedBarberUid(user.uid)) {
      const currentUid = auth.currentUser?.uid || user.uid;
      setUnauthorizedUid(currentUid);
      setCopiedUid(false);
      setIsAuthorized(false);
      setCheckingAccess(false);
      setAuthError('غير مصرح لهذا الحساب بالدخول إلى لوحة الإدارة.');
      signOut(auth).catch(() => {});
      return;
    }

    let cancelled = false;
    setCheckingAccess(true);

    const verifyAndSeed = async () => {
      try {
        await seedInitialBarberConfig();
        if (!cancelled) {
          setIsAuthorized(true);
          setAuthError(null);
          setUnauthorizedUid(null);
        }
      } catch (err) {
        if (!cancelled) {
          const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
          const code = ((err as { code?: string })?.code || '').toLowerCase();
          const isPermissionDenied =
            code.includes('permission-denied') ||
            msg.includes('permission-denied') ||
            msg.includes('missing or insufficient permissions');
          if (isPermissionDenied) {
            const currentUid = auth.currentUser?.uid || user.uid;
            setUnauthorizedUid(currentUid);
            setCopiedUid(false);
            setIsAuthorized(false);
            setAuthError('غير مصرح');
            signOut(auth).catch(() => {});
          } else {
            setIsAuthorized(false);
            setAuthError('تعذر الاتصال بقاعدة البيانات. تأكد من الإنترنت وأعد المحاولة.');
          }
        }
      } finally {
        if (!cancelled) setCheckingAccess(false);
      }
    };

    verifyAndSeed();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Subscribe to shop config & breaks
  useEffect(() => {
    if (!authReady || !user || !isAuthorized) return;

    const unsubConfig = onSnapshot(
      doc(db, 'shop_config', 'settings'),
      (snap) => {
        if (snap.exists()) {
          const data = normalizeShopConfig(snap.data() as Partial<ShopConfig>);
          setShopConfig(data);
          setDraftConfig(data);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'shop_config/settings')
    );

    const unsubBreaks = onSnapshot(
      doc(db, 'shop_config', 'breaks'),
      (snap) => {
        if (snap.exists()) {
          setBreaks((snap.data() as ShopBreaksDoc).items || []);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'shop_config/breaks')
    );

    const qBlocked = query(collection(db, 'blocked_users'), limit(200));
    const unsubBlocked = onSnapshot(
      qBlocked,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as BlockedUser))
          .sort((a, b) => (b.blockedUntilMs || 0) - (a.blockedUntilMs || 0));
        setBlockedUsers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'blocked_users')
    );

    return () => {
      unsubConfig();
      unsubBreaks();
      unsubBlocked();
    };
  }, [authReady, user, isAuthorized]);

  // Subscribe to selected date bookings & schedule
  useEffect(() => {
    if (!authReady || !user || !isAuthorized) return;

    const unsubDay = onSnapshot(
      doc(db, 'day_schedules', selectedDateStr),
      (snap) => setDaySchedule(snap.exists() ? (snap.data() as DaySchedule) : null),
      (err) => handleFirestoreError(err, OperationType.GET, `day_schedules/${selectedDateStr}`)
    );

    const qBookings = query(
      collection(db, 'bookings'),
      where('dateStr', '==', selectedDateStr),
      limit(150)
    );
    const unsubBookings = onSnapshot(
      qBookings,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Booking))
          .sort((a, b) => a.startMin - b.startMin || a.queueNumber - b.queueNumber);
        setBookings(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'bookings')
    );

    const qTomorrow = query(
      collection(db, 'bookings'),
      where('dateStr', '==', nowIstanbul.tomorrowStr),
      limit(150)
    );
    const unsubTomorrow = onSnapshot(
      qTomorrow,
      (snap) => {
        setTomorrowBookings(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Booking)));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'bookings')
    );

    return () => {
      unsubDay();
      unsubBookings();
      unsubTomorrow();
    };
  }, [authReady, user, isAuthorized, selectedDateStr, nowIstanbul.tomorrowStr]);

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setUnauthorizedUid(null);
    setCopiedUid(false);
    setResetMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setAuthError('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }

    setSigningIn(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      if (!isAuthorizedBarberUid(cred.user.uid)) {
        const currentUid = auth.currentUser?.uid || cred.user.uid;
        setUnauthorizedUid(currentUid);
        await signOut(auth);
        setAuthError('غير مصرح لهذا الحساب بالدخول إلى لوحة الإدارة.');
        return;
      }
      setPassword('');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      } else if (code === 'auth/invalid-email') {
        setAuthError('صيغة البريد الإلكتروني غير صحيحة.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('تمت محاولة الدخول عدة مرات. انتظر قليلاً ثم حاول مرة أخرى.');
      } else if (code === 'auth/user-disabled') {
        setAuthError('هذا الحساب معطّل.');
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError('تسجيل الدخول بالبريد وكلمة المرور غير مفعّل في Firebase Console.');
      } else {
        setAuthError('تعذر تسجيل الدخول. تأكد من البيانات وحاول مرة أخرى.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleForgotPassword = async () => {
    setAuthError(null);
    setResetMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setAuthError('أدخل بريدك الإلكتروني أولاً ثم اضغط نسيت كلمة المرور.');
      return;
    }

    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setResetMessage('تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/invalid-email') {
        setAuthError('صيغة البريد الإلكتروني غير صحيحة.');
      } else if (code === 'auth/user-not-found') {
        setAuthError('لا يوجد حساب مسجل بهذا البريد الإلكتروني.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('تم إرسال طلبات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.');
      } else {
        setAuthError('تعذر إرسال رابط إعادة تعيين كلمة المرور.');
      }
    } finally {
      setSendingReset(false);
    }
  };

  const handleCopyUid = async () => {
    if (!unauthorizedUid) return;
    try {
      await navigator.clipboard.writeText(unauthorizedUid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      setCopiedUid(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setIsAuthorized(false);
  };

  const inProgressBooking = useMemo(
    () => bookings.find((b) => b.status === 'in_progress') || null,
    [bookings]
  );

  const waitingBookings = useMemo(
    () => bookings.filter((b) => b.status === 'waiting'),
    [bookings]
  );

  const nextWaitingBooking = waitingBookings[0] || null;

  // Customer who has exactly 1 customer ahead of them right now
  const oneAheadCustomer = useMemo(() => {
    if (inProgressBooking) {
      return waitingBookings[0] || null;
    }
    return waitingBookings[1] || null;
  }, [inProgressBooking, waitingBookings]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return bookings;
    const normQ = normalizePhone(q);
    return bookings.filter((b) => {
      const matchCode = b.code4.includes(q);
      const matchPhone = b.phone.includes(q) || (normQ.length >= 3 && b.phone.includes(normQ));
      const matchName = b.name.includes(q);
      return matchCode || matchPhone || matchName;
    });
  }, [bookings, searchQuery]);

  const walkInNearestMin = useMemo(() => {
    const activeServices = shopConfig.services.filter((s) => s.active);
    const srv = activeServices.find((s) => s.id === walkInServiceId) || activeServices[0];
    if (!srv) return null;
    const scrubAdd = walkInScrub && srv.allowsScrub && !shopConfig.eidMode ? 15 : 0;
    return findNearestAvailableSlot({
      dateStr: selectedDateStr,
      durationMin: srv.durationMin + scrubAdd,
      shopConfig,
      breaks,
      daySchedule,
      nowIstanbul,
    });
  }, [shopConfig, walkInServiceId, walkInScrub, selectedDateStr, breaks, daySchedule, nowIstanbul]);

  // Break conflict detector against active bookings
  const breakConflicts = useMemo(() => {
    const pool = [...bookings, ...tomorrowBookings].filter(
      (b) => b.status === 'waiting' || b.status === 'in_progress'
    );
    const seen = new Set<string>();
    const uniquePool = pool.filter((b) => {
      if (seen.has(b.id)) return false;
      seen.add(b.id);
      return true;
    });

    const targetDate = breakType === 'sudden' ? nowIstanbul.dateStr : breakDateStr;
    return uniquePool.filter((b) => {
      if (breakType !== 'daily' && b.dateStr !== targetDate) return false;
      return b.startMin < breakEndMin && b.endMin > breakStartMin;
    });
  }, [bookings, tomorrowBookings, breakType, breakDateStr, breakStartMin, breakEndMin, nowIstanbul.dateStr]);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setActionMessage({ type, text });
    setTimeout(() => setActionMessage(null), 5000);
  };

  const handlePrimaryQueueAction = async () => {
    setBusyAction(true);
    try {
      if (inProgressBooking) {
        await finishBookingTransaction(inProgressBooking);
        showToast('ok', `تم إنهاء دور ${inProgressBooking.name} بنجاح.`);
      } else if (nextWaitingBooking) {
        await startBookingTransaction(nextWaitingBooking, null);
        showToast('ok', `بدأ دور ${nextWaitingBooking.name} (#${nextWaitingBooking.queueNumber}).`);
      }
    } catch (err) {
      showToast('err', err instanceof BookingBusinessError ? err.message : 'تعذر تنفيذ العملية.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartSpecific = async (booking: Booking) => {
    setBusyAction(true);
    try {
      await startBookingTransaction(booking, inProgressBooking);
      showToast('ok', `بدأ دور ${booking.name}.`);
    } catch (err) {
      showToast('err', err instanceof BookingBusinessError ? err.message : 'تعذر بدء الحجز.');
    } finally {
      setBusyAction(false);
    }
  };

  const filteredBlockedUsers = useMemo(() => {
    const q = blockedSearch.trim();
    if (!q) return blockedUsers;
    const normQ = normalizePhone(q);
    return blockedUsers.filter(
      (u) =>
        u.phone.includes(q) ||
        (normQ.length >= 2 && u.phone.includes(normQ)) ||
        u.name.includes(q)
    );
  }, [blockedUsers, blockedSearch]);

  const handleConfirmNoShow = async () => {
    if (!noShowTarget) return;
    setBusyAction(true);
    try {
      const res = await markBookingOutcomeTransaction(noShowTarget, 'no_show');
      if (res.bannedUntilStr) {
        showToast(
          'ok',
          `تم تسجيل الغياب الثاني لـ ${noShowTarget.name} وحظره تلقائياً لمدة أسبوع حتى ${res.bannedUntilStr}.`
        );
      } else {
        showToast(
          'ok',
          `تم تسجيل الغياب الأول (إنذار) لـ ${noShowTarget.name}. الغياب الثاني سيحظره تلقائياً لمدة أسبوع.`
        );
      }
      setNoShowTarget(null);
    } catch (err) {
      showToast('err', err instanceof BookingBusinessError ? err.message : 'تعذر تسجيل عدم الحضور.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmCancelBooking = async () => {
    if (!cancelTarget) return;
    setBusyAction(true);
    try {
      await markBookingOutcomeTransaction(cancelTarget, 'cancelled');
      showToast('ok', `تم إلغاء حجز ${cancelTarget.name}.`);
      setCancelTarget(null);
    } catch (err) {
      showToast('err', err instanceof BookingBusinessError ? err.message : 'تعذر إلغاء الحجز.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleOpenManualBanConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidPhone(banPhone)) {
      showToast('err', 'يرجى إدخال رقم هاتف صحيح للحظر.');
      return;
    }
    const { dateStr: untilStr } = getIstanbulDateAfterDays(banDays);
    setConfirmBanPending({
      name: banName.trim() || 'زبون محظور',
      phone: normalizePhone(banPhone),
      reason: banReason.trim() || 'حظر من الإدارة',
      days: banDays,
      deviceId: banDeviceId,
      customerUid: banCustomerUid,
      untilStr,
    });
  };

  const handleExecuteManualBan = async () => {
    if (!confirmBanPending) return;
    setBusyAction(true);
    try {
      const res = await banCustomerTransaction(confirmBanPending);
      showToast('ok', `تم حظر ${res.normalizedPhone} حتى ${res.blockedUntilStr}.`);
      setConfirmBanPending(null);
      setBanName('');
      setBanPhone('');
      setBanReason('');
      setBanDeviceId('');
      setBanCustomerUid('');
    } catch (err) {
      showToast('err', err instanceof BookingBusinessError ? err.message : 'تعذر تنفيذ الحظر.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleUnbanUser = async (blocked: BlockedUser) => {
    setBusyAction(true);
    try {
      await unbanCustomerTransaction(blocked);
      showToast('ok', `تم إلغاء الحظر عن ${blocked.name} (${blocked.phone}).`);
    } catch {
      showToast('err', 'تعذر إلغاء الحظر.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateWalkIn = async () => {
    if (!user) return;
    setBusyAction(true);
    try {
      const created = await createWalkInBookingTransaction({
        barberUid: user.uid,
        name: walkInName,
        phone: walkInPhone,
        serviceId: walkInServiceId,
        hasScrub: walkInScrub,
        dateStr: selectedDateStr,
      });
      setWalkInOpen(false);
      setWalkInName('');
      setWalkInPhone('');
      setWalkInScrub(false);
      showToast(
        'ok',
        `تمت إضافة الزبون الحضوري ${created.name} الساعة ${formatMinutes12h(created.startMin)}.`
      );
    } catch (err) {
      showToast('err', err instanceof BookingBusinessError ? err.message : 'تعذر إضافة الزبون.');
    } finally {
      setBusyAction(false);
    }
  };

  const isDeveloper = isDeveloperUid(user?.uid);

  const handleSaveShopConfig = async (nextConfig: ShopConfig) => {
    if (!nextConfig.shopName.trim() || !nextConfig.barberName.trim() || !nextConfig.address.trim()) {
      showToast('err', 'يرجى تعبئة اسم المحل واسم الحلاق والعنوان.');
      return;
    }
    const safeConfig: ShopConfig = {
      ...nextConfig,
      smsVerificationEnabled: isDeveloper
        ? Boolean(nextConfig.smsVerificationEnabled)
        : Boolean(shopConfig.smsVerificationEnabled),
    };
    setBusyAction(true);
    try {
      await saveShopConfig(safeConfig);
      showToast('ok', 'تم حفظ الإعدادات وتحديثها لحظياً للزبائن.');
    } catch {
      showToast('err', 'تعذر حفظ الإعدادات.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleSmsVerification = async () => {
    if (!isDeveloper) {
      showToast('err', 'تفعيل أو إيقاف تأكيد SMS مخصص للمطور فقط.');
      return;
    }
    const nextEnabled = !Boolean(shopConfig.smsVerificationEnabled);
    setBusyAction(true);
    try {
      await saveShopConfig({
        ...shopConfig,
        smsVerificationEnabled: nextEnabled,
      });
      showToast(
        'ok',
        nextEnabled ? 'تم تفعيل تأكيد SMS للزبائن.' : 'تم إيقاف تأكيد SMS للزبائن.'
      );
    } catch {
      showToast('err', 'تعذر تحديث إعداد تأكيد SMS.');
    } finally {
      setBusyAction(false);
    }
  };

  // Service validation helper (reject empty name, negative price, duration < 5, duplicate names)
  const validateServiceFields = (
    name: string,
    priceRaw: string,
    durationRaw: string,
    excludeId?: string
  ): { ok: true; name: string; price: number; durationMin: number } | { ok: false; err: string } => {
    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      return { ok: false, err: 'اسم الخدمة لا يمكن أن يكون فارغاً.' };
    }
    if (cleanName.length > 60) {
      return { ok: false, err: 'اسم الخدمة يجب ألا يتجاوز 60 حرفاً.' };
    }
    const price = Number(priceRaw);
    if (Number.isNaN(price) || price < 0 || price > 50000) {
      return { ok: false, err: 'السعر يجب أن يكون بين 0 و 50000.' };
    }
    const durationMin = Number(durationRaw);
    if (Number.isNaN(durationMin) || durationMin < 5 || durationMin > 240) {
      return { ok: false, err: 'مدة الخدمة يجب أن تكون بين 5 و 240 دقيقة.' };
    }
    const normalizedNew = normalizeServiceName(cleanName);
    const duplicate = shopConfig.services.some(
      (s) => s.id !== excludeId && normalizeServiceName(s.name) === normalizedNew
    );
    if (duplicate) {
      return { ok: false, err: 'هذه الخدمة موجودة بالفعل ولا يمكن تكرارها.' };
    }
    return {
      ok: true,
      name: cleanName,
      price: Math.round(price),
      durationMin: Math.round(durationMin),
    };
  };

  const handleAddService = async () => {
    if (shopConfig.services.length >= 25) {
      showToast('err', 'تم الوصول للحد الأقصى للخدمات (25 خدمة).');
      return;
    }
    const check = validateServiceFields(newSvcName, newSvcPrice, newSvcDuration);
    if (!check.ok) {
      showToast('err', check.err);
      return;
    }

    const newService: ServiceItem = {
      id: `srv_${Date.now()}`,
      name: check.name,
      price: check.price,
      durationMin: check.durationMin,
      allowsScrub: newSvcAllowsScrub,
      active: true,
    };

    const nextConfig: ShopConfig = {
      ...shopConfig,
      services: [...shopConfig.services, newService],
    };

    setBusyAction(true);
    try {
      await saveShopConfig(nextConfig);
      setAddServiceOpen(false);
      setNewSvcName('');
      setNewSvcPrice('400');
      setNewSvcDuration('30');
      setNewSvcAllowsScrub(false);
      showToast('ok', `تمت إضافة خدمة "${newService.name}" بنجاح.`);
    } catch {
      showToast('err', 'تعذر إضافة الخدمة.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartEditService = (srv: ServiceItem) => {
    setEditingServiceId(srv.id);
    setEditSvcName(srv.name);
    setEditSvcPrice(String(srv.price));
    setEditSvcDuration(String(srv.durationMin));
    setEditSvcAllowsScrub(srv.allowsScrub);
  };

  const handleSaveEditService = async (srvId: string) => {
    const check = validateServiceFields(editSvcName, editSvcPrice, editSvcDuration, srvId);
    if (!check.ok) {
      showToast('err', check.err);
      return;
    }

    const nextServices = shopConfig.services.map((s) =>
      s.id === srvId
        ? {
            ...s,
            name: check.name,
            price: check.price,
            durationMin: check.durationMin,
            allowsScrub: editSvcAllowsScrub,
          }
        : s
    );

    setBusyAction(true);
    try {
      await saveShopConfig({ ...shopConfig, services: nextServices });
      setEditingServiceId(null);
      showToast('ok', 'تم حفظ تعديل الخدمة.');
    } catch {
      showToast('err', 'تعذر حفظ تعديل الخدمة.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleServiceVisibility = async (srvId: string) => {
    const target = shopConfig.services.find((s) => s.id === srvId);
    if (!target) return;

    const activeCount = shopConfig.services.filter((s) => s.active).length;
    if (target.active && activeCount <= 1) {
      showToast('err', 'يجب إبقاء خدمة واحدة على الأقل ظاهرة للزبائن.');
      return;
    }

    const nextServices = shopConfig.services.map((s) =>
      s.id === srvId ? { ...s, active: !s.active } : s
    );

    setBusyAction(true);
    try {
      await saveShopConfig({ ...shopConfig, services: nextServices });
      showToast('ok', target.active ? `تم إخفاء "${target.name}".` : `تم إظهار "${target.name}".`);
    } catch {
      showToast('err', 'تعذر تحديث حالة الخدمة.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddBreak = async () => {
    if (breaks.length >= 30) {
      showToast('err', 'تم الوصول للحد الأقصى لأوقات الراحة (30). احذف استراحة قديمة أولاً.');
      return;
    }
    if (breakEndMin <= breakStartMin) {
      showToast('err', 'وقت نهاية الراحة يجب أن يكون بعد وقت البداية.');
      return;
    }
    const title =
      breakTitle.trim() ||
      (breakType === 'sudden' ? 'راحة مفاجئة' : breakType === 'daily' ? 'راحة يومية' : 'استراحة');
    const newBreak: BreakItem = {
      id: `br_${Date.now()}`,
      title,
      type: breakType,
      dateStr: breakType === 'daily' ? '' : breakType === 'sudden' ? nowIstanbul.dateStr : breakDateStr,
      startMin: breakStartMin,
      endMin: breakEndMin,
      active: true,
    };

    setBusyAction(true);
    try {
      await saveShopBreaks([...breaks, newBreak]);
      setBreakTitle('');
      showToast('ok', 'تمت إضافة وقت الراحة.');
    } catch {
      showToast('err', 'تعذر حفظ وقت الراحة.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSudden30MinBreak = async () => {
    if (breaks.length >= 30) {
      showToast('err', 'تم الوصول للحد الأقصى لأوقات الراحة (30). احذف استراحة قديمة أولاً.');
      return;
    }
    const start = Math.floor(nowIstanbul.minutesSinceMidnight / 10) * 10;
    const end = Math.min(1440, start + 30);
    const newBreak: BreakItem = {
      id: `br_${Date.now()}`,
      title: 'راحة مفاجئة',
      type: 'sudden',
      dateStr: nowIstanbul.dateStr,
      startMin: start,
      endMin: end,
      active: true,
    };
    setBusyAction(true);
    try {
      await saveShopBreaks([...breaks, newBreak]);
      showToast('ok', `تم تفعيل راحة مفاجئة من ${formatMinutes12h(start)} إلى ${formatMinutes12h(end)}.`);
    } catch {
      showToast('err', 'تعذر تفعيل الراحة المفاجئة.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteBreak = async (id: string) => {
    setBusyAction(true);
    try {
      await saveShopBreaks(breaks.filter((b) => b.id !== id));
      showToast('ok', 'تم حذف وقت الراحة.');
    } catch {
      showToast('err', 'تعذر حذف وقت الراحة.');
    } finally {
      setBusyAction(false);
    }
  };

  // ==================== AUTH GATE SCREEN ====================
  if (!authReady || checkingAccess) {
    return (
      <div dir="rtl" className="min-h-screen bg-[#060E22] text-white flex flex-col justify-between p-6">
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center space-y-3">
            <BouncingFootball className="w-12 h-12 mx-auto" />
            <p className="text-base font-bold text-[#F3D37A]">جارٍ التحقق من صلاحية الحلاق...</p>
          </div>
        </div>
        <footer className="text-center text-sm font-semibold text-[#F3D37A] py-3">
          {DEVELOPER_CREDIT}
        </footer>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div dir="rtl" className="min-h-screen bg-[#060E22] text-white flex flex-col justify-between p-5">
        <div className="flex-1 flex items-center justify-center">
          <div className="w-full max-w-md bg-[#0D1B3E] border-2 border-[#D4AF37]/40 rounded-3xl p-7 text-center space-y-5 shadow-2xl">
            <div className="flex justify-center">
              <RoyalCrownIcon className="w-10 h-10" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-2xl font-extrabold font-display text-[#F3D37A]">لوحة الحلاق الملكية</h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                الدخول مخصص فقط لإدارة المحل بالبريد الإلكتروني وكلمة المرور.
              </p>
            </div>

            {authError && (
              <div className="bg-rose-950/80 border-2 border-rose-400/60 text-rose-100 rounded-2xl p-4 text-sm font-extrabold space-y-3">
                <p>{authError}</p>
                {unauthorizedUid && (
                  <div className="bg-[#060E22]/90 border border-rose-300/30 rounded-xl p-3 text-xs space-y-2">
                    <p className="text-slate-300 font-semibold">معرّف الحساب الحالي (UID):</p>
                    <p dir="ltr" className="font-mono text-[#F3D37A] break-all select-all">
                      {unauthorizedUid}
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C453] text-[#060E22] font-extrabold text-xs active:scale-[0.98] transition-all"
                    >
                      {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedUid ? 'تم النسخ' : 'نسخ'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {resetMessage && (
              <div className="bg-emerald-950/80 border-2 border-emerald-400/60 text-emerald-100 rounded-2xl p-4 text-sm font-bold">
                {resetMessage}
              </div>
            )}

            <form onSubmit={handleEmailSignIn} className="space-y-4 text-right">
              <label className="block space-y-1.5">
                <span className="text-sm font-bold text-slate-200">البريد الإلكتروني</span>
                <input
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full min-h-[50px] px-4 rounded-2xl bg-[#060E22] border-2 border-[#D4AF37]/30 focus:border-[#D4AF37] text-white placeholder-slate-500 text-base outline-none"
                  required
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-200">كلمة المرور</span>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="text-xs font-bold text-[#F3D37A] hover:text-white inline-flex items-center gap-1 py-1 px-2 rounded-lg"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    <span>{showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}</span>
                  </button>
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[50px] px-4 rounded-2xl bg-[#060E22] border-2 border-[#D4AF37]/30 focus:border-[#D4AF37] text-white placeholder-slate-500 text-base outline-none"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={signingIn || sendingReset}
                className="w-full min-h-[54px] rounded-2xl bg-[#D4AF37] hover:bg-[#E5C453] disabled:opacity-60 text-[#060E22] font-extrabold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                <ShieldCheck className="w-5 h-5" />
                <span>{signingIn ? 'جارٍ تسجيل الدخول...' : 'دخول'}</span>
              </button>
            </form>

            <button
              type="button"
              onClick={handleForgotPassword}
              disabled={signingIn || sendingReset}
              className="w-full min-h-[44px] rounded-xl text-[#F3D37A] hover:text-white disabled:opacity-60 text-sm font-bold"
            >
              {sendingReset ? 'جارٍ إرسال رابط الاستعادة...' : 'نسيت كلمة المرور؟'}
            </button>

            <button
              type="button"
              onClick={onNavigateCustomer}
              className="w-full min-h-[44px] rounded-xl text-slate-300 hover:text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة لصفحة الزبون</span>
            </button>
          </div>
        </div>
        <footer className="text-center text-sm font-semibold text-[#F3D37A] py-3">
          {DEVELOPER_CREDIT}
        </footer>
      </div>
    );
  }

  // ==================== AUTHORIZED BARBER DASHBOARD ====================
  const statusLabel: Record<Booking['status'], { text: string; cls: string }> = {
    waiting: { text: 'في الانتظار', cls: 'text-amber-800 bg-amber-100' },
    in_progress: { text: 'على الكرسي الآن', cls: 'text-emerald-900 bg-emerald-100' },
    completed: { text: 'مكتمل', cls: 'text-slate-600 bg-slate-100' },
    cancelled: { text: 'ملغي', cls: 'text-rose-700 bg-rose-100' },
    no_show: { text: 'لم يحضر', cls: 'text-rose-900 bg-rose-200' },
  };

  const oneAheadWaUrl = oneAheadCustomer ? buildWhatsAppUrl(oneAheadCustomer.phone) : null;

  return (
    <div dir="rtl" className="min-h-screen bg-[#060E22] text-slate-900 flex flex-col">
      {/* Header */}
      <header className="bg-[#0A1633] border-b border-[#D4AF37]/35 text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <RoyalCrownIcon className="w-7 h-7" />
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold font-display text-[#F3D37A]">
                {shopConfig.shopName} · لوحة الحلاق
              </h1>
              <p className="text-xs text-slate-300">
                توقيت إسطنبول: {formatMinutes12h(nowIstanbul.minutesSinceMidnight)} · {user?.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onNavigateCustomer}
              className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-bold transition-colors whitespace-nowrap"
            >
              صفحة الزبون
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="تسجيل خروج"
              className="min-h-[44px] px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل خروج</span>
            </button>
          </div>
        </div>

        {/* Dashboard Tabs */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-3 flex items-center gap-2 overflow-x-auto no-scrollbar">
          {[
            { id: 'queue' as const, label: 'الطابور والحجوزات', icon: Users },
            { id: 'services' as const, label: 'الخدمات ووضع العيد', icon: Sparkles },
            { id: 'hours' as const, label: 'بيانات المحل والدوام', icon: Clock },
            { id: 'breaks' as const, label: 'أوقات الراحة', icon: Coffee },
            { id: 'reminders' as const, label: 'تذكير الزبائن', icon: Bell },
            {
              id: 'blocked' as const,
              label: blockedUsers.length > 0 ? `المحظورون (${blockedUsers.length})` : 'المحظورون',
              icon: Ban,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-[#D4AF37] text-[#060E22]'
                    : 'bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Prominent Top SMS Verification Switch (Developer-only toggle) */}
        <div className="bg-[#0D1B3E] text-white rounded-2xl px-4 py-3.5 sm:px-5 border border-[#D4AF37]/40 shadow-lg flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-[#F3D37A]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-white">تأكيد SMS</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-xs font-extrabold ${
                    shopConfig.smsVerificationEnabled
                      ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                      : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {shopConfig.smsVerificationEnabled ? 'مفعّل' : 'مطفأ'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {isDeveloper
                  ? 'مطفأ افتراضياً — تفعيل أو إيقاف تأكيد رقم الزبون برسالة SMS قبل الحجز'
                  : 'مخصص للمطور فقط — للعرض فقط'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={Boolean(shopConfig.smsVerificationEnabled)}
            aria-label="تأكيد SMS"
            disabled={!isDeveloper || busyAction}
            onClick={handleToggleSmsVerification}
            className={`inline-flex items-center gap-2.5 min-h-[44px] px-3.5 py-2 rounded-xl border transition-all shrink-0 ${
              !isDeveloper
                ? 'bg-white/5 border-white/10 text-slate-400 cursor-not-allowed opacity-70'
                : shopConfig.smsVerificationEnabled
                ? 'bg-emerald-600/25 border-emerald-400/60 text-white hover:bg-emerald-600/35'
                : 'bg-white/10 border-[#D4AF37]/40 text-white hover:bg-white/15'
            }`}
          >
            <span
              className={`relative inline-flex items-center p-0.5 h-6 w-11 shrink-0 rounded-full transition-colors duration-200 ${
                shopConfig.smsVerificationEnabled
                  ? 'bg-emerald-500 justify-end'
                  : 'bg-slate-600 justify-start'
              }`}
            >
              <span className="pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-all duration-200" />
            </span>
            <span className="text-xs sm:text-sm font-extrabold">
              {shopConfig.smsVerificationEnabled ? 'مفعّل' : 'مطفأ'}
            </span>
          </button>
        </div>

        {actionMessage && (
          <div
            role="status"
            className={`rounded-2xl p-4 border-2 font-bold text-sm flex items-center gap-2.5 ${
              actionMessage.type === 'ok'
                ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                : 'bg-rose-50 border-rose-400 text-rose-950'
            }`}
          >
            {actionMessage.type === 'ok' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{actionMessage.text}</span>
          </div>
        )}

        {/* ================= TAB 1: QUEUE & BOOKINGS ================= */}
        {tab === 'queue' && (
          <div className="space-y-5">
            {/* Barber Alert for Customer Who Has 1 Person Ahead */}
            {oneAheadCustomer && (
              <div className="bg-amber-50 border-2 border-amber-400 rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-amber-200 text-amber-900 flex items-center justify-center shrink-0">
                    <BellRing className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-amber-950">
                      تنبيه: بقي زبون واحد قبل {oneAheadCustomer.name} (#{oneAheadCustomer.queueNumber})
                    </div>
                    <div className="text-xs font-semibold text-amber-900 mt-0.5 tabular-nums">
                      موعده الساعة {formatMinutes12h(oneAheadCustomer.startMin)} · {oneAheadCustomer.serviceName}
                    </div>
                  </div>
                </div>

                {oneAheadWaUrl && (
                  <a
                    href={oneAheadWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[48px] px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <MessageCircle className="w-5 h-5" />
                    <span>نبّهه واتساب</span>
                  </a>
                )}
              </div>
            )}

            {/* Day Selector + Huge Primary Action Button */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-6 border border-[#D4AF37]/30 shadow-xl flex flex-col justify-between gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {[
                      { key: nowIstanbul.dateStr, label: 'اليوم' },
                      { key: nowIstanbul.tomorrowStr, label: 'غداً' },
                    ].map((d) => (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => setSelectedDateStr(d.key)}
                        className={`min-h-[44px] px-5 rounded-xl font-extrabold text-sm transition-all ${
                          selectedDateStr === d.key
                            ? 'bg-[#0A1633] text-[#F3D37A]'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>

                  <span className="text-xs font-bold text-slate-500">
                    {formatDateAr(selectedDateStr, nowIstanbul.dateStr, nowIstanbul.tomorrowStr)}
                  </span>
                </div>

                {/* Huge Start Next / Finish Button */}
                {inProgressBooking ? (
                  <div className="space-y-3">
                    <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold text-emerald-700">على الكرسي الآن</div>
                        <div className="text-xl font-extrabold text-emerald-950">
                          #{inProgressBooking.queueNumber} · {inProgressBooking.name}
                        </div>
                        <div className="text-xs text-emerald-800 mt-0.5">
                          {inProgressBooking.serviceName} · الرمز {inProgressBooking.code4}
                        </div>
                      </div>
                      <div className="text-left text-sm font-bold text-emerald-900 tabular-nums">
                        {formatMinutes12h(inProgressBooking.startMin)}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handlePrimaryQueueAction}
                      className="w-full min-h-[72px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-2xl shadow-lg active:scale-[0.99] transition-all flex items-center justify-center gap-3 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-7 h-7" />
                      <span>انتهيت</span>
                    </button>
                  </div>
                ) : nextWaitingBooking ? (
                  <div className="space-y-3">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold text-slate-500">الزبون التالي في الطابور</div>
                        <div className="text-xl font-extrabold text-[#0A1633]">
                          #{nextWaitingBooking.queueNumber} · {nextWaitingBooking.name}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {nextWaitingBooking.serviceName} · الرمز {nextWaitingBooking.code4}
                        </div>
                      </div>
                      <div className="text-left text-sm font-extrabold text-[#0A1633] tabular-nums">
                        {formatMinutes12h(nextWaitingBooking.startMin)}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handlePrimaryQueueAction}
                      className="w-full min-h-[72px] rounded-2xl bg-[#D4AF37] hover:bg-[#E5C453] text-[#060E22] font-extrabold text-2xl shadow-lg active:scale-[0.99] transition-all flex items-center justify-center gap-3 disabled:opacity-50"
                    >
                      <Play className="w-7 h-7 fill-current" />
                      <span>ابدأ بالتالي</span>
                    </button>
                  </div>
                ) : (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 text-center text-slate-600 font-bold">
                    لا يوجد زبائن في الانتظار حالياً لهذا اليوم
                  </div>
                )}
              </div>

              {/* Quick Actions Card: Walk-in + Sudden Break */}
              <div className="lg:col-span-5 bg-[#0D1B3E] text-white rounded-3xl p-5 sm:p-6 border border-[#D4AF37]/30 flex flex-col justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-lg font-extrabold font-display text-[#F3D37A]">إجراءات سريعة</h2>
                  <p className="text-xs text-slate-300">
                    إضافة زبون حضوري بالمحل أو أخذ راحة مفاجئة فوراً
                  </p>
                </div>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setWalkInOpen(true)}
                    className="w-full min-h-[54px] rounded-2xl bg-[#D4AF37] hover:bg-[#E5C453] text-[#060E22] font-extrabold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
                  >
                    <UserPlus className="w-5 h-5" />
                    <span>إضافة زبون حضوري في أقرب فراغ</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleSudden30MinBreak}
                    className="w-full min-h-[50px] rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
                  >
                    <Coffee className="w-5 h-5 text-[#F3D37A]" />
                    <span>راحة مفاجئة (30 دقيقة من الآن)</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center">
                  <div>
                    <div className="text-xs text-slate-300">منتظر</div>
                    <div className="text-xl font-extrabold text-[#F3D37A] tabular-nums">
                      {waitingBookings.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-300">مكتمل</div>
                    <div className="text-xl font-extrabold text-emerald-300 tabular-nums">
                      {bookings.filter((b) => b.status === 'completed').length}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-300">لم يحضر</div>
                    <div className="text-xl font-extrabold text-rose-300 tabular-nums">
                      {bookings.filter((b) => b.status === 'no_show').length}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Search by 4-digit code or phone + Bookings List */}
            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-xl font-extrabold font-display text-[#0A1633]">
                  قائمة الحجوزات (مرتبة بالساعة)
                </h2>
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث بالرمز (4 أرقام) أو رقم الهاتف أو الاسم"
                    className="w-full min-h-[46px] pr-10 pl-4 rounded-xl border-2 border-slate-200 focus:border-[#0A1633] focus:outline-none text-sm font-semibold bg-slate-50"
                  />
                </div>
              </div>

              {filteredBookings.length === 0 ? (
                <div className="text-center py-10 text-slate-500 font-semibold">
                  لا توجد حجوزات مطابقة في هذا اليوم.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredBookings.map((b) => {
                    const st = statusLabel[b.status];
                    const waUrl = buildWhatsAppUrl(b.phone);
                    const isOneAhead = oneAheadCustomer?.id === b.id;

                    return (
                      <div
                        key={b.id}
                        className={`rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                          b.status === 'in_progress'
                            ? 'border-emerald-400 bg-emerald-50/40'
                            : isOneAhead
                            ? 'border-amber-400 bg-amber-50/50'
                            : b.status === 'waiting'
                            ? 'border-slate-200 bg-white'
                            : 'border-slate-100 bg-slate-50/70 opacity-75'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-extrabold text-[#0A1633] tabular-nums">
                              #{b.queueNumber}
                            </span>
                            <span className="font-extrabold text-lg text-slate-900">{b.name}</span>
                            <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${st.cls}`}>
                              {st.text}
                            </span>
                            {isOneAhead && (
                              <span className="px-2.5 py-0.5 rounded-lg text-xs font-extrabold bg-amber-200 text-amber-950">
                                بقي قبله واحد
                              </span>
                            )}
                            {b.isWalkIn && (
                              <span className="text-xs font-bold text-[#9B720C]">· حضوري</span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-slate-600 tabular-nums">
                            <span className="font-bold text-[#0A1633]">
                              {formatMinutes12h(b.startMin)} - {formatMinutes12h(b.endMin)}
                            </span>
                            <span>·</span>
                            <span>{b.serviceName}</span>
                            <span>·</span>
                            <span>{b.price} ليرة</span>
                            <span>·</span>
                            <span dir="ltr">{b.phone}</span>
                            <span>·</span>
                            <span className="font-extrabold text-[#0A1633]">الرمز: {b.code4}</span>
                          </div>
                        </div>

                        {b.status === 'waiting' && (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <MessageCircle className="w-4 h-4" />
                                <span>نبّهه واتساب</span>
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => handleStartSpecific(b)}
                              className="min-h-[44px] px-4 rounded-xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] text-sm font-bold whitespace-nowrap"
                            >
                              ابدأ الآن
                            </button>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => setNoShowTarget(b)}
                              className="min-h-[44px] px-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-700 hover:bg-rose-100 text-sm font-bold whitespace-nowrap"
                            >
                              لم يحضر
                            </button>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => setCancelTarget(b)}
                              className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-sm font-bold whitespace-nowrap"
                            >
                              إلغاء
                            </button>
                            {!b.isWalkIn && (
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => {
                                  setBanName(b.name);
                                  setBanPhone(b.phone);
                                  setBanReason('حظر من الحجز');
                                  setBanDays(7);
                                  setBanDeviceId(b.deviceId || '');
                                  setBanCustomerUid(b.customerUid || '');
                                  setTab('blocked');
                                }}
                                className="min-h-[44px] px-3.5 rounded-xl border border-rose-400 text-rose-800 hover:bg-rose-50 text-sm font-bold inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Ban className="w-4 h-4" />
                                <span>حظر</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 2: SERVICES & EID MODE ================= */}
        {tab === 'services' && (
          <div className="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200 shadow-xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div>
                <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                  الخدمات ووضع العيد
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  أضف خدمة جديدة أو عدّل أو أخفِ الخدمات (الحجوزات القديمة تحتفظ بسعرها ومدتها وقت الحجز).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddServiceOpen((v) => !v)}
                  className="min-h-[50px] px-5 rounded-2xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-sm whitespace-nowrap"
                >
                  ➕ إضافة خدمة
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const updated = { ...shopConfig, eidMode: !shopConfig.eidMode };
                    setDraftConfig(updated);
                    handleSaveShopConfig(updated);
                  }}
                  className={`min-h-[50px] px-5 rounded-2xl font-extrabold text-sm border-2 transition-all whitespace-nowrap ${
                    shopConfig.eidMode
                      ? 'bg-[#D4AF37] border-[#D4AF37] text-[#060E22]'
                      : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                  }`}
                >
                  {shopConfig.eidMode ? 'وضع العيد: مفعّل ✓' : 'تفعيل وضع العيد'}
                </button>
              </div>
            </div>

            {/* Add New Service Form */}
            {addServiceOpen && (
              <div className="p-5 rounded-2xl bg-[#FFFBEB] border-2 border-[#D4AF37] space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-extrabold font-display text-[#0A1633]">إضافة خدمة جديدة</h3>
                  <button
                    type="button"
                    onClick={() => setAddServiceOpen(false)}
                    className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1">
                    <span className="text-xs font-bold text-slate-700">اسم الخدمة</span>
                    <input
                      type="text"
                      value={newSvcName}
                      onChange={(e) => setNewSvcName(e.target.value)}
                      placeholder="مثال: تنظيف بشرة"
                      maxLength={80}
                      className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white font-bold text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-bold text-slate-700">السعر (ليرة)</span>
                    <input
                      type="number"
                      min={0}
                      max={50000}
                      value={newSvcPrice}
                      onChange={(e) => setNewSvcPrice(e.target.value)}
                      className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white font-bold text-sm tabular-nums"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-bold text-slate-700">المدة (دقيقة - 5 على الأقل)</span>
                    <input
                      type="number"
                      min={5}
                      max={240}
                      step={5}
                      value={newSvcDuration}
                      onChange={(e) => setNewSvcDuration(e.target.value)}
                      className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white font-bold text-sm tabular-nums"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-2.5 text-sm font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newSvcAllowsScrub}
                    onChange={(e) => setNewSvcAllowsScrub(e.target.checked)}
                    className="w-5 h-5"
                  />
                  <span>يتاح معها سنفرة وغسيل رأس مجاناً (+15 دقيقة)</span>
                </label>

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleAddService}
                  className="min-h-[48px] px-6 rounded-xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-sm"
                >
                  حفظ الخدمة الجديدة
                </button>
              </div>
            )}

            {/* Services List (Edit & Hide/Show — No permanent delete) */}
            <div className="space-y-3">
              {shopConfig.services.map((srv) => {
                const isEditing = editingServiceId === srv.id;
                return (
                  <div
                    key={srv.id}
                    className={`p-4 rounded-2xl border transition-all ${
                      srv.active ? 'border-slate-200 bg-slate-50' : 'border-slate-200 bg-slate-100/70 opacity-75'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <label className="space-y-1">
                            <span className="text-xs font-bold text-slate-600">اسم الخدمة</span>
                            <input
                              type="text"
                              value={editSvcName}
                              onChange={(e) => setEditSvcName(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-bold text-sm"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-bold text-slate-600">السعر (ليرة)</span>
                            <input
                              type="number"
                              min={0}
                              value={editSvcPrice}
                              onChange={(e) => setEditSvcPrice(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-bold text-sm tabular-nums"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-bold text-slate-600">المدة (دقيقة)</span>
                            <input
                              type="number"
                              min={5}
                              value={editSvcDuration}
                              onChange={(e) => setEditSvcDuration(e.target.value)}
                              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-bold text-sm tabular-nums"
                            />
                          </label>
                        </div>

                        <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editSvcAllowsScrub}
                            onChange={(e) => setEditSvcAllowsScrub(e.target.checked)}
                            className="w-4 h-4"
                          />
                          <span>يتاح معها سنفرة وغسيل رأس مجاناً</span>
                        </label>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleSaveEditService(srv.id)}
                            className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
                          >
                            حفظ التعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingServiceId(null)}
                            className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-sm"
                          >
                            إلغاء
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-lg font-extrabold text-[#0A1633]">{srv.name}</span>
                            {!srv.active && (
                              <span className="text-xs font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-lg">
                                مخفية عن الزبائن
                              </span>
                            )}
                          </div>
                          <div className="text-sm text-slate-600 tabular-nums mt-0.5">
                            المدة: {srv.durationMin} دقيقة · السعر: {srv.price} ليرة تركية
                            {srv.allowsScrub ? ' · تقبل سنفرة مجانية' : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEditService(srv)}
                            className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold text-sm inline-flex items-center gap-1.5"
                          >
                            <Edit3 className="w-4 h-4" />
                            <span>تعديل</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleToggleServiceVisibility(srv.id)}
                            className={`min-h-[44px] px-4 rounded-xl font-bold text-sm inline-flex items-center gap-1.5 ${
                              srv.active
                                ? 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            {srv.active ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            <span>{srv.active ? 'إخفاء' : 'إظهار'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= TAB 3: SHOP IDENTITY, HOURS & HOLIDAYS ================= */}
        {tab === 'hours' && (
          <div className="space-y-5">
            {/* Shop Identity Card */}
            <div className="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200 shadow-xl space-y-5">
              <div className="flex items-center gap-2">
                <Store className="w-5 h-5 text-[#0A1633]" />
                <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                  بيانات المحل والحلاق
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">اسم المحل</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={draftConfig.shopName}
                    onChange={(e) => setDraftConfig({ ...draftConfig, shopName: e.target.value })}
                    className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">اسم الحلاق</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={draftConfig.barberName}
                    onChange={(e) => setDraftConfig({ ...draftConfig, barberName: e.target.value })}
                    className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-sm font-bold text-slate-700">العنوان (يُستخدم لزر الاتجاهات في خرائط جوجل)</span>
                <input
                  type="text"
                  maxLength={180}
                  value={draftConfig.address}
                  onChange={(e) => setDraftConfig({ ...draftConfig, address: e.target.value })}
                  className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-bold text-slate-700">رقم واتساب المحل (اختياري — اتركه فارغاً لإخفاء الزر)</span>
                <input
                  type="tel"
                  dir="ltr"
                  maxLength={25}
                  value={draftConfig.whatsappNumber || ''}
                  onChange={(e) => setDraftConfig({ ...draftConfig, whatsappNumber: e.target.value })}
                  placeholder="05XX XXX XX XX"
                  className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold text-right"
                />
              </label>

              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleSaveShopConfig(draftConfig)}
                className="w-full sm:w-auto min-h-[50px] px-7 rounded-2xl bg-[#D4AF37] hover:bg-[#E5C453] text-[#060E22] font-extrabold text-base"
              >
                حفظ بيانات المحل
              </button>
            </div>

            {/* Working Hours & Holidays Card */}
            <div className="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200 shadow-xl space-y-6">
              <div>
                <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                  ساعات الدوام وأيام العطلة
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  الافتراضي من 10:00 ص إلى 10:00 م بتوقيت إسطنبول
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">بداية الدوام</span>
                  <select
                    value={draftConfig.openMinutes}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, openMinutes: Number(e.target.value) })
                    }
                    className="w-full min-h-[50px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                  >
                    {TIME_OPTIONS.slice(0, 46).map((m) => (
                      <option key={m} value={m}>
                        {formatMinutes12h(m)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">إغلاق المحل</span>
                  <select
                    value={draftConfig.closeMinutes}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, closeMinutes: Number(e.target.value) })
                    }
                    className="w-full min-h-[50px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                  >
                    {TIME_OPTIONS.filter((m) => m > draftConfig.openMinutes).map((m) => (
                      <option key={m} value={m}>
                        {formatMinutes12h(m)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Closed Weekdays */}
              <div className="space-y-2">
                <span className="text-sm font-bold text-slate-700 block">أيام العطلة الأسبوعية</span>
                <div className="flex flex-wrap gap-2">
                  {WEEKDAY_NAMES.map((w) => {
                    const isClosed = draftConfig.closedWeekdays.includes(w.id);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => {
                          const next = isClosed
                            ? draftConfig.closedWeekdays.filter((x) => x !== w.id)
                            : [...draftConfig.closedWeekdays, w.id];
                          setDraftConfig({ ...draftConfig, closedWeekdays: next });
                        }}
                        className={`min-h-[44px] px-4 rounded-xl text-sm font-bold border-2 transition-colors ${
                          isClosed
                            ? 'bg-rose-600 border-rose-600 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {w.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Specific Closed Dates */}
              <div className="space-y-3">
                <span className="text-sm font-bold text-slate-700 block">تواريخ عطلة محددة</span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={newClosedDate}
                    onChange={(e) => setNewClosedDate(e.target.value)}
                    className="min-h-[46px] px-3 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newClosedDate) return;
                      if (!draftConfig.closedDates.includes(newClosedDate)) {
                        if (draftConfig.closedDates.length >= 60) {
                          showToast('err', 'تم الوصول للحد الأقصى لتواريخ العطلة المحددة (60).');
                          return;
                        }
                        setDraftConfig({
                          ...draftConfig,
                          closedDates: [...draftConfig.closedDates, newClosedDate],
                        });
                      }
                      setNewClosedDate('');
                    }}
                    className="min-h-[46px] px-4 rounded-xl bg-[#0A1633] text-[#F3D37A] font-bold text-sm inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة يوم عطلة</span>
                  </button>
                </div>

                {draftConfig.closedDates.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {draftConfig.closedDates.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setDraftConfig({
                            ...draftConfig,
                            closedDates: draftConfig.closedDates.filter((x) => x !== d),
                          })
                        }
                        className="min-h-[40px] px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span className="tabular-nums">{d}</span>
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleSaveShopConfig(draftConfig)}
                className="w-full sm:w-auto min-h-[52px] px-8 rounded-2xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-base"
              >
                حفظ أوقات الدوام والعطل
              </button>
            </div>
          </div>
        )}

        {/* ================= TAB 4: BREAKS MANAGEMENT ================= */}
        {tab === 'breaks' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-6 bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xl space-y-4">
              <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                إضافة وقت راحة
              </h2>

              <label className="block space-y-1.5">
                <span className="text-sm font-bold text-slate-700">اسم الراحة</span>
                <input
                  type="text"
                  value={breakTitle}
                  onChange={(e) => setBreakTitle(e.target.value)}
                  placeholder="مثال: غداء / صلاة الجمعة / راحة مفاجئة"
                  className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-semibold"
                />
              </label>

              <div className="space-y-1.5">
                <span className="text-sm font-bold text-slate-700 block">التكرار</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'daily' as const, label: 'كل يوم' },
                    { id: 'date' as const, label: 'يوم محدد' },
                    { id: 'sudden' as const, label: 'راحة مفاجئة' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBreakType(opt.id)}
                      className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold border-2 ${
                        breakType === opt.id
                          ? 'bg-[#0A1633] border-[#0A1633] text-[#F3D37A]'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {breakType === 'date' && (
                <label className="block space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">اختر اليوم</span>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { k: nowIstanbul.dateStr, l: 'اليوم' },
                      { k: nowIstanbul.tomorrowStr, l: 'غداً' },
                    ].map((d) => (
                      <button
                        key={d.k}
                        type="button"
                        onClick={() => setBreakDateStr(d.k)}
                        className={`min-h-[44px] rounded-xl font-bold text-sm border-2 ${
                          breakDateStr === d.k
                            ? 'bg-[#D4AF37] border-[#D4AF37] text-[#060E22]'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {d.l}
                      </button>
                    ))}
                  </div>
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">من الساعة</span>
                  <select
                    value={breakStartMin}
                    onChange={(e) => setBreakStartMin(Number(e.target.value))}
                    className="w-full min-h-[48px] px-3 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                  >
                    {Array.from({ length: 144 }, (_, i) => i * 10).map((m) => (
                      <option key={m} value={m}>
                        {formatMinutes12h(m)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="text-sm font-bold text-slate-700">إلى الساعة</span>
                  <select
                    value={breakEndMin}
                    onChange={(e) => setBreakEndMin(Number(e.target.value))}
                    className="w-full min-h-[48px] px-3 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                  >
                    {Array.from({ length: 144 }, (_, i) => (i + 1) * 10).map((m) => (
                      <option key={m} value={m}>
                        {formatMinutes12h(m)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Conflict Warning Alert */}
              {breakConflicts.length > 0 && (
                <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-4 space-y-2 text-amber-950">
                  <div className="flex items-center gap-2 font-extrabold text-sm">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                    <span>تنبيه: هذا الوقت يتعارض مع {breakConflicts.length} حجز قائم!</span>
                  </div>
                  <ul className="space-y-1 text-xs font-semibold">
                    {breakConflicts.map((c) => (
                      <li key={c.id}>
                        • #{c.queueNumber} {c.name} ({formatMinutes12h(c.startMin)} -{' '}
                        {formatMinutes12h(c.endMin)})
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                disabled={busyAction}
                onClick={handleAddBreak}
                className="w-full min-h-[52px] rounded-2xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-base"
              >
                حفظ وقت الراحة
              </button>
            </div>

            {/* Active Breaks List */}
            <div className="lg:col-span-6 bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xl space-y-4">
              <h3 className="text-xl font-extrabold font-display text-[#0A1633]">
                أوقات الراحة المسجلة
              </h3>

              {breaks.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  لا توجد أوقات راحة مسجلة حالياً.
                </p>
              ) : (
                <div className="space-y-3">
                  {breaks.map((br) => (
                    <div
                      key={br.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-extrabold text-slate-900">{br.title}</div>
                        <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                          {br.type === 'daily'
                            ? 'يومياً'
                            : br.type === 'sudden'
                            ? `راحة مفاجئة (${br.dateStr})`
                            : `يوم ${br.dateStr}`}{' '}
                          · {formatMinutes12h(br.startMin)} إلى {formatMinutes12h(br.endMin)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteBreak(br.id)}
                        aria-label="حذف وقت الراحة"
                        className="min-h-[44px] min-w-[44px] rounded-xl text-rose-600 hover:bg-rose-100 flex items-center justify-center"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 5: BLOCKED USERS ================= */}
        {tab === 'blocked' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Manual Ban Card */}
            <form
              onSubmit={handleOpenManualBanConfirm}
              className="lg:col-span-5 bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xl space-y-4"
            >
              <div className="flex items-center gap-2">
                <Ban className="w-5 h-5 text-rose-600" />
                <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                  حظر يدوي
                </h2>
              </div>

              <label className="block space-y-1.5">
                <span className="text-sm font-bold text-slate-700">الاسم</span>
                <input
                  type="text"
                  maxLength={60}
                  value={banName}
                  onChange={(e) => setBanName(e.target.value)}
                  placeholder="اسم الزبون"
                  className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-semibold"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-bold text-slate-700">رقم الهاتف</span>
                <input
                  type="tel"
                  dir="ltr"
                  maxLength={20}
                  value={banPhone}
                  onChange={(e) => {
                    setBanPhone(e.target.value);
                    setBanDeviceId('');
                    setBanCustomerUid('');
                  }}
                  placeholder="05XX XXX XX XX"
                  className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-semibold text-right"
                  required
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-bold text-slate-700">السبب</span>
                <input
                  type="text"
                  maxLength={180}
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="مثال: تكرار التأخير أو الإلغاء"
                  className="w-full min-h-[48px] px-4 rounded-xl border-2 border-slate-200 bg-slate-50 font-semibold"
                />
              </label>

              <div className="space-y-1.5">
                <span className="text-sm font-bold text-slate-700 block">مدة الحظر</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { days: 1 as const, label: 'يوم' },
                    { days: 3 as const, label: '3 أيام' },
                    { days: 7 as const, label: 'أسبوع' },
                    { days: 30 as const, label: 'شهر' },
                  ].map((opt) => (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => setBanDays(opt.days)}
                      className={`min-h-[44px] rounded-xl text-sm font-extrabold border-2 transition-all ${
                        banDays === opt.days
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={busyAction}
                className="w-full min-h-[52px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-base flex items-center justify-center gap-2"
              >
                <Ban className="w-5 h-5" />
                <span>حظر الرقم والجهاز</span>
              </button>
            </form>

            {/* Blocked Users List */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-xl font-extrabold font-display text-[#0A1633]">
                  قائمة المحظورين
                </h2>
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={blockedSearch}
                    onChange={(e) => setBlockedSearch(e.target.value)}
                    placeholder="ابحث برقم الهاتف"
                    className="w-full min-h-[46px] pr-10 pl-4 rounded-xl border-2 border-slate-200 focus:border-[#0A1633] focus:outline-none text-sm font-semibold bg-slate-50"
                  />
                </div>
              </div>

              {filteredBlockedUsers.length === 0 ? (
                <p className="text-sm text-slate-500 py-10 text-center font-semibold">
                  لا يوجد محظورون مطابقون حالياً.
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredBlockedUsers.map((bu) => {
                    const isActive = (bu.blockedUntilMs || 0) > nowTick;
                    return (
                      <div
                        key={bu.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-lg font-extrabold text-[#0A1633]">{bu.name}</span>
                            <span
                              className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${
                                isActive
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {isActive ? 'محظور حالياً' : 'منتهي'}
                            </span>
                          </div>
                          <div className="text-sm font-bold text-slate-700 tabular-nums" dir="ltr">
                            {bu.phone}
                          </div>
                          <div className="text-xs text-slate-600 space-y-0.5">
                            <div>السبب: <strong>{bu.reason}</strong></div>
                            <div>عدد مرات الغياب: <strong className="tabular-nums">{bu.noShowCount}</strong></div>
                            <div>
                              انتهاء الحظر:{' '}
                              <strong className="text-rose-800">{formatBanDateAr(bu.blockedUntilStr)}</strong>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleUnbanUser(bu)}
                          className="min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shrink-0 whitespace-nowrap"
                        >
                          إلغاء الحظر
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 6: CUSTOMER REMINDERS ================= */}
        {tab === 'reminders' && (
          <CustomerRemindersSettings
            shopName={shopConfig.shopName}
            savedReminders={shopConfig.reminders || DEFAULT_REMINDERS_CONFIG}
          />
        )}
      </main>

      <footer className="border-t border-[#D4AF37]/20 bg-[#050B1C] py-5 px-4 text-center">
        <p className="text-sm font-semibold text-[#F3D37A] tracking-wide">
          {DEVELOPER_CREDIT}
        </p>
      </footer>

      {/* Separate No-Show Confirmation Modal */}
      {noShowTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#040A1A]/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-2xl border-2 border-rose-300">
            <h3 className="text-xl font-extrabold font-display text-[#0A1633]">
              تأكيد: الزبون لم يحضر
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              الزبون: <strong>{noShowTarget.name}</strong> ({formatMinutes12h(noShowTarget.startMin)})
              <br />
              أول غياب يسجّل إنذاراً، وثاني غياب يحظره تلقائياً لمدة أسبوع.
            </p>
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={handleConfirmNoShow}
                className="w-full min-h-[50px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-base"
              >
                تأكيد: لم يحضر
              </button>
              <button
                type="button"
                onClick={() => setNoShowTarget(null)}
                className="w-full min-h-[44px] rounded-xl text-slate-500 font-bold text-sm"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Separate Cancel Booking Confirmation Modal */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#040A1A]/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-2xl border-2 border-slate-300">
            <h3 className="text-xl font-extrabold font-display text-[#0A1633]">
              تأكيد إلغاء الحجز
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed">
              هل تريد إلغاء حجز <strong>{cancelTarget.name}</strong> ({formatMinutes12h(cancelTarget.startMin)}) بدون تسجيل مخالفة؟
            </p>
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                disabled={busyAction}
                onClick={handleConfirmCancelBooking}
                className="w-full min-h-[50px] rounded-xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-base"
              >
                نعم، إلغاء الحجز
              </button>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="w-full min-h-[44px] rounded-xl text-slate-500 font-bold text-sm"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Ban Confirmation Modal */}
      {confirmBanPending && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#040A1A]/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-2xl border-2 border-rose-400">
            <h3 className="text-xl font-extrabold font-display text-rose-900">
              تأكيد حظر الزبون
            </h3>
            <div className="text-sm text-slate-700 space-y-1.5 bg-rose-50 rounded-2xl p-4 border border-rose-200">
              <div>الاسم: <strong>{confirmBanPending.name}</strong></div>
              <div>الرقم: <strong dir="ltr">{confirmBanPending.phone}</strong></div>
              <div>السبب: <strong>{confirmBanPending.reason}</strong></div>
              <div>
                ينتهي الحظر: <strong className="text-rose-800">{formatBanDateAr(confirmBanPending.untilStr)}</strong>
              </div>
            </div>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={busyAction}
                onClick={handleExecuteManualBan}
                className="w-full min-h-[50px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-base"
              >
                تأكيد الحظر
              </button>
              <button
                type="button"
                onClick={() => setConfirmBanPending(null)}
                className="w-full min-h-[44px] rounded-xl text-slate-500 font-bold text-sm"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Walk-In Modal */}
      {walkInOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#040A1A]/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-2xl border-2 border-[#D4AF37]">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-extrabold font-display text-[#0A1633]">
                إضافة زبون حضوري
              </h3>
              <button
                type="button"
                onClick={() => setWalkInOpen(false)}
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-600">اسم الزبون</span>
                <input
                  type="text"
                  value={walkInName}
                  onChange={(e) => setWalkInName(e.target.value)}
                  placeholder="زبون حضوري"
                  className="w-full min-h-[46px] px-3 rounded-xl border-2 border-slate-200 bg-slate-50 font-semibold"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-600">رقم الهاتف (اختياري)</span>
                <input
                  type="tel"
                  dir="ltr"
                  value={walkInPhone}
                  onChange={(e) => setWalkInPhone(e.target.value)}
                  placeholder="05XX..."
                  className="w-full min-h-[46px] px-3 rounded-xl border-2 border-slate-200 bg-slate-50 font-semibold text-right"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-600">الخدمة</span>
                <select
                  value={walkInServiceId}
                  onChange={(e) => setWalkInServiceId(e.target.value)}
                  className="w-full min-h-[46px] px-3 rounded-xl border-2 border-slate-200 bg-slate-50 font-bold"
                >
                  {shopConfig.services
                    .filter((s) => s.active)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.durationMin} دقيقة · {s.price} ليرة)
                      </option>
                    ))}
                </select>
              </label>

              {!shopConfig.eidMode &&
                shopConfig.services.find((s) => s.id === walkInServiceId)?.allowsScrub && (
                  <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={walkInScrub}
                      onChange={(e) => setWalkInScrub(e.target.checked)}
                      className="w-5 h-5"
                    />
                    <span className="text-sm font-bold text-slate-800">
                      إضافة سنفرة وغسيل رأس (+15 دقيقة)
                    </span>
                  </label>
                )}

              <div className="p-3 rounded-xl bg-[#0A1633] text-[#F3D37A] text-sm font-bold text-center">
                {walkInNearestMin !== null
                  ? `أقرب فراغ متاح: الساعة ${formatMinutes12h(walkInNearestMin)}`
                  : 'لا يوجد فراغ متاح اليوم لهذه الخدمة'}
              </div>
            </div>

            <button
              type="button"
              disabled={busyAction || walkInNearestMin === null}
              onClick={handleCreateWalkIn}
              className="w-full min-h-[52px] rounded-2xl bg-[#D4AF37] hover:bg-[#E5C453] text-[#060E22] font-extrabold text-base disabled:opacity-45"
            >
              {busyAction ? 'جارٍ الإضافة...' : 'إضافة في أقرب فراغ'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
