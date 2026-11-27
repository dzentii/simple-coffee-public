#!/usr/bin/env node

const { createCipheriv, createHash, randomBytes } = require('crypto');

const getArgValue = (name) => {
  const index = process.argv.indexOf(name);
  if (index === -1) {
    return '';
  }

  return process.argv[index + 1] || '';
};

const token = getArgValue('--token') || process.env.MOODLE_SERVICE_TOKEN || '';
const secretKey = getArgValue('--key') || process.env.MOODLE_SERVICE_TOKEN_KEY || '';

if (!token || !secretKey) {
  console.error(
    'Usage: node scripts/encrypt-moodle-token.js --token "<moodle_service_token>" --key "<encryption_key>"'
  );
  process.exit(1);
}

const iv = randomBytes(12);
const key = createHash('sha256').update(secretKey).digest();

const cipher = createCipheriv('aes-256-gcm', key, iv);
const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
const authTag = cipher.getAuthTag();

const encryptedValue = `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;

console.log('MOODLE_SERVICE_TOKEN_ENCRYPTED=' + encryptedValue);
