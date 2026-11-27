import { Request, Response } from 'express';
import { Shift } from '../models/Shift';
import { Types } from 'mongoose';
import { emitShiftDeleted, emitShiftUpdate } from '../utils/socketEmitter';
import {
    getIdentityCoffeeShopById,
    getIdentityUserById,
    getIdentityUsersByIds,
    IdentityUserSnapshot
} from '../services/identityService';
import { composePersonFullName } from '../utils/personName';
import { isManagerLikeRole } from '../utils/roles';
import {
    buildScheduledTimeRange,
    doesTimeRangeOverlap,
    isScheduledStartInPast,
    resolveScheduleTimezone
} from '../utils/scheduledDateTime';
import {
    canUserHaveShiftType,
    getShiftTypeFilterValues,
    normalizeShiftType
} from '../utils/shiftType';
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

// Вспомогательная функция для расчета durationHours
const calculateDurationHours = (startTime: string, endTime: string): number => {
    const [startH, startM] = startTime.split(':').map(Number);
    const [endH, endM] = endTime.split(':').map(Number);

    let startMinutes = (startH * 60) + startM;
    let endMinutes = (endH * 60) + endM;

    if (endMinutes < startMinutes) {
        endMinutes += 24 * 60; // Смены через полночь
    }

    const durationInMinutes = endMinutes - startMinutes;
    return parseFloat((durationInMinutes / 60).toFixed(2));
};

const ensureFutureShiftStart = async (params: {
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

const getOverlapSearchWindow = (date: Date | string): { $gte: Date; $lte: Date } => {
    const lowerBound = new Date(date);
    lowerBound.setUTCHours(0, 0, 0, 0);
    lowerBound.setUTCDate(lowerBound.getUTCDate() - 1);

    const upperBound = new Date(date);
    upperBound.setUTCHours(23, 59, 59, 999);
    upperBound.setUTCDate(upperBound.getUTCDate() + 1);

    return {
        $gte: lowerBound,
        $lte: upperBound
    };
};

const ensureNoShiftOverlap = async (params: {
    shiftIdToExclude?: string;
    userId: string;
    coffeeShopId: string;
    date: Date | string;
    startTime: string;
    endTime: string;
    errorMessage: string;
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

    const candidateShifts = await Shift.find(overlapFilter).select('date startTime endTime coffeeShop');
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

// GET /api/shifts (Фильтрация и пагинация)
export const getShifts = async (req: Request, res: Response) => {
    try {
        const {
            page = 1,
            limit = 50, // Увеличил лимит по умолчанию для отображения недели
            coffeeShop: filterCoffeeShop,
            user: filterUser,
            dateFrom,
            dateTo,
            type
        } = req.validatedQuery;

        const pageNumber = parseInt(page as string);
        const limitNumber = parseInt(limit as string);
        const skip = (pageNumber - 1) * limitNumber;

        const filter: any = {};
        const authUser = req.user!;

        // 1. Логика доступа к кофейне
        if (authUser.role === 'barista') {
            // Бариста может видеть свои смены в любой кофейне, но чужие — только в своей
            if (filterUser && extractId(filterUser) !== extractId(authUser.userId)) {
                return res.status(403).json({
                    success: false,
                    message: 'Бариста может запрашивать только свои смены'
                });
            }

            if (!filterUser) {
                filter.coffeeShop = authUser.coffeeShop;
            }
        } else if (isManagerLikeRole(authUser.role)) {
            // Менеджер/управляющий видят смены только своей кофейни
            filter.coffeeShop = authUser.coffeeShop;
        } else if (authUser.role === 'admin' && filterCoffeeShop) {
            // Админ может фильтровать по кофейне
            filter.coffeeShop = filterCoffeeShop;
        }

        // 2. Фильтрация по конкретному юзеру (опционально)
        if (filterUser) {
            filter.user = filterUser;
        }

        if (type) {
            const typeValues = getShiftTypeFilterValues(type);
            filter.type = { $in: typeValues };
        }

        // 3. Фильтрация по дате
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

        const shiftDocs = await Shift.find(filter)
            .sort({ date: 1, startTime: 1 })
            .skip(skip)
            .limit(limitNumber);

        const userIds = shiftDocs.flatMap((shift) => [
            extractId((shift as any).user),
            extractId((shift as any).createdBy)
        ]);

        const usersById = await getIdentityUsersByIds(userIds);
        const shifts = shiftDocs.map((shift) => serializeShift(shift, usersById));

        const total = await Shift.countDocuments(filter);
        const totalPages = Math.ceil(total / limitNumber);

        res.json({
            success: true,
            data: {
                shifts,
                pagination: { page: pageNumber, limit: limitNumber, total, totalPages }
            }
        });

    } catch (error) {
        console.error('Get shifts error:', error);
        res.status(500).json({ success: false, message: 'Ошибка при получении списка смен' });
    }
};

// GET /api/shifts/:id
export const getShiftById = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        const shift = await Shift.findById(id);

        if (!shift) {
            return res.status(404).json({ success: false, message: 'Смена не найдена' });
        }

        // Проверка прав доступа
        if (req.user?.role === 'barista') {
            if (!compareObjectIds(shift.user, req.user!.userId)) {
                return res.status(403).json({ success: false, message: 'Недостаточно прав для просмотра этой смены' });
            }
        } else if (req.user?.role !== 'admin') {
            if (!compareObjectIds(shift.coffeeShop, req.user!.coffeeShop)) {
                return res.status(403).json({ success: false, message: 'Недостаточно прав для просмотра этой смены' });
            }
        }

        const usersById = await getIdentityUsersByIds([
            extractId((shift as any).user),
            extractId((shift as any).createdBy)
        ]);

        res.json({ success: true, data: { shift: serializeShift(shift, usersById) } });
    } catch (error) {
        console.error('Get shift by id error:', error);
        res.status(500).json({ success: false, message: 'Ошибка при получении смены' });
    }
};

// POST /api/shifts
export const createShift = async (req: Request, res: Response) => {
    try {
        const shiftData = req.validatedBody;
        const authUser = req.user!;

        // 1. Проверка прав (Менеджер/Админ)
        if (isManagerLikeRole(authUser.role) && !compareObjectIds(authUser.coffeeShop, shiftData.coffeeShop)) {
            throw new Error('Менеджер/управляющий может создавать смены только для своей кофейни.');
        }

        // 2. Получение юзера через identity-service
        const user = await getIdentityUserById(String(shiftData.user));
        if (!user || !user.isActive) {
            throw new Error('Указанный сотрудник не найден или не активен.');
        }

        if (user.coffeeShopId && !compareObjectIds(user.coffeeShopId, shiftData.coffeeShop)) {
            throw new Error('Сотрудник не принадлежит выбранной кофейне.');
        }

        // 3. Проверка дублей того же типа на ту же дату
        const requestedType = normalizeShiftType(shiftData.type);
        if (!canUserHaveShiftType(user.role, requestedType)) {
            throw new Error('Для выбранного сотрудника этот тип смены недоступен.');
        }

        const coffeeShop = await getIdentityCoffeeShopById(String(shiftData.coffeeShop));
        if (!coffeeShop) {
            throw new Error('Указанная кофейня не найдена.');
        }

        try {
            validateScheduleCreationWindow({
                entityLabel: 'смену',
                date: shiftData.date,
                startTime: shiftData.startTime,
                endTime: shiftData.endTime,
                coffeeShop
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Ошибка валидации смены';
            return res.status(400).json({ success: false, message });
        }

        shiftData.type = requestedType;

        await ensureNoShiftOverlap({
            userId: String(shiftData.user),
            coffeeShopId: String(shiftData.coffeeShop),
            date: shiftData.date,
            startTime: shiftData.startTime,
            endTime: shiftData.endTime,
            errorMessage: 'У сотрудника уже есть смена, пересекающаяся по времени.'
        });

        // 4. Подготовка данных
        shiftData.hourlyRate = user.hourlyRate;
        shiftData.createdBy = authUser.userId;

        await ensureFutureShiftStart({
            coffeeShopId: String(shiftData.coffeeShop),
            date: shiftData.date,
            startTime: shiftData.startTime,
            errorMessage: 'Нельзя создать смену на уже прошедшее время.'
        });

        // Расчет часов для любых смен с указанным временем
        if (shiftData.startTime && shiftData.endTime) {
            shiftData.durationHours = calculateDurationHours(shiftData.startTime, shiftData.endTime);
        } else {
            shiftData.durationHours = 0;
        }

        // 5. Создание
        const newShift = new Shift(shiftData);
        await newShift.save();

        const createdShiftDoc = await Shift.findById(newShift._id);
        if (!createdShiftDoc) {
            throw new Error('Не удалось получить созданную смену');
        }

        const createdUsersById = await getIdentityUsersByIds([
            extractId((createdShiftDoc as any).user),
            extractId((createdShiftDoc as any).createdBy)
        ]);

        const createdShift = serializeShift(createdShiftDoc, createdUsersById);

        // 6. Сокеты (Отправляем всем в кофейне, т.к. расписание общее)
        emitShiftUpdate(
            extractId((createdShiftDoc as any).coffeeShop),
            extractId((createdShiftDoc as any).user),
            'created',
            createdShift
        );

        res.status(201).json({
            success: true,
            message: 'Смена успешно создана',
            data: { shift: createdShift }
        });

    } catch (error) {
        console.error('Create shift error:', error);
        res.status(400).json({
            success: false,
            message: (error instanceof Error) ? error.message : 'Ошибка при создании смены'
        });
    }
};

// PUT /api/shifts/:id
export const updateShift = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const updateData = req.validatedBody;
        const authUser = req.user!;

        const existingShift = await Shift.findById(id);
        if (!existingShift) throw new Error('Смена не найдена');

        if (isManagerLikeRole(authUser.role) && (!compareObjectIds(existingShift.coffeeShop, authUser.coffeeShop))) {
            throw new Error('Недостаточно прав для изменения этой смены');
        }

        // Логика пересчета времени
        let durationHours = existingShift.durationHours;
        const existingNormalizedType = normalizeShiftType(existingShift.type);
        const hasExplicitTypeUpdate = updateData.type !== undefined && updateData.type !== null && updateData.type !== '';
        const newType = hasExplicitTypeUpdate
            ? (updateData.type === 'work' && existingNormalizedType === 'manager'
                ? 'manager'
                : normalizeShiftType(updateData.type))
            : existingNormalizedType;
        const newStartTime = updateData.startTime || existingShift.startTime;
        const newEndTime = updateData.endTime || existingShift.endTime;
        const targetCoffeeShopId = String(updateData.coffeeShop ?? extractId(existingShift.coffeeShop));
        const targetDate = updateData.date || existingShift.date;

        if (isManagerLikeRole(authUser.role) && !compareObjectIds(targetCoffeeShopId, authUser.coffeeShop)) {
            throw new Error('Менеджер/управляющий может изменять смены только в своей кофейне.');
        }
        const isScheduleFieldChanged =
            updateData.date !== undefined ||
            updateData.startTime !== undefined ||
            updateData.endTime !== undefined ||
            updateData.coffeeShop !== undefined ||
            updateData.type !== undefined;

        if (isScheduleFieldChanged && newStartTime) {
            await ensureFutureShiftStart({
                coffeeShopId: targetCoffeeShopId,
                date: targetDate,
                startTime: newStartTime,
                errorMessage: 'Нельзя перенести смену на уже прошедшее время.'
            });
        }

        if (newStartTime && newEndTime) {
            durationHours = calculateDurationHours(newStartTime, newEndTime);
        }

        const targetUserId = extractId(updateData.user || existingShift.user);
        const targetUser = await getIdentityUserById(targetUserId);
        if (!targetUser || !canUserHaveShiftType(targetUser.role, newType)) {
            throw new Error('Для выбранного сотрудника этот тип смены недоступен.');
        }

        if (targetUser.coffeeShopId && !compareObjectIds(targetUser.coffeeShopId, targetCoffeeShopId)) {
            throw new Error('Сотрудник не принадлежит выбранной кофейне.');
        }

        await ensureNoShiftOverlap({
            shiftIdToExclude: String(id),
            userId: targetUserId,
            coffeeShopId: targetCoffeeShopId,
            date: targetDate,
            startTime: newStartTime,
            endTime: newEndTime,
            errorMessage: 'У сотрудника уже есть смена, пересекающаяся по времени.'
        });

        const updatedShift = await Shift.findByIdAndUpdate(
            id,
            {
                ...updateData,
                type: newType,
                durationHours,
                startTime: newStartTime,
                endTime: newEndTime
            },
            { new: true, runValidators: true }
        );

        const finalShiftDoc = await Shift.findById(updatedShift!._id);
        if (!finalShiftDoc) {
            throw new Error('Не удалось получить обновленную смену');
        }

        const finalUsersById = await getIdentityUsersByIds([
            extractId((finalShiftDoc as any).user),
            extractId((finalShiftDoc as any).createdBy)
        ]);

        const finalShift = serializeShift(finalShiftDoc, finalUsersById);

        emitShiftUpdate(
            extractId((finalShiftDoc as any).coffeeShop),
            extractId((finalShiftDoc as any).user),
            'updated',
            finalShift
        );

        res.json({
            success: true,
            message: 'Смена успешно обновлена',
            data: { shift: finalShift }
        });

    } catch (error) {
        console.error('Update shift error:', error);
        res.status(400).json({
            success: false,
            message: (error instanceof Error) ? error.message : 'Ошибка при обновлении смены'
        });
    }
};

// DELETE /api/shifts/:id
export const deleteShift = async (req: Request, res: Response) => {
     try {
        const { id } = req.params;
        const authUser = req.user!;

        const existingShift = await Shift.findById(id);
        if (!existingShift) return res.status(404).json({ success: false, message: 'Смена не найдена' });

        if (isManagerLikeRole(authUser.role) && (!compareObjectIds(existingShift.coffeeShop, authUser.coffeeShop))) {
            return res.status(403).json({ success: false, message: 'Недостаточно прав' });
        }

        await Shift.findByIdAndDelete(id);

        const coffeeShopId = existingShift!.coffeeShop.toString();

        emitShiftDeleted(coffeeShopId, {
            id: String(id),
            user: existingShift.user,
            message: 'Смена была удалена.'
        });

        res.json({ success: true, message: 'Смена успешно удалена' });

    } catch (error) {
        console.error('Delete shift error:', error);
        res.status(500).json({ success: false, message: 'Ошибка при удалении смены' });
    }
};
