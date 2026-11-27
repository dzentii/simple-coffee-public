import { Types } from 'mongoose';
import { CoffeeShopEntrepreneur, normalizeCoffeeShopEntrepreneurName } from '../models/CoffeeShopEntrepreneur';

const normalizeDisplayName = (value: unknown): string => {
	if (typeof value !== 'string') {
		return '';
	}

	return value.replace(/\s+/g, ' ').trim();
};

const isObjectIdLike = (value: unknown): value is { toHexString: () => string } => {
	return Boolean(value && typeof value === 'object' && typeof (value as { toHexString?: unknown }).toHexString === 'function');
};

export interface ResolvedCoffeeShopEntrepreneurSelection {
	individualEntrepreneurId: string | null;
	individualEntrepreneur: string | null;
}

export const normalizeCoffeeShopEntrepreneurDisplayName = normalizeDisplayName;

export const resolveCoffeeShopEntrepreneurSelection = async (
	input: {
		individualEntrepreneurId?: unknown;
		individualEntrepreneur?: unknown;
		createByName?: boolean;
	}
): Promise<ResolvedCoffeeShopEntrepreneurSelection> => {
	const rawId = typeof input.individualEntrepreneurId === 'string' ? input.individualEntrepreneurId.trim() : '';
	const rawName = normalizeDisplayName(input.individualEntrepreneur);
	const createByName = input.createByName !== false;

	if (rawId) {
		if (!Types.ObjectId.isValid(rawId)) {
			throw new Error('ID ИП должен содержать 24 символа');
		}

		const entrepreneur = await CoffeeShopEntrepreneur.findById(rawId).select('_id name').lean<{ _id: Types.ObjectId; name: string }>();
		if (!entrepreneur) {
			throw new Error('Указанный ИП не найден');
		}

		return {
			individualEntrepreneurId: String(entrepreneur._id),
			individualEntrepreneur: entrepreneur.name
		};
	}

	if (!rawName) {
		return {
			individualEntrepreneurId: null,
			individualEntrepreneur: null
		};
	}

	const normalizedName = normalizeCoffeeShopEntrepreneurName(rawName);
	let entrepreneur = await CoffeeShopEntrepreneur.findOne({ normalizedName }).select('_id name').lean<{ _id: Types.ObjectId; name: string }>();

	if (!entrepreneur && createByName) {
		const created = await CoffeeShopEntrepreneur.create({ name: rawName });
		entrepreneur = {
			_id: created._id,
			name: created.name
		};
	}

	if (!entrepreneur) {
		throw new Error('Указанный ИП не найден');
	}

	return {
		individualEntrepreneurId: String(entrepreneur._id),
		individualEntrepreneur: entrepreneur.name
	};
};

export const serializeCoffeeShopEntrepreneurValue = (value: unknown): {
	individualEntrepreneurId: string | null;
	individualEntrepreneur: string | null;
} => {
	if (!value) {
		return {
			individualEntrepreneurId: null,
			individualEntrepreneur: null
		};
	}

	if (typeof value === 'string') {
		const name = normalizeDisplayName(value);
		return {
			individualEntrepreneurId: null,
			individualEntrepreneur: name || null
		};
	}

	if (isObjectIdLike(value)) {
		return {
			individualEntrepreneurId: value.toHexString(),
			individualEntrepreneur: null
		};
	}

	if (typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const idCandidate = record._id ?? record.id;
		const nameCandidate = record.name;

		return {
			individualEntrepreneurId: isObjectIdLike(idCandidate)
				? idCandidate.toHexString()
				: typeof idCandidate === 'string' && Types.ObjectId.isValid(idCandidate)
					? idCandidate
					: null,
			individualEntrepreneur: typeof nameCandidate === 'string' ? normalizeDisplayName(nameCandidate) || null : null
		};
	}

	return {
		individualEntrepreneurId: null,
		individualEntrepreneur: null
	};
};
