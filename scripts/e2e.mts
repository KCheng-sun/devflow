/**
 * 一次性手工 E2E：真实客户端 ApiClient × compose 服务端。
 * 运行：node --experimental-strip-types scripts/e2e.mts
 * 断言用 node:assert；全链路：注册→日志取码→验证→登录→项目→状态→任务→
 * 清空日期（""三态）→move(column_ids)→myTasks→提醒→邀请→第二账号入组→汇报数据。
 */
import assert from 'node:assert/strict';
import { ApiClient } from '../src/main/net/client.ts';
import type { Project, Task } from '../src/shared/api-types.ts';

const BASE = 'http://localhost:8080';
const stamp = Date.now();
const A = `alice${stamp}`;
const B = `bob${stamp}`;
const mailA = `${A}@test.dev`;
const mailB = `${B}@test.dev`;

const main = async () => {
  const pre = new ApiClient(BASE);
  // 1. 注册（A 无邀请）
  await pre.register(A, mailA, 'passw0rd123');
  // 2. 取码：注册即发信，未配 SMTP 时验证码进容器日志
  const { execSync } = await import('node:child_process');
  const logs = execSync('docker logs devflow-server-devflow-server-1 2>&1', {
    encoding: 'utf8',
  });
  const codes = [...logs.matchAll(/verify\/([a-zA-Z0-9]+)/g)].map((m) => m[1]);
  const code = codes[codes.length - 1];
  assert.ok(code, '日志里找不到验证码');
  const v = await fetch(`${BASE}/verify/${code}`);
  assert.equal(v.status, 200);
  console.log('✓ 注册 + 邮箱验证（容器日志取码）');

  // 3. 登录
  const { token } = await pre.login(mailA, 'passw0rd123');
  const c = new ApiClient(BASE);
  c.setToken(token);
  const me = await c.me();
  assert.equal(me.email, mailA);
  console.log('✓ 登录 + /api/me');

  // 4. 项目 + 状态
  const p: Project = await c.createProject(`E2E-${stamp}`);
  assert.equal(p.role, 'owner');
  const statuses = await c.listStatuses(p.id);
  assert.ok(statuses.length >= 3);
  console.log(`✓ 项目 + 默认状态（${statuses.map((s) => s.name).join('/')}）`);

  // 5. 任务：创建（带 due_at）→ 改 → 清空（""三态）
  const todo = statuses.find((s) => !s.is_done && s.id)!;
  const doing = statuses.find((s) => s.name.includes('进行'))!;
  const t: Task = await c.createTask(p.id, {
    title: '打通全链路',
    description: 'e2e',
    status_id: todo.id,
    assignee_id: 0,
    due_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  });
  assert.equal(t.assignee_username, A); // assignee_id=0 → 自动指派自己
  const patched = await c.patchTask(t.id, { title: '打通全链路（改）' });
  assert.equal(patched.title, '打通全链路（改）');
  assert.ok(patched.due_at, 'due_at 应保留');
  const cleared = await c.patchTask(t.id, { due_at: '' });
  assert.ok(!cleared.due_at, '"" 应清空 due_at');
  console.log('✓ 任务 CRUD + 日期三态（nil=不改 / ""=清空）');

  // 6. move 带 column_ids
  const moved = await c.moveTask(t.id, doing.id, []);
  assert.equal(moved.status_id, doing.id);
  console.log('✓ move(column_ids)');

  // 7. 进度
  const prog = await c.setProgress(t.id, 60);
  assert.equal(prog.progress, 60);
  console.log('✓ setProgress');

  // 8. 邀请 → B 注册即入组（公开组限流 5 次/分：A 已用 3，等窗口翻页）
  await new Promise((r) => setTimeout(r, 61_000));
  const inv = await c.createInvite(p.id);
  assert.ok(inv.url.includes('/join/'));
  const tokenStr = inv.url.slice(inv.url.lastIndexOf('/') + 1);
  const preB = new ApiClient(BASE);
  await preB.register(B, mailB, 'passw0rd123', tokenStr);
  const logsB = execSync('docker logs devflow-server-devflow-server-1 2>&1', {
    encoding: 'utf8',
  });
  const codesB = [...logsB.matchAll(/verify\/([a-zA-Z0-9]+)/g)].map(
    (m) => m[1],
  );
  const codeB = codesB[codesB.length - 1];
  await fetch(`${BASE}/verify/${codeB}`);
  const { token: tokenB } = await preB.login(mailB, 'passw0rd123');
  const cB = new ApiClient(BASE);
  cB.setToken(tokenB);
  const listB = await cB.listProjects();
  assert.ok(
    listB.some((x) => x.id === p.id),
    'B 应已入组',
  );
  const members = await c.listMembers(p.id);
  assert.equal(members.length, 2);
  console.log('✓ 邀请 → 注册即入组 + 成员列表');

  // 9. B（member）scope 强制 mine
  const asB = await cB.listTasks(p.id, 'all');
  const myB = await cB.myTasks();
  assert.equal(asB.length, myB.length);
  console.log('✓ member scope=all 服务端强制 mine');

  // 10. 提醒（due 刚设过又清了 → 再设一个未来的）
  await c.patchTask(t.id, {
    due_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  });
  const my = await c.myTasks();
  const mine = my.find((m) => m.task.id === t.id);
  assert.ok(mine, 'myTasks 应含该任务');
  await c.ackReminder(t.id, 'upcoming');
  const my2 = await c.myTasks();
  assert.equal(my2.find((m) => m.task.id === t.id)?.reminded_upcoming, true);
  console.log('✓ myTasks + ackReminder');

  // 11. 事件 + 汇报数据
  const events = await c.listEvents(
    p.id,
    '2000-01-01T00:00:00Z',
    '2100-01-01T00:00:00Z',
  );
  assert.ok(events.some((e) => e.type === 'moved'));
  console.log(`✓ 事件流（${events.length} 条）`);

  // 12. 401 行为：错 token
  const bad = new ApiClient(BASE);
  bad.setToken('invalid-token');
  const err: unknown = await bad.me().catch((e) => e);
  assert.ok((err as { status?: number }).status === 401);
  console.log('✓ 401 映射');

  console.log('\n=== 全链路 E2E 通过 ===');
  process.exit(0);
};

main().catch((e) => {
  console.error('E2E 失败:', e);
  process.exit(1);
});
