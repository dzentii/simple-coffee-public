import { decryptPersonalText } from './personalDataCrypto';

export interface PersonNameParts {
  lastName: string | null;
  firstName: string | null;
  patronymic: string | null;
}

const normalizePart = (value: unknown): string | null => {
  const decrypted = decryptPersonalText(value);
  if (typeof decrypted !== 'string') {
    return null;
  }

  const normalized = decrypted.replace(/\s+/g, ' ').trim();
  return normalized || null;
};

const splitWords = (fullName: string): string[] => {
  return fullName
    .trim()
    .split(/\s+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
};

export const splitMoodleFullName = (fullNameRaw: unknown): PersonNameParts => {
  const normalizedFullName = normalizePart(fullNameRaw);
  if (!normalizedFullName) {
    return {
      lastName: null,
      firstName: null,
      patronymic: null
    };
  }

  const words = splitWords(normalizedFullName);

  const patronymic = words.length > 2 ? words.slice(2).join(' ') : null;

  return {
    // По бизнес-правилу: первое слово — фамилия, второе — имя.
    lastName: words[0] || null,
    firstName: words[1] || null,
    // Если слов больше двух — остаток считается отчеством.
    patronymic
  };
};

export const getPersonNameWithFallback = (
  fullNameRaw: unknown,
  lastNameRaw: unknown,
  firstNameRaw: unknown,
  patronymicRaw: unknown
): PersonNameParts => {
  const parsed = splitMoodleFullName(fullNameRaw);

  return {
    lastName: normalizePart(lastNameRaw) || parsed.lastName,
    firstName: normalizePart(firstNameRaw) || parsed.firstName,
    patronymic: normalizePart(patronymicRaw) || parsed.patronymic
  };
};

export const composePersonFullName = (
  lastNameRaw: unknown,
  firstNameRaw: unknown,
  patronymicRaw: unknown,
  fallbackFullNameRaw?: unknown
): string => {
  const parts = getPersonNameWithFallback(
    fallbackFullNameRaw,
    lastNameRaw,
    firstNameRaw,
    patronymicRaw
  );

  return [parts.lastName, parts.firstName, parts.patronymic]
    .filter((part): part is string => Boolean(part))
    .join(' ')
    .trim();
};
