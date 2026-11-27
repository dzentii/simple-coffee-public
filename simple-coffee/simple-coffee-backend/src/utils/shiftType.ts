export type ShiftRoleType = 'barista' | 'manager';
export type LegacyShiftType = 'work';
export type StoredShiftType = ShiftRoleType | LegacyShiftType;

export const normalizeShiftType = (value?: string | null): ShiftRoleType => {
  return value === 'manager' ? 'manager' : 'barista';
};

export const getShiftTypeLabel = (value?: string | null): string => {
  return normalizeShiftType(value) === 'manager' ? 'Смена менеджера' : 'Смена бариста';
};

export const isManagerShiftType = (value?: string | null): boolean => normalizeShiftType(value) === 'manager';

export const isBaristaShiftType = (value?: string | null): boolean => normalizeShiftType(value) === 'barista';

export const isWorklikeShiftType = (value?: string | null): boolean => {
  return value === 'work' || value === 'barista' || value === 'manager';
};

export const getShiftTypeFilterValues = (value?: string | null): StoredShiftType[] => {
  const normalized = normalizeShiftType(value);
  return normalized === 'manager' ? ['manager'] : ['work', 'barista'];
};

export const canUserHaveShiftType = (userRole: string | null | undefined, shiftType: string | null | undefined): boolean => {
  const normalizedType = normalizeShiftType(shiftType);
  const role = String(userRole || '').trim().toLowerCase();

  if (normalizedType === 'barista') {
    return role === 'barista' || role === 'manager' || role === 'supervisor' || role === 'admin';
  }

  return role === 'manager' || role === 'supervisor' || role === 'admin';
};
