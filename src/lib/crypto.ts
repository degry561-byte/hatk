// Genuine Client-Side End-to-End Encryption using Web Crypto API
// Protocol: ECDH (P-256) Key Agreement + AES-GCM (256-bit) Authenticated Encryption
// Private keys remain strictly inside IndexedDB on the user's device and are NEVER sent to the server.

const DB_NAME = 'hat_e2ee_keystore';
const STORE_NAME = 'device_keys';
const KEY_ID = 'primary_ecdh_p256';

interface StoredKeyBundle {
  id: string;
  privateKeyJwk: JsonWebKey;
  publicKeyJwk: JsonWebKey;
  fingerprint: string;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readStoredBundle(): Promise<StoredKeyBundle | null> {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(KEY_ID);
    req.onsuccess = () => resolve((req.result as StoredKeyBundle) || null);
    req.onerror = () => reject(req.error);
  });
}

async function writeStoredBundle(bundle: StoredKeyBundle): Promise<void> {
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(bundle);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function computePublicFingerprint(jwk: JsonWebKey): Promise<string> {
  const canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical)
  );
  const bytes = Array.from(new Uint8Array(digest));
  return bytes
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

export async function getOrCreateDeviceIdentity(): Promise<{
  publicKeyJwk: JsonWebKey;
  fingerprint: string;
  privateKey: CryptoKey;
}> {
  const existing = await readStoredBundle();
  if (existing) {
    const privateKey = await crypto.subtle.importKey(
      'jwk',
      existing.privateKeyJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveKey']
    );
    return {
      publicKeyJwk: existing.publicKeyJwk,
      fingerprint: existing.fingerprint,
      privateKey,
    };
  }

  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );

  const privateKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const fingerprint = await computePublicFingerprint(publicKeyJwk);

  await writeStoredBundle({
    id: KEY_ID,
    privateKeyJwk,
    publicKeyJwk,
    fingerprint,
  });

  return {
    publicKeyJwk,
    fingerprint,
    privateKey: keyPair.privateKey,
  };
}

async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKeyJwk: JsonWebKey
): Promise<CryptoKey> {
  const peerKey = await crypto.subtle.importKey(
    'jwk',
    peerPublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function bufToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBuf(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function encryptSecretMessage(
  plaintext: string,
  peerPublicKeyJwk: JsonWebKey
): Promise<{
  ciphertext: string;
  iv: string;
  senderPublicKeyJwk: JsonWebKey;
}> {
  const identity = await getOrCreateDeviceIdentity();
  const aesKey = await deriveSharedAesKey(identity.privateKey, peerPublicKeyJwk);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoded
  );

  return {
    ciphertext: bufToBase64(encrypted),
    iv: bufToBase64(iv),
    senderPublicKeyJwk: identity.publicKeyJwk,
  };
}

export async function decryptSecretMessage(
  ciphertext: string,
  ivB64: string,
  peerPublicKeyJwk: JsonWebKey
): Promise<string> {
  const identity = await getOrCreateDeviceIdentity();
  const aesKey = await deriveSharedAesKey(identity.privateKey, peerPublicKeyJwk);
  const ivBytes = base64ToBuf(ivB64);
  const cipherBytes = base64ToBuf(ciphertext);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes.buffer as ArrayBuffer },
    aesKey,
    cipherBytes.buffer as ArrayBuffer
  );

  return new TextDecoder().decode(decrypted);
}
