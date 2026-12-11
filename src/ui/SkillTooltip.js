import './SkillTooltip.css';
import { TALENT_NODES, TALENT_NODE_MAP } from '../core/TalentRegistry.js';
import { getSkillEffect, getSkillMpCost, getSkillCooldownSec, SKILL_HOTKEYS } from '../core/SkillRegistry.js';
import { getSkillResolutionDelay } from '../battle/SkillAnimationConfig.js';

const battleSlots = new WeakMap();
const talents = new Map(TALENT_NODES.filter(n => n.skillId).map(n => [n.skillId, n]));
const selector = '.skill-slot[data-skill-slot],.talent-slot.filled[data-slot],.talent-pool-card[data-id]';
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

export function bindBattleSkillTooltip(view, root) {
  for (const button of root.querySelectorAll('[data-skill-slot]')) {
    battleSlots.set(button, {view, index:Number(button.dataset.skillSlot)});
  }
}

function description(card, effect) {
  const id = Number(card.id);
  if (id === 503 || id === 559) return effect.label;
  // This skill's live balance differs from its old talent prose; show actual data.
  if (id === 529) return `瞬间对${effect.radius * 2 + 1}×${effect.radius * 2 + 1}范围内的敌方单位造成${effect.damage}点伤害，对减速目标伤害提高${effect.bonusSlowedPct}%。`;
  return talents.get(id)?.desc || card.desc || effect.label || '暂无技能说明';
}

export function installSkillTooltip(app) {
  if (app._readableSkillTooltipInstalled) return;
  app._readableSkillTooltipInstalled = true;
  document.documentElement.classList.add('readable-skill-tips');
  // Preserve the accessible name and let the game's own hover descriptions handle the visual.
  const suppressNativeTip = event => {
    for (let node = event.target; node instanceof Element; node = node.parentElement) {
      if (!node.hasAttribute('title')) continue;
      const title = node.getAttribute('title');
      if (title && !node.hasAttribute('aria-label')) node.setAttribute('aria-label', title);
      node.removeAttribute('title');
    }
  };
  document.addEventListener('pointerover', suppressNativeTip);
  document.addEventListener('focusin', suppressNativeTip);
  const tip = document.createElement('aside');
  tip.id = 'readable-skill-tooltip'; tip.className = 'readable-skill-tooltip';
  tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  if ('showPopover' in tip) tip.setAttribute('popover', 'manual');
  document.body.append(tip);
  let active = null, savedTitle = null, savedDescription = null, timer = null, hideTimer = null, last = '';
  let hoverTimer;
  const cancelHover = () => clearTimeout(hoverTimer);
  const hide = () => {
    cancelHover();
    clearTimeout(hideTimer); hideTimer = null;
    clearInterval(timer); timer = null;
    if (active) {
      if (savedTitle != null) active.setAttribute('title', savedTitle);
      if (savedDescription == null) active.removeAttribute('aria-describedby');
      else active.setAttribute('aria-describedby', savedDescription);
    }
    if (tip.matches(':popover-open')) tip.hidePopover();
    tip.hidden = true; active = null; last = '';
  };
  const position = () => {
    if (!active) return;
    const anchor = active.getBoundingClientRect();
    const {width, height} = tip.getBoundingClientRect();
    const gap = 8;
    const fitsLeft = anchor.left >= width + 2 * gap;
    const fitsRight = innerWidth - anchor.right >= width + 2 * gap;
    let x = anchor.left;
    let y = anchor.bottom - height;
    if (fitsLeft) x = anchor.left - width - gap;
    else if (fitsRight) x = anchor.right + gap;
    else y = anchor.top >= height + 2 * gap ? anchor.top - height - gap : anchor.bottom + gap;
    tip.style.left = Math.max(gap, Math.min(x, innerWidth - width - gap)) + 'px';
    tip.style.top = Math.max(gap, Math.min(y, innerHeight - height - gap)) + 'px';
  };
  const update = () => {
    if (!active?.isConnected || !active.getClientRects().length) return hide();
    const battle = battleSlots.get(active);
    const node = TALENT_NODE_MAP.get(active.dataset.node);
    const id = battle ? battle.view.engine?.skillLoadout?.[battle.index]
      : node?.skillId ?? (active.matches('.talent-slot') ? app.heroSkills.getLoadout()[Number(active.dataset.slot)] : active.dataset.id);
    const card = app.db.getById(Number(id));
    if (!card && !node) return hide();
    const effect = card && getSkillEffect(card.id);
    const cost = card ? getSkillMpCost(card, battle?.view.engine?.skills?.mpDiscounts, battle?.view.engine?.skills) : 0;
    const delay = card ? getSkillResolutionDelay(card.id) : 0;
    let status = '', blocked = false;
    if (battle) {
      const e = battle.view.engine, cd = Number(e.skills.cooldowns[card.id]) || 0;
      if (battle.view.pvp?.spectator) { status = '观战中，不能释放'; blocked = true; }
      else if (e.status !== 'playing') { status = '战斗尚未开始或已结束'; blocked = true; }
      else if (cd > 0) { status = `冷却中 · 剩余 ${cd.toFixed(1)} 秒`; blocked = true; }
      else if (e.heroMp < cost && !e.trainingMode) { status = `魔力不足 · 需要 ${cost} MP`; blocked = true; }
      else {
        const check = e.skills.canCast(card.id);
        if (!check.ok) { status = /[\u4e00-\u9fff]/.test(check.error || '') ? check.error : '当前条件下不能释放'; blocked = true; }
        else status = effect?.needsTarget ? '可释放 · 点击技能后选择战场目标' : '可释放 · 点击或按快捷键释放';
      }
    }
    const prerequisites = node?.prerequisites.map(id => TALENT_NODE_MAP.get(id)?.name).filter(Boolean).join('、');
    const html = `<header>${esc(node?.name || card.name)}</header>
      ${card ? `<div class="skill-tip-meta"><span>消耗 ${cost} MP</span><span>冷却 ${getSkillCooldownSec(card)} 秒</span>${battle ? `<span>快捷键 ${SKILL_HOTKEYS[battle.index] || '—'}</span>` : ''}</div><div class="skill-tip-timing">${delay === 0 ? '瞬发 · 确认释放即生效' : `非瞬发 · 施法约 ${delay.toFixed(2)} 秒后生效`}${effect?.needsTarget ? ' · 需选择目标' : ''}</div>` : ''}
      <p>${esc(card ? description(card, effect || {}) : node.desc)}</p>
      ${node ? `<footer>天赋点：${node.cost || 0}${prerequisites ? `<br>前置：${esc(prerequisites)}` : ''}</footer>` : ''}
      ${status ? `<footer class="${blocked ? 'blocked' : 'ready'}">${esc(status)}</footer>` : ''}`;
    if (html !== last) { tip.innerHTML = html; last = html; }
    position();
  };
  const show = button => {
    clearTimeout(hideTimer); hideTimer = null;
    if (!button || button === active) return;
    hide(); active = button;
    savedTitle = button.getAttribute('title'); savedDescription = button.getAttribute('aria-describedby');
    button.removeAttribute('title'); button.setAttribute('aria-describedby', tip.id);
    // Escape transformed/overflow-hidden battle and talent containers, including fullscreen.
    (document.fullscreenElement || document.body).append(tip);
    tip.hidden = false;
    if (tip.showPopover) tip.showPopover();
    update();
    if (active) timer = setInterval(update, 150);
  };
  const target = event => event.target.closest?.(selector);
  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return;
    if (tip.contains(event.target)) { clearTimeout(hideTimer); hideTimer = null; return; }
    const button = target(event);
    if (!button || button.contains(event.relatedTarget)) return;
    cancelHover();
    hoverTimer = setTimeout(() => { if (button.matches(':hover')) show(button); }, 350);
  });
  document.addEventListener('focusin', event => {
    const button = target(event);
    if (button?.matches(':focus-visible')) show(button);
  });
  document.addEventListener('pointerout', event => {
    if (active && (active.contains(event.target) || tip.contains(event.target)) && !active.contains(event.relatedTarget) && !tip.contains(event.relatedTarget)) hideTimer = setTimeout(hide, 180);
  });
  document.addEventListener('focusout', event => { if (active?.contains(event.target)) hide(); });
  document.addEventListener('pointerdown', event => { cancelHover(); if (!tip.contains(event.target)) hide(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
  document.addEventListener('scroll', event => { if (!tip.contains(event.target)) hide(); }, true);
  document.addEventListener('fullscreenchange', hide);
  window.addEventListener('blur', hide);
  window.addEventListener('resize', position);
}
