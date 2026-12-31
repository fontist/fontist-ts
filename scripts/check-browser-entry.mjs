#!/usr/bin/env node
// Guards the browser entry: walk its static import graph in dist/ and fail on
// any Node built-in (`node:*`, `fs`, …) or non-browser bare module. The
// portable subset is pure TS + yaml + the WebAssembly/WebCrypto platform APIs.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'dist/browser.js');
const allowedBare = new Set(['yaml']);
const nodeBuiltinRe = /^node:|^(fs|path|os|crypto|child_process|http|https|net|tls|zlib|url|util|stream|events|buffer|process|worker_threads|module|vm|readline|tty|dns|dgram|cluster|assert|timers|string_decoder|querystring|perf_hooks|v8|inspector|async_hooks|constants|domain|punycode|repl|trace_events|wasi|worker)$/;

if (!existsSync(entry)) {
  console.error(`check-browser-entry: ${entry} missing; run npm run build first`);
  process.exit(1);
}

const seen = new Set();
const problems = [];
const importRe = /(?:import|export)\s+(?:type\s+)?[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

function walk(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const text = readFileSync(file, 'utf8');
  let match;
  while ((match = importRe.exec(text)) !== null) {
    const spec = match[1] ?? match[2] ?? match[3];
    if (!spec) continue;
    if (spec.startsWith('node:') || nodeBuiltinRe.test(spec)) {
      problems.push(`${file.replace(root + '/', '')}: imports Node built-in '${spec}'`);
      continue;
    }
    if (spec.startsWith('.')) {
      const target = resolve(dirname(file), spec);
      if (!existsSync(target)) {
        problems.push(`${file.replace(root + '/', '')}: unresolved import '${spec}'`);
        continue;
      }
      walk(target);
      continue;
    }
    if (!allowedBare.has(spec)) {
      problems.push(`${file.replace(root + '/', '')}: imports non-browser module '${spec}'`);
    }
  }
}

walk(entry);
if (problems.length > 0) {
  console.error(`check-browser-entry failed (${problems.length} problems):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`browser entry OK: ${seen.size} dist modules, no Node built-ins`);
