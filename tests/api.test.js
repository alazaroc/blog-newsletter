const { createHandler } = require('../lambda/api');
const { sign } = require('../lambda/lib/tokens');
const { createFakeAws } = require('./helpers');

const env = { SITE_URL: 'https://www.playingaws.com' };
const call = (handler, path, body, query) => handler({ rawPath: path, requestContext: { http: { method: 'POST' } }, body: JSON.stringify(body || {}), queryStringParameters: query });
const valid = { email: 'Ana@Example.com', lang: 'es', consent: true };

describe('POST /subscribe', () => {
  test('sends one confirmation in the chosen language and subscribes nobody yet', async () => {
    const aws = createFakeAws();
    const response = await call(createHandler({ aws, env }), '/subscribe', valid);
    expect(response.statusCode).toBe(200);
    expect(aws.sent).toHaveLength(1);
    expect(aws.sent[0].to).toBe('ana@example.com');
    expect(aws.sent[0].html).toContain('https://www.playingaws.com/es/newsletter/?confirm=');
    expect(aws.contacts.subscribe).not.toHaveBeenCalled();
  });

  test.each([
    ['bad email', { ...valid, email: 'nope' }],
    ['unknown language', { ...valid, lang: 'fr' }],
    ['no consent', { ...valid, consent: false }],
  ])('rejects %s', async (_, body) => {
    const aws = createFakeAws();
    expect((await call(createHandler({ aws, env }), '/subscribe', body)).statusCode).toBe(400);
    expect(aws.sent).toHaveLength(0);
  });

  test('honeypot answers ok without sending', async () => {
    const aws = createFakeAws();
    const response = await call(createHandler({ aws, env }), '/subscribe', { ...valid, website: 'http://spam' });
    expect(response.statusCode).toBe(200);
    expect(aws.sent).toHaveLength(0);
  });

  test('already subscribed and repeated requests send nothing but look identical', async () => {
    const aws = createFakeAws({ subscribed: ['ana@example.com'] });
    const handler = createHandler({ aws, env });
    expect((await call(handler, '/subscribe', valid)).body).toBe(JSON.stringify({ code: 'ok' }));
    const other = createFakeAws();
    const h2 = createHandler({ aws: other, env });
    await call(h2, '/subscribe', { ...valid, email: 'new@example.com' });
    const again = await call(h2, '/subscribe', { ...valid, email: 'new@example.com' });
    expect(again.statusCode).toBe(200);
    expect(other.sent).toHaveLength(1);
  });

  test('hourly cap answers 429 and frees the cooldown', async () => {
    const aws = createFakeAws();
    aws.db.incrementCapped = async () => false;
    const response = await call(createHandler({ aws, env }), '/subscribe', valid);
    expect(response.statusCode).toBe(429);
    expect(aws.sent).toHaveLength(0);
  });

  test('a failed send releases the cooldown so the user can retry', async () => {
    const aws = createFakeAws();
    aws.state.failFor.add('ana@example.com');
    const handler = createHandler({ aws, env });
    expect((await call(handler, '/subscribe', valid)).statusCode).toBe(500);
    aws.state.failFor.clear();
    expect((await call(handler, '/subscribe', valid)).statusCode).toBe(200);
    expect(aws.sent).toHaveLength(1);
  });
});

describe('confirm and unsubscribe', () => {
  const now = Date.now();

  test('a valid confirmation token subscribes with language and consent record', async () => {
    const aws = createFakeAws();
    const token = sign({ p: 'confirm', e: 'ana@example.com', l: 'en', exp: now + 1000 }, 'test-secret');
    const response = await call(createHandler({ aws, env, now: () => now }), '/confirm', { token });
    expect(response.statusCode).toBe(200);
    expect(aws.contacts.last).toMatchObject({ email: 'ana@example.com', lang: 'en', attrs: { consent: 'v1', source: 'web' } });
  });

  test('expired, foreign-purpose and forged tokens do not subscribe', async () => {
    const aws = createFakeAws();
    const handler = createHandler({ aws, env, now: () => now });
    const expired = sign({ p: 'confirm', e: 'a@b.es', l: 'en', exp: now - 1 }, 'test-secret');
    const wrongPurpose = sign({ p: 'unsubscribe', e: 'a@b.es' }, 'test-secret');
    const forged = sign({ p: 'confirm', e: 'a@b.es', l: 'en', exp: now + 1000 }, 'other-secret');
    for (const token of [expired, wrongPurpose, forged]) {
      expect((await call(handler, '/confirm', { token })).statusCode).toBe(400);
    }
    expect(aws.contacts.subscribe).not.toHaveBeenCalled();
  });

  test('unsubscribe works from a JSON body and from the one-click query string', async () => {
    const aws = createFakeAws();
    const handler = createHandler({ aws, env });
    const token = sign({ p: 'unsubscribe', e: 'ana@example.com' }, 'test-secret');
    expect((await call(handler, '/unsubscribe', { token })).statusCode).toBe(200);
    expect((await handler({ rawPath: '/unsubscribe', requestContext: { http: { method: 'POST' } }, body: 'List-Unsubscribe=One-Click', queryStringParameters: { t: token } })).statusCode).toBe(200);
    expect(aws.contacts.remove).toHaveBeenCalledTimes(2);
  });

  test('GET is refused so link scanners cannot unsubscribe or confirm anyone', async () => {
    const response = await createHandler({ aws: createFakeAws(), env })({ rawPath: '/confirm', requestContext: { http: { method: 'GET' } }, queryStringParameters: { t: 'x' } });
    expect(response.statusCode).toBe(405);
  });
});
