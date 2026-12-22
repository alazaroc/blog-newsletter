'use strict';

const crypto = require('crypto');

function hmac(body, secret) {
  return crypto.createHmac('sha256', secret).update(body).digest('base64url');
}

/** Signs a JSON payload: `<base64url body>.<base64url hmac>`. */
function sign(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${hmac(body, secret)}`;
}

/** Returns the payload when the signature is valid and not expired, otherwise null. */
function verify(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(hmac(body, secret));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

const EMAIL_PATTERN = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]{2,}$/;

function isValidEmail(email) {
  return email.length <= 254 && EMAIL_PATTERN.test(email);
}

/** Stable key for DynamoDB so raw addresses are never stored there. */
function emailHash(email) {
  return crypto.createHash('sha256').update(normalizeEmail(email)).digest('hex');
}

module.exports = { sign, verify, normalizeEmail, isValidEmail, emailHash };
