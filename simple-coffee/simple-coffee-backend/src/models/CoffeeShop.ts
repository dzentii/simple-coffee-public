import mongoose, { Document, Schema, Types, PopulatedDoc } from 'mongoose';
import { IUser } from './User';
import { ICoffeeShopEntrepreneur } from './CoffeeShopEntrepreneur';

const normalizeWhitespace = (value: string): string => value.replace(/\s+/g, ' ').trim();

export const normalizeCoffeeShopName = (value: unknown): string => {
	if (typeof value !== 'string') {
		return '';
	}

	return normalizeWhitespace(value).toLowerCase();
};

export interface ICoffeeShop extends Document {
	id: string;
	name: string;
	individualEntrepreneur?: string | null;
	individualEntrepreneurId?: PopulatedDoc<ICoffeeShopEntrepreneur & Document> | Types.ObjectId | null;
	moodleName?: string | null;
	normalizedName?: string;
	moodleNormalizedName?: string;
	srspch: number;
	address: string;
	phone: string;
	attendanceAllowedIps: string[];
	managers: PopulatedDoc<IUser & Document>[] | Types.ObjectId[];
	openTime: string;
	closeTime: string;
	timezone: string;
	isActive: boolean;
	createdAt: Date;
	updatedAt: Date;
}

const coffeeShopSchema = new Schema<ICoffeeShop>(
	{
		name: {
			type: String,
			required: [true, 'Coffee shop name is required'],
			trim: true
		},
		individualEntrepreneur: {
			type: String,
			required: false,
			trim: true,
			default: null
		},
		individualEntrepreneurId: {
			type: Schema.Types.ObjectId,
			ref: 'CoffeeShopEntrepreneur',
			required: false,
			default: null
		},
		moodleName: {
			type: String,
			required: false,
			trim: true,
			default: null
		},
		normalizedName: {
			type: String,
			trim: true,
			lowercase: true,
			select: false
		},
		moodleNormalizedName: {
			type: String,
			trim: true,
			lowercase: true,
			select: false
		},
		srspch: {
			type: Number,
			required: [true, 'СРСПЧ обязательно'],
			default: 0,
			min: [0, 'СРСПЧ не может быть отрицательным'],
			validate: {
				validator: Number.isInteger,
				message: 'СРСПЧ должен быть целым числом'
			}
		},
		address: {
			type: String,
			required: [true, 'Address is required'],
			trim: true
		},
		phone: {
			type: String,
			required: [true, 'Phone number is required'],
			trim: true
		},
		attendanceAllowedIps: {
			type: [String],
			default: []
		},
		managers: [{
			type: Schema.Types.ObjectId,
			ref: 'User'
		}],
		openTime: {
			type: String,
			default: '08:00',
			match: [/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, 'Time must be in HH:MM format (00:00-23:59)']
		},
		closeTime: {
			type: String,
			default: '22:00',
			match: [/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, 'Time must be in HH:MM format (00:00-23:59)']
		},
		timezone: {
			type: String,
			default: 'Asia/Yekaterinburg'
		},
		isActive: {
			type: Boolean,
			default: true
		}
	},
	{
		timestamps: true,
		toJSON: {
			virtuals: true,
			transform: (_doc, ret: Record<string, unknown>) => {
				delete ret.normalizedName;
				delete ret.moodleNormalizedName;
				return ret;
			}
		},
		toObject: {
			virtuals: true,
			transform: (_doc, ret: Record<string, unknown>) => {
				delete ret.normalizedName;
				delete ret.moodleNormalizedName;
				return ret;
			}
		}
	}
);

coffeeShopSchema.pre('validate', function(next) {
	this.normalizedName = normalizeCoffeeShopName(this.name);
	if (typeof this.moodleName === 'string') {
		const normalizedMoodleDisplayName = normalizeWhitespace(this.moodleName);
		this.moodleName = normalizedMoodleDisplayName || null;
	}
	const normalizedMoodleName = normalizeCoffeeShopName(this.moodleName);
	this.moodleNormalizedName = normalizedMoodleName || undefined;
	next();
});

coffeeShopSchema.virtual('id').get(function(this: ICoffeeShop & { _id: Types.ObjectId }) {
	return this._id.toHexString();
});

coffeeShopSchema.index({ normalizedName: 1 }, { unique: true, sparse: true });
coffeeShopSchema.index({ moodleNormalizedName: 1 }, { unique: true, sparse: true });

export const CoffeeShop = mongoose.model<ICoffeeShop>('CoffeeShop', coffeeShopSchema);
