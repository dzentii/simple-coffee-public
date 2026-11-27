import { ClientSession, Types } from 'mongoose';
import { Shift } from '../models/Shift';
import { getIdentityCoffeeShopById } from '../services/identityService';
import { buildScheduledTimeRange, doesTimeRangeOverlap, resolveScheduleTimezone } from './scheduledDateTime';

const extractId = (value: any): string => {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (value instanceof Types.ObjectId) return value.toHexString();
    if (typeof value === 'object') {
        const id = value.id || value._id;
        return id ? String(id) : '';
    }
    return String(value);
};

const getOverlapSearchWindow = (date: Date | string): { $gte: Date; $lte: Date } => {
    const sourceDate = new Date(date);
    if (Number.isNaN(sourceDate.getTime())) {
        throw new Error('Некорректная дата смены.');
    }

    const lowerBound = new Date(sourceDate);
    lowerBound.setUTCHours(0, 0, 0, 0);
    lowerBound.setUTCDate(lowerBound.getUTCDate() - 1);

    const upperBound = new Date(sourceDate);
    upperBound.setUTCHours(23, 59, 59, 999);
    upperBound.setUTCDate(upperBound.getUTCDate() + 1);

    return {
        $gte: lowerBound,
        $lte: upperBound
    };
};

export const ensureNoShiftOverlap = async (params: {
    shiftIdToExclude?: string;
    userId: string;
    coffeeShopId: string;
    date: Date | string;
    startTime: string;
    endTime: string;
    errorMessage: string;
    session?: ClientSession;
}): Promise<void> => {
    const targetCoffeeShop = await getIdentityCoffeeShopById(params.coffeeShopId);
    const targetTimezone = resolveScheduleTimezone(targetCoffeeShop?.timezone);
    const targetInterval = buildScheduledTimeRange({
        date: params.date,
        startTime: params.startTime,
        endTime: params.endTime,
        timeZone: targetTimezone
    });

    if (!targetInterval) {
        throw new Error('Не удалось определить интервал смены.');
    }

    const overlapFilter: Record<string, unknown> = {
        user: params.userId,
        date: getOverlapSearchWindow(params.date)
    };

    if (params.shiftIdToExclude) {
        overlapFilter._id = { $ne: params.shiftIdToExclude };
    }

    const candidateShiftQuery = Shift.find(overlapFilter).select('date startTime endTime coffeeShop');
    const candidateShifts = params.session
        ? await candidateShiftQuery.session(params.session)
        : await candidateShiftQuery;

    if (!candidateShifts.length) {
        return;
    }

    const coffeeShopIds = new Set<string>([params.coffeeShopId]);
    candidateShifts.forEach((shift) => {
        const coffeeShopId = extractId((shift as any).coffeeShop);
        if (coffeeShopId) {
            coffeeShopIds.add(coffeeShopId);
        }
    });

    const timezonesByCoffeeShopId = new Map<string, string>();
    await Promise.all(Array.from(coffeeShopIds).map(async (coffeeShopId) => {
        const coffeeShop = await getIdentityCoffeeShopById(coffeeShopId);
        timezonesByCoffeeShopId.set(coffeeShopId, resolveScheduleTimezone(coffeeShop?.timezone));
    }));

    for (const existingShift of candidateShifts) {
        const existingCoffeeShopId = extractId((existingShift as any).coffeeShop) || params.coffeeShopId;
        const existingTimezone = timezonesByCoffeeShopId.get(existingCoffeeShopId) || targetTimezone;
        const existingInterval = buildScheduledTimeRange({
            date: existingShift.date,
            startTime: existingShift.startTime as string,
            endTime: existingShift.endTime as string,
            timeZone: existingTimezone
        });

        if (!existingInterval) {
            continue;
        }

        if (doesTimeRangeOverlap(targetInterval, existingInterval)) {
            throw new Error(params.errorMessage);
        }
    }
};
