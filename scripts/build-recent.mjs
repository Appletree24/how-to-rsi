// The checked-in snapshot covers posts older than the deployment's Git history.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL('posts/' + name, root), 'utf8'));
const posts = new Set(read('index.json').modules.filter(m => !m.hidden)
  .flatMap(m => m.steps.filter(s => !s.hidden).map(s => m.id + '/' + s.slug)));
const dates = {};
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });

try {
  const shallow = git('rev-parse', '--is-shallow-repository').trim() === 'true';
  const history = git('log', '--format=@%ct:%P', '--name-only', '--no-renames', '--', 'posts');
  let date;
  for (const line of history.split('\n')) {
    if (line.startsWith('@')) {
      const [seconds, parents] = line.slice(1).split(':');
      // A shallow boundary looks like a root commit that added every file.
      date = shallow && !parents ? null :
        new Date((Number(seconds) + 8 * 3600) * 1000).toISOString().slice(0, 10);
    } else if (date && line.startsWith('posts/') && line.endsWith('.md')) {
      const key = line.slice(6, -3);
      if (posts.has(key)) dates[key] ??= date;
    }
  }
} catch {
  console.warn('Git history unavailable, using posts/dates.json');
}

for (const [key, date] of Object.entries(read('dates.json'))) {
  if (posts.has(key)) dates[key] ??= date;
}
const recent = Object.fromEntries(Object.entries(dates).sort((a, b) => b[1].localeCompare(a[1])));
writeFileSync(new URL('posts/recent.json', root), JSON.stringify(recent) + '\n');
