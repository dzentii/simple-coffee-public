import { logger } from '../utils/logger';

interface GoogleTraineeSheetConfig {
  webAppUrl: string;
  timeoutMs: number;
}

export interface GoogleTraineeSheetInput {
  coffeeShopName: string;
  lastName: string;
  firstName: string;
  patronymic: string;
}

export class GoogleTraineeSheetRequestError extends Error {
  readonly statusCode: number;
  readonly details?: string;

  constructor(message: string, statusCode: number = 502, details?: string) {
    super(message);
    this.name = 'GoogleTraineeSheetRequestError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

let loggedMissingConfig = false;

const toBoolean = (value: string | undefined, defaultValue = false): boolean => {
  if (typeof value !== 'string') {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
    return true;
  }

  if (normalized === 'false' || normalized === '0' || normalized === 'no') {
    return false;
  }

  return defaultValue;
};

const toTrimmedString = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

const getConfig = (): GoogleTraineeSheetConfig | null => {
  const enabled = toBoolean(process.env.GOOGLE_TRAINEE_SHEET_ENABLED, false);
  if (!enabled) {
    return null;
  }

  const webAppUrl = toTrimmedString(process.env.GOOGLE_TRAINEE_SHEET_WEBAPP_URL).replace(/\/+$/, '');
  const timeoutRaw = Number(process.env.GOOGLE_TRAINEE_SHEET_TIMEOUT_MS || 8000);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.floor(timeoutRaw) : 8000;

  if (!webAppUrl) {
    if (!loggedMissingConfig) {
      logger.warn('google_trainee_sheet_misconfigured', {
        hasWebAppUrl: false
      });
      loggedMissingConfig = true;
    }

    return null;
  }

  try {
    new URL(webAppUrl);
  } catch {
    if (!loggedMissingConfig) {
      logger.warn('google_trainee_sheet_invalid_url', {
        webAppUrl
      });
      loggedMissingConfig = true;
    }

    return null;
  }

  loggedMissingConfig = false;
  return { webAppUrl, timeoutMs };
};

const postJson = async (config: GoogleTraineeSheetConfig, payload: Record<string, unknown>): Promise<void> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const response = await fetch(config.webAppUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    const responseText = await response.text();
    if (!response.ok) {
      throw new GoogleTraineeSheetRequestError(
        'Google trainee sheet request failed',
        response.status || 502,
        responseText.slice(0, 500) || undefined
      );
    }
  } catch (error) {
    if (error instanceof GoogleTraineeSheetRequestError) {
      throw error;
    }

    if (error instanceof Error && error.name === 'AbortError') {
      throw new GoogleTraineeSheetRequestError('Google trainee sheet request timed out', 504);
    }

    throw new GoogleTraineeSheetRequestError(
      'Google trainee sheet request failed',
      500,
      error instanceof Error ? error.message : undefined
    );
  } finally {
    clearTimeout(timeout);
  }
};

export const appendTraineeToGoogleSheet = async (input: GoogleTraineeSheetInput): Promise<void> => {
  const config = getConfig();
  if (!config) {
    return;
  }

  const coffeeShopName = toTrimmedString(input.coffeeShopName);
  const lastName = toTrimmedString(input.lastName);
  const firstName = toTrimmedString(input.firstName);
  const patronymic = toTrimmedString(input.patronymic);

  if (!coffeeShopName || !lastName || !firstName || !patronymic) {
    throw new GoogleTraineeSheetRequestError('Google trainee sheet payload is incomplete', 400);
  }

  await postJson(config, {
    'кофейня': coffeeShopName,
    'фамилия': lastName,
    'имя': firstName,
    'отчество': patronymic
  });

  logger.info('google_trainee_sheet_row_appended', {
    coffeeShopName
  });
};
