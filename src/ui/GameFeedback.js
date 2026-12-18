import './GameFeedback.css';

let noticeTimer;
export function gameNotice(message) {
  let bar = document.getElementById('game-feedback-status');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'game-feedback-status';
    bar.setAttribute('role', 'status');
    document.body.append(bar);
  }
  bar.textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => bar.remove(), 2800);
}

export function gameConfirm(message, action = '确定') {
  return new Promise(resolve => {
    const panel = document.createElement('dialog');
    panel.className = 'game-feedback-confirm';
    panel.setAttribute('aria-label', message);
    panel.innerHTML = '<form method="dialog"><p></p><button value="cancel" autofocus>取消</button><button value="yes"></button></form>';
    panel.querySelector('p').textContent = message;
    panel.querySelector('[value=yes]').textContent = action;
    panel.addEventListener('close', () => {
      panel.remove();
      resolve(panel.returnValue === 'yes');
    }, { once: true });
    document.body.append(panel);
    panel.showModal();
  });
}
