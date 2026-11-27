import path from 'path';
import { GrpcObject, loadPackageDefinition } from '@grpc/grpc-js';
import { Options, loadSync } from '@grpc/proto-loader';

const PROTO_LOADER_OPTIONS: Options = {
  keepCase: false,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true
};

export const loadGrpcPackage = (protoFileName: string): GrpcObject => {
  const absolutePath = path.join(__dirname, 'proto', protoFileName);
  const packageDefinition = loadSync(absolutePath, PROTO_LOADER_OPTIONS);
  return loadPackageDefinition(packageDefinition);
};
