import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  linkWithPhoneNumber,
  RecaptchaVerifier,
  signInAnonymously,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Info,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Scissors,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BookingBusinessError,
  cancelCustomerBookingTransaction,
  createCustomerBookingTransaction,
  DEFAULT_SHOP_CONFIG,
  DEVELOPER_CREDIT,
  isAuthorizedBarberUid,
  normalizeShopConfig,
} from '../lib/bookingService';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  checkSlotAvailability,
  computeQueueProjection,
  findNearestAvailableSlot,
  formatBanDateAr,
  formatDateAr,
  formatDurationAr,
  formatMinutes12h,
  formatWhatsApp90,
  getBreaksForDate,
  getIstanbulNow,
  getOrCreateDeviceId,
  getWeekdayOfDateStr,
  isValidPhone,
  parseTurkishMobilePhone,
} from '../lib/istanbulTime';
import {
  playGoalCelebrationSound,
  playTurnApproachingAlert,
  triggerHaptic,
} from '../lib/soundAndHaptics';
import type { Booking, BreakItem, DaySchedule, DeviceLock, ShopBreaksDoc, ShopConfig } from '../types';
import { AlarmTimeWheel } from './AlarmTimeWheel';
import { GoalCelebrationModal } from './GoalCelebrationModal';
import { BouncingFootball, RoyalCrownIcon } from './RoyalIcons';
import { TurnApproachingOverlay } from './TurnApproachingOverlay';

const STADIUM_IMG = '/src/assets/images/royal_night_stadium_1796702012570.jpg';

interface CustomerViewProps {
  authReady: boolean;
  user: User | null;
}

export const CustomerView: React.FC<CustomerViewProps> = ({
  authReady,
  user,
}) => {
  const [anonError, setAnonError] = useState<string | null>(null);
  const [shopConfig, setShopConfig] = useState<ShopConfig>(DEFAULT_SHOP_CONFIG);
  const [breaks, setBreaks] = useState<BreakItem[]>([]);
  const [daySchedule, setDaySchedule] = useState<DaySchedule | null>(null);
  const [activeBookingDaySchedule, setActiveBookingDaySchedule] = useState<DaySchedule | null>(null);
  const [activeBooking, setActiveBooking] = useState<Booking | null>(null);
  const [loadingBooking, setLoadingBooking] = useState(true);
  const deviceId = useMemo(() => getOrCreateDeviceId(), []);
  const [deviceBanUntilStr, setDeviceBanUntilStr] = useState<string | null>(null);
  const [uidBanUntilStr, setUidBanUntilStr] = useState<string | null>(null);

  // Live Istanbul clock (refreshes every 20s)
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 20000);
    return () => clearInterval(id);
  }, []);
  const nowIstanbul = useMemo(() => getIstanbulNow(new Date(nowTick)), [nowTick]);

  // Booking wizard state
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedServiceId, setSelectedServiceId] = useState<string>('hair');
  const [withScrub, setWithScrub] = useState<boolean>(false);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() => getIstanbulNow().dateStr);
  const [selectedMinutes, setSelectedMinutes] = useState<number>(600);
  const [hasUserPickedTime, setHasUserPickedTime] = useState<boolean>(false);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');

  // Confirm warning & submission state
  const [showWarningScreen, setShowWarningScreen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Cancel confirmation state
  const [confirmCancelOpen, setConfirmCancelOpen] = useState<boolean>(false);
  const [cancelling, setCancelling] = useState<boolean>(false);

  // Audio & celebration state
  const [muted, setMuted] = useState<boolean>(false);
  const [goalBooking, setGoalBooking] = useState<Booking | null>(null);

  // Turn approaching overlay state
  const [dismissedTurnAlertForId, setDismissedTurnAlertForId] = useState<string | null>(null);
  const lastAlertedBookingId = useRef<string | null>(null);

  // SMS Verification state (when shopConfig.smsVerificationEnabled === true)
  const [showSmsModal, setShowSmsModal] = useState<boolean>(false);
  const [verifiedPhoneOverride, setVerifiedPhoneOverride] = useState<string | null>(null);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [otpCode, setOtpCode] = useState<string>('');
  const [sendingOtp, setSendingOtp] = useState<boolean>(false);
  const [verifyingOtp, setVerifyingOtp] = useState<boolean>(false);
  const [resendCooldown, setResendCooldown] = useState<number>(0);
  const [smsError, setSmsError] = useState<string | null>(null);
  const [smsSuccess, setSmsSuccess] = useState<string | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  // Ensure silent Anonymous Auth when not signed in
  useEffect(() => {
    if (!authReady || user) return;
    let cancelled = false;
    signInAnonymously(auth).catch((err) => {
      if (cancelled) return;
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setAnonError(
          'المصادقة المجهولة (Anonymous Auth) غير مفعلة حالياً في إعدادات Firebase Authentication. يرجى تفعيلها من لوحة Firebase Console > Authentication > Sign-in method.'
        );
      } else {
        setAnonError('تعذر الاتصال بخدمة المصادقة. تأكد من اتصالك بالإنترنت وأعد المحاولة.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Subscribe to Shop Config & Breaks
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubConfig = onSnapshot(
      doc(db, 'shop_config', 'settings'),
      (snap) => {
        if (snap.exists()) {
          setShopConfig(normalizeShopConfig(snap.data() as Partial<ShopConfig>));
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

    return () => {
      unsubConfig();
      unsubBreaks();
    };
  }, [authReady, user]);

  // Subscribe to Selected Day Schedule
  useEffect(() => {
    if (!authReady || !user || !selectedDateStr) return;
    const path = `day_schedules/${selectedDateStr}`;
    const unsub = onSnapshot(
      doc(db, 'day_schedules', selectedDateStr),
      (snap) => {
        setDaySchedule(snap.exists() ? (snap.data() as DaySchedule) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, path)
    );
    return unsub;
  }, [authReady, user, selectedDateStr]);

  // Subscribe to Customer's Own Active Booking (NO localStorage)
  useEffect(() => {
    if (!authReady || !user) return;
    const q = query(
      collection(db, 'bookings'),
      where('customerUid', '==', user.uid),
      limit(15)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Booking));
        const active =
          list
            .filter((b) => !b.isWalkIn && (b.status === 'waiting' || b.status === 'in_progress'))
            .sort((a, b) => (a.dateStr === b.dateStr ? a.startMin - b.startMin : a.dateStr.localeCompare(b.dateStr)))[0] ||
          null;
        setActiveBooking(active);
        setLoadingBooking(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'bookings')
    );
    return unsub;
  }, [authReady, user]);

  // Subscribe to device & UID ban locks (zero PII, single-doc get)
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubDevice = onSnapshot(
      doc(db, 'device_locks', deviceId),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as DeviceLock;
          setDeviceBanUntilStr(data.blockedUntilMs > Date.now() ? data.blockedUntilStr : null);
        } else {
          setDeviceBanUntilStr(null);
        }
      },
      () => setDeviceBanUntilStr(null)
    );

    const unsubUid = onSnapshot(
      doc(db, 'device_locks', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as DeviceLock;
          setUidBanUntilStr(data.blockedUntilMs > Date.now() ? data.blockedUntilStr : null);
        } else {
          setUidBanUntilStr(null);
        }
      },
      () => setUidBanUntilStr(null)
    );

    return () => {
      unsubDevice();
      unsubUid();
    };
  }, [authReady, user, deviceId]);

  const activeBanUntilStr = deviceBanUntilStr || uidBanUntilStr;

  // Subscribe to Active Booking's Day Schedule for real-time delay projection
  useEffect(() => {
    if (!authReady || !user || !activeBooking) {
      setActiveBookingDaySchedule(null);
      return;
    }
    const path = `day_schedules/${activeBooking.dateStr}`;
    const unsub = onSnapshot(
      doc(db, 'day_schedules', activeBooking.dateStr),
      (snap) => {
        setActiveBookingDaySchedule(snap.exists() ? (snap.data() as DaySchedule) : null);
      },
      (err) => handleFirestoreError(err, OperationType.GET, path)
    );
    return unsub;
  }, [authReady, user, activeBooking]);

  const activeServices = useMemo(
    () => shopConfig.services.filter((s) => s.active),
    [shopConfig.services]
  );

  const selectedService = useMemo(
    () => activeServices.find((s) => s.id === selectedServiceId) || activeServices[0],
    [activeServices, selectedServiceId]
  );

  // Disable scrub if Eid Mode or service doesn't allow it
  useEffect(() => {
    if (shopConfig.eidMode || !selectedService?.allowsScrub) {
      setWithScrub(false);
    }
  }, [shopConfig.eidMode, selectedService]);

  const totalDurationMin = useMemo(() => {
    if (!selectedService) return 20;
    const scrubAdd = withScrub && selectedService.allowsScrub && !shopConfig.eidMode ? 15 : 0;
    return selectedService.durationMin + scrubAdd;
  }, [selectedService, withScrub, shopConfig.eidMode]);

  const nearestAvailable = useMemo(
    () =>
      findNearestAvailableSlot({
        dateStr: selectedDateStr,
        durationMin: totalDurationMin,
        shopConfig,
        breaks,
        daySchedule,
        nowIstanbul,
      }),
    [selectedDateStr, totalDurationMin, shopConfig, breaks, daySchedule, nowIstanbul]
  );

  // Set sensible default wheel time when entering step 3 if user hasn't spun wheel yet
  useEffect(() => {
    if (!hasUserPickedTime && nearestAvailable !== null) {
      setSelectedMinutes(nearestAvailable);
    }
  }, [hasUserPickedTime, nearestAvailable]);

  const availability = useMemo(
    () =>
      checkSlotAvailability({
        dateStr: selectedDateStr,
        startMin: selectedMinutes,
        durationMin: totalDurationMin,
        shopConfig,
        breaks,
        daySchedule,
        nowIstanbul,
      }),
    [selectedDateStr, selectedMinutes, totalDurationMin, shopConfig, breaks, daySchedule, nowIstanbul]
  );

  const queueProjection = useMemo(() => {
    if (!activeBooking) return null;
    return computeQueueProjection(activeBooking, activeBookingDaySchedule, nowIstanbul);
  }, [activeBooking, activeBookingDaySchedule, nowIstanbul]);

  // Trigger sound + vibration when 1 customer remains ahead and time is approaching
  const shouldShowTurnApproaching = Boolean(
    activeBooking &&
      activeBooking.status === 'waiting' &&
      queueProjection?.isTurnApproaching &&
      dismissedTurnAlertForId !== activeBooking.id
  );

  useEffect(() => {
    if (shouldShowTurnApproaching && activeBooking && lastAlertedBookingId.current !== activeBooking.id) {
      lastAlertedBookingId.current = activeBooking.id;
      playTurnApproachingAlert(muted);
    }
  }, [shouldShowTurnApproaching, activeBooking, muted]);

  const todayClosed = useMemo(() => {
    const w = getWeekdayOfDateStr(nowIstanbul.dateStr);
    return shopConfig.closedWeekdays.includes(w) || shopConfig.closedDates.includes(nowIstanbul.dateStr);
  }, [shopConfig, nowIstanbul.dateStr]);

  const tomorrowClosed = useMemo(() => {
    const w = getWeekdayOfDateStr(nowIstanbul.tomorrowStr);
    return shopConfig.closedWeekdays.includes(w) || shopConfig.closedDates.includes(nowIstanbul.tomorrowStr);
  }, [shopConfig, nowIstanbul.tomorrowStr]);

  const selectedDayBreaks = useMemo(
    () => getBreaksForDate(breaks, selectedDateStr),
    [breaks, selectedDateStr]
  );

  const verifiedRawPhone = verifiedPhoneOverride || user?.phoneNumber || '';
  const verifiedTurkishPhone = useMemo(() => {
    if (!verifiedRawPhone) return null;
    const parsed = parseTurkishMobilePhone(verifiedRawPhone);
    return parsed.valid ? parsed : null;
  }, [verifiedRawPhone]);

  // Keep phone synced & locked to verified number when SMS verification is enabled
  useEffect(() => {
    if (shopConfig.smsVerificationEnabled && verifiedTurkishPhone) {
      setCustomerPhone(verifiedTurkishPhone.local);
    }
  }, [shopConfig.smsVerificationEnabled, verifiedTurkishPhone]);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const clearRecaptcha = () => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      recaptchaVerifierRef.current = null;
    }
    if (recaptchaContainerRef.current) {
      recaptchaContainerRef.current.replaceChildren();
    }
  };

  useEffect(() => {
    return () => {
      clearRecaptcha();
    };
  }, []);

  const executeBookingSave = async (verifiedPhone?: string | null) => {
    if (!user || !selectedService) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createCustomerBookingTransaction({
        customerUid: user.uid,
        deviceId,
        name: customerName,
        phone: customerPhone,
        verifiedPhoneNumber: shopConfig.smsVerificationEnabled
          ? verifiedPhone || verifiedPhoneOverride || user.phoneNumber || auth.currentUser?.phoneNumber || null
          : undefined,
        serviceId: selectedService.id,
        hasScrub: withScrub,
        dateStr: selectedDateStr,
        startMin: selectedMinutes,
      });
      setShowWarningScreen(false);
      setShowSmsModal(false);
      setGoalBooking(created);
      playGoalCelebrationSound(muted);
      triggerHaptic([50, 40, 120]);
    } catch (err) {
      setShowWarningScreen(false);
      setShowSmsModal(false);
      if (err instanceof BookingBusinessError) {
        setSubmitError(err.message);
      } else {
        setSubmitError('تعذر إتمام الحجز الآن. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendSmsCode = async () => {
    setSmsError(null);
    setSmsSuccess(null);
    setSubmitError(null);

    if (!auth.currentUser) {
      setSmsError('يرجى الانتظار ريثما يكتمل تهيئة الجلسة.');
      return;
    }

    if (isAuthorizedBarberUid(auth.currentUser.uid)) {
      setSmsError(
        'أنت مسجّل الدخول بحساب الإدارة حالياً. لاختبار تأكيد SMS كزبون، سجّل الخروج من لوحة الإدارة أو استخدم نافذة تصفح خاصة.'
      );
      return;
    }

    const parsed = parseTurkishMobilePhone(customerPhone);
    if (!parsed.valid) {
      setSmsError(parsed.error);
      return;
    }

    if (resendCooldown > 0) {
      return;
    }

    if (!recaptchaContainerRef.current) {
      setSmsError('تعذر تجهيز التحقق الأمني reCAPTCHA. أعد تحميل الصفحة.');
      return;
    }

    setSendingOtp(true);
    try {
      clearRecaptcha();
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerRef.current, {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;
      await verifier.render();

      const result = await linkWithPhoneNumber(auth.currentUser, parsed.e164, verifier);
      setConfirmationResult(result);
      setOtpCode('');
      setResendCooldown(60);
      setSmsSuccess(`تم إرسال رمز التأكيد إلى ${parsed.local}. أدخل الرمز المكون من 6 أرقام.`);
    } catch (err) {
      clearRecaptcha();
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/provider-already-linked' && auth.currentUser?.phoneNumber) {
        await auth.currentUser.getIdToken(true).catch(() => {});
        setVerifiedPhoneOverride(auth.currentUser.phoneNumber);
        setSmsSuccess('رقم هاتفك مؤكد مسبقاً على هذا الجهاز.');
        await executeBookingSave(auth.currentUser.phoneNumber);
      } else if (code === 'auth/credential-already-in-use') {
        setSmsError('هذا الرقم مؤكد مسبقاً على جهاز أو جلسة أخرى.');
      } else if (code === 'auth/invalid-phone-number') {
        setSmsError('رقم الهاتف غير صالح. يُسمح بأرقام الجوال التركية فقط (+905XXXXXXXXX).');
      } else if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') {
        setSmsError('تم تجاوز عدد المحاولات المسموح. انتظر قليلاً ثم حاول مجدداً.');
        setResendCooldown(60);
      } else if (code === 'auth/operation-not-allowed') {
        setSmsError('خدمة تأكيد SMS (Phone Auth) غير مفعّلة بعد في Firebase Console.');
      } else if (code === 'auth/billing-not-enabled') {
        setSmsError('إرسال رسائل SMS يتطلب تفعيل خطة Blaze في Firebase Console.');
      } else if (code === 'auth/captcha-check-failed' || code === 'auth/invalid-app-credential') {
        setSmsError('تعذر اجتياز التحقق الأمني reCAPTCHA. تأكد من إعدادات النطاق وحاول مجدداً.');
      } else if (code === 'auth/unauthorized-domain') {
        setSmsError('هذا النطاق غير مضاف ضمن النطاقات المصرح بها (Authorized domains) في Firebase Console.');
      } else {
        setSmsError('تعذر إرسال رمز التأكيد عبر SMS. تأكد من الرقم وحاول مجدداً.');
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifySmsCode = async () => {
    if (!confirmationResult) return;
    setSmsError(null);
    setSmsSuccess(null);
    setSubmitError(null);

    const cleanCode = otpCode.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setSmsError('يرجى إدخال رمز التأكيد المكون من 6 أرقام.');
      return;
    }

    setVerifyingOtp(true);
    try {
      const cred = await confirmationResult.confirm(cleanCode);
      await cred.user.getIdToken(true);
      const parsedFallback = parseTurkishMobilePhone(customerPhone);
      const verifiedE164 =
        cred.user.phoneNumber || (parsedFallback.valid ? parsedFallback.e164 : null);
      if (verifiedE164) {
        setVerifiedPhoneOverride(verifiedE164);
      }
      setConfirmationResult(null);
      setOtpCode('');
      clearRecaptcha();
      setSmsSuccess('تم تأكيد رقمك بنجاح على هذا الجهاز!');
      await executeBookingSave(verifiedE164);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/invalid-verification-code') {
        setSmsError('الرمز المدخل غير صحيح. تحقق من الرسالة وأعد المحاولة.');
      } else if (code === 'auth/code-expired') {
        setSmsError('انتهت صلاحية الرمز. اطلب إرسال رمز جديد.');
        setConfirmationResult(null);
      } else if (code === 'auth/credential-already-in-use') {
        setSmsError('هذا الرقم مرتبط مسبقاً بحساب آخر.');
      } else {
        setSmsError('تعذر تأكيد الرمز. حاول مجدداً.');
      }
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleOpenWarning = () => {
    setSubmitError(null);
    if (customerName.trim().length < 2) {
      setSubmitError('يرجى كتابة اسمك الكامل.');
      return;
    }
    if (shopConfig.smsVerificationEnabled) {
      const parsed = parseTurkishMobilePhone(customerPhone);
      if (!parsed.valid) {
        setSubmitError(parsed.error);
        return;
      }
      if (verifiedTurkishPhone && parsed.e164 !== verifiedTurkishPhone.e164) {
        setSubmitError('يجب أن يطابق رقم الحجز الرقم المؤكد عبر SMS.');
        return;
      }
    } else if (!isValidPhone(customerPhone)) {
      setSubmitError('يرجى كتابة رقم هاتف صحيح.');
      return;
    }
    if (!availability.available) {
      setSubmitError(`الوقت المختار غير متاح (${availability.message}).`);
      return;
    }
    triggerHaptic(20);
    setShowWarningScreen(true);
  };

  const handleConfirmBooking = async () => {
    if (!user || !selectedService) return;
    if (shopConfig.smsVerificationEnabled) {
      const parsed = parseTurkishMobilePhone(customerPhone);
      if (!parsed.valid) {
        setShowWarningScreen(false);
        setSubmitError(parsed.error);
        return;
      }
      if (!verifiedTurkishPhone || verifiedTurkishPhone.e164 !== parsed.e164) {
        setShowWarningScreen(false);
        setSmsError(null);
        setSmsSuccess(null);
        setConfirmationResult(null);
        setOtpCode('');
        clearRecaptcha();
        setShowSmsModal(true);
        return;
      }
    }
    await executeBookingSave();
  };

  const handleCancelActiveBooking = async () => {
    if (!activeBooking) return;
    setCancelling(true);
    try {
      await cancelCustomerBookingTransaction(activeBooking);
      setConfirmCancelOpen(false);
      setStep(1);
    } catch (err) {
      setSubmitError(
        err instanceof BookingBusinessError ? err.message : 'تعذر إلغاء الحجز حالياً.'
      );
    } finally {
      setCancelling(false);
    }
  };

  const mapsDirectionsUrl = useMemo(() => {
    const q = encodeURIComponent(shopConfig.address || shopConfig.shopName);
    return `https://www.google.com/maps/search/?api=1&query=${q}`;
  }, [shopConfig.address, shopConfig.shopName]);

  const shopWhatsAppUrl = useMemo(() => {
    const wa90 = formatWhatsApp90(shopConfig.whatsappNumber || '');
    return wa90 ? `https://wa.me/${wa90}` : null;
  }, [shopConfig.whatsappNumber]);

  const stepLabels = [
    { num: 1 as const, label: 'الخدمة' },
    { num: 2 as const, label: 'اليوم' },
    { num: 3 as const, label: 'الساعة' },
    { num: 4 as const, label: 'بياناتك' },
  ];

  return (
    <div dir="rtl" className="min-h-screen bg-[#060E22] text-slate-900 flex flex-col">
      {/* Stadium Night Hero Banner */}
      <header className="relative overflow-hidden border-b border-[#D4AF37]/30">
        <img
          src={STADIUM_IMG}
          alt="ملعب ليلي مضاء بأضواء ملكية"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-[#060E22]/80 via-[#0A1633]/75 to-[#060E22]"
          aria-hidden="true"
        />
        {/* Subtle floodlight sheen */}
        <div
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[540px] h-[220px] rounded-full bg-[#F3D37A]/15 blur-3xl animate-floodlight"
          aria-hidden="true"
        />

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-7">
          {/* Clean Top Bar (Zero links or hints to barber panel) */}
          <div className="flex items-center justify-between gap-4 mb-5">
            <div className="flex items-center gap-2.5 text-white min-w-0">
              <RoyalCrownIcon className="w-7 h-7 shrink-0" />
              <div className="min-w-0">
                <div className="font-display font-extrabold text-lg sm:text-xl truncate">
                  {shopConfig.shopName}
                </div>
                <div className="text-xs text-[#F3D37A] font-semibold truncate">
                  الحلاق: {shopConfig.barberName}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 backdrop-blur-sm transition-colors shrink-0"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-rose-300" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#F3D37A]" />
              )}
              <span className="hidden sm:inline">{muted ? 'صامت' : 'الصوت'}</span>
            </button>
          </div>

          {/* Shop Address + Directions + Optional WhatsApp */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 bg-[#060E22]/70 border border-[#D4AF37]/30 rounded-2xl px-4 py-3 backdrop-blur-sm">
            <div className="flex items-center gap-2 text-sm text-slate-100 min-w-0">
              <MapPin className="w-4 h-4 text-[#F3D37A] shrink-0" />
              <span className="truncate font-medium">{shopConfig.address}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {shopWhatsAppUrl && (
                <a
                  href={shopWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>راسلنا واتساب</span>
                </a>
              )}
              <a
                href={mapsDirectionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#D4AF37] hover:bg-[#E5C453] text-[#060E22] text-sm font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Navigation className="w-4 h-4" />
                <span>الاتجاهات</span>
              </a>
            </div>
          </div>

          {/* Hero Identity */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-3">
                <BouncingFootball className="w-11 h-11 shrink-0" />
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#F3D37A]">
                    هلا مدريد · حجز دور فوري
                  </p>
                  <h1 className="text-3xl sm:text-4xl font-extrabold font-display royal-gold-shimmer">
                    احجز دورك بثوانٍ
                  </h1>
                </div>
              </div>
              <p className="text-sm text-slate-200 max-w-xl">
                بتوقيت إسطنبول ({formatMinutes12h(nowIstanbul.minutesSinceMidnight)}) · دوام المحل من{' '}
                {formatMinutes12h(shopConfig.openMinutes)} إلى{' '}
                {formatMinutes12h(shopConfig.closeMinutes)}
              </p>
            </div>

            {shopConfig.eidMode && (
              <div className="self-start sm:self-center bg-[#D4AF37]/20 border border-[#D4AF37]/60 text-[#FFF4C4] px-4 py-2.5 rounded-xl text-sm font-bold">
                وضع العيد مفعّل: السنفرة والغسيل متوقفة مؤقتاً
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Primary Column */}
        <section className="lg:col-span-8 space-y-5">
          {anonError && (
            <div className="bg-amber-50 border-2 border-amber-400 text-amber-950 rounded-2xl p-5 space-y-2">
              <div className="flex items-center gap-2 font-bold text-base">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <span>تنبيه إعداد المصادقة</span>
              </div>
              <p className="text-sm leading-relaxed">{anonError}</p>
            </div>
          )}

          {!authReady || loadingBooking ? (
            <div className="bg-white rounded-3xl p-8 text-center shadow-xl border border-slate-200 space-y-3">
              <BouncingFootball className="w-12 h-12 mx-auto" />
              <p className="text-base font-bold text-[#0A1633]">جارٍ تجهيز جدول المواعيد...</p>
            </div>
          ) : activeBooking ? (
            /* ================= ACTIVE TICKET VIEW ================= */
            <div className="bg-white rounded-3xl shadow-2xl border-2 border-[#D4AF37] overflow-hidden">
              <div className="bg-gradient-to-l from-[#0A1633] to-[#122657] text-white p-6 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#F3D37A]">بطاقة الحجز الملكية</p>
                  <h2 className="text-2xl font-extrabold font-display mt-0.5">
                    {activeBooking.status === 'in_progress' ? 'دورك الآن على الكرسي!' : 'حجزك مؤكد'}
                  </h2>
                </div>
                <div className="text-left">
                  <div className="text-xs text-slate-300">رقم الدور</div>
                  <div className="text-3xl font-extrabold text-[#F3D37A] tabular-nums">
                    #{activeBooking.queueNumber}
                  </div>
                </div>
              </div>

              <div className="p-6 space-y-5">
                {/* Late Barber Expected Time Alert */}
                {activeBooking.status === 'waiting' && queueProjection?.isDelayed && (
                  <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-4 flex items-center gap-3 text-amber-950">
                    <Clock className="w-6 h-6 text-amber-600 shrink-0" />
                    <div>
                      <div className="font-extrabold text-base">
                        دورك المتوقع الساعة {formatMinutes12h(queueProjection.expectedStartMin)}
                      </div>
                      <div className="text-xs text-amber-800 mt-0.5">
                        يوجد تأخير بسيط في الدور الحالي، يتم تحديث الوقت لحظياً.
                      </div>
                    </div>
                  </div>
                )}

                {/* Queue Position Summary */}
                {activeBooking.status === 'waiting' && queueProjection && (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-slate-700">حالة الطابور الآن</span>
                    <span className="text-base font-extrabold text-[#0A1633]">
                      {queueProjection.aheadCount === 0
                        ? 'أنت التالي مباشرة!'
                        : queueProjection.aheadCount === 1
                        ? 'قبلك زبون واحد فقط'
                        : `قبلك ${queueProjection.aheadCount} زبائن`}
                    </span>
                  </div>
                )}

                {/* 4-Digit Verification Code + Time */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-[#0A1633] text-white rounded-2xl p-5 text-center space-y-1">
                    <div className="text-xs text-[#F3D37A] font-semibold">الرمز السري للحضور</div>
                    <div className="text-4xl font-extrabold tracking-[0.25em] tabular-nums">
                      {activeBooking.code4}
                    </div>
                    <div className="text-xs text-slate-300">أعطِ هذا الرمز للحلاق عند وصولك</div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-2.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-500">اليوم</span>
                      <span className="font-bold text-slate-900">
                        {formatDateAr(activeBooking.dateStr, nowIstanbul.dateStr, nowIstanbul.tomorrowStr)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-500">الوقت</span>
                      <span className="font-extrabold text-[#0A1633] tabular-nums">
                        من {formatMinutes12h(activeBooking.startMin)} إلى{' '}
                        {formatMinutes12h(activeBooking.endMin)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-500">الخدمة</span>
                      <span className="font-bold text-slate-900">{activeBooking.serviceName}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm pt-2 border-t border-slate-200">
                      <span className="text-slate-500">السعر</span>
                      <span className="text-lg font-extrabold text-[#9B720C] tabular-nums">
                        {activeBooking.price} ليرة تركية
                      </span>
                    </div>
                  </div>
                </div>

                {/* In-page Turn Alert Notice */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs text-slate-600 leading-relaxed">
                  أبقِ هذه الصفحة مفتوحة ليصلك تنبيه <strong className="text-[#0A1633]">"قرّب دورك"</strong> بالصوت والاهتزاز فور بقاء زبون واحد قبلك.
                </div>

                {/* Cancel Action */}
                {activeBooking.status === 'waiting' && (
                  <div className="pt-2">
                    {!confirmCancelOpen ? (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelOpen(true)}
                        className="w-full min-h-[48px] rounded-xl border-2 border-rose-200 text-rose-700 font-bold text-base hover:bg-rose-50 active:scale-[0.98] transition-all"
                      >
                        إلغاء الحجز
                      </button>
                    ) : (
                      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 space-y-3">
                        <p className="text-sm font-bold text-rose-950 text-center">
                          هل أنت متأكد من إلغاء حجزك؟
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={handleCancelActiveBooking}
                            disabled={cancelling}
                            className="min-h-[48px] rounded-xl bg-rose-600 text-white font-bold text-sm hover:bg-rose-700"
                          >
                            {cancelling ? 'جارٍ الإلغاء...' : 'نعم، إلغاء الحجز'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelOpen(false)}
                            className="min-h-[48px] rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-sm hover:bg-slate-50"
                          >
                            تراجع
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : activeBanUntilStr ? (
            /* ================= BLOCKED USER VIEW ================= */
            <div className="bg-white rounded-3xl shadow-2xl border-2 border-rose-400 p-7 sm:p-9 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-100 flex items-center justify-center">
                <Ban className="w-9 h-9 text-rose-600" />
              </div>
              <h2 className="text-2xl font-extrabold font-display text-rose-900">
                الحجز غير متاح حالياً
              </h2>
              <p className="text-lg font-extrabold text-rose-700 leading-relaxed">
                لا يمكنك الحجز حتى {formatBanDateAr(activeBanUntilStr)}
              </p>
              <p className="text-sm text-slate-600">
                للاستفسار يرجى التواصل مع المحل مباشرة.
              </p>
            </div>
          ) : (
            /* ================= BOOKING WIZARD ================= */
            <div className="bg-white rounded-3xl shadow-2xl border border-[#D4AF37]/30 overflow-hidden">
              {/* Step Indicator */}
              <div className="bg-[#0A1633] px-4 sm:px-6 py-4 grid grid-cols-4 gap-2">
                {stepLabels.map((item) => {
                  const isActive = step === item.num;
                  const isDone = step > item.num;
                  return (
                    <button
                      key={item.num}
                      type="button"
                      onClick={() => {
                        if (item.num <= step) setStep(item.num);
                      }}
                      disabled={item.num > step}
                      className={`min-h-[44px] rounded-xl px-2 py-1.5 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                        isActive
                          ? 'bg-[#D4AF37] text-[#060E22]'
                          : isDone
                          ? 'bg-white/15 text-[#F3D37A] hover:bg-white/20'
                          : 'bg-white/5 text-slate-400 cursor-default'
                      }`}
                    >
                      <span className="tabular-nums">{item.num}.</span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="p-5 sm:p-7 space-y-6">
                {submitError && (
                  <div className="bg-rose-50 border-2 border-rose-300 text-rose-900 rounded-2xl p-4 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                    <span className="text-sm font-bold leading-relaxed">{submitError}</span>
                  </div>
                )}

                {/* STEP 1: Service Selection */}
                {step === 1 && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                        اختر الخدمة المطلوبة
                      </h2>
                      <p className="text-sm text-slate-600 mt-1">
                        اضغط على الخدمة للمتابعة
                      </p>
                    </div>

                    <div className="space-y-3">
                      {activeServices.map((service) => {
                        const selected = selectedService?.id === service.id;
                        return (
                          <button
                            key={service.id}
                            type="button"
                            onClick={() => {
                              triggerHaptic(15);
                              setSelectedServiceId(service.id);
                              setHasUserPickedTime(false);
                            }}
                            className={`w-full min-h-[76px] p-4 rounded-2xl border-2 text-right flex items-center justify-between gap-4 transition-all active:scale-[0.99] ${
                              selected
                                ? 'border-[#D4AF37] bg-[#0A1633] text-white shadow-lg'
                                : 'border-slate-200 bg-slate-50 hover:border-slate-300 text-slate-900'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                                  selected ? 'bg-[#D4AF37] text-[#060E22]' : 'bg-white border border-slate-200 text-[#0A1633]'
                                }`}
                              >
                                <Scissors className="w-5 h-5" />
                              </div>
                              <div>
                                <div className="text-lg font-extrabold font-display">{service.name}</div>
                                <div
                                  className={`text-xs mt-0.5 ${
                                    selected ? 'text-slate-300' : 'text-slate-500'
                                  }`}
                                >
                                  المدة: {formatDurationAr(service.durationMin)}
                                </div>
                              </div>
                            </div>

                            <div className="text-left shrink-0">
                              <div
                                className={`text-xl font-extrabold tabular-nums ${
                                  selected ? 'text-[#F3D37A]' : 'text-[#0A1633]'
                                }`}
                              >
                                {service.price} ليرة
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Optional Free Scrub & Wash */}
                    {selectedService?.allowsScrub && (
                      shopConfig.eidMode ? (
                        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm font-semibold">
                          ملاحظة: خدمة "سنفرة وغسيل رأس" متوقفة حالياً لتفعيل وضع العيد.
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(15);
                            setWithScrub((v) => !v);
                            setHasUserPickedTime(false);
                          }}
                          className={`w-full min-h-[64px] p-4 rounded-2xl border-2 flex items-center justify-between gap-3 transition-all ${
                            withScrub
                              ? 'border-[#D4AF37] bg-[#FFFBEB] text-[#0A1633]'
                              : 'border-slate-200 bg-white hover:border-slate-300 text-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-3 text-right">
                            <Sparkles
                              className={`w-5 h-5 shrink-0 ${
                                withScrub ? 'text-[#B8860B]' : 'text-slate-400'
                              }`}
                            />
                            <div>
                              <div className="font-bold text-base">سنفرة وغسيل رأس (مجاناً)</div>
                              <div className="text-xs text-slate-600">تضيف 15 دقيقة إضافية على الموعد</div>
                            </div>
                          </div>
                          <div
                            className={`w-7 h-7 rounded-lg border-2 flex items-center justify-center shrink-0 ${
                              withScrub
                                ? 'bg-[#0A1633] border-[#0A1633] text-[#F3D37A]'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {withScrub && <Check className="w-4 h-4" />}
                          </div>
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic(18);
                        setStep(2);
                      }}
                      className="w-full min-h-[54px] rounded-2xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-lg flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
                    >
                      <span>التالي: اختيار اليوم</span>
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                  </div>
                )}

                {/* STEP 2: Day Selection */}
                {step === 2 && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                        اختر اليوم
                      </h2>
                      <p className="text-sm text-slate-600 mt-1">
                        الحجز متاح لليوم أو غداً بتوقيت إسطنبول
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {[
                        {
                          key: nowIstanbul.dateStr,
                          title: 'اليوم',
                          subtitle: formatDateAr(nowIstanbul.dateStr, nowIstanbul.dateStr, nowIstanbul.tomorrowStr),
                          closed: todayClosed,
                        },
                        {
                          key: nowIstanbul.tomorrowStr,
                          title: 'غداً',
                          subtitle: formatDateAr(nowIstanbul.tomorrowStr, nowIstanbul.dateStr, nowIstanbul.tomorrowStr),
                          closed: tomorrowClosed,
                        },
                      ].map((day) => {
                        const active = selectedDateStr === day.key;
                        return (
                          <button
                            key={day.key}
                            type="button"
                            onClick={() => {
                              triggerHaptic(15);
                              setSelectedDateStr(day.key);
                              setHasUserPickedTime(false);
                            }}
                            className={`min-h-[96px] p-5 rounded-2xl border-2 text-right flex flex-col justify-between transition-all active:scale-[0.98] ${
                              active
                                ? 'border-[#D4AF37] bg-[#0A1633] text-white shadow-lg'
                                : 'border-slate-200 bg-slate-50 hover:border-slate-300 text-slate-900'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xl font-extrabold font-display">{day.title}</span>
                              <Calendar className={`w-5 h-5 ${active ? 'text-[#F3D37A]' : 'text-slate-400'}`} />
                            </div>
                            <div className="mt-2">
                              <div className={`text-xs ${active ? 'text-slate-300' : 'text-slate-600'}`}>
                                {day.subtitle}
                              </div>
                              {day.closed && (
                                <div className="text-xs font-bold text-rose-400 mt-1">
                                  عطلة / المحل مغلق
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="min-h-[52px] rounded-2xl border-2 border-slate-200 text-slate-700 font-bold text-base flex items-center justify-center gap-2 hover:bg-slate-50"
                      >
                        <ArrowRight className="w-5 h-5" />
                        <span>رجوع</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(18);
                          setStep(3);
                        }}
                        className="min-h-[52px] rounded-2xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
                      >
                        <span>التالي: الساعة</span>
                        <ArrowLeft className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 3: Alarm Time Wheel */}
                {step === 3 && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                        اختر الساعة
                      </h2>
                      <p className="text-sm text-slate-600 mt-1">
                        المدة المطلوبة: {formatDurationAr(totalDurationMin)} ·{' '}
                        {formatDateAr(selectedDateStr, nowIstanbul.dateStr, nowIstanbul.tomorrowStr)}
                      </p>
                    </div>

                    <AlarmTimeWheel
                      selectedMinutes={selectedMinutes}
                      onChangeMinutes={(m) => {
                        setHasUserPickedTime(true);
                        setSelectedMinutes(m);
                      }}
                      availability={availability}
                      nearestAvailable={nearestAvailable}
                      onPickNearest={() => {
                        if (nearestAvailable !== null) {
                          setHasUserPickedTime(true);
                          setSelectedMinutes(nearestAvailable);
                        }
                      }}
                    />

                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setStep(2)}
                        className="min-h-[52px] rounded-2xl border-2 border-slate-200 text-slate-700 font-bold text-base flex items-center justify-center gap-2 hover:bg-slate-50"
                      >
                        <ArrowRight className="w-5 h-5" />
                        <span>رجوع</span>
                      </button>
                      <button
                        type="button"
                        disabled={!availability.available}
                        onClick={() => {
                          triggerHaptic(18);
                          setStep(4);
                        }}
                        className="min-h-[52px] rounded-2xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <span>التالي: بياناتك</span>
                        <ArrowLeft className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 4: Name, Phone & Book */}
                {step === 4 && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                        الاسم ورقم الهاتف
                      </h2>
                      <p className="text-sm text-slate-600 mt-1">
                        موعدك: {formatMinutes12h(selectedMinutes)} إلى{' '}
                        {formatMinutes12h(selectedMinutes + totalDurationMin)} ({selectedService?.name})
                      </p>
                    </div>

                    <div className="space-y-4">
                      <label className="block space-y-1.5">
                        <span className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
                          <UserIcon className="w-4 h-4 text-[#0A1633]" />
                          <span>الاسم</span>
                        </span>
                        <input
                          type="text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="مثال: أحمد محمد"
                          maxLength={60}
                          className="w-full min-h-[52px] px-4 rounded-xl border-2 border-slate-200 focus:border-[#0A1633] focus:outline-none text-base font-semibold bg-slate-50"
                        />
                      </label>

                      <label className="block space-y-1.5">
                        <span className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
                          <Phone className="w-4 h-4 text-[#0A1633]" />
                          <span>
                            {shopConfig.smsVerificationEnabled
                              ? 'رقم الهاتف التركي (+90)'
                              : 'رقم الهاتف'}
                          </span>
                        </span>
                        <input
                          type="tel"
                          dir="ltr"
                          value={customerPhone}
                          onChange={(e) => {
                            if (shopConfig.smsVerificationEnabled && verifiedTurkishPhone) return;
                            setCustomerPhone(e.target.value);
                          }}
                          readOnly={Boolean(shopConfig.smsVerificationEnabled && verifiedTurkishPhone)}
                          placeholder="05XX XXX XX XX"
                          maxLength={20}
                          className={`w-full min-h-[52px] px-4 rounded-xl border-2 focus:outline-none text-base font-semibold text-right tabular-nums ${
                            shopConfig.smsVerificationEnabled && verifiedTurkishPhone
                              ? 'border-emerald-400 bg-emerald-50 text-emerald-950'
                              : 'border-slate-200 focus:border-[#0A1633] bg-slate-50'
                          }`}
                        />
                      </label>

                      {shopConfig.smsVerificationEnabled && verifiedTurkishPhone && (
                        <div className="flex items-center gap-2 text-emerald-800 bg-emerald-50 border border-emerald-300 rounded-xl px-3.5 py-2.5 text-xs font-extrabold">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>تم تأكيد هذا الرقم مسبقاً على جهازك ({verifiedTurkishPhone.local})</span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setStep(3)}
                        className="min-h-[54px] rounded-2xl border-2 border-slate-200 text-slate-700 font-bold text-base flex items-center justify-center gap-2 hover:bg-slate-50"
                      >
                        <ArrowRight className="w-5 h-5" />
                        <span>رجوع</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenWarning}
                        className="min-h-[54px] rounded-2xl bg-[#D4AF37] hover:bg-[#E5C453] text-[#060E22] font-extrabold text-xl shadow-lg active:scale-[0.98] transition-all"
                      >
                        احجز
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right Info Sidebar (Desktop 2-Column Balance & Mobile Info Cards) */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-[#0D1B3E] text-white rounded-3xl p-5 border border-[#D4AF37]/30 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold font-display text-[#F3D37A]">ملخص الصالون</h3>
              <RoyalCrownIcon className="w-5 h-5" />
            </div>

            <div className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between py-2 border-b border-white/10">
                <span className="text-slate-300">ساعات الدوام</span>
                <span className="font-bold tabular-nums">
                  {formatMinutes12h(shopConfig.openMinutes)} - {formatMinutes12h(shopConfig.closeMinutes)}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-white/10">
                <span className="text-slate-300">التوقيت المعتمد</span>
                <span className="font-bold">إسطنبول (12 ساعة)</span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-slate-300">الخدمة المختارة</span>
                <span className="font-bold text-[#F3D37A]">
                  {selectedService ? `${selectedService.name} (${selectedService.price} ليرة)` : '-'}
                </span>
              </div>
            </div>

            {selectedDayBreaks.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="text-xs font-bold text-[#F3D37A]">أوقات الراحة في اليوم المختار</div>
                <div className="space-y-1.5">
                  {selectedDayBreaks.map((br) => (
                    <div
                      key={br.id}
                      className="text-xs bg-white/5 rounded-xl px-3 py-2 flex items-center justify-between"
                    >
                      <span>{br.title}</span>
                      <span className="tabular-nums text-slate-300">
                        {formatMinutes12h(br.startMin)} - {formatMinutes12h(br.endMin)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="bg-[#0D1B3E]/80 text-slate-200 rounded-3xl p-5 border border-white/10 space-y-2 text-xs leading-relaxed">
            <div className="font-bold text-white flex items-center gap-1.5 text-sm">
              <Info className="w-4 h-4 text-[#F3D37A]" />
              <span>قواعد الحجز</span>
            </div>
            <p>• يُسمح بحجز فعّال واحد فقط لكل رقم هاتف.</p>
            <p>• إذا تأخرت أكثر من 5 دقائق عن موعدك يُلغى الحجز تلقائياً.</p>
            <p>• عدم الحضور مرتين يوقف إمكانية الحجز عن بُعد.</p>
          </div>
        </aside>
      </main>

      <footer className="border-t border-[#D4AF37]/20 bg-[#050B1C] py-5 px-4 text-center">
        <p className="text-sm font-semibold text-[#F3D37A] tracking-wide">
          {DEVELOPER_CREDIT}
        </p>
      </footer>

      {/* Big 5-Minute Delay Warning Modal Before Booking Confirmation */}
      {showWarningScreen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#040A1A]/90 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="تحذير الحضور"
        >
          <div className="w-full max-w-md bg-white rounded-3xl border-4 border-amber-400 p-6 text-center space-y-5 shadow-2xl">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-100 flex items-center justify-center">
              <AlertTriangle className="w-9 h-9 text-amber-600" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                تنبيه مهم قبل التأكيد
              </h2>
              <p className="text-lg font-extrabold text-rose-700 leading-relaxed">
                احضر بأسرع وقت. إذا تأخرت أكثر من 5 دقائق يُلغى حجزك
              </p>
              <p className="text-sm text-slate-600">
                الموعد: {formatMinutes12h(selectedMinutes)} إلى{' '}
                {formatMinutes12h(selectedMinutes + totalDurationMin)}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={handleConfirmBooking}
                disabled={submitting}
                className="min-h-[54px] rounded-2xl bg-[#0A1633] hover:bg-[#122452] text-[#F3D37A] font-extrabold text-lg active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {submitting ? 'جارٍ الحجز...' : 'موافق'}
              </button>
              <button
                type="button"
                onClick={() => setShowWarningScreen(false)}
                disabled={submitting}
                className="min-h-[54px] rounded-2xl border-2 border-slate-300 text-slate-700 font-bold text-lg hover:bg-slate-50 flex items-center justify-center gap-1.5"
              >
                <X className="w-5 h-5" />
                <span>رجوع</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SMS Verification Modal Screen Before Saving Booking */}
      {showSmsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-[#040A1A]/90 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="تأكيد رقم الهاتف عبر SMS"
        >
          <div className="w-full max-w-md bg-white rounded-3xl border-4 border-[#D4AF37] p-6 text-center space-y-5 shadow-2xl">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-[#0A1633] text-[#F3D37A] flex items-center justify-center">
              <ShieldCheck className="w-9 h-9" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-2xl font-extrabold font-display text-[#0A1633]">
                تأكيد رقم الهاتف عبر SMS
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                أكّد رقمك التركي لمرة واحدة فقط على هذا الجهاز قبل حفظ الحجز:
              </p>
              <p dir="ltr" className="text-lg font-extrabold text-[#0A1633] tabular-nums">
                {customerPhone}
              </p>
            </div>

            {smsError && (
              <div className="rounded-xl bg-rose-50 border border-rose-300 text-rose-800 p-3 text-xs font-bold text-right">
                {smsError}
              </div>
            )}
            {smsSuccess && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 p-3 text-xs font-bold text-right">
                {smsSuccess}
              </div>
            )}

            <div ref={recaptchaContainerRef} />

            {!confirmationResult ? (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={sendingOtp || resendCooldown > 0 || submitting}
                  onClick={handleSendSmsCode}
                  className="w-full min-h-[54px] rounded-2xl bg-[#0A1633] hover:bg-[#122452] disabled:opacity-50 text-[#F3D37A] font-extrabold text-base transition-all"
                >
                  {sendingOtp
                    ? 'جارٍ إرسال الرمز...'
                    : resendCooldown > 0
                    ? `انتظر ${resendCooldown} ثانية قبل الإرسال`
                    : 'إرسال رمز التأكيد (SMS)'}
                </button>
                <button
                  type="button"
                  disabled={sendingOtp || submitting}
                  onClick={() => {
                    clearRecaptcha();
                    setShowSmsModal(false);
                  }}
                  className="w-full min-h-[48px] rounded-2xl border-2 border-slate-300 text-slate-700 font-bold text-base hover:bg-slate-50"
                >
                  رجوع
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="أدخل رمز SMS (6 أرقام)"
                  className="w-full min-h-[54px] px-4 rounded-xl border-2 border-[#0A1633]/35 focus:border-[#0A1633] focus:outline-none text-center text-2xl font-extrabold tracking-[0.3em] bg-slate-50 tabular-nums"
                />
                <button
                  type="button"
                  disabled={verifyingOtp || submitting || otpCode.length !== 6}
                  onClick={handleVerifySmsCode}
                  className="w-full min-h-[54px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-base transition-all"
                >
                  {verifyingOtp || submitting ? 'جارٍ التأكيد والحجز...' : 'تأكيد وإتمام الحجز'}
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={sendingOtp || resendCooldown > 0 || verifyingOtp || submitting}
                    onClick={handleSendSmsCode}
                    className="min-h-[48px] rounded-xl border-2 border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 font-bold text-xs"
                  >
                    {resendCooldown > 0
                      ? `إعادة الإرسال (${resendCooldown} ث)`
                      : 'إعادة إرسال الرمز'}
                  </button>
                  <button
                    type="button"
                    disabled={verifyingOtp || submitting}
                    onClick={() => {
                      clearRecaptcha();
                      setConfirmationResult(null);
                      setOtpCode('');
                      setShowSmsModal(false);
                    }}
                    className="min-h-[48px] rounded-xl border-2 border-slate-300 text-slate-700 font-bold text-sm hover:bg-slate-50"
                  >
                    رجوع
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Goal Celebration Overlay */}
      <GoalCelebrationModal
        open={Boolean(goalBooking)}
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        onClose={() => setGoalBooking(null)}
        queueNumber={goalBooking?.queueNumber ?? 1}
        code4={goalBooking?.code4 ?? '0000'}
      />

      {/* Turn Approaching Overlay */}
      <TurnApproachingOverlay
        open={shouldShowTurnApproaching}
        expectedStartMin={queueProjection?.expectedStartMin ?? activeBooking?.startMin ?? 600}
        queueNumber={activeBooking?.queueNumber ?? 1}
        onDismiss={() => {
          if (activeBooking) setDismissedTurnAlertForId(activeBooking.id);
        }}
      />
    </div>
  );
};
