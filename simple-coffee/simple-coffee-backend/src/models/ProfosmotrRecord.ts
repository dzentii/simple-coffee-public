import mongoose, { Document, Schema, Types } from 'mongoose';
import { IUser } from './User';
import { decryptPersonalDate, decryptPersonalJson, decryptPersonalText } from '../utils/personalDataCrypto';

export type ProfosmotrMatchStatus = 'matched' | 'unmatched' | 'ambiguous' | 'birth_date_conflict';
export type ProfosmotrMatchStrategy = 'full_name_and_birth_date' | 'unique_full_name' | 'none';

export interface IProfosmotrRecord extends Document {
  id: string;
  user?: Types.ObjectId | IUser | null;
  externalRef: string;
  organizationRef: string;
  organizationName?: string | null;
  contragent?: string | null;
  department?: string | null;
  status?: string | null;
  type?: string | null;
  post?: string | null;
  name: string;
  normalizedFullName: string;
  birthday?: Date | null;
  birthdayRaw?: string | null;
  examDate?: Date | null;
  examDateRaw?: string | null;
  patientId?: string | null;
  list?: string | null;
  listName?: string | null;
  factors?: string | null;
  files: string[];
  matchStatus: ProfosmotrMatchStatus;
  matchStrategy: ProfosmotrMatchStrategy;
  raw?: Record<string, unknown> | null;
  lastSyncedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const profosmotrRecordSchema = new Schema<IProfosmotrRecord>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
      default: null
    },
    externalRef: {
      type: String,
      required: true,
      trim: true
    },
    organizationRef: {
      type: String,
      required: true,
      trim: true
    },
    organizationName: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    contragent: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    department: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    status: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    type: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    post: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    name: {
      type: String,
      required: true,
      trim: true,
      get: decryptPersonalText
    } as any,
    normalizedFullName: {
      type: String,
      required: true,
      trim: true
    },
    birthday: {
      type: String,
      required: false,
      default: null,
      get: decryptPersonalDate
    } as any,
    birthdayRaw: {
      type: String,
      required: false,
      trim: true,
      default: null,
      get: decryptPersonalText
    } as any,
    examDate: {
      type: Date,
      required: false,
      default: null
    },
    examDateRaw: {
      type: String,
      required: false,
      trim: true,
      default: null,
      get: decryptPersonalText
    } as any,
    patientId: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    list: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    listName: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    factors: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    files: {
      type: [String],
      default: []
    },
    matchStatus: {
      type: String,
      enum: ['matched', 'unmatched', 'ambiguous', 'birth_date_conflict'],
      required: true,
      default: 'unmatched'
    },
    matchStrategy: {
      type: String,
      enum: ['full_name_and_birth_date', 'unique_full_name', 'none'],
      required: true,
      default: 'none'
    },
    raw: {
      type: String,
      required: false,
      default: null,
      get: decryptPersonalJson
    } as any,
    lastSyncedAt: {
      type: Date,
      required: true
    }
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, getters: true },
    toObject: { virtuals: true, getters: true }
  }
);

profosmotrRecordSchema.virtual('id').get(function (this: IProfosmotrRecord & { _id: Types.ObjectId }) {
  return this._id.toHexString();
});

profosmotrRecordSchema.index({ organizationRef: 1, externalRef: 1 }, { unique: true });
profosmotrRecordSchema.index({ user: 1 });
profosmotrRecordSchema.index({ normalizedFullName: 1, birthday: 1 });

export const ProfosmotrRecord = mongoose.model<IProfosmotrRecord>(
  'ProfosmotrRecord',
  profosmotrRecordSchema
);
