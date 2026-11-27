import { Request, Response } from 'express';
import { Penalty, IPenalty } from '../models/Penalty';
import { AuthUserDocument } from '../types';
import { Types } from 'mongoose';
import { getIdentityUserById, getIdentityUsersByIds, IdentityUserSnapshot } from '../services/identityService';
import { composePersonFullName } from '../utils/personName';
import { isManagerLikeRole } from '../utils/roles';

const extractId = (value: any): string | null => {
    if (!value) return null;
    if (typeof value === 'string') return value;
    if (value instanceof Types.ObjectId) return value.toHexString();
    if (typeof value === 'object') {
        const id = value.id || value._id;
        return id ? String(id) : null;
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

const serializePenalty = (
    penaltyDoc: any,
    usersById: Record<string, IdentityUserSnapshot>
): Record<string, unknown> => {
    const penalty = penaltyDoc.toObject ? penaltyDoc.toObject({ virtuals: true }) : { ...penaltyDoc };
    const userId = extractId(penalty.user);
    const issuedById = extractId(penalty.issuedBy);
    const coffeeShopId = extractId(penalty.coffeeShop);

    const serializedPenalty: Record<string, unknown> = {
        ...penalty,
        coffeeShop: coffeeShopId
            ? {
                  id: coffeeShopId,
                  _id: coffeeShopId,
                  name: typeof penalty.coffeeShop === 'object' ? penalty.coffeeShop?.name : undefined
              }
            : penalty.coffeeShop
    };

    if (userId) {
        serializedPenalty.user = mapIdentityUser(usersById[userId]) || { id: userId, _id: userId };
    }

    if (issuedById) {
        serializedPenalty.issuedBy = mapIdentityUser(usersById[issuedById]) || { id: issuedById, _id: issuedById };
    }

    return serializedPenalty;
};

// GET /api/penalties — Получение списка штрафов
export const getPenalties = async (req: Request, res: Response) => {
    try {
        const authUser = req.user as AuthUserDocument;
        const { page = 1, limit = 10, userId, coffeeShopId, dateFrom, dateTo } = req.validatedQuery;

        const filter: any = {};
        const authCoffeeShopId = extractId(authUser.coffeeShop);

        // 1. Фильтр по кофейне
        if (isManagerLikeRole(authUser.role) && authCoffeeShopId) {
            // Менеджер видит штрафы только своей кофейни
            filter.coffeeShop = new Types.ObjectId(authCoffeeShopId);
        } else if (coffeeShopId) {
            // Администратор может фильтровать по любой кофейне
            filter.coffeeShop = new Types.ObjectId(coffeeShopId);
        }

        // 2. Дополнительные фильтры
        if (userId) filter.user = new Types.ObjectId(userId);
        if (dateFrom || dateTo) {
            filter.date = {};
            if (dateFrom) filter.date.$gte = new Date(dateFrom);
            if (dateTo) {
                // Устанавливаем конец дня для dateTo
                const endOfDay = new Date(dateTo);
                endOfDay.setHours(23, 59, 59, 999);
                filter.date.$lte = endOfDay;
            }
        }

        const penaltyDocs = await Penalty.find(filter)
            .limit(limit * 1)
            .skip((page - 1) * limit)
            .sort({ date: -1 }); // Сортируем по дате инцидента

        const userIds = penaltyDocs.flatMap((penalty) => [
            extractId((penalty as any).user) || '',
            extractId((penalty as any).issuedBy) || ''
        ]);
        const usersById = await getIdentityUsersByIds(userIds);
        const penalties = penaltyDocs.map((penalty) => serializePenalty(penalty, usersById));

        const count = await Penalty.countDocuments(filter);

        res.json({
            success: true,
            totalPages: Math.ceil(count / limit),
            currentPage: page,
            totalItems: count,
            data: penalties
        });

    } catch (error) {
        console.error('getPenalties error:', error);
        res.status(500).json({ success: false, message: 'Ошибка при получении списка штрафов' });
    }
};


// POST /api/penalties — Создание нового штрафа (Admin/Manager)
export const createPenalty = async (req: Request, res: Response) => {
    try {
        const authUser = req.user as AuthUserDocument;
        const { userId, coffeeShopId, amount, reason, date, notes } = req.validatedBody;
        const authCoffeeShopId = extractId(authUser.coffeeShop);

        // 1. Определяем целевую кофейню
        let targetCoffeeShopId: Types.ObjectId;

        if (isManagerLikeRole(authUser.role) && authCoffeeShopId) {
            // Менеджер штрафует только в своей кофейне
            targetCoffeeShopId = new Types.ObjectId(authCoffeeShopId);
        } else if (authUser.role === 'admin' && coffeeShopId) {
            // Администратор должен указать кофейню
            targetCoffeeShopId = new Types.ObjectId(coffeeShopId);
        } else if (authUser.role === 'admin' && !coffeeShopId) {
             return res.status(400).json({ success: false, message: 'Администратору необходимо указать coffeeShopId' });
        } else {
            // Если менеджер, но без coffeeShop (не должно быть)
            return res.status(403).json({ success: false, message: 'Невозможно определить кофейню для наложения штрафа' });
        }

        // 2. Проверка, существует ли бариста и принадлежит ли он к этой кофейне
        const targetUser = await getIdentityUserById(userId);
        if (!targetUser) {
            return res.status(404).json({ success: false, message: 'Бариста не найден' });
        }

        // Дополнительная проверка: менеджер не может штрафовать бариста не из своей кофейни
        if (
            isManagerLikeRole(authUser.role) &&
            targetUser.coffeeShopId &&
            targetUser.coffeeShopId.toString() !== targetCoffeeShopId.toString()
        ) {
             return res.status(403).json({ success: false, message: 'Менеджер/управляющий может налагать штрафы только на сотрудников своей кофейни' });
        }


        // 3. Создание записи о штрафе
        const newPenalty = new Penalty({
            user: new Types.ObjectId(userId),
            coffeeShop: targetCoffeeShopId,
            amount,
            reason,
            date: new Date(date),
            issuedBy: new Types.ObjectId(authUser.userId),
            notes
        });

        await newPenalty.save();

        const createdPenaltyDoc = await Penalty.findById(newPenalty._id);
        if (!createdPenaltyDoc) {
            throw new Error('Не удалось получить созданный штраф');
        }

        const usersById = await getIdentityUsersByIds([
            extractId((createdPenaltyDoc as any).user) || '',
            extractId((createdPenaltyDoc as any).issuedBy) || ''
        ]);
        const createdPenalty = serializePenalty(createdPenaltyDoc, usersById);

        res.status(201).json({
            success: true,
            message: 'Штраф успешно наложен',
            data: createdPenalty
        });

    } catch (error) {
        console.error('createPenalty error:', error);
        res.status(400).json({
            success: false,
            message: (error instanceof Error) ? error.message : 'Ошибка при создании штрафа'
        });
    }
};

// DELETE /api/penalties/:id — Удаление штрафа (Admin/Manager)
export const deletePenalty = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const authUser = req.user as AuthUserDocument;
        const authCoffeeShopId = extractId(authUser.coffeeShop);

        // 1. Находим существующий штраф
        const existingPenalty = await Penalty.findById(id);

        if (!existingPenalty) {
            return res.status(404).json({ success: false, message: 'Штраф не найден' });
        }

        // 2. Проверка прав: Менеджер может удалить штраф, только если он наложен в его кофейне
        if (isManagerLikeRole(authUser.role) && authCoffeeShopId && existingPenalty.coffeeShop.toString() !== authCoffeeShopId) {
            return res.status(403).json({ success: false, message: 'Недостаточно прав для удаления штрафа, не относящегося к вашей кофейне' });
        }

        // 3. Удаление
        await Penalty.findByIdAndDelete(id);

        res.json({
            success: true,
            message: 'Штраф успешно удален'
        });

    } catch (error) {
        console.error('deletePenalty error:', error);
        res.status(500).json({ success: false, message: 'Ошибка при удалении штрафа' });
    }
};
