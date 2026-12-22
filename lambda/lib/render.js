'use strict';

const { SITE_URL, DESCRIPTION_MAX_CHARS } = require('./config');

const COPY = {
  en: {
    locale: 'en-GB',
    subject: (month) => `PlayingAWS Digest · ${month}`,
    heading: 'PlayingAWS Digest',
    tagline: "AWS, AI agents & things I'm building.",
    intro: (month, posts, experiments) => {
      const published = posts ? `${plural(posts, 'article or tutorial', 'articles and tutorials')} published on the blog` : '';
      const testing = experiments ? `${plural(experiments, 'thing', 'things')} I have been working on outside the blog` : '';
      return `This is what happened on PlayingAWS in ${month}: ${[published, testing].filter(Boolean).join(', plus ')}.`;
    },
    posts: 'Articles and tutorials',
    experiments: 'Projects and experiments',
    experimentsNote: 'Work in progress. The label says whether each one is a plan, a test or something already built.',
    next: "What's next",
    read: 'Read it',
    open: 'More info',
    otherLang: 'Only in Spanish',
    types: { post: 'Article', tutorial: 'Tutorial' },
    status: { idea: 'Idea', testing: 'Testing', built: 'Built', learned: 'Learned' },
    footer: 'You receive this email because you subscribed to the PlayingAWS Monthly Digest.',
    unsubscribe: 'Unsubscribe',
    legal: 'Legal notice',
    legalPath: '/legal-notice/',
  },
  es: {
    locale: 'es-ES',
    subject: (month) => `PlayingAWS Digest · ${month}`,
    heading: 'PlayingAWS Digest',
    tagline: 'AWS, agentes de IA y cosas que estoy construyendo.',
    intro: (month, posts, experiments) => {
      const published = posts ? `${plural(posts, 'artículo o tutorial publicado', 'artículos y tutoriales publicados', true)} en el blog` : '';
      const testing = experiments ? `${plural(experiments, 'cosa', 'cosas', true)} en las que he estado trabajando fuera del blog` : '';
      return `Esto es lo que ha pasado en PlayingAWS en ${month}: ${[published, testing].filter(Boolean).join(', y además ')}.`;
    },
    posts: 'Artículos y tutoriales',
    experiments: 'Proyectos y experimentos',
    experimentsNote: 'Trabajo en curso. La etiqueta indica si cada uno es un plan, una prueba o algo ya construido.',
    next: 'Lo siguiente',
    read: 'Leer',
    open: 'Más información',
    otherLang: 'Solo en inglés',
    types: { post: 'Artículo', tutorial: 'Tutorial' },
    status: { idea: 'Idea', testing: 'En pruebas', built: 'Construido', learned: 'Aprendido' },
    footer: 'Recibes este correo porque te suscribiste al PlayingAWS Monthly Digest.',
    unsubscribe: 'Darte de baja',
    legal: 'Aviso legal',
    legalPath: '/es/legal-notice/',
  },
};

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function truncate(text, max = DESCRIPTION_MAX_CHARS) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

function monthLabel(month, lang) {
  const label = new Intl.DateTimeFormat(COPY[lang].locale, { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${month}-15T12:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const STYLE = {
  body: 'margin:0;padding:0;background:#f4f5f7;',
  wrap: 'max-width:600px;margin:0 auto;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#232f3e;',
  head: 'background:#232f3e;padding:24px 28px;border-bottom:4px solid #ff9900;',
  h1: 'margin:0;font-size:22px;line-height:1.3;color:#ffffff;',
  sub: 'margin:4px 0 0;font-size:14px;color:#ff9900;',
  pad: 'padding:0 28px;',
  p: 'margin:20px 0 0;font-size:16px;line-height:1.6;',
  month: 'margin:28px 0 0;font-size:26px;line-height:1.2;color:#232f3e;',
  h2: 'margin:32px 0 0;font-size:18px;line-height:1.3;color:#232f3e;border-bottom:1px solid #e5e7eb;padding-bottom:6px;',
  note: 'margin:8px 0 0;font-size:13px;line-height:1.5;color:#6b7280;',
  row: 'width:100%;border-collapse:collapse;',
  thumbCell: 'width:104px;padding:16px 16px 0 0;vertical-align:top;',
  thumb: 'width:104px;height:104px;object-fit:cover;border-radius:12px;display:block;border:1px solid #e5e7eb;',
  textCell: 'padding:16px 0 0;vertical-align:top;',
  rule: 'border-top:1px solid #e5e7eb;',
  pill: 'display:inline-block;font-size:11px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;color:#92400e;background:#fef3c7;border-radius:999px;padding:2px 8px;margin-right:6px;',
  title: 'margin:6px 0 0;font-size:17px;line-height:1.3;font-weight:700;',
  titleLink: 'color:#232f3e;text-decoration:underline;',
  desc: 'margin:4px 0 0;font-size:15px;line-height:1.55;color:#374151;',
  more: 'color:#b45309;font-size:14px;font-weight:600;text-decoration:none;',
  foot: 'margin:36px 0 0;padding:20px 28px 28px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.6;color:#6b7280;',
  footLink: 'color:#6b7280;text-decoration:underline;',
};

function itemRow({ image, title, titleUrl, description, badges, moreUrl, moreLabel }) {
  const thumb = image
    ? `<td style="${STYLE.thumbCell}"><a href="${esc(titleUrl || moreUrl)}"><img src="${esc(image)}" width="104" height="104" alt="" style="${STYLE.thumb}"></a></td>`
    : '';
  const heading = titleUrl ? `<a href="${esc(titleUrl)}" style="${STYLE.titleLink}">${esc(title)}</a>` : esc(title);
  const more = moreUrl ? `<p style="margin:6px 0 0;"><a href="${esc(moreUrl)}" style="${STYLE.more}">${esc(moreLabel)} →</a></p>` : '';
  return `<table role="presentation" style="${STYLE.row}"><tr>${thumb}<td style="${STYLE.textCell}">${badges.join('')}
<p style="${STYLE.title}">${heading}</p>
<p style="${STYLE.desc}">${esc(description)}</p>${more}</td></tr></table>`;
}

const pill = (label) => `<span style="${STYLE.pill}">${esc(label)}</span>`;

function postHtml(post, copy) {
  const badges = [pill(copy.types[post.type] || post.type)];
  if (post.fallback) badges.push(pill(copy.otherLang));
  return itemRow({ image: post.image, title: post.title, titleUrl: post.url, description: truncate(post.description), badges, moreUrl: post.url, moreLabel: copy.read });
}

function experimentHtml(item, copy) {
  return itemRow({ image: item.image, title: item.title, description: item.summary, badges: [pill(copy.status[item.status])], moreUrl: item.link, moreLabel: copy.open });
}

function section(title, note, cardsHtml) {
  return `<div style="${STYLE.pad}"><h2 style="${STYLE.h2}">${esc(title)}</h2>${note ? `<p style="${STYLE.note}">${esc(note)}</p>` : ''}${cardsHtml}</div>`;
}

function layout({ lang, title, preheader, bodyHtml, footHtml }) {
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="${STYLE.body}"><div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<div style="${STYLE.wrap}">${bodyHtml}${footHtml}</div></body></html>`;
}

function footer(copy, lang, unsubscribeUrl) {
  return `<div style="${STYLE.foot}">${esc(copy.footer)}<br>
<a href="${esc(unsubscribeUrl)}" style="${STYLE.footLink}">${esc(copy.unsubscribe)}</a> ·
<a href="${SITE_URL}${copy.legalPath}" style="${STYLE.footLink}">${esc(copy.legal)}</a> ·
<a href="${SITE_URL}${lang === 'es' ? '/es/' : '/'}" style="${STYLE.footLink}">playingaws.com</a></div>`;
}

/** Renders the digest of one language: subject, HTML and plain-text alternative. */
function renderDigest(edition, lang, { unsubscribeUrl }) {
  const copy = COPY[lang];
  const { posts, experiments, next } = edition.langs[lang];
  const label = monthLabel(edition.month, lang);
  const introLabel = lang === 'es' ? label.toLowerCase() : label;

  const parts = [
    `<div style="${STYLE.head}"><h1 style="${STYLE.h1}">${esc(copy.heading)}</h1><p style="${STYLE.sub}">${esc(copy.tagline)}</p></div>`,
    `<div style="${STYLE.pad}"><h2 style="${STYLE.month}">${esc(label)}</h2><p style="${STYLE.p}">${esc(copy.intro(introLabel, posts.length, experiments.length))}</p></div>`,
  ];
  if (posts.length) parts.push(section(copy.posts, '', posts.map((p) => postHtml(p, copy)).join('')));
  if (experiments.length) parts.push(section(copy.experiments, copy.experimentsNote, experiments.map((e) => experimentHtml(e, copy)).join('')));
  if (next.length) parts.push(section(copy.next, '', next.map((e) => experimentHtml(e, copy)).join('')));

  const preheader = [...posts.map((p) => p.title), ...experiments.map((e) => e.title)].join(' · ');
  const html = layout({ lang, title: copy.subject(label), preheader, bodyHtml: parts.join(''), footHtml: footer(copy, lang, unsubscribeUrl) });

  const bullet = (item) => `- [${copy.status[item.status]}] ${item.title}\n  ${item.summary}${item.link ? `\n  ${item.link}` : ''}`;
  const textSections = [
    `${copy.heading} · ${label}\n${copy.tagline}\n\n${copy.intro(introLabel, posts.length, experiments.length)}`,
    posts.length && [copy.posts.toUpperCase(), ...posts.map((p) => `- [${copy.types[p.type]}] ${p.title}\n  ${truncate(p.description)}\n  ${p.url}`)].join('\n'),
    experiments.length && [copy.experiments.toUpperCase(), copy.experimentsNote, ...experiments.map(bullet)].join('\n'),
    next.length && [copy.next.toUpperCase(), ...next.map(bullet)].join('\n'),
    ['--', copy.footer, `${copy.unsubscribe}: ${unsubscribeUrl}`, `${copy.legal}: ${SITE_URL}${copy.legalPath}`].join('\n'),
  ];
  const text = textSections.filter(Boolean).join('\n\n');

  return { subject: copy.subject(label), html, text };
}

const CONFIRM_COPY = {
  en: {
    subject: 'Confirm your subscription to the PlayingAWS Monthly Digest',
    lead: 'Someone, hopefully you, asked to receive the PlayingAWS Monthly Digest at this address: one email a month with the articles, tutorials and experiments I publish.',
    action: 'Confirm my subscription',
    ignore: 'If it was not you, ignore this email: you will not receive anything else and the request expires in 72 hours.',
  },
  es: {
    subject: 'Confirma tu suscripción al PlayingAWS Monthly Digest',
    lead: 'Alguien, ojalá tú, ha pedido recibir el PlayingAWS Monthly Digest en esta dirección: un correo al mes con los artículos, tutoriales y experimentos que publico.',
    action: 'Confirmar mi suscripción',
    ignore: 'Si no has sido tú, ignora este correo: no recibirás nada más y la solicitud caduca en 72 horas.',
  },
};

function renderConfirmation(lang, confirmUrl) {
  const copy = CONFIRM_COPY[lang];
  const body = `<div style="${STYLE.head}"><h1 style="${STYLE.h1}">PlayingAWS Digest</h1></div>
<div style="${STYLE.pad}"><p style="${STYLE.p}">${esc(copy.lead)}</p>
<p style="margin:24px 0 0;"><a href="${esc(confirmUrl)}" style="display:inline-block;background:#ff9900;color:#232f3e;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:6px;">${esc(copy.action)}</a></p>
<p style="${STYLE.note}">${esc(confirmUrl)}</p>
<p style="${STYLE.note}">${esc(copy.ignore)}</p></div><div style="height:28px"></div>`;
  return {
    subject: copy.subject,
    html: layout({ lang, title: copy.subject, preheader: copy.lead, bodyHtml: body, footHtml: '' }),
    text: `${copy.lead}\n\n${copy.action}: ${confirmUrl}\n\n${copy.ignore}`,
  };
}

module.exports = { renderDigest, renderConfirmation, monthLabel, truncate };
