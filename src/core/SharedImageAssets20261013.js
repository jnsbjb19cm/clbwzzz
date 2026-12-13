// One decoded image per exact asset version, shared by preload and rendering.
const images = new Map();
const pending = new Map();
const failedAt = new Map();
const jsonCache = new Map();
const jsonPending = new Map();
const jsonFailedAt = new Map();

export function spriteAssetUrl(input) {
  // Metadata and pixels must switch together: the grid contains the same
  // animation frames in a GPU-sized texture with different source coordinates.
  let url = String(input).replace(
    /^(\/sprites\/(?:unit_anim\/(?:2|6|20|21|25|28|32|36|41|51|58|60|66|67|qualityLightCircle)|skill_anim\/(?:503|517)))\.(json|png)(?=\?|$)/,
    (_, path, extension) => path.endsWith('/qualityLightCircle')
      ? path + '.grid.' + extension : path + (extension === 'png' ? '.tight.webp' : '.tight.json'),
  );
  url = url.replace(/^\/sprites\/unit_anim\/(70|75)\.json(?=\?|$)/, '/sprites/unit_anim/$1.tight.json');
  if (url === '/sprites/unit_anim/58.tight.webp') return url + '?v=mushroom-idle-2';
  if (/\.grid\.json(?:\?|$)/.test(url) && !/[?&]ink=/.test(url)) {
    url += (url.includes('?') ? '&' : '?') + 'ink=1';
  }
  if (/[?&]v=/.test(url)) return url;
  let version;
  if (/^\/sprites\/cards\/77\.png(?:\?|$)/.test(url)) return url + (url.includes('?') ? '&' : '?') + 'v=20261118-frost-portrait-v5';
  if (/^\/sprites\/units\/77\.png(?:\?|$)/.test(url)) return url + (url.includes('?') ? '&' : '?') + 'v=20261118-frost-video-v2';
  if (/^\/sprites\/(cards|units)\//.test(url)) version = /^\/sprites\/(cards|units)\/70\.png/.test(url) ? '20261016-corn-original' : '20260625f';
  else if (url.startsWith('/sprites/skill_anim/')) version = '20260801-animation-sync';
  else if (url.startsWith('/sprites/unit_anim/')) {
    const res = url.split('/').at(-1).split('.')[0];
    version = ['freeze','vertigo','bump','qualityLightCircle'].includes(res) ? 'fx-20260802'
      : res === '8' ? '20260909-bigear-mouth'
      : res === '77' ? '20261124-frost-pages'
      : res === '70' ? '20261123-hd-video'
      : ['31','57'].includes(res) ? '20260909-dark-features' : '20260826a';
  }
  return version ? url + (url.includes('?') ? '&' : '?') + 'v=' + version : url;
}

export function getSharedImage(url) { return images.get(spriteAssetUrl(url)) ?? null; }
export function loadSharedImage(url, { retry = false, timeoutMs = 15000 } = {}) {
  const key = spriteAssetUrl(url);
  if (images.has(key)) return Promise.resolve(images.get(key));
  if (pending.has(key)) return pending.get(key);
  if (!retry && Date.now() - (failedAt.get(key) ?? -Infinity) < 2000) return Promise.resolve(null);
  const promise = new Promise(resolve => {
    if (typeof Image === 'undefined') { resolve(null); return; }
    const image = new Image();
    image.decoding = 'async';
    let ended = false;
    let request;
    let blobUrl;
    const finish = drawable => {
      if (ended) {
        drawable?.close?.();
        return;
      }
      ended = true;
      clearTimeout(timer);
      image.onload = image.onerror = null;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      if (drawable) { images.set(key, drawable); failedAt.delete(key); }
      else failedAt.set(key, Date.now());
      resolve(drawable);
    };
    const timer = setTimeout(() => { request?.abort(); finish(null); }, timeoutMs);
    image.onload = async () => {
      try { await image.decode?.(); finish(image); }
      catch { finish(null); }
    };
    image.onerror = () => finish(null);
    const isBattleTexture = /\.tight\.webp(?:\?|$)/.test(key)
      || /^\/sprites\/unit_anim\/45\.\w+\.runtime\.png(?:\?|$)/.test(key);
    if (!isBattleTexture || typeof createImageBitmap !== 'function') {
      image.src = key;
      return;
    }
    // Decode the large combat texture before publishing it to either renderer.
    // Both preload and battle share this drawable and a single network request.
    request = new AbortController();
    fetch(key, {signal:request.signal}).then(async response => {
      if (!response.ok) { finish(null); return; }
      const blob = await response.blob();
      if (ended) return;
      try {
        finish(await createImageBitmap(blob));
      } catch {
        if (ended) return;
        blobUrl = URL.createObjectURL(blob);
        image.src = blobUrl;
      }
    }).catch(() => finish(null));
  }).finally(() => pending.delete(key));
  pending.set(key,promise);
  return promise;
}

export function loadSharedAssetJson(url, { retry = false } = {}) {
  const key = spriteAssetUrl(url);
  if (jsonCache.has(key)) return Promise.resolve(jsonCache.get(key));
  if (jsonPending.has(key)) return jsonPending.get(key);
  if (!retry && Date.now() - (jsonFailedAt.get(key) ?? -Infinity) < 2000) return Promise.resolve(null);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),15000);
  const promise = fetch(key,{signal:controller.signal})
    .then(r=>r.ok ? r.json() : null).catch(()=>null)
    .then(data=>{
      if(data) { jsonCache.set(key,data);jsonFailedAt.delete(key); }
      else jsonFailedAt.set(key,Date.now());
      return data;
    })
    .finally(()=>{clearTimeout(timer);jsonPending.delete(key);});
  jsonPending.set(key,promise);
  return promise;
}
