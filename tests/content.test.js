const { previousMonth, isMonth, buildEdition } = require('../lambda/lib/content');
const { createContent, post } = require('./helpers');

describe('previousMonth', () => {
  test('returns the month before the run date in Europe/Madrid', () => {
    expect(previousMonth(new Date('2027-01-03T09:00:00Z'))).toBe('2026-12');
    expect(previousMonth(new Date('2026-12-03T09:00:00Z'))).toBe('2026-11');
  });

  test('uses the Madrid calendar, not UTC, around midnight', () => {
    // 2026-12-31 23:30 UTC is already 2027-01-01 in Madrid
    expect(previousMonth(new Date('2026-12-31T23:30:00Z'))).toBe('2026-12');
  });
});

describe('isMonth', () => {
  test.each([['2026-12', true], ['2026-13', false], ['2026-1', false], ['nope', false]])('%s -> %s', (value, expected) => {
    expect(isMonth(value)).toBe(expected);
  });
});

describe('buildEdition', () => {
  test('links each language to its own version when both exist', () => {
    const content = createContent({ en: [post('a', '2026-12', 'en')], es: [post('a', '2026-12', 'es')] });
    const edition = buildEdition(content, '2026-12');
    expect(edition.langs.en.articles[0].url).toBe('https://www.playingaws.com/posts/a/');
    expect(edition.langs.es.articles[0].url).toBe('https://www.playingaws.com/es/posts/a/');
    expect(edition.langs.es.articles[0].fallback).toBe(false);
  });

  test('falls back to the other language and flags it when a translation is missing', () => {
    const content = createContent({ en: [post('only-en', '2026-12', 'en')], es: [] });
    const item = buildEdition(content, '2026-12').langs.es.articles[0];
    expect(item.fallback).toBe(true);
    expect(item.url).toContain('/posts/only-en/');
  });

  test('ignores posts of other months', () => {
    const content = createContent({ en: [post('old', '2026-11', 'en')], es: [post('old', '2026-11', 'es')] });
    expect(buildEdition(content, '2026-12').empty).toBe(true);
  });

  test('puts featured posts first and caps the list', () => {
    const en = Array.from({ length: 10 }, (_, i) => post(`p${i}`, '2026-12', 'en', { date: `2026-12-${String(i + 1).padStart(2, '0')}`, featured: i === 0 }));
    const edition = buildEdition(createContent({ en, es: [] }), '2026-12');
    expect(edition.langs.en.articles).toHaveLength(8);
    expect(edition.langs.en.articles[0].slug).toBe('p0');
    expect(edition.warnings.join()).toContain('limit');
  });

  test('splits articles from tutorials and keeps the date', () => {
    const en = [post('a', '2026-12', 'en'), post('t', '2026-12', 'en', { type: 'tutorial', date: '2026-12-16' })];
    const es = [post('a', '2026-12', 'es'), post('t', '2026-12', 'es', { type: 'tutorial', date: '2026-12-16' })];
    const edition = buildEdition(createContent({ en, es }), '2026-12');
    expect(edition.langs.es.articles.map((i) => i.slug)).toEqual(['a']);
    expect(edition.langs.es.tutorials.map((i) => i.slug)).toEqual(['t']);
    expect(edition.langs.es.tutorials[0].date).toBe('2026-12-16');
  });
});
