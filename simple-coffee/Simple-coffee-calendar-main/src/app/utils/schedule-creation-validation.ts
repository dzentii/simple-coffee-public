import { CoffeeShop } from '../services/coffee-shop.service';

const DEFAULT_TIMEZONE = 'Asia/Yekaterinburg';
const MINIMUM_DURATION_MINUTES = 15;
const WORK_HOURS_BUFFER_MINUTES = 120;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

export type ScheduleCreationCoffeeShop = {
  name?: CoffeeShop['name'];
  openTime?: CoffeeShop['openTime'];
  closeTime?: CoffeeShop['closeTime'];
  timezone?: CoffeeShop['timezone'];
};

const normalizeText = (value?: string | null): string => {
  return typeof value === 'string' ? value.trim() : '';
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

  const hourRaw = Number(parts['hour'] || '0');

  return {
    year: Number(parts['year'] || '1970'),
    month: Number(parts['month'] || '1'),
    day: Number(parts['day'] || '1'),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(parts['minute'] || '0'),
    second: Number(parts['second'] || '0')
  };
};

const resolveScheduleTimezone = (value?: string | null): string => {
  const timezone = normalizeText(value);
  return timezone || DEFAULT_TIMEZONE;
};

const buildScheduledDateTime = (
  baseDate: Date | string,
  timeValue: string,
  timeZone: string
): Date | null => {
  const normalizedBaseDate = baseDate instanceof Date ? baseDate : new Date(baseDate);
  const minutes = parseTimeToMinutes(timeValue);
  if (minutes === null || Number.isNaN(normalizedBaseDate.getTime())) {
    return null;
  }

  const { year, month, day } = getTimeZoneParts(normalizedBaseDate, timeZone);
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

const buildScheduledTimeRange = (params: {
  date: Date | string;
  startTime: string;
  endTime: string;
  timeZone: string;
}): { startAt: Date; endAt: Date } | null => {
  const startAt = buildScheduledDateTime(params.date, params.startTime, params.timeZone);
  const endAtBase = buildScheduledDateTime(params.date, params.endTime, params.timeZone);

  if (!startAt || !endAtBase) {
    return null;
  }

  const endAt = endAtBase.getTime() < startAt.getTime()
    ? new Date(endAtBase.getTime() + DAY_IN_MS)
    : endAtBase;

  return { startAt, endAt };
};

export const validateScheduleCreationWindow = (params: {
  entityLabel: string;
  date: Date | string;
  startTime: string;
  endTime: string;
  coffeeShop?: ScheduleCreationCoffeeShop | null;
}): string | null => {
  const entityLabel = normalizeText(params.entityLabel) || 'запись';
  const timeZone = resolveScheduleTimezone(params.coffeeShop?.timezone);
  const timeRange = buildScheduledTimeRange({
    date: params.date,
    startTime: params.startTime,
    endTime: params.endTime,
    timeZone
  });

  if (!timeRange) {
    return `Не удалось определить время для создания ${entityLabel}.`;
  }

  const startMinutes = parseTimeToMinutes(params.startTime);
  const endMinutes = parseTimeToMinutes(params.endTime);
  if (startMinutes === null || endMinutes === null) {
    return `Некорректное время для создания ${entityLabel}.`;
  }

  const durationMinutes = Math.round((timeRange.endAt.getTime() - timeRange.startAt.getTime()) / 60_000);
  if (durationMinutes < MINIMUM_DURATION_MINUTES) {
    return `Нельзя создать ${entityLabel} меньше 15 минут.`;
  }

  const openTime = normalizeText(params.coffeeShop?.openTime);
  const closeTime = normalizeText(params.coffeeShop?.closeTime);
  const hasWorkingHours = Boolean(openTime && closeTime);

  if (!hasWorkingHours) {
    if (endMinutes <= startMinutes) {
      return `Нельзя создать ${entityLabel} на следующие сутки без указанных часов работы кофейни.`;
    }

    return null;
  }

  const openAt = buildScheduledDateTime(params.date, openTime, timeZone);
  const closeAtBase = buildScheduledDateTime(params.date, closeTime, timeZone);
  if (!openAt || !closeAtBase) {
    return `Не удалось определить часы работы кофейни для создания ${entityLabel}.`;
  }

  const closeAt = closeAtBase.getTime() <= openAt.getTime()
    ? new Date(closeAtBase.getTime() + DAY_IN_MS)
    : closeAtBase;

  const earliestAllowedStart = new Date(openAt.getTime() - WORK_HOURS_BUFFER_MINUTES * 60_000);
  const latestAllowedEnd = new Date(closeAt.getTime() + WORK_HOURS_BUFFER_MINUTES * 60_000);

  if (timeRange.startAt.getTime() < earliestAllowedStart.getTime()) {
    return `Нельзя создать ${entityLabel} раньше чем за 2 часа до открытия кофейни.`;
  }

  if (timeRange.endAt.getTime() > latestAllowedEnd.getTime()) {
    return `Нельзя создать ${entityLabel} позже чем через 2 часа после закрытия кофейни.`;
  }

  return null;
};
