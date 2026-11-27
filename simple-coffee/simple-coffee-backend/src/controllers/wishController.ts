import { Request, Response } from 'express';
import { Wish, IWish } from '../models/Wish';
import { Shift } from '../models/Shift'; // Импортируем Shift для создания смен
import { AuthUserDocument } from '../types';
import { emitWishDeleted, emitWishUpdate, emitShiftUpdate } from '../utils/socketEmitter';
import { Types } from 'mongoose';
import {
    getIdentityCoffeeShopById,
    getIdentityUserById,
    getIdentityUsersByIds,
    IdentityUserSnapshot
} from '../services/identityService';
import { withMongoTransaction } from '../infrastructure/transaction';
import { composePersonFullName } from '../utils/personName';
import { isManagerLikeRole } from '../utils/roles';
import { isScheduledStartInPast, resolveScheduleTimezone } from '../utils/scheduledDateTime';
import { ensureNoShiftOverlap } from '../utils/shiftOverlap';
import { getShiftTypeFilterValues, normalizeShiftType } from '../utils/shiftType';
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

const mapIdentityUser = (user?: IdentityUserSnapshot): Record<string, unknown> | null => {
    if (!user) {
        return null;
    }

    return {
        id: user.id,
        _id: user.id,
        fullName: composePersonFullName(
            user.lastName,
            user.firstName,
            user.patronymic,
            user.fullName
        ),
        email: user.email,
        role: user.role,
        hourlyRate: user.hourlyRate,
        coffeeShop: user.coffeeShopId
    };
};

const serializeWish = (
    wishDoc: any,
    usersById: Record<string, IdentityUserSnapshot>
): Record<string, unknown> => {
    const wish = wishDoc.toObject ? wishDoc.toObject({ virtuals: true }) : { ...wishDoc };
    const userId = extractId(wish.user);
    const swapWithUserId = extractId(wish.swapWithUser);
    const coffeeShopId = extractId(wish.coffeeShop);

    const serializedWish: Record<string, unknown> = {
        ...wish,
        coffeeShop: coffeeShopId
            ? {
                  id: coffeeShopId,
                  _id: coffeeShopId,
                  name: typeof wish.coffeeShop === 'object' ? wish.coffeeShop?.name : undefined
              }
            : wish.coffeeShop
    };

    if (userId) {
        serializedWish.user = mapIdentityUser(usersById[userId]) || { id: userId, _id: userId };
    }

    if (wish.swapWithUser) {
        serializedWish.swapWithUser =
            mapIdentityUser(usersById[swapWithUserId]) || { id: swapWithUserId, _id: swapWithUserId };
    }

    return serializedWish;
};

const serializeShift = (
    shiftDoc: any,
    usersById: Record<string, IdentityUserSnapshot>
): Record<string, unknown> => {
    const shift = shiftDoc.toObject ? shiftDoc.toObject({ virtuals: true }) : { ...shiftDoc };
    const userId = extractId(shift.user);
    const createdById = extractId(shift.createdBy);
    const coffeeShopId = extractId(shift.coffeeShop);

    const normalizedShiftType = normalizeShiftType(shift.type);

    const serializedShift: Record<string, unknown> = {
        ...shift,
        type: 'work',
        shiftType: normalizedShiftType,
        coffeeShop: coffeeShopId
            ? {
                  id: coffeeShopId,
                  _id: coffeeShopId,
                  name: typeof shift.coffeeShop === 'object' ? shift.coffeeShop?.name : undefined
              }
            : shift.coffeeShop
    };

    if (userId) {
        serializedShift.user = mapIdentityUser(usersById[userId]) || { id: userId, _id: userId };
    }

    if (createdById) {
        serializedShift.createdBy = mapIdentityUser(usersById[createdById]) || { id: createdById, _id: createdById };
    }

    return serializedShift;
};

export const compareObjectIds = (a: any, b: any): boolean => {
    if (!a || !b) return false;
    const idA = extractId(a);
    const idB = extractId(b);

    return idA !== '' && idB !== '' && idA === idB;
};

const ensureFutureWishStart = async (params: {
    coffeeShopId?: string;
    date: Date;
    startTime: string;
    errorMessage: string;
}): Promise<void> => {
    const coffeeShop = params.coffeeShopId ? await getIdentityCoffeeShopById(params.coffeeShopId) : null;
    const timezone = resolveScheduleTimezone(coffeeShop?.timezone);

    if (isScheduledStartInPast({
        date: params.date,
        timeValue: params.startTime,
        timeZone: timezone
    })) {
        throw new Error(params.errorMessage);
    }
};
// --- CRUD операции ---

// GET /api/wishes
export const getWishes = async (req: Request, res: Response) => {
    try {
        const {
            page = 1,
            limit = 20,
            coffeeShop: filterCoffeeShop,
            user: filterUser,
            dateFrom,
            dateTo,
            type,
            status // Добавлен фильтр по статусу
        } = req.validatedQuery;

        const pageNumber = parseInt(page as string);
        const limitNumber = parseInt(limit as string);
        const skip = (pageNumber - 1) * limitNumber;

        const filter: any = {};

        if (req.user?.role === 'barista') {
            filter.user = req.user.userId;
        } else if (isManagerLikeRole(req.user?.role)) {
            filter.coffeeShop = req.user.coffeeShop;
        }

        if (req.user?.role !== 'barista') {
            if (filterCoffeeShop) filter.coffeeShop = filterCoffeeShop;
            if (filterUser) filter.user = filterUser;
        }

        if (type) filter.type = type;
        if (status) filter.status = status;

        if (dateFrom || dateTo) {
            filter.date = {};
            if (dateFrom) filter.date.$gte = new Date(dateFrom);
            if (dateTo) filter.date.$lte = new Date(dateTo);
        }

        const wishDocs = await Wish.find(filter)
            .sort({ date: 1, createdAt: -1 })
            .skip(skip)
            .limit(limitNumber);

        const userIds = wishDocs.flatMap((wish) => [
            extractId((wish as any).user),
            extractId((wish as any).swapWithUser)
        ]);
        const usersById = await getIdentityUsersByIds(userIds);
        const wishes = wishDocs.map((wish) => serializeWish(wish, usersById));

        const total = await Wish.countDocuments(filter);
        const totalPages = Math.ceil(total / limitNumber);

        res.json({
            success: true,
            data: {
                wishes,
                pagination: { page: pageNumber, limit: limitNumber, total, totalPages }
            }
        });

    } catch (error) {
        console.error('Get wishes error:', error);
        res.status(500).json({ success: false, message: 'Ошибка при получении списка пожеланий' });
    }
};

// GET /api/wishes/:id
export const getWishById = async (req: Request, res: Response) => {
    // Без изменений, логика стандартная
    try {
        const { id } = req.params;
        const wish = await Wish.findById(id);

        if (!wish) {
            return res.status(404).json({ success: false, message: 'Пожелание не найдено' });
        }

        if (req.user?.role === 'barista' && wish.user.toString() !== req.user.userId) {
            return res.status(403).json({ success: false, message: 'Нет прав' });
        }

        if (isManagerLikeRole(req.user?.role) &&  (!compareObjectIds(wish.coffeeShop, req.user.coffeeShop))) {
             return res.status(403).json({ success: false, message: 'Нет прав' });
        }

        const usersById = await getIdentityUsersByIds([
            extractId((wish as any).user),
            extractId((wish as any).swapWithUser)
        ]);

        res.json({ success: true, data: { wish: serializeWish(wish, usersById) } });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Ошибка' });
    }
};

// POST /api/wishes
export const createWish = async (req: Request, res: Response) => {
    try {
        const wishData = req.validatedBody;
        const authUser = req.user!;

        if (authUser.role !== 'barista') {
             return res.status(403).json({ success: false, message: 'Только бариста может создавать пожелания' });
        }

        const coffeeShopId = extractId(authUser.coffeeShop);
        const coffeeShop = await getIdentityCoffeeShopById(coffeeShopId);
        if (!coffeeShop) {
            return res.status(400).json({ success: false, message: 'Кофейня пользователя не найдена.' });
        }

        try {
            validateScheduleCreationWindow({
                entityLabel: 'пожелание',
                date: wishData.date,
                startTime: wishData.startTime,
                endTime: wishData.endTime,
                coffeeShop
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Ошибка валидации пожелания';
            return res.status(400).json({ success: false, message });
        }

        await ensureFutureWishStart({
            coffeeShopId,
            date: wishData.date,
            startTime: wishData.startTime,
            errorMessage: 'Нельзя создать пожелание на уже прошедшее время.'
        });

        // Проверка для обмена сменами
        if (wishData.type === 'swap') {
            if (!wishData.shiftId) {
                return res.status(400).json({ success: false, message: 'Для замены нужно выбрать конкретную смену (shiftId).' });
            }

            const sourceShift = await Shift.findById(String(wishData.shiftId));
            if (!sourceShift) {
                return res.status(400).json({ success: false, message: 'Выбранная смена не найдена.' });
            }

            if (!compareObjectIds(sourceShift.user, authUser.userId)) {
                return res.status(403).json({ success: false, message: 'Можно запрашивать замену только для своей смены.' });
            }

            if (!compareObjectIds(sourceShift.coffeeShop, authUser.coffeeShop)) {
                return res.status(400).json({ success: false, message: 'Смена должна быть в вашей кофейне.' });
            }

            const shiftDate = new Date(sourceShift.date);
            const wishDateIso = new Date(wishData.date).toISOString().split('T')[0];
            const shiftDateIso = shiftDate.toISOString().split('T')[0];
            if (wishDateIso !== shiftDateIso) {
                return res.status(400).json({ success: false, message: 'Дата запроса должна совпадать с датой выбранной смены.' });
            }

            const sourceStart = sourceShift.startTime as string;
            const sourceEnd = sourceShift.endTime as string;
            const toMinutes = (timeValue: string): number => {
                const [hours, minutes] = String(timeValue || '').split(':').map(Number);
                return hours * 60 + minutes;
            };
            const startMinutes = toMinutes(wishData.startTime);
            const endMinutes = toMinutes(wishData.endTime);
            const sourceStartMinutes = toMinutes(sourceStart);
            const sourceEndMinutes = toMinutes(sourceEnd);

            if (startMinutes >= endMinutes) {
                return res.status(400).json({ success: false, message: 'Начало замены должно быть раньше окончания.' });
            }

            if (startMinutes < sourceStartMinutes || endMinutes > sourceEndMinutes) {
                return res.status(400).json({
                    success: false,
                    message: `Время замены должно быть в рамках смены ${sourceStart} - ${sourceEnd}.`
                });
            }

            const targetSwapUserId = wishData.swapWithUser;
            if (targetSwapUserId) {
                const targetUser = await getIdentityUserById(String(targetSwapUserId));

                // ИСПРАВЛЕНО: Используем compareObjectIds для сравнения кофейни бариста
                if (!targetUser || !compareObjectIds(targetUser.coffeeShopId, authUser.coffeeShop)) {
                    return res.status(400).json({ success: false, message: 'Бариста для обмена должен быть из этой же кофейни.' });
                }
            }

            wishData.swapWithUser = targetSwapUserId;
        }

        const newWish = new Wish({
            ...wishData,
            user: authUser.userId,
            coffeeShop: authUser.coffeeShop,
            status: 'pending'
        });
        await newWish.save();

        const createdWishDoc = await Wish.findById(newWish._id);
        if (!createdWishDoc) {
            throw new Error('Не удалось получить созданную заявку');
        }

        const createdUsersById = await getIdentityUsersByIds([
            extractId((createdWishDoc as any).user),
            extractId((createdWishDoc as any).swapWithUser)
        ]);
        const createdWish = serializeWish(createdWishDoc, createdUsersById);

        emitWishUpdate(extractId((createdWishDoc as any).coffeeShop), 'created', createdWish);

        res.status(201).json({
            success: true,
            message: 'Запрос отправлен',
            data: { wish: createdWish }
        });

    } catch (error) {
        console.error('Create wish error:', error);
        if ((error as any)?.code === 11000) {
            return res.status(409).json({
                success: false,
                message: 'Пожелание с таким типом и датой уже существует'
            });
        }

        res.status(400).json({ success: false, message: (error instanceof Error) ? error.message : 'Ошибка' });
    }
};

// PUT /api/wishes/:id/status (Одобрение/Отклонение менеджером)
export const updateWishStatus = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { status } = req.body; // 'approved' | 'rejected'
        const authUser = req.user!;

        if (authUser.role === 'barista') {
            return res.status(403).json({ success: false, message: 'Бариста не может менять статус заявки.' });
        }

        const makeHttpError = (statusCode: number, message: string): Error & { statusCode: number } => {
            const error = new Error(message) as Error & { statusCode: number };
            error.statusCode = statusCode;
            return error;
        };

        const shiftEvents: Array<{
            action: 'created' | 'updated' | 'deleted';
            shiftId: string;
            coffeeShopId: string;
            userId: string;
        }> = [];

        let updatedWishId = '';

        await withMongoTransaction(async (session) => {
            const wish = await Wish.findById(id).session(session);

            if (!wish) {
                throw makeHttpError(404, 'Заявка не найдена');
            }

            if (isManagerLikeRole(authUser.role) && !compareObjectIds(wish.coffeeShop, authUser.coffeeShop)) {
                throw makeHttpError(403, 'Нет прав доступа к этой заявке');
            }

            if (wish.status !== 'pending') {
                throw makeHttpError(400, 'Заявка уже обработана.');
            }

            if (status === 'approved') {
                if (wish.startTime) {
                    await ensureFutureWishStart({
                        coffeeShopId: extractId(wish.coffeeShop),
                        date: wish.date,
                        startTime: wish.startTime,
                        errorMessage: 'Нельзя одобрить пожелание на уже прошедшее время.'
                    });
                }

                if (wish.type === 'work') {
                    await ensureNoShiftOverlap({
                        userId: extractId(wish.user),
                        coffeeShopId: extractId(wish.coffeeShop),
                        date: wish.date,
                        startTime: wish.startTime as string,
                        endTime: wish.endTime as string,
                        errorMessage: 'У сотрудника уже есть смена, пересекающаяся по времени.',
                        session
                    });

                    const newShift = new Shift({
                        user: wish.user,
                        coffeeShop: wish.coffeeShop,
                        date: wish.date,
                        type: 'barista',
                        startTime: wish.startTime,
                        endTime: wish.endTime,
                        createdBy: authUser.userId,
                        hourlyRate: 0,
                        comment: wish.comment
                    });

                    const userSnapshot = await getIdentityUserById(wish.user.toString());
                    if (userSnapshot) {
                        newShift.hourlyRate = userSnapshot.hourlyRate;
                    }

                    await newShift.save({ session });

                    shiftEvents.push({
                        action: 'created',
                        shiftId: extractId(newShift._id),
                        coffeeShopId: extractId(wish.coffeeShop),
                        userId: extractId(newShift.user)
                    });
                } else if (wish.type === 'swap') {
                    const shiftQuery: Record<string, unknown> = wish.shiftId
                        ? { _id: wish.shiftId, user: wish.user }
                        : {
                              user: wish.user,
                              date: wish.date,
                              type: { $in: getShiftTypeFilterValues('barista') }
                          };
                    const initiatorShift = await Shift.findOne(shiftQuery).session(session);

                    if (!initiatorShift) {
                        throw makeHttpError(400, 'Нет смены для обмена на эту дату.');
                    }

                    if (wish.startTime && wish.endTime) {
                        const toMinutes = (timeValue: string): number => {
                            const [hours, minutes] = String(timeValue || '').split(':').map(Number);
                            return hours * 60 + minutes;
                        };

                        const wishStartMinutes = toMinutes(wish.startTime);
                        const wishEndMinutes = toMinutes(wish.endTime);
                        const shiftStartMinutes = toMinutes(initiatorShift.startTime as string);
                        const shiftEndMinutes = toMinutes(initiatorShift.endTime as string);

                        if (
                            wishStartMinutes < shiftStartMinutes ||
                            wishEndMinutes > shiftEndMinutes ||
                            wishStartMinutes >= wishEndMinutes
                        ) {
                            throw makeHttpError(400, 'Время замены должно быть внутри выбранной смены.');
                        }
                    }

                    if (!wish.swapWithUser) {
                        throw makeHttpError(400, 'Для одобрения замены нужно указать barista для замены.');
                    }

                    await ensureNoShiftOverlap({
                        shiftIdToExclude: extractId(initiatorShift._id),
                        userId: extractId(wish.swapWithUser),
                        coffeeShopId: extractId(wish.coffeeShop),
                        date: initiatorShift.date,
                        startTime: initiatorShift.startTime as string,
                        endTime: initiatorShift.endTime as string,
                        errorMessage: 'У сотрудника уже есть смена, пересекающаяся по времени.',
                        session
                    });

                    initiatorShift.user = wish.swapWithUser;

                    const targetUserDoc = await getIdentityUserById(wish.swapWithUser.toString());
                    if (targetUserDoc) {
                        initiatorShift.hourlyRate = targetUserDoc.hourlyRate;
                    }

                    await initiatorShift.save({ session });

                    shiftEvents.push({
                        action: 'updated',
                        shiftId: extractId(initiatorShift._id),
                        coffeeShopId: extractId(wish.coffeeShop),
                        userId: extractId(initiatorShift.user)
                    });
                } else {
                    throw makeHttpError(400, 'Поддерживаются только пожелания типов work и swap.');
                }
            }

            wish.status = status;
            await wish.save({ session });
            updatedWishId = extractId(wish._id);
        });

        for (const event of shiftEvents) {
            if (event.action === 'deleted') {
                emitShiftUpdate(event.coffeeShopId, event.userId, 'deleted', { id: event.shiftId });
                continue;
            }

            const shiftDoc = await Shift.findById(event.shiftId);
            if (!shiftDoc) {
                continue;
            }

            const usersById = await getIdentityUsersByIds([
                extractId((shiftDoc as any).user),
                extractId((shiftDoc as any).createdBy)
            ]);
            const shiftPayload = serializeShift(shiftDoc, usersById);

            emitShiftUpdate(event.coffeeShopId, event.userId, event.action, shiftPayload);
        }

        const updatedWishDoc = await Wish.findById(updatedWishId);
        if (!updatedWishDoc) {
            throw new Error('Не удалось получить обновленную заявку');
        }

        const updatedUsersById = await getIdentityUsersByIds([
            extractId((updatedWishDoc as any).user),
            extractId((updatedWishDoc as any).swapWithUser)
        ]);
        const updatedWish = serializeWish(updatedWishDoc, updatedUsersById);

        emitWishUpdate(extractId((updatedWishDoc as any).coffeeShop), 'updated', updatedWish);

        return res.json({
            success: true,
            message: `Заявка ${status === 'approved' ? 'одобрена' : 'отклонена'}`,
            data: { wish: updatedWish }
        });

    } catch (error) {
        console.error('Update wish status error:', error);
        const statusCode = (error as any)?.statusCode;
        if (statusCode) {
            return res.status(statusCode).json({
                success: false,
                message: (error as Error).message
            });
        }

        return res.status(500).json({ success: false, message: 'Ошибка при обновлении статуса' });
    }
};

// PUT /api/wishes/:id (Редактирование самой заявки баристой)
export const updateWish = async (req: Request, res: Response) => {
    // Разрешаем редактировать только если статус pending
    try {
        const { id } = req.params;
        const updateData = req.validatedBody;
        const authUser = req.user!;

        const existingWish = await Wish.findById(id);
        if (!existingWish) return res.status(404).json({ success: false, message: 'Не найдено' });

        if (existingWish.user.toString() !== authUser.userId) {
             return res.status(403).json({ success: false, message: 'Нет прав' });
        }

        if (existingWish.status !== 'pending') {
            return res.status(400).json({ success: false, message: 'Нельзя изменить уже обработанную заявку' });
        }

        const targetDate = updateData.date || existingWish.date;
        const targetStartTime = updateData.startTime || existingWish.startTime;
        if (targetStartTime) {
            await ensureFutureWishStart({
                coffeeShopId: extractId(existingWish.coffeeShop),
                date: targetDate,
                startTime: targetStartTime,
                errorMessage: 'Нельзя перенести пожелание на уже прошедшее время.'
            });
        }

        const updatedWishDoc = await Wish.findByIdAndUpdate(
            id,
            updateData,
            { new: true, runValidators: true }
        );

        if (!updatedWishDoc) {
            return res.status(404).json({ success: false, message: 'Не найдено' });
        }

        const updatedUsersById = await getIdentityUsersByIds([
            extractId((updatedWishDoc as any).user),
            extractId((updatedWishDoc as any).swapWithUser)
        ]);
        const updatedWish = serializeWish(updatedWishDoc, updatedUsersById);

        emitWishUpdate(extractId((updatedWishDoc as any).coffeeShop), 'updated', updatedWish);

        res.json({ success: true, data: { wish: updatedWish } });

    } catch (error) {
        res.status(400).json({ success: false, message: 'Ошибка обновления' });
    }
};

// DELETE /api/wishes/:id
export const deleteWish = async (req: Request, res: Response) => {
     try {
        const { id } = req.params;
        const authUser = req.user!;

        const existingWish = await Wish.findById(id);
        if (!existingWish) return res.status(404).json({ success: false, message: 'Не найдено' });

        // Бариста может удалять свои, Менеджер может удалять любые в своей кофейне
        const isOwner = existingWish.user.toString() === authUser.userId;
        const isManager = isManagerLikeRole(authUser.role) && compareObjectIds(existingWish.coffeeShop, authUser.coffeeShop);
        const isAdmin = authUser.role === 'admin';

        if (!isOwner && !isManager && !isAdmin) {
             return res.status(403).json({ success: false, message: 'Нет прав' });
        }

        await Wish.findByIdAndDelete(id);

        emitWishDeleted(existingWish.coffeeShop.toString(), {
            id: String(id),
            message: 'Заявка удалена.'
        });

        res.json({ success: true, message: 'Удалено' });

    } catch (error) {
        res.status(500).json({ success: false, message: 'Ошибка удаления' });
    }
};
