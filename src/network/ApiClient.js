// 2026-09-11 跨机：开发模式下用「当前主机名」而不是写死 localhost，
// 这样别人用 http://<你的局域网IP>:5173 访问时，API 会自动指向 http://<同一IP>:3001/api。
// 2026-10-10：`import.meta.env` 是 **Vite 专有**的，Node 里是 undefined。
// 服务端为了 PVP 权威模拟会 import 到 src/ 下的战斗模块，万一链路把这里拖进 Node，
// 原来会直接 `Cannot read properties of undefined (reading 'VITE_API_BASE_URL')` 把服务端整个崩掉。
// 现在用可选链兜底：非浏览器环境拿到的只是一个用不到的默认地址，绝不会崩。
const VITE_ENV = import.meta.env ?? {};
const DEV_HOST = (() => {
  try { return globalThis.location?.hostname || 'localhost'; } catch { return 'localhost'; }
})();
const DEFAULT_BASE_URL = VITE_ENV.VITE_API_BASE_URL
  || (VITE_ENV.DEV ? `http://${DEV_HOST}:3001/api` : '/api');

import { notifySessionReplaced } from '../core/SessionReplaced.js';

export class ApiError extends Error {
  constructor(message, status = 0, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export class ApiClient {
  constructor({ baseUrl = DEFAULT_BASE_URL, getToken = () => '' } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.getToken = getToken;
  }

  async request(path, options = {}) {
    const token = this.getToken();
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && options.body != null) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);

    let response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, { ...options, headers });
    } catch (error) {
      throw new ApiError('无法连接服务器，请确认后端已经启动', 0, error);
    }

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : await response.text();
    // An old account's result must not reach *any* caller after a session switch.
    if (token !== this.getToken()) {
      const error = new Error('账号已切换，已忽略旧账号请求');
      error.name = 'AbortError';
      throw error;
    }
    if (!response.ok) {
      if (response.status === 401 && data && typeof data === 'object' && data.code === 'SESSION_REPLACED') {
        notifySessionReplaced(data);
      }
      throw new ApiError(data?.message || `请求失败(${response.status})`, response.status, data);
    }
    // 2026-10-12：任何接口返回的「权威卡表」都立刻应用到本地与玩家快照 —— 否则会出现
    // 「任务拿到的卡当次带不进战团，刷新后又能带」的问题。
    // 原因链：任务领奖服务端已返回 cardInventory（questRewardAuthority20260908.js:205），
    //        但客户端没应用它 → authStore.snapshot.cardInventory 还是旧的 →
    //        保存战团时的"按服务端拥有卡过滤"会把刚拿到的卡当成"未拥有"过滤掉。
    // 用全局句柄避免 ApiClient ↔ App/AuthStore 的循环依赖。
    if (data && typeof data === 'object' && data.cardInventory) {
      try {
        const appCardInventory = globalThis.__clbwzAppInstance?.cardInventory;
        if (appCardInventory?.applyServerSnapshot) appCardInventory.applyServerSnapshot(data.cardInventory);
        const snapshot = globalThis.__clbwzAuthStore?.snapshot;
        if (snapshot) snapshot.cardInventory = data.cardInventory;
      } catch { /* 快照应用失败不应影响接口本身的返回值 */ }
    }
    return data;
  }

  get(path) { return this.request(path); }
  post(path, body) { return this.request(path, { method: 'POST', body: JSON.stringify(body ?? {}) }); }
  put(path, body) { return this.request(path, { method: 'PUT', body: JSON.stringify(body ?? {}) }); }
  delete(path, body) { return this.request(path, { method: 'DELETE', body: body == null ? undefined : JSON.stringify(body) }); }
}
