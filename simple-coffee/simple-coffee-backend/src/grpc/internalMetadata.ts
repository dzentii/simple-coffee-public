import { Metadata } from '@grpc/grpc-js';
import {
  INTERNAL_SERVICE_TOKEN_HEADER,
  getExpectedInternalToken,
  isInternalTokenValid
} from '../microservices/common/internalToken';

const normalizeMetadataValue = (value: unknown): string | undefined => {
  if (typeof value === 'string') {
    return value;
  }

  if (Buffer.isBuffer(value)) {
    return value.toString('utf8');
  }

  return undefined;
};

export const createInternalServiceMetadata = (): Metadata => {
  const metadata = new Metadata();
  const token = getExpectedInternalToken();

  if (token) {
    metadata.set(INTERNAL_SERVICE_TOKEN_HEADER, token);
  }

  return metadata;
};

export const isInternalGrpcMetadataAuthorized = (metadata: Metadata): boolean => {
  const values = metadata.get(INTERNAL_SERVICE_TOKEN_HEADER);
  const token = values
    .map(normalizeMetadataValue)
    .find((value): value is string => typeof value === 'string' && value.length > 0);

  return isInternalTokenValid(token);
};
