import type { ApiClient } from '../net/client';
import type { Task, TaskEvent } from '../../shared/api-types';
import {
  buildReportPrompt,
  buildSystemPrompt,
  type PeriodKind,
  type ReportEvent,
  type ReportInput,
  type ReportTaskSnap,
} from './prompt';
import { chatCompletion } from '../llm';

function snap(task: Task, statusName: string): ReportTaskSnap {
  return {
    title: task.title,
    status: statusName,
    progress: task.progress,
    done: task.completed_at !== null,
  };
}

/** 汇报周期计算：本地时间 0 点为界（今天/本周一/本月 1 日） */
export function periodRange(
  kind: PeriodKind,
  custom?: { from: string; to: string },
): { from: string; to: string } {
  if (kind === 'custom' && custom) return custom;
  const now = new Date();
  const dayStart = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const start = dayStart(now);
  if (kind === 'day')
    return {
      from: start.toISOString(),
      to: new Date(start.getTime() + 86_400_000).toISOString(),
    };
  if (kind === 'week') {
    const monday = new Date(start);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7)); // 周一为一周起点
    return {
      from: monday.toISOString(),
      to: new Date(monday.getTime() + 7 * 86_400_000).toISOString(),
    };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { from: monthStart.toISOString(), to: nextMonth.toISOString() };
}

/** 收集汇报数据（当前项目：周期内事件 + 期内新建/完成任务 + 涉及任务当前状态） */
export async function collectReportData(
  client: ApiClient,
  projectId: number,
  scope: 'mine' | 'all',
  from: string,
  to: string,
): Promise<ReportInput> {
  const [statuses, tasks, events] = await Promise.all([
    client.listStatuses(projectId),
    client.listTasks(projectId, scope),
    client.listEvents(projectId, from, to),
  ]);
  const statusName = new Map(statuses.map((s) => [s.id, s.name]));

  const createdTasks = tasks
    .filter((t) => t.created_at >= from && t.created_at < to)
    .map((t) => snap(t, statusName.get(t.status_id) ?? `状态${t.status_id}`));
  const completedTasks = tasks
    .filter(
      (t) => t.completed_at && t.completed_at >= from && t.completed_at < to,
    )
    .sort((a, b) => (a.completed_at! < b.completed_at! ? -1 : 1))
    .map((t) => snap(t, statusName.get(t.status_id) ?? `状态${t.status_id}`));

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const involvedCurrent: ReportTaskSnap[] = [
    ...new Set(events.map((e) => e.task_id)),
  ].map((id) => {
    const t = byId.get(id);
    if (!t) {
      // 任务已删：事件里的标题快照仍可读（服务端保留事件）
      const e = events.find((ev) => ev.task_id === id)!;
      return {
        title: e.task_title,
        status: '（已删除）',
        progress: 0,
        done: false,
      };
    }
    return snap(t, statusName.get(t.status_id) ?? `状态${t.status_id}`);
  });

  return {
    from,
    to,
    createdTasks,
    completedTasks,
    involvedCurrent,
    events: events.map(toReportEvent),
  };
}

/** 服务端 TaskEvent（detail 是 JSON 字符串）→ 汇报事件（detail 已解析） */
function toReportEvent(e: TaskEvent): ReportEvent {
  let detail: Record<string, unknown> = {};
  try {
    detail = JSON.parse(e.detail || '{}') as Record<string, unknown>;
  } catch {
    // 兼容脏数据
  }
  return {
    task_id: e.task_id,
    task_title: e.task_title,
    type: e.type,
    detail,
    created_at: e.created_at,
  };
}

/** 一键生成：收数据 → 组提示词 → 调 LLM */
export async function generateReport(
  client: ApiClient,
  projectId: number,
  scope: 'mine' | 'all',
  llm: { baseUrl: string; apiKey: string; model: string; template?: string },
  kind: PeriodKind,
  custom?: { from: string; to: string },
): Promise<{ text: string; prompt: string }> {
  const { from, to } = periodRange(kind, custom);
  const data = await collectReportData(client, projectId, scope, from, to);
  const prompt = buildReportPrompt(data, kind);
  const tpl = llm.template?.trim();
  const user = tpl
    ? `${prompt}\n\n（提醒：输出必须严格套用系统提示中模板的结构与格式）`
    : prompt;
  const text = await chatCompletion({
    ...llm,
    system: buildSystemPrompt(llm.template),
    user,
  });
  return { text, prompt: user };
}
