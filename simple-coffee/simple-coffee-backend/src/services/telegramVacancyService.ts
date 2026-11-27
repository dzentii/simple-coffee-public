import { VacancyRole, VacancyState } from '../models/Vacancy';
import { logger } from '../utils/logger';
import { ProxyAgent } from 'undici';

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

interface TelegramChatPayload {
  id?: number | string;
}

interface TelegramSendMessageResult {
  message_id: number;
  chat?: TelegramChatPayload;
}

interface TelegramVacancyBotConfig {
  token: string;
  channelId: string;
  timeoutMs: number;
  dispatcher?: any;
}

interface TelegramInlineKeyboardButton {
  text: string;
  url: string;
}

interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineKeyboardButton[][];
}

const TELEGRAM_DATE_TIME_ZONE = 'Asia/Yekaterinburg';

export interface TelegramVacancyPostReference {
  chatId: string;
  messageId: number;
}

export interface TelegramVacancyPostPayload {
  vacancyId: string;
  coffeeShopName?: string | null;
  coffeeShopAddress?: string | null;
  availableCoffeeShopNames: string[];
  date: Date;
  startTime: string;
  endTime: string;
  peopleNeeded: number;
  roleNeeded: VacancyRole;
  contact: string;
  state: VacancyState;
  status: string;
  assignedUsers: string[];
  cancellationReason?: string | null;
}

export class TelegramVacancyApiError extends Error {
  readonly statusCode: number;
  readonly description?: string;
  readonly errorCode?: number;

  constructor(message: string, statusCode: number, description?: string, errorCode?: number) {
    super(message);
    this.name = 'TelegramVacancyApiError';
    this.statusCode = statusCode;
    this.description = description;
    this.errorCode = errorCode;
  }
}

let loggedMissingConfig = false;
let loggedProxyMisconfigured = false;
let cachedProxyAgent: { proxyUrl: string; dispatcher: any } | null = null;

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

const normalizeProxyUrl = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }

  const candidate = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
};

const getTelegramProxySource = (): { name: string; value: string } | null => {
  const explicit = process.env.TELEGRAM_VACANCY_PROXY_URL?.trim();
  if (explicit) {
    return { name: 'TELEGRAM_VACANCY_PROXY_URL', value: explicit };
  }

  const httpsProxy = process.env.HTTPS_PROXY?.trim();
  if (httpsProxy) {
    return { name: 'HTTPS_PROXY', value: httpsProxy };
  }

  const httpProxy = process.env.HTTP_PROXY?.trim();
  if (httpProxy) {
    return { name: 'HTTP_PROXY', value: httpProxy };
  }

  const allProxy = process.env.ALL_PROXY?.trim();
  if (allProxy) {
    return { name: 'ALL_PROXY', value: allProxy };
  }

  return null;
};

const getTelegramProxyDispatcher = (proxyUrl: string): any => {
  if (cachedProxyAgent?.proxyUrl === proxyUrl) {
    return cachedProxyAgent.dispatcher;
  }

  const dispatcher = new ProxyAgent(proxyUrl);
  cachedProxyAgent = { proxyUrl, dispatcher };

  logger.info('telegram_vacancy_proxy_enabled', {
    proxyHost: new URL(proxyUrl).host
  });

  return dispatcher;
};

const getBotConfig = (): TelegramVacancyBotConfig | null => {
  const enabled = toBoolean(process.env.TELEGRAM_VACANCY_BOT_ENABLED, false);
  if (!enabled) {
    return null;
  }

  const token = process.env.TELEGRAM_VACANCY_BOT_TOKEN?.trim();
  const channelId = process.env.TELEGRAM_VACANCY_CHANNEL_ID?.trim();
  const timeoutRaw = Number(process.env.TELEGRAM_VACANCY_TIMEOUT_MS || 8000);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.floor(timeoutRaw) : 8000;
  const proxySource = getTelegramProxySource();
  const proxyUrl = proxySource ? normalizeProxyUrl(proxySource.value) : null;

  if (proxySource && !proxyUrl) {
    if (!loggedProxyMisconfigured) {
      logger.warn('telegram_vacancy_proxy_misconfigured', {
        envVar: proxySource.name
      });
      loggedProxyMisconfigured = true;
    }
  } else {
    loggedProxyMisconfigured = false;
  }

  if (!token || !channelId) {
    if (!loggedMissingConfig) {
      logger.warn('telegram_vacancy_bot_misconfigured', {
        hasToken: Boolean(token),
        hasChannelId: Boolean(channelId)
      });
      loggedMissingConfig = true;
    }
    return null;
  }

  loggedMissingConfig = false;
  return {
    token,
    channelId,
    timeoutMs,
    dispatcher: proxyUrl ? getTelegramProxyDispatcher(proxyUrl) : undefined
  };
};

const executeTelegramApiRequest = async <T>(
  config: TelegramVacancyBotConfig,
  method: string,
  payload: Record<string, unknown>,
  dispatcher?: any
): Promise<T> => {
  const url = `https://api.telegram.org/bot${config.token}/${method}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const requestInit: RequestInit & { dispatcher?: any } = {
      method: 'POST',
      headers: {
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    };

    if (dispatcher) {
      requestInit.dispatcher = dispatcher;
    }

    const response = await fetch(url, requestInit);

    let parsed: TelegramApiResponse<T> | null = null;

    try {
      parsed = (await response.json()) as TelegramApiResponse<T>;
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed?.ok) {
      const description = parsed?.description || 'Unknown Telegram API error';
      const errorCode = parsed?.error_code;
      throw new TelegramVacancyApiError(
        `Telegram API request failed: ${method}`,
        response.status || 500,
        description,
        errorCode
      );
    }

    return parsed.result as T;
  } catch (error) {
    if (error instanceof TelegramVacancyApiError) {
      throw error;
    }

    if (error instanceof Error) {
      throw new TelegramVacancyApiError(
        `Telegram API request failed: ${method}`,
        500,
        error.message
      );
    }

    throw new TelegramVacancyApiError(`Telegram API request failed: ${method}`, 500);
  } finally {
    clearTimeout(timeout);
  }
};

const isRetryableTelegramTransportError = (error: unknown): boolean => {
  if (!(error instanceof TelegramVacancyApiError)) {
    return false;
  }

  if (error.statusCode !== 500) {
    return false;
  }

  const description = (error.description || '').toLowerCase();
  return (
    description.includes('timed out') ||
    description.includes('timeout') ||
    description.includes('fetch failed') ||
    description.includes('connect') ||
    description.includes('socket') ||
    description.includes('proxy') ||
    description.includes('network') ||
    description.includes('abort')
  );
};

const callTelegramApi = async <T>(
  config: TelegramVacancyBotConfig,
  method: string,
  payload: Record<string, unknown>
): Promise<T> => {
  try {
    return await executeTelegramApiRequest<T>(config, method, payload, config.dispatcher);
  } catch (error) {
    if (config.dispatcher && isRetryableTelegramTransportError(error)) {
      logger.warn('telegram_vacancy_proxy_request_failed_falling_back_to_direct', {
        method,
        error
      });
      return executeTelegramApiRequest<T>(config, method, payload);
    }

    throw error;
  }
};

const getRoleLabel = (role: VacancyRole): string => {
  if (role === 'barista') {
    return 'бариста';
  }

  return 'менеджер';
};

const getRoleTitleLabel = (role: VacancyRole): string => {
  if (role === 'barista') {
    return 'Бариста';
  }

  return 'Менеджер';
};

const formatDateDayMonth = (date: Date): string => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: TELEGRAM_DATE_TIME_ZONE
  }).format(date);
};

const formatDateWeekday = (date: Date): string => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    weekday: 'long',
    timeZone: TELEGRAM_DATE_TIME_ZONE
  }).format(date);
};

const extractTelegramUsername = (contact: string): string | null => {
  const trimmed = contact.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith('@')) {
    const username = trimmed.slice(1);
    if (/^[a-zA-Z0-9_]{5,32}$/.test(username)) {
      return username;
    }
  }

  const valueWithProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const url = new URL(valueWithProtocol);
    if (url.hostname.toLowerCase() === 't.me') {
      const username = url.pathname.replace(/^\/+/, '').split('/')[0];
      if (/^[a-zA-Z0-9_]{5,32}$/.test(username)) {
        return username;
      }
    }
  } catch {
    return null;
  }

  return null;
};

const resolveManagerDialogUrl = (contact: string): string | null => {
  const username = extractTelegramUsername(contact);
  if (!username) {
    return null;
  }

  return `https://t.me/${username}`;
};

const parseTimeToMinutes = (value: string): number | null => {
  const parts = value.split(':');
  if (parts.length !== 2) {
    return null;
  }

  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null;
  }

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
};

const isAutoClosedByTime = (payload: TelegramVacancyPostPayload): boolean => {
  if (payload.state !== 'open') {
    return false;
  }

  if (payload.assignedUsers.length > 0) {
    return false;
  }

  if (!(payload.date instanceof Date) || Number.isNaN(payload.date.getTime())) {
    return false;
  }

  const startMinutes = parseTimeToMinutes(payload.startTime);
  const endMinutes = parseTimeToMinutes(payload.endTime);
  if (startMinutes === null || endMinutes === null) {
    return false;
  }

  const endDate = new Date(payload.date);
  endDate.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
  if (endMinutes < startMinutes) {
    endDate.setDate(endDate.getDate() + 1);
  }

  return Date.now() >= endDate.getTime();
};

type TelegramVacancyDisplayState = 'open' | 'filled' | 'cancelled' | 'completed';

const getDisplayState = (payload: TelegramVacancyPostPayload): TelegramVacancyDisplayState => {
  if (payload.state === 'cancelled') {
    return 'cancelled';
  }

  if (payload.state === 'filled') {
    return 'filled';
  }

  if (isAutoClosedByTime(payload)) {
    return 'completed';
  }

  return 'open';
};

const toInitial = (value: string | undefined): string => {
  if (!value) {
    return '';
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  return `${trimmed[0].toUpperCase()}.`;
};

const formatAssignee = (fullNameRaw: string): string => {
  const fullName = fullNameRaw.trim();
  if (!fullName) {
    return fullNameRaw;
  }

  const parts = fullName.split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    return fullName;
  }

  const lastName = parts[0];
  const firstInitial = toInitial(parts[1]);
  const patronymicInitial = toInitial(parts[2]);

  if (firstInitial && patronymicInitial) {
    return `${lastName} ${firstInitial}${patronymicInitial}`;
  }

  if (firstInitial) {
    return `${lastName} ${firstInitial}`;
  }

  return lastName;
};

const buildCoffeeShopBulletLines = (coffeeShopNames: string[]): string[] => {
  const normalizedNames = Array.from(
    new Set(
      coffeeShopNames
        .map((name) => name.trim())
        .filter((name) => Boolean(name))
    )
  );

  if (normalizedNames.length === 0) {
    return ['- пока нет данных'];
  }

  return normalizedNames.map((name) => `- ${name}`);
};

const buildVacancyHeader = (payload: TelegramVacancyPostPayload, displayState: TelegramVacancyDisplayState): string => {
  const coffeeShopName = payload.coffeeShopName?.trim() || 'Кофейня';
  const coffeeShopAddress = payload.coffeeShopAddress?.trim() || 'Адрес не указан';

  if (displayState === 'open') {
    return `☕️ Нужен ${getRoleLabel(payload.roleNeeded)} в ${coffeeShopName} (${coffeeShopAddress})`;
  }

  return `☕️ ${getRoleTitleLabel(payload.roleNeeded)} в ${coffeeShopName} (${coffeeShopAddress})`;
};

const buildReplyMarkup = (
  payload: TelegramVacancyPostPayload,
  managerDialogUrl: string | null
): TelegramInlineKeyboardMarkup => {
  if (getDisplayState(payload) === 'open' && managerDialogUrl) {
    return {
      inline_keyboard: [[{ text: 'Откликнуться', url: managerDialogUrl }]]
    };
  }

  return { inline_keyboard: [] };
};

const buildMessageText = (payload: TelegramVacancyPostPayload): string => {
  const displayState = getDisplayState(payload);
  const formattedDate = formatDateDayMonth(payload.date);
  const formattedWeekday = formatDateWeekday(payload.date);
  const timeRange = `${payload.startTime} – ${payload.endTime}`;
  const managerUsername = extractTelegramUsername(payload.contact);
  const applyContact = managerUsername ? `@${managerUsername}` : payload.contact;
  const assignedUsers = payload.assignedUsers
    .map((fullName) => formatAssignee(fullName))
    .filter((value) => value.length > 0);
  const header = buildVacancyHeader(payload, displayState);
  const coffeeShopBullets = buildCoffeeShopBulletLines(payload.availableCoffeeShopNames);

  const lines: string[] = [];

  if (displayState === 'filled') {
    lines.push('✅ ВАКАНСИЯ ЗАКРЫТА — все набраны', '');
    lines.push(`☕️ ${getRoleTitleLabel(payload.roleNeeded)} · ${payload.coffeeShopName?.trim() || 'Кофейня'}`);
    lines.push(`📅 ${formattedDate} · ${timeRange}`, '');
    lines.push(`👤 Записались (${assignedUsers.length} из ${payload.peopleNeeded}):`);
    for (const user of assignedUsers) {
      lines.push(`• ${user}`);
    }
    return lines.join('\n');
  }

  if (displayState === 'cancelled') {
    lines.push('🚫 ВАКАНСИЯ ОТМЕНЕНА', '');
    lines.push(`☕️ ${getRoleTitleLabel(payload.roleNeeded)} · ${payload.coffeeShopName?.trim() || 'Кофейня'}`);
    lines.push(`📅 ${formattedDate} · ${timeRange}`);
    if (payload.cancellationReason?.trim()) {
      lines.push(`📝 Причина: ${payload.cancellationReason.trim()}`);
    }
    return lines.join('\n');
  }

  if (displayState === 'completed') {
    lines.push('⏱️ СМЕНА ЗАВЕРШЕНА', '');
    lines.push(`☕️ ${getRoleTitleLabel(payload.roleNeeded)} · ${payload.coffeeShopName?.trim() || 'Кофейня'}`);
    lines.push(`📅 ${formattedDate} · ${timeRange}`);
    return lines.join('\n');
  }

  lines.push(header, '');
  lines.push(`👥 Мест: ${payload.peopleNeeded}`, '');
  lines.push(`📅 ${formattedDate} (${formattedWeekday})`);
  lines.push(`🕙 ${timeRange}`, '');
  lines.push('🙋 Доступно для сотрудников:');
  lines.push(...coffeeShopBullets, '');
  lines.push(`✍️ Записаться: ${applyContact}`, '');

  if (assignedUsers.length === 0) {
    lines.push(`👤 Записались (0 из ${payload.peopleNeeded}): пока никого`);
  } else {
    lines.push(`👤 Записались (${assignedUsers.length} из ${payload.peopleNeeded}):`);
    for (const user of assignedUsers) {
      lines.push(`• ${user}`);
    }
  }

  return lines.join('\n');
};

const isMessageNotModified = (error: unknown): boolean => {
  if (!(error instanceof TelegramVacancyApiError)) {
    return false;
  }

  const description = (error.description || '').toLowerCase();
  return description.includes('message is not modified');
};

export const isTelegramMessageMissingError = (error: unknown): boolean => {
  if (!(error instanceof TelegramVacancyApiError)) {
    return false;
  }

  const description = (error.description || '').toLowerCase();
  return (
    description.includes('message to edit not found') ||
    description.includes('message to delete not found') ||
    description.includes('message_id_invalid')
  );
};

export const createTelegramVacancyPost = async (
  payload: TelegramVacancyPostPayload
): Promise<TelegramVacancyPostReference | null> => {
  const config = getBotConfig();
  if (!config) {
    return null;
  }

  const managerDialogUrl = resolveManagerDialogUrl(payload.contact);
  if (getDisplayState(payload) === 'open' && !managerDialogUrl) {
    logger.warn('telegram_vacancy_manager_link_missing', {
      vacancyId: payload.vacancyId,
      contact: payload.contact
    });
  }

  const response = await callTelegramApi<TelegramSendMessageResult>(config, 'sendMessage', {
    chat_id: config.channelId,
    text: buildMessageText(payload),
    disable_web_page_preview: true,
    reply_markup: buildReplyMarkup(payload, managerDialogUrl)
  });

  return {
    chatId: response.chat?.id !== undefined ? String(response.chat.id) : config.channelId,
    messageId: response.message_id
  };
};

export const updateTelegramVacancyPost = async (
  postReference: TelegramVacancyPostReference,
  payload: TelegramVacancyPostPayload
): Promise<void> => {
  const config = getBotConfig();
  if (!config) {
    return;
  }

  const managerDialogUrl = resolveManagerDialogUrl(payload.contact);
  if (getDisplayState(payload) === 'open' && !managerDialogUrl) {
    logger.warn('telegram_vacancy_manager_link_missing', {
      vacancyId: payload.vacancyId,
      contact: payload.contact
    });
  }

  try {
    await callTelegramApi<TelegramSendMessageResult>(config, 'editMessageText', {
      chat_id: postReference.chatId,
      message_id: postReference.messageId,
      text: buildMessageText(payload),
      disable_web_page_preview: true,
      reply_markup: buildReplyMarkup(payload, managerDialogUrl)
    });
  } catch (error) {
    if (isMessageNotModified(error)) {
      return;
    }

    throw error;
  }
};

export const deleteTelegramVacancyPost = async (
  postReference: TelegramVacancyPostReference
): Promise<void> => {
  const config = getBotConfig();
  if (!config) {
    return;
  }

  await callTelegramApi<boolean>(config, 'deleteMessage', {
    chat_id: postReference.chatId,
    message_id: postReference.messageId
  });
};
