import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Transaction,
} from 'firebase/firestore';
import type {
  BlockedUser,
  Booking,
  BreakItem,
  DaySchedule,
  DeviceLock,
  PhoneLock,
  RemindersConfig,
  ServiceItem,
  ShopBreaksDoc,
  ShopConfig,
  SlotEntry,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  checkSlotAvailability,
  findNearestAvailableSlot,
  formatBanDateAr,
  getIstanbulDateAfterDays,
  getIstanbulNow,
  isValidPhone,
  normalizePhone,
  parseTurkishMobilePhone,
  sha256Hex,
} from './istanbulTime';

export const AUTHORIZED_BARBER_UIDS = [
  'lXjk1FSwpfVpMd76PemMkz0LDGT2',
] as const;

export const DEVELOPER_UID = 'lXjk1FSwpfVpMd76PemMkz0LDGT2';

export const DEVELOPER_CREDIT = 'المطور الأساسي: عبد الواحد المهباش';

export function isAuthorizedBarberUid(uid?: string | null): boolean {
  if (!uid) return false;
  return (AUTHORIZED_BARBER_UIDS as readonly string[]).includes(uid.trim());
}

export function isDeveloperUid(uid?: string | null): boolean {
  if (!uid) return false;
  return uid.trim() === DEVELOPER_UID;
}

export const DEFAULT_SERVICES: ServiceItem[] = [
  { id: 'hair', name: 'شعر', durationMin: 20, price: 350, allowsScrub: true, active: true },
  { id: 'hair_beard', name: 'شعر + دقن', durationMin: 35, price: 500, allowsScrub: true, active: true },
  { id: 'groom', name: 'حلاقة عريس', durationMin: 80, price: 1500, allowsScrub: false, active: true },
];

export const DEFAULT_REMINDERS_CONFIG: RemindersConfig = {
  enabled: false,
  afterDays: 15,
  message: 'صار لك أسبوعين، شعرك طوّل؟ ✂️ الكرسي فاضي',
  pushNotification: true,
  walletPass: false,
};

export function normalizeRemindersConfig(raw?: Partial<RemindersConfig> | null): RemindersConfig {
  const rawDays =
    typeof raw?.afterDays === 'number' && Number.isFinite(raw.afterDays)
      ? Math.round(raw.afterDays)
      : DEFAULT_REMINDERS_CONFIG.afterDays;
  const afterDays = Math.min(365, Math.max(1, rawDays));
  const rawMsg = typeof raw?.message === 'string' ? raw.message.slice(0, 200) : '';
  const message = rawMsg.trim().length > 0 ? rawMsg.trim() : DEFAULT_REMINDERS_CONFIG.message;

  return {
    enabled: Boolean(raw?.enabled),
    afterDays,
    message,
    pushNotification: raw?.pushNotification === undefined ? true : Boolean(raw.pushNotification),
    walletPass: Boolean(raw?.walletPass),
  };
}

export const DEFAULT_SHOP_CONFIG: ShopConfig = {
  shopName: '[اكتب اسم المحل]',
  barberName: '[اكتب اسم الحلاق]',
  address: '[اكتب العنوان]',
  openMinutes: 600, // 10:00 AM
  closeMinutes: 1320, // 10:00 PM
  closedWeekdays: [],
  closedDates: [],
  eidMode: false,
  whatsappNumber: '',
  smsVerificationEnabled: false,
  reminders: DEFAULT_REMINDERS_CONFIG,
  services: DEFAULT_SERVICES,
};

export class BookingBusinessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BookingBusinessError';
  }
}

function generateBookingId(): string {
  const rand = crypto.getRandomValues(new Uint32Array(2));
  return `bk_${Date.now()}_${rand[0].toString(36)}${rand[1].toString(36)}`;
}

function generateCode4(): string {
  const buf = crypto.getRandomValues(new Uint32Array(1));
  return String(1000 + (buf[0] % 9000));
}

function isFirestorePermissionError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return msg.includes('missing or insufficient permissions') || msg.includes('permission-denied');
}

export function normalizeShopConfig(raw?: Partial<ShopConfig> | null): ShopConfig {
  return {
    shopName: raw?.shopName?.trim() || DEFAULT_SHOP_CONFIG.shopName,
    barberName: raw?.barberName?.trim() || DEFAULT_SHOP_CONFIG.barberName,
    address: raw?.address?.trim() || DEFAULT_SHOP_CONFIG.address,
    openMinutes: typeof raw?.openMinutes === 'number' ? raw.openMinutes : DEFAULT_SHOP_CONFIG.openMinutes,
    closeMinutes: typeof raw?.closeMinutes === 'number' ? raw.closeMinutes : DEFAULT_SHOP_CONFIG.closeMinutes,
    closedWeekdays: Array.isArray(raw?.closedWeekdays) ? raw.closedWeekdays : [],
    closedDates: Array.isArray(raw?.closedDates) ? raw.closedDates : [],
    eidMode: Boolean(raw?.eidMode),
    whatsappNumber: typeof raw?.whatsappNumber === 'string' ? raw.whatsappNumber.trim() : '',
    smsVerificationEnabled: Boolean(raw?.smsVerificationEnabled),
    reminders: normalizeRemindersConfig(raw?.reminders),
    services: Array.isArray(raw?.services) && raw.services.length > 0 ? raw.services : DEFAULT_SERVICES,
  };
}

export async function seedInitialBarberConfig(): Promise<void> {
  const settingsRef = doc(db, 'shop_config', 'settings');
  const breaksRef = doc(db, 'shop_config', 'breaks');

  try {
    const [sSnap, bSnap] = await Promise.all([getDoc(settingsRef), getDoc(breaksRef)]);

    if (!sSnap.exists()) {
      await setDoc(settingsRef, {
        ...DEFAULT_SHOP_CONFIG,
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = sSnap.data() as Partial<ShopConfig>;
      if (!existing.shopName || !existing.barberName || !existing.address) {
        await setDoc(settingsRef, {
          ...normalizeShopConfig(existing),
          updatedAt: serverTimestamp(),
        });
      } else if (!existing.reminders) {
        await updateDoc(settingsRef, {
          reminders: DEFAULT_REMINDERS_CONFIG,
          updatedAt: serverTimestamp(),
        });
      }
    }
    if (!bSnap.exists()) {
      await setDoc(breaksRef, {
        items: [],
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'shop_config');
  }
}

export interface CreateCustomerBookingInput {
  customerUid: string;
  deviceId: string;
  name: string;
  phone: string;
  verifiedPhoneNumber?: string | null;
  serviceId: string;
  hasScrub: boolean;
  dateStr: string;
  startMin: number;
}

export async function createCustomerBookingTransaction(
  input: CreateCustomerBookingInput
): Promise<Booking> {
  const cleanName = input.name.trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    throw new BookingBusinessError('يرجى كتابة الاسم بشكل صحيح (من حرفين إلى 60 حرفاً).');
  }
  if (!isValidPhone(input.phone)) {
    throw new BookingBusinessError('يرجى كتابة رقم هاتف صحيح.');
  }

  let normalizedPhone = normalizePhone(input.phone);
  if (input.verifiedPhoneNumber) {
    const parsedInput = parseTurkishMobilePhone(input.phone);
    if (parsedInput.valid) {
      normalizedPhone = parsedInput.local;
    }
  }
  const phoneHash = await sha256Hex(normalizedPhone);
  const deviceId = input.deviceId && /^[a-zA-Z0-9_-]{1,128}$/.test(input.deviceId)
    ? input.deviceId
    : 'dev_fallback_device';
  const bookingId = generateBookingId();
  const code4 = generateCode4();
  const nowIstanbul = getIstanbulNow();
  const nowMs = Date.now();

  const settingsRef = doc(db, 'shop_config', 'settings');
  const breaksRef = doc(db, 'shop_config', 'breaks');
  const dayRef = doc(db, 'day_schedules', input.dateStr);
  const phoneLockRef = doc(db, 'phone_locks', phoneHash);
  const deviceLockRef = doc(db, 'device_locks', deviceId);
  const uidLockRef = doc(db, 'device_locks', input.customerUid);
  const bookingRef = doc(db, 'bookings', bookingId);

  try {
    const createdBooking = await runTransaction(db, async (tx: Transaction) => {
      const [settingsSnap, breaksSnap, daySnap, phoneSnap, deviceSnap, uidSnap] = await Promise.all([
        tx.get(settingsRef),
        tx.get(breaksRef),
        tx.get(dayRef),
        tx.get(phoneLockRef),
        tx.get(deviceLockRef),
        tx.get(uidLockRef),
      ]);

      // 0. Check device & UID bans first
      for (const lockSnap of [deviceSnap, uidSnap]) {
        if (lockSnap.exists()) {
          const dLock = lockSnap.data() as DeviceLock;
          if (dLock.blockedUntilMs > nowMs) {
            throw new BookingBusinessError(
              `لا يمكنك الحجز حتى ${formatBanDateAr(dLock.blockedUntilStr)}`
            );
          }
        }
      }

      const shopConfig: ShopConfig = settingsSnap.exists()
        ? (settingsSnap.data() as ShopConfig)
        : DEFAULT_SHOP_CONFIG;

      if (Boolean(shopConfig.smsVerificationEnabled)) {
        const parsedPhone = parseTurkishMobilePhone(input.phone);
        if (!parsedPhone.valid) {
          throw new BookingBusinessError(parsedPhone.error);
        }
        const verifiedParsed = input.verifiedPhoneNumber
          ? parseTurkishMobilePhone(input.verifiedPhoneNumber)
          : null;
        if (!verifiedParsed || !verifiedParsed.valid) {
          throw new BookingBusinessError('يجب تأكيد رقم هاتفك التركي عبر SMS أولاً قبل إتمام الحجز.');
        }
        if (parsedPhone.e164 !== verifiedParsed.e164 || normalizedPhone !== parsedPhone.local) {
          throw new BookingBusinessError('يجب أن يطابق رقم الحجز الرقم المؤكد عبر SMS.');
        }
      }

      const breaks: BreakItem[] = breaksSnap.exists()
        ? ((breaksSnap.data() as ShopBreaksDoc).items || [])
        : [];
      const daySchedule: DaySchedule | null = daySnap.exists()
        ? (daySnap.data() as DaySchedule)
        : null;

      const service = shopConfig.services.find((s) => s.id === input.serviceId && s.active);
      if (!service) {
        throw new BookingBusinessError('الخدمة المختارة غير متوفرة حالياً.');
      }

      const applyScrub = Boolean(input.hasScrub && service.allowsScrub && !shopConfig.eidMode);
      const durationMin = service.durationMin + (applyScrub ? 15 : 0);
      const endMin = input.startMin + durationMin;

      // 1. Check phone ban, no-show counter & active booking lock
      let existingNoShow = 0;
      if (phoneSnap.exists()) {
        const lock = phoneSnap.data() as PhoneLock;
        const blockedUntilMs = lock.blockedUntilMs || 0;
        if (blockedUntilMs > nowMs) {
          throw new BookingBusinessError(
            `لا يمكنك الحجز حتى ${formatBanDateAr(lock.blockedUntilStr || '')}`
          );
        }
        // If a timed ban existed and has now expired, reset noShowCount cleanly
        existingNoShow = blockedUntilMs > 0 && blockedUntilMs <= nowMs ? 0 : lock.noShowCount || 0;
        if (existingNoShow >= 2) {
          throw new BookingBusinessError(
            'عذراً، تم إيقاف الحجز عن بُعد لهذا الرقم بسبب عدم الحضور مرتين.'
          );
        }
        if (lock.activeBookingId) {
          throw new BookingBusinessError(
            'يوجد حجز فعّال بالفعل لهذا الرقم. حجز واحد فقط مسموح لكل رقم هاتف.'
          );
        }
      }

      // 2. Check slot availability atomically
      const avail = checkSlotAvailability({
        dateStr: input.dateStr,
        startMin: input.startMin,
        durationMin,
        shopConfig,
        breaks,
        daySchedule,
        nowIstanbul,
      });

      if (!avail.available) {
        throw new BookingBusinessError(`عذراً، لا يمكن إتمام الحجز: ${avail.message}`);
      }

      const queueNumber = daySchedule ? daySchedule.nextQueueNumber : 1;
      const newSlot: SlotEntry = {
        s: input.startMin,
        e: endMin,
        st: 'waiting',
        q: queueNumber,
      };

      const nextSlots: Record<string, SlotEntry> = {
        ...(daySchedule?.slots || {}),
        [bookingId]: newSlot,
      };

      const bookingData: Omit<Booking, 'id'> = {
        customerUid: input.customerUid,
        deviceId,
        name: cleanName,
        phone: normalizedPhone,
        phoneHash,
        code4,
        queueNumber,
        serviceId: service.id,
        serviceName: applyScrub ? `${service.name} + سنفرة وغسيل` : service.name,
        hasScrub: applyScrub,
        durationMin,
        price: service.price,
        dateStr: input.dateStr,
        startMin: input.startMin,
        endMin,
        actualStartMin: -1,
        status: 'waiting',
        isWalkIn: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      tx.set(bookingRef, bookingData);
      tx.set(dayRef, {
        dateStr: input.dateStr,
        nextQueueNumber: queueNumber + 1,
        lastChangedBookingId: bookingId,
        slots: nextSlots,
        updatedAt: serverTimestamp(),
      });
      tx.set(phoneLockRef, {
        activeBookingId: bookingId,
        activeDateStr: input.dateStr,
        noShowCount: existingNoShow,
        lastUid: input.customerUid,
        lastDeviceId: deviceId,
        blockedUntilMs: 0,
        blockedUntilStr: '',
        updatedAt: serverTimestamp(),
      });

      return { id: bookingId, ...bookingData } as Booking;
    });

    return createdBooking;
  } catch (err) {
    if (err instanceof BookingBusinessError) {
      throw err;
    }
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, `bookings/${bookingId}`);
    }
    throw err;
  }
}

export async function cancelCustomerBookingTransaction(booking: Booking): Promise<void> {
  const bookingRef = doc(db, 'bookings', booking.id);
  const dayRef = doc(db, 'day_schedules', booking.dateStr);
  const phoneLockRef = doc(db, 'phone_locks', booking.phoneHash);

  try {
    await runTransaction(db, async (tx: Transaction) => {
      const [bSnap, dSnap, pSnap] = await Promise.all([
        tx.get(bookingRef),
        tx.get(dayRef),
        tx.get(phoneLockRef),
      ]);

      if (!bSnap.exists()) {
        throw new BookingBusinessError('الحجز غير موجود.');
      }
      const current = bSnap.data() as Omit<Booking, 'id'>;
      if (current.status !== 'waiting') {
        throw new BookingBusinessError('لا يمكن إلغاء هذا الحجز بعد بدء التنفيذ أو إنهائه.');
      }

      const dayData = dSnap.data() as DaySchedule;
      const updatedSlots = { ...dayData.slots };
      if (updatedSlots[booking.id]) {
        updatedSlots[booking.id] = {
          ...updatedSlots[booking.id],
          st: 'cancelled',
        };
      }

      tx.update(bookingRef, {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });

      tx.update(dayRef, {
        lastChangedBookingId: booking.id,
        slots: updatedSlots,
        updatedAt: serverTimestamp(),
      });

      if (pSnap.exists()) {
        const lock = pSnap.data() as PhoneLock;
        tx.update(phoneLockRef, {
          activeBookingId: '',
          activeDateStr: '',
          noShowCount: lock.noShowCount,
          lastUid: current.customerUid,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    if (err instanceof BookingBusinessError) throw err;
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
    }
    throw err;
  }
}

export async function startBookingTransaction(
  booking: Booking,
  currentInProgress: Booking | null
): Promise<void> {
  const nowMin = getIstanbulNow().minutesSinceMidnight;
  const dayRef = doc(db, 'day_schedules', booking.dateStr);
  const targetRef = doc(db, 'bookings', booking.id);

  try {
    await runTransaction(db, async (tx: Transaction) => {
      const daySnap = await tx.get(dayRef);
      const targetSnap = await tx.get(targetRef);

      let prevPhoneSnap = null;
      if (currentInProgress && currentInProgress.id !== booking.id) {
        prevPhoneSnap = await tx.get(doc(db, 'phone_locks', currentInProgress.phoneHash));
      }

      if (!targetSnap.exists() || !daySnap.exists()) {
        throw new BookingBusinessError('تعذر العثور على الحجز.');
      }

      const dayData = daySnap.data() as DaySchedule;
      const updatedSlots = { ...dayData.slots };

      // If another booking was in_progress, complete it automatically
      if (currentInProgress && currentInProgress.id !== booking.id) {
        const prevRef = doc(db, 'bookings', currentInProgress.id);
        tx.update(prevRef, {
          status: 'completed',
          updatedAt: serverTimestamp(),
        });
        if (updatedSlots[currentInProgress.id]) {
          updatedSlots[currentInProgress.id] = {
            ...updatedSlots[currentInProgress.id],
            st: 'completed',
          };
        }
        if (prevPhoneSnap && prevPhoneSnap.exists()) {
          const prevLock = prevPhoneSnap.data() as PhoneLock;
          if (prevLock.activeBookingId === currentInProgress.id) {
            tx.update(doc(db, 'phone_locks', currentInProgress.phoneHash), {
              activeBookingId: '',
              activeDateStr: '',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      tx.update(targetRef, {
        status: 'in_progress',
        actualStartMin: nowMin,
        updatedAt: serverTimestamp(),
      });

      if (updatedSlots[booking.id]) {
        updatedSlots[booking.id] = {
          ...updatedSlots[booking.id],
          st: 'in_progress',
          as: nowMin,
        };
      }

      tx.update(dayRef, {
        lastChangedBookingId: booking.id,
        slots: updatedSlots,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof BookingBusinessError) throw err;
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
    }
    throw err;
  }
}

export async function finishBookingTransaction(booking: Booking): Promise<void> {
  const bookingRef = doc(db, 'bookings', booking.id);
  const dayRef = doc(db, 'day_schedules', booking.dateStr);
  const phoneLockRef = doc(db, 'phone_locks', booking.phoneHash);

  try {
    await runTransaction(db, async (tx: Transaction) => {
      const [daySnap, phoneSnap] = await Promise.all([tx.get(dayRef), tx.get(phoneLockRef)]);

      tx.update(bookingRef, {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });

      if (daySnap.exists()) {
        const dayData = daySnap.data() as DaySchedule;
        const updatedSlots = { ...dayData.slots };
        if (updatedSlots[booking.id]) {
          updatedSlots[booking.id] = {
            ...updatedSlots[booking.id],
            st: 'completed',
          };
        }
        tx.update(dayRef, {
          lastChangedBookingId: booking.id,
          slots: updatedSlots,
          updatedAt: serverTimestamp(),
        });
      }

      if (phoneSnap.exists()) {
        const lock = phoneSnap.data() as PhoneLock;
        if (lock.activeBookingId === booking.id) {
          tx.update(phoneLockRef, {
            activeBookingId: '',
            activeDateStr: '',
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (err) {
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
    }
    throw err;
  }
}

export async function markBookingOutcomeTransaction(
  booking: Booking,
  outcome: 'cancelled' | 'no_show'
): Promise<{ noShowCount: number; bannedUntilStr: string | null }> {
  const bookingRef = doc(db, 'bookings', booking.id);
  const dayRef = doc(db, 'day_schedules', booking.dateStr);
  const phoneLockRef = doc(db, 'phone_locks', booking.phoneHash);
  const blockedRef = doc(db, 'blocked_users', booking.phoneHash);

  try {
    const result = await runTransaction(db, async (tx: Transaction) => {
      const [bSnap, daySnap, phoneSnap, blockedSnap] = await Promise.all([
        tx.get(bookingRef),
        tx.get(dayRef),
        tx.get(phoneLockRef),
        tx.get(blockedRef),
      ]);

      if (!bSnap.exists()) throw new BookingBusinessError('الحجز غير موجود.');

      tx.update(bookingRef, {
        status: outcome,
        updatedAt: serverTimestamp(),
      });

      if (daySnap.exists()) {
        const dayData = daySnap.data() as DaySchedule;
        const updatedSlots = { ...dayData.slots };
        if (updatedSlots[booking.id]) {
          updatedSlots[booking.id] = {
            ...updatedSlots[booking.id],
            st: outcome,
          };
        }
        tx.update(dayRef, {
          lastChangedBookingId: booking.id,
          slots: updatedSlots,
          updatedAt: serverTimestamp(),
        });
      }

      const lock = phoneSnap.exists() ? (phoneSnap.data() as PhoneLock) : null;
      let nextNoShow = lock?.noShowCount || 0;
      let bannedUntilStr: string | null = null;

      if (outcome === 'no_show') {
        nextNoShow = (lock?.noShowCount || 0) + 1;

        if (nextNoShow >= 2 && !booking.isWalkIn) {
          const { dateStr: untilStr, untilMs } = getIstanbulDateAfterDays(7);
          bannedUntilStr = untilStr;
          const targetDeviceId = booking.deviceId || lock?.lastDeviceId || '';
          const targetUid =
            booking.customerUid && !isAuthorizedBarberUid(booking.customerUid)
              ? booking.customerUid
              : lock?.lastUid && !isAuthorizedBarberUid(lock.lastUid)
              ? lock.lastUid
              : '';

          tx.set(phoneLockRef, {
            activeBookingId: lock && lock.activeBookingId !== booking.id ? lock.activeBookingId : '',
            activeDateStr: lock && lock.activeBookingId !== booking.id ? lock.activeDateStr : '',
            noShowCount: nextNoShow,
            lastUid: lock?.lastUid || booking.customerUid,
            lastDeviceId: targetDeviceId,
            blockedUntilMs: untilMs,
            blockedUntilStr: untilStr,
            updatedAt: serverTimestamp(),
          });

          const existingBlocked = blockedSnap.exists() ? (blockedSnap.data() as BlockedUser) : null;
          tx.set(blockedRef, {
            name: booking.name,
            phone: booking.phone,
            phoneHash: booking.phoneHash,
            deviceId: targetDeviceId,
            customerUid: targetUid,
            reason: 'تجاوز حد الغياب (مرتان)',
            noShowCount: nextNoShow,
            blockedUntilMs: untilMs,
            blockedUntilStr: untilStr,
            createdAt: existingBlocked?.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (targetDeviceId) {
            tx.set(doc(db, 'device_locks', targetDeviceId), {
              blockedUntilMs: untilMs,
              blockedUntilStr: untilStr,
              phoneHash: booking.phoneHash,
              updatedAt: serverTimestamp(),
            });
          }
          if (targetUid) {
            tx.set(doc(db, 'device_locks', targetUid), {
              blockedUntilMs: untilMs,
              blockedUntilStr: untilStr,
              phoneHash: booking.phoneHash,
              updatedAt: serverTimestamp(),
            });
          }
        } else if (phoneSnap.exists() && lock) {
          tx.update(phoneLockRef, {
            activeBookingId: lock.activeBookingId === booking.id ? '' : lock.activeBookingId,
            activeDateStr: lock.activeBookingId === booking.id ? '' : lock.activeDateStr,
            noShowCount: nextNoShow,
            updatedAt: serverTimestamp(),
          });
        }
      } else if (phoneSnap.exists() && lock) {
        tx.update(phoneLockRef, {
          activeBookingId: lock.activeBookingId === booking.id ? '' : lock.activeBookingId,
          activeDateStr: lock.activeBookingId === booking.id ? '' : lock.activeDateStr,
          noShowCount: lock.noShowCount || 0,
          updatedAt: serverTimestamp(),
        });
      }

      return { noShowCount: nextNoShow, bannedUntilStr };
    });

    return result;
  } catch (err) {
    if (err instanceof BookingBusinessError) throw err;
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
    }
    throw err;
  }
}

export async function banCustomerTransaction(params: {
  name: string;
  phone: string;
  reason: string;
  days: 1 | 3 | 7 | 30;
  deviceId?: string;
  customerUid?: string;
}): Promise<{ blockedUntilStr: string; normalizedPhone: string }> {
  const cleanName = params.name.trim() || 'زبون محظور';
  if (!isValidPhone(params.phone)) {
    throw new BookingBusinessError('يرجى إدخال رقم هاتف صحيح للحظر.');
  }
  const cleanReason = params.reason.trim() || 'حظر من الإدارة';
  const normalizedPhone = normalizePhone(params.phone);
  const phoneHash = await sha256Hex(normalizedPhone);
  const { dateStr: untilStr, untilMs } = getIstanbulDateAfterDays(params.days);

  const phoneLockRef = doc(db, 'phone_locks', phoneHash);
  const blockedRef = doc(db, 'blocked_users', phoneHash);

  try {
    await runTransaction(db, async (tx: Transaction) => {
      const [phoneSnap, blockedSnap] = await Promise.all([
        tx.get(phoneLockRef),
        tx.get(blockedRef),
      ]);

      const lock = phoneSnap.exists() ? (phoneSnap.data() as PhoneLock) : null;
      const existingBlocked = blockedSnap.exists() ? (blockedSnap.data() as BlockedUser) : null;

      const targetDeviceId =
        params.deviceId?.trim() || lock?.lastDeviceId || existingBlocked?.deviceId || '';
      const rawUid =
        params.customerUid?.trim() || lock?.lastUid || existingBlocked?.customerUid || '';
      const targetUid = rawUid && !isAuthorizedBarberUid(rawUid) ? rawUid : '';
      const noShowCount = Math.max(lock?.noShowCount || 0, existingBlocked?.noShowCount || 0);

      tx.set(phoneLockRef, {
        activeBookingId: lock?.activeBookingId || '',
        activeDateStr: lock?.activeDateStr || '',
        noShowCount,
        lastUid: lock?.lastUid || targetUid || AUTHORIZED_BARBER_UIDS[0],
        lastDeviceId: targetDeviceId,
        blockedUntilMs: untilMs,
        blockedUntilStr: untilStr,
        updatedAt: serverTimestamp(),
      });

      tx.set(blockedRef, {
        name: cleanName.slice(0, 60),
        phone: normalizedPhone,
        phoneHash,
        deviceId: targetDeviceId,
        customerUid: targetUid,
        reason: cleanReason.slice(0, 180),
        noShowCount,
        blockedUntilMs: untilMs,
        blockedUntilStr: untilStr,
        createdAt: existingBlocked?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (targetDeviceId) {
        tx.set(doc(db, 'device_locks', targetDeviceId), {
          blockedUntilMs: untilMs,
          blockedUntilStr: untilStr,
          phoneHash,
          updatedAt: serverTimestamp(),
        });
      }
      if (targetUid) {
        tx.set(doc(db, 'device_locks', targetUid), {
          blockedUntilMs: untilMs,
          blockedUntilStr: untilStr,
          phoneHash,
          updatedAt: serverTimestamp(),
        });
      }
    });

    return { blockedUntilStr: untilStr, normalizedPhone };
  } catch (err) {
    if (err instanceof BookingBusinessError) throw err;
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, `blocked_users/${phoneHash}`);
    }
    throw err;
  }
}

export async function unbanCustomerTransaction(blocked: BlockedUser): Promise<void> {
  const phoneLockRef = doc(db, 'phone_locks', blocked.phoneHash);
  const blockedRef = doc(db, 'blocked_users', blocked.phoneHash);
  const deviceRef = blocked.deviceId ? doc(db, 'device_locks', blocked.deviceId) : null;
  const uidRef =
    blocked.customerUid && !isAuthorizedBarberUid(blocked.customerUid)
      ? doc(db, 'device_locks', blocked.customerUid)
      : null;

  try {
    await runTransaction(db, async (tx: Transaction) => {
      const [phoneSnap, deviceSnap, uidSnap] = await Promise.all([
        tx.get(phoneLockRef),
        deviceRef ? tx.get(deviceRef) : Promise.resolve(null),
        uidRef ? tx.get(uidRef) : Promise.resolve(null),
      ]);

      tx.delete(blockedRef);

      if (phoneSnap.exists()) {
        tx.update(phoneLockRef, {
          noShowCount: 0,
          blockedUntilMs: 0,
          blockedUntilStr: '',
          updatedAt: serverTimestamp(),
        });
      }

      if (deviceRef && deviceSnap?.exists()) {
        tx.delete(deviceRef);
      }
      if (uidRef && uidSnap?.exists()) {
        tx.delete(uidRef);
      }
    });
  } catch (err) {
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.DELETE, `blocked_users/${blocked.phoneHash}`);
    }
    throw err;
  }
}

export async function createWalkInBookingTransaction(params: {
  barberUid: string;
  name: string;
  phone: string;
  serviceId: string;
  hasScrub: boolean;
  dateStr: string;
}): Promise<Booking> {
  const cleanName = params.name.trim() || 'زبون حضوري';
  const rawPhone = params.phone.trim();
  const hasRealPhone = rawPhone.length >= 5 && isValidPhone(rawPhone);
  const displayPhone = hasRealPhone ? normalizePhone(rawPhone) : 'حضوري بالمحل';
  const bookingId = generateBookingId();
  const code4 = generateCode4();
  const phoneHash = await sha256Hex(hasRealPhone ? displayPhone : `walkin-${bookingId}`);
  const nowIstanbul = getIstanbulNow();

  const settingsRef = doc(db, 'shop_config', 'settings');
  const breaksRef = doc(db, 'shop_config', 'breaks');
  const dayRef = doc(db, 'day_schedules', params.dateStr);
  const bookingRef = doc(db, 'bookings', bookingId);
  const phoneLockRef = doc(db, 'phone_locks', phoneHash);

  try {
    const created = await runTransaction(db, async (tx: Transaction) => {
      const [settingsSnap, breaksSnap, daySnap, phoneSnap] = await Promise.all([
        tx.get(settingsRef),
        tx.get(breaksRef),
        tx.get(dayRef),
        tx.get(phoneLockRef),
      ]);

      const shopConfig: ShopConfig = settingsSnap.exists()
        ? (settingsSnap.data() as ShopConfig)
        : DEFAULT_SHOP_CONFIG;
      const breaks: BreakItem[] = breaksSnap.exists()
        ? ((breaksSnap.data() as ShopBreaksDoc).items || [])
        : [];
      const daySchedule: DaySchedule | null = daySnap.exists()
        ? (daySnap.data() as DaySchedule)
        : null;

      const service = shopConfig.services.find((s) => s.id === params.serviceId && s.active);
      if (!service) {
        throw new BookingBusinessError('الخدمة المختارة غير متوفرة.');
      }

      const applyScrub = Boolean(params.hasScrub && service.allowsScrub && !shopConfig.eidMode);
      const durationMin = service.durationMin + (applyScrub ? 15 : 0);

      const nearest = findNearestAvailableSlot({
        dateStr: params.dateStr,
        durationMin,
        shopConfig,
        breaks,
        daySchedule,
        nowIstanbul,
      });

      if (nearest === null) {
        throw new BookingBusinessError('لا يوجد أي فراغ متاح اليوم لهذه الخدمة.');
      }

      const endMin = nearest + durationMin;
      const queueNumber = daySchedule ? daySchedule.nextQueueNumber : 1;

      const nextSlots: Record<string, SlotEntry> = {
        ...(daySchedule?.slots || {}),
        [bookingId]: {
          s: nearest,
          e: endMin,
          st: 'waiting',
          q: queueNumber,
        },
      };

      const bookingData: Omit<Booking, 'id'> = {
        customerUid: params.barberUid,
        name: cleanName,
        phone: displayPhone,
        phoneHash,
        code4,
        queueNumber,
        serviceId: service.id,
        serviceName: applyScrub ? `${service.name} + سنفرة وغسيل` : service.name,
        hasScrub: applyScrub,
        durationMin,
        price: service.price,
        dateStr: params.dateStr,
        startMin: nearest,
        endMin,
        actualStartMin: -1,
        status: 'waiting',
        isWalkIn: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      tx.set(bookingRef, bookingData);
      tx.set(dayRef, {
        dateStr: params.dateStr,
        nextQueueNumber: queueNumber + 1,
        lastChangedBookingId: bookingId,
        slots: nextSlots,
        updatedAt: serverTimestamp(),
      });

      const prevLock = phoneSnap.exists() ? (phoneSnap.data() as PhoneLock) : null;
      const keepExistingActive = Boolean(prevLock?.activeBookingId && prevLock?.activeDateStr);
      tx.set(phoneLockRef, {
        activeBookingId: keepExistingActive ? prevLock!.activeBookingId : bookingId,
        activeDateStr: keepExistingActive ? prevLock!.activeDateStr : params.dateStr,
        noShowCount: prevLock?.noShowCount || 0,
        lastUid: prevLock?.lastUid || params.barberUid,
        lastDeviceId: prevLock?.lastDeviceId || '',
        blockedUntilMs: prevLock?.blockedUntilMs || 0,
        blockedUntilStr: prevLock?.blockedUntilStr || '',
        updatedAt: serverTimestamp(),
      });

      return { id: bookingId, ...bookingData } as Booking;
    });

    return created;
  } catch (err) {
    if (err instanceof BookingBusinessError) throw err;
    if (isFirestorePermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, `bookings/${bookingId}`);
    }
    throw err;
  }
}

export async function saveShopConfig(config: ShopConfig): Promise<void> {
  const clean = normalizeShopConfig(config);
  try {
    await setDoc(doc(db, 'shop_config', 'settings'), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'shop_config/settings');
  }
}

export async function saveRemindersConfig(reminders: RemindersConfig): Promise<RemindersConfig> {
  const clean = normalizeRemindersConfig(reminders);
  try {
    await updateDoc(doc(db, 'shop_config', 'settings'), {
      reminders: clean,
      updatedAt: serverTimestamp(),
    });
    return clean;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'shop_config/settings');
    throw err;
  }
}

export async function saveShopBreaks(items: BreakItem[]): Promise<void> {
  try {
    await setDoc(doc(db, 'shop_config', 'breaks'), {
      items,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'shop_config/breaks');
  }
}
