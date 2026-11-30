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
    async generateBundle(_options, bundle) {
      for (const entry of Object.values(bundle)) {
        if (!/\.(js|css)$/.test(entry.fileName)) continue;
        const source = Buffer.from(entry.type === 'chunk' ? entry.code : entry.source);
        if (source.length < 1024) continue;
        const [br, gz] = await Promise.all([
          brotli(source, {params: {[constants.BROTLI_PARAM_QUALITY]: 6}}),
          gzipAsync(source, {level: 6}),
        ]);
        this.emitFile({type: 'asset', fileName: entry.fileName + '.br', source: br});
        this.emitFile({type: 'asset', fileName: entry.fileName + '.gz', source: gz});
      }
    },
  };
}
