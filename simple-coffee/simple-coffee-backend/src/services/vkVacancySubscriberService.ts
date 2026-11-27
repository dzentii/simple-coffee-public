import { randomInt } from 'crypto';
import { ProxyAgent } from 'undici';
import { VkVacancySubscriber } from '../models/VkVacancySubscriber';
import { logger } from '../utils/logger';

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

interface VkLongPollServerResponse {
  key?: string;
  server?: string;
  ts?: number | string;
  is_enabled?: number;
}

interface VkLongPollResponse {
  ts?: number | string;
  updates?: unknown[];
  failed?: number;
}

interface VkLongPollMessage {
  peerId: number;
  fromId?: number | null;
  text: string;
  payload?: string | null;
  isOutgoing: boolean;
}

interface VkSubscriberBotConfig {
  accessToken: string;
  groupId: number;
  timeoutMs: number;
  apiVersion: string;
  dispatcher?: any;
}

export interface VkVacancySubscriptionBotHandle {
  stop: () => void;
}

let loggedMissingConfig = false;
let loggedProxyMisconfigured = false;
let cachedProxyAgent: { proxyUrl: string; dispatcher: any } | null = null;
let subscriptionBotHandle: VkVacancySubscriptionBotHandle | null = null;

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

const normalizeGroupId = (value: string | undefined): number | null => {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }

  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null;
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

const getVkSubscriberBotConfig = (): VkSubscriberBotConfig | null => {
  const enabled = toBoolean(process.env.VK_VACANCY_POSTING_ENABLED, false);
  if (!enabled) {
    return null;
  }

  const accessToken = process.env.VK_VACANCY_ACCESS_TOKEN?.trim();
  const groupId = normalizeGroupId(process.env.VK_VACANCY_GROUP_ID);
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

  if (!accessToken || !groupId) {
    if (!loggedMissingConfig) {
      logger.warn('vk_vacancy_subscription_bot_misconfigured', {
        hasAccessToken: Boolean(accessToken),
        hasGroupId: Boolean(groupId)
      });
      loggedMissingConfig = true;
    }
    return null;
  }

  loggedMissingConfig = false;
  return {
    accessToken,
    groupId,
    timeoutMs,
    apiVersion,
    dispatcher: proxyUrl ? getVkProxyDispatcher(proxyUrl) : undefined
  };
};

const callVkApi = async <T>(
  config: VkSubscriberBotConfig,
  method: string,
  payload: Record<string, string | number | boolean>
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
      const error = new Error(description) as Error & { statusCode?: number; errorCode?: number };
      error.statusCode = response.status || 500;
      error.errorCode = errorCode;
      throw error;
    }

    return parsed.response as T;
  } finally {
    clearTimeout(timeout);
  }
};

const sleep = async (ms: number): Promise<void> => {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
};

const normalizeIncomingText = (value: string | undefined | null): string => {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
};

const parsePayloadAction = (payload: string | null | undefined): string | null => {
  if (!payload) {
    return null;
  }

  try {
    const parsed = JSON.parse(payload);
    if (parsed && typeof parsed === 'object') {
      const action = (parsed as { action?: unknown; command?: unknown; type?: unknown }).action
        ?? (parsed as { action?: unknown; command?: unknown; type?: unknown }).command
        ?? (parsed as { action?: unknown; command?: unknown; type?: unknown }).type;
      if (typeof action === 'string') {
        return normalizeIncomingText(action);
      }
    }
  } catch {
    return null;
  }

  return null;
};

const extractCommand = (text: string, payload: string | null | undefined): 'start' | 'subscribe' | 'unsubscribe' | null => {
  const payloadAction = parsePayloadAction(payload);
  if (payloadAction === 'start' || payloadAction === 'начать') {
    return 'start';
  }
  if (payloadAction === 'subscribe' || payloadAction === 'подписаться') {
    return 'subscribe';
  }
  if (payloadAction === 'unsubscribe' || payloadAction === 'отписаться') {
    return 'unsubscribe';
  }

  const normalizedText = normalizeIncomingText(text);
  if (!normalizedText) {
    return null;
  }

  if (
    normalizedText === 'начать' ||
    normalizedText === '/start' ||
    normalizedText === 'start' ||
    normalizedText === 'начать рассылку' ||
    normalizedText === 'показать вакансии'
  ) {
    return 'start';
  }

  if (
    normalizedText === 'подписаться' ||
    normalizedText === 'подписаться на вакансии' ||
    normalizedText.includes('подписаться')
  ) {
    return 'subscribe';
  }

  if (
    normalizedText === 'отписаться' ||
    normalizedText === 'стоп' ||
    normalizedText.includes('отписаться')
  ) {
    return 'unsubscribe';
  }

  return null;
};

const buildSubscriberKeyboard = (isSubscribed: boolean): string => {
  const buttons = isSubscribed
    ? [[
        {
          action: {
            type: 'text',
            label: 'Отписаться',
            payload: JSON.stringify({ action: 'unsubscribe' })
          },
          color: 'negative'
        }
      ]]
    : [[
        {
          action: {
            type: 'text',
            label: 'Подписаться на вакансии',
            payload: JSON.stringify({ action: 'subscribe' })
          },
          color: 'positive'
        }
      ]];

  return JSON.stringify({
    one_time: false,
    buttons
  });
};

const buildWelcomeText = (isSubscribed: boolean): string => {
  if (isSubscribed) {
    return [
      'Вы уже подписаны на рассылку вакансий.',
      '',
      'Если захотите отключить уведомления, нажмите "Отписаться".'
    ].join('\n');
  }

  return [
    'Чтобы получать вакансии в личку сообщества, нажмите "Подписаться на вакансии".',
    '',
    'После этого мы будем присылать вам новые вакансии автоматически.',
    'Отписаться можно в любой момент.'
  ].join('\n');
};

const sendVkPrivateMessage = async (
  config: VkSubscriberBotConfig,
  peerId: string,
  message: string,
  keyboard?: string
): Promise<void> => {
  const payload: Record<string, string | number | boolean> = {
    peer_id: peerId,
    random_id: randomInt(1, 2_147_483_647),
    from_group: 1,
    message
  };

  if (keyboard) {
    payload.keyboard = keyboard;
  }

  await callVkApi<VkMessagesSendResult | number>(config, 'messages.send', payload);
};

export const listActiveVkVacancySubscriberPeerIds = async (): Promise<string[]> => {
  const subscribers = await VkVacancySubscriber.find({ isSubscribed: true })
    .select({ vkUserId: 1, _id: 0 })
    .lean();

  const peerIds = subscribers
    .map((subscriber) => String(subscriber.vkUserId ?? '').trim())
    .filter((value) => Boolean(value));

  return Array.from(new Set(peerIds));
};

const upsertSubscriberState = async (params: {
  userId: string;
  peerId: string;
  command: string;
  subscribed: boolean;
}): Promise<{ isSubscribed: boolean; changed: boolean }> => {
  const existing = await VkVacancySubscriber.findOne({ vkUserId: params.userId }).lean();
  const now = new Date();

  await VkVacancySubscriber.findOneAndUpdate(
    { vkUserId: params.userId },
    {
      $set: {
        isSubscribed: params.subscribed,
        subscribedAt: params.subscribed ? now : existing?.subscribedAt ?? null,
        unsubscribedAt: params.subscribed ? null : now,
        lastPeerId: params.peerId,
        lastCommand: params.command,
        lastCommandAt: now
      },
      $setOnInsert: {
        vkUserId: params.userId
      }
    },
    { upsert: true, new: true }
  );

  return {
    isSubscribed: params.subscribed,
    changed: Boolean(existing ? existing.isSubscribed !== params.subscribed : params.subscribed)
  };
};

const touchSubscriberState = async (params: {
  userId: string;
  peerId: string;
  command: string;
}): Promise<boolean> => {
  const existing = await VkVacancySubscriber.findOne({ vkUserId: params.userId }).lean();
  const now = new Date();

  await VkVacancySubscriber.findOneAndUpdate(
    { vkUserId: params.userId },
    {
      $setOnInsert: {
        vkUserId: params.userId,
        isSubscribed: false,
        subscribedAt: null,
        unsubscribedAt: null
      },
      $set: {
        lastPeerId: params.peerId,
        lastCommand: params.command,
        lastCommandAt: now
      }
    },
    { upsert: true, new: true }
  );

  return Boolean(existing?.isSubscribed);
};

const normalizeIncomingMessage = (update: unknown): VkLongPollMessage | null => {
  if (Array.isArray(update)) {
    const type = Number(update[0]);
    if (type !== 4 && type !== 10004) {
      return null;
    }

    const flags = Number(update[2] ?? 0);
    if (Number.isFinite(flags) && (flags & 2) !== 0) {
      return null;
    }

    const peerId = Number(update[3]);
    if (!Number.isFinite(peerId) || peerId <= 0) {
      return null;
    }

    const text = typeof update[5] === 'string' ? update[5] : '';
    return {
      peerId,
      text,
      isOutgoing: false
    };
  }

  if (!update || typeof update !== 'object') {
    return null;
  }

  const event = update as {
    type?: string;
    object?: {
      message?: {
        peer_id?: number;
        from_id?: number;
        text?: string;
        payload?: string | null;
        out?: number;
      };
      message_new?: {
        message?: {
          peer_id?: number;
          from_id?: number;
          text?: string;
          payload?: string | null;
          out?: number;
        };
      };
    };
  };

  if (event.type !== 'message_new') {
    return null;
  }

  const message = event.object?.message ?? event.object?.message_new?.message;
  if (!message) {
    return null;
  }

  const peerId = Number(message.peer_id ?? 0);
  if (!Number.isFinite(peerId) || peerId <= 0) {
    return null;
  }

  return {
    peerId,
    fromId: typeof message.from_id === 'number' ? message.from_id : null,
    text: message.text || '',
    payload: typeof message.payload === 'string' ? message.payload : null,
    isOutgoing: Boolean(message.out)
  };
};

const refreshLongPollServer = async (
  config: VkSubscriberBotConfig
): Promise<VkLongPollServerResponse> => {
  const response = await callVkApi<VkLongPollServerResponse>(config, 'groups.getLongPollServer', {
    group_id: config.groupId,
    lp_version: 3
  });

  if (!response.server || !response.key || response.ts === undefined || response.ts === null) {
    throw new Error('VK long poll server response is incomplete');
  }

  if (response.is_enabled === 0) {
    throw new Error('VK community long poll is disabled');
  }

  return response;
};

const processSubscriberCommand = async (
  config: VkSubscriberBotConfig,
  message: VkLongPollMessage
): Promise<void> => {
  const command = extractCommand(message.text, message.payload);
  if (!command) {
    return;
  }

  const userId = String(message.peerId);
  const keyboardSubscribed = buildSubscriberKeyboard(true);
  const keyboardUnsubscribed = buildSubscriberKeyboard(false);

  if (command === 'start') {
    const isSubscribed = await touchSubscriberState({
      userId,
      peerId: String(message.peerId),
      command
    });

    await sendVkPrivateMessage(
      config,
      userId,
      buildWelcomeText(isSubscribed),
      isSubscribed ? keyboardSubscribed : keyboardUnsubscribed
    );
    return;
  }

  if (command === 'subscribe') {
    const result = await upsertSubscriberState({
      userId,
      peerId: String(message.peerId),
      command,
      subscribed: true
    });

    await sendVkPrivateMessage(
      config,
      userId,
      result.changed
        ? 'Готово. Теперь вакансии будут приходить вам в личные сообщения.'
        : 'Вы уже подписаны на рассылку вакансий.',
      keyboardSubscribed
    );
    return;
  }

  if (command === 'unsubscribe') {
    const result = await upsertSubscriberState({
      userId,
      peerId: String(message.peerId),
      command,
      subscribed: false
    });

    await sendVkPrivateMessage(
      config,
      userId,
      result.changed
        ? 'Вы отписались от рассылки вакансий.'
        : 'Вы уже отписаны от рассылки вакансий.',
      keyboardUnsubscribed
    );
  }
};

const runSubscriptionBotLoop = async (
  config: VkSubscriberBotConfig,
  controllerRef: { current: AbortController | null },
  stoppedRef: { current: boolean }
): Promise<void> => {
  let longPollServer = await refreshLongPollServer(config);
  let currentTs = String(longPollServer.ts);

  while (!stoppedRef.current) {
    const controller = new AbortController();
    controllerRef.current = controller;

    try {
      const url = new URL(longPollServer.server as string);
      url.searchParams.set('act', 'a_check');
      url.searchParams.set('key', longPollServer.key as string);
      url.searchParams.set('ts', currentTs);
      url.searchParams.set('wait', '25');
      url.searchParams.set('mode', '2');
      url.searchParams.set('version', '3');

      const response = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        ...(config.dispatcher ? { dispatcher: config.dispatcher } : {})
      } as RequestInit & { dispatcher?: any });

      const payload = (await response.json()) as VkLongPollResponse;

      if (typeof payload.failed === 'number') {
        if (payload.failed === 1 && payload.ts !== undefined && payload.ts !== null) {
          currentTs = String(payload.ts);
          continue;
        }

        longPollServer = await refreshLongPollServer(config);
        currentTs = String(longPollServer.ts);
        continue;
      }

      if (payload.ts !== undefined && payload.ts !== null) {
        currentTs = String(payload.ts);
      }

      for (const update of payload.updates || []) {
        if (stoppedRef.current) {
          break;
        }

        const message = normalizeIncomingMessage(update);
        if (!message || message.isOutgoing) {
          continue;
        }

        if (message.peerId >= 2_000_000_000) {
          continue;
        }

        try {
          await processSubscriberCommand(config, message);
        } catch (error) {
          logger.warn('vk_vacancy_subscription_command_failed', {
            peerId: message.peerId,
            error
          });
        }
      }
    } catch (error) {
      if (stoppedRef.current) {
        break;
      }

      logger.warn('vk_vacancy_subscription_longpoll_failed', { error });
      longPollServer = await refreshLongPollServer(config).catch((refreshError) => {
        logger.warn('vk_vacancy_subscription_longpoll_refresh_failed', { error: refreshError });
        return null;
      }) || longPollServer;

      await sleep(5000);
    } finally {
      controllerRef.current = null;
    }
  }
};

export const startVkVacancySubscriptionBot = (): VkVacancySubscriptionBotHandle => {
  if (subscriptionBotHandle) {
    return subscriptionBotHandle;
  }

  const config = getVkSubscriberBotConfig();
  if (!config) {
    logger.info('vk_vacancy_subscription_bot_disabled');
    return {
      stop: () => undefined
    };
  }

  const stoppedRef = { current: false };
  const controllerRef = { current: null as AbortController | null };

  subscriptionBotHandle = {
    stop: () => {
      stoppedRef.current = true;
      if (controllerRef.current) {
        controllerRef.current.abort();
        controllerRef.current = null;
      }
      subscriptionBotHandle = null;
      logger.info('vk_vacancy_subscription_bot_stopped');
    }
  };

  void (async () => {
    try {
      logger.info('vk_vacancy_subscription_bot_started', {
        groupId: config.groupId
      });
      await runSubscriptionBotLoop(config, controllerRef, stoppedRef);
    } catch (error) {
      logger.error('vk_vacancy_subscription_bot_failed', { error });
      subscriptionBotHandle?.stop();
    }
  })();

  return subscriptionBotHandle;
};
