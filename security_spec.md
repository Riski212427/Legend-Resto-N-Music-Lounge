# Security Specification — Legend Resto 'N Music Lounge (Firestore)

## 1. Data Invariants
1. **Menu & Storefront Public Integrity**: Guest customers can read `/menu_items` and `/store_config/public`, but ONLY a verified Super Admin (`legendrestonmusiclounge@gmail.com`, `riskiromdoni24@gmail.com`, or `/staff_roles` with `role == 'superadmin'`) can create, update, or delete menu items or storefront config.
2. **PII Isolation (Split Collection)**: Customer personally identifiable information (`customerName`, `customerEmail`, `customerWhatsapp`) MUST reside exclusively in `/order_contacts/{orderId}` and MUST NEVER be readable (`get` or `list`) by unauthenticated guests or non-staff users.
3. **Atomic Ticket Creation**: `/order_contacts/{orderId}` can ONLY be created in the exact same atomic batch alongside `/public_tickets/{orderId}` (`existsAfter(/databases/$(database)/documents/public_tickets/$(orderId))`).
4. **Ticket State & Terminal Locking**: Newly created `/public_tickets/{orderId}` documents MUST start with `status == 'menunggu'` and `isPaid == false`. Guests cannot mark orders as `'lunas'`, `'dimasak'`, `'siap'`, or `'batal'`, nor modify `total` or `items` after submission. Guests can only submit a `rating` once when `status == 'lunas'`.
5. **No Blanket List Leaks**: Guests can subscribe by exact `orderId` (`get` on `/public_tickets/{orderId}`), while `list` on `/public_tickets`, `/order_contacts`, `/staff_roles`, and `/integration_settings` is strictly restricted to verified staff/admin.
6. **Temporal Integrity & Path Hardening**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), `createdAt == request.time` on creation, `updatedAt == request.time` on update, and immutable fields (`id`, `orderId`, `createdAt`) cannot be altered.
7. **Single-Device Table Lock Integrity**: `/table_sessions/{tableId}` strictly accepts IDs matching `^Meja_(0[1-9]|1[0-3])$`, stores zero PII, caps session TTL to <= 12 hours, and prevents another guest device from overwriting an active non-expired session unless released by verified staff.

## 2. "Dirty Dozen" Attack Payloads (All MUST fail with `PERMISSION_DENIED`)
1. **Shadow Field Injection on Public Ticket Create**: Creating `/public_tickets/ord-hack1` with all valid fields plus an undocumented field `adminOverride: true`.
2. **Payment Bypass on Ticket Create**: Creating `/public_tickets/ord-hack2` with `isPaid: true` or `status: 'lunas'` from a guest session.
3. **PII Leak Read**: Unauthenticated or non-staff user calling `get` or `list` on `/order_contacts/ord-1`.
4. **Orphaned Contact Creation**: Creating `/order_contacts/ord-orphan` without creating `/public_tickets/ord-orphan` in the same batch.
5. **Menu Price Tampering**: Non-admin authenticated user attempting to `update` `/menu_items/mc-1` with `{ price: 1 }`.
6. **Privilege Escalation on Staff Roles**: Non-admin user creating `/staff_roles/hacker_gmail_com` with `{ role: 'superadmin' }`.
7. **Email Spoofing / Unverified Email**: Authenticated user with `email: 'legendrestonmusiclounge@gmail.com'` or `'riskiromdoni24@gmail.com'` but `email_verified: false` attempting admin write.
8. **ID Poisoning Attack**: Attempting to create `/public_tickets/bad$id..slash` or a 300-character ID.
9. **Resource Exhaustion (Oversized String / Unbounded Array)**: Creating `/public_tickets/ord-huge` with `items` array > 50 items or `notes` > 300 chars.
10. **Status Shortcutting / Overwriting Rating**: Guest trying to change `status` on `/public_tickets/ord-1` or overwrite an already-submitted `rating`.
11. **Terminal State Violation**: Updating `items` or `total` after ticket `status == 'lunas'`.
12. **Integration Secrets Leak**: Unauthenticated user or non-staff user reading `/integration_settings/receipts` (containing `waAccessToken`).
13. **Table Session Hijack**: Second guest device attempting to overwrite an active non-expired `/table_sessions/Meja_01` with a different `deviceId`.
