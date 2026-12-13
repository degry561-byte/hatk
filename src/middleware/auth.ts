import type { NextFunction, Request, Response } from 'express';
import { getSessionUser, type UserRecord } from '../storage/authEngine.ts';
import { readTable } from '../storage/engine.ts';

export type DbUser = UserRecord;

export interface AuthRequest extends Request {
  dbUser?: DbUser;
}

export async function getOrCreateDbUser(decoded: any): Promise<UserRecord> {
  const users = await readTable<UserRecord>('users');
  const found = users.find((u) => u.uid === decoded.uid || u.email === decoded.email);
  if (found) return found;
  return users[0] || {
    id: 1,
    uid: decoded.uid || 'hatk_guest',
    email: decoded.email || 'guest@hatk.local',
    username: 'hatk_member',
    displayName: decoded.name || 'HATK Member',
    passwordHash: '',
    bio: '',
    websiteUrl: '',
    phoneNumber: '',
    avatarUrl: decoded.picture || '',
    coverUrl: '',
    voiceIntroData: '',
    voiceIntroDuration: 0,
    isPrivate: false,
    isVerified: false,
    isDeactivated: false,
    role: 'user',
    isSuspended: false,
    publicKeyJwk: null,
    identityFingerprint: '',
    lastSeenAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing auth token' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const user = await getSessionUser(token);
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
    }
    if (user.isSuspended) {
      return res.status(403).json({ error: 'Account is suspended by moderation' });
    }
    req.dbUser = user;
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    return res.status(401).json({ error: 'Unauthorized: Session verification failed' });
  }
}

export async function optionalAuth(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split('Bearer ')[1];
    try {
      const user = await getSessionUser(token);
      if (user && !user.isSuspended) {
        req.dbUser = user;
      }
    } catch {
      // Proceed unauthenticated
    }
  }
  next();
}

export function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.dbUser || (req.dbUser.role !== 'admin' && req.dbUser.role !== 'moderator')) {
    return res.status(403).json({ error: 'Forbidden: Administrator or Moderator access required' });
  }
  next();
}
