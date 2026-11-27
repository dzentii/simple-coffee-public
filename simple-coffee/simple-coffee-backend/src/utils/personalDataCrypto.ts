import crypto from 'crypto';

const ENCRYPTION_PREFIX = 'v1';
const ENCRYPTION_ALGORITHM = 'aes-256-gcm';
const ENCRYPTION_IV_LENGTH = 12;

const normalizeEncryptionKeyMaterial = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

const getEncryptionKeyMaterials = (): string[] => {
  const candidates = [
    process.env.PERSONAL_DATA_ENCRYPTION_KEY,
    process.env.DATA_ENCRYPTION_KEY,
    process.env.JWT_SECRET,
    process.env.INTERNAL_SERVICE_TOKEN
  ]
    .map((value) => normalizeEncryptionKeyMaterial(value))
    .filter((value): value is string => Boolean(value));

  return Array.from(new Set(candidates));
};

const getEncryptionKeyMaterial = (): string => {
  const [key] = getEncryptionKeyMaterials();
  if (!key) {
    throw new Error('Personal data encryption key is not configured');
  }

  return key;
};

const deriveEncryptionKey = (material: string): Buffer => {
  return crypto.createHash('sha256').update(material, 'utf8').digest();
};

const getEncryptionKey = (): Buffer => {
  return deriveEncryptionKey(getEncryptionKeyMaterial());
};

const isEncryptedPayload = (value: string): boolean => {
  return value.startsWith(`${ENCRYPTION_PREFIX}:`);
};

const decryptPayload = (value: string): string => {
  const parts = value.split(':');
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_PREFIX) {
    return value;
  }

  const [, ivHex, authTagHex, cipherHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const cipherText = Buffer.from(cipherHex, 'hex');
  const keyMaterials = getEncryptionKeyMaterials();
  let lastError: unknown;

  for (const keyMaterial of keyMaterials) {
    try {
      const decipher = crypto.createDecipheriv(
        ENCRYPTION_ALGORITHM,
        deriveEncryptionKey(keyMaterial),
        iv
      );
      decipher.setAuthTag(authTag);

      return Buffer.concat([decipher.update(cipherText), decipher.final()]).toString('utf8');
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError instanceof Error) {
    throw lastError;
  }

  throw new Error('Unable to decrypt personal data payload');
};

const encryptPayload = (value: string): string => {
  const iv = crypto.randomBytes(ENCRYPTION_IV_LENGTH);
  const cipher = crypto.createCipheriv(ENCRYPTION_ALGORITHM, getEncryptionKey(), iv);
  const cipherText = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    ENCRYPTION_PREFIX,
    iv.toString('hex'),
    authTag.toString('hex'),
    cipherText.toString('hex')
  ].join(':');
};

const normalizePlainText = (value: string, collapseWhitespace: boolean): string => {
  const normalized = collapseWhitespace ? value.replace(/\s+/g, ' ').trim() : value.trim();
  return normalized;
};

export const encryptPersonalText = (
  value: unknown,
  options: { collapseWhitespace?: boolean } = {}
): string | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new Error('Expected string value for encryption');
  }

  const normalized = normalizePlainText(value, Boolean(options.collapseWhitespace));
  if (!normalized) {
    return null;
  }

  if (isEncryptedPayload(normalized)) {
    return normalized;
  }

  return encryptPayload(normalized);
};

export const decryptPersonalText = (value: unknown): string | null => {
  if (value === undefined || value === null) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value !== 'string') {
    return String(value);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (!isEncryptedPayload(trimmed)) {
    return trimmed;
  }

  try {
    return decryptPayload(trimmed);
  } catch {
    return trimmed;
  }
};

export const encryptPersonalDate = (value: unknown): string | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  let date: Date | null = null;
  if (value instanceof Date) {
    date = Number.isNaN(value.getTime()) ? null : value;
  } else if (typeof value === 'string' || typeof value === 'number') {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed && isEncryptedPayload(trimmed)) {
        return trimmed;
      }
    }

    const parsed = new Date(value);
    date = Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (!date) {
    throw new Error('Expected valid date value for encryption');
  }

  return encryptPayload(date.toISOString());
};

export const decryptPersonalDate = (value: unknown): Date | null => {
  if (value === undefined || value === null) {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const decrypted = isEncryptedPayload(trimmed) ? decryptPersonalText(trimmed) : trimmed;
  if (!decrypted) {
    return null;
  }

  const parsed = new Date(decrypted);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const encryptPersonalJson = (value: unknown): string | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    if (isEncryptedPayload(trimmed)) {
      return trimmed;
    }

    return encryptPayload(trimmed);
  }

  return encryptPayload(JSON.stringify(value));
};

export const decryptPersonalJson = <T = unknown>(value: unknown): T | null => {
  const decrypted = decryptPersonalText(value);
  if (!decrypted) {
    return null;
  }

  try {
    return JSON.parse(decrypted) as T;
  } catch {
    return null;
  }
};
