'use strict';

const config = require('./lib/config');
const { sign, emailHash } = require('./lib/tokens');
const { previousMonth, isMonth, buildEdition } = require('./lib/content');
const { renderDigest } = require('./lib/render');
const { checkRendered, extractLinks, findBrokenLinks } = require('./lib/validate');

const MODES = ['send', 'dry-run', 'test'];
const MAX_SEND_ATTEMPTS = 4;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isThrottle = (error) => ['TooManyRequestsException', 'ThrottlingException', 'Throttling'].includes(error.name);
const isRejection = (error) => error.name === 'MessageRejected';

async function loadContent(env, fetchFn) {
  const content = {};
  for (const lang of config.LANGS) {
    const url = `${env.SITE_URL}${lang === 'es' ? '/es' : ''}/newsletter/content.json`;
    const response = await fetchFn(url);
    if (!response.ok) throw new Error(`content file not available (${response.status}): ${url}`);
    content[lang] = await response.json();
  }
  return content;
}

function createDigest({ aws, env, fetchFn = fetch, sleep = defaultSleep, now = () => new Date() }) {
  const log = (event) => console.log(JSON.stringify(event));

  const unsubscribeLinks = async (email, lang) => {
    const token = sign({ p: 'unsubscribe', e: email }, await aws.secret());
    return {
      page: `${env.SITE_URL}${lang === 'es' ? '/es' : ''}/newsletter/?unsubscribe=${token}`,
      headers: [
        { Name: 'List-Unsubscribe', Value: `<${env.API_URL}/unsubscribe?t=${token}>` },
        { Name: 'List-Unsubscribe-Post', Value: 'List-Unsubscribe=One-Click' },
      ],
    };
  };

  async function notifyOwner(subject, lines) {
    if (!env.OWNER_EMAIL) return;
    try {
      const text = lines.join('\n');
      await aws.mail.send({ to: env.OWNER_EMAIL, subject, text, html: `<pre>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`, configSet: false });
    } catch (error) {
      log({ level: 'warn', message: 'owner notification failed', error: error.message });
    }
  }

  async function saveCopy(month, edition, renders) {
    const base = `editions/${month}`;
    await aws.storage.put(`${base}/edition.json`, JSON.stringify(edition, null, 2), 'application/json');
    for (const lang of config.LANGS) {
      await aws.storage.put(`${base}/${lang}.html`, renders[lang].html, 'text/html; charset=utf-8');
      await aws.storage.put(`${base}/${lang}.txt`, renders[lang].text, 'text/plain; charset=utf-8');
    }
  }

  /** Takes the edition lock. Refuses when the month was already sent or another run is active. */
  async function acquireLock(month) {
    const pk = `EDITION#${month}`;
    const stamp = now().getTime();
    const current = await aws.db.get(pk, 'META');
    if (!current) {
      return (await aws.db.putOnce(pk, 'META', { status: 'SENDING', updatedAt: stamp })) ? { ok: true } : { ok: false, reason: 'in-progress' };
    }
    if (current.status === 'SENT') return { ok: false, reason: 'already-sent' };
    if (current.status === 'SENDING' && stamp - current.updatedAt < config.EDITION_LOCK_STALE_MS) return { ok: false, reason: 'in-progress' };
    const taken = await aws.db.update(pk, 'META', { status: 'SENDING', updatedAt: stamp }, current.updatedAt);
    return taken ? { ok: true } : { ok: false, reason: 'in-progress' };
  }

  const setStatus = (month, status, extra = {}) => aws.db.update(`EDITION#${month}`, 'META', { status, updatedAt: now().getTime(), ...extra });

  async function sendOne({ email, lang, edition, prefix = '' }) {
    const { page, headers } = await unsubscribeLinks(email, lang);
    const rendered = renderDigest(edition, lang, { unsubscribeUrl: page });
    for (let attempt = 0; ; attempt += 1) {
      try {
        await aws.mail.send({ to: email, subject: `${prefix}${rendered.subject}`, html: rendered.html, text: rendered.text, headers });
        return;
      } catch (error) {
        if (!isThrottle(error) || attempt + 1 >= MAX_SEND_ATTEMPTS) throw error;
        await sleep(1000 * 2 ** attempt);
      }
    }
  }

  async function sendEdition(month, edition, summary) {
    const lock = await acquireLock(month);
    if (!lock.ok) return { ...summary, status: lock.reason };

    try {
      const recipients = {};
      for (const lang of config.LANGS) recipients[lang] = await aws.contacts.listConfirmed(lang);
      const total = recipients.en.length + recipients.es.length;
      const cap = Number(env.MAX_RECIPIENTS || 2000);
      if (total > cap) throw new Error(`recipient count ${total} exceeds MAX_RECIPIENTS ${cap}`);
      const quota = await aws.mail.quota();
      if (total > quota.remaining24h) throw new Error(`recipient count ${total} exceeds the remaining 24h SES quota ${quota.remaining24h}`);

      const result = { sent: { en: 0, es: 0 }, rejected: 0, failed: 0, alreadySent: 0 };
      const pause = Math.ceil(1000 / Math.max(quota.sendRate, 1));
      for (const lang of config.LANGS) {
        for (const email of recipients[lang]) {
          const hash = emailHash(email);
          const fresh = await aws.db.putOnce(`EDITION#${month}`, `R#${hash}`, { lang, at: now().toISOString() }, config.RECIPIENT_RECORD_TTL_SECONDS);
          if (!fresh) {
            result.alreadySent += 1;
            continue;
          }
          try {
            await sendOne({ email, lang, edition });
            result.sent[lang] += 1;
          } catch (error) {
            if (isRejection(error)) {
              result.rejected += 1; // suppressed or unverified address: never retried
              log({ level: 'warn', message: 'rejected', recipient: hash, error: error.message });
            } else {
              result.failed += 1;
              await aws.db.remove(`EDITION#${month}`, `R#${hash}`); // lets a re-run try this recipient again
              log({ level: 'error', message: 'send failed', recipient: hash, error: error.message });
            }
          }
          await sleep(pause);
        }
      }

      const status = result.failed ? 'FAILED' : 'SENT';
      await setStatus(month, status, { sent: result.sent, rejected: result.rejected, failed: result.failed, finishedAt: now().toISOString() });
      await aws.storage.put(`editions/${month}/result.json`, JSON.stringify({ month, status, ...result }, null, 2), 'application/json');
      log({ level: 'info', message: 'edition finished', month, status, ...result });
      await notifyOwner(`PlayingAWS Digest ${month}: ${status}`, [JSON.stringify({ month, status, ...result }, null, 2), '', 'Detail: s3://' + env.BUCKET + `/editions/${month}/`]);
      if (result.failed) throw new Error(`${result.failed} recipients failed; re-run to retry only those`);
      return { ...summary, status, ...result };
    } catch (error) {
      await setStatus(month, 'FAILED', { error: error.message });
      await notifyOwner(`PlayingAWS Digest ${month}: FAILED`, [error.message]);
      throw error;
    }
  }

  return async function run(event = {}) {
    const mode = event.mode || 'send';
    if (!MODES.includes(mode)) throw new Error(`invalid mode: ${mode}`);
    const month = event.month || previousMonth(now());
    if (!isMonth(month)) throw new Error(`invalid month: ${month}`);
    if (mode === 'test' && !event.to) throw new Error('mode "test" needs "to": the verified address that receives the test');

    // Test mode can take the content in the event (e.g. from a local build) before the blog is deployed.
    const localContent = mode === 'test' ? event.content : undefined;
    const content = localContent || (await loadContent(env, fetchFn));
    const edition = buildEdition(content, month);
    const summary = { mode, month, warnings: edition.warnings };

    if (edition.empty) {
      if (mode === 'send') {
        const current = await aws.db.get(`EDITION#${month}`, 'META');
        if (current?.status === 'SENT') return { ...summary, status: 'already-sent' };
        await aws.db.update(`EDITION#${month}`, 'META', { status: 'SKIPPED', updatedAt: now().getTime() });
        await notifyOwner(`PlayingAWS Digest ${month}: skipped`, ['No articles, tutorials or public experiments for this month. Nothing was sent.']);
      }
      log({ level: 'info', message: 'no content, nothing sent', month, mode });
      return { ...summary, status: 'skipped-no-content' };
    }

    const renders = {};
    const problems = [];
    for (const lang of config.LANGS) {
      renders[lang] = renderDigest(edition, lang, { unsubscribeUrl: `${env.SITE_URL}${lang === 'es' ? '/es' : ''}/newsletter/` });
      problems.push(...checkRendered(renders[lang], lang));
    }
    const links = [...new Set(config.LANGS.flatMap((lang) => extractLinks(renders[lang].html)))];
    const broken = localContent ? [] : await findBrokenLinks(links, fetchFn);
    problems.push(...broken.map((url) => `broken link: ${url}`));
    Object.assign(summary, { links: links.length, problems });
    if (problems.length) {
      if (mode === 'send') await notifyOwner(`PlayingAWS Digest ${month}: blocked by validation`, problems);
      if (mode === 'send') throw new Error(`edition ${month} failed validation: ${problems.join('; ')}`);
      return { ...summary, status: 'invalid' };
    }

    if (mode !== 'test') await saveCopy(month, edition, renders);

    if (mode === 'dry-run') {
      const counts = {};
      for (const lang of config.LANGS) counts[lang] = (await aws.contacts.listConfirmed(lang)).length;
      return { ...summary, status: 'valid', recipients: counts, savedTo: `s3://${env.BUCKET}/editions/${month}/` };
    }

    if (mode === 'test') {
      for (const lang of config.LANGS) await sendOne({ email: event.to, lang, edition, prefix: `[TEST ${lang.toUpperCase()}] ` });
      return { ...summary, status: 'test-sent', to: event.to };
    }

    return sendEdition(month, edition, summary);
  };
}

const env = process.env;
let instance;
exports.handler = (event) => {
  if (!instance) {
    const { createAws } = require('./lib/aws');
    instance = createDigest({ aws: createAws(env), env });
  }
  return instance(event);
};
exports.createDigest = createDigest;
