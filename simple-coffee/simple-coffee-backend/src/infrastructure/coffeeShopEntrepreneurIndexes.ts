import { CoffeeShopEntrepreneur } from '../models/CoffeeShopEntrepreneur';
import { logger } from '../utils/logger';

let coffeeShopEntrepreneurIndexSyncPromise: Promise<void> | null = null;

export const syncCoffeeShopEntrepreneurIndexes = async (): Promise<void> => {
	if (!coffeeShopEntrepreneurIndexSyncPromise) {
		coffeeShopEntrepreneurIndexSyncPromise = (async () => {
			logger.info('coffee_shop_entrepreneur_indexes_sync_start');
			await CoffeeShopEntrepreneur.syncIndexes();
			logger.info('coffee_shop_entrepreneur_indexes_sync_done');
		})().finally(() => {
			coffeeShopEntrepreneurIndexSyncPromise = null;
		});
	}

	await coffeeShopEntrepreneurIndexSyncPromise;
};
