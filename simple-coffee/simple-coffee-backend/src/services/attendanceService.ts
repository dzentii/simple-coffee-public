import { Types } from 'mongoose';
import { CoffeeShop } from '../models/CoffeeShop';
import { Shift, IShift } from '../models/Shift';
import { User } from '../models/User';
import {
  IWorkAttendance,
  WorkAttendance,
  WorkAttendanceCompletionSource
} from '../models/WorkAttendance';
import {
  getIdentityCoffeeShopById,
  getIdentityUserById,
  IdentityCoffeeShopSnapshot
} from './identityService';
import { UserRole, isManagerLikeRole } from '../utils/roles';
import { isWorklikeShiftType } from '../utils/shiftType';
import { logger } from '../utils/logger';

export type AttendanceScope = 'all' | 'home' | 'other';

export class AttendanceServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = 'AttendanceServiceError';
    this.statusCode = statusCode;
  }
}

export interface AttendanceSnapshot {
  id: string;
  _id: string;
  shiftId: string;
  userId: string;
  coffeeShopId: string;
  homeCoffeeShopId: string | null;
  scheduledDate: Date;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  scheduledMinutes: number;
  actualStartAt: Date;
  actualEndAt: Date | null;
  actualMinutes: number;
  lateMinutes: number;
  creditedMinutes: number;
  startIp: string | null;
  endIp: string | null;
  completionSource: WorkAttendanceCompletionSource | null;
  status: 'active' | 'completed';
  isHomeCoffeeShop: boolean;
  attendanceScope: AttendanceScope;
}

export interface AttendanceSummary {
  attendanceSessionsCount: number;
  attendanceCompletedSessionsCount: number;
  attendanceActiveSessionsCount: number;
  attendanceTotalMinutesInPeriod: number;
  attendanceTotalHoursInPeriod: number;
  attendanceHomeMinutesInPeriod: number;
  attendanceHomeHoursInPeriod: number;
  attendanceOtherMinutesInPeriod: number;
  attendanceOtherHoursInPeriod: number;
  attendanceLateMinutesInPeriod: number;
  attendancePayroll: number;
}

export interface AttendanceSummaryParams {
  dateFrom?: string;
  dateTo?: string;
  coffeeShopId?: string;
  attendanceScope?: AttendanceScope;
}

export interface UserAttendanceSummaryParams extends AttendanceSummaryParams {
  userCoffeeShopId?: string | null;
}

const DEFAULT_EARLY_GRACE_MINUTES = 20;
const DEFAULT_FINISH_GRACE_HOURS = 2;
const DEFAULT_TIMEZONE = 'Asia/Yekaterinburg';
const DEFAULT_ATTENDANCE_MAINTENANCE_INTERVAL_MS = 60_000;

let attendanceMaintenanceIntervalId: ReturnType<typeof setInterval> | null = null;
let attendanceMaintenanceInFlight = false;

const toObjectIdString = (value: unknown): string => {
  if (!value) {
    return '';
  }

  if (typeof value === 'string') {
    return value;
  }

  if (value instanceof Types.ObjectId) {
    return value.toHexString();
  }

  if (typeof value === 'object') {
    const objectId = (value as { id?: unknown; _id?: unknown }).id ?? (value as { _id?: unknown })._id;
    return objectId ? String(objectId) : '';
  }

  return String(value);
};

const normalizeDateRange = (dateString?: string, endOfDay = false): Date | undefined => {
  if (!dateString) {
    return undefined;
  }

  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  if (endOfDay) {
    date.setHours(23, 59, 59, 999);
  } else {
    date.setHours(0, 0, 0, 0);
  }

  return date;
};

const parseTimeToMinutes = (timeValue: string): number | null => {
  const parts = String(timeValue || '').split(':');
  if (parts.length !== 2) {
    return null;
  }

  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) {
    return null;
  }

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
};

const getTimeZoneParts = (
  date: Date,
  timeZone: string
): { year: number; month: number; day: number; hour: number; minute: number; second: number } => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = formatter.formatToParts(date).reduce<Record<string, string>>((acc, part) => {
    if (part.type !== 'literal') {
      acc[part.type] = part.value;
    }

    return acc;
  }, {});

  const hourRaw = Number(parts.hour || '0');

  return {
    year: Number(parts.year || '1970'),
    month: Number(parts.month || '1'),
    day: Number(parts.day || '1'),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(parts.minute || '0'),
    second: Number(parts.second || '0')
  };
};

const buildTimeZoneDateTime = (
  baseDate: Date,
  timeValue: string,
  timeZone: string
): Date | null => {
  const minutes = parseTimeToMinutes(timeValue);
  if (minutes === null || Number.isNaN(baseDate.getTime())) {
    return null;
  }

  const { year, month, day } = getTimeZoneParts(baseDate, timeZone);
  const hours = Math.floor(minutes / 60);
  const minutesPart = minutes % 60;
  const desiredUtcEquivalent = Date.UTC(year, month - 1, day, hours, minutesPart, 0, 0);

  let result = new Date(desiredUtcEquivalent);

  for (let iteration = 0; iteration < 2; iteration += 1) {
    const parts = getTimeZoneParts(result, timeZone);
    const actualLocalAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0
    );
    const diff = desiredUtcEquivalent - actualLocalAsUtc;
    if (diff === 0) {
      break;
    }
    result = new Date(result.getTime() + diff);
  }

  return result;
};

const resolveShiftWindow = (
  shift: Pick<IShift, 'date' | 'startTime' | 'endTime'>,
  timezone: string
): { startAt: Date; endAt: Date; scheduledMinutes: number } | null => {
  if (!(shift.date instanceof Date) || Number.isNaN(shift.date.getTime())) {
    return null;
  }

  const startMinutes = parseTimeToMinutes(shift.startTime || '');
  const endMinutes = parseTimeToMinutes(shift.endTime || '');
  if (startMinutes === null || endMinutes === null) {
    return null;
  }

  const startAt = buildTimeZoneDateTime(shift.date, shift.startTime || '', timezone);
  const endAtBase = buildTimeZoneDateTime(shift.date, shift.endTime || '', timezone);
  if (!startAt || !endAtBase) {
    return null;
  }

  const endAt = new Date(endAtBase.getTime());
  if (endMinutes < startMinutes) {
    endAt.setTime(endAt.getTime() + 24 * 60 * 60 * 1000);
  }

  const scheduledMinutes = Math.max(0, Math.round((endAt.getTime() - startAt.getTime()) / 60000));

  return { startAt, endAt, scheduledMinutes };
};

const normalizeIpAddress = (value: unknown): string | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const noPort = trimmed.startsWith('[') && trimmed.includes(']')
    ? trimmed.slice(1, trimmed.indexOf(']'))
    : trimmed;

  const normalized = noPort.toLowerCase().startsWith('::ffff:') ? noPort.slice(7) : noPort;
  const finalValue = normalized.trim().toLowerCase();
  return finalValue || null;
};

const uniqueNonEmpty = (values: Array<string | null | undefined>): string[] => {
  return Array.from(
    new Set(
      values
        .map((value) => normalizeIpAddress(value))
        .filter((value): value is string => Boolean(value))
    )
  );
};

export const collectRequestIpCandidates = (request: {
  ip?: string;
  ips?: string[];
  headers?: Record<string, unknown>;
  socketRemoteAddress?: string | null;
}): string[] => {
  const forwardedForRaw = request.headers?.['x-forwarded-for'];
  const forwardedForValues = Array.isArray(forwardedForRaw)
    ? forwardedForRaw.flatMap((entry) => String(entry).split(','))
    : typeof forwardedForRaw === 'string'
      ? forwardedForRaw.split(',')
      : [];

  return uniqueNonEmpty([
    request.ip,
    ...(Array.isArray(request.ips) ? request.ips : []),
    ...(forwardedForValues.length ? forwardedForValues : []),
    request.socketRemoteAddress
  ]);
};

const normalizeAllowedIps = (allowedIps: unknown): string[] => {
  if (!Array.isArray(allowedIps)) {
    return [];
  }

  const normalized = uniqueNonEmpty(allowedIps.map((value) => String(value)));
  if (normalized.length > 0) {
    return normalized;
  }

  if (process.env.NODE_ENV !== 'production') {
    return ['127.0.0.1', '::1'];
  }

  return [];
};

const hasAllowedIpMatch = (candidates: string[], allowedIps: string[]): string | null => {
  const allowed = new Set(allowedIps);
  for (const candidate of candidates) {
    if (allowed.has(candidate)) {
      return candidate;
    }
  }

  return null;
};

const getAttendanceGraceMinutes = (): number => {
  const raw = Number(process.env.ATTENDANCE_EARLY_GRACE_MINUTES || DEFAULT_EARLY_GRACE_MINUTES);
  if (!Number.isFinite(raw) || raw < 0) {
    return DEFAULT_EARLY_GRACE_MINUTES;
  }

  return Math.min(Math.floor(raw), 60);
};

const getAttendanceFinishGraceHours = (): number => {
  const raw = Number(process.env.ATTENDANCE_FINISH_GRACE_HOURS || DEFAULT_FINISH_GRACE_HOURS);
  if (!Number.isFinite(raw) || raw < 0) {
    return DEFAULT_FINISH_GRACE_HOURS;
  }

  return Math.min(Math.max(Math.floor(raw), 0), 24);
};

const getAttendanceMaintenanceIntervalMs = (): number => {
  const raw = Number(
    process.env.ATTENDANCE_AUTOCOMPLETE_INTERVAL_MS || DEFAULT_ATTENDANCE_MAINTENANCE_INTERVAL_MS
  );
  if (!Number.isFinite(raw) || raw < 5_000) {
    return DEFAULT_ATTENDANCE_MAINTENANCE_INTERVAL_MS;
  }

  return Math.min(Math.floor(raw), 60 * 60 * 1000);
};

const getAttendanceTimezone = (coffeeShopTimezone?: string | null): string => {
  const timezone = typeof coffeeShopTimezone === 'string' ? coffeeShopTimezone.trim() : '';
  return timezone || DEFAULT_TIMEZONE;
};

const getCoffeeShopId = (coffeeShop: unknown): string => {
  return toObjectIdString(coffeeShop);
};

const getHomeCoffeeShopId = (userCoffeeShop: unknown): string | null => {
  const id = toObjectIdString(userCoffeeShop);
  return id || null;
};

const buildAttendanceResponse = (
  attendance: IWorkAttendance | any,
  attendanceScope: AttendanceScope = 'all'
): AttendanceSnapshot => {
  const shiftId = toObjectIdString(attendance.shift);
  const userId = toObjectIdString(attendance.user);
  const coffeeShopId = toObjectIdString(attendance.coffeeShop);
  const homeCoffeeShopId = getHomeCoffeeShopId(attendance.homeCoffeeShop);
  const isHomeCoffeeShop = Boolean(homeCoffeeShopId && homeCoffeeShopId === coffeeShopId);

  return {
    id: attendance.id || attendance._id?.toString(),
    _id: attendance._id,
    shiftId,
    userId,
    coffeeShopId,
    homeCoffeeShopId,
    scheduledDate: attendance.scheduledDate,
    scheduledStartAt: attendance.scheduledStartAt,
    scheduledEndAt: attendance.scheduledEndAt,
    scheduledMinutes: attendance.scheduledMinutes,
    actualStartAt: attendance.actualStartAt,
    actualEndAt: attendance.actualEndAt || null,
    actualMinutes: attendance.actualMinutes || 0,
    lateMinutes: attendance.lateMinutes || 0,
    creditedMinutes: attendance.creditedMinutes || 0,
    startIp: attendance.startIp || null,
    endIp: attendance.endIp || null,
    completionSource: attendance.completionSource || null,
    status: attendance.status,
    isHomeCoffeeShop,
    attendanceScope
  };
};

const calculateAttendanceMinutes = (params: {
  attendance: IWorkAttendance | any;
  scheduledMinutes: number;
  now: Date;
}): {
  actualMinutes: number;
  lateMinutes: number;
  creditedMinutes: number;
} => {
  const actualStartAt = new Date(params.attendance.actualStartAt);
  const actualEndAt = params.attendance.actualEndAt ? new Date(params.attendance.actualEndAt) : params.now;
  const actualMinutes = Math.max(
    0,
    Math.floor((actualEndAt.getTime() - actualStartAt.getTime()) / 60000)
  );

  const lateMinutes = Math.max(0, Math.floor(Number(params.attendance.lateMinutes || 0)));
  const remainingScheduledMinutes = Math.max(params.scheduledMinutes - lateMinutes, 0);
  const creditedMinutes = Math.max(0, Math.min(actualMinutes, remainingScheduledMinutes));

  return { actualMinutes, lateMinutes, creditedMinutes };
};

const matchAttendanceScope = (isHomeCoffeeShop: boolean, attendanceScope: AttendanceScope): boolean => {
  if (attendanceScope === 'home') {
    return isHomeCoffeeShop;
  }

  if (attendanceScope === 'other') {
    return !isHomeCoffeeShop;
  }

  return true;
};

const isShiftPast = (endAt: Date, now: Date): boolean => {
  return endAt.getTime() <= now.getTime();
};

const toNumberWithTwoDecimals = (value: number): number => {
  return Number(value.toFixed(2));
};

const buildAttendanceSummaryFromShifts = async (params: {
  shifts: any[];
  attendanceDocs: any[];
  coffeeShopTimezoneById: Record<string, string>;
  userCoffeeShopById: Record<string, string | null>;
  attendanceScope: AttendanceScope;
  now?: Date;
}): Promise<AttendanceSummary> => {
  const now = params.now || new Date();
  const attendanceByShiftId = new Map<string, any>();
  for (const attendance of params.attendanceDocs) {
    attendanceByShiftId.set(toObjectIdString(attendance.shift), attendance);
  }

  let attendanceSessionsCount = 0;
  let attendanceCompletedSessionsCount = 0;
  let attendanceActiveSessionsCount = 0;
  let attendanceTotalMinutesInPeriod = 0;
  let attendanceHomeMinutesInPeriod = 0;
  let attendanceOtherMinutesInPeriod = 0;
  let attendanceLateMinutesInPeriod = 0;
  let attendancePayroll = 0;

  for (const shift of params.shifts) {
    const shiftId = toObjectIdString(shift._id || shift.id);
    if (!shiftId) {
      continue;
    }

    const coffeeShopId = getCoffeeShopId(shift.coffeeShop);
    const timezone = getAttendanceTimezone(params.coffeeShopTimezoneById[coffeeShopId]);
    const window = resolveShiftWindow(shift, timezone);
    if (!window) {
      continue;
    }

    const userCoffeeShopId = params.userCoffeeShopById[toObjectIdString(shift.user)] || null;
    const attendance = attendanceByShiftId.get(shiftId);
    let actualMinutes = 0;
    let lateMinutes = 0;
    let creditedMinutes = 0;
    let status: 'active' | 'completed' | 'legacy' = 'legacy';
    let homeCoffeeShopId: string | null = null;

    if (attendance) {
      homeCoffeeShopId = getHomeCoffeeShopId(attendance.homeCoffeeShop) || userCoffeeShopId;
      const isHomeCoffeeShop = Boolean(homeCoffeeShopId && homeCoffeeShopId === coffeeShopId);
      if (!matchAttendanceScope(isHomeCoffeeShop, params.attendanceScope)) {
        continue;
      }

      const calculated = calculateAttendanceMinutes({
        attendance,
        scheduledMinutes: window.scheduledMinutes,
        now
      });

      actualMinutes = calculated.actualMinutes;
      lateMinutes = calculated.lateMinutes;
      creditedMinutes = calculated.creditedMinutes;
      status = attendance.status === 'active' ? 'active' : 'completed';
    } else {
      const isHomeCoffeeShop = Boolean(userCoffeeShopId && userCoffeeShopId === coffeeShopId);
      if (!matchAttendanceScope(isHomeCoffeeShop, params.attendanceScope)) {
        continue;
      }

      if (!isShiftPast(window.endAt, now)) {
        continue;
      }

      homeCoffeeShopId = userCoffeeShopId;
      actualMinutes = window.scheduledMinutes;
      creditedMinutes = window.scheduledMinutes;
      lateMinutes = 0;
      status = 'legacy';
    }

    if (creditedMinutes <= 0) {
      continue;
    }

    attendanceSessionsCount += 1;
    attendanceTotalMinutesInPeriod += creditedMinutes;
    attendanceLateMinutesInPeriod += lateMinutes;
    attendancePayroll += (creditedMinutes / 60) * Number(shift.hourlyRate || 0);

    const isHomeCoffeeShop = Boolean(homeCoffeeShopId && homeCoffeeShopId === coffeeShopId);
    if (isHomeCoffeeShop) {
      attendanceHomeMinutesInPeriod += creditedMinutes;
    } else {
      attendanceOtherMinutesInPeriod += creditedMinutes;
    }

    if (status === 'active') {
      attendanceActiveSessionsCount += 1;
    } else {
      attendanceCompletedSessionsCount += 1;
    }
  }

  return {
    attendanceSessionsCount,
    attendanceCompletedSessionsCount,
    attendanceActiveSessionsCount,
    attendanceTotalMinutesInPeriod,
    attendanceTotalHoursInPeriod: toNumberWithTwoDecimals(attendanceTotalMinutesInPeriod / 60),
    attendanceHomeMinutesInPeriod,
    attendanceHomeHoursInPeriod: toNumberWithTwoDecimals(attendanceHomeMinutesInPeriod / 60),
    attendanceOtherMinutesInPeriod,
    attendanceOtherHoursInPeriod: toNumberWithTwoDecimals(attendanceOtherMinutesInPeriod / 60),
    attendanceLateMinutesInPeriod,
    attendancePayroll: toNumberWithTwoDecimals(attendancePayroll)
  };
};

const buildShiftFilterDateRange = (dateFrom?: string, dateTo?: string): Record<string, Date> => {
  const range: Record<string, Date> = {};

  const start = normalizeDateRange(dateFrom, false);
  const end = normalizeDateRange(dateTo, true);
  if (start) {
    range.$gte = start;
  }
  if (end) {
    range.$lte = end;
  }

  return range;
};

const fetchAttendanceContext = async (
  shiftIdRaw: string,
  userIdRaw: string,
  userCoffeeShopIdRaw?: string | null
) => {
  const shiftId = toObjectIdString(shiftIdRaw);
  const userId = toObjectIdString(userIdRaw);

  if (!Types.ObjectId.isValid(shiftId)) {
    throw new AttendanceServiceError('Некорректный shiftId', 400);
  }

  const shift = await Shift.findById(shiftId);
  if (!shift) {
    throw new AttendanceServiceError('Смена не найдена', 404);
  }

  if (toObjectIdString(shift.user) !== userId) {
    throw new AttendanceServiceError('Недостаточно прав для этой смены', 403);
  }

  if (!isWorklikeShiftType(shift.type) || !shift.startTime || !shift.endTime) {
    throw new AttendanceServiceError('Отмечать можно только рабочие смены', 400);
  }

  let resolvedCoffeeShopId =
    toObjectIdString(shift.coffeeShop) || toObjectIdString(userCoffeeShopIdRaw) || null;

  if (!resolvedCoffeeShopId) {
    const shiftCreatorId = toObjectIdString(shift.createdBy);
    if (shiftCreatorId) {
      const shiftCreator = await getIdentityUserById(shiftCreatorId);
      resolvedCoffeeShopId = shiftCreator?.coffeeShopId || null;
    }
  }

  if (!resolvedCoffeeShopId) {
    const identityUser = await getIdentityUserById(userId);
    resolvedCoffeeShopId = identityUser?.coffeeShopId || null;
  }

  if (!resolvedCoffeeShopId || !Types.ObjectId.isValid(resolvedCoffeeShopId)) {
    throw new AttendanceServiceError(
      `Кофейня смены не найдена: shift=${toObjectIdString(shift.coffeeShop) || 'empty'}, createdBy=${toObjectIdString(shift.createdBy) || 'empty'}, user=${toObjectIdString(userCoffeeShopIdRaw) || 'empty'}`,
      404
    );
  }

  const coffeeShop = await getIdentityCoffeeShopById(resolvedCoffeeShopId);

  if (!coffeeShop) {
    throw new AttendanceServiceError(
      `Кофейня смены не найдена в identity-service: ${resolvedCoffeeShopId}`,
      404
    );
  }

  if (coffeeShop.isActive === false) {
    throw new AttendanceServiceError('Кофейня отключена', 400);
  }

  const scheduledWindow = resolveShiftWindow(shift, getAttendanceTimezone(coffeeShop.timezone));
  if (!scheduledWindow) {
    throw new AttendanceServiceError('Не удалось определить время смены', 400);
  }

  return {
    shift,
    coffeeShop,
    scheduledWindow,
    resolvedCoffeeShopId
  };
};

const assertAttendanceIpAllowed = (
  requestIpCandidates: string[],
  coffeeShop: Pick<IdentityCoffeeShopSnapshot, 'attendanceAllowedIps' | 'name'>
): string => {
  const allowedIps = normalizeAllowedIps(coffeeShop.attendanceAllowedIps);
  if (!allowedIps.length) {
    throw new AttendanceServiceError(
      `Для кофейни "${coffeeShop.name}" не настроены IP-адреса для attendance`,
      403
    );
  }

  const matchedIp = hasAllowedIpMatch(requestIpCandidates, allowedIps);
  if (!matchedIp) {
    throw new AttendanceServiceError('Действие доступно только из Wi-Fi кофейни', 403);
  }

  return matchedIp;
};

const getExistingAttendance = async (shiftId: string): Promise<IWorkAttendance | null> => {
  return WorkAttendance.findOne({ shift: shiftId });
};

const getExistingActiveAttendanceForUser = async (userId: string): Promise<IWorkAttendance | null> => {
  return WorkAttendance.findOne({ user: userId, status: 'active' }).sort({ actualStartAt: -1 });
};

const isMongoDuplicateKeyError = (error: unknown): boolean => {
  return Boolean(error) && typeof error === 'object' && (error as { name?: string }).name === 'MongoServerError' && (error as { code?: number }).code === 11000;
};

const getAttendanceCompletionEndAt = (
  attendance: Pick<IWorkAttendance, 'actualStartAt' | 'scheduledEndAt'>,
  requestedEndAt: Date
): Date => {
  const actualStartAt = new Date(attendance.actualStartAt);
  const scheduledEndAt = new Date(attendance.scheduledEndAt);
  const clampedEndAt = new Date(Math.min(requestedEndAt.getTime(), scheduledEndAt.getTime()));
  if (clampedEndAt.getTime() < actualStartAt.getTime()) {
    return actualStartAt;
  }

  return clampedEndAt;
};

const completeAttendanceRecord = async (params: {
  attendance: IWorkAttendance;
  scheduledMinutes: number;
  completionSource: WorkAttendanceCompletionSource;
  completedAt: Date;
  endIp?: string | null;
}): Promise<IWorkAttendance> => {
  const effectiveEndAt = getAttendanceCompletionEndAt(params.attendance, params.completedAt);
  const { actualMinutes, lateMinutes, creditedMinutes } = calculateAttendanceMinutes({
    attendance: {
      ...params.attendance.toObject(),
      actualEndAt: effectiveEndAt
    },
    scheduledMinutes: params.scheduledMinutes,
    now: effectiveEndAt
  });

  params.attendance.actualEndAt = effectiveEndAt;
  params.attendance.actualMinutes = actualMinutes;
  params.attendance.lateMinutes = lateMinutes;
  params.attendance.creditedMinutes = creditedMinutes;
  params.attendance.status = 'completed';
  params.attendance.endIp = params.endIp || null;
  params.attendance.completionSource = params.completionSource;

  await params.attendance.save();
  return params.attendance;
};

export const serializeAttendance = (
  attendance: IWorkAttendance | any,
  attendanceScope: AttendanceScope = 'all'
): AttendanceSnapshot => buildAttendanceResponse(attendance, attendanceScope);

export const startAttendance = async (params: {
  shiftId: string;
  userId: string;
  userCoffeeShopId?: string | null;
  requestIpCandidates: string[];
}): Promise<AttendanceSnapshot> => {
  const { shift, coffeeShop, scheduledWindow, resolvedCoffeeShopId } = await fetchAttendanceContext(
    params.shiftId,
    params.userId,
    params.userCoffeeShopId || null
  );

  const matchedIp = assertAttendanceIpAllowed(params.requestIpCandidates, coffeeShop);
  const shiftId = toObjectIdString(shift._id);

  const existingAttendance = await getExistingAttendance(shiftId);
  if (existingAttendance) {
    if (existingAttendance.status === 'active') {
      return serializeAttendance(existingAttendance, 'all');
    }

    throw new AttendanceServiceError('Для этой смены attendance уже завершен', 409);
  }

  const existingUserAttendance = await getExistingActiveAttendanceForUser(params.userId);
  if (existingUserAttendance) {
    const activeShiftId = toObjectIdString(existingUserAttendance.shift);
    if (activeShiftId === shiftId) {
      return serializeAttendance(existingUserAttendance, 'all');
    }

    throw new AttendanceServiceError(
      `У сотрудника уже есть незавершенная смена (${activeShiftId}). Сначала завершите её.`,
      409
    );
  }

  const now = new Date();
  const graceMinutes = getAttendanceGraceMinutes();
  const earliestAllowedStart = new Date(scheduledWindow.startAt.getTime() - graceMinutes * 60_000);
  if (now.getTime() < earliestAllowedStart.getTime()) {
    throw new AttendanceServiceError(
      `Слишком рано начинать смену. Доступно за ${graceMinutes} минут до начала.`,
      400
    );
  }

  if (now.getTime() > scheduledWindow.endAt.getTime()) {
    throw new AttendanceServiceError('Смена уже закончилась, начать её нельзя', 400);
  }

  const lateMinutes = Math.max(
    0,
    Math.floor((now.getTime() - scheduledWindow.startAt.getTime()) / 60_000)
  );

  const attendance = new WorkAttendance({
    shift: shift._id,
    user: params.userId,
    coffeeShop: resolvedCoffeeShopId,
    homeCoffeeShop: params.userCoffeeShopId || null,
    scheduledDate: shift.date,
    scheduledStartAt: scheduledWindow.startAt,
    scheduledEndAt: scheduledWindow.endAt,
    scheduledMinutes: scheduledWindow.scheduledMinutes,
    actualStartAt: now,
    actualEndAt: null,
    actualMinutes: 0,
    lateMinutes,
    creditedMinutes: 0,
    startIp: matchedIp,
    endIp: null,
    status: 'active'
  });

  try {
    await attendance.save();
  } catch (error) {
    if (isMongoDuplicateKeyError(error)) {
      const activeAttendance = await getExistingActiveAttendanceForUser(params.userId);
      if (activeAttendance) {
        const activeShiftId = toObjectIdString(activeAttendance.shift);
        throw new AttendanceServiceError(
          `У сотрудника уже есть незавершенная смена (${activeShiftId}). Сначала завершите её.`,
          409
        );
      }

      throw new AttendanceServiceError('У сотрудника уже есть незавершенная смена. Сначала завершите её.', 409);
    }

    throw error;
  }

  return serializeAttendance(attendance, 'all');
};

export const finishAttendance = async (params: {
  shiftId: string;
  userId: string;
  userCoffeeShopId?: string | null;
  requestIpCandidates: string[];
}): Promise<AttendanceSnapshot> => {
  const { shift, coffeeShop, scheduledWindow } = await fetchAttendanceContext(
    params.shiftId,
    params.userId,
    params.userCoffeeShopId || null
  );

  const matchedIp = assertAttendanceIpAllowed(params.requestIpCandidates, coffeeShop);
  const shiftId = toObjectIdString(shift._id);

  const attendance = await getExistingAttendance(shiftId);
  if (!attendance) {
    throw new AttendanceServiceError('Attendance для этой смены не найден', 404);
  }

  if (attendance.status === 'completed') {
    return serializeAttendance(attendance, 'all');
  }

  const completedAttendance = await completeAttendanceRecord({
    attendance,
    scheduledMinutes: scheduledWindow.scheduledMinutes,
    completionSource: 'employee',
    completedAt: new Date(),
    endIp: matchedIp
  });

  return serializeAttendance(completedAttendance, 'all');
};

export const forceFinishAttendance = async (params: {
  shiftId: string;
  actorUserId: string;
  actorRole: UserRole | string;
  actorCoffeeShopId?: string | null;
}): Promise<AttendanceSnapshot> => {
  const normalizedRole = String(params.actorRole || '').trim();
  if (!['admin', 'manager', 'supervisor'].includes(normalizedRole)) {
    throw new AttendanceServiceError('Недостаточно прав для принудительного завершения смены', 403);
  }

  const attendance = await getExistingAttendance(toObjectIdString(params.shiftId));
  if (!attendance) {
    throw new AttendanceServiceError('Attendance для этой смены не найден', 404);
  }

  const shiftUserId = toObjectIdString(attendance.user);
  const { shift, coffeeShop, scheduledWindow, resolvedCoffeeShopId } = await fetchAttendanceContext(
    params.shiftId,
    shiftUserId,
    null
  );

  if (shiftUserId === toObjectIdString(params.actorUserId)) {
    throw new AttendanceServiceError('Принудительное завершение своей смены недоступно', 400);
  }

  if (
    isManagerLikeRole(normalizedRole) &&
    resolvedCoffeeShopId !== toObjectIdString(params.actorCoffeeShopId)
  ) {
    throw new AttendanceServiceError('Можно завершать только смены своей кофейни', 403);
  }

  if (attendance.status === 'completed') {
    return serializeAttendance(attendance, 'all');
  }

  const now = new Date();
  if (now.getTime() <= scheduledWindow.endAt.getTime()) {
    throw new AttendanceServiceError('Принудительное завершение доступно только после окончания смены', 400);
  }

  const completionSource: WorkAttendanceCompletionSource =
    normalizedRole === 'admin'
      ? 'admin'
      : normalizedRole === 'supervisor'
        ? 'supervisor'
        : 'manager';

  const completedAttendance = await completeAttendanceRecord({
    attendance,
    scheduledMinutes: scheduledWindow.scheduledMinutes,
    completionSource,
    completedAt: scheduledWindow.endAt,
    endIp: null
  });

  logger.info('attendance_force_finished', {
    shiftId: toObjectIdString(shift._id),
    actorUserId: toObjectIdString(params.actorUserId),
    actorRole: normalizedRole,
    userId: shiftUserId,
    coffeeShopId: coffeeShop.id || coffeeShop._id || resolvedCoffeeShopId
  });

  return serializeAttendance(completedAttendance, 'all');
};

export const autoCompleteOverdueAttendances = async (now: Date = new Date()): Promise<{
  completedCount: number;
  checkedCount: number;
}> => {
  const finishGraceHours = getAttendanceFinishGraceHours();
  const overdueThreshold = new Date(now.getTime() - finishGraceHours * 60 * 60 * 1000);
  const activeAttendances = await WorkAttendance.find({
    status: 'active',
    scheduledEndAt: { $lte: overdueThreshold }
  }).sort({ scheduledEndAt: 1 });

  let completedCount = 0;

  for (const attendance of activeAttendances) {
    try {
      await completeAttendanceRecord({
        attendance,
        scheduledMinutes: Math.max(0, Number(attendance.scheduledMinutes || 0)),
        completionSource: 'auto',
        completedAt: new Date(attendance.scheduledEndAt),
        endIp: null
      });
      completedCount += 1;
    } catch (error) {
      logger.error('attendance_auto_complete_item_failed', {
        attendanceId: attendance.id,
        shiftId: toObjectIdString(attendance.shift),
        userId: toObjectIdString(attendance.user),
        error
      });
    }
  }

  return {
    completedCount,
    checkedCount: activeAttendances.length
  };
};

export const startAttendanceMaintenanceWorker = (): void => {
  if (attendanceMaintenanceIntervalId) {
    return;
  }

  const run = async () => {
    if (attendanceMaintenanceInFlight) {
      return;
    }

    attendanceMaintenanceInFlight = true;
    try {
      const result = await autoCompleteOverdueAttendances();
      if (result.completedCount > 0) {
        logger.info('attendance_auto_complete_processed', result);
      }
    } catch (error) {
      logger.error('attendance_auto_complete_failed', { error });
    } finally {
      attendanceMaintenanceInFlight = false;
    }
  };

  void run();

  attendanceMaintenanceIntervalId = setInterval(() => {
    void run();
  }, getAttendanceMaintenanceIntervalMs());

  if (typeof attendanceMaintenanceIntervalId.unref === 'function') {
    attendanceMaintenanceIntervalId.unref();
  }
};

export const getAttendances = async (params: {
  userId?: string;
  coffeeShopId?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<AttendanceSnapshot[]> => {
  const filter: Record<string, unknown> = {};

  if (params.userId) {
    const userId = toObjectIdString(params.userId);
    if (!userId || !Types.ObjectId.isValid(userId)) {
      throw new AttendanceServiceError('Некорректный userId', 400);
    }
    filter.user = userId;
  }

  if (params.coffeeShopId) {
    const coffeeShopId = toObjectIdString(params.coffeeShopId);
    if (!coffeeShopId || !Types.ObjectId.isValid(coffeeShopId)) {
      throw new AttendanceServiceError('Некорректный coffeeShopId', 400);
    }
    filter.coffeeShop = coffeeShopId;
  }

  const dateRange = buildShiftFilterDateRange(params.dateFrom, params.dateTo);
  if (Object.keys(dateRange).length > 0) {
    filter.scheduledDate = dateRange;
  }

  const attendances = await WorkAttendance.find(filter).sort({ scheduledDate: 1, scheduledStartAt: 1 });
  return attendances.map((attendance) => serializeAttendance(attendance, 'all'));
};

export const getMyAttendances = async (params: {
  userId: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<AttendanceSnapshot[]> => {
  return getAttendances({
    userId: params.userId,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo
  });
};

const getShiftRowsWithAttendance = async (params: {
  shiftFilter: Record<string, unknown>;
  dateFrom?: string;
  dateTo?: string;
}): Promise<{
  shifts: any[];
  attendances: any[];
  coffeeShopTimezoneById: Record<string, string>;
  userCoffeeShopById: Record<string, string | null>;
}> => {
  const shifts = await Shift.find(params.shiftFilter).select(
    'user coffeeShop date startTime endTime durationHours hourlyRate type'
  );

  const shiftIds = shifts
    .map((shift) => toObjectIdString((shift as any)._id))
    .filter(Boolean);
  const userIds = shifts
    .map((shift) => toObjectIdString((shift as any).user))
    .filter(Boolean);
  const coffeeShopIds = shifts
    .map((shift) => toObjectIdString((shift as any).coffeeShop))
    .filter(Boolean);

  const [attendances, coffeeShops, users] = await Promise.all([
    shiftIds.length > 0 ? WorkAttendance.find({ shift: { $in: shiftIds } }).select(
      'shift user coffeeShop homeCoffeeShop scheduledDate scheduledStartAt scheduledEndAt scheduledMinutes actualStartAt actualEndAt actualMinutes lateMinutes creditedMinutes startIp endIp status'
    ) : Promise.resolve([] as any[]),
    coffeeShopIds.length > 0
      ? CoffeeShop.find({ _id: { $in: coffeeShopIds } }).select('_id timezone')
      : Promise.resolve([] as any[]),
    userIds.length > 0
      ? User.find({ _id: { $in: userIds } }).select('_id coffeeShop')
      : Promise.resolve([] as any[])
  ]);

  const coffeeShopTimezoneById = coffeeShops.reduce<Record<string, string>>((acc, coffeeShop) => {
    acc[toObjectIdString(coffeeShop._id)] = getAttendanceTimezone(coffeeShop.timezone);
    return acc;
  }, {});

  const userCoffeeShopById = users.reduce<Record<string, string | null>>((acc, user) => {
    acc[toObjectIdString(user._id)] = toObjectIdString(user.coffeeShop) || null;
    return acc;
  }, {});

  return {
    shifts,
    attendances,
    coffeeShopTimezoneById,
    userCoffeeShopById
  };
};

export const getUserAttendanceSummary = async (
  userIdRaw: string,
  params: UserAttendanceSummaryParams
): Promise<AttendanceSummary> => {
  const userId = toObjectIdString(userIdRaw);
  if (!Types.ObjectId.isValid(userId)) {
    return {
      attendanceSessionsCount: 0,
      attendanceCompletedSessionsCount: 0,
      attendanceActiveSessionsCount: 0,
      attendanceTotalMinutesInPeriod: 0,
      attendanceTotalHoursInPeriod: 0,
      attendanceHomeMinutesInPeriod: 0,
      attendanceHomeHoursInPeriod: 0,
      attendanceOtherMinutesInPeriod: 0,
      attendanceOtherHoursInPeriod: 0,
      attendanceLateMinutesInPeriod: 0,
      attendancePayroll: 0
    };
  }

  const workShiftTypes = ['work', 'barista', 'manager'] as const;
  const shiftFilter: Record<string, unknown> = {
    user: new Types.ObjectId(userId),
    type: { $in: workShiftTypes }
  };

  const dateRange = buildShiftFilterDateRange(params.dateFrom, params.dateTo);
  if (Object.keys(dateRange).length > 0) {
    shiftFilter.date = dateRange;
  }

  const [user, data] = await Promise.all([
    User.findById(userId).select('_id coffeeShop'),
    getShiftRowsWithAttendance({ shiftFilter, dateFrom: params.dateFrom, dateTo: params.dateTo })
  ]);

  if (user) {
    data.userCoffeeShopById[userId] = toObjectIdString(user.coffeeShop) || null;
  }

  return buildAttendanceSummaryFromShifts({
    shifts: data.shifts,
    attendanceDocs: data.attendances,
    coffeeShopTimezoneById: data.coffeeShopTimezoneById,
    userCoffeeShopById: data.userCoffeeShopById,
    attendanceScope: params.attendanceScope || 'all'
  });
};

export const getDashboardAttendanceSummary = async (
  params: AttendanceSummaryParams
): Promise<AttendanceSummary> => {
  const workShiftTypes = ['work', 'barista', 'manager'] as const;
  const shiftFilter: Record<string, unknown> = {
    type: { $in: workShiftTypes }
  };

  const dateRange = buildShiftFilterDateRange(params.dateFrom, params.dateTo);
  if (Object.keys(dateRange).length > 0) {
    shiftFilter.date = dateRange;
  }

  if (params.coffeeShopId) {
    shiftFilter.coffeeShop = new Types.ObjectId(params.coffeeShopId);
  }

  const data = await getShiftRowsWithAttendance({
    shiftFilter,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo
  });

  return buildAttendanceSummaryFromShifts({
    shifts: data.shifts,
    attendanceDocs: data.attendances,
    coffeeShopTimezoneById: data.coffeeShopTimezoneById,
    userCoffeeShopById: data.userCoffeeShopById,
    attendanceScope: params.attendanceScope || 'all'
  });
};
