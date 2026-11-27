import { timingSafeEqual } from 'crypto';

export const INTERNAL_SERVICE_TOKEN_HEADER = 'x-service-token';

export const getExpectedInternalToken = (): string | undefined => {
  const token = process.env.INTERNAL_SERVICE_TOKEN;
  if (!token) {
    return undefined;
  }

  const normalized = token.trim();
  return normalized.length > 0 ? normalized : undefined;
};

const toTokenBuffer = (value: string): Buffer => Buffer.from(value, 'utf8');

export const isInternalTokenValid = (providedToken?: string): boolean => {
  const expectedToken = getExpectedInternalToken();

  // In local/dev mode token may be omitted intentionally.
  if (!expectedToken) {
    return true;
  }

  if (!providedToken) {
    return false;
  }

  const expectedBuffer = toTokenBuffer(expectedToken);
  const providedBuffer = toTokenBuffer(providedToken);

  if (expectedBuffer.length !== providedBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, providedBuffer);
};
