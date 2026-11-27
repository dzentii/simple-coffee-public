import type { IdentityCoffeeShopSnapshot } from '../services/identityService';
import { buildScheduledDateTime, buildScheduledTimeRange, resolveScheduleTimezone } from './scheduledDateTime';

const MINIMUM_DURATION_MINUTES = 15;
const WORK_HOURS_BUFFER_MINUTES = 2 * 60;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

export interface ScheduleCreationCoffeeShopSnapshot
  extends Pick<IdentityCoffeeShopSnapshot, 'name' | 'timezone'> {
  openTime?: string | null;
  closeTime?: string | null;
}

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

const normalizeText = (value?: string | null): string => {
  return typeof value === 'string' ? value.trim() : '';
};

export const validateScheduleCreationWindow = (params: {
  entityLabel: string;
  date: Date | string;
  startTime: string;
  endTime: string;
  coffeeShop: ScheduleCreationCoffeeShopSnapshot;
}): { startAt: Date; endAt: Date } => {
  const label = String(params.entityLabel || '').trim() || 'запись';
  const timezone = resolveScheduleTimezone(params.coffeeShop?.timezone);
  const timeRange = buildScheduledTimeRange({
    date: params.date,
    startTime: params.startTime,
    endTime: params.endTime,
    timeZone: timezone
  });

  if (!timeRange) {
    throw new Error(`Не удалось определить время для создания ${params.entityLabel}.`);
  }

  const startMinutes = parseTimeToMinutes(params.startTime);
  const endMinutes = parseTimeToMinutes(params.endTime);
  if (startMinutes === null || endMinutes === null) {
    throw new Error(`Некорректное время для создания ${params.entityLabel}.`);
  }

  const durationMinutes = Math.round((timeRange.endAt.getTime() - timeRange.startAt.getTime()) / 60_000);
  if (durationMinutes < MINIMUM_DURATION_MINUTES) {
    throw new Error(`Нельзя создать ${label} меньше 15 минут.`);
  }

  const openTime = normalizeText(params.coffeeShop?.openTime);
  const closeTime = normalizeText(params.coffeeShop?.closeTime);
  const hasWorkingHours = Boolean(openTime && closeTime);

  if (!hasWorkingHours) {
    if (endMinutes <= startMinutes) {
      throw new Error(
        `Нельзя создать ${label} на следующие сутки без указанных часов работы кофейни.`
      );
    }

    return timeRange;
  }

  const openAt = buildScheduledDateTime(params.date, openTime, timezone);
  const closeAtBase = buildScheduledDateTime(params.date, closeTime, timezone);

  if (!openAt || !closeAtBase) {
    throw new Error(`Не удалось определить часы работы кофейни для создания ${params.entityLabel}.`);
  }

  const closeAt =
    closeAtBase.getTime() <= openAt.getTime()
      ? new Date(closeAtBase.getTime() + DAY_IN_MS)
      : closeAtBase;

  const earliestAllowedStart = new Date(openAt.getTime() - WORK_HOURS_BUFFER_MINUTES * 60_000);
  const latestAllowedEnd = new Date(closeAt.getTime() + WORK_HOURS_BUFFER_MINUTES * 60_000);

  if (timeRange.startAt.getTime() < earliestAllowedStart.getTime()) {
    throw new Error(`Нельзя создать ${label} раньше чем за 2 часа до открытия кофейни.`);
  }

  if (timeRange.endAt.getTime() > latestAllowedEnd.getTime()) {
    throw new Error(`Нельзя создать ${label} позже чем через 2 часа после закрытия кофейни.`);
  }

  return timeRange;
};
