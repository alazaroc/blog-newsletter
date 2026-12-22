const { createDigest } = require('../lambda/digest');
const { createFakeAws, createContent, post, okFetch } = require('./helpers');

const env = { SITE_URL: 'https://www.playingaws.com', API_URL: 'https://api.example.com', BUCKET: 'bucket', OWNER_EMAIL: 'owner@example.com' };
const now = () => new Date('2027-01-03T09:00:00Z');
const sleep = async () => {};
const content = createContent({
  en: [post('a', '2026-12', 'en')],
  es: [post('a', '2026-12', 'es')],
  experiments: [{ id: 'brain', month: '2026-12' }],
});

const setup = (awsOptions, contentOverride = content, fetchFn) => {
  const aws = createFakeAws(awsOptions);
  return { aws, run: createDigest({ aws, env, fetchFn: fetchFn || okFetch(contentOverride), sleep, now }) };
};
const digestsSent = (aws) => aws.sent.filter((m) => m.to !== 'owner@example.com');

describe('monthly send', () => {
  test('defaults to the previous month and sends each subscriber their language', async () => {
    const { aws, run } = setup({ subscribers: { en: ['en1@x.com', 'en2@x.com'], es: ['es1@x.com'] } });
    const result = await run({});
    expect(result).toMatchObject({ status: 'SENT', month: '2026-12', sent: { en: 2, es: 1 } });
    const spanish = aws.sent.find((m) => m.to === 'es1@x.com');
    expect(spanish.subject).toContain('Diciembre');
    expect(spanish.html).toContain('/es/posts/a/');
    expect(spanish.headers.map((h) => h.Name)).toEqual(['List-Unsubscribe', 'List-Unsubscribe-Post']);
    expect(spanish.text).toContain('unsubscribe=');
    expect(aws.files['editions/2026-12/es.html']).toBeDefined();
    expect(aws.files['editions/2026-12/result.json']).toBeDefined();
  });

  test('running the same month twice never sends a duplicate', async () => {
    const { aws, run } = setup({ subscribers: { en: ['a@x.com'], es: [] } });
    await run({});
    expect((await run({})).status).toBe('already-sent');
    expect(digestsSent(aws)).toHaveLength(1);
  });

  test('a failure is retried for that recipient only on re-run', async () => {
    const { aws, run } = setup({ subscribers: { en: ['ok@x.com', 'bad@x.com'], es: [] } });
    aws.state.failFor.add('bad@x.com');
    await expect(run({})).rejects.toThrow('1 recipients failed');
    expect(digestsSent(aws).map((m) => m.to)).toEqual(['ok@x.com']);
    aws.state.failFor.clear();
    expect((await run({})).status).toBe('SENT');
    expect(digestsSent(aws).map((m) => m.to)).toEqual(['ok@x.com', 'bad@x.com']);
  });

  test('throttling is retried, rejections are counted and not retried', async () => {
    const { aws, run } = setup({ subscribers: { en: ['slow@x.com', 'suppressed@x.com'], es: [] } });
    aws.state.throttleOnce.add('slow@x.com');
    aws.state.rejectFor.add('suppressed@x.com');
    const result = await run({});
    expect(result).toMatchObject({ status: 'SENT', rejected: 1 });
    expect(digestsSent(aws).map((m) => m.to)).toEqual(['slow@x.com']);
  });

  test('a run in progress blocks a second one, a stale lock does not', async () => {
    const { aws, run } = setup({ subscribers: { en: ['a@x.com'], es: [] } });
    aws.items.set('EDITION#2026-12|META', { status: 'SENDING', updatedAt: now().getTime() - 60 * 1000 });
    expect((await run({})).status).toBe('in-progress');
    aws.items.set('EDITION#2026-12|META', { status: 'SENDING', updatedAt: now().getTime() - 60 * 60 * 1000 });
    expect((await run({})).status).toBe('SENT');
  });

  test('refuses to send more than the SES 24h quota', async () => {
    const { aws, run } = setup({ subscribers: { en: ['a@x.com', 'b@x.com'], es: [] }, quota: { remaining24h: 1 } });
    await expect(run({})).rejects.toThrow('quota');
    expect(digestsSent(aws)).toHaveLength(0);
  });

  test('a month without content sends nothing and says so', async () => {
    const { aws, run } = setup({ subscribers: { en: ['a@x.com'], es: [] } }, createContent());
    expect((await run({})).status).toBe('skipped-no-content');
    expect(digestsSent(aws)).toHaveLength(0);
    expect(aws.items.get('EDITION#2026-12|META').status).toBe('SKIPPED');
  });

  test('a broken link blocks the send before anyone gets anything', async () => {
    const broken = createContent({ en: [post('a', '2026-12', 'en', { url: 'https://www.playingaws.com/broken/' })], es: [post('a', '2026-12', 'es')] });
    const { aws, run } = setup({ subscribers: { en: ['a@x.com'], es: [] } }, broken);
    await expect(run({})).rejects.toThrow('broken link');
    expect(digestsSent(aws)).toHaveLength(0);
  });
});

describe('dry-run and test modes', () => {
  test('dry-run validates, saves a copy and counts recipients without sending or locking', async () => {
    const { aws, run } = setup({ subscribers: { en: ['a@x.com'], es: ['b@x.com', 'c@x.com'] } });
    const result = await run({ mode: 'dry-run', month: '2026-12' });
    expect(result).toMatchObject({ status: 'valid', recipients: { en: 1, es: 2 } });
    expect(aws.sent).toHaveLength(0);
    expect(aws.items.has('EDITION#2026-12|META')).toBe(false);
    expect(aws.files['editions/2026-12/en.html']).toBeDefined();
  });

  test('test mode sends both languages to one address and does not lock the month', async () => {
    const { aws, run } = setup({ subscribers: { en: ['a@x.com'], es: [] } });
    await run({ mode: 'test', to: 'me@x.com' });
    expect(aws.sent.map((m) => m.subject.slice(0, 9))).toEqual(['[TEST EN]', '[TEST ES]']);
    expect(aws.items.size).toBe(0);
    expect((await run({})).status).toBe('SENT');
  });

  test('test mode can use content passed in the event, without reading the site or checking links', async () => {
    const noSite = async () => { throw new Error('the site must not be read'); };
    const local = createContent({ en: [post('a', '2026-12', 'en', { image: 'https://x/a.webp' })], es: [post('a', '2026-12', 'es', { image: 'https://x/a.webp' })] });
    const aws = createFakeAws();
    const run = createDigest({ aws, env, fetchFn: noSite, sleep, now });
    const result = await run({ mode: 'test', to: 'me@x.com', month: '2026-12', content: local });
    expect(result.status).toBe('test-sent');
    expect(aws.sent[0].html).toContain('<img src="https://x/a.webp"');
  });

  test('invalid input fails fast', async () => {
    const { run } = setup();
    await expect(run({ mode: 'bogus' })).rejects.toThrow('invalid mode');
    await expect(run({ month: '2026-13' })).rejects.toThrow('invalid month');
    await expect(run({ mode: 'test' })).rejects.toThrow('"to"');
  });
});
