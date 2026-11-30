import { readdirSync } from 'node:fs';

// Mounted at /assets ahead of express.static. Range requests use the original
// file, and builds without sidecars continue to work through express.static.
export function serveClientBundles(directory) {
  const files = new Set(readdirSync(directory, {withFileTypes: true})
    .filter(entry => entry.isFile()).map(entry => entry.name));
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const name = req.path.slice(1);
    if (!/^[\w.-]+-[\w-]{8,}\.(?:js|css)$/.test(name) || !files.has(name)) return next();
    res.vary('Accept-Encoding');
    const encodings = [];
    if (files.has(name + '.br')) encodings.push('br');
    if (files.has(name + '.gz')) encodings.push('gzip');
    const encoding = !req.headers.range && req.headers['accept-encoding']
      && req.acceptsEncodings(...encodings, 'identity');
    if (!encoding || encoding === 'identity') return next();
    res.sendFile(name + (encoding === 'br' ? '.br' : '.gz'), {
      root: directory, immutable: true, maxAge: '1y',
      headers: {
        'Content-Type': name.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
        'Content-Encoding': encoding,
      },
    }, err => { if (err) next(err); });
  };
}
