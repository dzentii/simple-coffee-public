import { Shift } from '../models/Shift';
import { logger } from '../utils/logger';

let shiftIndexSyncPromise: Promise<void> | null = null;

export const syncShiftIndexes = async (): Promise<void> => {
    if (!shiftIndexSyncPromise) {
        shiftIndexSyncPromise = (async () => {
            logger.info('shift_indexes_sync_start');
            await Shift.syncIndexes();
            logger.info('shift_indexes_sync_done');
        })().finally(() => {
            shiftIndexSyncPromise = null;
        });
    }

    await shiftIndexSyncPromise;
};
