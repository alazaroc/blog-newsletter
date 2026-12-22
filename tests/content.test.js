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
    expect(edition.langs.en.posts[0].url).toBe('https://www.playingaws.com/posts/a/');
    expect(edition.langs.es.posts[0].url).toBe('https://www.playingaws.com/es/posts/a/');
    expect(edition.langs.es.posts[0].fallback).toBe(false);
  });

  test('falls back to the other language and flags it when a translation is missing', () => {
    const content = createContent({ en: [post('only-en', '2026-12', 'en')], es: [] });
    const item = buildEdition(content, '2026-12').langs.es.posts[0];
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
    expect(edition.langs.en.posts).toHaveLength(8);
    expect(edition.langs.en.posts[0].slug).toBe('p0');
    expect(edition.warnings.join()).toContain('limit');
  });

  test('drops an experiment whose article is already in the edition', () => {
    const content = createContent({
      en: [post('amplify-post', '2026-12', 'en')],
      es: [post('amplify-post', '2026-12', 'es')],
      experiments: [{ id: 'amplify', month: '2026-12', related_post: 'amplify-post' }, { id: 'brain', month: '2026-12' }],
    });
    const edition = buildEdition(content, '2026-12');
    expect(edition.langs.en.experiments.map((e) => e.id)).toEqual(['brain']);
    expect(edition.warnings.join()).toContain('amplify');
  });

  test('keeps an experiment when its related article is not part of this month', () => {
    const content = createContent({ experiments: [{ id: 'amplify', month: '2026-12', related_post: 'not-this-month' }] });
    expect(buildEdition(content, '2026-12').langs.en.experiments).toHaveLength(1);
  });

  test('separates experiments from what is next and is not empty with experiments only', () => {
    const content = createContent({ experiments: [{ id: 'a', month: '2026-12' }, { id: 'b', month: '2026-12', kind: 'next' }] });
    const edition = buildEdition(content, '2026-12');
    expect(edition.empty).toBe(false);
    expect(edition.langs.en.experiments.map((e) => e.id)).toEqual(['a']);
    expect(edition.langs.en.next.map((e) => e.id)).toEqual(['b']);
  });
});
