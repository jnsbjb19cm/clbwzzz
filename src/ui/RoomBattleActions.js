// 战斗内使用同一排按钮，避免固定到窗口的退出按钮压在设置上。
export function mountRoomActions(view, controls, settings, exit) {
  const fab = view.roomBattleView?.viewRoot?.querySelector('.battle-fab');
  if (!fab || !fab.querySelector('#battle-settings')) {
    controls.append(settings, exit);
    for (const button of [settings, exit]) button.style.setProperty('position', 'static', 'important');
    document.body.append(controls);
    return;
  }
  const back = fab.querySelector('#battle-back');
  if (back) back.style.setProperty('display', 'none', 'important');
  controls.style.cssText = 'display:contents';
  exit.className = 'fab-btn room-battle-leave';
  controls.append(exit);
  fab.append(controls);
}
