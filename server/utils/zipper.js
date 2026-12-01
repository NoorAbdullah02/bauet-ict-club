const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('archiver');
const { detect, UPLOAD_DIR } = require('./saveImage');

const safe = (s, fallback = 'file') => String(s || '').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || fallback;
const EXT = { jpg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', avif: 'avif', heic: 'heic' };

// the club's own logo travels with every download, so an unzipped folder still carries the club brand
const LOGO_FILE = path.join(__dirname, '..', '..', 'client', 'public', 'logos', 'ict-club.png');
const logoBytes = () => { try { return fs.readFileSync(LOGO_FILE); } catch { return null; } };

/**
 * Full-quality bytes of a stored picture, or null. Cloudinary links are fetched WITHOUT any size change (the stored master);
 * format = jpg or png asks Cloudinary to convert it (handy for posters and print), anything else keeps the original WebP.
 */
async function fetchOriginal(url, format = 'original') {
  try {
    if (!url) return null;
    if (url.startsWith('/uploads/')) {
      const file = path.join(UPLOAD_DIR, path.basename(url));
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    }
    if (!/^https:\/\/res\.cloudinary\.com\//.test(url)) return null; // only our own Cloudinary storage: never a link typed by a visitor
    let src = url;
    if (/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(url) && ['jpg', 'png'].includes(format) && !/\/upload\/[^/]*f_/.test(url)) src = url.replace('/upload/', `/upload/f_${format},q_100/`);
    const res = await fetch(src, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 40e6 ? null : buf;
  } catch { return null; }
}

/** The file extension of image bytes ("jpg", "png", "webp"...). */
const extOf = (buf) => EXT[detect(buf)] || 'jpg';

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kb = (n) => (typeof n === 'number' && n > 0 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : '');

/**
 * The page that opens first in an unzipped download: the club logo, what is inside, and every file listed.
 * One self-contained HTML file (the logo is embedded), so it looks the same on any computer.
 */
function coverPage({ title, subtitle, files, logo }) {
  const icon = { pdf: '📄', docx: '📝', csv: '📊', xlsx: '📈', txt: '🗒️', html: '🌐' };
  const groups = new Map();
  files.forEach((f) => {
    const dir = f.name.includes('/') ? f.name.split('/')[0] : '';
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir).push(f);
  });
  const rows = [...groups.entries()].map(([dir, list]) => `
      <section>
        <h2>${dir ? `${escHtml(dir)} <span>${list.length}</span>` : `Files <span>${list.length}</span>`}</h2>
        <ul>${list.map((f) => {
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    return `<li><span class="ic">${icon[ext] || '📎'}</span><span class="nm">${escHtml(f.name)}</span><span class="sz">${kb(f.size)}</span></li>`;
  }).join('')}</ul>
      </section>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escHtml(title)} · BAUET ICT Club</title>
<style>
  :root { --ink:#06122e; --ink2:#0d2456; --line:#d7e3f7; --soft:#5b6b8c; --accent:#17a2d8; --blue:#1f4fd8; }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; padding:40px 18px 56px; font-family:"Segoe UI",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif; color:#0b1734;
    background:radial-gradient(1100px 600px at 15% -10%, #1f4fd8 0%, transparent 60%), radial-gradient(900px 520px at 92% 8%, #17a2d8 0%, transparent 55%), linear-gradient(160deg,#050f2c 0%,#0a1a4a 55%,#071634 100%);
    background-attachment:fixed; }
  .card { max-width:880px; margin:0 auto; background:rgba(255,255,255,.97); border-radius:28px; padding:44px 42px 34px;
    box-shadow:0 40px 90px -30px rgba(2,10,32,.75), 0 0 0 1px rgba(255,255,255,.35) inset; position:relative; overflow:hidden; }
  .card::before { content:""; position:absolute; inset:0 0 auto 0; height:6px; background:linear-gradient(90deg,#0a1a4a,#1f4fd8 45%,#17a2d8); }
  .card::after { content:""; position:absolute; width:280px; height:280px; right:-120px; top:-120px; border-radius:50%;
    background:radial-gradient(circle,rgba(23,162,216,.22),transparent 70%); }
  header { display:flex; gap:22px; align-items:center; position:relative; }
  .logo { width:78px; height:78px; border-radius:22px; object-fit:contain; background:#fff; box-shadow:0 14px 30px -12px rgba(10,26,74,.55); padding:8px; flex:0 0 auto; }
  .eyebrow { font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace; letter-spacing:.24em; text-transform:uppercase; color:var(--blue); }
  h1 { margin:8px 0 6px; font-size:31px; line-height:1.15; letter-spacing:-.4px; color:var(--ink); }
  .sub { margin:0; color:var(--soft); font-size:14px; line-height:1.5; }
  .stats { display:flex; flex-wrap:wrap; gap:10px; margin:26px 0 8px; }
  .stats div { flex:1 1 140px; background:linear-gradient(160deg,#f4f8ff,#eaf1ff); border:1px solid var(--line); border-radius:16px; padding:14px 16px; }
  .stats b { display:block; font-size:22px; color:var(--ink); letter-spacing:-.3px; }
  .stats span { font:600 10px/1 ui-monospace,Menlo,monospace; letter-spacing:.16em; text-transform:uppercase; color:var(--soft); }
  section { margin-top:26px; }
  h2 { display:flex; align-items:center; gap:10px; margin:0 0 10px; font-size:13px; letter-spacing:.14em; text-transform:uppercase; color:var(--soft); font-family:ui-monospace,Menlo,monospace; }
  h2 span { background:#eef3ff; color:var(--blue); border-radius:999px; padding:3px 9px; font-size:10px; letter-spacing:.08em; }
  ul { list-style:none; margin:0; padding:0; border:1px solid var(--line); border-radius:18px; overflow:hidden; }
  li { display:flex; align-items:center; gap:12px; padding:11px 16px; border-bottom:1px solid #eef2fa; background:#fff; font-size:13.5px; }
  li:last-child { border-bottom:0; }
  li:nth-child(even) { background:#fbfdff; }
  .ic { width:22px; text-align:center; filter:saturate(.9); }
  .nm { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#16274d; }
  .sz { color:var(--soft); font:11px ui-monospace,Menlo,monospace; }
  footer { margin-top:30px; padding-top:18px; border-top:1px dashed var(--line); color:var(--soft); font-size:12px; line-height:1.7; text-align:center; }
  footer b { color:var(--ink); }
  @media (max-width:560px){ .card{padding:30px 22px} h1{font-size:24px} header{flex-direction:column;align-items:flex-start} }
</style>
</head>
<body>
  <main class="card">
    <header>
      ${logo ? `<img class="logo" src="data:image/png;base64,${logo.toString('base64')}" alt="BAUET ICT Club logo" />` : ''}
      <div>
        <div class="eyebrow">BAUET ICT Club</div>
        <h1>${escHtml(title)}</h1>
        <p class="sub">${escHtml(subtitle)}</p>
      </div>
    </header>
    <div class="stats">
      <div><b>${files.length}</b><span>files in this download</span></div>
      <div><b>${groups.size}</b><span>${groups.size === 1 ? 'place' : 'places'}</span></div>
      <div><b>${new Date().toISOString().slice(0, 10)}</b><span>prepared</span></div>
    </div>
    ${rows}
    <footer><b>BAUET ICT Club</b> · Where Technology Meets Innovation<br />Bangladesh Army University of Engineering &amp; Technology, Rajshahi</footer>
  </main>
</body>
</html>`;
}

/**
 * Streams a ZIP to the response.
 * entries: [{ name, data: Buffer|string } | { name, image: url, format? }]. Pictures that cannot be fetched are listed in missing.txt.
 * Every download also carries the club logo and an index.html cover page that opens first (cover: false leaves them out).
 */
async function sendZip(res, filename, entries, { format = 'original', title, subtitle, cover = true } = {}) {
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${safe(filename, 'download')}.zip"`, 'Cache-Control': 'no-store' });
  const zip = new ZipArchive({ zlib: { level: 3 } });
  zip.on('error', () => { try { res.end(); } catch { /* connection already closed */ } });
  zip.pipe(res);
  const used = new Set(); const missing = []; const listed = [];
  const unique = (name) => { let n = name; let i = 2; while (used.has(n)) n = name.replace(/(\.[^./]+)?$/, `-${i++}$1`); used.add(n); return n; };
  for (const e of entries) {
    if (e.image !== undefined) {
      const buf = await fetchOriginal(e.image, e.format || format);
      if (!buf) { if (e.image) missing.push(`${e.name}  (${String(e.image).slice(0, 80)})`); continue; }
      const ext = ['jpg', 'png'].includes(e.format || format) && /cloudinary/.test(e.image) ? (e.format || format) : extOf(buf);
      const name = unique(`${e.name}.${ext}`);
      zip.append(buf, { name });
      listed.push({ name, size: buf.length });
    } else {
      const buf = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data));
      const name = unique(e.name);
      zip.append(buf, { name });
      listed.push({ name, size: buf.length });
    }
  }
  if (missing.length) {
    const text = `These pictures could not be added:\n${missing.join('\n')}\n`;
    zip.append(Buffer.from(text), { name: 'missing.txt' });
    listed.push({ name: 'missing.txt', size: Buffer.byteLength(text) });
  }
  if (cover) {
    const logo = logoBytes();
    const label = title || String(filename).replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const html = coverPage({ title: label, subtitle: subtitle || `${listed.length} files, prepared by the club's admin panel`, files: listed, logo });
    zip.append(Buffer.from(html), { name: unique('index.html'), store: true }); // stored, not deflated: it opens instantly and stays readable
    if (logo) zip.append(logo, { name: unique('BAUET-ICT-Club-logo.png') });
  }
  await zip.finalize();
}

module.exports = { sendZip, fetchOriginal, safe };
