import type { DatabaseSync } from 'node:sqlite';
import type { TaskRow } from '../db';
import { listEvents, type TaskEvent } from '../store/events';
import { buildReportPrompt, buildSystemPrompt, type PeriodKind, type ReportInput, type ReportTaskSnap } from './prompt';
import { chatCompletion } from '../llm';

function snap(rows: { title: string; status: string; progress: number; is_done: number }[]): ReportTaskSnap[] {
  return rows.map((r) => ({ title: r.title, status: r.status, progress: r.progress, done: r.is_done === 1 }));
}

/** 汇报周期计算：本地时间 0 点为界（今天/本周一/本月 1 日） */
export function periodRange(kind: PeriodKind, custom?: { from: string; to: string }): { from: string; to: string } {
  if (kind === 'custom' && custom) return custom;
  const now = new Date();
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const start = dayStart(now);
  if (kind === 'day') return { from: start.toISOString(), to: new Date(start.getTime() + 86_400_000).toISOString() };
  if (kind === 'week') {
    const monday = new Date(start);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7)); // 周一为一周起点
    return { from: monday.toISOString(), to: new Date(monday.getTime() + 7 * 86_400_000).toISOString() };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { from: monthStart.toISOString(), to: nextMonth.toISOString() };
}

/** 收集汇报数据（周期内事件 + 期内新建/完成任务 + 涉及任务当前状态） */
export function collectReportData(db: DatabaseSync, from: string, to: string): ReportInput {
  const statusName = new Map(
    (db.prepare('SELECT id, name FROM statuses').all() as { id: number; name: string }[]).map((r) => [r.id, r.name]),
  );
  const withStatus = (r: TaskRow) => ({
    title: r.title,
    status: statusName.get(r.status_id) ?? `状态${r.status_id}`,
    progress: r.progress,
    is_done: r.status_id !== null && isDoneStatus(db, r.status_id) ? 1 : 0,
  });

  const createdRows = db
    .prepare('SELECT * FROM tasks WHERE created_at >= ? AND created_at < ? ORDER BY created_at')
    .all(from, to) as unknown as TaskRow[];
  const completedRows = db
    .prepare('SELECT * FROM tasks WHERE completed_at IS NOT NULL AND completed_at >= ? AND completed_at < ? ORDER BY completed_at')
    .all(from, to) as unknown as TaskRow[];
  const events = listEvents(db, from, to);

  const involvedIds = [...new Set(events.map((e) => e.task_id))];
  const involvedCurrent: ReportTaskSnap[] = involvedIds.map((id) => {
    const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!row) return { title: events.find((e) => e.task_id === id)!.task_title, status: '（已删除）', progress: 0, done: false };
    const s = withStatus(row);
    return { title: s.title, status: s.status, progress: s.progress, done: s.is_done === 1 };
  });

  return {
    from,
    to,
    createdTasks: snap(createdRows.map(withStatus)),
    completedTasks: snap(completedRows.map(withStatus)),
    involvedCurrent,
    events: events satisfies TaskEvent[],
  };
}

function isDoneStatus(db: DatabaseSync, statusId: number): boolean {
  return (db.prepare('SELECT is_done FROM statuses WHERE id = ?').get(statusId) as { is_done: number }).is_done === 1;
}

/** 一键生成：收数据 → 组提示词 → 调 LLM */
export async function generateReport(
  db: DatabaseSync,
  llm: { baseUrl: string; apiKey: string; model: string; template?: string },
  kind: PeriodKind,
  custom?: { from: string; to: string },
): Promise<{ text: string; prompt: string }> {
  const { from, to } = periodRange(kind, custom);
  const data = collectReportData(db, from, to);
  const prompt = buildReportPrompt(data, kind);
  const tpl = llm.template?.trim();
  const user = tpl ? `${prompt}\n\n（提醒：输出必须严格套用系统提示中模板的结构与格式）` : prompt;
  const text = await chatCompletion({ ...llm, system: buildSystemPrompt(llm.template), user });
  return { text, prompt: user };
}
