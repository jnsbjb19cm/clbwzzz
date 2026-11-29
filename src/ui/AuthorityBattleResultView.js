import { authStore } from '../core/AuthStore.js';
import { BattleView } from './BattleView.js';
import { ItemDatabase } from '../core/ItemDatabase.js';
import { itemIconMarkup } from './ItemIcon.js';
import './AuthorityBattleResultView.css';

const items = new ItemDatabase();
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);

function rewardPanel(drops, currencies, status, title = '我的奖励') {
  const totals = new Map();
  for (const drop of drops ?? []) totals.set(drop.itemId,(totals.get(drop.itemId) ?? 0) + Number(drop.count || 1));
  const goods = [...totals].map(([id,count]) => `<li>${itemIconMarkup(id,48)}<strong>${escapeHtml(items.getById(id)?.name ?? '道具')}</strong><b>×${count}</b></li>`).join('');
  const purse = currencies.filter(([,v]) => Number(v) > 0).map(([label,v]) =>
    `<span>${label} <b>+${Number(v)}</b></span>`).join('');
  return `<section class="battle-earned"><header><h3>${title}</h3><span role="status">${escapeHtml(status)}</span></header>
    ${goods ? `<ul>${goods}</ul>` : ''}${purse ? `<div class="earned-purse">${purse}</div>` : ''}</section>`;
}

function teamTable(report, team) {
  const rows = report.rows.filter(row => row.team === team);
  const settled = report.status === 'settled';
  const name = team === 'red' ? '红队' : '蓝队';
  const outcome = report.winner === team ? '胜利' : report.winner ? '失败' : '平局';
  const rewardValue = value => settled ? `+${Number(value) || 0}` : '—';
  const fields = [
    ['名称', row => escapeHtml(row.nickname)],
    ['等级', row => `Lv.${Number(row.level) || 1}`],
    ['杀敌', row => Number(row.kills) || 0],
    ['伤亡', row => Number(row.losses) || 0],
    ['本局积分', row => Number(row.kills) * 10 + (report.winner === team ? 100 : 0)],
    // 2026-09-11：PVE 冒险结算有金币，单独一列展示。
    ...(report.mode === 'pve' ? [['金币', row => rewardValue(row.gold ?? 0)]] : []),
    ['功勋', row => rewardValue(row.honor)],
    ['经验', row => rewardValue(row.exp)],
    ['战利品', row => !settled ? '等待结算' : row.items.length ? row.items.map(item =>
      `<span class="authority-prize">${itemIconMarkup(item.itemId, 24)}<span>${escapeHtml(items.getById(item.itemId)?.name ?? '道具')} ×${Number(item.count)}</span></span>`,
    ).join('') : '无'],
  ];
  if (report.mode !== 'pvp' && rows.length === 1) {
    const row = rows[0];
    return `<section class="result-solo"><header><strong>${escapeHtml(row.nickname)}</strong><span>Lv.${Number(row.level) || 1}</span></header>
      <dl>${fields.slice(2, 5).map(([label, render]) => `<div><dt>${label}</dt><dd>${render(row)}</dd></div>`).join('')}</dl>
      </section>`;
  }
  return `<section class="authority-team authority-team-${team}"><h3>${name}<strong>${outcome}</strong></h3>
    <table aria-label="${name}战斗结果"><tbody>${fields.map(([label, render]) =>
      `<tr><th scope="row">${label}</th>${rows.length ? rows.map(row => `<td>${render(row)}</td>`).join('') : '<td>—</td>'}</tr>`,
    ).join('')}</tbody></table></section>`;
}

function clearAutoExit(view) {
  clearInterval(view.__authorityResultExitTimer);
  view.__authorityResultExitTimer = null;
  view.__authorityResultExitAt = null;
}

function setupResultClose(view, root, card) {
  if (view.__authorityResultExited) return;
  // 去掉 3 秒自动退出限制，改为右上角点击 ✕ 手动退出。
  view.__authorityResultExitAt = null;
  card.querySelector('.authority-exit-countdown')?.remove();
  let close = card.querySelector('.authority-result-close');
  if (!close) {
    close = document.createElement('button');
    close.type = 'button';
    close.className = 'authority-result-close';
    close.setAttribute('aria-label', '退出战斗');
    close.textContent = '✕';
    close.addEventListener('click', () => {
      view.__authorityResultExited = true;
      clearAutoExit(view);
      // 复用离房入口，释放战场并通知服务器离开房间。
      const exit = document.querySelector('#pvp-exit-ov');
      if (exit) exit.click();
      else root.querySelector('#result-exit')?.click();
    });
    card.append(close);
  }
}

export function installAuthorityBattleResultView() {
  const previousDestroy = BattleView.prototype.destroy;
  BattleView.prototype.destroy = function (...args) {
    clearAutoExit(this);
    return previousDestroy.apply(this, args);
  };
  const previous = BattleView.prototype.updateResultOverlay;
  BattleView.prototype.updateResultOverlay = function (root) {
    const result = previous.call(this, root);
    const report = this.__authorityBattleReport;
    const card = root?.querySelector('#result-overlay .result-card');
    if (this.engine?.status === 'playing') {
      card?.querySelector(':scope > .battle-earned')?.remove();
      clearAutoExit(this);
      this.__authorityResultExited = false;
      return result;
    }
    if (!card) return result;
    if (!report) {
      if (!this.pvp && !this.trainingMode) {
        const receipt = this.engine.rewardReceipt;
        const previousPanel = card.querySelector('.battle-earned');
        const phase = receipt ? (receipt.ok ? 'settled' : 'error') : 'pending';
        if (previousPanel?.dataset.phase !== phase) {
          const detail = phase === 'pending' ? '正在结算…' : phase === 'error' ? '结算失败，奖励尚未确认' :
            [receipt.firstClear && '首次通关',receipt.levelGained && `升至${receipt.levelGained}级`,...(receipt.rewardNotes ?? []),'奖励已结算'].filter(Boolean).join(' · ');
          previousPanel?.remove();
          card.querySelector('.result-actions')?.insertAdjacentHTML('beforebegin',rewardPanel(
            receipt?.persistedDrops ?? [], [['金币',receipt?.goldGain],['经验',receipt?.expGain],['功勋',receipt?.honorGain]], detail));
          const panel = card.querySelector('.battle-earned');
          if (panel) panel.dataset.phase = phase;
        }
      }
      return result;
    }
    card.classList.add('authority-result-card');
    card.closest('.result-overlay')?.classList.add('authority-result-overlay');
    setupResultClose(this, root, card);
    let board = card.querySelector('.authority-scoreboard');
    if (!board) {
      board = document.createElement('div');
      board.className = 'authority-scoreboard';
      card.querySelector('.result-actions')?.before(board);
    }
    // UI 可每帧刷新，只在结算数据变化时更新表格。
    const signature = JSON.stringify(report);
    if (board.dataset.report !== signature) {
      board.dataset.report = signature;
      const notice = report.status === 'error' ? '奖励结算失败，尚未发放'
        : report.status !== 'settled' ? '正在结算奖励…'
          : report.rewardsEnabled ? '奖励已发放至背包' : '不对等战斗：无道具、经验和功勋奖励';
      const side = this.pvp?.team ?? 'blue';
      const heading = !report.winner ? '战斗平局' : report.winner === side ? '战斗胜利' : '战斗失利';
      const emblem = report.winner && (report.winner === side ? '2 627 636 214' : '2 918 477 227');
      card.dataset.outcome = report.winner ? (report.winner === side ? 'win' : 'loss') : 'draw';
      const art = emblem ? `<svg class="result-emblem" viewBox="${emblem}" aria-hidden="true"><image href="/atlas/battle.png" width="1024" height="2048"/></svg>` : '';
      const viewerId = Number(this.__pvpLatestSnapshot?.viewerUserId ?? authStore.user?.id);
      const own = report.rows.find(row => Number(row.userId) === viewerId)
        ?? (!this.pvp?.spectator && report.rows.length === 1 ? report.rows[0] : null);
      const ready = report.status === 'settled';
      const prizes = own ? rewardPanel(ready ? own.items : [], ready ? [['金币',own.gold],['经验',own.exp],['功勋',own.honor]] : [],
        ready && own.firstClear ? '首次通关 · 奖励已发放' : ready && report.rewardsEnabled && !own.items?.length ? '本场没有道具掉落' : notice) : '';
      board.innerHTML = `<h2>${art}<span>${heading}</span></h2>${prizes}<details class="battle-score-details"><summary>战斗统计</summary><div class="authority-team-tables">${report.mode === 'pvp'
        ? teamTable(report, 'red') + teamTable(report, 'blue')
        : teamTable(report, 'blue')}</div></details>`;
    }
    const desc = card.querySelector('#result-desc');
    if (desc) {
      desc.textContent = report.mode === 'boss'
        ? report.bossName
        : report.mode === 'pve'
          ? (report.stageName || '冒险')
          : '红蓝对决';
    }
    return result;
  };
}
