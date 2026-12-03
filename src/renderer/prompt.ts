import { closeWithFade } from './anim';

/** DOM 版单行输入框：Electron 渲染进程不支持 window.prompt（静默返回 undefined） */
export function promptText(
  title: string,
  initial = '',
  placeholder = '',
): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const modal = document.createElement('form');
    modal.className = 'modal prompt-modal';
    const h = document.createElement('h3');
    h.textContent = title;
    modal.appendChild(h);

    const input = document.createElement('input');
    input.type = 'text';
    input.value = initial;
    input.placeholder = placeholder;
    input.autofocus = true;
    modal.appendChild(input);

    const buttons = document.createElement('div');
    buttons.className = 'modal-buttons';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = '取消';
    cancel.addEventListener('click', () => {
      closeWithFade(overlay);
      resolve(null);
    });
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'primary';
    ok.textContent = '确定';
    buttons.append(cancel, ok);
    modal.appendChild(buttons);

    const close = (value: string | null) => {
      closeWithFade(overlay);
      resolve(value);
    };
    modal.addEventListener('submit', (e) => {
      e.preventDefault();
      close(input.value.trim());
    });
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close(null);
    });

    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    input.focus();
  });
}

/** DOM 版二次确认：与 promptText 同一套弹窗风格；danger 时确定按钮为红色 */
export function confirmText(
  title: string,
  okLabel = '确定',
  danger = false,
): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';

    const modal = document.createElement('div');
    modal.className = 'modal prompt-modal';
    const h = document.createElement('h3');
    h.textContent = title;
    modal.appendChild(h);

    const buttons = document.createElement('div');
    buttons.className = 'modal-buttons';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = '取消';
    cancel.addEventListener('click', () => {
      closeWithFade(overlay);
      resolve(false);
    });
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = danger ? 'danger' : 'primary';
    ok.textContent = okLabel;
    ok.addEventListener('click', () => {
      closeWithFade(overlay);
      resolve(true);
    });
    buttons.append(cancel, ok);
    modal.appendChild(buttons);

    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) {
        closeWithFade(overlay);
        resolve(false);
      }
    });

    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    ok.focus();
  });
}
