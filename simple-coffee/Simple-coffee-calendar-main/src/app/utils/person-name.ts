export interface PersonNameLike {
  fullName?: string | null;
  lastName?: string | null;
  firstName?: string | null;
  patronymic?: string | null;
  email?: string | null;
}

const normalizePart = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.replace(/\s+/g, ' ').trim();
};

const looksEncrypted = (value: string): boolean => /^v\d+:/.test(value.trim());

export const composeDisplayName = (value: PersonNameLike | null | undefined): string => {
  if (!value) {
    return '';
  }

  const parts = [normalizePart(value.lastName), normalizePart(value.firstName), normalizePart(value.patronymic)]
    .filter(Boolean);
  if (parts.length > 0) {
    return parts.join(' ');
  }

  const fullName = normalizePart(value.fullName);
  if (fullName && !looksEncrypted(fullName)) {
    return fullName;
  }

  return normalizePart(value.email);
};
