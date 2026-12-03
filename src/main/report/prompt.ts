/** 汇报用事件（服务端 TaskEvent 展平 + detail 解析后） */
export interface ReportEvent {
  task_id: number;
  task_title: string;
  type: string;
  detail: Record<string, unknown>;
  created_at: string;
}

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
  events: ReportEvent[];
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

function eventLine(e: ReportEvent): string {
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
    default:
      return `- ${t} 「${e.task_title}」${e.type}`;
  }
}

/** 组装给 LLM 的用户提示词（纯函数，测试覆盖） */
export function buildReportPrompt(
  input: ReportInput,
  kind: PeriodKind,
): string {
  const lines: string[] = [];
  lines.push(
    `时间范围：${dt(input.from)} 至 ${dt(input.to)}（${KIND_LABEL[kind]}）`,
  );
  lines.push('');
  lines.push('## 周期内新建的任务');
  if (input.createdTasks.length === 0) lines.push('（无）');
  for (const t of input.createdTasks)
    lines.push(
      `- 「${t.title}」当前状态：${t.status}${t.progress > 0 ? `（进度 ${t.progress}%）` : ''}`,
    );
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
    lines.push(
      `- 「${t.title}」：${t.status}${t.done ? '' : `，进度 ${t.progress}%`}`,
    );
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

/** 系统提示词：用户配置了模板时完全按模板结构生成（不再用默认四段式） */
export function buildSystemPrompt(template?: string): string {
  const tpl = template?.trim();
  if (!tpl) return REPORT_SYSTEM_PROMPT;
  return [
    '你是一名开发流程汇报助手。根据用户提供的任务数据与变更日志，生成一份中文工作汇报。',
    '输出要求：',
    '1. 汇报的结构、标题、分节、编号方式与措辞风格必须与下方模板完全一致：模板有几个部分就写几个部分，用模板原文的标题文字，不要新增、删减或改名小节。',
    '2. 除非模板本身使用，否则不要输出 Markdown 标题、加粗、列表符号等格式。',
    '3. 只使用提供的数据填充内容，不要编造任务或结论。',
    '4. 篇幅与模板相当，每部分 1-4 条为宜。',
    '',
    '【汇报模板】',
    tpl,
  ].join('\n');
}
