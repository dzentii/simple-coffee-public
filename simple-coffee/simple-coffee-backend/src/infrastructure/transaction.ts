import { ClientSession } from 'mongoose';
import { mongoose } from './mongo';

export const withMongoTransaction = async <T>(
  operation: (session: ClientSession) => Promise<T>
): Promise<T> => {
  const session = await mongoose.startSession();

  try {
    let result!: T;

    await session.withTransaction(async () => {
      result = await operation(session);
    });

    return result as T;
  } finally {
    await session.endSession();
  }
};
