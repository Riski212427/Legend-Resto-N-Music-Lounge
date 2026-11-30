import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_SUPERADMIN_EMAILS,
  db,
  emailToDocId,
  googleProvider,
  handleFirestoreError,
  OperationType,
  resolvedFirebaseConfig,
} from '../firebase';

export type StaffRole = 'cashier' | 'superadmin';
export type StaffAuthType = 'password' | 'google';

export const STAFF_USERNAME_DOMAIN = 'staff.legendresto.id';

export interface StaffRoleRecord {
  id: string;
  uid?: string;
  username?: string;
  authType?: StaffAuthType;
  email: string;
  role: StaffRole;
  displayName: string;
  addedBy: string;
}

/**
 * Converts a plain username (e.g. "kasir1") into an internal auth email
 * ("kasir1@staff.legendresto.id"), or keeps a full email intact.
 */
export function normalizeStaffLoginIdentifier(identifier: string): {
  authEmail: string;
  username?: string;
} {
  const raw = identifier.trim().toLowerCase();
  if (!raw) {
    throw new Error('Username atau email tidak boleh kosong.');
  }

  if (raw.includes('@')) {
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(raw) || raw.length > 150) {
      throw new Error('Format email tidak valid.');
    }
    const suffix = `@${STAFF_USERNAME_DOMAIN}`;
    const username = raw.endsWith(suffix) ? raw.slice(0, -suffix.length) : undefined;
    return { authEmail: raw, username };
  }

  const cleanUsername = raw.replace(/[^a-z0-9._-]/g, '');
  if (cleanUsername.length < 3 || cleanUsername.length > 60) {
    throw new Error('Username harus 3–60 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).');
  }

  return {
    authEmail: `${cleanUsername}@${STAFF_USERNAME_DOMAIN}`.slice(0, 150),
    username: cleanUsername,
  };
}

export async function resolveCurrentUserStaffRole(
  user: User | null
): Promise<StaffRole | null> {
  if (!user) {
    return null;
  }

  const normalizedEmail = (user.email || '').trim().toLowerCase();
  if (
    user.emailVerified &&
    BOOTSTRAP_SUPERADMIN_EMAILS.some(
      (email) => email.toLowerCase() === normalizedEmail
    )
  ) {
    return 'superadmin';
  }

  // 1. Check UID-keyed role record (accounts created via Username/Email & Password)
  try {
    const uidSnap = await getDoc(doc(db, 'staff_roles', user.uid));
    if (uidSnap.exists()) {
      const data = uidSnap.data();
      if (data?.role === 'superadmin' || data?.role === 'cashier') {
        return data.role;
      }
    }
  } catch (error) {
    console.warn('UID role lookup notice:', error);
  }

  // 2. Fallback to verified Google email-keyed role record
  if (user.emailVerified && normalizedEmail) {
    const docId = emailToDocId(normalizedEmail);
    try {
      const emailSnap = await getDoc(doc(db, 'staff_roles', docId));
      if (emailSnap.exists()) {
        const data = emailSnap.data();
        if (data?.role === 'superadmin' || data?.role === 'cashier') {
          return data.role;
        }
      }
    } catch (error) {
      console.warn('Email role lookup notice:', error);
    }
  }

  return null;
}

export async function signInStaffWithPassword(
  identifier: string,
  password: string
): Promise<{
  user: User;
  role: StaffRole | null;
}> {
  const { authEmail } = normalizeStaffLoginIdentifier(identifier);
  const result = await signInWithEmailAndPassword(auth, authEmail, password);
  const role = await resolveCurrentUserStaffRole(result.user);
  return { user: result.user, role };
}

export async function signInStaffWithGoogle(): Promise<{
  user: User;
  role: StaffRole | null;
}> {
  const result = await signInWithPopup(auth, googleProvider);
  const role = await resolveCurrentUserStaffRole(result.user);
  return { user: result.user, role };
}

export async function signOutStaff(): Promise<void> {
  await signOut(auth);
}

export function subscribeToAuthRole(
  callback: (state: {
    ready: boolean;
    user: User | null;
    role: StaffRole | null;
  }) => void
): () => void {
  return onAuthStateChanged(auth, async (user) => {
    const role = await resolveCurrentUserStaffRole(user);
    callback({ ready: true, user, role });
  });
}

export function subscribeStaffRoles(
  callback: (roles: StaffRoleRecord[]) => void
): () => void {
  if (!auth.currentUser) {
    callback([]);
    return () => {};
  }

  const path = 'staff_roles';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: StaffRoleRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: typeof data.uid === 'string' ? data.uid : undefined,
          username: typeof data.username === 'string' ? data.username : undefined,
          authType:
            data.authType === 'password' || data.authType === 'google'
              ? data.authType
              : data.uid
              ? 'password'
              : 'google',
          email: String(data.email || ''),
          role: data.role === 'superadmin' ? 'superadmin' : 'cashier',
          displayName: String(data.displayName || ''),
          addedBy: String(data.addedBy || ''),
        };
      });
      callback(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

/**
 * Creates a standard Username/Email + Password staff account in Firebase Auth
 * using an isolated secondary Firebase app instance so the logged-in Super Admin
 * stays signed in without interruption.
 */
export async function createStaffAccountWithPassword(params: {
  identifier: string;
  password: string;
  role: StaffRole;
  displayName: string;
}): Promise<StaffRoleRecord> {
  const adminUser = auth.currentUser;
  if (!adminUser) {
    throw new Error('Sesi Super Admin belum aktif.');
  }
  if (!params.password || params.password.length < 6) {
    throw new Error('Password minimal 6 karakter.');
  }

  const { authEmail, username } = normalizeStaffLoginIdentifier(params.identifier);
  const cleanName = (
    params.displayName.trim() ||
    username ||
    authEmail.split('@')[0] ||
    'Staf'
  ).slice(0, 80);

  const secondaryApp = initializeApp(
    resolvedFirebaseConfig,
    `staffCreator-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  const secondaryAuth = getAuth(secondaryApp);

  let createdUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      authEmail,
      params.password
    );
    createdUid = cred.user.uid;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }

  const path = `staff_roles/${createdUid}`;
  const payload: Record<string, unknown> = {
    uid: createdUid,
    authType: 'password',
    email: authEmail,
    role: params.role,
    displayName: cleanName,
    addedBy: adminUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (username) {
    payload.username = username.slice(0, 60);
  }

  try {
    await setDoc(doc(db, 'staff_roles', createdUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    id: createdUid,
    uid: createdUid,
    username,
    authType: 'password',
    email: authEmail,
    role: params.role,
    displayName: cleanName,
    addedBy: adminUser.uid,
  };
}

export async function upsertStaffRole(params: {
  email: string;
  role: StaffRole;
  displayName: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sesi autentikasi staf belum aktif.');

  const cleanEmail = params.email.trim().toLowerCase().slice(0, 150);
  const cleanName = (params.displayName.trim() || cleanEmail.split('@')[0] || 'Staf').slice(0, 80);
  const docId = emailToDocId(cleanEmail);
  const path = `staff_roles/${docId}`;

  try {
    const ref = doc(db, 'staff_roles', docId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await setDoc(ref, {
        authType: 'google',
        email: existing.data().email || cleanEmail,
        role: params.role,
        displayName: cleanName,
        addedBy: user.uid,
        createdAt: existing.data().createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        authType: 'google',
        email: cleanEmail,
        role: params.role,
        displayName: cleanName,
        addedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeStaffRole(docId: string): Promise<void> {
  const path = `staff_roles/${docId}`;
  try {
    await deleteDoc(doc(db, 'staff_roles', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
