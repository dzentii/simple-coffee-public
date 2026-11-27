import mongoose, { Document, Schema } from 'mongoose';

export interface IVkVacancySubscriber extends Document {
  vkUserId: string;
  isSubscribed: boolean;
  subscribedAt?: Date | null;
  unsubscribedAt?: Date | null;
  lastPeerId?: string | null;
  lastCommand?: string | null;
  lastCommandAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const VkVacancySubscriberSchema = new Schema<IVkVacancySubscriber>(
  {
    vkUserId: { type: String, required: true, trim: true, unique: true, index: true },
    isSubscribed: { type: Boolean, default: true, index: true },
    subscribedAt: { type: Date, default: null },
    unsubscribedAt: { type: Date, default: null },
    lastPeerId: { type: String, default: null, trim: true },
    lastCommand: { type: String, default: null, trim: true },
    lastCommandAt: { type: Date, default: null }
  },
  { timestamps: true }
);

VkVacancySubscriberSchema.index({ isSubscribed: 1, updatedAt: -1 });

export const VkVacancySubscriber = mongoose.model<IVkVacancySubscriber>(
  'VkVacancySubscriber',
  VkVacancySubscriberSchema
);
