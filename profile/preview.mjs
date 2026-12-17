import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const { name, username } = JSON.parse(await readFile(new URL('profile/config.json', root), 'utf8'));
const escape = value => value.replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
const readme = await readFile(new URL('README.md', root), 'utf8');
const license = await readFile(new URL('profile/FONT-LICENSE.txt', root), 'utf8');
const pictures = /<picture><source media="\(prefers-color-scheme: dark\)" srcset="([^"]+)"><source media="\(prefers-color-scheme: light\)" srcset="([^"]+)"><img alt="([^"]*)" src="[^"]+" width="([^"]+)"><\/picture>/g;

async function preview(mode) {
  let result = readme.replace(/^<!--[^\n]*-->\s*/, '');
  const variants = await Promise.all([...result.matchAll(pictures)].map(async ([markup, dark, light, alt, width]) => {
    const svg = await readFile(new URL(mode === 'dark' ? dark : light, root));
    return [markup, `<img alt="${alt}" width="${width}" src="data:image/svg+xml;base64,${svg.toString('base64')}">`];
  }));
  if (!variants.length) throw new Error('No generated cards found. Run npm run render first.');
  for (const [markup, img] of variants) result = result.replace(markup, () => img);
  return result;
}

const [dark, light] = await Promise.all(['dark', 'light'].map(preview));
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(name)} · GitHub README preview</title>
<!--
${license.replaceAll('--', '—')}
-->
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#0e1014;color:#edebec;font:15px/1.5 system-ui,sans-serif}
  .toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;max-width:900px;margin:auto;padding:18px 20px}
  h1{font-size:17px;margin:0;font-weight:600}
  .controls{display:flex;gap:5px;background:#1c2027;padding:4px;border:1px solid #31353d;border-radius:8px}
  button{color:#e4e4e8;background:transparent;border:1px solid transparent;border-radius:5px;padding:6px 12px;cursor:pointer}
  button[aria-pressed="true"]{background:#303641;border-color:#555c68}
  button:focus-visible,a:focus-visible{outline:2px solid #ee6363;outline-offset:2px}
  main{display:grid;align-items:start;justify-content:center;gap:16px;margin:0 auto;padding:0 12px 24px;grid-template-columns:minmax(0,896px)}
  main[data-theme="both"]{grid-template-columns:repeat(2,minmax(0,896px))}
  .pane{min-width:0;border:1px solid var(--border);border-radius:10px;padding:22px 24px 16px;background:var(--surface);color:var(--ink)}
  .dark{--surface:#0d1117;--border:#30363d;--ink:#e6edf3;color-scheme:dark}
  .light{--surface:#fff;--border:#d0d7de;--ink:#1f2328;color-scheme:light}
  .label{margin:0 0 14px;font:12px/1.5 ui-monospace,monospace}
  main[data-theme="light"] .dark,main[data-theme="dark"] .light{display:none}
  body[data-theme="light"]{background:#f4f5f7;color:#1f2328}
  body[data-theme="light"] .controls{background:#e9edf0;border-color:#d3d8df}
  body[data-theme="light"] button{color:#1f2328}
  body[data-theme="light"] button[aria-pressed="true"]{background:#fff;border-color:#bec6d0}
  p{margin:0 0 8px}
  img{max-width:100%;vertical-align:top}
  @media(max-width:1100px){main[data-theme="both"]{grid-template-columns:minmax(0,896px)}}
  @media(max-width:600px){.pane{padding:13px 10px 8px}.toolbar{padding:12px}}
</style>
</head>
<body data-theme="dark">
<header class="toolbar">
  <h1>GitHub README preview</h1>
  <div class="controls" role="group" aria-label="Color theme">
    <button type="button" data-theme="dark" aria-pressed="true">Dark</button>
    <button type="button" data-theme="light" aria-pressed="false">Light</button>
    <button type="button" data-theme="both" aria-pressed="false">Compare</button>
  </div>
</header>
<main data-theme="dark">
  <section class="pane dark" aria-label="Dark README">
    <h2 class="label">${escape(username)} / README.md · dark</h2>
    ${dark}
  </section>
  <section class="pane light" aria-label="Light README">
    <h2 class="label">${escape(username)} / README.md · light</h2>
    ${light}
  </section>
</main>
<script>
  const buttons = document.querySelectorAll('button[data-theme]');
  const preview = document.querySelector('main');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const theme = button.dataset.theme;
      preview.dataset.theme = theme;
      document.body.dataset.theme = theme;
      for (const candidate of buttons) candidate.setAttribute('aria-pressed', String(candidate === button));
    });
  }
</script>
</body>
</html>
`;

if (process.argv[2] === '--serve') {
  const port = Number(process.env.PORT ?? 4173);
  createServer((req, res) => {
    if (req.url !== '/') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
  }).listen(port, '127.0.0.1', () => console.log(`Preview running at http://127.0.0.1:${port}/`));
} else if (process.argv.length === 3) {
  await writeFile(process.argv[2], html);
} else {
  console.log('Usage: node profile/preview.mjs <output.html> or npm run preview');
}
