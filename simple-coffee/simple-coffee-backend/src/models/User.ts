import mongoose, { Document, Schema, PopulatedDoc, Types } from 'mongoose';
import bcrypt from 'bcryptjs';
import { ICoffeeShop } from './CoffeeShop';
import { UserRole } from '../utils/roles';
import { getPersonNameWithFallback, splitMoodleFullName } from '../utils/personName';
import {
  decryptPersonalDate,
  decryptPersonalText,
  encryptPersonalDate,
  encryptPersonalText
} from '../utils/personalDataCrypto';

const USER_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeFullNameValue = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.replace(/\s+/g, ' ').trim();
};

const composeFullNameFromParts = (
  lastName: unknown,
  firstName: unknown,
  patronymic: unknown
): string => {
  return [lastName, firstName, patronymic]
    .filter((part): part is string => typeof part === 'string' && Boolean(part.trim()))
    .map((part) => part.trim())
    .join(' ')
    .trim();
};

const encryptFullNameValue = (value: unknown): string | null | undefined => {
  return encryptPersonalText(value, { collapseWhitespace: true });
};

const USER_PERSONAL_TEXT_FIELDS = [
  'fullName',
  'lastName',
  'firstName',
  'patronymic',
  'phone',
  'medicalBookNumber',
  'staffComment'
] as const;

const encryptUserPersonalValue = (field: (typeof USER_PERSONAL_TEXT_FIELDS)[number] | 'birthDate', value: unknown) => {
  if (field === 'birthDate') {
    return encryptPersonalDate(value);
  }

  return encryptPersonalText(value, {
    collapseWhitespace: field === 'fullName'
  });
};

const encryptUserPersonalFields = (target: {
  get: (path: string) => unknown;
  set: (path: string, value: unknown) => void;
  isModified: (path: string) => boolean;
  isNew?: boolean;
}): void => {
  const shouldEncryptAll = Boolean(target.isNew);

  for (const field of [...USER_PERSONAL_TEXT_FIELDS, 'birthDate'] as const) {
    if (!shouldEncryptAll && !target.isModified(field)) {
      continue;
    }

    const encryptedValue = encryptUserPersonalValue(field, target.get(field));
    target.set(field, encryptedValue);
  }
};

const encryptUpdateContainer = (container: Record<string, unknown>): void => {
  for (const field of [...USER_PERSONAL_TEXT_FIELDS, 'birthDate'] as const) {
    if (Object.prototype.hasOwnProperty.call(container, field)) {
      container[field] = encryptUserPersonalValue(field, container[field]);
    }
  }
};

const encryptUserUpdatePayload = (update: Record<string, unknown>): Record<string, unknown> => {
  encryptUpdateContainer(update);

  for (const operator of ['$set', '$setOnInsert'] as const) {
    const nested = update[operator];
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      encryptUpdateContainer(nested as Record<string, unknown>);
    }
  }

  return update;
};

export interface IUserMedicalCertificate {
  name: string;
  expiresAt: Date;
}

export interface IUser extends Document {
  id: string;
  email: string;
  password?: string;
  moodleId?: number;
  fullName: string;
  lastName?: string | null;
  firstName?: string | null;
  patronymic?: string | null;
  birthDate?: Date | null;
  phone?: string | null;
  medicalBookNumber?: string | null;
  role: UserRole;
  coffeeShop: PopulatedDoc<ICoffeeShop & Document> | Types.ObjectId | null;
  hourlyRate: number;
  employmentDate?: Date | null;
  adaptationCompletedAt?: Date | null;
  trainingCenterStartedAt?: Date | null;
  trainingCenterCompletedAt?: Date | null;
  medicalExamExpiresAt?: Date | null;
  medicalBookStatus?: 'Пройден' | 'Выдано направление' | 'Просрочен' | 'Сан.Минимум' | null;
  medicalReminderDays: number;
  medicalCertificates: IUserMedicalCertificate[];
  terminationDate?: Date | null;
  employmentStatus?: string | null;
  staffComment?: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;

  comparePassword(candidatePassword: string): Promise<boolean>;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: false,
      lowercase: true,
      trim: true,
      match: [USER_EMAIL_REGEX, 'Please enter a valid email']
    },
    moodleId: {
      type: Number,
      unique: true,
      sparse: true
    },
    password: {
      type: String,
      required: false,
      minlength: [6, 'Password must be at least 6 characters'],
      select: false
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      get: decryptPersonalText
    } as any,
    lastName: {
      type: String,
      required: false,
      get: decryptPersonalText
    } as any,
    firstName: {
      type: String,
      required: false,
      get: decryptPersonalText
    } as any,
    patronymic: {
      type: String,
      required: false,
      get: decryptPersonalText
    } as any,
    birthDate: {
      type: String,
      required: false,
      get: decryptPersonalDate
    } as any,
    phone: {
      type: String,
      required: false,
      get: decryptPersonalText
    } as any,
    medicalBookNumber: {
      type: String,
      required: false,
      get: decryptPersonalText
    } as any,
    role: {
      type: String,
      enum: ['barista', 'manager', 'supervisor', 'admin'],
      required: [true, 'Role is required']
    },
    coffeeShop: {
      type: Schema.Types.ObjectId,
      ref: 'CoffeeShop',
      required: false
    },
    hourlyRate: {
      type: Number,
      required: [true, 'Hourly rate is required'],
      min: [0, 'Hourly rate cannot be negative']
    },
    employmentDate: {
      type: Date,
      required: false
    },
    adaptationCompletedAt: {
      type: Date,
      required: false
    },
    trainingCenterStartedAt: {
      type: Date,
      required: false
    },
    trainingCenterCompletedAt: {
      type: Date,
      required: false
    },
    medicalExamExpiresAt: {
      type: Date,
      required: false
    },
    medicalBookStatus: {
      type: String,
      required: false,
      enum: ['Пройден', 'Выдано направление', 'Просрочен', 'Сан.Минимум']
    },
    medicalReminderDays: {
      type: Number,
      min: [1, 'medicalReminderDays must be at least 1 day'],
      max: [365, 'medicalReminderDays cannot exceed 365 days'],
      default: 14
    },
    medicalCertificates: {
      type: [
        {
          name: {
            type: String,
            required: [true, 'Medical certificate name is required'],
            trim: true,
            maxlength: [120, 'Medical certificate name cannot exceed 120 characters']
          },
          expiresAt: {
            type: Date,
            required: [true, 'Medical certificate date is required']
          }
        }
      ],
      default: []
    },
    terminationDate: {
      type: Date,
      required: false
    },
    employmentStatus: {
      type: String,
      required: false,
      trim: true,
      maxlength: [100, 'Employment status cannot exceed 100 characters']
    },
    staffComment: {
      type: String,
      required: false,
      get: decryptPersonalText
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, getters: true },
    toObject: { virtuals: true, getters: true }
  }
);

userSchema.virtual('id').get(function (this: IUser & { _id: Types.ObjectId }) {
  return this._id.toHexString();
});

userSchema.pre('save', function (this: IUser, next) {
  try {
    encryptUserPersonalFields(this as any);
    next();
  } catch (error: any) {
    next(error);
  }
});

userSchema.pre('save', async function (this: IUser, next) {
  if (!this.password || !this.isModified('password')) return next();

  try {
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error: any) {
    next(error);
  }
});

for (const hook of ['updateOne', 'findOneAndUpdate', 'updateMany', 'findByIdAndUpdate'] as const) {
  userSchema.pre(hook as any, function (this: any, next: (error?: any) => void) {
    try {
      const update = this.getUpdate();
      if (update && typeof update === 'object') {
        this.setUpdate(encryptUserUpdatePayload(update as Record<string, unknown>));
      }
      next();
    } catch (error: any) {
      next(error);
    }
  });
}

userSchema.pre('validate', function (this: IUser, next) {
  const normalizedFullName = normalizeFullNameValue(this.fullName);
  const fullNameChanged = this.isModified('fullName');
  const namePartsChanged =
    this.isModified('lastName') || this.isModified('firstName') || this.isModified('patronymic');

  const nameParts = namePartsChanged
    ? getPersonNameWithFallback(
        normalizedFullName,
        this.lastName,
        this.firstName,
        this.patronymic
      )
    : fullNameChanged
      ? splitMoodleFullName(normalizedFullName)
      : getPersonNameWithFallback(
          normalizedFullName,
          this.lastName,
          this.firstName,
          this.patronymic
        );
  const syncedFullName = composeFullNameFromParts(
    nameParts.lastName,
    nameParts.firstName,
    nameParts.patronymic
  );

  this.lastName = nameParts.lastName;
  this.firstName = nameParts.firstName;
  this.patronymic = nameParts.patronymic;
  this.fullName = syncedFullName || normalizedFullName;

  next();
});

userSchema.methods.comparePassword = async function (candidatePassword: string): Promise<boolean> {
  if (!this.password) {
    return false;
  }

  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.index({ coffeeShop: 1 });
userSchema.index(
  { email: 1 },
  {
    unique: true,
    partialFilterExpression: {
      email: { $type: 'string', $gt: '' }
    }
  }
);
userSchema.index({ role: 1 });
userSchema.index({ isActive: 1 });
userSchema.index({ terminationDate: 1 });
userSchema.index({ medicalExamExpiresAt: 1 });

export const User = mongoose.model<IUser>('User', userSchema);
