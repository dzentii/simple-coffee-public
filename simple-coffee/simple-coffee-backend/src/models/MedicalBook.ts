import mongoose, { Document, Schema, Types } from 'mongoose';
import { IUser } from './User';
import type { IProfosmotrRecord } from './ProfosmotrRecord';
import { decryptPersonalDate, decryptPersonalText } from '../utils/personalDataCrypto';

export interface IExternalProfosmotrSnapshot {
  sourceRecord?: Types.ObjectId | IProfosmotrRecord | null;
  organizationRef?: string | null;
  organizationName?: string | null;
  department?: string | null;
  examDate?: Date | null;
  status?: string | null;
  type?: string | null;
  birthday?: Date | null;
  birthdayRaw?: string | null;
  syncedAt?: Date | null;
}

export interface IMedicalBook extends Document {
  id: string;
  user: Types.ObjectId | IUser;
  admissionAt?: Date | null;
  fluorographyAt?: Date | null;
  therapistAt?: Date | null;
  dermatovenerologistAt?: Date | null;
  syphilisAt?: Date | null;
  lorAt?: Date | null;
  dentistAt?: Date | null;
  bacAnalysisAt?: Date | null;
  typhoidAt?: Date | null;
  helminthsAt?: Date | null;
  staphylococcusAt?: Date | null;
  sanMinimumAt?: Date | null;
  externalProfosmotr?: IExternalProfosmotrSnapshot | null;
  createdAt: Date;
  updatedAt: Date;
}

const externalProfosmotrSnapshotSchema = new Schema<IExternalProfosmotrSnapshot>(
  {
    sourceRecord: {
      type: Schema.Types.ObjectId,
      ref: 'ProfosmotrRecord',
      required: false,
      default: null
    },
    organizationRef: {
      type: String,
      required: false,
      trim: true,
      default: null
    },
    organizationName: {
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
    examDate: {
      type: Date,
      required: false,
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
    syncedAt: {
      type: Date,
      required: false,
      default: null
    }
  },
  {
    _id: false,
    id: false
  }
);

const medicalBookSchema = new Schema<IMedicalBook>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true
    },
    admissionAt: {
      type: Date,
      required: false,
      default: null
    },
    fluorographyAt: {
      type: Date,
      required: false,
      default: null
    },
    therapistAt: {
      type: Date,
      required: false,
      default: null
    },
    dermatovenerologistAt: {
      type: Date,
      required: false,
      default: null
    },
    syphilisAt: {
      type: Date,
      required: false,
      default: null
    },
    lorAt: {
      type: Date,
      required: false,
      default: null
    },
    dentistAt: {
      type: Date,
      required: false,
      default: null
    },
    bacAnalysisAt: {
      type: Date,
      required: false,
      default: null
    },
    typhoidAt: {
      type: Date,
      required: false,
      default: null
    },
    helminthsAt: {
      type: Date,
      required: false,
      default: null
    },
    staphylococcusAt: {
      type: Date,
      required: false,
      default: null
    },
    sanMinimumAt: {
      type: Date,
      required: false,
      default: null
    },
    externalProfosmotr: {
      type: externalProfosmotrSnapshotSchema,
      required: false,
      default: null
    }
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, getters: true },
    toObject: { virtuals: true, getters: true }
  }
);

medicalBookSchema.virtual('id').get(function (this: IMedicalBook & { _id: Types.ObjectId }) {
  return this._id.toHexString();
});

export const MedicalBook = mongoose.model<IMedicalBook>('MedicalBook', medicalBookSchema);
