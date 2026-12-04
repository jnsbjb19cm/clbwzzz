import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { promisify } from 'node:util';

const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

// Compress immutable client code at build time, outside the battle server.
export function compressClientBundles() {
  return {
    name: 'compress-client-bundles',
    apply: 'build',
    enforce: 'post',
    async writeBundle(options, bundle) {
      for (const entry of Object.values(bundle)) {
        if (!/\.(js|css)$/.test(entry.fileName)) continue;
        const file = path.resolve(options.dir, entry.fileName);
        const source = await readFile(file);
        if (source.length < 1024) continue;
        const [br, gz] = await Promise.all([
          brotli(source, {params: {[constants.BROTLI_PARAM_QUALITY]: 6}}),
          gzipAsync(source, {level: 6}),
        ]);
        await Promise.all([writeFile(file + '.br', br), writeFile(file + '.gz', gz)]);
      }
    },
  };
}
