import { Request, Response } from 'express';
import { CoffeeShop, normalizeCoffeeShopName } from '../models/CoffeeShop';
import { resolveCoffeeShopEntrepreneurSelection, serializeCoffeeShopEntrepreneurValue } from '../utils/coffeeShopEntrepreneur';
import { User } from '../models/User';
import { Types } from 'mongoose';
import { JwtPayload, AuthUserDocument } from '../types';
import { composePersonFullName } from '../utils/personName';

// Расширяем стандартный тип Request
interface AuthRequest extends Request {
  user?: JwtPayload | AuthUserDocument;
  validatedQuery?: any;
  validatedBody?: any;
  validatedParams?: any;
}

const normalizeDisplayName = (value: string): string => value.replace(/\s+/g, ' ').trim();
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const serializeCoffeeShop = (coffeeShopDoc: any): Record<string, unknown> => {
	const plainShop = coffeeShopDoc.toObject({ virtuals: true }) as any;
	const entrepreneurValue =
		typeof plainShop.individualEntrepreneurId === 'string' && Types.ObjectId.isValid(plainShop.individualEntrepreneurId)
			? { _id: plainShop.individualEntrepreneurId }
			: plainShop.individualEntrepreneurId;
	const entrepreneurSnapshot = serializeCoffeeShopEntrepreneurValue(entrepreneurValue);
	const legacyEntrepreneurName =
		typeof plainShop.individualEntrepreneur === 'string'
			? normalizeDisplayName(plainShop.individualEntrepreneur)
			: null;

	return {
		...plainShop,
		individualEntrepreneurId:
			entrepreneurSnapshot.individualEntrepreneurId ||
			(typeof plainShop.individualEntrepreneurId === 'string' && Types.ObjectId.isValid(plainShop.individualEntrepreneurId)
				? String(plainShop.individualEntrepreneurId)
				: null),
		individualEntrepreneur: entrepreneurSnapshot.individualEntrepreneur || legacyEntrepreneurName || null,
		managers: Array.isArray(plainShop.managers)
			? plainShop.managers.map((manager: any) => serializeManagerSnapshot(manager))
			: plainShop.managers
	};
};

const serializeManagerSnapshot = (manager: any): Record<string, unknown> => {
	if (!manager || typeof manager !== 'object') {
		return {};
	}

	return {
		...manager,
		fullName: composePersonFullName(
			(manager as any).lastName,
			(manager as any).firstName,
			(manager as any).patronymic,
			(manager as any).fullName
		)
	};
};

const findCoffeeShopDuplicateByName = async (
	nameRaw: string,
	excludeId?: string
): Promise<{ _id: Types.ObjectId } | null> => {
	const displayName = normalizeDisplayName(nameRaw);
	const normalizedName = normalizeCoffeeShopName(displayName);
	if (!displayName || !normalizedName) {
		return null;
	}

	const filter: Record<string, unknown> = {
		$or: [
			{ normalizedName },
			{ name: new RegExp(`^${escapeRegExp(displayName)}$`, 'i') }
		]
	};

	if (excludeId) {
		filter._id = { $ne: excludeId };
	}

	return CoffeeShop.findOne(filter).select('_id').lean<{ _id: Types.ObjectId }>();
};

const findCoffeeShopDuplicateByMoodleName = async (
	moodleNameRaw: string,
	excludeId?: string
): Promise<{ _id: Types.ObjectId } | null> => {
	const moodleName = normalizeDisplayName(moodleNameRaw);
	const normalizedMoodleName = normalizeCoffeeShopName(moodleName);
	if (!moodleName || !normalizedMoodleName) {
		return null;
	}

	const filter: Record<string, unknown> = {
		$or: [
			{ moodleNormalizedName: normalizedMoodleName },
			{ moodleName: new RegExp(`^${escapeRegExp(moodleName)}$`, 'i') }
		]
	};

	if (excludeId) {
		filter._id = { $ne: excludeId };
	}

	return CoffeeShop.findOne(filter).select('_id').lean<{ _id: Types.ObjectId }>();
};

// GET /api/coffee-shops
export const getCoffeeShops = async (req: AuthRequest, res: Response) => {
	// Транзакции не нужны: только операции чтения
	try {
		const {
			page = 1,
			limit = 10,
			isActive,
			search
		} = req.validatedQuery;

		const pageNumber = parseInt(page as string);
		const limitNumber = parseInt(limit as string);
		const skip = (pageNumber - 1) * limitNumber;

		const filter: any = {};

		if (isActive !== undefined) {
			filter.isActive = isActive === 'true';
		}

		if (search) {
			filter.$or = [
				{ name: { $regex: search, $options: 'i' } },
				{ moodleName: { $regex: search, $options: 'i' } },
				{ address: { $regex: search, $options: 'i' } }
			];
		}

		const coffeeShops = (await CoffeeShop.find(filter)
			.populate('managers', 'fullName lastName firstName patronymic email') // Показываем только ФИО и email менеджера
			.populate('individualEntrepreneurId', 'name')
			.sort({ createdAt: -1 })
			.skip(skip)
			.limit(limitNumber)).map((shop) => serializeCoffeeShop(shop));

		const total = await CoffeeShop.countDocuments(filter);
		const totalPages = Math.ceil(total / limitNumber);

		res.json({
			success: true,
			data: {
				coffeeShops,
				pagination: { page: pageNumber, limit: limitNumber, total, totalPages }
			}
		});

	} catch (error) {
		console.error('Get coffee shops error:', error);
		res.status(500).json({ success: false, message: 'Ошибка при получении списка кофеен' });
	}
};

// GET /api/coffee-shops/:id
export const getCoffeeShopById = async (req: AuthRequest, res: Response) => {
	// Транзакции не нужны: только операции чтения
	try {
		const { id } = req.params;

		const coffeeShopDoc = await CoffeeShop.findById(id).populate(
			'managers',
			'fullName lastName firstName patronymic email'
		).populate('individualEntrepreneurId', 'name');
		const coffeeShop = coffeeShopDoc ? serializeCoffeeShop(coffeeShopDoc) : null;

		if (!coffeeShop) {
			return res.status(404).json({ success: false, message: 'Кофейня не найдена' });
		}

		res.json({ success: true, data: { coffeeShop } });
	} catch (error) {
		console.error('Get coffee shop by id error:', error);
		res.status(500).json({ success: false, message: 'Ошибка при получении кофейни' });
	}
};

// GET /api/coffee-shops/team-members
export const getCoffeeShopTeamMembers = async (req: AuthRequest, res: Response) => {
	try {
		const authUser = req.user as AuthUserDocument | JwtPayload | undefined;
		const requestedCoffeeShopId =
			typeof req.query.coffeeShopId === 'string' ? req.query.coffeeShopId.trim() : '';
		const authCoffeeShopId =
			typeof authUser?.coffeeShop === 'string'
				? authUser.coffeeShop.trim()
				: authUser?.coffeeShop && typeof authUser.coffeeShop === 'object'
					? String((authUser.coffeeShop as any)?._id || (authUser.coffeeShop as any)?.id || '')
					: '';

		let targetCoffeeShopId = authCoffeeShopId;

		if (requestedCoffeeShopId) {
			if (!Types.ObjectId.isValid(requestedCoffeeShopId)) {
				return res.status(400).json({
					success: false,
					message: 'Неверный coffeeShopId'
				});
			}

			if (authUser?.role !== 'admin' && requestedCoffeeShopId !== authCoffeeShopId) {
				return res.status(403).json({
					success: false,
					message: 'Недостаточно прав для просмотра другой кофейни'
				});
			}

			targetCoffeeShopId = requestedCoffeeShopId;
		}

		if (!targetCoffeeShopId || !Types.ObjectId.isValid(targetCoffeeShopId)) {
			return res.status(400).json({
				success: false,
				message: 'Не удалось определить кофейню для загрузки команды'
			});
		}

		const teamMembers = await User.find({
			coffeeShop: new Types.ObjectId(targetCoffeeShopId),
			isActive: true
		})
			.select('_id fullName lastName firstName patronymic role coffeeShop hourlyRate isActive')
			.lean({ getters: true });

		const coffeeShopDoc = await CoffeeShop.findById(targetCoffeeShopId)
			.select('_id name moodleName address')
			.lean({ getters: true });

		res.json({
			success: true,
			data: {
				coffeeShop: coffeeShopDoc
					? {
						id: String((coffeeShopDoc as any)._id),
						_id: String((coffeeShopDoc as any)._id),
						name: typeof (coffeeShopDoc as any).name === 'string' ? (coffeeShopDoc as any).name : null,
						moodleName: typeof (coffeeShopDoc as any).moodleName === 'string' ? (coffeeShopDoc as any).moodleName : null,
						address: typeof (coffeeShopDoc as any).address === 'string' ? (coffeeShopDoc as any).address : null
					}
					: {
						id: targetCoffeeShopId,
						_id: targetCoffeeShopId,
						name: null,
						moodleName: null,
						address: null
					},
				teamMembers: teamMembers.map((member) => ({
					_id: String(member._id),
					fullName:
						composePersonFullName(
							(member as any).lastName,
							(member as any).firstName,
							(member as any).patronymic,
							member.fullName
						) || 'Сотрудник',
					role: member.role,
					coffeeShop: member.coffeeShop ? String(member.coffeeShop) : null,
					hourlyRate: Number(member.hourlyRate || 0),
					isActive: Boolean(member.isActive)
				}))
			}
		});
	} catch (error) {
		console.error('Get coffee shop team members error:', error);
		res.status(500).json({
			success: false,
			message: 'Ошибка при получении команды кофейни'
		});
	}
};

// POST /api/coffee-shops
export const createCoffeeShop = async (req: AuthRequest, res: Response) => {
	try {
		const shopData = req.body;

		delete shopData.manager;
		delete shopData.managers;

		if (typeof shopData.name === 'string') {
			shopData.name = normalizeDisplayName(shopData.name);
		}

		const entrepreneurSelection = await resolveCoffeeShopEntrepreneurSelection({
			individualEntrepreneurId: shopData.individualEntrepreneurId,
			individualEntrepreneur: shopData.individualEntrepreneur
		});
		shopData.individualEntrepreneurId = entrepreneurSelection.individualEntrepreneurId;
		shopData.individualEntrepreneur = entrepreneurSelection.individualEntrepreneur;

		if (typeof shopData.moodleName === 'string') {
			const normalizedMoodleName = normalizeDisplayName(shopData.moodleName);
			if (normalizedMoodleName) {
				shopData.moodleName = normalizedMoodleName;
				shopData.moodleNormalizedName = normalizeCoffeeShopName(normalizedMoodleName);
			} else {
				delete shopData.moodleName;
				delete shopData.moodleNormalizedName;
			}
		}

		const duplicate = await findCoffeeShopDuplicateByName(String(shopData.name || ''));
		if (duplicate) {
			return res.status(409).json({
				success: false,
				message: 'Кофейня с таким названием уже существует'
			});
		}

		if (typeof shopData.moodleName === 'string' && shopData.moodleName) {
			const duplicateByMoodleName = await findCoffeeShopDuplicateByMoodleName(shopData.moodleName);
			if (duplicateByMoodleName) {
				return res.status(409).json({
					success: false,
					message: 'Кофейня с таким названием Moodle уже существует'
				});
			}
		}

		const newCoffeeShop = new CoffeeShop(shopData);
		await newCoffeeShop.save();
		await newCoffeeShop.populate([
			{ path: 'managers', select: 'fullName lastName firstName patronymic email' },
			{ path: 'individualEntrepreneurId', select: 'name' }
		]);

		res.status(201).json({
			success: true,
			message: 'Кофейня успешно создана',
			data: { coffeeShop: serializeCoffeeShop(newCoffeeShop) }
		});

	} catch (error) {
		console.error('Create coffee shop error:', error);

		if ((error as { code?: number }).code === 11000) {
			return res.status(409).json({
				success: false,
				message: 'Кофейня с таким названием уже существует'
			});
		}

		res.status(400).json({
			success: false, 
			message: (error instanceof Error) ? error.message : 'Ошибка при создании кофейни' 
		});
	}
};

// PUT /api/coffee-shops/:id
export const updateCoffeeShop = async (req: AuthRequest, res: Response) => {
	try {
		const id = String(req.params.id);
		const updateData = req.body;

		// Запрещаем обновлять менеджеров через этот контроллер
		delete updateData.manager;
		delete updateData.managers;

		if (typeof updateData.name === 'string') {
			updateData.name = normalizeDisplayName(updateData.name);
			updateData.normalizedName = normalizeCoffeeShopName(updateData.name);

			const duplicate = await findCoffeeShopDuplicateByName(updateData.name, id);
			if (duplicate) {
				return res.status(409).json({
					success: false,
					message: 'Кофейня с таким названием уже существует'
				});
			}
		}

		const entrepreneurSelection = await resolveCoffeeShopEntrepreneurSelection({
			individualEntrepreneurId: updateData.individualEntrepreneurId,
			individualEntrepreneur: updateData.individualEntrepreneur
		});
		updateData.individualEntrepreneurId = entrepreneurSelection.individualEntrepreneurId;
		updateData.individualEntrepreneur = entrepreneurSelection.individualEntrepreneur;

		if (typeof updateData.moodleName === 'string') {
			const normalizedMoodleName = normalizeDisplayName(updateData.moodleName);
			if (normalizedMoodleName) {
				updateData.moodleName = normalizedMoodleName;
				updateData.moodleNormalizedName = normalizeCoffeeShopName(normalizedMoodleName);

				const duplicateByMoodleName = await findCoffeeShopDuplicateByMoodleName(normalizedMoodleName, id);
				if (duplicateByMoodleName) {
					return res.status(409).json({
						success: false,
						message: 'Кофейня с таким названием Moodle уже существует'
					});
				}
			} else {
				delete updateData.moodleName;
				delete updateData.moodleNormalizedName;
			}
		}

		const updatedShop = await CoffeeShop.findByIdAndUpdate(
			id,
			updateData,
			{ new: true, runValidators: true }
		).populate('managers', 'fullName email').populate('individualEntrepreneurId', 'name');

		if (!updatedShop) {
			return res.status(404).json({ success: false, message: 'Кофейня не найдена' });
		}

		res.json({
			success: true,
			message: 'Кофейня успешно обновлена',
			data: { coffeeShop: serializeCoffeeShop(updatedShop) }
		});

	} catch (error) {
		console.error('Update coffee shop error:', error);

		if ((error as { code?: number }).code === 11000) {
			return res.status(409).json({
				success: false,
				message: 'Кофейня с таким названием уже существует'
			});
		}

		res.status(400).json({ 
			success: false, 
			message: (error instanceof Error) ? error.message : 'Ошибка при обновлении кофейни' 
		});
	}
};

export const deleteCoffeeShop = async (req: AuthRequest, res: Response) => {
	try {
		const { id } = req.params;

		// 1. Полное удаление кофейни из БД
		const deletedShop = await CoffeeShop.findByIdAndDelete(id);

		if (!deletedShop) {
			return res.status(404).json({ success: false, message: 'Кофейня не найдена' });
		}

		// 2. Отвязываем пользователей от удаленной кофейни
        // Мы не удаляем пользователей, а просто обнуляем у них поле coffeeShop
		await User.updateMany(
			{ coffeeShop: id },
			{ coffeeShop: null }
		);

		res.json({
			success: true,
			message: 'Кофейня полностью удалена, сотрудники отвязаны',
			data: { id }
		});

	} catch (error) {
		console.error('Delete coffee shop error:', error);
		res.status(500).json({ 
			success: false, 
			message: 'Ошибка при удалении кофейни' 
		});
	}
};

// // DELETE /api/coffee-shops/:id (Архивирование)
// export const deleteCoffeeShop = async (req: AuthRequest, res: Response) => {
// 	try {
// 		const { id } = req.params;

// 		// 1. Архивация кофейни
// 		const deletedShop = await CoffeeShop.findByIdAndUpdate(
// 			id,
// 			{ isActive: false },
// 			{ new: true }
// 		);

// 		if (!deletedShop) {
// 			throw new Error('Кофейня не найдена');
// 		}

// 		// 2. Деактивация всех пользователей, привязанных к этой кофейне (мягкое удаление)
// 		// Сброс роли менеджера и привязки у всех пользователей
// 		await User.updateMany(
// 			{ coffeeShop: id },
// 			{ isActive: false, role: 'barista', coffeeShop: null }
// 		);

// 		// 3. Очистка ссылки на менеджера в самой кофейне
// 		const finalDeletedShop = await CoffeeShop.findByIdAndUpdate(
// 			id,
// 			{ manager: null },
// 			{ new: true }
// 		);
		

// 		// 4. ИСПРАВЛЕНИЕ: Финальное чтение *ВНУТРИ* транзакции
// 		const finalShop = await CoffeeShop.findById(finalDeletedShop?._id)
// 			.populate('manager', 'fullName email');

// 		res.json({
// 			success: true,
// 			message: 'Кофейня успешно архивирована (деактивирована)',
// 			data: { coffeeShop: finalShop }
// 		});

// 	} catch (error) {
// 		console.error('Delete coffee shop error:', error);
// 		// Улучшенная обработка ошибок
// 		res.status(400).json({ 
// 			success: false, 
// 			message: (error instanceof Error) ? error.message : 'Ошибка при архивации кофейни' 
// 		});
// 	}
// };

// // POST /api/coffee-shops/:id/activate
// export const activateCoffeeShop = async (req: AuthRequest, res: Response) => {
// 	try {

// 		const { id } = req.params;
// 		const { manager: newManagerId } = req.body;

// 		if (!newManagerId) {
// 			throw new Error('Для активации кофейни необходимо назначить менеджера.');
// 		}

// 		// 1. Проверяем, существует ли новый менеджер
// 		const managerUser = await User.findById(newManagerId);
// 		if (!managerUser) {
// 			throw new Error('Указанный менеджер не найден');
// 		}

// 		// 2. Проверяем, не управляет ли уже этот пользователь другой активной кофейней
// 		const existingShopWithManager = await CoffeeShop.findOne({ manager: newManagerId, isActive: true, _id: { $ne: id } });
// 		if (existingShopWithManager) {
// 			throw new Error('Новый менеджер уже управляет активной кофейней: ' + existingShopWithManager.name);
// 		}


// 		// 3. Активация кофейни и назначение менеджера
// 		const activatedShop = await CoffeeShop.findByIdAndUpdate(
// 			id,
// 			{ 
// 				isActive: true, 
// 				manager: new Types.ObjectId(newManagerId) 
// 			},
// 			{ new: true, runValidators: true }
// 		);

// 		if (!activatedShop) {
// 			throw new Error('Кофейня не найдена');
// 		}

// 		// 4. Сброс роли у ПРЕДЫДУЩЕГО менеджера этой кофейни
// 		if (activatedShop.manager && activatedShop.manager.toString() !== newManagerId) {
// 			await User.updateOne(
// 				{ _id: activatedShop.manager },
// 				{ role: 'barista', coffeeShop: null }
// 			);
// 		}
		
// 		// 5. Назначаем нового менеджера
// 		if (managerUser.role !== 'admin') {
// 			managerUser.role = 'manager';
// 		}
// 		managerUser.coffeeShop = activatedShop._id as any;
// 		managerUser.isActive = true; // Активируем менеджера
// 		await managerUser.save();
		
// 		// 6. Опционально: Активируем всех бариста, привязанных к этой кофейне
// 		await User.updateMany(
// 			{ coffeeShop: id, isActive: false },
// 			{ isActive: true }
// 		);

// 		// 7. ИСПРАВЛЕНИЕ: Финальное чтение *ВНУТРИ* транзакции
// 		const finalShop = await CoffeeShop.findById(activatedShop._id)
// 			.populate('manager', 'fullName email');

// 		res.json({
// 			success: true,
// 			message: `Кофейня ${finalShop?.name} успешно активирована и назначен менеджер ${managerUser.fullName}`,
// 			data: { coffeeShop: finalShop }
// 		});

// 	} catch (error) {
// 		console.error('Activate coffee shop error:', error);
// 		res.status(400).json({ 
// 			success: false, 
// 			message: (error instanceof Error) ? error.message : 'Ошибка при активации кофейни' 
// 		});
// 	}
// };
