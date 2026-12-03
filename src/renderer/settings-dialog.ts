import type { Status, StatusInput } from '../shared/api-types';
import { api } from './api';
import { closeWithFade } from './anim';
import { autoHideScrollbar } from './scrollbar';

interface RowState {
  key: string;
  id?: number;
  name: string;
  color: string;
  isDone: boolean;
  /** 该状态启用百分比进度：卡片显示进度，打满 100 自动流转 */
  progressEnabled: boolean;
  /** 允许流转到的目标（引用其他行的 key） */
  allowed: Set<string>;
}

function toRows(statuses: Status[]): RowState[] {
  const keyOf = new Map(statuses.map((s) => [s.id, `k${s.id}`]));
  return statuses.map((s) => ({
    key: keyOf.get(s.id)!,
    id: s.id,
    name: s.name,
    color: s.color ?? '#9ca3af',
    isDone: s.is_done,
    progressEnabled: s.progress_enabled,
    allowed: new Set(
      s.allowed_next
        .map((id) => keyOf.get(id))
        .filter((k): k is string => k !== undefined),
    ),
  }));
}

function toInput(rows: RowState[]): StatusInput[] {
  return rows.map((r) => ({
    key: r.key,
    ...(r.id !== undefined ? { id: r.id } : {}),
    name: r.name,
    color: r.color,
    is_done: r.isDone,
    progress_enabled: r.progressEnabled,
    allowed_next: [...r.allowed],
  }));
}

export async function openSettingsDialog(
  refresh: () => Promise<void>,
): Promise<void> {
  const [statuses, lead, autostart] = await Promise.all([
    api.statusesList(),
    api.settingsGet('reminder_lead_minutes', '1440'),
    api.settingsGetAutostart(),
  ]);

  const rows = toRows(statuses);
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const modal = document.createElement('form');
  modal.className = 'modal modal-wide';
  autoHideScrollbar(modal);

  // ── 分类 Tab：状态 / 提醒 / 汇报 ──
  const tabbar = document.createElement('div');
  tabbar.className = 'tabs';
  const panes: Record<string, HTMLDivElement> = {};
  const TABS = [
    { key: 'status', label: '状态' },
    { key: 'reminder', label: '提醒' },
    { key: 'llm', label: '汇报' },
  ];
  for (const t of TABS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tab';
    btn.textContent = t.label;
    btn.addEventListener('click', () => {
      for (const { key } of TABS) panes[key].hidden = key !== t.key;
      tabbar
        .querySelectorAll('.tab')
        .forEach((b) => b.classList.toggle('active', b === btn));
    });
    if (t.key === 'status') btn.classList.add('active');
    tabbar.appendChild(btn);
    const pane = document.createElement('div');
    pane.className = 'tab-pane';
    pane.hidden = t.key !== 'status';
    panes[t.key] = pane;
  }
  let currentPane = panes.status!;

  const heading = (text: string) => {
    const h = document.createElement('div');
    h.className = 'settings-heading';
    h.textContent = text;
    currentPane.appendChild(h);
  };

  const section = () => {
    const div = document.createElement('div');
    div.className = 'settings-section';
    currentPane.appendChild(div);
    return div;
  };

  // ── 状态流程 ──
  heading('状态流程（自上而下为看板列顺序）');
  const flowSection = section();
  const addRow = document.createElement('button');
  addRow.type = 'button';
  addRow.textContent = '＋ 新增状态';
  flowSection.appendChild(addRow);

  // 点 modal 内其他地方时收起所有多选下拉
  modal.addEventListener('click', (ev) => {
    for (const p of modal.querySelectorAll<HTMLElement>('.flow-panel')) {
      const wrap = p.closest('.flow-select');
      if (!wrap?.contains(ev.target as Node)) p.hidden = true;
    }
  });

  const renderRows = () => {
    flowSection.querySelectorAll('.status-row').forEach((el) => el.remove());
    rows.forEach((row, idx) => {
      const el = document.createElement('div');
      el.className = 'status-row';

      const line = document.createElement('div');
      line.className = 'status-line';

      const up = document.createElement('button');
      up.type = 'button';
      up.textContent = '↑';
      up.disabled = idx === 0;
      up.addEventListener('click', () => {
        [rows[idx - 1], rows[idx]] = [rows[idx], rows[idx - 1]];
        renderRows();
      });

      const down = document.createElement('button');
      down.type = 'button';
      down.textContent = '↓';
      down.disabled = idx === rows.length - 1;
      down.addEventListener('click', () => {
        [rows[idx + 1], rows[idx]] = [rows[idx], rows[idx + 1]];
        renderRows();
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = 'X';
      del.addEventListener('click', () => {
        rows.splice(idx, 1);
        for (const r of rows) r.allowed.delete(row.key);
        renderRows();
      });

      const name = document.createElement('input');
      name.type = 'text';
      name.value = row.name;
      name.addEventListener('input', () => (row.name = name.value));

      const color = document.createElement('input');
      color.type = 'color';
      color.value = row.color;
      color.addEventListener('input', () => (row.color = color.value));

      const done = document.createElement('label');
      done.className = 'inline-label';
      const doneCb = document.createElement('input');
      doneCb.type = 'checkbox';
      doneCb.checked = row.isDone;
      doneCb.addEventListener('change', () => (row.isDone = doneCb.checked));
      done.appendChild(doneCb);
      done.appendChild(document.createTextNode('完成态'));

      const prog = document.createElement('label');
      prog.className = 'inline-label';
      const progCb = document.createElement('input');
      progCb.type = 'checkbox';
      progCb.checked = row.progressEnabled;
      progCb.addEventListener(
        'change',
        () => (row.progressEnabled = progCb.checked),
      );
      prog.appendChild(progCb);
      prog.appendChild(document.createTextNode('进度'));

      line.append(up, down, name, color, done, prog, del);
      el.appendChild(line);

      // 允许流转目标：多选下拉
      const flow = document.createElement('div');
      flow.className = 'flow-select';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'flow-btn';
      const prefix = document.createElement('span');
      prefix.className = 'flow-prefix';
      prefix.textContent = '允许流转到：';
      const value = document.createElement('span');
      value.className = 'flow-value';
      const refreshLabel = () => {
        const names = [...row.allowed]
          .map((k) => rows.find((r) => r.key === k)?.name ?? '')
          .filter(Boolean);
        value.textContent = names.length > 0 ? names.join('、') : '未设置';
        value.classList.toggle('placeholder', names.length === 0);
      };
      const panel = document.createElement('div');
      panel.className = 'flow-panel';
      autoHideScrollbar(panel);
      panel.hidden = true;
      for (const other of rows) {
        if (other.key === row.key) continue;
        const lab = document.createElement('label');
        lab.className = 'inline-label';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = row.allowed.has(other.key);
        cb.addEventListener('change', () => {
          if (cb.checked) row.allowed.add(other.key);
          else row.allowed.delete(other.key);
          refreshLabel();
        });
        lab.appendChild(cb);
        lab.appendChild(document.createTextNode(other.name || '（未命名）'));
        panel.appendChild(lab);
      }
      btn.addEventListener('click', () => {
        panel.hidden = !panel.hidden;
      });
      refreshLabel();
      btn.append(prefix, value);
      flow.append(btn, panel);
      el.appendChild(flow);
      flowSection.appendChild(el);
    });
    addRow.remove();
    flowSection.appendChild(addRow);
  };
  renderRows();

  addRow.addEventListener('click', () => {
    rows.push({
      key: crypto.randomUUID(),
      name: '',
      color: '#9ca3af',
      isDone: false,
      progressEnabled: false,
      allowed: new Set(),
    });
    renderRows();
    flowSection.lastElementChild?.scrollIntoView({ behavior: 'smooth' });
  });

  // ── 提醒 ──
  currentPane = panes.reminder!;
  heading('提醒');
  const reminderSection = section();
  const leadLabel = document.createElement('label');
  leadLabel.textContent = '临期提醒提前量（分钟）';
  const leadInput = document.createElement('input');
  leadInput.type = 'number';
  leadInput.min = '1';
  leadInput.value = String(Number(lead) || 1440);
  leadLabel.appendChild(leadInput);
  reminderSection.appendChild(leadLabel);

  const autoLabel = document.createElement('label');
  autoLabel.className = 'inline-label';
  const autoCb = document.createElement('input');
  autoCb.type = 'checkbox';
  autoCb.checked = autostart;
  autoLabel.appendChild(autoCb);
  autoLabel.appendChild(document.createTextNode('开机自动启动'));
  reminderSection.appendChild(autoLabel);

  // ── 汇报 LLM（自由配置：任意 OpenAI 兼容端点）──
  currentPane = panes.llm!;
  heading('汇报 LLM');
  const llmSection = section();
  const [llmBase, llmKey, llmModel] = await Promise.all([
    api.settingsGet('llm_base_url', 'https://api.deepseek.com'),
    api.settingsGet('llm_api_key', ''),
    api.settingsGet('llm_model', 'deepseek-chat'),
  ]);
  const mkLlmField = (labelText: string, value: string, type: string) => {
    const l = document.createElement('label');
    l.textContent = labelText;
    const inp = document.createElement('input');
    inp.type = type;
    inp.value = value;
    l.appendChild(inp);
    llmSection.appendChild(l);
    return inp;
  };
  const baseUrlInput = mkLlmField('API Base URL', llmBase, 'text');
  const apiKeyInput = mkLlmField('API Key', llmKey, 'password');
  const modelInput = mkLlmField('模型', llmModel, 'text');
  const llmTemplate = await api.settingsGet('llm_report_template', '');
  const tplLabel = document.createElement('label');
  tplLabel.textContent = '汇报模板示例（生成时按此风格）';
  const tplInput = document.createElement('textarea');
  tplInput.rows = 6;
  tplInput.value = llmTemplate;
  tplInput.placeholder =
    '示例：\n【本周完成】\n1. xxx\n【风险与问题】\n- xxx\n【下周计划】\n1. xxx';
  tplLabel.appendChild(tplInput);
  llmSection.appendChild(tplLabel);
  const llmHint = document.createElement('div');
  llmHint.className = 'settings-hint';
  llmHint.textContent =
    '任意 OpenAI 兼容服务（DeepSeek/Qwen/GLM/OpenAI 等），模型名自由填写';
  llmSection.appendChild(llmHint);

  // ── 按钮 ──
  const buttons = document.createElement('div');
  buttons.className = 'modal-buttons';
  const logout = document.createElement('button');
  logout.type = 'button';
  logout.className = 'danger logout-btn';
  logout.textContent = '退出登录';
  logout.addEventListener('click', async () => {
    if (!confirm('退出当前账号并回到登录页？')) return;
    closeWithFade(overlay);
    await api.authLogout(); // 主进程：关主窗重开登录窗
  });
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = '取消';
  cancel.addEventListener('click', () => closeWithFade(overlay));
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'primary';
  save.textContent = '保存';
  buttons.append(logout, cancel, save);
  modal.append(tabbar, ...TABS.map((t) => panes[t.key]!), buttons);

  modal.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await api.statusesSave(toInput(rows));
      await api.settingsSet(
        'reminder_lead_minutes',
        String(Math.max(1, Number(leadInput.value) || 1440)),
      );
      await api.settingsSetAutostart(autoCb.checked);
      await api.settingsSet(
        'llm_base_url',
        baseUrlInput.value.trim() || 'https://api.deepseek.com',
      );
      await api.settingsSet('llm_api_key', apiKeyInput.value.trim());
      await api.settingsSet(
        'llm_model',
        modelInput.value.trim() || 'deepseek-chat',
      );
      await api.settingsSet('llm_report_template', tplInput.value);
      closeWithFade(overlay);
      await refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  });

  overlay.appendChild(modal);
  overlay.addEventListener('mousedown', (ev) => {
    if (ev.target === overlay) closeWithFade(overlay);
  });
  document.body.appendChild(overlay);
}
