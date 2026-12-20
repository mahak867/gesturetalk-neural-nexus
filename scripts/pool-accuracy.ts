// Pool several accuracy-test downloads (Settings > Check accuracy > Download JSON) from
// different teammates into one measured result.
//
// Run:  npm run pool:accuracy -- path/to/gesturetalk-accuracy-*.json ...
// Options: --out FILE (default docs/accuracy-team.json)
// Writes the pooled JSON and prints a short markdown summary. Every number comes from the
// files given; malformed, simulated and duplicate sessions are listed and left out.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { poolFiles, pooledMarkdown } from '../app/lib/pooled';

const args = process.argv.slice(2);
let out = 'docs/accuracy-team.json';
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i] ?? out;
  else if (args[i] !== '--') files.push(args[i]);
}
if (!files.length) {
  console.error('Usage: npm run pool:accuracy -- session1.json session2.json ... [--out docs/accuracy-team.json]');
  process.exit(1);
}

const read = files.map((f) => {
  try {
    return { name: basename(f), data: JSON.parse(readFileSync(f, 'utf8')) as unknown };
  } catch {
    return { name: basename(f), data: null };
  }
});
const pooled = poolFiles(read);
if (!pooled.sessions.length) {
  console.error(pooledMarkdown(pooled));
  console.error('\nNo usable sessions: nothing written.');
  process.exit(1);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(pooled, null, 2) + '\n');
console.log(pooledMarkdown(pooled));
console.log(`\nWrote ${out}`);
