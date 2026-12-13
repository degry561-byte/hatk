import argon2 from 'argon2';
import crypto from 'crypto';
import {
  readTableDirect,
  withTableLock,
  writeTableDirect,
} from './engine.ts';

export interface UserRecord {
  id: number;
  uid: string;
  email: string;
  username: string;
  displayName: string;
  passwordHash: string; // Argon2id hash
  bio: string;
  websiteUrl: string;
  phoneNumber: string;
  avatarUrl: string;
  coverUrl: string;
  voiceIntroData: string;
  voiceIntroDuration: number;
  isPrivate: boolean;
  isVerified: boolean;
  isDeactivated: boolean;
  role: string; // 'user' | 'moderator' | 'admin'
  isSuspended: boolean;
  publicKeyJwk: Record<string, unknown> | null;
  identityFingerprint: string;
  lastSeenAt: string;
  createdAt: string;
}

export interface SessionRecord {
  id: string; // token
  userId: number;
  createdAt: string;
  expiresAt: string;
}

const ADMIN_EMAILS = new Set(['degry561@gmail.com', 'admin@hat.local']);

export function sanitizeUserForClient(u: UserRecord) {
  const { passwordHash: _removed, ...rest } = u;
  return rest;
}

export async function hashPassword(plain: string): Promise<string> {
  return await argon2.hash(plain, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  if (!hash) return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export async function createSession(userId: number): Promise<string> {
  return withTableLock('sessions', async () => {
    const sessions = await readTableDirect<SessionRecord>('sessions');
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days

    const activeSessions = sessions.filter((s) => new Date(s.expiresAt) > now);
    activeSessions.push({
      id: token,
      userId,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    });

    await writeTableDirect('sessions', activeSessions);
    return token;
  });
}

export async function getSessionUser(token: string): Promise<UserRecord | null> {
  if (!token) return null;
  const sessions = await readTableDirect<SessionRecord>('sessions');
  const now = new Date();
  const session = sessions.find((s) => s.id === token && new Date(s.expiresAt) > now);
  if (!session) return null;

  const users = await readTableDirect<UserRecord>('users');
  const user = users.find((u) => u.id === session.userId);
  if (!user || user.isDeactivated || user.isSuspended) return null;

  return user;
}

export async function destroySession(token: string): Promise<void> {
  await withTableLock('sessions', async () => {
    const sessions = await readTableDirect<SessionRecord>('sessions');
    const filtered = sessions.filter((s) => s.id !== token);
    await writeTableDirect('sessions', filtered);
  });
}

export async function registerUser(params: {
  username: string;
  email: string;
  password: string;
  displayName?: string;
}) {
  const cleanedUsername = params.username.toLowerCase().replace(/[^a-z0-9_.]/g, '');
  const cleanedEmail = params.email.trim().toLowerCase();

  if (cleanedUsername.length < 3 || cleanedUsername.length > 24) {
    throw new Error('اسم المستخدم يجب أن يكون بين 3 و 24 حرفاً (a-z, 0-9, _, .)');
  }
  if (params.password.length < 6) {
    throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
  }

  const passwordHash = await hashPassword(params.password);

  const createdUser = await withTableLock('users', async () => {
    const users = await readTableDirect<UserRecord>('users');
    const duplicateEmail = users.find((u) => u.email.toLowerCase() === cleanedEmail);
    if (duplicateEmail) {
      throw new Error('هذا البريد الإلكتروني مسجل مسبقاً، يمكنك تسجيل الدخول مباشرة');
    }
    const duplicateUsername = users.find((u) => u.username === cleanedUsername);
    if (duplicateUsername) {
      throw new Error('اسم المستخدم مستخدم مسبقاً، اختر اسماً آخر');
    }

    const maxId = users.reduce((m, u) => Math.max(m, u.id || 0), 0);
    const newId = maxId + 1;
    const uid = `hat_${newId}_${crypto.randomBytes(4).toString('hex')}`;
    const isOwnerAdmin = ADMIN_EMAILS.has(cleanedEmail) || cleanedUsername === 'admin';

    const newUser: UserRecord = {
      id: newId,
      uid,
      email: cleanedEmail,
      username: cleanedUsername,
      displayName: params.displayName?.trim() || cleanedEmail.split('@')[0] || 'HATK Member',
      passwordHash,
      bio: 'Joined HATK independent social network.',
      websiteUrl: '',
      phoneNumber: '',
      avatarUrl: '',
      coverUrl: '',
      voiceIntroData: '',
      voiceIntroDuration: 0,
      isPrivate: false,
      isVerified: isOwnerAdmin,
      isDeactivated: false,
      role: isOwnerAdmin ? 'admin' : 'user',
      isSuspended: false,
      publicKeyJwk: null,
      identityFingerprint: '',
      lastSeenAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    users.push(newUser);
    await writeTableDirect('users', users);
    return newUser;
  });

  const token = await createSession(createdUser.id);
  return { token, user: sanitizeUserForClient(createdUser) };
}

export async function loginUser(identifier: string, passwordPlain: string) {
  const query = identifier.trim().toLowerCase();
  const snapshotUsers = await readTableDirect<UserRecord>('users');

  const candidate = snapshotUsers.find(
    (u) => u.username.toLowerCase() === query || u.email.toLowerCase() === query
  );
  if (!candidate) {
    throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
  }

  const valid = await verifyPassword(candidate.passwordHash, passwordPlain);
  if (!valid) {
    throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
  }

  if (candidate.isSuspended) {
    throw new Error('الحساب موقوف من قبل الإدارة');
  }

  const updatedUser = await withTableLock('users', async () => {
    const users = await readTableDirect<UserRecord>('users');
    const idx = users.findIndex((u) => u.id === candidate.id);
    if (idx === -1) {
      throw new Error('المستخدم غير موجود');
    }
    if (users[idx].isSuspended) {
      throw new Error('الحساب موقوف من قبل الإدارة');
    }
    users[idx] = {
      ...users[idx],
      lastSeenAt: new Date().toISOString(),
      isDeactivated: false,
    };
    await writeTableDirect('users', users);
    return users[idx];
  });

  const token = await createSession(updatedUser.id);
  return { token, user: sanitizeUserForClient(updatedUser) };
}

export async function changePassword(
  userId: number,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!newPassword || newPassword.length < 6) {
    throw new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
  }

  const snapshotUsers = await readTableDirect<UserRecord>('users');
  const existing = snapshotUsers.find((u) => u.id === userId);
  if (!existing) {
    throw new Error('المستخدم غير موجود');
  }

  if (existing.passwordHash) {
    const valid = await verifyPassword(existing.passwordHash, currentPassword);
    if (!valid) {
      throw new Error('كلمة المرور الحالية غير صحيحة');
    }
  }

  const nextHash = await hashPassword(newPassword);

  await withTableLock('users', async () => {
    const users = await readTableDirect<UserRecord>('users');
    const idx = users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      throw new Error('المستخدم غير موجود');
    }
    users[idx] = {
      ...users[idx],
      passwordHash: nextHash,
    };
    await writeTableDirect('users', users);
  });
}
