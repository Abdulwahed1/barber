/**
 * Security Rules Verification Suite (Dirty Dozen + Concurrency Invariants)
 * Intended for Firebase Emulator / @firebase/rules-unit-testing or live verification script.
 */
export interface DirtyPayloadTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  description: string;
}

export const DIRTY_DOZEN_CASES: DirtyPayloadTestCase[] = [
  { id: 1, name: 'Unauthenticated read', collection: 'bookings', operation: 'get', expected: 'PERMISSION_DENIED', description: 'Unauthenticated client reading bookings/{id}' },
  { id: 2, name: 'Cross-customer get', collection: 'bookings', operation: 'get', expected: 'PERMISSION_DENIED', description: 'Customer A reading Customer B booking document' },
  { id: 3, name: 'Cross-customer list', collection: 'bookings', operation: 'list', expected: 'PERMISSION_DENIED', description: 'Customer A listing all bookings without customerUid filter' },
  { id: 4, name: 'Identity spoofing create', collection: 'bookings', operation: 'create', expected: 'PERMISSION_DENIED', description: 'Customer A setting customerUid to uidB' },
  { id: 5, name: 'Shadow ghost field', collection: 'bookings', operation: 'create', expected: 'PERMISSION_DENIED', description: 'Customer A injecting extra field isAdmin: true' },
  { id: 6, name: 'Shop config tampering', collection: 'shop_config', operation: 'update', expected: 'PERMISSION_DENIED', description: 'Non-barber modifying prices or eidMode' },
  { id: 7, name: 'Unauthorized UID barber spoof', collection: 'bookings', operation: 'list', expected: 'PERMISSION_DENIED', description: 'Signed-in Email/Password user whose UID is not in AUTHORIZED_BARBER_UIDS' },
  { id: 8, name: 'No-show counter reset', collection: 'phone_locks', operation: 'update', expected: 'PERMISSION_DENIED', description: 'Customer resetting noShowCount from 2 to 0' },
  { id: 9, name: 'Duplicate active booking bypass', collection: 'phone_locks', operation: 'update', expected: 'PERMISSION_DENIED', description: 'Customer overwriting existing activeBookingId' },
  { id: 10, name: 'Foreign slot overwrite', collection: 'day_schedules', operation: 'update', expected: 'PERMISSION_DENIED', description: 'Customer A modifying Customer B slot in day_schedules' },
  { id: 11, name: 'Terminal state resurrection', collection: 'bookings', operation: 'update', expected: 'PERMISSION_DENIED', description: 'Customer reverting completed booking to waiting' },
  { id: 12, name: 'ID/Payload poisoning', collection: 'bookings', operation: 'create', expected: 'PERMISSION_DENIED', description: 'Customer sending oversized name or invalid doc ID' },
];
