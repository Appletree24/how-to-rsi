// Build with the same Markdown parser as the reader. Never index by globbing
// posts/: hidden and unlisted notes must stay out of the public search index.
import { readFile, writeFile } from 'node:fs/promises';
import marked from '../vendor/marked.min.js';

const posts = new URL('../posts/', import.meta.url);
const read = path => readFile(new URL(path, posts), 'utf8');
const { modules } = JSON.parse(await read('index.json'));

// Mirrors index.html's heading renderer, including duplicates at other depths.
function parseSections(markdown) {
  const counts = new Map();
  const renderer = new marked.Renderer();
  renderer.heading = function (token) {
    const base = token.text.toLowerCase().trim().replace(/<[^>]+>/g, '')
      .replace(/[^\w一-鿿]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
    const n = (counts.get(base) || 0) + 1;
    counts.set(base, n);
    const anchor = n === 1 ? base : base + '-' + n;
    const tag = 'h' + token.depth;
    return `<${tag} id="${anchor}">${this.parser.parseInline(token.tokens)}</${tag}>\n`;
  };

  // Split only at actual outline entries, never at # lines inside code fences.
  const html = marked.parse(markdown, { renderer });
  const chunks = html.split(/<h[23] id="([\w一-鿿-]+)">([\s\S]*?)<\/h[23]>/g);
  const sections = [{ anchor: '', heading: '', text: plain(chunks[0]) }];
  for (let i = 1; i < chunks.length; i += 3) {
    sections.push({ anchor: chunks[i], heading: plain(chunks[i + 1]), text: plain(chunks[i + 2]) });
  }
  return sections;
}

// Remove markup before decoding entities so literal code like <div> survives.
const entities = { amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>', nbsp: ' ' };
function plain(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '')
    // Keep diagram labels searchable without showing flowchart syntax in excerpts.
    .replace(/<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g, (_, source) =>
      (source.match(/&quot;[\s\S]*?&quot;/g) || []).join(' ').replace(/&quot;|&lt;br\s*\/?&gt;/gi, ' '))
    .replace(/<\/?(?:em|strong|del|code|a)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(amp|quot|#39|lt|gt|nbsp);/g, (_, name) => entities[name])
    .replace(/\s+/g, ' ').trim();
}

const index = {};
for (const mod of modules) {
  if (mod.hidden) continue;
  if (mod.overview) index['/' + mod.id] = parseSections(await read(mod.id + '/' + mod.overview));
  for (const step of mod.steps || []) {
    if (step.hidden) continue;
    const path = mod.id + '/' + step.slug;
    index['/' + path] = parseSections(await read(path + '.md'));
  }
}
await writeFile(new URL('search-index.json', posts), JSON.stringify(index));
console.log('Indexed ' + Object.keys(index).length + ' public pages.');
