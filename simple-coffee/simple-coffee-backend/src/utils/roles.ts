export const USER_ROLES = ['barista', 'manager', 'supervisor', 'admin'] as const;

export type UserRole = (typeof USER_ROLES)[number];
export type ManagerLikeRole = 'manager' | 'supervisor';

const USER_ROLES_SET = new Set<string>(USER_ROLES);

export const isValidUserRole = (value: unknown): value is UserRole => {
  return typeof value === 'string' && USER_ROLES_SET.has(value);
};

export const isManagerLikeRole = (value: unknown): value is ManagerLikeRole => {
  return value === 'manager' || value === 'supervisor';
};

export const ADMIN_MANAGER_ROLES: string[] = ['admin', 'manager', 'supervisor'];
export const ADMIN_MANAGER_BARISTA_ROLES: string[] = ['admin', 'manager', 'supervisor', 'barista'];
