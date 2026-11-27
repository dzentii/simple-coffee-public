import { Request, Response } from 'express';
import { Types } from 'mongoose';
import {
  Vacancy,
  IVacancy,
  IVacancyAssignment,
  VacancyState
} from '../models/Vacancy';
import { Shift } from '../models/Shift';
import '../models/CoffeeShop';
import { AuthUserDocument } from '../types';
import { isManagerLikeRole } from '../utils/roles';
import { composePersonFullName } from '../utils/personName';
import {
  getIdentityCoffeeShopById,
  getIdentityCoffeeShopIdsBySharedEntrepreneur,
  getIdentityUserById,
  IdentityCoffeeShopSnapshot,
  searchIdentityUsers
} from '../services/identityService';
import { withMongoTransaction } from '../infrastructure/transaction';
import { logger } from '../utils/logger';
import { isScheduledStartInPast, resolveScheduleTimezone } from '../utils/scheduledDateTime';
import { ensureNoShiftOverlap } from '../utils/shiftOverlap';
import { canUserHaveShiftType, normalizeShiftType } from '../utils/shiftType';
import {
  createTelegramVacancyPost,
  deleteTelegramVacancyPost,
  isTelegramMessageMissingError,
  TelegramVacancyPostPayload,
  TelegramVacancyPostReference,
  updateTelegramVacancyPost
} from '../services/telegramVacancyService';
import {
  createVkVacancyPost,
  getVkVacancyDeliveryMode,
  VkVacancyDeliveryReference,
  VkVacancyPostPayload,
  VkVacancyPostReference,
  updateVkVacancyPost
} from '../services/vkVacancyService';
import { validateScheduleCreationWindow } from '../utils/scheduleCreationValidation';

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

const compareObjectIds = (a: any, b: any): boolean => {
  if (!a || !b) return false;
  const idA = extractId(a);
  const idB = extractId(b);
  return idA !== '' && idB !== '' && idA === idB;
};

const buildCoffeeShopSnapshot = (value: any): IdentityCoffeeShopSnapshot | null => {
  const id = extractId(value);
  if (!id) {
    return null;
  }

  if (value && typeof value === 'object') {
    const name = (value as { name?: string | null }).name ?? null;
    const address = (value as { address?: string | null }).address ?? null;
    if (name || address) {
      return { id, _id: id, name, address };
    }
  }

  return { id, _id: id };
};

const resolveCoffeeShopSnapshots = async (
  vacancyDocs: any[]
): Promise<Record<string, IdentityCoffeeShopSnapshot>> => {
  const map: Record<string, IdentityCoffeeShopSnapshot> = {};
  const idsToFetch = new Set<string>();

  const register = (value: any) => {
    const snapshot = buildCoffeeShopSnapshot(value);
    if (!snapshot) {
      return;
    }

    if (snapshot.name || snapshot.address) {
      map[snapshot.id] = snapshot;
      return;
    }

    if (!map[snapshot.id]) {
      idsToFetch.add(snapshot.id);
    }
  };

  for (const doc of vacancyDocs) {
    register((doc as any).coffeeShop);
    const assignments = (doc as any).assignments || [];
    for (const assignment of assignments) {
      register((assignment as any).homeCoffeeShop);

      const coffeeShopId = (assignment as any).userSnapshot?.coffeeShopId;
      if (coffeeShopId) {
        idsToFetch.add(String(coffeeShopId));
      }
    }
  }

  await Promise.all(
    Array.from(idsToFetch).map(async (id) => {
      if (map[id]) {
        return;
      }

      try {
        const snapshot = await getIdentityCoffeeShopById(id);
        if (snapshot) {
          map[id] = snapshot;
          return;
        }
      } catch (error) {
        console.error('Get coffee shop snapshot error:', { id, error });
      }

      map[id] = { id, _id: id };
    })
  );

  return map;
};

const resolveCoffeeShopNamesBySharedEntrepreneur = async (
  coffeeShopId: string,
  coffeeShopsById: Record<string, IdentityCoffeeShopSnapshot>
): Promise<string[]> => {
  const normalizedCoffeeShopId = extractId(coffeeShopId);
  if (!normalizedCoffeeShopId) {
    return [];
  }

  const sharedCoffeeShopIds = await getIdentityCoffeeShopIdsBySharedEntrepreneur(normalizedCoffeeShopId);
  const resolvedIds = Array.from(
    new Set(
      (sharedCoffeeShopIds.length > 0 ? sharedCoffeeShopIds : [normalizedCoffeeShopId])
        .map((id) => extractId(id))
        .filter((id): id is string => Boolean(id))
    )
  );

  if (resolvedIds.length === 0) {
    return [];
  }

  const snapshots = await Promise.all(
    resolvedIds.map(async (id) => {
      const cachedSnapshot = coffeeShopsById[id];
      if (cachedSnapshot) {
        return cachedSnapshot;
      }

      try {
        return await getIdentityCoffeeShopById(id);
      } catch (error) {
        console.error('Get shared entrepreneur coffee shop snapshot error:', { id, error });
        return null;
      }
    })
  );

  return Array.from(
    new Set(
      snapshots
        .map((snapshot) => snapshot?.name?.trim())
        .filter((name): name is string => Boolean(name))
    )
  ).sort((left, right) => left.localeCompare(right, 'ru'));
};

const calculateDurationHours = (startTime: string, endTime: string): number => {
  const [startH, startM] = startTime.split(':').map(Number);
  const [endH, endM] = endTime.split(':').map(Number);

  let startMinutes = startH * 60 + startM;
  let endMinutes = endH * 60 + endM;

  if (endMinutes < startMinutes) {
    endMinutes += 24 * 60;
  }

  const durationInMinutes = endMinutes - startMinutes;
  return parseFloat((durationInMinutes / 60).toFixed(2));
};

const ensureFutureVacancyStart = async (params: {
  coffeeShopId: string;
  date: Date;
  startTime: string;
  errorMessage: string;
}): Promise<void> => {
  const coffeeShop = await getIdentityCoffeeShopById(params.coffeeShopId);
  const timezone = resolveScheduleTimezone(coffeeShop?.timezone);

  if (isScheduledStartInPast({
    date: params.date,
    timeValue: params.startTime,
    timeZone: timezone
  })) {
    throw new Error(params.errorMessage);
  }
};

const parseTimeToMinutes = (timeValue: string): number | null => {
  const parts = timeValue.split(':');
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

const resolveVacancyEndDate = (vacancy: Pick<IVacancy, 'date' | 'startTime' | 'endTime'>): Date | null => {
  if (!(vacancy.date instanceof Date) || Number.isNaN(vacancy.date.getTime())) {
    return null;
  }

  const startMinutes = parseTimeToMinutes(vacancy.startTime);
  const endMinutes = parseTimeToMinutes(vacancy.endTime);
  if (startMinutes === null || endMinutes === null) {
    return null;
  }

  const endDate = new Date(vacancy.date);
  endDate.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
  if (endMinutes < startMinutes) {
    endDate.setDate(endDate.getDate() + 1);
  }

  return endDate;
};

const getActiveAssignments = (vacancy: IVacancy): IVacancyAssignment[] => {
  return (vacancy.assignments || []).filter((assignment) => !assignment.removedAt);
};

const isVacancyShiftFinished = (vacancy: Pick<IVacancy, 'date' | 'startTime' | 'endTime'>): boolean => {
  const endDate = resolveVacancyEndDate(vacancy);
  if (!endDate) {
    return false;
  }

  return Date.now() >= endDate.getTime();
};

const isVacancyAutoCompleted = (
  vacancy: Pick<IVacancy, 'date' | 'startTime' | 'endTime' | 'state' | 'assignments'>
): boolean => {
  if (vacancy.state !== 'open') {
    return false;
  }

  const activeAssignments = getActiveAssignments(vacancy as IVacancy);
  if (activeAssignments.length > 0) {
    return false;
  }

  return isVacancyShiftFinished(vacancy);
};

const buildVacancyStatus = (
  vacancy: IVacancy,
  activeAssignments: IVacancyAssignment[]
): { state: VacancyState; status: string } => {
  if (activeAssignments.length === 0) {
    if (isVacancyShiftFinished(vacancy)) {
      return { state: 'open', status: 'Смена завершена' };
    }
    return { state: 'open', status: 'Открыта' };
  }
  const status = activeAssignments.length > 1 ? 'Есть кандидаты' : 'Есть кандидат';

  const state: VacancyState =
    activeAssignments.length >= vacancy.peopleNeeded ? 'filled' : 'candidate_found';

  return { state, status };
};

const applyVacancyStatus = (vacancy: IVacancy): boolean => {
  const activeAssignments = getActiveAssignments(vacancy);
  const { state, status } = buildVacancyStatus(vacancy, activeAssignments);

  if (vacancy.state !== state || vacancy.status !== status) {
    vacancy.state = state;
    vacancy.status = status;
    return true;
  }

  return false;
};

const serializeVacancy = (
  vacancyDoc: any,
  coffeeShopsById: Record<string, IdentityCoffeeShopSnapshot> = {}
): Record<string, unknown> => {
  const vacancy = vacancyDoc.toObject ? vacancyDoc.toObject({ virtuals: true }) : { ...vacancyDoc };
  const coffeeShopId = extractId(vacancy.coffeeShop);
  const createdById = extractId(vacancy.createdBy);
  const coffeeShopSnapshot = coffeeShopId ? coffeeShopsById[coffeeShopId] : null;

  const assignments = Array.isArray(vacancy.assignments)
    ? vacancy.assignments.map((assignment: any) => {
        const assignmentId = extractId(assignment._id);
        const userId = extractId(assignment.user);
        const assignedById = extractId(assignment.assignedBy);
        const shiftId = extractId(assignment.shift);
        const removedById = extractId(assignment.removedBy);
        const homeCoffeeShopId = extractId(assignment.homeCoffeeShop);
        const userCoffeeShopId = assignment.userSnapshot?.coffeeShopId || homeCoffeeShopId || null;
        const userCoffeeShopSnapshot = userCoffeeShopId ? coffeeShopsById[userCoffeeShopId] : null;
        const userCoffeeShop = userCoffeeShopId
          ? {
              id: userCoffeeShopId,
              _id: userCoffeeShopId,
              name: userCoffeeShopSnapshot?.name ?? null
            }
          : null;

        return {
          id: assignmentId || assignment._id,
          user: {
            id: userId,
            _id: userId,
            fullName: assignment.userSnapshot?.fullName,
            role: assignment.userSnapshot?.role || null,
            coffeeShop: userCoffeeShop
          },
          userSnapshot: {
            fullName: assignment.userSnapshot?.fullName || null,
            role: assignment.userSnapshot?.role || null,
            coffeeShopId: userCoffeeShopId || null
          },
          assignedBy: assignedById ? { id: assignedById, _id: assignedById } : null,
          assignedAt: assignment.assignedAt,
          contact: assignment.contact || null,
          shiftId: shiftId || null,
          removedAt: assignment.removedAt || null,
          removedBy: removedById ? { id: removedById, _id: removedById } : null,
          removedReason: assignment.removedReason || null
        };
      })
    : [];

  const activeAssignmentsCount = assignments.filter(
    (assignment: { removedAt?: Date | null }) => !assignment.removedAt
  ).length;

  return {
    id: vacancy.id || vacancy._id?.toString(),
    _id: vacancy._id,
    coffeeShop: coffeeShopId
      ? {
          id: coffeeShopId,
          _id: coffeeShopId,
          name:
            coffeeShopSnapshot?.name ??
            (typeof vacancy.coffeeShop === 'object' ? vacancy.coffeeShop?.name : undefined),
          address:
            coffeeShopSnapshot?.address ??
            (typeof vacancy.coffeeShop === 'object' ? vacancy.coffeeShop?.address : undefined)
        }
      : vacancy.coffeeShop,
    date: vacancy.date,
    startTime: vacancy.startTime,
    endTime: vacancy.endTime,
    peopleNeeded: vacancy.peopleNeeded,
    roleNeeded: vacancy.roleNeeded,
    contact: vacancy.contact,
    createdBy: createdById ? { id: createdById, _id: createdById } : vacancy.createdBy,
    state: vacancy.state,
    status: vacancy.status,
    assignments,
    activeAssignmentsCount,
    remainingSlots: Math.max(vacancy.peopleNeeded - activeAssignmentsCount, 0),
    telegramPost: vacancy.telegramPost
      ? {
          chatId: vacancy.telegramPost.chatId,
          messageId: vacancy.telegramPost.messageId,
          postedAt: vacancy.telegramPost.postedAt
        }
      : null,
    vkPost: vacancy.vkPost
      ? {
          deliveryMode:
            vacancy.vkPost.deliveryMode === 'subscribers' || vacancy.vkPost.deliveryMode === 'dm'
              ? 'subscribers'
              : 'chat',
          peerId: vacancy.vkPost.peerId ?? null,
          messageId: vacancy.vkPost.messageId ?? null,
          conversationMessageId: vacancy.vkPost.conversationMessageId ?? null,
          postedAt: vacancy.vkPost.postedAt,
          contentHash: vacancy.vkPost.contentHash ?? null,
          deliveries: Array.isArray(vacancy.vkPost.deliveries)
            ? vacancy.vkPost.deliveries.map((delivery: VkVacancyDeliveryReference) => ({
                peerId: delivery.peerId,
                messageId: delivery.messageId,
                conversationMessageId: delivery.conversationMessageId ?? null,
                postedAt: delivery.postedAt
              }))
            : []
        }
      : null,
    cancellationReason: vacancy.cancellationReason || null,
    deletedAt: vacancy.deletedAt || null,
    createdAt: vacancy.createdAt,
    updatedAt: vacancy.updatedAt
  };
};

const getVacancyVkPostDeliveries = (vacancy: IVacancy): VkVacancyDeliveryReference[] => {
  const deliveries = Array.isArray(vacancy.vkPost?.deliveries) ? vacancy.vkPost.deliveries : [];
  const normalizedDeliveries = deliveries
    .map((delivery): VkVacancyDeliveryReference | null => {
      const peerId = String(delivery.peerId ?? '').trim();
      const messageId = delivery.messageId;

      if (!peerId || typeof messageId !== 'number' || !Number.isFinite(messageId)) {
        return null;
      }

      return {
        peerId,
        messageId,
        conversationMessageId: delivery.conversationMessageId ?? null,
        postedAt: delivery.postedAt ?? vacancy.vkPost?.postedAt ?? new Date()
      };
    })
    .filter((delivery): delivery is VkVacancyDeliveryReference => delivery !== null);

  if (normalizedDeliveries.length > 0) {
    return normalizedDeliveries;
  }

  const peerId = vacancy.vkPost?.peerId?.trim();
  const messageId = vacancy.vkPost?.messageId;
  if (!peerId || !messageId) {
    return [];
  }

  return [
    {
      peerId,
      messageId,
      conversationMessageId: vacancy.vkPost?.conversationMessageId ?? null,
      postedAt: vacancy.vkPost?.postedAt ?? new Date()
    }
  ];
};

const getVacancyTelegramPostReference = (vacancy: IVacancy): TelegramVacancyPostReference | null => {
  const chatId = vacancy.telegramPost?.chatId?.trim();
  const messageId = vacancy.telegramPost?.messageId;

  if (!chatId || !messageId) {
    return null;
  }

  return {
    chatId,
    messageId
  };
};

const saveVacancyTelegramPostReference = async (
  vacancyId: string,
  reference: TelegramVacancyPostReference
): Promise<void> => {
  await Vacancy.findByIdAndUpdate(vacancyId, {
    $set: {
      telegramPost: {
        chatId: reference.chatId,
        messageId: reference.messageId,
        postedAt: new Date()
      }
    }
  });
};

const clearVacancyTelegramPostReference = async (vacancyId: string): Promise<void> => {
  await Vacancy.findByIdAndUpdate(vacancyId, {
    $unset: {
      telegramPost: 1
    }
  });
};

const getVacancyVkPostReference = (vacancy: IVacancy): VkVacancyPostReference | null => {
  const deliveries = getVacancyVkPostDeliveries(vacancy);
  if (deliveries.length === 0) {
    return null;
  }

  const deliveryMode =
    vacancy.vkPost?.deliveryMode === 'subscribers' || vacancy.vkPost?.deliveryMode === 'dm'
      ? 'subscribers'
      : 'chat';
  const peerId = vacancy.vkPost?.peerId?.trim() || deliveries[0].peerId;

  return {
    deliveryMode,
    peerId,
    messageId: deliveries[0].messageId,
    conversationMessageId: deliveries[0].conversationMessageId ?? null,
    postedAt: vacancy.vkPost?.postedAt ?? deliveries[0].postedAt ?? new Date(),
    contentHash: vacancy.vkPost?.contentHash ?? null,
    deliveries
  };
};

const saveVacancyVkPostReference = async (
  vacancyId: string,
  reference: VkVacancyPostReference
): Promise<void> => {
  await Vacancy.findByIdAndUpdate(vacancyId, {
    $set: {
      vkPost: {
        deliveryMode: reference.deliveryMode,
        peerId: reference.peerId,
        messageId: reference.messageId,
        conversationMessageId: reference.conversationMessageId ?? null,
        postedAt: reference.postedAt,
        contentHash: reference.contentHash ?? null,
        deliveries: reference.deliveries.map((delivery) => ({
          peerId: delivery.peerId,
          messageId: delivery.messageId,
          conversationMessageId: delivery.conversationMessageId ?? null,
          postedAt: delivery.postedAt
        }))
      }
    }
  });
};

const clearVacancyVkPostReference = async (vacancyId: string): Promise<void> => {
  await Vacancy.findByIdAndUpdate(vacancyId, {
    $unset: {
      vkPost: 1
    }
  });
};

const buildVacancyPostPayload = async (
  vacancy: IVacancy,
  coffeeShopsById: Record<string, IdentityCoffeeShopSnapshot>
): Promise<TelegramVacancyPostPayload & VkVacancyPostPayload> => {
  const coffeeShopId = extractId(vacancy.coffeeShop);
  const coffeeShopSnapshot = coffeeShopId ? coffeeShopsById[coffeeShopId] : null;
  const assignedUsers = getActiveAssignments(vacancy)
    .map((assignment) => assignment.userSnapshot?.fullName?.trim())
    .filter((fullName): fullName is string => Boolean(fullName));
  const availableCoffeeShopNames = await resolveCoffeeShopNamesBySharedEntrepreneur(
    coffeeShopId,
    coffeeShopsById
  );

  return {
    vacancyId: extractId(vacancy._id),
    coffeeShopName:
      coffeeShopSnapshot?.name ??
      ((typeof vacancy.coffeeShop === 'object' && (vacancy.coffeeShop as any)?.name) || null),
    coffeeShopAddress:
      coffeeShopSnapshot?.address ??
      ((typeof vacancy.coffeeShop === 'object' && (vacancy.coffeeShop as any)?.address) || null),
    date: vacancy.date,
    startTime: vacancy.startTime,
    endTime: vacancy.endTime,
    peopleNeeded: vacancy.peopleNeeded,
    roleNeeded: vacancy.roleNeeded,
    contact: vacancy.contact,
    state: vacancy.state,
    status: vacancy.status,
    assignedUsers,
    availableCoffeeShopNames,
    cancellationReason: vacancy.cancellationReason || null
  };
};

const syncVacancyTelegramPost = async (
  vacancy: IVacancy,
  coffeeShopsById: Record<string, IdentityCoffeeShopSnapshot>
): Promise<void> => {
  const vacancyId = extractId(vacancy._id);
  if (!vacancyId) {
    return;
  }

  const payload = await buildVacancyPostPayload(vacancy, coffeeShopsById);
  const postReference = getVacancyTelegramPostReference(vacancy);

  if (vacancy.state === 'deleted') {
    if (!postReference) {
      return;
    }

    try {
      await deleteTelegramVacancyPost(postReference);
    } catch (error) {
      if (!isTelegramMessageMissingError(error)) {
        logger.warn('telegram_vacancy_delete_post_failed', {
          vacancyId,
          postReference,
          error
        });
        return;
      }
    }

    await clearVacancyTelegramPostReference(vacancyId);
    return;
  }

  if (postReference) {
    try {
      await updateTelegramVacancyPost(postReference, payload);
      return;
    } catch (error) {
      logger.warn('telegram_vacancy_update_post_failed', {
        vacancyId,
        postReference,
        error
      });

      try {
        await deleteTelegramVacancyPost(postReference);
      } catch (deleteError) {
        if (!isTelegramMessageMissingError(deleteError)) {
          logger.warn('telegram_vacancy_delete_post_after_update_failed', {
            vacancyId,
            postReference,
            error: deleteError
          });
          return;
        }
      }

      await clearVacancyTelegramPostReference(vacancyId);
    }
  }

  try {
    const createdPost = await createTelegramVacancyPost(payload);
    if (!createdPost) {
      return;
    }

    await saveVacancyTelegramPostReference(vacancyId, createdPost);
  } catch (error) {
    logger.warn('telegram_vacancy_create_post_failed', {
      vacancyId,
      error
    });
  }
};

const syncVacancyVkPost = async (
  vacancy: IVacancy,
  coffeeShopsById: Record<string, IdentityCoffeeShopSnapshot>
): Promise<void> => {
  const vacancyId = extractId(vacancy._id);
  if (!vacancyId) {
    return;
  }

  const payload = await buildVacancyPostPayload(vacancy, coffeeShopsById);
  const deliveryMode = getVkVacancyDeliveryMode();
  const postReference = getVacancyVkPostReference(vacancy);

  if (postReference && postReference.deliveryMode === deliveryMode) {
    try {
      const updatedPost = await updateVkVacancyPost(postReference, payload);
      if (updatedPost) {
        await saveVacancyVkPostReference(vacancyId, updatedPost);
        return;
      }
    } catch (error) {
      logger.warn('vk_vacancy_update_post_failed', {
        vacancyId,
        postReference,
        error
      });
    }
  }

  try {
    const createdPost = await createVkVacancyPost(payload);
    if (!createdPost) {
      return;
    }

    await saveVacancyVkPostReference(vacancyId, createdPost);
  } catch (error) {
    logger.warn('vk_vacancy_create_post_failed', {
      vacancyId,
      error
    });
  }
};

const syncVacancyPublicPosts = async (
  vacancy: IVacancy,
  coffeeShopsById: Record<string, IdentityCoffeeShopSnapshot>
): Promise<void> => {
  await Promise.all([
    syncVacancyTelegramPost(vacancy, coffeeShopsById),
    syncVacancyVkPost(vacancy, coffeeShopsById)
  ]);
};

interface VacancyPublicAutoSyncHandle {
  stop: () => void;
}

let vacancyPublicAutoSyncTimer: NodeJS.Timeout | null = null;
let vacancyPublicAutoSyncInProgress = false;

const runVacancyPublicAutoSyncTick = async (): Promise<void> => {
  if (vacancyPublicAutoSyncInProgress) {
    return;
  }

  vacancyPublicAutoSyncInProgress = true;
  try {
    const openVacancies = await Vacancy.find({
      state: 'open',
      deletedAt: null
    });

    const updatedVacancies: IVacancy[] = [];
    for (const vacancy of openVacancies) {
      if (!isVacancyAutoCompleted(vacancy)) {
        continue;
      }

      const changed = applyVacancyStatus(vacancy);
      if (changed) {
        await vacancy.save();
        updatedVacancies.push(vacancy);
      }
    }

    if (updatedVacancies.length === 0) {
      return;
    }

    const coffeeShopsById = await resolveCoffeeShopSnapshots(updatedVacancies);
    await Promise.all(
      updatedVacancies.map(async (vacancy) => {
        await syncVacancyPublicPosts(vacancy, coffeeShopsById);
      })
    );

    logger.info('vacancy_public_autoclose_synced', {
      checked: openVacancies.length,
      updated: updatedVacancies.length
    });
  } catch (error) {
    logger.error('vacancy_public_autoclose_sync_failed', { error });
  } finally {
    vacancyPublicAutoSyncInProgress = false;
  }
};

export const startVacancyPublicSyncScheduler = (): VacancyPublicAutoSyncHandle => {
  if (vacancyPublicAutoSyncTimer) {
    return {
      stop: () => {
        if (vacancyPublicAutoSyncTimer) {
          clearInterval(vacancyPublicAutoSyncTimer);
          vacancyPublicAutoSyncTimer = null;
          logger.info('vacancy_public_autoclose_scheduler_stopped');
        }
      }
    };
  }

  const telegramEnabled = process.env.TELEGRAM_VACANCY_BOT_ENABLED === 'true';
  const vkEnabled = process.env.VK_VACANCY_POSTING_ENABLED === 'true';
  const enabled = telegramEnabled || vkEnabled;
  if (!enabled) {
    logger.info('vacancy_public_autoclose_scheduler_disabled');
    return { stop: () => undefined };
  }

  const intervalRaw = Number(process.env.VACANCY_PUBLIC_SYNC_INTERVAL_MS || process.env.VACANCY_TELEGRAM_AUTOCLOSE_INTERVAL_MS || 60000);
  const intervalMs = Number.isFinite(intervalRaw) && intervalRaw > 0 ? Math.floor(intervalRaw) : 60000;

  vacancyPublicAutoSyncTimer = setInterval(() => {
    void runVacancyPublicAutoSyncTick();
  }, intervalMs);

  void runVacancyPublicAutoSyncTick();
  logger.info('vacancy_public_autoclose_scheduler_started', { intervalMs, telegramEnabled, vkEnabled, vkDeliveryMode: getVkVacancyDeliveryMode() });

  return {
    stop: () => {
      if (vacancyPublicAutoSyncTimer) {
        clearInterval(vacancyPublicAutoSyncTimer);
        vacancyPublicAutoSyncTimer = null;
        logger.info('vacancy_public_autoclose_scheduler_stopped');
      }
    }
  };
};

export const startVacancyTelegramAutoSyncScheduler = startVacancyPublicSyncScheduler;

export const getVacancies = async (req: Request, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument;
    const {
      page = 1,
      limit = 20,
      coffeeShop,
      dateFrom,
      dateTo,
      state,
      roleNeeded,
      includeDeleted
    } = req.validatedQuery;

    const filter: any = {};
    const authCoffeeShopId = extractId(authUser.coffeeShop);

    if (isManagerLikeRole(authUser.role)) {
      if (!authCoffeeShopId) {
        return res.status(400).json({
          success: false,
          message: 'Кофейня пользователя не указана'
        });
      }
      filter.coffeeShop = new Types.ObjectId(authCoffeeShopId);
    } else if (authUser.role === 'admin' && coffeeShop) {
      filter.coffeeShop = new Types.ObjectId(coffeeShop);
    }

    if (roleNeeded) {
      filter.roleNeeded = roleNeeded;
    }

    if (state) {
      filter.state = state;
    } else if (!includeDeleted) {
      filter.state = { $ne: 'deleted' };
    }

    if (dateFrom || dateTo) {
      filter.date = {};
      if (dateFrom) {
        const startOfDay = new Date(dateFrom);
        startOfDay.setHours(0, 0, 0, 0);
        filter.date.$gte = startOfDay;
      }
      if (dateTo) {
        const endOfDay = new Date(dateTo);
        endOfDay.setHours(23, 59, 59, 999);
        filter.date.$lte = endOfDay;
      }
    }

    const pageNumber = parseInt(page as string);
    const limitNumber = parseInt(limit as string);
    const skip = (pageNumber - 1) * limitNumber;

    const vacancyDocs = await Vacancy.find(filter)
      .sort({ date: 1, startTime: 1 })
      .skip(skip)
      .limit(limitNumber);

    const coffeeShopsById = await resolveCoffeeShopSnapshots(vacancyDocs);

    const total = await Vacancy.countDocuments(filter);
    const totalPages = Math.ceil(total / limitNumber);

    res.json({
      success: true,
      data: {
        vacancies: vacancyDocs.map((doc) => serializeVacancy(doc, coffeeShopsById)),
        pagination: { page: pageNumber, limit: limitNumber, total, totalPages }
      }
    });
  } catch (error) {
    console.error('Get vacancies error:', error);
    res.status(500).json({ success: false, message: 'Ошибка при получении списка вакансий' });
  }
};

export const getVacancyById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const authUser = req.user as AuthUserDocument;

    const vacancy = await Vacancy.findById(id);
    if (!vacancy) {
      return res.status(404).json({ success: false, message: 'Вакансия не найдена' });
    }

    if (isManagerLikeRole(authUser.role) && !compareObjectIds(vacancy.coffeeShop, authUser.coffeeShop)) {
      return res.status(403).json({ success: false, message: 'Недостаточно прав для просмотра вакансии' });
    }

    const coffeeShopsById = await resolveCoffeeShopSnapshots([vacancy]);

    res.json({ success: true, data: { vacancy: serializeVacancy(vacancy, coffeeShopsById) } });
  } catch (error) {
    console.error('Get vacancy by id error:', error);
    res.status(500).json({ success: false, message: 'Ошибка при получении вакансии' });
  }
};

export const createVacancy = async (req: Request, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument;
    const { date, startTime, endTime, peopleNeeded, roleNeeded, contact, coffeeShop } =
      req.validatedBody;

    const requestedCoffeeShopId = typeof coffeeShop === 'string' ? coffeeShop : '';
    const authCoffeeShopId = extractId(authUser.coffeeShop);
    const vacancyCoffeeShopId =
      authUser.role === 'admin' ? requestedCoffeeShopId || authCoffeeShopId : authCoffeeShopId;

    if (!vacancyCoffeeShopId) {
      return res.status(400).json({
        success: false,
        message:
          authUser.role === 'admin'
            ? 'Для admin требуется указать coffeeShop в запросе'
            : 'Кофейня пользователя не указана'
      });
    }

    const coffeeShopSnapshot = await getIdentityCoffeeShopById(vacancyCoffeeShopId);
    if (!coffeeShopSnapshot) {
      return res.status(400).json({
        success: false,
        message: 'Указанная кофейня не найдена'
      });
    }

    try {
      validateScheduleCreationWindow({
        entityLabel: 'вакансию',
        date,
        startTime,
        endTime,
        coffeeShop: coffeeShopSnapshot
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Ошибка валидации вакансии';
      return res.status(400).json({ success: false, message });
    }

    await ensureFutureVacancyStart({
      coffeeShopId: vacancyCoffeeShopId,
      date,
      startTime,
      errorMessage: 'Нельзя создать вакансию на уже прошедшее время.'
    });

    const vacancy = new Vacancy({
      coffeeShop: new Types.ObjectId(vacancyCoffeeShopId),
      date,
      startTime,
      endTime,
      peopleNeeded,
      roleNeeded,
      contact,
      createdBy: authUser.userId,
      state: 'open',
      status: 'Открыта'
    });

    applyVacancyStatus(vacancy);
    await vacancy.save();

    const createdVacancy = await Vacancy.findById(vacancy._id);
    if (!createdVacancy) {
      return res.status(500).json({ success: false, message: 'Не удалось получить созданную вакансию' });
    }

    const coffeeShopsById = await resolveCoffeeShopSnapshots([createdVacancy]);
    await syncVacancyPublicPosts(createdVacancy, coffeeShopsById);

    res.status(201).json({
      success: true,
      data: { vacancy: serializeVacancy(createdVacancy, coffeeShopsById) }
    });
  } catch (error) {
    console.error('Create vacancy error:', error);
    const message = error instanceof Error ? error.message : 'Ошибка при создании вакансии';
    const statusCode = message.includes('не найдена')
      ? 404
      : message.includes('Недостаточно прав')
        ? 403
        : 400;
    res.status(statusCode).json({ success: false, message });
  }
};

export const deleteVacancy = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const authUser = req.user as AuthUserDocument;
    const reason = typeof req.validatedBody?.reason === 'string' ? req.validatedBody.reason.trim() : '';

    await withMongoTransaction(async (session) => {
      const vacancy = await Vacancy.findById(id).session(session);
      if (!vacancy) {
        throw new Error('Вакансия не найдена');
      }

      if (isManagerLikeRole(authUser.role) && !compareObjectIds(vacancy.coffeeShop, authUser.coffeeShop)) {
        throw new Error('Недостаточно прав для удаления вакансии');
      } else if (!isManagerLikeRole(authUser.role) && authUser.role !== 'admin') {
        throw new Error('Недостаточно прав для удаления вакансии');
      }

      if (vacancy.state === 'deleted') {
        throw new Error('Вакансия уже удалена');
      }

      if (vacancy.state === 'cancelled') {
        throw new Error('Вакансия уже отменена');
      }

      const activeAssignments = getActiveAssignments(vacancy);

      if (activeAssignments.length === 0) {
        vacancy.state = 'deleted';
        vacancy.status = 'Удалена';
        vacancy.cancellationReason = null;
        vacancy.deletedAt = new Date();
        vacancy.deletedBy = new Types.ObjectId(authUser.userId);
        await vacancy.save({ session });
        return;
      }

      if (!reason) {
        throw new Error('Причина отмены обязательна');
      }

      for (const assignment of activeAssignments) {
        assignment.removedAt = new Date();
        assignment.removedBy = new Types.ObjectId(authUser.userId);
        assignment.removedReason = `Отмена вакансии: ${reason}`;

        if (assignment.shift) {
          await Shift.findByIdAndDelete(assignment.shift).session(session);
        }
      }

      vacancy.state = 'cancelled';
      vacancy.status = 'Отменена';
      vacancy.cancellationReason = reason;
      vacancy.deletedAt = null;
      vacancy.deletedBy = null;
      await vacancy.save({ session });
    });

    const updatedVacancy = await Vacancy.findById(id);
    if (!updatedVacancy) {
      return res.status(404).json({ success: false, message: 'Вакансия не найдена' });
    }

    const coffeeShopsById = await resolveCoffeeShopSnapshots([updatedVacancy]);
    await syncVacancyPublicPosts(updatedVacancy, coffeeShopsById);

    res.json({
      success: true,
      data: { vacancy: serializeVacancy(updatedVacancy, coffeeShopsById) }
    });
  } catch (error) {
    console.error('Delete vacancy error:', error);
    const message = error instanceof Error ? error.message : 'Ошибка при удалении вакансии';
    const statusCode = message.includes('не найдена')
      ? 404
      : message.includes('Недостаточно прав')
        ? 403
        : 400;
    res.status(statusCode).json({ success: false, message });
  }
};

export const searchVacancyCandidates = async (req: Request, res: Response) => {
  try {
    const { query, role, coffeeShopId, limit = 15 } = req.validatedQuery;

    const users = await searchIdentityUsers({
      query,
      role,
      coffeeShopId,
      limit
    });

    res.json({
      success: true,
      data: {
        users
      }
    });
  } catch (error) {
    console.error('Search vacancy candidates error:', error);
    res.status(500).json({ success: false, message: 'Ошибка при поиске сотрудников' });
  }
};

export const assignVacancyCandidates = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const authUser = req.user as AuthUserDocument;
    const { candidates } = req.validatedBody as { candidates: Array<{ userId: string; contact: string }> };

    const candidateSnapshots = await Promise.all(
      candidates.map(async (candidate) => {
        const user = await getIdentityUserById(candidate.userId);
        return { user, contact: candidate.contact, userId: candidate.userId };
      })
    );

    for (const candidate of candidateSnapshots) {
      if (!candidate.user || !candidate.user.isActive) {
        return res.status(404).json({ success: false, message: 'Сотрудник не найден или не активен' });
      }
    }

    await withMongoTransaction(async (session) => {
      const vacancy = await Vacancy.findById(id).session(session);
      if (!vacancy) {
        throw new Error('Вакансия не найдена');
      }

      if (vacancy.state === 'deleted' || vacancy.state === 'cancelled') {
        throw new Error('Вакансия недоступна для изменений');
      }

      if (isVacancyAutoCompleted(vacancy)) {
        throw new Error('Смена по этой вакансии уже завершена');
      }

      const sharedCoffeeShopIds = new Set(
        await getIdentityCoffeeShopIdsBySharedEntrepreneur(extractId(vacancy.coffeeShop))
      );

      await ensureFutureVacancyStart({
        coffeeShopId: extractId(vacancy.coffeeShop),
        date: vacancy.date,
        startTime: vacancy.startTime,
        errorMessage: 'Нельзя назначать сотрудников на уже прошедшую вакансию.'
      });

      if (isManagerLikeRole(authUser.role) && !compareObjectIds(vacancy.coffeeShop, authUser.coffeeShop)) {
        throw new Error('Недостаточно прав для изменения вакансии');
      }

      const activeAssignments = getActiveAssignments(vacancy);
      const remainingSlots = vacancy.peopleNeeded - activeAssignments.length;

      if (remainingSlots <= 0) {
        throw new Error('Все места по вакансии уже заняты');
      }

      if (candidates.length > remainingSlots) {
        throw new Error(`Можно назначить не более ${remainingSlots} кандидатов`);
      }

      const alreadyAssignedIds = new Set(activeAssignments.map((assignment) => extractId(assignment.user)));

      for (const candidate of candidateSnapshots) {
        if (!candidate.user) {
          continue;
        }

        const userRole = candidate.user.role;
        if (vacancy.roleNeeded === 'barista' && !canUserHaveShiftType(userRole, 'barista')) {
          throw new Error('Кандидат не соответствует роли barista');
        }
        if (vacancy.roleNeeded === 'manager' && !canUserHaveShiftType(userRole, 'manager')) {
          throw new Error('Кандидат не соответствует роли manager');
        }

        const candidateCoffeeShopId = candidate.user.coffeeShopId ? String(candidate.user.coffeeShopId) : '';
        if (!candidateCoffeeShopId || !sharedCoffeeShopIds.has(candidateCoffeeShopId)) {
          throw new Error('Кандидат должен работать в кофейнях того же ИП');
        }

        const shiftType = normalizeShiftType(vacancy.roleNeeded);

        if (alreadyAssignedIds.has(candidate.user.id)) {
          throw new Error('Кандидат уже назначен на эту вакансию');
        }

        await ensureNoShiftOverlap({
          userId: candidate.user.id,
          coffeeShopId: extractId(vacancy.coffeeShop),
          date: vacancy.date,
          startTime: vacancy.startTime,
          endTime: vacancy.endTime,
          errorMessage: 'У сотрудника уже есть смена, пересекающаяся по времени.',
          session
        });

        const shift = new Shift({
          user: candidate.user.id,
          coffeeShop: vacancy.coffeeShop,
          date: vacancy.date,
          type: shiftType,
          startTime: vacancy.startTime,
          endTime: vacancy.endTime,
          hourlyRate: candidate.user.hourlyRate,
          durationHours: calculateDurationHours(vacancy.startTime, vacancy.endTime),
          createdBy: authUser.userId,
          comment: 'Подработка по вакансии'
        });

        await shift.save({ session });

        vacancy.assignments.push({
          user: new Types.ObjectId(candidate.user.id),
          userSnapshot: {
            fullName: composePersonFullName(
              candidate.user.lastName,
              candidate.user.firstName,
              candidate.user.patronymic,
              candidate.user.fullName
            ),
            role: candidate.user.role,
            coffeeShopId: candidate.user.coffeeShopId
          },
          homeCoffeeShop: candidate.user.coffeeShopId ? new Types.ObjectId(candidate.user.coffeeShopId) : null,
          assignedBy: new Types.ObjectId(authUser.userId),
          assignedAt: new Date(),
          contact: candidate.contact,
          shift: shift._id
        });

        alreadyAssignedIds.add(candidate.user.id);
      }

      applyVacancyStatus(vacancy);
      await vacancy.save({ session });
    });

    const updatedVacancy = await Vacancy.findById(id);
    if (!updatedVacancy) {
      return res.status(404).json({ success: false, message: 'Вакансия не найдена' });
    }

    const coffeeShopsById = await resolveCoffeeShopSnapshots([updatedVacancy]);
    await syncVacancyPublicPosts(updatedVacancy, coffeeShopsById);

    res.json({ success: true, data: { vacancy: serializeVacancy(updatedVacancy, coffeeShopsById) } });
  } catch (error) {
    console.error('Assign vacancy candidates error:', error);
    const message = error instanceof Error ? error.message : 'Ошибка при назначении кандидатов';
    const statusCode = message.includes('не найдена') ? 404 : 400;
    res.status(statusCode).json({ success: false, message });
  }
};

export const removeVacancyAssignment = async (req: Request, res: Response) => {
  try {
    const { id, assignmentId } = req.params;
    const authUser = req.user as AuthUserDocument;

    await withMongoTransaction(async (session) => {
      const vacancy = await Vacancy.findById(id).session(session);
      if (!vacancy) {
        throw new Error('Вакансия не найдена');
      }

      if (vacancy.state === 'deleted' || vacancy.state === 'cancelled') {
        throw new Error('Вакансия недоступна для изменений');
      }

      if (isManagerLikeRole(authUser.role) && !compareObjectIds(vacancy.coffeeShop, authUser.coffeeShop)) {
        throw new Error('Недостаточно прав для изменения вакансии');
      }

      const assignment = vacancy.assignments.find(
        (entry) => extractId((entry as any)._id) === assignmentId
      ) as IVacancyAssignment | undefined;
      if (!assignment) {
        throw new Error('Кандидат не найден');
      }

      if (assignment.removedAt) {
        throw new Error('Кандидат уже удален');
      }

      assignment.removedAt = new Date();
      assignment.removedBy = new Types.ObjectId(authUser.userId);

      if (assignment.shift) {
        await Shift.findByIdAndDelete(assignment.shift).session(session);
      }

      applyVacancyStatus(vacancy);
      await vacancy.save({ session });
    });

    const updatedVacancy = await Vacancy.findById(id);
    if (!updatedVacancy) {
      return res.status(404).json({ success: false, message: 'Вакансия не найдена' });
    }

    const coffeeShopsById = await resolveCoffeeShopSnapshots([updatedVacancy]);
    await syncVacancyPublicPosts(updatedVacancy, coffeeShopsById);

    res.json({ success: true, data: { vacancy: serializeVacancy(updatedVacancy, coffeeShopsById) } });
  } catch (error) {
    console.error('Remove vacancy assignment error:', error);
    const message = error instanceof Error ? error.message : 'Ошибка при удалении кандидата';
    const statusCode = message.includes('не найдена') || message.includes('не найден') ? 404 : 400;
    res.status(statusCode).json({ success: false, message });
  }
};

export const getMoonlighting = async (req: Request, res: Response) => {
  try {
    const authUser = req.user as AuthUserDocument;
    const { page = 1, limit = 50, coffeeShop, dateFrom, dateTo } = req.validatedQuery;

    let homeCoffeeShopId = '';
    if (isManagerLikeRole(authUser.role)) {
      homeCoffeeShopId = extractId(authUser.coffeeShop);
    } else if (authUser.role === 'admin' && coffeeShop) {
      homeCoffeeShopId = coffeeShop;
    }

    if (!homeCoffeeShopId) {
      return res.status(400).json({ success: false, message: 'Кофейня не указана' });
    }

    const filter: any = {
      state: { $ne: 'deleted' },
      assignments: {
        $elemMatch: {
          homeCoffeeShop: new Types.ObjectId(homeCoffeeShopId),
          removedAt: null
        }
      }
    };

    if (dateFrom || dateTo) {
      filter.date = {};
      if (dateFrom) {
        const startOfDay = new Date(dateFrom);
        startOfDay.setHours(0, 0, 0, 0);
        filter.date.$gte = startOfDay;
      }
      if (dateTo) {
        const endOfDay = new Date(dateTo);
        endOfDay.setHours(23, 59, 59, 999);
        filter.date.$lte = endOfDay;
      }
    }

    const vacancyDocs = await Vacancy.find(filter);
    const coffeeShopsById = await resolveCoffeeShopSnapshots(vacancyDocs);

    const items = vacancyDocs.flatMap((vacancy) => {
      const coffeeShopId = extractId(vacancy.coffeeShop);
      const coffeeShopSnapshot = coffeeShopId ? coffeeShopsById[coffeeShopId] : null;
      const coffeeShopName = coffeeShopSnapshot?.name;
      const coffeeShopAddress = coffeeShopSnapshot?.address;

      return vacancy.assignments
        .filter(
          (assignment) =>
            !assignment.removedAt && compareObjectIds(assignment.homeCoffeeShop, homeCoffeeShopId)
        )
        .map((assignment) => ({
          vacancyId: extractId(vacancy._id),
          coffeeShop: coffeeShopId
            ? { id: coffeeShopId, _id: coffeeShopId, name: coffeeShopName, address: coffeeShopAddress }
            : vacancy.coffeeShop,
          date: vacancy.date,
          startTime: vacancy.startTime,
          endTime: vacancy.endTime,
          assignedAt: assignment.assignedAt,
          contact: assignment.contact || null,
          shiftId: assignment.shift ? extractId(assignment.shift) : null,
          user: {
            id: extractId(assignment.user),
            _id: extractId(assignment.user),
            fullName: assignment.userSnapshot?.fullName,
            role: assignment.userSnapshot?.role || null,
            coffeeShop: assignment.userSnapshot?.coffeeShopId
              ? {
                  id: assignment.userSnapshot.coffeeShopId,
                  _id: assignment.userSnapshot.coffeeShopId,
                  name: coffeeShopsById[assignment.userSnapshot.coffeeShopId]?.name ?? null
                }
              : null
          }
        }));
    });

    const pageNumber = parseInt(page as string);
    const limitNumber = parseInt(limit as string);
    const total = items.length;
    const totalPages = Math.ceil(total / limitNumber);
    const startIndex = (pageNumber - 1) * limitNumber;
    const paginatedItems = items.slice(startIndex, startIndex + limitNumber);

    res.json({
      success: true,
      data: {
        items: paginatedItems,
        pagination: { page: pageNumber, limit: limitNumber, total, totalPages }
      }
    });
  } catch (error) {
    console.error('Get moonlighting error:', error);
    res.status(500).json({ success: false, message: 'Ошибка при получении подработок' });
  }
};
