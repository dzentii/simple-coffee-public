const TECHNICAL_IMPORT_EMAIL_REGEX = /^(?:import\.)?[a-f0-9]{16,}@(simplecoffee\.local|simplecoffee\.ru)$/i;

export const isTechnicalImportEmail = (value: unknown): value is string => {
  if (typeof value !== 'string') {
    return false;
  }

  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  return TECHNICAL_IMPORT_EMAIL_REGEX.test(normalized);
};
