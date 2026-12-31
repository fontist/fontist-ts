#!/usr/bin/env node
// Fetch the fontist/formulas corpus (the v5 branch's Formulas/ tree) at the
// revision pinned in FORMULAS_REV, for the corpus conformance spec.
// usage: node scripts/corpus-fetch.mjs [dest]   (default ./.corpus/formulas)
// FONTIST_FORMULAS_SRC may name an existing formulas checkout holding Formulas/.
// The pinned GitHub tarball is a single ~38 MB transfer; only Formulas/ is extracted.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dest = resolve(process.argv[2] ?? join(root, '.corpus', 'formulas'));
const rev = readFileSync(join(root, 'FORMULAS_REV'), 'utf8').trim();
const formulas = join(dest, 'Formulas');

if (!existsSync(formulas)) {
  mkdirSync(dest, { recursive: true });
  if (process.env.FONTIST_FORMULAS_SRC) {
    cpSync(join(process.env.FONTIST_FORMULAS_SRC, 'Formulas'), formulas, { recursive: true });
  } else {
    const url = `https://github.com/fontist/formulas/archive/${rev}.tar.gz`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`formulas archive ${rev}: HTTP ${res.status}`);
    const archive = join(dest, `formulas-${rev}.tar.gz`);
    writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
    execFileSync('tar', [
      '-xzf',
      archive,
      '-C',
      dest,
      '--strip-components=1',
      `formulas-${rev}/Formulas`,
    ]);
    rmSync(archive, { force: true });
  }
}
const count = execFileSync('find', [formulas, '-name', '*.yml'], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .filter(Boolean).length;
console.log(`corpus-fetch: ${count} formulas at ${rev}`);
