import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB binary limit

export const TABLES = [
  'users',
  'posts',
  'comments',
  'likes',
  'follows',
  'stories',
  'messages',
  'conversations',
  'notifications',
  'sessions',
  'communities',
  'channels',
  'reports',
  'settings',
  'conversation_members',
  'community_members',
  'community_join_requests',
  'channel_members',
  'channel_posts',
  'spaces',
  'space_messages',
  'blocks',
  'bookmarks',
  'audit_logs',
  'post_views',
  'story_views',
  'poll_votes',
] as const;

export type TableName = (typeof TABLES)[number];

export class UploadValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadValidationError';
  }
}

export function ensureStorageInitialized() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }

  for (const table of TABLES) {
    const filePath = path.join(DATA_DIR, `${table}.json`);
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify([], null, 2), 'utf-8');
    }
  }

  // Reconcile deprecated duplicate post_reactions.json into unified likes.json if present
  const legacyReactionsPath = path.join(DATA_DIR, 'post_reactions.json');
  const likesPath = path.join(DATA_DIR, 'likes.json');
  if (fs.existsSync(legacyReactionsPath)) {
    try {
      const rawLegacy = fs.readFileSync(legacyReactionsPath, 'utf-8').trim();
      const parsedLegacy = rawLegacy ? JSON.parse(rawLegacy) : [];
      if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
        const currentLikes = fs.existsSync(likesPath)
          ? JSON.parse(fs.readFileSync(likesPath, 'utf-8') || '[]')
          : [];
        if (Array.isArray(currentLikes) && currentLikes.length === 0) {
          fs.writeFileSync(likesPath, JSON.stringify(parsedLegacy, null, 2), 'utf-8');
        }
      }
      if (Array.isArray(parsedLegacy) && parsedLegacy.length === 0) {
        fs.unlinkSync(legacyReactionsPath);
      }
    } catch {
      // Keep file untouched if unreadable
    }
  }
}

/**
 * Per-table async mutex queue within a single Node.js server process.
 * NOTE: This in-process queue guarantees serialized read-modify-write consistency
 * for a single Node.js instance only. If HAT is deployed across multiple OS worker
 * processes (cluster mode / multi-container replicas), an external cross-process
 * lock (e.g. advisory flock or a dedicated single-writer/database service) is required.
 */
const tableQueues = new Map<string, Promise<unknown>>();

export function withTableLock<T>(table: TableName, fn: () => Promise<T>): Promise<T> {
  const prev = tableQueues.get(table) || Promise.resolve();
  const run = prev.then(
    () => fn(),
    () => fn()
  );
  const tail = run.then(
    () => undefined,
    () => undefined
  );
  tableQueues.set(table, tail);
  return run;
}

function tryRestoreLatestBackup<T>(table: TableName): T[] | null {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) return null;
    const backups = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.startsWith(`${table}_`) && f.endsWith('.json'))
      .sort()
      .reverse();

    for (const file of backups) {
      try {
        const raw = fs.readFileSync(path.join(BACKUPS_DIR, file), 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          console.warn(`Recovered corrupted table ${table} from backup ${file}`);
          return parsed as T[];
        }
      } catch {
        continue;
      }
    }
  } catch {
    // Ignore recovery error
  }
  return null;
}

/**
 * Direct table read (safe to call inside withTableLock without re-entrant deadlock,
 * and safe for concurrent reads because writes use temp-file + atomic fs.renameSync).
 */
export async function readTableDirect<T = any>(table: TableName): Promise<T[]> {
  ensureStorageInitialized();
  const filePath = path.join(DATA_DIR, `${table}.json`);
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch (err) {
    console.error(`Error reading table ${table}:`, err);
    const recovered = tryRestoreLatestBackup<T>(table);
    if (recovered) return recovered;
    return [];
  }
}

export async function readTable<T = any>(table: TableName): Promise<T[]> {
  return readTableDirect<T>(table);
}

/**
 * Direct atomic table write (MUST only be called from inside withTableLock or writeTable).
 */
export async function writeTableDirect<T = any>(table: TableName, data: T[]): Promise<void> {
  ensureStorageInitialized();
  const filePath = path.join(DATA_DIR, `${table}.json`);

  if (fs.existsSync(filePath)) {
    const backupPath = path.join(BACKUPS_DIR, `${table}_${Date.now()}.json`);
    fs.copyFileSync(filePath, backupPath);
    const backups = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.startsWith(`${table}_`) && f.endsWith('.json'))
      .sort();
    if (backups.length > 5) {
      for (let i = 0; i < backups.length - 5; i++) {
        try {
          fs.unlinkSync(path.join(BACKUPS_DIR, backups[i]));
        } catch {
          // ignore
        }
      }
    }
  }

  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  const fd = fs.openSync(tempPath, 'w');
  try {
    fs.writeFileSync(fd, payload, 'utf-8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tempPath, filePath);
}

export async function writeTable<T = any>(table: TableName, data: T[]): Promise<void> {
  return withTableLock(table, () => writeTableDirect(table, data));
}

// ==================== STRICT UPLOAD VALIDATION & STORAGE ====================

interface AllowedMimeSpec {
  ext: string;
  verifyMagic: (buf: Buffer) => boolean;
}

function hasPrefix(buf: Buffer, bytes: number[]): boolean {
  if (buf.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[i] !== bytes[i]) return false;
  }
  return true;
}

function hasAsciiAt(buf: Buffer, offset: number, text: string): boolean {
  if (buf.length < offset + text.length) return false;
  return buf.subarray(offset, offset + text.length).toString('ascii') === text;
}

const isJpeg = (buf: Buffer) => hasPrefix(buf, [0xff, 0xd8, 0xff]);
const isPng = (buf: Buffer) => hasPrefix(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isGif = (buf: Buffer) => hasAsciiAt(buf, 0, 'GIF87a') || hasAsciiAt(buf, 0, 'GIF89a');
const isWebp = (buf: Buffer) => hasAsciiAt(buf, 0, 'RIFF') && hasAsciiAt(buf, 8, 'WEBP');
const isWav = (buf: Buffer) => hasAsciiAt(buf, 0, 'RIFF') && hasAsciiAt(buf, 8, 'WAVE');
const isOgg = (buf: Buffer) => hasAsciiAt(buf, 0, 'OggS');
const isWebm = (buf: Buffer) => hasPrefix(buf, [0x1a, 0x45, 0xdf, 0xa3]);
const isMp4OrIso = (buf: Buffer) =>
  hasAsciiAt(buf, 4, 'ftyp') ||
  hasAsciiAt(buf, 4, 'moov') ||
  hasAsciiAt(buf, 4, 'mdat') ||
  hasAsciiAt(buf, 4, 'wide') ||
  hasAsciiAt(buf, 4, 'free');
const isMp3 = (buf: Buffer) =>
  hasAsciiAt(buf, 0, 'ID3') ||
  (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
const isPdf = (buf: Buffer) => hasAsciiAt(buf, 0, '%PDF-');

const ALLOWED_MIME_MAP: Record<string, AllowedMimeSpec> = {
  'image/jpeg': { ext: '.jpg', verifyMagic: isJpeg },
  'image/jpg': { ext: '.jpg', verifyMagic: isJpeg },
  'image/png': { ext: '.png', verifyMagic: isPng },
  'image/webp': { ext: '.webp', verifyMagic: isWebp },
  'image/gif': { ext: '.gif', verifyMagic: isGif },
  'video/mp4': { ext: '.mp4', verifyMagic: isMp4OrIso },
  'video/webm': { ext: '.webm', verifyMagic: isWebm },
  'video/quicktime': { ext: '.mov', verifyMagic: isMp4OrIso },
  'audio/webm': { ext: '.webm', verifyMagic: isWebm },
  'audio/ogg': { ext: '.ogg', verifyMagic: isOgg },
  'audio/mpeg': { ext: '.mp3', verifyMagic: isMp3 },
  'audio/mp3': { ext: '.mp3', verifyMagic: isMp3 },
  'audio/wav': { ext: '.wav', verifyMagic: isWav },
  'audio/x-wav': { ext: '.wav', verifyMagic: isWav },
  'audio/wave': { ext: '.wav', verifyMagic: isWav },
  'audio/mp4': { ext: '.m4a', verifyMagic: isMp4OrIso },
  'audio/m4a': { ext: '.m4a', verifyMagic: isMp4OrIso },
  'audio/x-m4a': { ext: '.m4a', verifyMagic: isMp4OrIso },
  'application/pdf': { ext: '.pdf', verifyMagic: isPdf },
};

function containsExecutableOrScriptSignature(buf: Buffer): boolean {
  // Reject PE/MZ, ELF, Mach-O, Shebang, ZIP/JAR/APK
  if (hasPrefix(buf, [0x4d, 0x5a])) return true; // MZ (EXE/DLL)
  if (hasPrefix(buf, [0x7f, 0x45, 0x4c, 0x46])) return true; // ELF
  if (hasPrefix(buf, [0x23, 0x21])) return true; // #! script
  if (hasPrefix(buf, [0x50, 0x4b, 0x03, 0x04])) return true; // ZIP/JAR
  if (
    hasPrefix(buf, [0xfe, 0xed, 0xfa, 0xce]) ||
    hasPrefix(buf, [0xce, 0xfa, 0xed, 0xfe]) ||
    hasPrefix(buf, [0xfe, 0xed, 0xfa, 0xcf]) ||
    hasPrefix(buf, [0xcf, 0xfa, 0xed, 0xfe]) ||
    hasPrefix(buf, [0xca, 0xfe, 0xba, 0xbe])
  ) {
    return true;
  }

  const headText = buf.subarray(0, Math.min(buf.length, 1024)).toString('utf8').toLowerCase();
  if (
    headText.includes('<svg') ||
    headText.includes('<script') ||
    headText.includes('<!doctype html') ||
    headText.includes('<html')
  ) {
    return true;
  }

  return false;
}

export function saveUploadedFile(base64DataUrl: string, prefix = 'file'): string {
  ensureStorageInitialized();

  const matches = base64DataUrl.match(/^data:([^;,]+)(?:;[^,]+)*;base64,([A-Za-z0-9+/=\s]+)$/);
  if (!matches || matches.length !== 3) {
    throw new UploadValidationError('Invalid uploaded media payload format');
  }

  const mimeType = matches[1].trim().toLowerCase();
  if (mimeType === 'image/svg+xml' || mimeType.includes('svg') || mimeType.includes('html')) {
    throw new UploadValidationError('SVG and active document uploads are not permitted');
  }

  const spec = ALLOWED_MIME_MAP[mimeType];
  if (!spec) {
    throw new UploadValidationError(`Unsupported or unsafe file type: ${mimeType}`);
  }

  const cleanBase64 = matches[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (estimatedBytes <= 0 || estimatedBytes > MAX_UPLOAD_BYTES) {
    throw new UploadValidationError('Uploaded file exceeds maximum allowed size (8 MB)');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    throw new UploadValidationError('Uploaded file size is invalid or exceeds 8 MB');
  }

  if (containsExecutableOrScriptSignature(buffer)) {
    throw new UploadValidationError('Executable or active script content is blocked');
  }

  if (!spec.verifyMagic(buffer)) {
    throw new UploadValidationError(
      `File content signature does not match declared type (${mimeType})`
    );
  }

  const safePrefix = prefix.replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || 'file';
  const filename = `${safePrefix}_${Date.now()}_${crypto.randomBytes(12).toString('hex')}${spec.ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);

  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new UploadValidationError('Invalid upload destination path');
  }

  fs.writeFileSync(targetPath, buffer);
  return `/uploads/${filename}`;
}

/**
 * One-time / startup-safe migration helper that converts any legacy inline
 * Base64 media inside JSON tables into files inside public/uploads/ while
 * creating table backups before writing and preserving un-migratable legacy links safely.
 */
export async function migrateLegacyBase64ToUploads(): Promise<{
  migratedCount: number;
  skippedCount: number;
}> {
  ensureStorageInitialized();
  let migratedCount = 0;
  let skippedCount = 0;

  const tryConvert = (val: unknown, prefix: string): unknown => {
    if (typeof val !== 'string' || !val.startsWith('data:')) return val;
    try {
      const url = saveUploadedFile(val, prefix);
      migratedCount += 1;
      return url;
    } catch {
      skippedCount += 1;
      return val;
    }
  };

  await withTableLock('users', async () => {
    const rows = await readTableDirect<any>('users');
    let changed = false;
    const next = rows.map((u) => {
      const avatarUrl = tryConvert(u.avatarUrl, 'avatar');
      const coverUrl = tryConvert(u.coverUrl, 'cover');
      const voiceIntroData = tryConvert(u.voiceIntroData, 'voice');
      if (avatarUrl !== u.avatarUrl || coverUrl !== u.coverUrl || voiceIntroData !== u.voiceIntroData) {
        changed = true;
        return { ...u, avatarUrl, coverUrl, voiceIntroData };
      }
      return u;
    });
    if (changed) await writeTableDirect('users', next);
  });

  await withTableLock('posts', async () => {
    const rows = await readTableDirect<any>('posts');
    let changed = false;
    const next = rows.map((p) => {
      if (!Array.isArray(p.mediaUrls)) return p;
      const mediaUrls = p.mediaUrls.map((m: unknown) => tryConvert(m, 'post'));
      if (mediaUrls.some((m: unknown, idx: number) => m !== p.mediaUrls[idx])) {
        changed = true;
        return { ...p, mediaUrls };
      }
      return p;
    });
    if (changed) await writeTableDirect('posts', next);
  });

  await withTableLock('comments', async () => {
    const rows = await readTableDirect<any>('comments');
    let changed = false;
    const next = rows.map((c) => {
      const voiceAudioUrl = tryConvert(c.voiceAudioUrl, 'comment_voice');
      if (voiceAudioUrl !== c.voiceAudioUrl) {
        changed = true;
        return { ...c, voiceAudioUrl };
      }
      return c;
    });
    if (changed) await writeTableDirect('comments', next);
  });

  await withTableLock('stories', async () => {
    const rows = await readTableDirect<any>('stories');
    let changed = false;
    const next = rows.map((s) => {
      const mediaUrl = tryConvert(s.mediaUrl, 'story');
      if (mediaUrl !== s.mediaUrl) {
        changed = true;
        return { ...s, mediaUrl };
      }
      return s;
    });
    if (changed) await writeTableDirect('stories', next);
  });

  await withTableLock('communities', async () => {
    const rows = await readTableDirect<any>('communities');
    let changed = false;
    const next = rows.map((c) => {
      const coverUrl = tryConvert(c.coverUrl, 'community');
      if (coverUrl !== c.coverUrl) {
        changed = true;
        return { ...c, coverUrl };
      }
      return c;
    });
    if (changed) await writeTableDirect('communities', next);
  });

  await withTableLock('channel_posts', async () => {
    const rows = await readTableDirect<any>('channel_posts');
    let changed = false;
    const next = rows.map((cp) => {
      const mediaUrl = tryConvert(cp.mediaUrl, 'channel');
      if (mediaUrl !== cp.mediaUrl) {
        changed = true;
        return { ...cp, mediaUrl };
      }
      return cp;
    });
    if (changed) await writeTableDirect('channel_posts', next);
  });

  await withTableLock('messages', async () => {
    const rows = await readTableDirect<any>('messages');
    let changed = false;
    const next = rows.map((m) => {
      const attachmentUrl = tryConvert(m.attachmentUrl, 'chat');
      if (attachmentUrl !== m.attachmentUrl) {
        changed = true;
        return { ...m, attachmentUrl };
      }
      return m;
    });
    if (changed) await writeTableDirect('messages', next);
  });

  return { migratedCount, skippedCount };
}
