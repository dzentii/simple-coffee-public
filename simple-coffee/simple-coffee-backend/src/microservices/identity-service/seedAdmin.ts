import { User } from '../../models/User';
import { logger } from '../../utils/logger';

export const ensureAdminUser = async () => {
  if (process.env.SEED_ADMIN_ON_START !== 'true') {
    logger.info('seed_admin_skipped');
    return;
  }

  const email = process.env.SEED_ADMIN_EMAIL?.trim();
  const passwordHash = process.env.SEED_ADMIN_PASSWORD_HASH?.trim();
  const fullName = process.env.SEED_ADMIN_FULL_NAME?.trim() || 'Администратор';
  if (!email || !passwordHash || !/^\$2[aby]\$\d{2}\$[A-Za-z0-9./]{53}$/.test(passwordHash)) {
    throw new Error('Admin seed requires SEED_ADMIN_EMAIL and a valid SEED_ADMIN_PASSWORD_HASH');
  }

  const now = new Date();

  const result = await User.collection.updateOne(
    { email },
    {
      $setOnInsert: {
        email,
        password: passwordHash,
        fullName,
        role: 'admin',
        coffeeShop: null,
        hourlyRate: 0,
        isActive: true,
        createdAt: now,
        updatedAt: now
      }
    },
    { upsert: true }
  );

  if (result.upsertedCount > 0) {
    logger.info('seed_admin_created', { email });
  } else {
    logger.info('seed_admin_exists', { email });
  }
};
