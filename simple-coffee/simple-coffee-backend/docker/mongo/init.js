// Credentials and application administrators are configured outside the image.
// Replica-set initialization is handled by the mongo-rs-init Compose service.
for (const dbName of ["simple-coffee", "simple-coffee-identity"]) {
  const targetDb = db.getSiblingDB(dbName);
  targetDb.users.createIndex({ email: 1 }, { unique: true });
  targetDb.users.createIndex({ coffeeShop: 1 });
  targetDb.users.createIndex({ role: 1 });
  targetDb.users.createIndex({ isActive: 1 });
  targetDb.users.createIndex({ fullName: "text", email: "text" });
  targetDb.coffeeshops.createIndex({ managers: 1 });
  targetDb.coffeeshops.createIndex({ isActive: 1 });
}
