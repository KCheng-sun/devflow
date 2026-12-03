import { api } from './api';
import { closeWithFade } from './anim';
import { autoHideScrollbar } from './scrollbar';

type Kind = 'day' | 'week' | 'month' | 'custom';

const KINDS: { value: Kind; label: string }[] = [
  { value: 'day', label: '今天' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' },
  { value: 'custom', label: '自定义' },
];

/** 汇报弹窗：选周期 → LLM 生成 → 展示/复制 */
export function openReportDialog(): void {
  let kind: Kind = 'day';

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const modal = document.createElement('form');
  modal.className = 'modal modal-wide';
  autoHideScrollbar(modal);
  modal.addEventListener('submit', (e) => e.preventDefault());

  const h = document.createElement('h3');
  h.textContent = '一键生成汇报';
  modal.appendChild(h);

  // 周期选择
  const periodRow = document.createElement('div');
  periodRow.className = 'report-period';
  const fromInput = document.createElement('input');
  fromInput.type = 'date';
  const toInput = document.createElement('input');
  toInput.type = 'date';
  for (const k of KINDS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'report-kind';
    btn.textContent = k.label;
    btn.addEventListener('click', () => {
      kind = k.value;
      periodRow
        .querySelectorAll('.report-kind')
        .forEach((b) => b.classList.toggle('active', b === btn));
      customRow.hidden = kind !== 'custom';
    });
    if (k.value === 'day') btn.classList.add('active');
    periodRow.appendChild(btn);
  }
  modal.appendChild(periodRow);

  const customRow = document.createElement('div');
  customRow.className = 'report-custom';
  customRow.hidden = true;
  const fromLabel = document.createElement('label');
  fromLabel.textContent = '开始';
  fromLabel.appendChild(fromInput);
  const toLabel = document.createElement('label');
  toLabel.textContent = '结束';
  toLabel.appendChild(toInput);
  customRow.append(fromLabel, toLabel);
  modal.appendChild(customRow);

  // 结果区
  const result = document.createElement('div');
  result.className = 'report-result';
  modal.appendChild(result);

  const info = (text: string) => {
    result.replaceChildren();
    const d = document.createElement('div');
    d.className = 'report-info';
    d.textContent = text;
    result.appendChild(d);
  };

  const loading = () => {
    result.replaceChildren();
    const wrap = document.createElement('div');
    wrap.className = 'report-loading';
    const spin = document.createElement('span');
    spin.className = 'spinner';
    const d = document.createElement('div');
    d.textContent = '正在调用 LLM 生成汇报…请勿关闭窗口';
    wrap.append(spin, d);
    result.appendChild(wrap);
  };

  const buttons = document.createElement('div');
  buttons.className = 'modal-buttons';

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = '复制全文';
  copy.disabled = true;
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(result.dataset.text ?? '');
    copy.textContent = '已复制';
    setTimeout(() => (copy.textContent = '复制全文'), 1500);
  });

  const generate = document.createElement('button');
  generate.type = 'button';
  generate.className = 'primary';
  generate.textContent = '生成';
  generate.addEventListener('click', async () => {
    let custom: { from: string; to: string } | null = null;
    if (kind === 'custom') {
      if (!fromInput.value || !toInput.value) {
        info('请填写自定义起止日期');
        return;
      }
      custom = {
        from: new Date(`${fromInput.value}T00:00:00`).toISOString(),
        to:
          new Date(`${toInput.value}T00:00:00`).getTime() <=
          new Date(`${fromInput.value}T00:00:00`).getTime()
            ? new Date(
                new Date(`${toInput.value}T00:00:00`).getTime() + 86_400_000,
              ).toISOString()
            : new Date(`${toInput.value}T00:00:00`).toISOString(),
      };
    }
    generate.disabled = true;
    generate.textContent = '生成中…';
    loading();
    try {
      const { text } = await api.reportGenerate(kind, custom);
      result.dataset.text = text;
      copy.disabled = false;
      result.replaceChildren();
      const pre = document.createElement('pre');
      pre.className = 'report-text';
      pre.textContent = text;
      result.appendChild(pre);
    } catch (e) {
      info(e instanceof Error ? e.message : String(e));
    } finally {
      generate.disabled = false;
      generate.textContent = '重新生成';
    }
  });

  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭';
  close.addEventListener('click', () => closeWithFade(overlay));

  buttons.append(copy, generate, close);
  modal.appendChild(buttons);

  overlay.appendChild(modal);
  overlay.addEventListener('mousedown', (ev) => {
    if (ev.target === overlay) closeWithFade(overlay);
  });
  document.body.appendChild(overlay);
  info('选择周期后点「生成」。首次使用请先在设置中配置 LLM。');
}
