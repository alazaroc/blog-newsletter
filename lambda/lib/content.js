'use strict';

const { LANGS, TIME_ZONE, MAX_POSTS, MAX_EXPERIMENTS, MAX_NEXT } = require('./config');

/** Month (YYYY-MM) before `now`, in the blog's time zone. */
function previousMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit' }).formatToParts(now);
  let year = Number(parts.find((p) => p.type === 'year').value);
  let month = Number(parts.find((p) => p.type === 'month').value) - 1;
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function isMonth(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value));
}

function byFeaturedThenDate(a, b) {
  return Number(b.featured) - Number(a.featured) || b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug);
}

function pickPosts(content, month) {
  const bySlug = {};
  for (const lang of LANGS) {
    for (const item of content[lang].items) {
      if (item.month === month) (bySlug[item.slug] ||= {})[lang] = item;
    }
  }
  const slugs = Object.keys(bySlug)
    .map((slug) => ({ slug, ...(bySlug[slug].en || bySlug[slug].es) }))
    .sort(byFeaturedThenDate);
  return { bySlug, selected: slugs.slice(0, MAX_POSTS).map((s) => s.slug), dropped: slugs.slice(MAX_POSTS).map((s) => s.slug) };
}

/**
 * Builds the edition for one month from the two published content files.
 * Pairs EN/ES by slug, links each language to its own version when it exists
 * and falls back to the other language (flagged) when it does not.
 */
function buildEdition(content, month) {
  const { bySlug, selected, dropped } = pickPosts(content, month);
  const selectedUrls = new Set();
  selected.forEach((slug) => Object.values(bySlug[slug]).forEach((i) => selectedUrls.add(i.url)));

  const warnings = [];
  if (dropped.length) warnings.push(`posts left out because of the ${MAX_POSTS}-item limit: ${dropped.join(', ')}`);

  const edition = { month, empty: false, warnings, langs: {} };
  for (const lang of LANGS) {
    const posts = selected.map((slug) => {
      const own = bySlug[slug][lang];
      const item = own || bySlug[slug][LANGS.find((l) => l !== lang)];
      return { ...item, fallback: !own };
    });

    const candidates = content[lang].experiments.filter((e) => e.month === month);
    const duplicates = candidates.filter((e) => selected.includes(e.related_post) || selectedUrls.has(e.link));
    if (lang === LANGS[0] && duplicates.length) {
      warnings.push(`experiments left out because their article is already included: ${duplicates.map((e) => e.id).join(', ')}`);
    }
    const kept = candidates.filter((e) => !duplicates.includes(e));
    edition.langs[lang] = {
      posts,
      experiments: kept.filter((e) => e.kind === 'experiment').slice(0, MAX_EXPERIMENTS),
      next: kept.filter((e) => e.kind === 'next').slice(0, MAX_NEXT),
    };
  }

  const { posts, experiments, next } = edition.langs[LANGS[0]];
  edition.empty = posts.length + experiments.length + next.length === 0;
  return edition;
}

module.exports = { previousMonth, isMonth, buildEdition };
