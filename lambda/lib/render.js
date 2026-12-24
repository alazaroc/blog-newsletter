'use strict';

const { SITE_URL, DESCRIPTION_MAX_CHARS } = require('./config');

const COPY = {
  en: {
    locale: 'en-GB',
    subject: (month) => `PlayingAWS Digest · ${month}`,
    heading: 'PlayingAWS Digest',
    tagline: "AWS, AI agents & things I'm building.",
    intro: (month, total) => `This is what I published on PlayingAWS in ${month}: ${plural(total, 'new piece', 'new pieces')}.`,
    articles: 'Articles',
    tutorials: 'Tutorials',
    read: 'Read it',
    otherLang: 'Only in Spanish',
    types: { post: 'Article', tutorial: 'Tutorial' },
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
    intro: (month, total) => `Esto es lo que he publicado en PlayingAWS en ${month}: ${plural(total, 'novedad', 'novedades')}.`,
    articles: 'Artículos',
    tutorials: 'Tutoriales',
    read: 'Leer',
    otherLang: 'Solo en inglés',
    types: { post: 'Artículo', tutorial: 'Tutorial' },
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
  row: 'width:100%;border-collapse:collapse;',
  thumbCell: 'width:104px;padding:16px 16px 0 0;vertical-align:top;',
  thumb: 'width:104px;height:104px;object-fit:cover;border-radius:12px;display:block;border:1px solid #e5e7eb;',
  textCell: 'padding:16px 0 0;vertical-align:top;',
  rule: 'border-top:1px solid #e5e7eb;',
  pill: 'display:inline-block;font-size:11px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;color:#92400e;background:#fef3c7;border-radius:999px;padding:2px 8px;margin-right:6px;',
  title: 'margin:6px 0 0;font-size:17px;line-height:1.3;font-weight:700;',
  titleLink: 'color:#232f3e;text-decoration:underline;',
  desc: 'margin:4px 0 0;font-size:15px;line-height:1.55;color:#374151;',
  date: 'font-size:12px;color:#6b7280;',
  more: 'color:#b45309;font-size:14px;font-weight:600;text-decoration:none;',
  foot: 'margin:36px 0 0;padding:20px 28px 28px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.6;color:#6b7280;',
  footLink: 'color:#6b7280;text-decoration:underline;',
};

function itemRow({ image, title, titleUrl, description, badges, date, moreUrl, moreLabel }) {
  const thumb = image
    ? `<td style="${STYLE.thumbCell}"><a href="${esc(titleUrl || moreUrl)}"><img src="${esc(image)}" width="104" height="104" alt="" style="${STYLE.thumb}"></a></td>`
    : '';
  const heading = titleUrl ? `<a href="${esc(titleUrl)}" style="${STYLE.titleLink}">${esc(title)}</a>` : esc(title);
  const more = moreUrl ? `<p style="margin:6px 0 0;"><a href="${esc(moreUrl)}" style="${STYLE.more}">${esc(moreLabel)} →</a></p>` : '';
  return `<table role="presentation" style="${STYLE.row}"><tr>${thumb}<td style="${STYLE.textCell}">${badges.join('')}${date ? `<span style="${STYLE.date}">${esc(date)}</span>` : ''}
<p style="${STYLE.title}">${heading}</p>
<p style="${STYLE.desc}">${esc(description)}</p>${more}</td></tr></table>`;
}

const pill = (label) => `<span style="${STYLE.pill}">${esc(label)}</span>`;

function formatDate(isoDate, lang) {
  return new Intl.DateTimeFormat(COPY[lang].locale, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${isoDate}T12:00:00Z`));
}

function postHtml(post, copy, lang) {
  const badges = [pill(copy.types[post.type] || post.type)];
  if (post.fallback) badges.push(pill(copy.otherLang));
  return itemRow({ image: post.image, title: post.title, titleUrl: post.url, description: truncate(post.description), badges, date: formatDate(post.date, lang), moreUrl: post.url, moreLabel: copy.read });
}

function section(title, cardsHtml) {
  return `<div style="${STYLE.pad}"><h2 style="${STYLE.h2}">${esc(title)}</h2>${cardsHtml}</div>`;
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
  const { articles, tutorials } = edition.langs[lang];
  const total = articles.length + tutorials.length;
  const label = monthLabel(edition.month, lang);
  const introLabel = lang === 'es' ? label.toLowerCase() : label;
  const groups = [[copy.articles, articles], [copy.tutorials, tutorials]].filter(([, items]) => items.length);

  const parts = [
    `<div style="${STYLE.head}"><h1 style="${STYLE.h1}">${esc(copy.heading)}</h1><p style="${STYLE.sub}">${esc(copy.tagline)}</p></div>`,
    `<div style="${STYLE.pad}"><h2 style="${STYLE.month}">${esc(label)}</h2><p style="${STYLE.p}">${esc(copy.intro(introLabel, total))}</p></div>`,
    ...groups.map(([title, items]) => section(title, items.map((p) => postHtml(p, copy, lang)).join(''))),
  ];
  const preheader = [...articles, ...tutorials].map((p) => p.title).join(' · ');
  const html = layout({ lang, title: copy.subject(label), preheader, bodyHtml: parts.join(''), footHtml: footer(copy, lang, unsubscribeUrl) });

  const textSections = [
    `${copy.heading} · ${label}\n${copy.tagline}\n\n${copy.intro(introLabel, total)}`,
    ...groups.map(([title, items]) => [title.toUpperCase(), ...items.map((p) => `- ${p.title} (${formatDate(p.date, lang)})\n  ${truncate(p.description)}\n  ${p.url}`)].join('\n')),
    ['--', copy.footer, `${copy.unsubscribe}: ${unsubscribeUrl}`, `${copy.legal}: ${SITE_URL}${copy.legalPath}`].join('\n'),
  ];
  const text = textSections.join('\n\n');

  return { subject: copy.subject(label), html, text };
}

const CONFIRM_COPY = {
  en: {
    subject: 'Confirm your subscription to the PlayingAWS Monthly Digest',
    lead: 'Someone, hopefully you, asked to receive the PlayingAWS Monthly Digest at this address: one email a month with the articles and tutorials I publish.',
    action: 'Confirm my subscription',
    ignore: 'If it was not you, ignore this email: you will not receive anything else and the request expires in 72 hours.',
  },
  es: {
    subject: 'Confirma tu suscripción al PlayingAWS Monthly Digest',
    lead: 'Alguien, ojalá tú, ha pedido recibir el PlayingAWS Monthly Digest en esta dirección: un correo al mes con los artículos y tutoriales que publico.',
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
