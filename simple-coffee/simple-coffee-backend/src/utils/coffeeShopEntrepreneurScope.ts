import { Types } from 'mongoose';
import { normalizeCoffeeShopEntrepreneurName } from '../models/CoffeeShopEntrepreneur';

export interface CoffeeShopEntrepreneurScopeSource {
  _id?: unknown;
  id?: unknown;
  individualEntrepreneurId?: unknown;
  individualEntrepreneur?: unknown;
}

const extractId = (value: unknown): string => {
  if (!value) {
    return '';
  }

  if (typeof value === 'string') {
    return value.trim();
  }

  if (value instanceof Types.ObjectId) {
    return value.toHexString();
  }

  if (typeof value === 'object') {
    const record = value as { id?: unknown; _id?: unknown; toHexString?: () => string };
    if (typeof record.id === 'string' && record.id.trim()) {
      return record.id.trim();
    }

    if (typeof record._id === 'string' && record._id.trim()) {
      return record._id.trim();
    }

    if (record._id instanceof Types.ObjectId) {
      return record._id.toHexString();
    }

    if (typeof record.toHexString === 'function') {
      return record.toHexString();
    }
  }

  return String(value).trim();
};

const normalizeDisplayName = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.replace(/\s+/g, ' ').trim();
};

export const getSharedCoffeeShopIdsByEntrepreneur = (
  coffeeShops: CoffeeShopEntrepreneurScopeSource[],
  targetCoffeeShopId: string
): string[] => {
  const normalizedTargetId = extractId(targetCoffeeShopId);
  if (!normalizedTargetId) {
    return [];
  }

  const targetShop = coffeeShops.find((shop) => extractId(shop) === normalizedTargetId);
  if (!targetShop) {
    return [];
  }

  const targetEntrepreneurId = extractId(targetShop.individualEntrepreneurId);
  const targetEntrepreneurName = normalizeCoffeeShopEntrepreneurName(
    normalizeDisplayName(targetShop.individualEntrepreneur)
  );

  const matchingIds = coffeeShops
    .filter((shop) => {
      const shopId = extractId(shop);
      if (!shopId) {
        return false;
      }

      if (shopId === normalizedTargetId) {
        return true;
      }

      const shopEntrepreneurId = extractId(shop.individualEntrepreneurId);
      const shopEntrepreneurName = normalizeCoffeeShopEntrepreneurName(
        normalizeDisplayName(shop.individualEntrepreneur)
      );

      if (targetEntrepreneurId && shopEntrepreneurId && shopEntrepreneurId === targetEntrepreneurId) {
        return true;
      }

      if (targetEntrepreneurName && shopEntrepreneurName && shopEntrepreneurName === targetEntrepreneurName) {
        return true;
      }

      return false;
    })
    .map((shop) => extractId(shop))
    .filter((id): id is string => Boolean(id));

  return Array.from(new Set(matchingIds.length > 0 ? matchingIds : [normalizedTargetId]));
};
