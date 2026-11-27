import { Types } from 'mongoose';
import { Shift } from '../../models/Shift';
import { Wish } from '../../models/Wish';
import { Penalty } from '../../models/Penalty';
import {
  AttendanceScope,
  getDashboardAttendanceSummary,
  getUserAttendanceSummary
} from '../../services/attendanceService';
import { getShiftTypeFilterValues } from '../../utils/shiftType';

export interface SchedulingDashboardInternalSummary {
  totalShifts: number;
  totalShiftHours: number;
  pendingWishesCount: number;
  totalPayroll: number;
  totalPenaltiesInPeriod: number;
  netLaborCost: number;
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
  attendanceScope: AttendanceScope;
}

export interface SchedulingUserInternalSummary {
  totalShiftsInPeriod: number;
  totalHoursInPeriod: number;
  wishesSubmitted: number;
  totalPenaltiesAmount: number;
  pastShiftsCount: number;
  futureShiftsCount: number;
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
  attendanceScope: AttendanceScope;
}

export interface SchedulingShiftExportItem {
  user: string;
  coffeeShop: string;
  date: string;
  type: 'work' | 'barista' | 'manager';
  startTime: string;
  endTime: string;
  durationHours: number;
  hourlyRate: number;
  createdBy?: string;
  comment?: string;
}

const buildDateRange = (dateFrom?: string, dateTo?: string) => {
  const range: Record<string, Date> = {};

  if (dateFrom) {
    const start = new Date(dateFrom);
    start.setHours(0, 0, 0, 0);
    range.$gte = start;
  }

  if (dateTo) {
    const end = new Date(dateTo);
    end.setHours(23, 59, 59, 999);
    range.$lte = end;
  }

  return range;
};

const parseObjectId = (value?: string): Types.ObjectId | null => {
  if (!value) {
    return null;
  }

  if (!Types.ObjectId.isValid(value)) {
    return null;
  }

  return new Types.ObjectId(value);
};

const parseCsvValues = (value?: string): string[] => {
  if (!value) {
    return [];
  }

  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
};

const buildShiftTypeFilter = (value?: string): Array<'work' | 'barista' | 'manager'> => {
  const normalized = parseCsvValues(value).flatMap((item) => getShiftTypeFilterValues(item));
  return Array.from(new Set(normalized)) as Array<'work' | 'barista' | 'manager'>;
};

export const isValidOptionalObjectId = (value?: string): boolean => {
  if (!value) {
    return true;
  }
  return Types.ObjectId.isValid(value);
};

export const isValidRequiredObjectId = (value: string): boolean => Types.ObjectId.isValid(value);

export const getInternalDashboardSummary = async (params: {
  dateFrom?: string;
  dateTo?: string;
  coffeeShopId?: string;
  attendanceScope?: AttendanceScope;
}): Promise<SchedulingDashboardInternalSummary> => {
  const dateRange = buildDateRange(params.dateFrom, params.dateTo);
  const coffeeShopId = parseObjectId(params.coffeeShopId);

  const shiftMatch: Record<string, unknown> = {};
  const wishMatch: Record<string, unknown> = { status: 'pending' };
  const penaltyMatch: Record<string, unknown> = {};

  if (coffeeShopId) {
    shiftMatch.coffeeShop = coffeeShopId;
    wishMatch.coffeeShop = coffeeShopId;
    penaltyMatch.coffeeShop = coffeeShopId;
  }

  if (Object.keys(dateRange).length > 0) {
    shiftMatch.date = dateRange;
    wishMatch.date = dateRange;
    penaltyMatch.date = dateRange;
  }

  const [shiftStats] = await Shift.aggregate([
    { $match: shiftMatch },
    {
      $group: {
        _id: null,
        totalShifts: { $sum: 1 },
        totalShiftHours: { $sum: '$durationHours' },
        totalPayroll: {
          $sum: {
            $multiply: ['$durationHours', '$hourlyRate']
          }
        }
      }
    }
  ]);

  const pendingWishesCount = await Wish.countDocuments(wishMatch);

  const [penaltyStats] = await Penalty.aggregate([
    { $match: penaltyMatch },
    {
      $group: {
        _id: null,
        totalPenaltiesInPeriod: { $sum: '$amount' }
      }
    }
  ]);

  const totalShifts = shiftStats?.totalShifts || 0;
  const totalShiftHours = Number((shiftStats?.totalShiftHours || 0).toFixed(2));
  const totalPayroll = Number((shiftStats?.totalPayroll || 0).toFixed(2));
  const totalPenaltiesInPeriod = Number((penaltyStats?.totalPenaltiesInPeriod || 0).toFixed(2));
  const attendanceSummary = await getDashboardAttendanceSummary({
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    coffeeShopId: params.coffeeShopId,
    attendanceScope: params.attendanceScope || 'all'
  });

  return {
    totalShifts,
    totalShiftHours,
    pendingWishesCount,
    totalPayroll,
    totalPenaltiesInPeriod,
    netLaborCost: Number((totalPayroll - totalPenaltiesInPeriod).toFixed(2)),
    ...attendanceSummary,
    attendanceScope: params.attendanceScope || 'all'
  };
};

export const getInternalUserSummary = async (
  userId: string,
  params: {
    dateFrom?: string;
    dateTo?: string;
    attendanceScope?: AttendanceScope;
  }
): Promise<SchedulingUserInternalSummary> => {
  const userObjectId = parseObjectId(userId);
  if (!userObjectId) {
    return {
      totalShiftsInPeriod: 0,
      totalHoursInPeriod: 0,
      wishesSubmitted: 0,
      totalPenaltiesAmount: 0,
      pastShiftsCount: 0,
      futureShiftsCount: 0,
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
      attendancePayroll: 0,
      attendanceScope: params.attendanceScope || 'all'
    };
  }

  const dateRange = buildDateRange(params.dateFrom, params.dateTo);

  const shiftMatch: Record<string, unknown> = {
    user: userObjectId
  };

  const wishMatch: Record<string, unknown> = {
    user: userObjectId
  };

  const penaltyMatch: Record<string, unknown> = {
    user: userObjectId
  };

  if (Object.keys(dateRange).length > 0) {
    shiftMatch.date = dateRange;
    wishMatch.date = dateRange;
    penaltyMatch.date = dateRange;
  }

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [shiftStats] = await Shift.aggregate([
    { $match: shiftMatch },
    {
      $group: {
        _id: null,
        totalShiftsInPeriod: { $sum: 1 },
        totalHoursInPeriod: { $sum: '$durationHours' },
        pastShiftsCount: {
          $sum: { $cond: [{ $lt: ['$date', startOfToday] }, 1, 0] }
        },
        futureShiftsCount: {
          $sum: { $cond: [{ $gte: ['$date', startOfToday] }, 1, 0] }
        }
      }
    }
  ]);

  const wishesSubmitted = await Wish.countDocuments(wishMatch);

  const [penaltyStats] = await Penalty.aggregate([
    { $match: penaltyMatch },
    {
      $group: {
        _id: null,
        totalPenaltiesAmount: { $sum: '$amount' }
      }
    }
  ]);

  const attendanceSummary = await getUserAttendanceSummary(userId, {
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    attendanceScope: params.attendanceScope || 'all'
  });

  return {
    totalShiftsInPeriod: shiftStats?.totalShiftsInPeriod || 0,
    totalHoursInPeriod: Number((shiftStats?.totalHoursInPeriod || 0).toFixed(2)),
    wishesSubmitted,
    totalPenaltiesAmount: Number((penaltyStats?.totalPenaltiesAmount || 0).toFixed(2)),
    pastShiftsCount: shiftStats?.pastShiftsCount || 0,
    futureShiftsCount: shiftStats?.futureShiftsCount || 0,
    ...attendanceSummary,
    attendanceScope: params.attendanceScope || 'all'
  };
};

export const getInternalShiftsForExport = async (params: {
  dateFrom?: string;
  dateTo?: string;
  coffeeShopId?: string;
  employeeIds?: string;
  shiftTypes?: string;
}): Promise<SchedulingShiftExportItem[]> => {
  const shiftMatch: Record<string, unknown> = {};
  const coffeeShopId = parseObjectId(params.coffeeShopId);

  if (coffeeShopId) {
    shiftMatch.coffeeShop = coffeeShopId;
  }

  const dateRange = buildDateRange(params.dateFrom, params.dateTo);
  if (Object.keys(dateRange).length > 0) {
    shiftMatch.date = dateRange;
  }

  const employeeIds = parseCsvValues(params.employeeIds)
    .map((value) => parseObjectId(value))
    .filter((value): value is Types.ObjectId => Boolean(value));
  if (employeeIds.length > 0) {
    shiftMatch.user = { $in: employeeIds };
  }

  const shiftTypes = buildShiftTypeFilter(params.shiftTypes);
  if (shiftTypes.length > 0) {
    shiftMatch.type = { $in: shiftTypes };
  }

  const shiftDocs = await Shift.find(shiftMatch)
    .sort({ date: 1, startTime: 1, user: 1 })
    .select('user coffeeShop date type startTime endTime durationHours hourlyRate createdBy comment')
    .lean<Array<{
      user: Types.ObjectId | string;
      coffeeShop: Types.ObjectId | string;
      date: Date | string;
      type: 'work' | 'barista' | 'manager';
      startTime: string;
      endTime: string;
      durationHours: number;
      hourlyRate: number;
      createdBy?: Types.ObjectId | string;
      comment?: string;
    }>>();

  return shiftDocs.map((shift) => ({
    user: String(shift.user || ''),
    coffeeShop: String(shift.coffeeShop || ''),
    date: shift.date instanceof Date ? shift.date.toISOString() : String(shift.date || ''),
    type: shift.type,
    startTime: shift.startTime,
    endTime: shift.endTime,
    durationHours: Number(shift.durationHours || 0),
    hourlyRate: Number(shift.hourlyRate || 0),
    createdBy: shift.createdBy ? String(shift.createdBy) : undefined,
    comment: shift.comment
  }));
};
