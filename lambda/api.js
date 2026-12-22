'use strict';

const config = require('./lib/config');
const { sign, verify, normalizeEmail, isValidEmail, emailHash } = require('./lib/tokens');
const { renderConfirmation } = require('./lib/render');

const HOURLY_CONFIRMATION_CAP = Number(process.env.HOURLY_CONFIRMATION_CAP || 40);

const json = (statusCode, code) => ({
  statusCode,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify({ code }),
});

function parseBody(event) {
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body || '';
  if (raw.length > 4096) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return Object.fromEntries(new URLSearchParams(raw));
  }
}

const pagePrefix = (lang) => (lang === 'es' ? '/es' : '');

function createHandler({ aws, env, now = () => Date.now() }) {
  async function subscribe(body) {
    const email = normalizeEmail(body.email);
    const lang = config.LANGS.includes(body.lang) ? body.lang : null;
    if (!isValidEmail(email) || !lang || body.consent !== true) return json(400, 'invalid');
    if (body.website) return json(200, 'ok'); // honeypot: bots fill hidden fields

    const hash = emailHash(email);
    if (await aws.contacts.isSubscribed(email)) return json(200, 'ok');
    // The same answer whether or not we send anything, so the form reveals nothing about who is subscribed.
    if (!(await aws.db.putOnce(`COOLDOWN#${hash}`, 'SUBSCRIBE', {}, config.SUBSCRIBE_COOLDOWN_SECONDS))) return json(200, 'ok');
    const hour = new Date(now()).toISOString().slice(0, 13);
    if (!(await aws.db.incrementCapped(`RATE#${hour}`, 'CONFIRMATIONS', HOURLY_CONFIRMATION_CAP, 2 * 3600))) {
      await aws.db.remove(`COOLDOWN#${hash}`, 'SUBSCRIBE');
      return json(429, 'busy');
    }

    const token = sign({ p: 'confirm', e: email, l: lang, exp: now() + config.CONFIRM_TOKEN_TTL_MS }, await aws.secret());
    const rendered = renderConfirmation(lang, `${env.SITE_URL}${pagePrefix(lang)}/newsletter/?confirm=${token}`);
    try {
      await aws.mail.send({ to: email, ...rendered });
    } catch (error) {
      await aws.db.remove(`COOLDOWN#${hash}`, 'SUBSCRIBE'); // do not lock the address out when the email was not sent
      throw error;
    }
    return json(200, 'ok');
  }

  async function confirm(body) {
    const payload = verify(body.token, await aws.secret(), now());
    if (!payload || payload.p !== 'confirm' || !config.LANGS.includes(payload.l)) return json(400, 'expired');
    await aws.contacts.subscribe(payload.e, payload.l, { confirmedAt: new Date(now()).toISOString(), consent: config.CONSENT_VERSION, source: 'web' });
    return json(200, 'ok');
  }

  async function unsubscribe(body) {
    const payload = verify(body.token, await aws.secret(), now());
    if (!payload || payload.p !== 'unsubscribe') return json(400, 'invalid');
    await aws.contacts.remove(payload.e);
    return json(200, 'ok');
  }

  return async function handler(event) {
    const method = event.requestContext?.http?.method;
    const path = event.rawPath || '';
    try {
      const body = { ...parseBody(event), ...(event.queryStringParameters?.t && { token: event.queryStringParameters.t }) };
      if (method !== 'POST') return json(405, 'method');
      if (path.endsWith('/subscribe')) return await subscribe(body);
      if (path.endsWith('/confirm')) return await confirm(body);
      if (path.endsWith('/unsubscribe')) return await unsubscribe(body);
      return json(404, 'not-found');
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', route: path, message: error.message, name: error.name }));
      return json(500, 'error');
    }
  };
}

const env = process.env;
let handlerInstance;
exports.handler = (event) => {
  if (!handlerInstance) {
    const { createAws } = require('./lib/aws');
    handlerInstance = createHandler({ aws: createAws(env), env });
  }
  return handlerInstance(event);
};
exports.createHandler = createHandler;
