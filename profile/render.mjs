import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const here = new URL('./', import.meta.url);
const config = JSON.parse(await readFile(new URL('config.json', here), 'utf8'));
const files = ['latin', 'latin-ext'].map(name =>
  `@fontsource/jetbrains-mono/files/jetbrains-mono-${name}-400-normal.woff2`);
const fonts = await Promise.all([
  readFile(fileURLToPath(import.meta.resolve(files[0]))),
  readFile(fileURLToPath(import.meta.resolve(files[1]))),
]);
const themes = {
  light: {
    card: '#FBF3EC', border: '#EAD3CC', ink: '#1E0B0C', muted: '#7A5E5A',
    squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    portrait: ['#F9D3CB', '#F3A99F', '#E88074', '#E05450', '#C1262D', '#9A141C', '#571117'],
    wash: '#F7EBE4', accent: '#BA111B',
  },
  dark: {
    card: '#140A0B', border: '#2E1A1C', ink: '#FBF3EC', muted: '#A98F8B',
    squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    portrait: ['#FFB0A4', '#FF8780', '#F25B58', '#E4363D', '#B3222B', '#861621', '#55111B'],
    wash: '#201113', accent: '#FF6569',
  },
};
const languageColors = { JavaScript: '#f1e05a', Python: '#3572a5', Java: '#b07219', HTML: '#e34c26' };
const dayMS = 86_400_000;
const dateValue = date => Date.parse(`${date}T00:00:00Z`);
const dateLabel = date => new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
}).format(dateValue(date));
const count = n => new Intl.NumberFormat('en-US').format(n);
const escape = value => String(value).replace(/[<>&"']/g, char =>
  ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]);
const widthOf = (value, size) => [...String(value)].length * size * 0.6;
const fitted = (value, size, max) => Math.min(size, max / Math.max(1, widthOf(value, 1)));
const color = (value, fallback) => /^#[a-f\d]{6}$/i.test(value ?? '') ? value : fallback;
const box = (x, y, w, h, fill, radius = 4, stroke) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ''}/>`;
const square = (x, y, size, fill, radius = 3) => box(x, y, size, size, fill, radius);
const motion = (content, delay = 0, kind = 'reveal') =>
  `<g class="${kind}" style="--delay:${Math.round(delay)}ms">${content}</g>`;
const line = (x1, y1, x2, y2, stroke, width = 1) =>
  `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${stroke}" stroke-width="${width}" fill="none"/>`;

async function loadData() {
  let cached;
  try {
    cached = JSON.parse(await readFile(new URL('data/github.json', here), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (cached?.username.toLowerCase() === config.username.toLowerCase()) return { ...cached, sample: false };
  const ending = Date.UTC(2026, 11, 17);
  const days = Array.from({ length: 365 }, (_, i) => {
    const active = i >= 281 && i <= 297 || i >= 359 || ((i * 67 + 29) % 101 < 38 && i % 7 !== 0);
    const contributions = active ? (i * 31 + 13) % 11 + 1 : 0;
    return {
      date: new Date(ending - (364 - i) * dayMS).toISOString().slice(0, 10),
      count: contributions,
      level: contributions ? Math.min(4, Math.ceil(contributions / 3)) : 0,
    };
  });
  return {
    sample: true, days,
    stats: { commits: 242, prs: 31, issues: 12, stars: 17, repos: 8, followers: 24 },
    languages: [
      { name: 'JavaScript', bytes: 46, color: '#f1e05a' },
      { name: 'Python', bytes: 23, color: '#3572a5' },
      { name: 'Java', bytes: 16, color: '#b07219' },
      { name: 'HTML', bytes: 9, color: '#e34c26' },
      { name: 'CSS', bytes: 6, color: '#a563b0' },
    ],
  };
}

async function readPortrait() {
  const source = sharp(fileURLToPath(new URL(config.avatar.file, here)));
  const original = await source.metadata();
  const size = Math.min(original.width, original.height);
  const crop = config.avatar.crop ?? {
    left: Math.floor((original.width - size) / 2), top: Math.floor((original.height - size) / 2),
    width: size, height: size,
  };
  const rgb = await source.extract(crop).flatten({ background: '#ffffff' })
    .resize(40, 40, { fit: 'fill' }).toColourspace('srgb').removeAlpha().raw().toBuffer();

  const background = new Set();
  const candidates = Array.from({ length: 1600 }, (_, i) => {
    const x = i % 40;
    const y = Math.floor(i / 40);
    const [r, g, b] = rgb.subarray(i * 3, i * 3 + 3);
    const white = config.avatar.removeLightBackground &&
      Math.min(r, g, b) > 212 && Math.max(r, g, b) - Math.min(r, g, b) < 33;
    const outside = config.avatar.circularBackground && Math.hypot(
      (crop.left + (x + 0.5) * crop.width / 40) / original.width - 0.5,
      (crop.top + (y + 0.5) * crop.height / 40) / original.height - 0.5,
    ) > 0.485;
    return { x, y, white, outside, luminance: 0.2126 * r + 0.7152 * g + 0.0722 * b };
  });
  const queue = [];
  for (const { x, y, outside } of candidates) {
    if (outside || x === 0 || x === 39 || y === 0 || y === 39) queue.push(y * 40 + x);
  }
  for (let head = 0; head < queue.length; head++) {
    const index = queue[head];
    const { x, y, white, outside } = candidates[index];
    if ((!white && !outside) || background.has(index)) continue;
    background.add(index);
    if (x > 0) queue.push(index - 1);
    if (x < 39) queue.push(index + 1);
    if (y > 0) queue.push(index - 40);
    if (y < 39) queue.push(index + 40);
  }
  return candidates.map(({ luminance }, i) => background.has(i) ? -1 :
    Math.round(6 * (1 - Math.min(1, Math.max(0, (luminance - 11) / 229)))));
}

const glyphs = {
  A: '01110/10001/10001/11111/10001/10001/10001',
  B: '11110/10001/10001/11110/10001/10001/11110',
  C: '01111/10000/10000/10000/10000/10000/01111',
  D: '11110/10001/10001/10001/10001/10001/11110',
  E: '11111/10000/10000/11110/10000/10000/11111',
  F: '11111/10000/10000/11110/10000/10000/10000',
  G: '01111/10000/10000/10111/10001/10001/01111',
  H: '10001/10001/10001/11111/10001/10001/10001',
  I: '11111/00100/00100/00100/00100/00100/11111',
  J: '00111/00010/00010/00010/10010/10010/01100',
  K: '10001/10010/10100/11000/10100/10010/10001',
  L: '10000/10000/10000/10000/10000/10000/11111',
  M: '10001/11011/10101/10101/10001/10001/10001',
  N: '10001/11001/10101/10011/10001/10001/10001',
  O: '01110/10001/10001/10001/10001/10001/01110',
  P: '11110/10001/10001/11110/10000/10000/10000',
  Q: '01110/10001/10001/10001/10101/10010/01101',
  R: '11110/10001/10001/11110/10100/10010/10001',
  S: '01111/10000/10000/01110/00001/00001/11110',
  T: '11111/00100/00100/00100/00100/00100/00100',
  U: '10001/10001/10001/10001/10001/10001/01110',
  V: '10001/10001/10001/10001/10001/01010/00100',
  W: '10001/10001/10001/10101/10101/11011/10001',
  X: '10001/10001/01010/00100/01010/10001/10001',
  Y: '10001/10001/01010/00100/00100/00100/00100',
  Z: '11111/00001/00010/00100/01000/10000/11111',
};

const fallbackIcons = {
  database: 'M3 6c0-2 4-3 9-3s9 1 9 3-4 3-9 3-9-1-9-3v12c0 2 4 3 9 3s9-1 9-3V6M3 12c0 2 4 3 9 3s9-1 9-3',
  api: 'M8 4H6v6l-3 2 3 2v6h2m8-16h2v6l3 2-3 2v6h-2m-2-12-4 8',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20m-10-10c5 5 5 15 0 20-5-5-5-15 0-20Z',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  siLinkedin: 'M4 2.75h16A1.25 1.25 0 0 1 21.25 4v16A1.25 1.25 0 0 1 20 21.25H4A1.25 1.25 0 0 1 2.75 20V4A1.25 1.25 0 0 1 4 2.75ZM7.5 10.5V17m0-10.5v.25m4.5 3.75V17m0-3.5c0-4 5-4 5 0V17',
  generic: 'M8 6l-6 6 6 6m8-12 6 6-6 6m-2-15-4 18',
};

function icon(name, x, y, size, theme, muted = false) {
  const brand = icons[name];
  const transform = `translate(${x} ${y}) scale(${size / 24})`;
  if (brand) {
    const fill = muted ? theme.accent : color(`#${brand.hex}`, theme.ink);
    const rgb = fill.slice(1).match(/../g).map(value => parseInt(value, 16));
    const luminance = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    const readable = theme === themes.dark ? luminance > 0.31 : luminance < 0.78;
    const outline = name === 'siJavascript' && theme === themes.light ? ' stroke="#6E5400" stroke-width="0.45"' : '';
    return `<g transform="${transform}"><path d="${brand.path}" fill="${readable || outline ? fill : theme.ink}"${outline}/></g>`;
  }
  return `<g transform="${transform}"><path d="${fallbackIcons[name] ?? fallbackIcons.generic}" fill="none" stroke="${theme.accent}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}

const animation = `
  .reveal{animation:reveal 12s var(--delay) infinite backwards}
  .drop{animation:drop 12s var(--delay) infinite;transform-box:fill-box;transform-origin:center}
  .flip{animation:flip 12s var(--delay) infinite;transform-box:fill-box;transform-origin:center}
  .noise{opacity:0;animation:noise 12s var(--delay) infinite backwards}
  .scan{opacity:0;animation:scan 12s infinite backwards}
  .trace{animation:trace 12s infinite backwards}
  @keyframes reveal{0%{opacity:0} 4%,84%{opacity:1} 92%,100%{opacity:0}}
  @keyframes drop{0%{opacity:0;transform:translateY(-19px)} 5%,84%{opacity:1;transform:translateY(0)} 92%,100%{opacity:0;transform:translateY(3px)}}
  @keyframes flip{0%{opacity:0;transform:scaleX(.05)} 6%,84%{opacity:1;transform:scaleX(1)} 92%,100%{opacity:0;transform:scaleX(.08)}}
  @keyframes noise{0%{opacity:0} 4%{opacity:.85} 11%{opacity:.42} 20%,100%{opacity:0}}
  @keyframes scan{0%,19%{opacity:0;transform:translateX(0)} 24%{opacity:.28} 37%{opacity:.28} 43%,100%{opacity:0;transform:translateX(830px)}}
  @keyframes trace{0%{stroke-dashoffset:1;opacity:0} 4%{opacity:1} 25%,84%{stroke-dashoffset:0;opacity:1} 92%,100%{stroke-dashoffset:0;opacity:0}}
  @media(prefers-reduced-motion:reduce){.reveal,.flip,.drop,.noise,.scan,.trace{animation:none}.trace{stroke-dashoffset:0}}
`;
const fontCache = new Map();

async function embedFont(chars) {
  const key = [...new Set([...chars])].sort().join('');
  if (!fontCache.has(key)) {
    fontCache.set(key, Promise.all(fonts.map(font => subsetFont(font, key, { targetFormat: 'woff2' })))
      .then(([latin, extended]) => `
        @font-face{font-family:JetBrainsExtended;src:url(data:font/woff2;base64,${extended.toString('base64')}) format("woff2")}
        @font-face{font-family:JetBrains;src:url(data:font/woff2;base64,${latin.toString('base64')}) format("woff2")}
        text{font-family:JetBrains,JetBrainsExtended,ui-monospace,monospace}`));
  }
  return fontCache.get(key);
}

function makeCard(theme, w, h, label) {
  let chars = '';
  function text(x, y, value, size = 22, opts = {}) {
    chars += String(value);
    return `<text x="${x}" y="${y}" fill="${opts.fill ?? theme.ink}" font-size="${size.toFixed(2)}"${opts.anchor ? ` text-anchor="${opts.anchor}"` : ''}${opts.weight ? ' font-weight="700"' : ''}>${escape(value)}</text>`;
  }
  const heading = (title, command = '') => square(32, 30, 13, theme.squares[3]) +
    text(57, 43, title, 23, { weight: true }) +
    (command ? text(73 + widthOf(title, 23), 43, command, 17, { fill: theme.muted }) : '');
  const sample = () => text(w - 32, 43, 'Sample data', 16, { anchor: 'end', fill: theme.muted });
  async function svg(body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escape(label)}">
<title>${escape(label)}</title>
<style>${await embedFont(chars)}${animation}</style>
${box(0.5, 0.5, w - 1, h - 1, theme.card, 18, theme.border)}
${body}
</svg>\n`;
  }
  return { text, heading, sample, svg };
}

function header(theme, portrait) {
  const short = config.shortName.toUpperCase();
  if (!/^[A-Z]{1,8}$/.test(short)) throw new Error('shortName must contain 1–8 letters A–Z');
  const label = `${config.name}. ${config.role}. ${config.focus}. ${config.location}.`;
  const card = makeCard(theme, 1280, 420, label);
  const nameColumns = short.length * 6 - 1;
  const step = Math.min(24, 790 / (nameColumns + 2));
  const graphColumns = Math.floor(800 / step);
  const graphX = 431;
  const graphY = 70;
  const leftPad = Math.floor((graphColumns - nameColumns) / 2);

  let body = portrait.map((shade, i) => {
    const col = i % 40;
    const row = Math.floor(i / 40);
    const x = 35 + col * 9;
    const y = 30 + row * 9;
    const base = square(x, y, 7.7, theme.squares[0], 1.3);
    return base + (shade < 0 ? '' : motion(square(x, y, 7.7, theme.portrait[shade], 1.3), col * 23 + row * 13));
  }).join('');

  body += `<defs>
    <clipPath id="name-grid">${box(graphX, graphY, graphColumns * step, 9 * step, '#fff', 4)}</clipPath>
    <linearGradient id="name-beam"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
  </defs>`;

  const lit = [];
  for (let index = 0; index < short.length; index++) {
    const shape = glyphs[short[index]].split('/');
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (shape[row][col] === '1') lit.push([leftPad + 6 * index + col, row + 1]);
      }
    }
  }
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < graphColumns; col++) {
      const x = graphX + col * step;
      const y = graphY + row * step;
      body += square(x, y, step - 3, theme.squares[0]);
      const random = (row * 137 + col * 79 + (row * col + 11) * 13) % 97;
      if (random < 40) body += motion(square(x, y, step - 3, theme.squares[1 + random % 4]), col * 18 + row * 32, 'noise');
    }
  }
  body += lit.map(([col, row]) => {
    const shape = square(graphX + col * step, graphY + row * step, step - 3, theme.squares[3]);
    return motion(shape, 450 + col * 40 + row * 31);
  }).join('');
  body += `<g clip-path="url(#name-grid)"><g class="scan">${box(graphX - 100, graphY, 105, 9 * step, 'url(#name-beam)', 0)}</g></g>`;
  body += motion(
    card.text(graphX, 310, config.role, fitted(config.role, 31, 790), { weight: true }) +
    card.text(graphX, 348, config.focus, fitted(config.focus, 23, 790), { fill: theme.muted }) +
    square(graphX, 372, 11, theme.squares[3], 2) +
    card.text(graphX + 21, 383, config.location, fitted(config.location, 19, 760), { fill: theme.muted }), 1300);
  return { card, body, label };
}

function about(theme) {
  const label = `About. ${config.about.map(({ message, date }) => `${message} (${date}).`).join(' ')} ${config.education}.`;
  const h = 126 + config.about.length * 49;
  const card = makeCard(theme, 1280, h, label);
  let body = card.heading('about', 'git log --graph');
  if (config.about.length > 1) {
    body += `<path class="trace" d="M50 92V${92 + (config.about.length - 1) * 49}" fill="none" stroke="${theme.squares[3]}" stroke-width="3" pathLength="1" stroke-dasharray="1" stroke-dashoffset="0"/>`;
  }
  config.about.forEach(({ message, date }, i) => {
    const y = 92 + i * 49;
    const hash = createHash('sha1').update(message).digest('hex').slice(0, 7);
    const start = i === 0 ? 336 : 178;
    const dot = i === 0 ? box(42, y - 8, 16, 16, theme.card, 3, theme.accent) :
      square(42, y - 8, 16, theme.squares[3]);
    const dateWidth = Math.min(180, widthOf(date, 17));
    body += motion(dot + card.text(80, y + 7, hash, 19, { fill: theme.muted }) +
      (i === 0 ? card.text(176, y + 7, '(HEAD → main)', 18, { fill: theme.accent }) : '') +
      card.text(start, y + 7, message, fitted(message, 21, 1230 - start - dateWidth)) +
      card.text(1244, y + 7, date, fitted(date, 17, 180), { anchor: 'end', fill: theme.muted }), 250 + i * 430);
  });
  body += motion(line(32, h - 65, 1248, h - 65, theme.border) +
    card.text(42, h - 28, config.education, fitted(config.education, 17, 1190), { fill: theme.muted }), 1850);
  return { card, body, label };
}

function stack(theme) {
  const tools = config.stack.slice(0, 16);
  const label = `Tech stack. ${tools.map(({ name }) => name).join(', ')}.`;
  const card = makeCard(theme, 1280, 96 + Math.ceil(tools.length / 8) * 133, label);
  let body = card.heading('stack', `ls ~/stack | wc -l   ${tools.length}`);
  tools.forEach(({ name, icon: brand }, i) => {
    const x = 32 + (i % 8) * 153;
    const y = 72 + Math.floor(i / 8) * 133;
    body += motion(box(x, y, 145, 122, theme.wash, 12, theme.border) +
      icon(brand, x + 49, y + 17, 47, theme) +
      card.text(x + 72.5, y + 98, name, fitted(name, 17, 132), { anchor: 'middle' }), i * 105, 'flip');
  });
  return { card, body, label };
}

function stats(theme, data) {
  const series = [['Commits', 'commits'], ['PRs', 'prs'], ['Issues', 'issues'], ['Stars', 'stars'], ['Repos', 'repos']];
  const label = `${data.sample ? 'Sample data. ' : ''}GitHub stats. ${series.map(([name, key]) => `${name} ${count(data.stats[key])}`).join(', ')}. Followers ${count(data.stats.followers)}. Commits, PRs and issues are for the past year. Stars and repositories are from public non-fork repositories.`;
  const card = makeCard(theme, 630, 390, label);
  let body = card.heading('stats', 'gh activity') + (data.sample ? card.sample() : '');
  const max = Math.max(1, ...series.map(([, key]) => data.stats[key]));
  for (const [i, [name, key]] of series.entries()) {
    const x = 57 + i * 114;
    const n = data.stats[key];
    const height = n ? Math.max(1, Math.round(11 * Math.log1p(n) / Math.log1p(max))) : 0;
    for (let j = 0; j < 11; j++) {
      const y = 277 - j * 16;
      body += box(x, y, 58, 12, theme.squares[0], 3);
      if (j < height) {
        const shade = j === height - 1 ? 4 : j < 2 ? 2 : 3;
        body += motion(box(x, y, 58, 12, theme.squares[shade], 3), i * 160 + j * 80, 'drop');
      }
    }
    body += motion(card.text(x + 29, 267 - Math.max(0, height - 1) * 16, count(n), fitted(count(n), 24, 104), {
      anchor: 'middle', weight: true,
    }), i * 160 + height * 80 + 170);
    body += card.text(x + 29, 321, name, 20, { anchor: 'middle', fill: theme.muted });
  }
  body += line(32, 342, 598, 342, theme.border) +
    card.text(32, 371, 'Activity · past 365 days', 16, { fill: theme.muted }) +
    card.text(598, 371, `${count(data.stats.followers)} followers`, 16, { anchor: 'end', fill: theme.muted });
  return { card, body, label };
}

function languageShare(languages) {
  const sorted = [...languages].filter(language => language.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
  const top = sorted.slice(0, sorted.length > 6 ? 5 : 6);
  if (sorted.length > 6) top.push({
    name: 'Other', bytes: sorted.slice(5).reduce((sum, entry) => sum + entry.bytes, 0), color: '#85746f',
  });
  const total = top.reduce((sum, language) => sum + language.bytes, 0);
  const shares = top.map(language => {
    const share = 100 * language.bytes / total;
    return { ...language, percent: Math.floor(share), remainder: share % 1 };
  });
  const remaining = shares.length ? 100 - shares.reduce((sum, language) => sum + language.percent, 0) : 0;
  for (const language of [...shares].sort((a, b) => b.remainder - a.remainder).slice(0, remaining)) language.percent++;
  return shares;
}

function languages(theme, data) {
  const shares = languageShare(data.languages);
  const label = `${data.sample ? 'Sample data. ' : ''}Languages by bytes in public non-fork repositories. ${shares.length ? shares.map(language => `${language.name} ${language.percent}%`).join(', ') : 'No language data'}.`;
  const card = makeCard(theme, 630, 390, label);
  let body = card.heading('languages', 'git linguist') + (data.sample ? card.sample() : '');
  const filled = shares.flatMap(language => Array.from({ length: language.percent }, () => color(language.color, theme.accent)));
  for (let i = 0; i < 100; i++) {
    const x = 32 + i % 10 * 24;
    const y = 77 + Math.floor(i / 10) * 24;
    body += square(x, y, 20, theme.squares[0]);
    if (filled[i]) body += motion(square(x, y, 20, filled[i]), i * 19, 'flip');
  }
  for (const [i, language] of shares.entries()) {
    const y = 97 + i * 39;
    const percent = language.percent === 0 ? '<1%' : `${language.percent}%`;
    body += motion(square(302, y - 13, 15, color(language.color, theme.accent)) +
      card.text(327, y, language.name, fitted(language.name, 21, 208)) +
      card.text(597, y, percent, 20, { anchor: 'end', fill: theme.muted }), i * 148 + 550);
  }
  if (!shares.length) body += card.text(302, 105, 'No language data', 21, { fill: theme.muted });
  body += line(32, 341, 598, 341, theme.border) +
    card.text(32, 371, '1 square = 1% · repository bytes', 16, { fill: theme.muted });
  return { card, body, label };
}

function findStreaks(days) {
  let longest = [];
  let run = [];
  let previous = [];
  for (const day of days) {
    if (day.count > 0) {
      if (run.length && dateValue(day.date) - dateValue(run.at(-1).date) !== dayMS) run = [];
      run.push(day);
      if (run.length > longest.length) longest = [...run];
    } else {
      previous = run;
      run = [];
    }
  }
  const yesterday = previous.at(-1);
  const today = days.at(-1);
  const current = run.length || !yesterday || dateValue(today.date) - dateValue(yesterday.date) !== dayMS ? run : previous;
  return { current, longest };
}

function streak(theme, data) {
  const { days } = data;
  const { current, longest } = findStreaks(days);
  const dateRange = range => {
    if (!range.length) return '—';
    if (range.length === 1) return dateLabel(range[0].date);
    return `${dateLabel(range[0].date)} – ${dateLabel(range.at(-1).date)}`;
  };
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const label = `${data.sample ? 'Sample data. ' : ''}Contribution calendar. ${count(total)} contributions. Current streak ${current.length} days, ${dateRange(current)}. Longest streak ${longest.length} days, ${dateRange(longest)}.`;
  const card = makeCard(theme, 1280, 332, label);
  let body = card.heading('streak', 'git log · 365 days') + (data.sample ? card.sample() : '');
  const firstDay = dateValue(days[0].date);
  const sunday = firstDay - new Date(firstDay).getUTCDay() * dayMS;
  const step = 15.3;
  const x0 = 56;
  const y0 = 106;
  for (const [row, name] of [[1, 'M'], [3, 'W'], [5, 'F']]) {
    body += card.text(34, y0 + row * step + 11, name, 13, { fill: theme.muted });
  }
  const highlighted = new Map(longest.map((day, i) => [day.date, i]));
  let lastMonth = '';
  let lastMonthCol = -4;
  for (const day of days) {
    const time = dateValue(day.date);
    const col = Math.floor((time - sunday) / (7 * dayMS));
    const row = new Date(time).getUTCDay();
    const x = x0 + col * step;
    const y = y0 + row * step;
    const month = day.date.slice(0, 7);
    if (month !== lastMonth && col - lastMonthCol >= 4) {
      const label = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' }).format(time);
      body += card.text(x, 91, label, 14, { fill: theme.muted });
      lastMonthCol = col;
    }
    lastMonth = month;
    body += square(x, y, 12.2, theme.squares[0], 2);
    if (day.count) {
      body += motion(square(x, y, 12.2, theme.squares[day.level || 1], 2), col * 22 + row * 20);
    }
    if (highlighted.has(day.date)) {
      const delay = 1320 + highlighted.get(day.date) * Math.min(74, 1680 / longest.length);
      body += motion(box(x, y, 12.2, 12.2, theme.squares[4], 2, theme.accent), delay);
    }
  }

  body += card.text(x0, 248, 'Less', 15, { fill: theme.muted });
  theme.squares.forEach((shade, i) => { body += square(107 + 17 * i, 235, 13, shade, 2); });
  body += card.text(196, 248, 'More', 15, { fill: theme.muted }) +
    box(268, 235, 13, 13, theme.squares[4], 2, theme.accent) +
    card.text(291, 248, 'Longest streak', 15, { fill: theme.muted });
  body += line(902, 73, 902, 302, theme.border);
  const metrics = [
    ['Total contributions', count(total), 'past 365 days'],
    ['Current streak', `${current.length} days`, dateRange(current)],
    ['Longest streak', `${longest.length} days`, dateRange(longest)],
  ];
  metrics.forEach(([name, value, date], i) => {
    const y = 91 + i * 78;
    body += motion(card.text(933, y, name, 17, { fill: theme.muted }) +
      card.text(933, y + 31, value, 26, { weight: true }) +
      card.text(1237, y + 30, date, 15, { anchor: 'end', fill: theme.muted }), 420 + i * 300);
  });
  return { card, body, label };
}

function projectsHeading(theme) {
  const label = 'Featured projects';
  const card = makeCard(theme, 1280, 84, label);
  return { card, body: motion(card.heading('projects', 'git remote -v'), 100), label };
}

function wrap(value, size, maxWidth) {
  const max = Math.floor(maxWidth / (size * 0.6));
  const rows = [''];
  for (const word of value.split(/\s+/)) {
    const i = rows.length - 1;
    const next = rows[i] ? `${rows[i]} ${word}` : word;
    if (next.length <= max || !rows[i]) rows[i] = next;
    else rows.push(word);
  }
  return rows;
}

function project(theme, entry, index) {
  const label = `${entry.name}. ${entry.description} ${entry.language}. ${entry.tags.join(', ')}. Open repository.`;
  const card = makeCard(theme, 630, 218, label);
  let body = box(30, 24, 13, 13, theme.squares[3], 2) +
    card.text(54, 36, 'repository', 16, { fill: theme.muted }) +
    card.text(598, 36, '↗', 22, { anchor: 'end', fill: theme.accent });
  const lines = wrap(entry.description, 20, 564);
  const firstY = 119;
  const content = card.text(32, 82, entry.name, fitted(entry.name, 27, 566), { weight: true }) +
    lines.slice(0, 2).map((value, i) => card.text(32, firstY + i * 25, value, fitted(value, 20, 566), { fill: theme.muted })).join('') +
    square(33, 173, 13, color(languageColors[entry.language], theme.accent)) +
    card.text(55, 185, entry.language, 17);
  body += motion(content, index * 200);
  let x = 78 + widthOf(entry.language, 17);
  const sizes = entry.tags.map(tag => widthOf(tag, 16) + 22);
  const scale = Math.min(1, (604 - x - Math.max(0, sizes.length - 1) * 8) /
    Math.max(1, sizes.reduce((total, value) => total + value, 0)));
  entry.tags.forEach((tag, i) => {
    const w = sizes[i] * scale;
    body += motion(box(x, 164, w, 30, theme.wash, 6, theme.border) +
      card.text(x + w / 2, 184, tag, 16 * scale, { anchor: 'middle', fill: theme.muted }), index * 200 + 380 + i * 135);
    x += w + 8;
  });
  return { card, body, label, url: entry.url };
}

function linkButton(theme, entry, index) {
  const label = `Open ${entry.name}`;
  const card = makeCard(theme, 294, 79, label);
  const body = motion(icon(entry.icon, 26, 23, 32, theme, true) +
    card.text(73, 48, entry.name, fitted(entry.name, 23, 159), { weight: true }) +
    card.text(268, 48, '↗', 19, { anchor: 'end', fill: theme.muted }), index * 180, 'flip');
  return { card, body, label, url: entry.url };
}

function footer(theme) {
  const label = 'git push origin main. Everything up-to-date.';
  const card = makeCard(theme, 1280, 118, label);
  let body = card.heading('git push origin main');
  for (let i = 0; i < 46; i++) {
    const x = 32 + i * 19.5;
    body += square(x, 72, 15, theme.squares[0]);
    body += motion(square(x, 72, 15, theme.squares[i % 5 === 0 ? 4 : 3]), i * 40, 'flip');
  }
  body += motion(card.text(1247, 85, 'Everything up-to-date', 20, { anchor: 'end', fill: theme.accent }), 2000);
  return { card, body, label };
}

const data = await loadData();
const portrait = await readPortrait();
const out = new URL('cards/', here);
await mkdir(out, { recursive: true });
const expected = new Set();

async function render(id, draw, width = '100%') {
  const images = {};
  let metadata;
  for (const [mode, theme] of Object.entries(themes)) {
    const { card, body, label, url } = draw(theme);
    const filename = `${id}-${mode}.svg`;
    images[mode] = `profile/cards/${filename}`;
    await writeFile(new URL(filename, out), await card.svg(body));
    expected.add(filename);
    metadata = { label, url };
  }
  const picture = `<picture><source media="(prefers-color-scheme: dark)" srcset="${images.dark}"><source media="(prefers-color-scheme: light)" srcset="${images.light}"><img alt="${escape(metadata.label)}" src="${images.light}" width="${width}"></picture>`;
  if (metadata.url && !/^https:\/\/|^mailto:/i.test(metadata.url)) throw new Error(`Unsupported link for ${id}`);
  return metadata.url ? `<a href="${escape(metadata.url)}">${picture}</a>` : picture;
}

const row = (...cards) => `<p align="center">${cards.join('\n')}</p>`;
const rows = [
  row(await render('header', theme => header(theme, portrait))),
  row(await render('about', about)),
  row(await render('stack', stack)),
  row(await render('stats', theme => stats(theme, data), '49%'),
    await render('languages', theme => languages(theme, data), '49%')),
  row(await render('streak', theme => streak(theme, data))),
  row(await render('projects', projectsHeading)),
];
let projects = [];
for (const [i, entry] of config.projects.entries()) {
  projects.push(await render(`project-${i + 1}`, theme => project(theme, entry, i), '49%'));
  if (projects.length === 2 || i === config.projects.length - 1) {
    rows.push(row(...projects));
    projects = [];
  }
}
const buttons = [];
for (const [i, entry] of config.links.entries()) {
  buttons.push(await render(`link-${i + 1}`, theme => linkButton(theme, entry, i), '23%'));
}
rows.push(row(...buttons), row(await render('footer', footer)));
await writeFile(new URL('../README.md', here), '<!-- Generated by profile/render.mjs. Edit profile/config.json. -->\n\n' + rows.join('\n\n') + '\n');

for (const name of await readdir(out)) {
  if (/^(?:header|about|stack|stats|languages|streak|projects|project-\d+|link-\d+|footer)-(?:light|dark)\.svg$/.test(name) && !expected.has(name)) {
    await unlink(new URL(name, out));
  }
}
console.log(`Rendered ${expected.size} SVGs for ${config.username} (${data.sample ? 'sample data' : 'GitHub data'}).`);
