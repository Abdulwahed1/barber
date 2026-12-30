# Security Specification — Barber Queue App

## 1. Data Invariants
1. A customer booking (`bookings/{bookingId}`) cannot be created unless `customerUid == request.auth.uid`, `isWalkIn == false`, and `status == 'waiting'`.
2. Creating or cancelling a customer booking must atomically update `day_schedules/{dateStr}` for the matching `bookingId` only, without altering any other customer's slot.
3. `day_schedules/{dateStr}` never stores customer names, phone numbers, or 4-digit verification codes.
4. `phone_locks/{phoneHash}` blocks creating a second active booking for the same phone number (`activeBookingId == ''` required unless previous booking is already `completed`, `cancelled`, or `no_show`), and blocks customers from resetting `noShowCount` or bypassing `noShowCount >= 2`.
5. Customers can only `get` and `list` bookings where `resource.data.customerUid == request.auth.uid`. Customers can never read another customer's booking or list all bookings.
6. Only an authenticated Google user with `email_verified == true` and an email matching the barber allowlist (`xjshkgd290@gmail.com` or `admin_config/access.barberEmails`) can manage `shop_config`, `shop_config/breaks`, `admin_config`, walk-in bookings, or mark bookings `in_progress`, `completed`, or `no_show`.
7. Timestamps (`createdAt`, `updatedAt`) must match `request.time` on writes.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated read of `bookings`**: Anonymous/unauthenticated user tries `getDoc(bookings/b1)` -> `PERMISSION_DENIED`.
2. **Cross-customer `get` on `bookings`**: Customer A (`uidA`) tries `getDoc(bookings/b_of_uidB)` -> `PERMISSION_DENIED`.
3. **Cross-customer `list` on `bookings`**: Customer A tries `getDocs(collection(db, 'bookings'))` without `where('customerUid', '==', uidA)` -> `PERMISSION_DENIED`.
4. **Identity Spoofing on `bookings` create**: Customer A sets `customerUid: 'uidB'` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Customer A creates booking with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Privilege Escalation on `shop_config/settings`**: Customer A tries to edit service prices or `eidMode` -> `PERMISSION_DENIED`.
7. **Admin Email Spoofing without Verification**: User with `email: 'xjshkgd290@gmail.com'` and `email_verified: false` tries to list `bookings` -> `PERMISSION_DENIED`.
8. **No-Show Counter Tampering**: Blocked customer (`noShowCount: 2`) tries to update `phone_locks/{hash}` setting `noShowCount: 0` -> `PERMISSION_DENIED`.
9. **Double Active Booking Bypass**: Customer tries to overwrite `phone_locks/{hash}.activeBookingId` while an active booking exists -> `PERMISSION_DENIED`.
10. **Other Slot Overwrite in `day_schedules`**: Customer A tries to remove or modify Customer B's key in `day_schedules/{dateStr}.slots` -> `PERMISSION_DENIED`.
11. **Terminal State Resurrection**: Customer A tries to update a `completed` or `no_show` booking back to `waiting` -> `PERMISSION_DENIED`.
12. **Resource Exhaustion / ID Poisoning**: Customer writes a 2KB document ID or 50KB `name` string -> `PERMISSION_DENIED`.
