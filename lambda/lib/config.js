'use strict';

const SITE_URL = 'https://www.playingaws.com';
const LANGS = ['en', 'es'];
const TIME_ZONE = 'Europe/Madrid';

/** Topic names in the SES Contact List: the language is the subscription topic. */
const TOPIC_BY_LANG = { en: 'monthly-digest-en', es: 'monthly-digest-es' };

const MAX_POSTS = 8;
const MAX_EXPERIMENTS = 4;
const MAX_NEXT = 2;
const DESCRIPTION_MAX_CHARS = 220;

const CONFIRM_TOKEN_TTL_MS = 72 * 60 * 60 * 1000;
const SUBSCRIBE_COOLDOWN_SECONDS = 24 * 60 * 60;
const EDITION_LOCK_STALE_MS = 16 * 60 * 1000;
const RECIPIENT_RECORD_TTL_SECONDS = 400 * 24 * 60 * 60;

const CONSENT_VERSION = 'v1';

module.exports = {
  SITE_URL,
  LANGS,
  TIME_ZONE,
  TOPIC_BY_LANG,
  MAX_POSTS,
  MAX_EXPERIMENTS,
  MAX_NEXT,
  DESCRIPTION_MAX_CHARS,
  CONFIRM_TOKEN_TTL_MS,
  SUBSCRIBE_COOLDOWN_SECONDS,
  EDITION_LOCK_STALE_MS,
  RECIPIENT_RECORD_TTL_SECONDS,
  CONSENT_VERSION,
};
