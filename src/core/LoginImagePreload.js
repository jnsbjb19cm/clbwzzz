export const LOGIN_IMAGE_URLS = ['/background/hallbackground.png'];

let started;
export const loginImagePreloadState = { total: LOGIN_IMAGE_URLS.length, loaded: 0, failed: 0, complete: false };

// Start on the login page, with the next scene at low priority.
// Neither authentication nor startup awaits this promise. Failed images can load normally later.
export function preloadLoginImages() {
  if (started) return started;
  if (typeof Image === 'undefined') return Promise.resolve(loginImagePreloadState);
  let cursor = 0;
  const load = src => new Promise(resolve => {
    const img = new Image();
    img.fetchPriority = 'low';
    let settled = false;
    const finish = ok => {
      if (settled) return;
      settled = true;

      img.onload = img.onerror = null;
      loginImagePreloadState[ok ? 'loaded' : 'failed']++;
      resolve();
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = src;
  });
  const worker = async () => { while (cursor < LOGIN_IMAGE_URLS.length) await load(LOGIN_IMAGE_URLS[cursor++]); };
  started = Promise.all(Array.from({ length: LOGIN_IMAGE_URLS.length }, worker)).then(() => {
    loginImagePreloadState.complete = true;
    return loginImagePreloadState;
  });
  return started;
}

void preloadLoginImages();
