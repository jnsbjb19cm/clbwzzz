import { authStore } from '../core/AuthStore.js';
import { emitQuestEvent } from '../core/QuestEventBus.js';

// 只在刷新列表确认关系成立后计入任务，申请记录按登录玩家隔离。
function key(event, id) {
  return 'application:' + authStore.user.id + ':' + event + ':' + id;
}
export function rememberApplication(event, id) {
  try { localStorage.setItem(key(event, id), '1'); } catch {}
}
export function confirmApplication(event, id, accepted = false) {
  try {
    const name = key(event, id);
    accepted ||= localStorage.getItem(name) === '1';
    localStorage.removeItem(name);
  } catch {}
  if (accepted) emitQuestEvent(event, { count: 1 });
}
