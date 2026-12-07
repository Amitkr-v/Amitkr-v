import { writeFileSync, mkdirSync } from 'node:fs';

const USER = process.env.GH_USER || 'Amitkr-v';
const TOKEN = process.env.GITHUB_TOKEN;
const OUT = 'assets';
const BLUE = '#2563EB', ORANGE = '#F97316';
const THEMES = {
  light: { card: '#F6F8FB', line: '#DDE3EC', text: '#0A0A0A', mute: '#5B6472', blue: '#2563EB', tile: '#EEF2F8', heat: ['#E6EBF3', '#BFD3FF', '#8CB0FF', '#4F83F5', '#2563EB'] },
  dark:  { card: '#111418', line: '#242A33', text: '#FFFFFF', mute: '#9AA4B2', blue: '#4F8CFF', tile: '#171B21', heat: ['#1B2029', '#17306B', '#1E4BB5', '#3B78F0', '#6EA0FF'] },
};
const LANG_COLORS = [BLUE, ORANGE, '#60A5FA', '#FDBA74', '#1E40AF', '#C2410C'];
const F = `font-family="Inter,'Segoe UI',-apple-system,Helvetica,Arial,sans-serif"`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const t = (x, y, s, size, fill, weight = 400, anchor = 'start', ls = 0) =>
  `<text x="${x}" y="${y}" ${F} font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" letter-spacing="${ls}">${esc(s)}</text>`;
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));

const QUERY = `query($login:String!){user(login:$login){
  followers{totalCount}
  repositories(ownerAffiliations:OWNER,isFork:false,first:100,orderBy:{field:PUSHED_AT,direction:DESC}){
    totalCount
    nodes{stargazerCount languages(first:6,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}
  }
  contributionsCollection{
    totalCommitContributions totalPullRequestContributions totalIssueContributions
    contributionCalendar{totalContributions weeks{contributionDays{contributionCount date}}}
  }}}`;

export async function fetchData() {
  if (!TOKEN) throw new Error('GITHUB_TOKEN is missing');
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-stats' },
    body: JSON.stringify({ query: QUERY, variables: { login: USER } }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join('; '));
  if (!json.data?.user) throw new Error(`User ${USER} not found`);
  return json.data.user;
}

export function summarize(u) {
  const repos = u?.repositories?.nodes ?? [];
  const cc = u?.contributionsCollection ?? {};
  const langs = {};
  let stars = 0;
  for (const r of repos) {
    stars += r?.stargazerCount ?? 0;
    for (const e of r?.languages?.edges ?? []) {
      const n = e?.node?.name; if (!n) continue;
      langs[n] = (langs[n] || 0) + (e.size || 0);
    }
  }
  const total = Object.values(langs).reduce((a, b) => a + b, 0);
  const top = Object.entries(langs).sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([name, size]) => ({ name, pct: total ? (size / total) * 100 : 0 }));
  const days = (cc.contributionCalendar?.weeks ?? []).flatMap((w) => w.contributionDays ?? []);
  return {
    stats: [
      ['Contributions', cc.contributionCalendar?.totalContributions ?? 0],
      ['Commits', cc.totalCommitContributions ?? 0],
      ['Pull requests', cc.totalPullRequestContributions ?? 0],
      ['Stars earned', stars],
    ],
    repos: u?.repositories?.totalCount ?? 0,
    followers: u?.followers?.totalCount ?? 0,
    top, weeks: cc.contributionCalendar?.weeks ?? [], days,
  };
}

export function render(d, c) {
  const W = 900, H = 440;
  let b = `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="20" fill="${c.card}" stroke="${c.line}"/>`;
  // stat tiles
  const tw = 200, gap = 12;
  d.stats.forEach(([label, val], i) => {
    const x = 28 + i * (tw + gap);
    b += `<rect x="${x}" y="28" width="${tw}" height="84" rx="14" fill="${c.tile}"/>`;
    b += `<rect x="${x + 18}" y="46" width="22" height="3" rx="1.5" fill="${i % 2 ? ORANGE : BLUE}"/>`;
    b += t(x + 18, 84, fmt(val), 32, c.text, 800) + t(x + 18, 102, label.toUpperCase(), 10, c.mute, 700, 'start', 1.2);
  });
  // languages
  b += t(28, 150, 'TOP LANGUAGES', 11, ORANGE, 700, 'start', 1.4);
  const barX = 28, barW = W - 56;
  b += `<clipPath id="bar"><rect x="${barX}" y="162" width="${barW}" height="12" rx="6"/></clipPath><rect x="${barX}" y="162" width="${barW}" height="12" rx="6" fill="${c.tile}"/><g clip-path="url(#bar)">`;
  let cx = barX;
  d.top.forEach((l, i) => { const w = (l.pct / 100) * barW; b += `<rect x="${cx}" y="162" width="${w}" height="12" fill="${LANG_COLORS[i % LANG_COLORS.length]}"/>`; cx += w; });
  b += '</g>';
  if (!d.top.length) b += t(28, 198, 'No language data yet', 12, c.mute, 500);
  d.top.forEach((l, i) => {
    const x = 28 + i * 142;
    b += `<circle cx="${x + 5}" cy="196" r="5" fill="${LANG_COLORS[i % LANG_COLORS.length]}"/>` + t(x + 16, 200, `${l.name} ${l.pct.toFixed(0)}%`, 12, c.text, 600);
  });
  // heatmap
  b += t(28, 244, 'CONTRIBUTIONS · LAST 12 MONTHS', 11, c.blue, 700, 'start', 1.4);
  const weeks = d.weeks.slice(-52), cell = 11, step = 14, hx = 28, hy = 262;
  const max = Math.max(1, ...d.days.map((x) => x.contributionCount || 0));
  weeks.forEach((w, wi) => (w.contributionDays ?? []).forEach((day, di) => {
    const n = day.contributionCount || 0;
    const lvl = n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4));
    const fill = lvl === 4 && n === max ? ORANGE : c.heat[lvl];
    b += `<rect x="${hx + wi * step}" y="${hy + di * step}" width="${cell}" height="${cell}" rx="3" fill="${fill}"/>`;
  }));
  // legend + footer
  const ly = 382;
  b += t(28, ly + 9, 'Less', 11, c.mute, 500);
  c.heat.forEach((h, i) => { b += `<rect x="${60 + i * 16}" y="${ly}" width="11" height="11" rx="3" fill="${h}"/>`; });
  b += t(60 + 5 * 16 + 4, ly + 9, 'More', 11, c.mute, 500) + `<rect x="${60 + 5 * 16 + 38}" y="${ly}" width="11" height="11" rx="3" fill="${ORANGE}"/>` + t(60 + 5 * 16 + 54, ly + 9, 'Best day', 11, c.mute, 500);
  b += `<line x1="28" y1="408" x2="${W - 28}" y2="408" stroke="${c.line}"/>`;
  b += t(28, 428, `${d.repos} public repos  ·  ${fmt(d.followers)} followers  ·  @${USER}`, 12, c.mute, 500);
  b += t(W - 28, 428, `Updated ${new Date().toISOString().slice(0, 10)}`, 12, c.mute, 500, 'end');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none">${b}</svg>`;
}

export function writeAll(d) {
  mkdirSync(OUT, { recursive: true });
  for (const [mode, c] of Object.entries(THEMES)) writeFileSync(`${OUT}/stats_${mode}.svg`, render(d, c));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    writeAll(summarize(await fetchData()));
    console.log('stats generated');
  } catch (e) {
    console.error('Stats generation failed:', e.message);
    process.exit(1); // keep the previous SVGs untouched
  }
}
