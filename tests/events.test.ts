import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { openDb } from '../src/main/db';
import { createTask, moveTask, archiveTasks, setProgress, unarchiveTask } from '../src/main/store/tasks';
import { listEvents } from '../src/main/store/events';
import { buildReportPrompt, buildSystemPrompt } from '../src/main/report/prompt';

const dbs: DatabaseSync[] = [];
const fresh = () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), 'devflow-events-')), 'devflow.db'));
  dbs.push(db);
  return db;
};
afterAll(() => {
  for (const db of dbs) db.close();
});

describe('task events', () => {
  it('创建/流转/进度/归档/恢复均有事件，进度拉满自动跳列记两条', () => {
    const db = fresh();
    db.exec("UPDATE statuses SET progress_enabled = 1, allowed_next = '[3,1,4]' WHERE id = 2");

    const t = createTask(db, { title: '登录页', status_id: 2 }); // created
    moveTask(db, t.id, 1); // moved（进行中→待办? 2 的 allowed 含 1）
    setProgress(db, t.id, 40); // progress
    setProgress(db, t.id, 40); // 同值不记
    moveTask(db, t.id, 2); // moved 回进行中
    setProgress(db, t.id, 100); // progress 100 + moved（自动跳待验证）
    moveTask(db, t.id, 4); // moved → 完成
    archiveTasks(db, [t.id]); // archived
    unarchiveTask(db, t.id, 1); // unarchived

    const evs = listEvents(db, '2000-01-01', '2999-01-01');
    const types = evs.map((e) => e.type);
    expect(types).toEqual([
      'created',
      'moved',
      'progress',
      'moved',
      'progress',
      'moved',
      'moved',
      'archived',
      'unarchived',
    ]);
    expect(evs[0].task_title).toBe('登录页');
    expect(evs[1].detail).toEqual({ from: '进行中', to: '待办' });
    expect(evs[2].detail).toEqual({ from: 0, to: 40 });
    // 拉满自动跳：progress(→100) + moved(进行中→待验证)；注：moveTask 会清零进度，故 from 为 0
    expect(evs[4].detail).toEqual({ from: 0, to: 100 });
    expect(evs[5].detail).toEqual({ from: '进行中', to: '待验证' });
    expect(evs[8].detail).toEqual({ to: '待办' });
  });

  it('listEvents 按时间范围过滤', () => {
    const db = fresh();
    const a = createTask(db, { title: 'a', status_id: 1 });
    const b = createTask(db, { title: 'b', status_id: 1 });
    const evs = listEvents(db, a.created_at, b.created_at); // 左闭右开：a 进，b 不进
    expect(evs.map((e) => e.task_id)).toEqual([a.id]);
  });

  it('任务删除后事件保留标题快照', () => {
    const db = fresh();
    const t = createTask(db, { title: '会被删的任务', status_id: 1 });
    db.exec('DELETE FROM tasks');
    const evs = listEvents(db, '2000-01-01', '2999-01-01');
    expect(evs.length).toBe(1);
    expect(evs[0].task_title).toBe('会被删的任务');
  });
});

describe('buildReportPrompt', () => {
  it('buildSystemPrompt：无模板用默认；有模板则完全按模板结构、丢弃默认四段式', () => {
    const base = buildSystemPrompt(undefined);
    expect(base).toContain('本期完成');
    const withTpl = buildSystemPrompt('本周工作\n1. xxx\n\n下周\n1. xxx');
    expect(withTpl).toContain('【汇报模板】');
    expect(withTpl).toContain('本周工作');
    expect(withTpl).toContain('必须与下方模板完全一致');
    expect(withTpl).not.toContain('本期完成'); // 默认小节要求不出现，避免模型在两套结构间折中
  });

  it('包含周期、任务当前状态、期内新建与完成、事件时间线', () => {
    const prompt = buildReportPrompt(
      {
        from: '2026-12-02T00:00:00.000Z',
        to: '2026-12-03T00:00:00.000Z',
        createdTasks: [
          { title: '新任务A', status: '待办', progress: 0, done: false },
        ],
        completedTasks: [{ title: '旧任务B', status: '完成', progress: 0, done: true }],
        involvedCurrent: [{ title: '新任务A', status: '待办', progress: 0, done: false }],
        events: [
          {
            id: 1,
            task_id: 1,
            task_title: '新任务A',
            type: 'created',
            detail: {},
            created_at: '2026-12-02T10:00:00.000Z',
          },
          {
            id: 2,
            task_id: 2,
            task_title: '旧任务B',
            type: 'moved',
            detail: { from: '待验证', to: '完成' },
            created_at: '2026-12-02T15:00:00.000Z',
          },
        ],
      },
      'day',
    );
    expect(prompt).toContain('12-02');
    expect(prompt).toContain('新任务A');
    expect(prompt).toContain('旧任务B');
    expect(prompt).toContain('待验证 → 完成');
    expect(prompt).toContain('日报');
  });
});
