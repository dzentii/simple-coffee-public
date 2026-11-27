const DEFAULT_TIMEZONE = 'Asia/Yekaterinburg';
const DAY_IN_MS = 24 * 60 * 60 * 1000;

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

export const resolveScheduleTimezone = (value?: string | null): string => {
  const timezone = typeof value === 'string' ? value.trim() : '';
  return timezone || DEFAULT_TIMEZONE;
};

export const buildScheduledDateTime = (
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

export const buildScheduledTimeRange = (params: {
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

export const doesTimeRangeOverlap = (
  left: { startAt: Date; endAt: Date },
  right: { startAt: Date; endAt: Date }
): boolean => {
  return left.startAt.getTime() < right.endAt.getTime()
    && right.startAt.getTime() < left.endAt.getTime();
};

export const isScheduledStartInPast = (params: {
  date: Date | string;
  timeValue: string;
  timeZone?: string | null;
  now?: Date;
}): boolean => {
  const scheduledStartAt = buildScheduledDateTime(
    params.date,
    params.timeValue,
    resolveScheduleTimezone(params.timeZone)
  );

  if (!scheduledStartAt) {
    return true;
  }

  return scheduledStartAt.getTime() <= (params.now || new Date()).getTime();
};
