/**
 * 登录 / 注册 / 忘记密码。
 *
 * - 登录只填写账号和密码；注册时额外填写游戏昵称。
 * - 登录态仅持续当前浏览器会话，重新打开网站需要再次登录。
 * - 注册与老账号首次升级会展示一次恢复码；忘记密码使用“账号 + 恢复码”重置。
 */
import './LoginForest.css';
import { authStore } from '../core/AuthStore.js';
import { validateNickname } from '../core/ContentFilter.js';

export class LoginView {
  constructor({ onSuccess, initialNotice = '' } = {}) {
    this.onSuccess = onSuccess;
    this.initialNotice = String(initialNotice || '');
    this.mode = 'login';
    this.busy = false;
    this.recoveryNext = 'game';
    this.pendingSuccessMeta = {};
  }

  render(root) {
    this.root = root;
    this.root.innerHTML = `
      <div class="login-screen">
        <div class="login-backdrop" aria-hidden="true"></div>
        <div class="login-shell">
          <header class="forest-heading">
            <h1 id="login-title">丛林保卫战</h1>
            <p>收集卡牌，组建你的森林战团。</p>
          </header>
          <div class="forest-greeter">
            <button class="forest-greeter-character" type="button" aria-label="和花生射手说话">
              <img src="/sprites/cards/1.png" alt="" draggable="false" />
              <span>花生射手</span>
            </button>
            <p class="forest-greeter-speech" aria-live="polite" aria-atomic="true"></p>
          </div>
          <section class="login-card" aria-labelledby="login-card-title">
            <header class="login-card-head">
              <img class="forest-crest" src="/sprites/cards/圣盾术.png" alt="" />
              <div>
                <span class="login-card-kicker">森林通行证</span>
                <h2 class="login-card-title" id="login-card-title">欢迎回来</h2>
                <p class="login-sub" id="login-sub">登录账号进入魔幻森林</p>
              </div>
            </header>

            <div class="login-tabs" id="login-tabs" role="tablist" aria-label="账号操作">
              <button type="button" class="login-tab active" data-mode="login" role="tab" aria-selected="true">登录</button>
              <button type="button" class="login-tab" data-mode="register" role="tab" aria-selected="false">注册</button>
            </div>

            <form id="login-form" autocomplete="off">
              <label class="login-field" data-icon="user">
                <span>账号（3 位以上）</span>
                <input id="login-username" type="text" maxlength="20" autocomplete="username" placeholder="请输入账号" required />
              </label>
              <label class="login-field" id="login-nickname-field" data-icon="badge" hidden>
                <span>游戏昵称（1～20 个字符）</span>
                <input id="login-nickname" type="text" maxlength="20" autocomplete="off" placeholder="给你的勇士取个名字" />
              </label>
              <label class="login-field" data-icon="lock">
                <span>密码（6 位以上）</span>
                <div class="login-input-wrap">
                  <input id="login-password" type="password" maxlength="64" autocomplete="current-password" placeholder="请输入密码" required />
                  <button type="button" id="login-password-toggle" class="login-eye" aria-label="显示密码" aria-pressed="false">显示</button>
                </div>
              </label>
              <div class="login-error" id="login-error" role="alert"></div>
              <button type="submit" id="login-submit" class="login-submit">登录</button>
              <button type="button" id="login-forgot" class="login-link">忘记密码？</button>
            </form>

            <form id="login-reset-form" autocomplete="off" hidden>
              <label class="login-field" data-icon="user">
                <span>账号</span>
                <input id="reset-username" type="text" maxlength="20" autocomplete="username" placeholder="请输入账号" required />
              </label>
              <label class="login-field" data-icon="key">
                <span>恢复码</span>
                <input id="reset-code" type="text" maxlength="32" autocomplete="off" placeholder="例如 ABCD-EFGH-IJKL" required />
              </label>
              <label class="login-field" data-icon="lock">
                <span>新密码（6 位以上）</span>
                <input id="reset-password" type="password" maxlength="64" autocomplete="new-password" placeholder="请输入新密码" required />
              </label>
              <label class="login-field" data-icon="lock">
                <span>再次输入新密码</span>
                <input id="reset-password-confirm" type="password" maxlength="64" autocomplete="new-password" placeholder="请再次输入新密码" required />
              </label>
              <div class="login-error" id="reset-error" role="alert"></div>
              <button type="submit" id="reset-submit" class="login-submit">重置密码</button>
              <button type="button" id="reset-back" class="login-link">返回登录</button>
            </form>

            <section id="login-recovery-panel" class="login-recovery-panel" hidden>
              <div class="login-recovery-head">
                <span class="login-recovery-icon" aria-hidden="true">!</span>
                <div>
                  <h3>请保存你的账号恢复码</h3>
                  <p>以后忘记密码时，需要用它重置密码。恢复码只显示这一次，不会保存在浏览器里。</p>
                </div>
              </div>
              <div id="login-recovery-code" class="login-recovery-code"></div>
              <div class="login-recovery-actions">
                <button type="button" id="login-recovery-copy" class="login-submit login-submit-ghost">复制恢复码</button>
                <button type="button" id="login-recovery-confirm" class="login-submit">我已保存</button>
              </div>
              <div class="login-error" id="recovery-tip" role="status"></div>
            </section>

            <p class="login-card-foot">关闭浏览器后需重新登录</p>
          </section>
        </div>
        <footer class="forest-filings" aria-label="网站备案信息">
          <span data-filing="icp"><i aria-hidden="true"></i><span>ICP备案（预留）</span></span>
          <span data-filing="police"><img class="forest-filing-icon" src="/备案图标.png" alt="" width="14" height="14" /><span>公安备案（预留）</span></span>
        </footer>
      </div>`;
    const greeterLines = [
      '嘿，你回来啦！今天想带谁上场？',
      '带上核桃卫兵怎么样？他在前面，我在后面输出。',
      '你负责排阵，我负责瞄准。说好了啊！',
      '等等，刚才你是不是想问我的弹药少了几颗？',
      '我只是尝了一颗。好吧，两颗。',
      '你笑了？下回训练我给你留一颗。',
      '对了，正式介绍一下，我叫花生射手。',
      '对，就是花生。你见过外壳这么硬的豌豆吗？',
      '你还在听啊？那我告诉你一个秘密。',
      '我第一次上场，紧张到把弹药全射在了核桃背上。',
      '核桃没说话，只往前挪了半步。那是它叫我跟上的意思。',
      '今天开打也别急。先看看对面怎么摆，我等你发话。',
      '准备好了就进森林吧，咱们场上见！',
    ];
    const speech = this.root.querySelector('.forest-greeter-speech');
    let line = 0;
    speech.textContent = greeterLines[line];
    this.root.querySelector('.forest-greeter-character').addEventListener('click', () => {
      line = (line + 1) % greeterLines.length;
      speech.textContent = greeterLines[line];
    });
    for (const [key, number, url] of [
      ['icp', import.meta.env.VITE_ICP_RECORD_NUMBER?.trim() || '黑ICP备2026016596号-1', 'https://beian.miit.gov.cn/'],
      ['police', import.meta.env.VITE_POLICE_RECORD_NUMBER?.trim() || '黑公网安备23010902010575号', import.meta.env.VITE_POLICE_RECORD_URL?.trim() || 'https://beian.mps.gov.cn/#/query/webSearch?code=23010902010575'],
    ]) {
      if (!number?.trim()) continue;
      const label = this.root.querySelector(`[data-filing="${key}"] > span`);
      label.textContent = number;
      if (url?.startsWith('https://')) {
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = number;
        label.replaceWith(link);
      }
    }

    this.root.querySelectorAll('.login-tab').forEach((btn) => {
      btn.addEventListener('click', () => this.setMode(btn.dataset.mode));
    });
    this.root.querySelector('#login-form').addEventListener('submit', (event) => {
      event.preventDefault();
      void this.submit();
    });
    this.root.querySelector('#login-forgot').addEventListener('click', () => this.setMode('reset'));
    this.root.querySelector('#reset-back').addEventListener('click', () => this.setMode('login'));
    this.root.querySelector('#login-reset-form').addEventListener('submit', (event) => {
      event.preventDefault();
      void this.submitReset();
    });
    this.root.querySelector('#login-recovery-copy').addEventListener('click', () => void this.copyRecoveryCode());
    this.root.querySelector('#login-recovery-confirm').addEventListener('click', () => {
      if (this.recoveryNext === 'game') this.onSuccess?.(this.pendingSuccessMeta || {});
      else this.setMode('login');
    });
    this.root.querySelector('#login-password-toggle')?.addEventListener('click', () => {
      const password = this.root.querySelector('#login-password');
      const toggle = this.root.querySelector('#login-password-toggle');
      if (!password || !toggle) return;
      const visible = password.type === 'password';
      password.type = visible ? 'text' : 'password';
      toggle.textContent = visible ? '隐藏' : '显示';
      toggle.setAttribute('aria-pressed', String(visible));
      toggle.setAttribute('aria-label', visible ? '隐藏密码' : '显示密码');
      password.focus();
    });

    this.setMode('login');
    if (this.initialNotice) {
      this.setError(this.initialNotice);
      this.initialNotice = '';
    }
  }

  setMode(mode) {
    this.mode = mode === 'register' || mode === 'reset' ? mode : 'login';
    const isReset = this.mode === 'reset';
    const isRegister = this.mode === 'register';
    const form = this.root.querySelector('#login-form');
    const resetForm = this.root.querySelector('#login-reset-form');
    const tabs = this.root.querySelector('#login-tabs');
    const recovery = this.root.querySelector('#login-recovery-panel');
    const nicknameField = this.root.querySelector('#login-nickname-field');
    const nicknameInput = this.root.querySelector('#login-nickname');

    if (form) form.hidden = isReset;
    if (resetForm) resetForm.hidden = !isReset;
    if (tabs) tabs.hidden = isReset;
    if (recovery) recovery.hidden = true;
    if (nicknameField) nicknameField.hidden = !isRegister;
    if (nicknameInput) nicknameInput.required = isRegister;

    this.root.querySelectorAll('.login-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === this.mode);
    });

    const submit = this.root.querySelector('#login-submit');
    const forgot = this.root.querySelector('#login-forgot');
    const password = this.root.querySelector('#login-password');
    const passwordToggle = this.root.querySelector('#login-password-toggle');
    const cardTitle = this.root.querySelector('#login-card-title');
    if (submit) submit.textContent = isRegister ? '注册并进入' : '登录';
    if (forgot) forgot.hidden = this.mode !== 'login';
    if (password) password.autocomplete = isRegister ? 'new-password' : 'current-password';
    if (password) password.type = 'password';
    if (passwordToggle) {
      passwordToggle.textContent = '显示';
      passwordToggle.setAttribute('aria-pressed', 'false');
      passwordToggle.setAttribute('aria-label', '显示密码');
    }
    if (cardTitle) cardTitle.textContent = isReset ? '重置密码' : isRegister ? '创建账号' : '欢迎回来';
    this.root.querySelectorAll('.login-tab').forEach((button) => {
      button.setAttribute('aria-selected', String(button.dataset.mode === this.mode));
    });

    const sub = this.root.querySelector('#login-sub');
    if (sub) {
      sub.textContent = isReset
        ? '使用账号恢复码重置密码'
        : isRegister
          ? '创建账号，并给你的勇士取一个名字'
          : '登录账号进入魔幻森林';
    }
    this.setError('');
    this.setResetError('');
    this.busy = false;
  }

  setError(text) {
    const el = this.root.querySelector('#login-error');
    if (el) el.textContent = text;
  }

  setResetError(text) {
    const el = this.root.querySelector('#reset-error');
    if (el) el.textContent = text;
  }

  showRecoveryCode(code, next = 'game', successMeta = {}) {
    const recoveryCode = String(code || '').trim();
    this.pendingSuccessMeta = successMeta || {};
    if (!recoveryCode) {
      if (next === 'game') this.onSuccess?.(this.pendingSuccessMeta);
      else this.setMode('login');
      return;
    }
    this.recoveryNext = next;
    this.root.querySelector('#login-form').hidden = true;
    this.root.querySelector('#login-reset-form').hidden = true;
    this.root.querySelector('#login-tabs').hidden = true;
    const panel = this.root.querySelector('#login-recovery-panel');
    panel.hidden = false;
    this.root.querySelector('#login-recovery-code').textContent = recoveryCode;
    this.root.querySelector('#recovery-tip').textContent = '';
    const sub = this.root.querySelector('#login-sub');
    if (sub) sub.textContent = next === 'game' ? '账号创建完成' : '密码重置完成';
    const cardTitle = this.root.querySelector('#login-card-title');
    if (cardTitle) cardTitle.textContent = '保存恢复码';
  }

  async copyRecoveryCode() {
    const text = this.root.querySelector('#login-recovery-code')?.textContent?.trim();
    if (!text) return;
    const tip = this.root.querySelector('#recovery-tip');
    try {
      await navigator.clipboard.writeText(text);
      if (tip) tip.textContent = '已复制，请保存到安全的位置。';
    } catch {
      if (tip) tip.textContent = '无法自动复制，请手动选中恢复码复制。';
    }
  }

  async submit() {
    if (this.busy) return;
    const username = this.root.querySelector('#login-username').value.trim();
    const password = this.root.querySelector('#login-password').value;
    const nickname = this.root.querySelector('#login-nickname')?.value?.trim() ?? '';
    if (username.length < 3) return this.setError('账号至少 3 位');
    if (password.length < 6) return this.setError('密码至少 6 位');
    if (this.mode === 'register') {
      const nicknameCheck = validateNickname(nickname);
      if (!nicknameCheck.ok) return this.setError(nicknameCheck.message);
    }

    this.busy = true;
    const btn = this.root.querySelector('#login-submit');
    btn.disabled = true;
    btn.textContent = '请稍候…';
    this.setError('');
    try {
      const isNewAccount = this.mode === 'register';
      const result = isNewAccount
        ? await authStore.register({ username, password, nickname })
        : await authStore.login({ username, password });
      this.busy = false;
      btn.disabled = false;
      const successMeta = { isNewAccount, nickname: result?.snapshot?.profile?.nickname ?? nickname };
      if (result?.recoveryCode) {
        this.showRecoveryCode(result.recoveryCode, 'game', successMeta);
      } else {
        this.onSuccess?.(successMeta);
      }
    } catch (error) {
      this.setError(error.message || '操作失败');
      this.busy = false;
      btn.disabled = false;
      btn.textContent = this.mode === 'register' ? '注册并进入' : '登录';
    }
  }

  async submitReset() {
    if (this.busy) return;
    const username = this.root.querySelector('#reset-username').value.trim();
    const recoveryCode = this.root.querySelector('#reset-code').value.trim();
    const newPassword = this.root.querySelector('#reset-password').value;
    const confirm = this.root.querySelector('#reset-password-confirm').value;

    if (username.length < 3) return this.setResetError('账号至少 3 位');
    if (recoveryCode.length < 8) return this.setResetError('请输入正确的恢复码');
    if (newPassword.length < 6) return this.setResetError('新密码至少 6 位');
    if (newPassword !== confirm) return this.setResetError('两次输入的新密码不一致');

    this.busy = true;
    const btn = this.root.querySelector('#reset-submit');
    btn.disabled = true;
    btn.textContent = '正在重置…';
    this.setResetError('');
    try {
      const result = await authStore.resetPassword({ username, recoveryCode, newPassword });
      this.busy = false;
      btn.disabled = false;
      btn.textContent = '重置密码';
      this.showRecoveryCode(result?.recoveryCode, 'login');
    } catch (error) {
      this.busy = false;
      btn.disabled = false;
      btn.textContent = '重置密码';
      this.setResetError(error.message || '密码重置失败');
    }
  }
}
