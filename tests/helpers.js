'use strict';

/** In-memory fake of newsletter/lambda/lib/aws.js: same surface, no AWS. */
function createFakeAws({ subscribers = { en: [], es: [] }, subscribed = [], quota = {} } = {}) {
  const items = new Map();
  const key = (pk, sk) => `${pk}|${sk}`;
  const sent = [];
  const files = {};
  const state = { failFor: new Set(), rejectFor: new Set(), throttleOnce: new Set() };

  const aws = {
    sent,
    files,
    items,
    state,
    secret: async () => 'test-secret',
    contacts: {
      isSubscribed: async (email) => subscribed.includes(email),
      subscribe: jest.fn(async (email, lang, attrs) => { aws.contacts.last = { email, lang, attrs }; }),
      remove: jest.fn(async () => {}),
      listConfirmed: async (lang) => subscribers[lang],
    },
    mail: {
      send: jest.fn(async (message) => {
        if (state.throttleOnce.has(message.to)) {
          state.throttleOnce.delete(message.to);
          throw Object.assign(new Error('slow down'), { name: 'TooManyRequestsException' });
        }
        if (state.rejectFor.has(message.to)) throw Object.assign(new Error('suppressed'), { name: 'MessageRejected' });
        if (state.failFor.has(message.to)) throw Object.assign(new Error('boom'), { name: 'InternalFailure' });
        sent.push(message);
        return 'id';
      }),
      quota: async () => ({ production: true, sendRate: 1000, remaining24h: 5000, ...quota }),
    },
    db: {
      putOnce: async (pk, sk, attrs) => {
        if (items.has(key(pk, sk))) return false;
        items.set(key(pk, sk), { pk, sk, ...attrs });
        return true;
      },
      get: async (pk, sk) => items.get(key(pk, sk)),
      remove: async (pk, sk) => { items.delete(key(pk, sk)); },
      update: async (pk, sk, attrs, expected) => {
        const current = items.get(key(pk, sk));
        if (expected !== undefined && (!current || current.updatedAt !== expected)) return false;
        items.set(key(pk, sk), { ...(current || { pk, sk }), ...attrs });
        return true;
      },
      incrementCapped: async (pk, sk, cap) => {
        const current = items.get(key(pk, sk)) || { count: 0 };
        if (current.count >= cap) return false;
        items.set(key(pk, sk), { pk, sk, count: current.count + 1 });
        return true;
      },
    },
    storage: { put: async (k, body) => { files[k] = body; } },
  };
  return aws;
}

const post = (slug, month, lang, extra = {}) => ({
  slug, type: 'post', title: `${slug} ${lang}`, description: `About ${slug}`, date: `${month}-10`, month,
  url: `https://www.playingaws.com${lang === 'es' ? '/es' : ''}/posts/${slug}/`, featured: false, ...extra,
});

const experiment = (id, month, lang, extra = {}) => ({
  id, month, kind: 'experiment', status: 'testing', title: `${id} ${lang}`, summary: `Summary ${id} ${lang}`, link: null, related_post: null, ...extra,
});

function createContent({ en = [], es = [], experiments = [] } = {}) {
  return {
    en: { lang: 'en', items: en, experiments: experiments.map((e) => experiment(e.id, e.month, 'en', e)) },
    es: { lang: 'es', items: es, experiments: experiments.map((e) => experiment(e.id, e.month, 'es', e)) },
  };
}

const okFetch = (content) => async (url, options = {}) => {
  if (url.endsWith('/es/newsletter/content.json')) return { ok: true, json: async () => content.es };
  if (url.endsWith('/newsletter/content.json')) return { ok: true, json: async () => content.en };
  return { ok: !String(url).includes('broken'), status: 200, method: options.method };
};

module.exports = { createFakeAws, createContent, post, experiment, okFetch };
