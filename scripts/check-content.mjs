// Run after the two static index builders, from any working directory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => JSON.parse(readFileSync(new URL('../posts/' + name + '.json', import.meta.url), 'utf8'));
const { modules, picks } = read('index');
const dates = read('recent');
const index = read('search-index');
const pages = new Set(), notes = new Set(), tracks = new Set();
for (const mod of modules.filter(m => !m.hidden)) {
  if (mod.overview) pages.add('/' + mod.id);
  for (const step of mod.steps.filter(s => !s.hidden)) {
    const path = mod.id + '/' + step.slug;
    assert(!notes.has(path), 'Duplicate note: ' + path);
    notes.add(path);
    pages.add('/' + path);
  }
  for (const route of mod.routes || []) {
    assert(!tracks.has(route.id), 'Duplicate route: ' + route.id);
    tracks.add(route.id);
    assert(route.slugs.length && new Set(route.slugs).size === route.slugs.length);
    for (const slug of route.slugs) assert(notes.has(mod.id + '/' + slug), 'Missing step: ' + slug);
  }
}
for (const item of picks) assert(notes.has(item.path), 'Invalid pick: ' + item.path);
for (const key of Object.keys(dates)) assert(notes.has(key), 'Invalid recent note: ' + key);
assert.deepEqual(new Set(Object.keys(index)), pages);
for (const [page, parts] of Object.entries(index)) {
  assert.equal(parts[0].anchor, '');
  assert.equal(new Set(parts.map(p => p.anchor)).size, parts.length, 'Duplicate section on ' + page);
}
console.log('Verified', notes.size, 'notes,', pages.size, 'indexed pages and', tracks.size, 'routes.');
