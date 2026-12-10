#!/usr/bin/env node
'use strict';

/*
 * Susun antrean posting grup Telegram satu hari dari rencana (plan.json) + templat (templates.json) + katalog ebook.
 * Generik: tenant mana pun yang punya knowledge/clients/<tenant>/telegram/{plan,templates}.json.
 *
 * Mode bawaan = dry-run offline: tidak menghubungi Agnee maupun Telegram. Hasil:
 *   <out>/posts-<tanggal>.json   payload POST /v1/telegram/posts (+ daftar cover yang perlu diunggah)
 *   <out>/preview-<tanggal>.html pratinjau seperti di Telegram, status yang akan didapat, masalah isi
 *
 * --push mengirim ke Agnee (AGNEE_URL + AGNEE_COOKIE = cookie agnee_session supervisor yang login):
 * unggah cover, simpan templat, buat posting. Tidak pernah menyetujui apa pun; persetujuan dilakukan orang di layar.
 * Yang benar-benar keluar ke grup ditentukan mode bot (dry_run/live) di Pengaturan > Kanal.
 *
 * Contoh:
 *   node scripts/telegram-daily-plan.js --tenant pustakaopit --date 2026-12-11 \
 *     --catalog ~/Code/pustakaopit/ebook/katalog.csv --covers ~/Code/pustakaopit/ebook/_v4-final --out /tmp/po
 */

const fs = require('node:fs');
const path = require('node:path');
const html = require('../src/telegram-html.js');
const schedule = require('../src/telegram-schedule.js');

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** CSV sederhana dengan tanda kutip ganda (cukup untuk katalog ebook). */
function parseCsv(text) {
  const rows = [];
  let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] || '').trim()])));
}

const dayIndex = (date, start) => Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();

/**
 * Pilih buku album hari itu: tema berputar per hari, buku "terbukti laku" didahulukan, sisanya bergilir per
 * putaran tema supaya minggu berikutnya muncul judul lain. Hanya judul live yang punya link Mayar.
 */
function pickEbooks(catalog, ebookPlan, date) {
  const { themes, albumSize = 3, rotationStart, provenFirst = [] } = ebookPlan;
  const index = dayIndex(date, rotationStart);
  const theme = themes[((index % themes.length) + themes.length) % themes.length];
  const round = Math.floor(index / themes.length);
  const pool = catalog.filter((b) => b.status === 'live' && /^https:\/\//.test(b.link_mayar || '')
    && Object.entries(theme.match).every(([key, value]) => b[key] === value));
  const proven = pool.filter((b) => provenFirst.includes(b.kode)).sort((a, b) => provenFirst.indexOf(a.kode) - provenFirst.indexOf(b.kode));
  const rest = pool.filter((b) => !provenFirst.includes(b.kode)).sort((a, b) => a.kode.localeCompare(b.kode));
  const ordered = [...proven, ...rest];
  if (!ordered.length) return { theme, books: [] };
  // Putaran pertama: buku laku dulu. Putaran berikutnya: geser awal daftar supaya judul berganti.
  const shift = round > 0 ? (round * albumSize) % ordered.length : 0;
  const rotated = [...ordered.slice(shift), ...ordered.slice(0, shift)];
  return { theme, books: rotated.slice(0, Math.min(albumSize, rotated.length)) };
}

/** Isi antrean satu hari (belum dikirim ke mana pun). */
function buildDay({ plan, templates, catalog = [], date, coverPath = () => null }) {
  const byKey = Object.fromEntries(templates.map((t) => [t.key, t]));
  const wd = weekday(date);
  const [y, m, d] = date.split('-').map(Number);
  const tanggal = `${d} ${BULAN[m - 1]} ${y}`;
  const posts = [];
  for (const raw of plan.slots) {
    const slot = raw.days && !raw.days.includes(DAYS[wd]) ? (raw.otherwise ? { ...raw, ...raw.otherwise, days: undefined } : null) : raw;
    if (!slot) continue;
    const template = byKey[slot.template];
    if (!template) throw new Error(`Templat ${slot.template} tidak ada`);
    const vars = { TANGGAL: tanggal, HARI: HARI[wd] };
    const post = { time: slot.time, templateKey: template.key, kind: template.kind, title: slot.title || template.title, vars, covers: [] };
    if (template.kind === 'setup') Object.assign(vars, { NO: String(slot.setupNo || 1), JAM: slot.time.replace(':', '.') });
    if (slot.generator === 'ebook_album') {
      const { theme, books } = pickEbooks(catalog, plan.ebook, date);
      if (!books.length) continue; // tidak ada judul untuk tema ini: lewati, jangan mengarang
      const emoji = plan.ebook.numberEmoji || [];
      Object.assign(vars, {
        TEMA: theme.label, N: String(books.length),
        DAFTAR: books.map((b, i) => ({ EMOJI: emoji[i] || `${i + 1}.`, JUDUL: b.judul, MANFAAT: b.subjudul, LINK: b.link_mayar })),
      });
      post.covers = books.map((b) => ({ code: b.kode, file: coverPath(b.kode) }));
      post.title = `Album ebook: ${theme.label}`;
    }
    post.body = html.renderTemplate(template.body, vars);
    post.scheduledAt = schedule.localTimeToDate(date, slot.time, plan.timezone).toISOString();
    posts.push(post);
  }
  return posts;
}

/** Status yang akan didapat di Agnee, dengan anggapan templat non-setup sudah disetujui supervisor. */
function predict(post, plan, templates) {
  const rules = { bannedTerms: plan.settings?.postBannedTerms || [], setupDisclaimer: plan.settings?.setupDisclaimer || null };
  const template = templates.find((t) => t.key === post.templateKey);
  const approved = template && template.kind !== 'setup' ? { ...template, approvedHash: schedule.templateHash(template) } : null;
  const media = post.covers.map((c) => ({ url: `https://contoh.invalid/${c.code}.png` }));
  return schedule.initialStatus({ kind: post.kind, body: post.body, parseMode: 'html', media }, { template: approved, rules });
}

const esc = html.escapeHtml;

function renderPreview({ tenant, date, plan, templates, posts }) {
  const rows = posts.map((post) => {
    const decision = predict(post, plan, templates);
    const label = decision.status === 'queued' ? 'antre otomatis (templat disetujui)' : 'DRAFT, menunggu orang';
    const problems = decision.problems.length
      ? `<ul class="prob">${decision.problems.map((p) => `<li>${esc(p.code)}${p.detail ? `: ${esc(p.detail)}` : ''}</li>`).join('')}</ul>` : '';
    const covers = post.covers.map((c) => {
      if (!c.file || !fs.existsSync(c.file)) return `<div class="cover missing">${esc(c.code)}</div>`;
      const data = fs.readFileSync(c.file).toString('base64');
      return `<img class="cover" alt="${esc(c.code)}" src="data:image/png;base64,${data}">`;
    }).join('');
    return `<section class="post">
  <header><b>${esc(post.time)} WIB</b> · ${esc(post.kind)} · ${esc(post.title || '')} <span class="st ${decision.status}">${esc(label)}</span></header>
  ${covers ? `<div class="album">${covers}</div>` : ''}
  <div class="bubble">${html.previewHtml(post.body, 'html')}</div>
  ${problems}
</section>`;
  }).join('\n');
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Antrean ${esc(tenant)} ${esc(date)}</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;background:#dfe7ee;color:#111;margin:0;padding:16px}
main{max-width:640px;margin:auto} h1{font-size:18px} .note{font-size:12px;color:#444}
.post{background:#fff;border-radius:12px;padding:12px;margin:12px 0}
header{font-size:12px;color:#333;margin-bottom:8px} .st{float:right;font-weight:600}
.st.draft{color:#a15c00} .st.queued{color:#17703a}
.bubble{background:#effdde;border-radius:12px;padding:10px 12px;white-space:normal;word-break:break-word}
code{background:#0001;border-radius:4px;padding:0 3px;font-family:ui-monospace,monospace}
.album{display:flex;gap:6px;overflow-x:auto;margin-bottom:8px} .cover{height:160px;border-radius:8px}
.missing{display:grid;place-items:center;width:110px;background:#eee;font-size:11px}
.prob{color:#a15c00;font-size:12px;margin:8px 0 0}
</style></head><body><main>
<h1>Antrean posting ${esc(tenant)} · ${esc(date)}</h1>
<p class="note">Dry-run: tidak ada yang dikirim. Status di kanan = status saat masuk Agnee bila templat non-setup sudah disetujui supervisor.
Setup selalu draft; angka entry/SL/TP diisi trader pemilik lalu disetujui di Pengaturan &gt; Kanal.</p>
${rows}
</main></body></html>`;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) args[key.slice(2)] = true; else { args[key.slice(2)] = next; i += 1; }
  }
  return args;
}

async function push({ posts, templates, url, cookie }) {
  const call = async (method, route, body) => {
    const res = await fetch(`${url}${route}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${data.code || ''} ${data.error || ''}`);
    return data;
  };
  for (const t of templates) await call('PUT', `/v1/telegram/templates/${t.key}`, { kind: t.kind, title: t.title, body: t.body });
  const payload = [];
  for (const post of posts) {
    const media = [];
    for (const cover of post.covers) {
      const data = fs.readFileSync(cover.file).toString('base64');
      const uploaded = await call('POST', '/v1/telegram/media', { title: cover.code, mimeType: 'image/png', data });
      media.push({ mediaId: uploaded.media.id });
    }
    payload.push({ templateKey: post.templateKey, vars: post.vars, title: post.title, scheduledAt: post.scheduledAt, ...(media.length ? { media } : {}) });
  }
  const created = await call('POST', '/v1/telegram/posts', { posts: payload });
  return created.items.map((i) => ({ id: i.id, kind: i.kind, status: i.status }));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const tenant = args.tenant;
  if (!tenant || !/^\d{4}-\d{2}-\d{2}$/.test(String(args.date || ''))) {
    console.error('Pakai: --tenant <id> --date YYYY-MM-DD [--catalog file.csv --covers dir] [--out dir] [--push]');
    process.exit(2);
  }
  const dir = path.join(__dirname, '..', 'knowledge', 'clients', tenant, 'telegram');
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  const { templates } = JSON.parse(fs.readFileSync(path.join(dir, 'templates.json'), 'utf8'));
  const catalog = args.catalog ? parseCsv(fs.readFileSync(args.catalog, 'utf8')) : [];
  const coverPath = (code) => (args.covers ? path.join(args.covers, code, 'cover-v4.png') : null);
  const posts = buildDay({ plan, templates, catalog, date: args.date, coverPath });

  const out = args.out || '.';
  fs.mkdirSync(out, { recursive: true });
  const jsonFile = path.join(out, `posts-${args.date}.json`);
  const htmlFile = path.join(out, `preview-${args.date}.html`);
  fs.writeFileSync(jsonFile, JSON.stringify({ tenant, date: args.date, settings: plan.settings, posts: posts.map(({ covers, ...p }) => ({ ...p, covers: covers.map((c) => c.code) })) }, null, 2));
  fs.writeFileSync(htmlFile, renderPreview({ tenant, date: args.date, plan, templates, posts }));
  for (const post of posts) {
    const d = predict(post, plan, templates);
    console.log(`${post.time}  ${post.kind.padEnd(6)} ${d.status.padEnd(6)} ${post.title || post.templateKey}${d.problems.length ? `  [${d.problems.map((p) => p.code).join(', ')}]` : ''}`);
  }
  console.log(`\n${jsonFile}\n${htmlFile}`);

  if (args.push) {
    const url = process.env.AGNEE_URL; const cookie = process.env.AGNEE_COOKIE;
    if (!url || !cookie) { console.error('--push butuh AGNEE_URL dan AGNEE_COOKIE (agnee_session=...).'); process.exit(2); }
    console.log(await push({ posts, templates, url: url.replace(/\/$/, ''), cookie }));
  }
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exit(1); });

module.exports = { parseCsv, pickEbooks, buildDay, predict, renderPreview };
