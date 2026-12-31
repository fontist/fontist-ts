// Mirrors spec/fontist/utils/cache_index_spec.rb (Ruby gem): the URL→path
// cache map persists across instances.
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DownloadCache } from '../../src/download/downloadCache.js';
import { testEnv } from '../helpers/index.js';

describe('DownloadCache map persistence', () => {
  it('persists entries through map.yml across cache instances', async () => {
    const e = await testEnv();
    const source = path.join(e.home, 'source.ttf');
    await fsp.writeFile(source, 'bytes');
    const first = new DownloadCache(e.ctx);
    const storedA = await first.put('https://x/a', source);
    const storedB = await first.put('https://x/b', source);

    const reloaded = new DownloadCache(e.ctx);
    expect(await reloaded.get('https://x/a')).toBe(storedA);
    expect(await reloaded.get('https://x/b')).toBe(storedB);
    expect(await reloaded.allFetched(['https://x/a', 'https://x/b'])).toBe(true);

    await reloaded.clear();
    const cleared = new DownloadCache(e.ctx);
    expect(await cleared.get('https://x/a')).toBeNull();
    expect(await cleared.allFetched(['https://x/a', 'https://x/b'])).toBe(false);
  });
});
