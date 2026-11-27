import mongoose, { Document, Schema, Types } from 'mongoose';

const normalizeWhitespace = (value: string): string => value.replace(/\s+/g, ' ').trim();

export const normalizeCoffeeShopEntrepreneurName = (value: unknown): string => {
	if (typeof value !== 'string') {
		return '';
	}

	return normalizeWhitespace(value).toLowerCase();
};

export interface ICoffeeShopEntrepreneur extends Document {
	id: string;
	name: string;
	normalizedName?: string;
	createdAt: Date;
	updatedAt: Date;
}

const coffeeShopEntrepreneurSchema = new Schema<ICoffeeShopEntrepreneur>(
	{
		name: {
			type: String,
			required: [true, 'Название ИП обязательно'],
			trim: true
		},
		normalizedName: {
			type: String,
			trim: true,
			lowercase: true,
			select: false
		}
	},
	{
		timestamps: true,
		toJSON: {
			virtuals: true,
			transform: (_doc, ret: Record<string, unknown>) => {
				delete ret.normalizedName;
				return ret;
			}
		},
		toObject: {
			virtuals: true,
			transform: (_doc, ret: Record<string, unknown>) => {
				delete ret.normalizedName;
				return ret;
			}
		}
	}
);

coffeeShopEntrepreneurSchema.pre('validate', function(next) {
	if (typeof this.name === 'string') {
		this.name = normalizeWhitespace(this.name);
	}

	this.normalizedName = normalizeCoffeeShopEntrepreneurName(this.name);
	next();
});

coffeeShopEntrepreneurSchema.virtual('id').get(function(this: ICoffeeShopEntrepreneur & { _id: Types.ObjectId }) {
	return this._id.toHexString();
});

coffeeShopEntrepreneurSchema.index({ normalizedName: 1 }, { unique: true, sparse: true });

export const CoffeeShopEntrepreneur = mongoose.model<ICoffeeShopEntrepreneur>(
	'CoffeeShopEntrepreneur',
	coffeeShopEntrepreneurSchema
);
