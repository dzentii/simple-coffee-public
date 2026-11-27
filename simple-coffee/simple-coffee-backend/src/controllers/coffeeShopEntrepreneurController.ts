import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { CoffeeShop } from '../models/CoffeeShop';
import { CoffeeShopEntrepreneur, normalizeCoffeeShopEntrepreneurName } from '../models/CoffeeShopEntrepreneur';
import { normalizeCoffeeShopEntrepreneurDisplayName } from '../utils/coffeeShopEntrepreneur';

interface AuthRequest extends Request {
  validatedQuery?: any;
  validatedBody?: any;
  validatedParams?: any;
}

const serializeEntrepreneur = (doc: any) => {
	const plain = doc.toObject({ virtuals: true }) as any;
	return {
		...plain,
		_id: String(plain._id),
		id: String(plain.id || plain._id)
	};
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildEntrepreneurFilter = (searchRaw: unknown) => {
	const search = typeof searchRaw === 'string' ? normalizeCoffeeShopEntrepreneurDisplayName(searchRaw) : '';
	if (!search) {
		return {};
	}

	return {
		name: { $regex: escapeRegExp(search), $options: 'i' }
	};
};

export const getCoffeeShopEntrepreneurs = async (req: AuthRequest, res: Response) => {
	try {
		const filter = buildEntrepreneurFilter(req.validatedQuery?.search);
		const entrepreneurs = await CoffeeShopEntrepreneur.find(filter)
			.sort({ name: 1 })
			.lean();

		res.json({
			success: true,
			data: {
				entrepreneurs: entrepreneurs.map((entrepreneur) => ({
					...entrepreneur,
					_id: String((entrepreneur as any)._id),
					id: String((entrepreneur as any).id || (entrepreneur as any)._id)
				}))
			}
		});
	} catch (error) {
		console.error('Get coffee shop entrepreneurs error:', error);
		res.status(500).json({
			success: false,
			message: 'Ошибка при получении списка ИП'
		});
	}
};

export const createCoffeeShopEntrepreneur = async (req: AuthRequest, res: Response) => {
	try {
		const name = normalizeCoffeeShopEntrepreneurDisplayName(req.validatedBody?.name);
		if (!name) {
			return res.status(400).json({
				success: false,
				message: 'Название ИП обязательно'
			});
		}

		const normalizedName = normalizeCoffeeShopEntrepreneurName(name);
		const duplicate = await CoffeeShopEntrepreneur.findOne({ normalizedName }).select('_id').lean();
		if (duplicate) {
			return res.status(409).json({
				success: false,
				message: 'ИП с таким названием уже существует'
			});
		}

		const entrepreneur = await CoffeeShopEntrepreneur.create({ name });

		res.status(201).json({
			success: true,
			message: 'ИП успешно создан',
			data: { entrepreneur: serializeEntrepreneur(entrepreneur) }
		});
	} catch (error) {
		console.error('Create coffee shop entrepreneur error:', error);

		if ((error as { code?: number }).code === 11000) {
			return res.status(409).json({
				success: false,
				message: 'ИП с таким названием уже существует'
			});
		}

		res.status(400).json({
			success: false,
			message: error instanceof Error ? error.message : 'Ошибка при создании ИП'
		});
	}
};

export const updateCoffeeShopEntrepreneur = async (req: AuthRequest, res: Response) => {
	try {
		const { id } = req.validatedParams || {};
		const entrepreneurId = typeof id === 'string' ? id.trim() : '';
		const name = normalizeCoffeeShopEntrepreneurDisplayName(req.validatedBody?.name);

		if (!Types.ObjectId.isValid(entrepreneurId)) {
			return res.status(400).json({
				success: false,
				message: 'Неверный ID ИП'
			});
		}

		if (!name) {
			return res.status(400).json({
				success: false,
				message: 'Название ИП обязательно'
			});
		}

		const entrepreneur = await CoffeeShopEntrepreneur.findById(entrepreneurId);
		if (!entrepreneur) {
			return res.status(404).json({
				success: false,
				message: 'ИП не найден'
			});
		}

		const normalizedName = normalizeCoffeeShopEntrepreneurName(name);
		const duplicate = await CoffeeShopEntrepreneur.findOne({
			normalizedName,
			_id: { $ne: entrepreneur._id }
		}).select('_id').lean();

		if (duplicate) {
			return res.status(409).json({
				success: false,
				message: 'ИП с таким названием уже существует'
			});
		}

		const previousName = entrepreneur.name;
		entrepreneur.name = name;
		await entrepreneur.save();

		const legacyNamePattern = new RegExp(`^${previousName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
		await CoffeeShop.updateMany(
			{
				$or: [
					{ individualEntrepreneurId: entrepreneur._id },
					{ individualEntrepreneur: legacyNamePattern }
				]
			},
			{
				$set: {
					individualEntrepreneurId: entrepreneur._id,
					individualEntrepreneur: entrepreneur.name
				}
			}
		);

		res.json({
			success: true,
			message: 'ИП успешно обновлён',
			data: { entrepreneur: serializeEntrepreneur(entrepreneur) }
		});
	} catch (error) {
		console.error('Update coffee shop entrepreneur error:', error);

		if ((error as { code?: number }).code === 11000) {
			return res.status(409).json({
				success: false,
				message: 'ИП с таким названием уже существует'
			});
		}

		res.status(400).json({
			success: false,
			message: error instanceof Error ? error.message : 'Ошибка при обновлении ИП'
		});
	}
};

export const deleteCoffeeShopEntrepreneur = async (req: AuthRequest, res: Response) => {
	try {
		const { id } = req.validatedParams || {};
		const entrepreneurId = typeof id === 'string' ? id.trim() : '';

		if (!Types.ObjectId.isValid(entrepreneurId)) {
			return res.status(400).json({
				success: false,
				message: 'Неверный ID ИП'
			});
		}

		const entrepreneur = await CoffeeShopEntrepreneur.findById(entrepreneurId);
		if (!entrepreneur) {
			return res.status(404).json({
				success: false,
				message: 'ИП не найден'
			});
		}

		const legacyNamePattern = new RegExp(`^${entrepreneur.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
		await CoffeeShop.updateMany(
			{
				$or: [
					{ individualEntrepreneurId: entrepreneur._id },
					{ individualEntrepreneur: legacyNamePattern }
				]
			},
			{
				$set: {
					individualEntrepreneurId: null,
					individualEntrepreneur: null
				}
			}
		);

		await entrepreneur.deleteOne();

		res.json({
			success: true,
			message: 'ИП удалён, кофейни отвязаны',
			data: { id: entrepreneurId }
		});
	} catch (error) {
		console.error('Delete coffee shop entrepreneur error:', error);
		res.status(500).json({
			success: false,
			message: 'Ошибка при удалении ИП'
		});
	}
};
