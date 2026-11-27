import mongoose, { Document, Schema, Types } from 'mongoose';
import { IUser } from './User';
import { IShift } from './Shift';
import { ICoffeeShop } from './CoffeeShop';

export type WorkAttendanceStatus = 'active' | 'completed';
export type WorkAttendanceCompletionSource = 'employee' | 'auto' | 'manager' | 'supervisor' | 'admin';

export interface IWorkAttendance extends Document {
  id: string;
  user: Types.ObjectId | IUser;
  shift: Types.ObjectId | IShift;
  coffeeShop: Types.ObjectId | ICoffeeShop;
  homeCoffeeShop?: Types.ObjectId | ICoffeeShop | null;
  scheduledDate: Date;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
  scheduledMinutes: number;
  actualStartAt: Date;
  actualEndAt?: Date | null;
  actualMinutes: number;
  lateMinutes: number;
  creditedMinutes: number;
  startIp?: string | null;
  endIp?: string | null;
  completionSource?: WorkAttendanceCompletionSource | null;
  status: WorkAttendanceStatus;
  createdAt: Date;
  updatedAt: Date;
}

const WorkAttendanceSchema = new Schema<IWorkAttendance>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    shift: { type: Schema.Types.ObjectId, ref: 'Shift', required: true, unique: true, index: true },
    coffeeShop: { type: Schema.Types.ObjectId, ref: 'CoffeeShop', required: true, index: true },
    homeCoffeeShop: { type: Schema.Types.ObjectId, ref: 'CoffeeShop', default: null, index: true },
    scheduledDate: { type: Date, required: true, index: true },
    scheduledStartAt: { type: Date, required: true },
    scheduledEndAt: { type: Date, required: true },
    scheduledMinutes: { type: Number, required: true, min: 0 },
    actualStartAt: { type: Date, required: true },
    actualEndAt: { type: Date, default: null },
    actualMinutes: { type: Number, required: true, default: 0, min: 0 },
    lateMinutes: { type: Number, required: true, default: 0, min: 0 },
    creditedMinutes: { type: Number, required: true, default: 0, min: 0 },
    startIp: { type: String, default: null, trim: true },
    endIp: { type: String, default: null, trim: true },
    completionSource: {
      type: String,
      enum: ['employee', 'auto', 'manager', 'supervisor', 'admin'],
      default: null
    },
    status: {
      type: String,
      enum: ['active', 'completed'],
      default: 'active',
      index: true
    }
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true
    },
    toObject: {
      virtuals: true
    }
  }
);

WorkAttendanceSchema.virtual('id').get(function (this: IWorkAttendance & { _id: Types.ObjectId }) {
  return this._id.toHexString();
});

WorkAttendanceSchema.index(
  { user: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'active' }
  }
);
WorkAttendanceSchema.index({ coffeeShop: 1, scheduledDate: 1 });
WorkAttendanceSchema.index({ homeCoffeeShop: 1, scheduledDate: 1 });

export const WorkAttendance = mongoose.model<IWorkAttendance>(
  'WorkAttendance',
  WorkAttendanceSchema
);
