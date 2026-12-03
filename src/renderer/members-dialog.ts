import type { Member } from '../shared/api-types';
import { api } from './api';
import { closeWithFade } from './anim';
import { confirmText } from './prompt';

const ROLE_LABEL: Record<string, string> = {
  owner: '创建者',
  admin: '管理员',
  member: '成员',
};
const ROLE_ORDER = ['member', 'admin', 'owner'];

/** 成员与邀请弹窗：管理员可调角色/移除；邀请一次性（24h），复制后发给队友 */
export async function openMembersDialog(): Promise<void> {
  const [members, me] = await Promise.all([api.membersList(), api.authGetMe()]);
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  const modal = document.createElement('div');
  modal.className = 'modal modal-wide';
  modal.addEventListener('submit', (e) => e.preventDefault());

  const heading = document.createElement('h3');
  heading.textContent = '成员与邀请';
  modal.appendChild(heading);

  const list = document.createElement('div');
  list.className = 'member-list';
  modal.appendChild(list);

  const myRole = me
    ? (members.find((m) => m.user_id === me.id)?.role ?? 'member')
    : 'member';
  const canManage = myRole === 'owner' || myRole === 'admin';

  const buildRow = (m: Member): HTMLElement => {
    const row = document.createElement('div');
    row.className = 'member-row';
    const info = document.createElement('div');
    info.className = 'member-info';
    const name = document.createElement('div');
    name.className = 'member-name';
    name.textContent = m.username;
    info.appendChild(name);
    const meta = document.createElement('div');
    meta.className = 'member-meta';
    meta.textContent = `加入于 ${new Date(m.joined_at).toLocaleDateString('zh-CN')}`;
    info.appendChild(meta);
    row.appendChild(info);

    if (m.role === 'owner') {
      const tag = document.createElement('span');
      tag.className = 'member-role';
      tag.textContent = ROLE_LABEL.owner;
      row.appendChild(tag);
      return row;
    }
    if (canManage) {
      const select = document.createElement('select');
      for (const r of ['member', 'admin'] as const) {
        const opt = document.createElement('option');
        opt.value = r;
        opt.textContent = ROLE_LABEL[r];
        opt.selected = m.role === r;
        select.appendChild(opt);
      }
      select.addEventListener('change', async () => {
        try {
          await api.membersSetRole(m.user_id, select.value);
        } catch (e) {
          alert(e instanceof Error ? e.message : String(e));
          select.value = m.role;
        }
      });
      row.appendChild(select);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'danger';
      remove.textContent = '移除';
      remove.addEventListener('click', async () => {
        if (!(await confirmText(`把 ${m.username} 移出项目？`, '移除', true)))
          return;
        try {
          await api.membersRemove(m.user_id);
          row.remove();
        } catch (e) {
          alert(e instanceof Error ? e.message : String(e));
        }
      });
      row.appendChild(remove);
    } else {
      const tag = document.createElement('span');
      tag.className = 'member-role';
      tag.textContent = ROLE_LABEL[m.role] ?? m.role;
      row.appendChild(tag);
    }
    return row;
  };

  for (const m of [...members].sort(
    (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role),
  )) {
    list.appendChild(buildRow(m));
  }

  // 邀请区（管理员可见）：生成即失效旧码（服务端一次性语义）
  if (canManage) {
    const inviteBox = document.createElement('div');
    inviteBox.className = 'invite-box';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'primary';
    btn.textContent = '生成邀请链接';
    const hint = document.createElement('div');
    hint.className = 'member-meta';
    hint.textContent =
      '一次性，24 小时内有效：队友复制后在登录页选「注册」填入即可直接加入本项目';
    const out = document.createElement('div');
    out.className = 'invite-out';
    btn.addEventListener('click', async () => {
      try {
        const inv = await api.invitesCreate(); // 服务端返回完整邀请链接
        out.textContent = inv.url;
        await navigator.clipboard.writeText(inv.url).catch(() => {}); // 无剪贴板权限时手动选复制
      } catch (e) {
        alert(e instanceof Error ? e.message : String(e));
      }
    });
    inviteBox.append(btn, hint, out);
    modal.appendChild(inviteBox);
  }

  const buttons = document.createElement('div');
  buttons.className = 'modal-buttons';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭';
  close.addEventListener('click', () => closeWithFade(overlay));
  buttons.appendChild(close);
  modal.appendChild(buttons);

  overlay.appendChild(modal);
  overlay.addEventListener('mousedown', (ev) => {
    if (ev.target === overlay) closeWithFade(overlay);
  });
  document.body.appendChild(overlay);
}
