export type BookingStatus = 'waiting' | 'in_progress' | 'completed' | 'cancelled' | 'no_show';

export interface ServiceItem {
  id: string;
  name: string;
  durationMin: number;
  price: number;
  allowsScrub: boolean;
  active: boolean;
}

export interface RemindersConfig {
  enabled: boolean;
  afterDays: number;
  message: string;
  pushNotification: boolean;
  walletPass: boolean;
}

export interface ShopConfig {
  shopName: string;
  barberName: string;
  address: string;
  openMinutes: number;
  closeMinutes: number;
  closedWeekdays: number[]; // 0=Sunday .. 6=Saturday
  closedDates: string[]; // YYYY-MM-DD
  eidMode: boolean;
  whatsappNumber?: string;
  smsVerificationEnabled?: boolean;
  reminders?: RemindersConfig;
  services: ServiceItem[];
  updatedAt?: unknown;
}

export interface BreakItem {
  id: string;
  title: string;
  type: 'daily' | 'date' | 'sudden';
  dateStr: string; // '' for daily, 'YYYY-MM-DD' for date/sudden
  startMin: number;
  endMin: number;
  active: boolean;
}

export interface ShopBreaksDoc {
  items: BreakItem[];
  updatedAt?: unknown;
}

export interface SlotEntry {
  s: number;
  e: number;
  st: BookingStatus;
  q: number;
  as?: number;
}

export interface DaySchedule {
  dateStr: string;
  nextQueueNumber: number;
  lastChangedBookingId: string;
  slots: Record<string, SlotEntry>;
  updatedAt?: unknown;
}

export interface Booking {
  id: string;
  customerUid: string;
  deviceId?: string;
  name: string;
  phone: string;
  phoneHash: string;
  code4: string;
  queueNumber: number;
  serviceId: string;
  serviceName: string;
  hasScrub: boolean;
  durationMin: number;
  price: number;
  dateStr: string;
  startMin: number;
  endMin: number;
  actualStartMin: number;
  status: BookingStatus;
  isWalkIn: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PhoneLock {
  activeBookingId: string;
  activeDateStr: string;
  noShowCount: number;
  lastUid: string;
  lastDeviceId?: string;
  blockedUntilMs?: number;
  blockedUntilStr?: string;
  updatedAt?: unknown;
}

export interface DeviceLock {
  blockedUntilMs: number;
  blockedUntilStr: string;
  phoneHash: string;
  updatedAt?: unknown;
}

export interface BlockedUser {
  id: string;
  name: string;
  phone: string;
  phoneHash: string;
  deviceId: string;
  customerUid: string;
  reason: string;
  noShowCount: number;
  blockedUntilMs: number;
  blockedUntilStr: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AvailabilityResult =
  | {
      available: true;
      startMin: number;
      endMin: number;
      message: string;
    }
  | {
      available: false;
      reason: 'closed' | 'outside_hours' | 'past' | 'break' | 'booked';
      message: string;
    };
