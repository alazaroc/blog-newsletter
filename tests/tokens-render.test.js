const { sign, verify, normalizeEmail, isValidEmail, emailHash } = require('../lambda/lib/tokens');
const { renderDigest, renderConfirmation, truncate } = require('../lambda/lib/render');
const { checkRendered, extractLinks, findBrokenLinks } = require('../lambda/lib/validate');
const { buildEdition } = require('../lambda/lib/content');
const { createContent, post } = require('./helpers');

describe('tokens', () => {
  test('round trip and tampering', () => {
    const token = sign({ p: 'x', e: 'a@b.es' }, 's1');
    expect(verify(token, 's1')).toEqual({ p: 'x', e: 'a@b.es' });
    expect(verify(token, 's2')).toBeNull();
    const [body, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ p: 'x', e: 'evil@b.es' })).toString('base64url');
    expect(verify(`${forged}.${sig}`, 's1')).toBeNull();
    expect(body).toBeTruthy();
  });

  test('expired and malformed tokens are rejected', () => {
    const token = sign({ p: 'x', exp: 1000 }, 's1');
    expect(verify(token, 's1', 2000)).toBeNull();
    expect(verify('garbage', 's1')).toBeNull();
    expect(verify(undefined, 's1')).toBeNull();
    expect(verify('a.b.c', 's1')).toBeNull();
  });

  test('email helpers', () => {
    expect(normalizeEmail('  Ana@Example.COM ')).toBe('ana@example.com');
    expect(isValidEmail('ana@example.com')).toBe(true);
    expect(isValidEmail('ana@example')).toBe(false);
    expect(isValidEmail('a b@example.com')).toBe(false);
    expect(emailHash('ANA@example.com')).toBe(emailHash('ana@example.com'));
  });
});

describe('render', () => {
  const content = createContent({
    en: [post('a', '2026-12', 'en', { description: 'x'.repeat(400), title: 'T <b>' }), post('t', '2026-12', 'en', { type: 'tutorial', date: '2026-12-16' })],
    es: [post('a', '2026-12', 'es'), post('t', '2026-12', 'es', { type: 'tutorial', date: '2026-12-16' })],
  });
  const edition = buildEdition(content, '2026-12');

  test('renders both languages with plain text, escaping and no leftovers', () => {
    for (const lang of ['en', 'es']) {
      const rendered = renderDigest(edition, lang, { unsubscribeUrl: 'https://www.playingaws.com/newsletter/?unsubscribe=T' });
      expect(checkRendered(rendered, lang)).toEqual([]);
      expect(rendered.text).toContain('unsubscribe=T');
      expect(rendered.html).not.toContain('<b>');
    }
    expect(renderDigest(edition, 'es', { unsubscribeUrl: 'u' }).subject).toBe('PlayingAWS Digest · Diciembre de 2026');
    const en = renderDigest(edition, 'en', { unsubscribeUrl: 'u' });
    expect(en.html).toContain('/posts/a/');
    expect(en.html).toContain('Tutorials');
    expect(en.html).toContain('16 Dec 2026');
    expect(renderDigest(edition, 'es', { unsubscribeUrl: 'u' }).html).toContain('16 dic 2026');
  });

  test('truncates long descriptions on a word boundary', () => {
    expect(truncate('word '.repeat(100), 20).length).toBeLessThanOrEqual(21);
    expect(truncate('short')).toBe('short');
  });

  test('confirmation email carries the link in both parts', () => {
    const rendered = renderConfirmation('es', 'https://x/?confirm=T');
    expect(rendered.html).toContain('confirm=T');
    expect(rendered.text).toContain('confirm=T');
  });
});

describe('validate', () => {
  test('flags unresolved placeholders and non-https links', () => {
    const problems = checkRendered({ subject: 's', html: '<a href="http://x">{{ y }}</a>', text: 't' }, 'en');
    expect(problems.join()).toContain('{{');
    expect(problems.join()).toContain('non-HTTPS');
  });

  test('extractLinks decodes entities and dedupes', () => {
    expect(extractLinks('<a href="https://a/?x=1&amp;y=2">1</a><a href="https://a/?x=1&amp;y=2">2</a>')).toEqual(['https://a/?x=1&y=2']);
  });

  test('findBrokenLinks falls back from HEAD to GET and reports failures', async () => {
    const fetchFn = async (url, { method }) => ({ ok: url.includes('good') || (url.includes('head-blocked') && method === 'GET') });
    expect(await findBrokenLinks(['https://good', 'https://head-blocked', 'https://bad'], fetchFn)).toEqual(['https://bad']);
  });
});
