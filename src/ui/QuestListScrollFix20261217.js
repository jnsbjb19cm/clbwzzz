import { QuestView } from './QuestView.js';

const PATCH_FLAG = Symbol.for('clbwz.questListScrollFix20261217');

/**
 * 选中左侧任务时 renderContent 会整体重写 #quest-list.innerHTML，
 * 浏览器会把滚动容器重置到顶部，看起来像任务列表向上跳。
 * 包裹 renderContent：同一分类内保持 scrollTop；切换分类时回到顶部。
 */
export function installQuestListScrollFix20261217() {
  if (globalThis[PATCH_FLAG]) return;
  globalThis[PATCH_FLAG] = true;
  const original = QuestView.prototype.renderContent;
  if (typeof original !== 'function') return;
  let lastCategory = null;
  let lastScrollTop = 0;
  QuestView.prototype.renderContent = function renderContentKeepingScroll20261217(root, ...args) {
    const list = root?.querySelector?.('#quest-list');
    const previousCategory = lastCategory;
    const previousScrollTop = Number.isFinite(Number(list?.scrollTop)) ? Number(list.scrollTop) : lastScrollTop;
    const result = original.call(this, root, ...args);
    const nextCategory = String(this.category ?? '');
    const keep = previousCategory != null && previousCategory === nextCategory;
    const targetScroll = keep ? previousScrollTop : 0;
    lastCategory = nextCategory;
    lastScrollTop = targetScroll;
    if (list?.isConnected) {
      list.scrollTop = targetScroll;
      // 浏览器在替换子节点后的下一帧可能再次重置滚动位置，补一次锁定。
      if (keep && targetScroll > 0) {
        requestAnimationFrame(() => {
          if (list.isConnected && String(this.category ?? '') === nextCategory) {
            list.scrollTop = targetScroll;
          }
        });
      }
    }
    return result;
  };
}