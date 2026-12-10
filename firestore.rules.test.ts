/**
 * Phase 0: Security Rules Verification Spec for Legend Resto 'N Music Lounge
 * Covers the "Dirty Dozen" adversarial payloads defined in security_spec.md.
 */

export interface SecurityTestCase {
  id: string;
  description: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_SECURITY_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    description: 'Shadow field injection on public_tickets create',
    collectionPath: 'public_tickets/ord_hack1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'ord_hack1', adminOverride: true, status: 'menunggu', isPaid: false },
  },
  {
    id: 'DD-02',
    description: 'Payment bypass (isPaid: true or status: lunas) on guest create',
    collectionPath: 'public_tickets/ord_hack2',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'ord_hack2', status: 'lunas', isPaid: true },
  },
  {
    id: 'DD-03',
    description: 'PII read attempt on order_contacts by non-staff',
    collectionPath: 'order_contacts/ord_1',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    description: 'Orphaned order_contacts write without matching public_tickets batch',
    collectionPath: 'order_contacts/ord_orphan',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { orderId: 'ord_orphan', customerName: 'Attacker' },
  },
  {
    id: 'DD-05',
    description: 'Menu item price tampering by non-admin user',
    collectionPath: 'menu_items/mc_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { price: 1 },
  },
  {
    id: 'DD-06',
    description: 'Self-assignment of superadmin role in staff_roles',
    collectionPath: 'staff_roles/attacker_gmail_com',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { email: 'attacker@gmail.com', role: 'superadmin' },
  },
  {
    id: 'DD-07',
    description: 'Unverified email spoofing bootstrap admin',
    collectionPath: 'menu_items/mc_spoof',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    description: 'Invalid path ID poisoning on public_tickets',
    collectionPath: 'public_tickets/invalid$id!123',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    description: 'Oversized notes string (> 300 chars) on public_tickets create',
    collectionPath: 'public_tickets/ord_huge',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { notes: 'x'.repeat(400) },
  },
  {
    id: 'DD-10',
    description: 'Guest changing ticket status directly on update',
    collectionPath: 'public_tickets/ord_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'lunas', isPaid: true },
  },
  {
    id: 'DD-11',
    description: 'Tampering with items/total on lunas ticket',
    collectionPath: 'public_tickets/ord_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { total: 100 },
  },
  {
    id: 'DD-12',
    description: 'Non-staff reading WhatsApp Cloud API secrets in integration_settings',
    collectionPath: 'integration_settings/receipts',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-13',
    description: 'Second guest device attempting to hijack active non-expired table session',
    collectionPath: 'table_sessions/Meja_01',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { tableNumber: 'Meja 01', active: true, deviceId: 'hijacker-device-999' },
  },
];
