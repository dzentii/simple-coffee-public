import { createHash, randomInt } from 'crypto';
import { VacancyRole, VacancyState } from '../models/Vacancy';
import { logger } from '../utils/logger';
import { ProxyAgent } from 'undici';
import { listActiveVkVacancySubscriberPeerIds } from './vkVacancySubscriberService';

interface VkApiSuccessResponse<T> {
  response: T;
}

interface VkApiErrorPayload {
  error_code?: number;
  error_msg?: string;
}

interface VkApiErrorResponse {
  error?: VkApiErrorPayload;
}

interface VkMessagesSendResult {
  message_id?: number;
  conversation_message_id?: number;
  peer_id?: number;
}

interface VkConversationMemberItem {
  member_id?: number;
  is_admin?: boolean;
  is_owner?: boolean;
  invited_by?: number;
}

interface VkConversationMembersResponse {
  count?: number;
  items?: VkConversationMemberItem[];
}

export type VkVacancyDeliveryMode = 'chat' | 'subscribers' | 'dm';

interface VkVacancyConfig {
  accessToken: string;
  peerId: string;
  deliveryMode: VkVacancyDeliveryMode;
  timeoutMs: number;
  apiVersion: string;
  dispatcher?: any;
}

interface VkVacancyBaseConfig {
  peerId: string;
  deliveryMode: VkVacancyDeliveryMode;
  timeoutMs: number;
  apiVersion: string;
  dispatcher?: any;
}

const VK_DATE_TIME_ZONE = 'Asia/Yekaterinburg';

export interface VkVacancyDeliveryReference {
  peerId: string;
  messageId: number;
  conversationMessageId?: number | null;
  postedAt: Date;
}

export interface VkVacancyPostReference extends VkVacancyDeliveryReference {
  deliveryMode: VkVacancyDeliveryMode;
  contentHash?: string | null;
  deliveries: VkVacancyDeliveryReference[];
}

export interface VkVacancyPostPayload {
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

export class VkVacancyApiError extends Error {
  readonly statusCode: number;
  readonly errorCode?: number;
  readonly description?: string;

  constructor(message: string, statusCode: number, description?: string, errorCode?: number) {
    super(message);
    this.name = 'VkVacancyApiError';
    this.statusCode = statusCode;
    this.description = description;
    this.errorCode = errorCode;
  }
}

let loggedMissingConfig = false;
let loggedProxyMisconfigured = false;
let loggedInvalidDeliveryMode = false;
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

const normalizePeerId = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }

  return /^\d+$/.test(trimmed) ? trimmed : null;
};

const normalizeVkDeliveryMode = (value: string | undefined): VkVacancyDeliveryMode => {
  const normalized = value?.trim().toLowerCase();

  if (normalized === 'dm' || normalized === 'private' || normalized === 'messages' || normalized === 'direct' || normalized === 'subscribers') {
    return 'subscribers';
  }

  if (!normalized || normalized === 'chat') {
    return 'chat';
  }

  if (!loggedInvalidDeliveryMode) {
    logger.warn('vk_vacancy_delivery_mode_invalid', {
      value: value?.trim() || null
    });
    loggedInvalidDeliveryMode = true;
  }

  return 'chat';
};

const getVkProxySource = (): { name: string; value: string } | null => {
  const explicit = process.env.VK_VACANCY_PROXY_URL?.trim();
  if (explicit) {
    return { name: 'VK_VACANCY_PROXY_URL', value: explicit };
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

const getVkProxyDispatcher = (proxyUrl: string): any => {
  if (cachedProxyAgent?.proxyUrl === proxyUrl) {
    return cachedProxyAgent.dispatcher;
  }

  const dispatcher = new ProxyAgent(proxyUrl);
  cachedProxyAgent = { proxyUrl, dispatcher };

  logger.info('vk_vacancy_proxy_enabled', {
    proxyHost: new URL(proxyUrl).host
  });

  return dispatcher;
};

const getVkBaseConfig = (): VkVacancyBaseConfig | null => {
  const enabled = toBoolean(process.env.VK_VACANCY_POSTING_ENABLED, false);
  if (!enabled) {
    return null;
  }

  const peerId = normalizePeerId(process.env.VK_VACANCY_CHAT_PEER_ID);
  const deliveryMode = normalizeVkDeliveryMode(process.env.VK_VACANCY_DELIVERY_MODE);
  const timeoutRaw = Number(process.env.VK_VACANCY_TIMEOUT_MS || 8000);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.floor(timeoutRaw) : 8000;
  const apiVersion = process.env.VK_VACANCY_API_VERSION?.trim() || '5.199';
  const proxySource = getVkProxySource();
  const proxyUrl = proxySource ? normalizeProxyUrl(proxySource.value) : null;

  if (proxySource && !proxyUrl) {
    if (!loggedProxyMisconfigured) {
      logger.warn('vk_vacancy_proxy_misconfigured', {
        envVar: proxySource.name
      });
      loggedProxyMisconfigured = true;
    }
  } else {
    loggedProxyMisconfigured = false;
  }

  if (!peerId) {
    if (!loggedMissingConfig) {
      logger.warn('vk_vacancy_posting_misconfigured', {
        hasAccessToken: Boolean(process.env.VK_VACANCY_ACCESS_TOKEN?.trim()),
        hasChatPeerId: Boolean(peerId)
      });
      loggedMissingConfig = true;
    }
    return null;
  }

  return {
    peerId,
    deliveryMode,
    timeoutMs,
    apiVersion,
    dispatcher: proxyUrl ? getVkProxyDispatcher(proxyUrl) : undefined
  };
};

export const getVkVacancyDeliveryMode = (): VkVacancyDeliveryMode => {
  return normalizeVkDeliveryMode(process.env.VK_VACANCY_DELIVERY_MODE);
};

const getVkCreateConfig = (): VkVacancyConfig | null => {
  const baseConfig = getVkBaseConfig();
  if (!baseConfig) {
    return null;
  }

  const accessToken = process.env.VK_VACANCY_ACCESS_TOKEN?.trim();
  if (!accessToken) {
    if (!loggedMissingConfig) {
      logger.warn('vk_vacancy_posting_misconfigured', {
        hasAccessToken: false,
        hasChatPeerId: true
      });
      loggedMissingConfig = true;
    }
    return null;
  }

  loggedMissingConfig = false;
  return {
    accessToken,
    ...baseConfig
  };
};

const callVkApi = async <T>(
  config: VkVacancyConfig,
  method: string,
  payload: Record<string, string | number>
): Promise<T> => {
  const url = `https://api.vk.com/method/${method}`;
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(payload)) {
    body.set(key, String(value));
  }
  body.set('access_token', config.accessToken);
  body.set('v', config.apiVersion);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);

  try {
    const requestInit: RequestInit & { dispatcher?: any } = {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded;charset=UTF-8'
      },
      body,
      signal: controller.signal
    };

    if (config.dispatcher) {
      requestInit.dispatcher = config.dispatcher;
    }

    const response = await fetch(url, requestInit);
    const parsed = (await response.json()) as VkApiSuccessResponse<T> & VkApiErrorResponse;

    if (!response.ok || parsed.error) {
      const description = parsed.error?.error_msg || `VK API request failed: ${method}`;
      const errorCode = parsed.error?.error_code;
      throw new VkVacancyApiError(
        `VK API request failed: ${method}`,
        response.status || 500,
        description,
        errorCode
      );
    }

    return parsed.response as T;
  } catch (error) {
    if (error instanceof VkVacancyApiError) {
      throw error;
    }

    if (error instanceof Error) {
      throw new VkVacancyApiError(`VK API request failed: ${method}`, 500, error.message);
    }

    throw new VkVacancyApiError(`VK API request failed: ${method}`, 500);
  } finally {
    clearTimeout(timeout);
  }
};

const getVkConversationMemberPeerIds = async (config: VkVacancyConfig): Promise<string[]> => {
  const response = await callVkApi<VkConversationMembersResponse>(config, 'messages.getConversationMembers', {
    peer_id: config.peerId
  });

  const peerIds = (response.items ?? []).flatMap((item) => {
    const memberId = item.member_id;
    if (typeof memberId !== 'number' || !Number.isInteger(memberId) || memberId <= 0) {
      return [];
    }

    return [String(memberId)];
  });

  return Array.from(new Set(peerIds));
};

const normalizeVkDeliveryReference = (
  targetPeerId: string,
  result: VkMessagesSendResult | number
): VkVacancyDeliveryReference => {
  if (typeof result === 'number') {
    return {
      peerId: targetPeerId,
      messageId: result,
      postedAt: new Date()
    };
  }

  const messageId = result.message_id ?? result.conversation_message_id;
  if (!messageId) {
    throw new VkVacancyApiError(
      'VK API request failed: messages.send',
      500,
      'VK API did not return a message id'
    );
  }

  return {
    peerId: String(result.peer_id ?? targetPeerId),
    messageId,
    conversationMessageId: result.conversation_message_id ?? null,
    postedAt: new Date()
  };
};

const sendVkVacancyMessageToPeer = async (
  config: VkVacancyConfig,
  peerId: string,
  message: string
): Promise<VkVacancyDeliveryReference> => {
  const result = await callVkApi<VkMessagesSendResult | number>(config, 'messages.send', {
    peer_id: peerId,
    random_id: randomInt(1, 2147483647),
    from_group: 1,
    message
  });

  return normalizeVkDeliveryReference(peerId, result);
};

const editVkVacancyMessageForPeer = async (
  config: VkVacancyConfig,
  delivery: VkVacancyDeliveryReference,
  message: string
): Promise<void> => {
  const payloadBody: Record<string, string | number> = {
    peer_id: delivery.peerId,
    message,
    message_id: delivery.messageId
  };

  if (delivery.conversationMessageId) {
    payloadBody.conversation_message_id = delivery.conversationMessageId;
  }

  await callVkApi<number | VkMessagesSendResult>(config, 'messages.edit', payloadBody);
};

const normalizeStoredVkDeliveries = (postReference: VkVacancyPostReference): VkVacancyDeliveryReference[] => {
  if (Array.isArray(postReference.deliveries) && postReference.deliveries.length > 0) {
    return postReference.deliveries.filter(
      (delivery): delivery is VkVacancyDeliveryReference =>
        Boolean(delivery?.peerId && Number.isFinite(delivery.messageId))
    );
  }

  if (postReference.messageId) {
    return [
      {
        peerId: postReference.peerId,
        messageId: postReference.messageId,
        conversationMessageId: postReference.conversationMessageId ?? null,
        postedAt: postReference.postedAt
      }
    ];
  }

  return [];
};

const buildVkVacancyPostReference = (
  deliveryMode: VkVacancyDeliveryMode,
  sourcePeerId: string,
  deliveries: VkVacancyDeliveryReference[],
  contentHash: string
): VkVacancyPostReference | null => {
  const normalizedDeliveries = deliveries.filter(
    (delivery): delivery is VkVacancyDeliveryReference =>
      Boolean(delivery?.peerId && Number.isFinite(delivery.messageId))
  );

  if (normalizedDeliveries.length === 0) {
    return null;
  }

  const [firstDelivery] = normalizedDeliveries;

  return {
    deliveryMode,
    peerId: sourcePeerId,
    messageId: firstDelivery.messageId,
    conversationMessageId: firstDelivery.conversationMessageId ?? null,
    postedAt: firstDelivery.postedAt,
    contentHash,
    deliveries: normalizedDeliveries
  };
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
    timeZone: VK_DATE_TIME_ZONE
  }).format(date);
};

const formatDateWeekday = (date: Date): string => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    weekday: 'long',
    timeZone: VK_DATE_TIME_ZONE
  }).format(date);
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

const isAutoClosedByTime = (payload: VkVacancyPostPayload): boolean => {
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

type VkVacancyDisplayState = 'open' | 'filled' | 'cancelled' | 'completed' | 'deleted';

const getDisplayState = (payload: VkVacancyPostPayload): VkVacancyDisplayState => {
  if (payload.state === 'deleted') {
    return 'deleted';
  }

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

const buildVacancyHeader = (payload: VkVacancyPostPayload, displayState: VkVacancyDisplayState): string => {
  const coffeeShopName = payload.coffeeShopName?.trim() || 'Кофейня';
  const coffeeShopAddress = payload.coffeeShopAddress?.trim() || 'Адрес не указан';

  if (displayState === 'open') {
    return `☕️ Нужен ${getRoleLabel(payload.roleNeeded)} в ${coffeeShopName} (${coffeeShopAddress})`;
  }

  return `☕️ ${getRoleTitleLabel(payload.roleNeeded)} в ${coffeeShopName} (${coffeeShopAddress})`;
};

const buildMessageText = (payload: VkVacancyPostPayload): string => {
  const displayState = getDisplayState(payload);
  const formattedDate = formatDateDayMonth(payload.date);
  const formattedWeekday = formatDateWeekday(payload.date);
  const timeRange = `${payload.startTime} – ${payload.endTime}`;
  const applyContact = payload.contact?.trim() || 'Контакт не указан';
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

  if (displayState === 'deleted') {
    lines.push('🗑️ ВАКАНСИЯ УДАЛЕНА', '', header);
    lines.push(`👥 Мест: ${payload.peopleNeeded}`, '');
    lines.push(`📅 ${formattedDate} (${formattedWeekday})`);
    lines.push(`🕙 ${timeRange}`, '');
    lines.push('🙋 Доступно для сотрудников:');
    lines.push(...coffeeShopBullets);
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


const getVkMessageContentHash = (payload: VkVacancyPostPayload): string => {
  return createHash('sha256').update(buildMessageText(payload), 'utf8').digest('hex');
};

export const getVkVacancyMessageContentHash = (payload: VkVacancyPostPayload): string => {
  return getVkMessageContentHash(payload);
};

const arePeerIdSetsEqual = (left: string[], right: string[]): boolean => {
  if (left.length !== right.length) {
    return false;
  }

  const rightSet = new Set(right);
  return left.every((value) => rightSet.has(value));
};

const normalizeVkMessageReference = (
  targetPeerId: string,
  result: VkMessagesSendResult | number
): VkVacancyDeliveryReference => {
  if (typeof result === 'number') {
    return {
      peerId: targetPeerId,
      messageId: result,
      postedAt: new Date()
    };
  }

  const messageId = result.message_id ?? result.conversation_message_id;
  if (!messageId) {
    throw new VkVacancyApiError(
      'VK API request failed: messages.send',
      500,
      'VK API did not return a message id'
    );
  }

  return {
    peerId: String(result.peer_id ?? targetPeerId),
    messageId,
    conversationMessageId: result.conversation_message_id ?? null,
    postedAt: new Date()
  };
};

export const createVkVacancyPost = async (
  payload: VkVacancyPostPayload
): Promise<VkVacancyPostReference | null> => {
  const config = getVkCreateConfig();
  if (!config) {
    return null;
  }

  const contentHash = getVkMessageContentHash(payload);
  const messageText = buildMessageText(payload);

  if (config.deliveryMode === 'chat') {
    const result = await callVkApi<VkMessagesSendResult | number>(config, 'messages.send', {
      peer_id: config.peerId,
      random_id: randomInt(1, 2147483647),
      from_group: 1,
      message: messageText
    });

    const delivery = normalizeVkMessageReference(config.peerId, result);
    return buildVkVacancyPostReference('chat', config.peerId, [delivery], contentHash);
  }

  const recipientPeerIds = await listActiveVkVacancySubscriberPeerIds();
  if (recipientPeerIds.length === 0) {
    logger.warn('vk_vacancy_subscribers_missing', {
      peerId: config.peerId
    });
    return null;
  }

  const deliveries: VkVacancyDeliveryReference[] = [];
  for (const recipientPeerId of recipientPeerIds) {
    try {
      const result = await callVkApi<VkMessagesSendResult | number>(config, 'messages.send', {
        peer_id: recipientPeerId,
        random_id: randomInt(1, 2147483647),
        from_group: 1,
        message: messageText
      });
      deliveries.push(normalizeVkMessageReference(recipientPeerId, result));
    } catch (error) {
      logger.warn('vk_vacancy_subscriber_send_failed', {
        peerId: recipientPeerId,
        error
      });
    }
  }

  return buildVkVacancyPostReference('subscribers', config.peerId, deliveries, contentHash);
};

export const updateVkVacancyPost = async (
  postReference: VkVacancyPostReference,
  payload: VkVacancyPostPayload
): Promise<VkVacancyPostReference | null> => {
  const config = getVkCreateConfig();
  if (!config) {
    throw new VkVacancyApiError(
      'VK API request failed: messages.edit',
      500,
      'VK_VACANCY_ACCESS_TOKEN is required to edit community chat messages'
    );
  }

  const contentHash = getVkMessageContentHash(payload);
  const messageText = buildMessageText(payload);

  if ((postReference.deliveryMode ?? 'chat') === 'chat' && config.deliveryMode === 'chat') {
    if (postReference.contentHash === contentHash) {
      const deliveries = normalizeStoredVkDeliveries(postReference);
      return {
        ...postReference,
        deliveryMode: 'chat',
        contentHash,
        deliveries: deliveries.length > 0 ? deliveries : [
          {
            peerId: postReference.peerId,
            messageId: postReference.messageId,
            conversationMessageId: postReference.conversationMessageId ?? null,
            postedAt: postReference.postedAt
          }
        ]
      };
    }

    const primaryDelivery = normalizeStoredVkDeliveries(postReference)[0];
    if (!primaryDelivery) {
      return null;
    }

    await editVkVacancyMessageForPeer(config, primaryDelivery, messageText);
    return {
      deliveryMode: 'chat',
      peerId: config.peerId,
      messageId: primaryDelivery.messageId,
      conversationMessageId: primaryDelivery.conversationMessageId ?? null,
      postedAt: primaryDelivery.postedAt,
      contentHash,
      deliveries: [primaryDelivery]
    };
  }

  const storedDeliveryMode = postReference.deliveryMode === 'subscribers' || postReference.deliveryMode === 'dm' ? 'subscribers' : 'chat';

  if (storedDeliveryMode === 'subscribers' && config.deliveryMode === 'subscribers') {
    const currentRecipientPeerIds = await listActiveVkVacancySubscriberPeerIds();
    const storedDeliveries = normalizeStoredVkDeliveries(postReference);
    const storedByPeerId = new Map(storedDeliveries.map((delivery) => [delivery.peerId, delivery]));
    const storedPeerIds = storedDeliveries.map((delivery) => delivery.peerId);

    if (postReference.contentHash === contentHash && arePeerIdSetsEqual(currentRecipientPeerIds, storedPeerIds)) {
      return {
        ...postReference,
        deliveryMode: 'subscribers',
        contentHash,
        deliveries: storedDeliveries
      };
    }

    if (currentRecipientPeerIds.length === 0) {
      return {
        ...postReference,
        deliveryMode: 'subscribers',
        contentHash,
        deliveries: storedDeliveries
      };
    }

    const nextDeliveries: VkVacancyDeliveryReference[] = [];
    for (const peerId of currentRecipientPeerIds) {
      const existingDelivery = storedByPeerId.get(peerId);
      if (existingDelivery && postReference.contentHash === contentHash) {
        nextDeliveries.push(existingDelivery);
        continue;
      }

      if (existingDelivery) {
        try {
          await editVkVacancyMessageForPeer(config, existingDelivery, messageText);
          nextDeliveries.push(existingDelivery);
          continue;
        } catch (error) {
          logger.warn('vk_vacancy_subscriber_update_failed', {
            peerId,
            error
          });
        }
      }

      try {
        const createdDelivery = await sendVkVacancyMessageToPeer(config, peerId, messageText);
        nextDeliveries.push(createdDelivery);
      } catch (error) {
        logger.warn('vk_vacancy_subscriber_resend_failed', {
          peerId,
          error
        });
      }
    }

    if (nextDeliveries.length === 0) {
      return null;
    }

    return buildVkVacancyPostReference('subscribers', config.peerId, nextDeliveries, contentHash);
  }

  return null;
};
