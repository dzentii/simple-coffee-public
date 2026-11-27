import mongoose, { Schema, Document, Types } from 'mongoose';
import { IUser } from './User';
import { ICoffeeShop } from './CoffeeShop';
import { IShift } from './Shift';

export type VacancyState = 'open' | 'candidate_found' | 'filled' | 'cancelled' | 'deleted';
export type VacancyRole = 'barista' | 'manager';
export type VkVacancyDeliveryMode = 'chat' | 'subscribers' | 'dm';

export interface IVacancyAssignment {
  user: Types.ObjectId | IUser;
  userSnapshot: {
    fullName: string;
    role: string;
    coffeeShopId: string | null;
  };
  homeCoffeeShop?: Types.ObjectId | ICoffeeShop | null;
  assignedBy: Types.ObjectId | IUser;
  assignedAt: Date;
  contact?: string | null;
  shift?: Types.ObjectId | IShift | null;
  removedAt?: Date | null;
  removedBy?: Types.ObjectId | IUser | null;
  removedReason?: string | null;
}

export interface IVacancyTelegramPost {
  chatId: string;
  messageId: number;
  postedAt: Date;
}

export interface IVacancyVkPostDelivery {
  peerId: string;
  messageId: number;
  conversationMessageId?: number | null;
  postedAt: Date;
}

export interface IVacancyVkPost {
  deliveryMode: VkVacancyDeliveryMode;
  peerId?: string | null;
  messageId?: number | null;
  conversationMessageId?: number | null;
  postedAt: Date;
  contentHash?: string | null;
  deliveries: IVacancyVkPostDelivery[];
}

export interface IVacancy extends Document {
  coffeeShop: Types.ObjectId | ICoffeeShop;
  date: Date;
  startTime: string;
  endTime: string;
  peopleNeeded: number;
  roleNeeded: VacancyRole;
  contact: string;
  createdBy: Types.ObjectId | IUser;
  state: VacancyState;
  status: string;
  assignments: IVacancyAssignment[];
  telegramPost?: IVacancyTelegramPost | null;
  vkPost?: IVacancyVkPost | null;
  cancellationReason?: string | null;
  deletedAt?: Date | null;
  deletedBy?: Types.ObjectId | IUser | null;
  createdAt: Date;
  updatedAt: Date;
}

const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

const VacancyAssignmentSchema = new Schema<IVacancyAssignment>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userSnapshot: {
      fullName: { type: String, required: true, trim: true },
      role: { type: String, required: true },
      coffeeShopId: { type: String, default: null }
    },
    homeCoffeeShop: { type: Schema.Types.ObjectId, ref: 'CoffeeShop', default: null },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date, required: true },
    contact: { type: String, default: null, trim: true },
    shift: { type: Schema.Types.ObjectId, ref: 'Shift', default: null },
    removedAt: { type: Date, default: null },
    removedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    removedReason: { type: String, default: null, trim: true }
  },
  { _id: true }
);

const VacancyTelegramPostSchema = new Schema<IVacancyTelegramPost>(
  {
    chatId: { type: String, required: true, trim: true },
    messageId: { type: Number, required: true, min: 1 },
    postedAt: { type: Date, required: true }
  },
  { _id: false }
);

const VacancyVkPostDeliverySchema = new Schema<IVacancyVkPostDelivery>(
  {
    peerId: { type: String, required: true, trim: true },
    messageId: { type: Number, required: true, min: 1 },
    conversationMessageId: { type: Number, default: null, min: 1 },
    postedAt: { type: Date, required: true }
  },
  { _id: false }
);

const VacancyVkPostSchema = new Schema<IVacancyVkPost>(
  {
    deliveryMode: { type: String, enum: ['chat', 'subscribers', 'dm'], default: 'chat' },
    peerId: { type: String, default: null, trim: true },
    messageId: { type: Number, default: null, min: 1 },
    conversationMessageId: { type: Number, default: null, min: 1 },
    postedAt: { type: Date, required: true },
    contentHash: { type: String, default: null, trim: true },
    deliveries: { type: [VacancyVkPostDeliverySchema], default: [] }
  },
  { _id: false }
);

const VacancySchema = new Schema<IVacancy>(
  {
    coffeeShop: { type: Schema.Types.ObjectId, ref: 'CoffeeShop', required: true, index: true },
    date: { type: Date, required: true, index: true },
    startTime: { type: String, match: timeRegex, required: true },
    endTime: { type: String, match: timeRegex, required: true },
    peopleNeeded: { type: Number, required: true, min: 1 },
    roleNeeded: { type: String, enum: ['barista', 'manager'], required: true },
    contact: { type: String, required: true, trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    state: {
      type: String,
      enum: ['open', 'candidate_found', 'filled', 'cancelled', 'deleted'],
      default: 'open',
      index: true
    },
    status: { type: String, required: true, default: 'Открыта', trim: true },
    assignments: { type: [VacancyAssignmentSchema], default: [] },
    telegramPost: { type: VacancyTelegramPostSchema, default: null },
    vkPost: { type: VacancyVkPostSchema, default: null },
    cancellationReason: { type: String, default: null, trim: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

VacancySchema.index({ coffeeShop: 1, date: 1, startTime: 1 });
VacancySchema.index({ state: 1, date: 1 });

export const Vacancy = mongoose.model<IVacancy>('Vacancy', VacancySchema);
