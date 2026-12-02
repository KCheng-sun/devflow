import type { TaskEvent } from '../store/events';

export interface ReportTaskSnap {
  title: string;
  status: string;
  progress: number;
  done: boolean;
}

export interface ReportInput {
  from: string; // ISO
  to: string; // ISO（左闭右开）
  createdTasks: ReportTaskSnap[];
  completedTasks: ReportTaskSnap[];
  involvedCurrent: ReportTaskSnap[]; // 事件涉及任务的当前状态
  events: TaskEvent[];
}

export type PeriodKind = 'day' | 'week' | 'month' | 'custom';

const KIND_LABEL: Record<PeriodKind, string> = {
  day: '日报',
  week: '周报',
  month: '月报',
  custom: '阶段汇报',
};

const dt = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function eventLine(e: TaskEvent): string {
  const t = dt(e.created_at);
  switch (e.type) {
    case 'created':
      return `- ${t} 新建「${e.task_title}」（${String(e.detail.status ?? '')}）`;
    case 'moved':
      return `- ${t} 「${e.task_title}」状态变更：${String(e.detail.from)} → ${String(e.detail.to)}`;
    case 'progress':
      return `- ${t} 「${e.task_title}」进度：${String(e.detail.from)}% → ${String(e.detail.to)}%`;
    case 'archived':
      return `- ${t} 「${e.task_title}」归档`;
    case 'unarchived':
      return `- ${t} 「${e.task_title}」从归档恢复（至 ${String(e.detail.to ?? '')}）`;
  }
}

/** 组装给 LLM 的用户提示词（纯函数，测试覆盖） */
export function buildReportPrompt(input: ReportInput, kind: PeriodKind): string {
  const lines: string[] = [];
  lines.push(`时间范围：${dt(input.from)} 至 ${dt(input.to)}（${KIND_LABEL[kind]}）`);
  lines.push('');
  lines.push('## 周期内新建的任务');
  if (input.createdTasks.length === 0) lines.push('（无）');
  for (const t of input.createdTasks) lines.push(`- 「${t.title}」当前状态：${t.status}${t.progress > 0 ? `（进度 ${t.progress}%）` : ''}`);
  lines.push('');
  lines.push('## 周期内完成的任务');
  if (input.completedTasks.length === 0) lines.push('（无）');
  for (const t of input.completedTasks) lines.push(`- 「${t.title}」`);
  lines.push('');
  lines.push('## 变更日志');
  if (input.events.length === 0) lines.push('（无）');
  for (const e of input.events) lines.push(eventLine(e));
  lines.push('');
  lines.push('## 相关任务当前状态');
  if (input.involvedCurrent.length === 0) lines.push('（无）');
  for (const t of input.involvedCurrent) {
    lines.push(`- 「${t.title}」：${t.status}${t.done ? '' : `，进度 ${t.progress}%`}`);
  }
  return lines.join('\n');
}

export const REPORT_SYSTEM_PROMPT = [
  '你是一名开发流程汇报助手。根据用户提供的任务数据与变更日志，生成一份中文工作汇报（Markdown 格式）。',
  '要求：',
  '1. 结构包含「本期完成」「进行中」「风险与问题」「下期计划」小节（数据不足的小节可简要说明）。',
  '2. 只使用提供的数据，不要编造任务或结论；可在结尾用一句话总结整体进展。',
  '3. 语言简洁、面向汇报对象（上级/团队），控制在 400 字以内。',
].join('\n');

/** 系统提示词：用户配置了模板示例时，要求按模板风格生成 */
export function buildSystemPrompt(template?: string): string {
  const tpl = template?.trim();
  if (!tpl) return REPORT_SYSTEM_PROMPT;
  return [
    REPORT_SYSTEM_PROMPT,
    '4. 用户提供了汇报模板示例，生成时严格参考其结构、语气与格式风格，覆盖上述默认小节要求。',
    '',
    '【汇报模板示例】',
    tpl,
  ].join('\n');
}
