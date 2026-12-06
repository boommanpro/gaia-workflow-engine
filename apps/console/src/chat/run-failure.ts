/**
 * 「本次执行失败」消息的解析。
 *
 * 后端在 run 异常时会落一条助手消息：`⚠️ 本次执行失败：<原始异常文本>`
 * （AgentSessionRunService）。原始文本往往是「异常链 | 上游 JSON | Response body: 同一段 JSON」，
 * 直接当正文渲染对用户就是一屏重复的 JSON。这里只做展示层的拆解：
 * 提炼一句给人看的原因 + 去重后的原始详情（折叠展示，排障时仍然拿得到）。
 */
const FAILURE_PREFIX = '⚠️ 本次执行失败：';

export interface RunFailure {
  /** 一句话原因：优先取上游 JSON 里的 message，其次取异常链的第一段 */
  summary: string;
  /** 去重后的原始错误文本 */
  detail: string;
}

const unquoteJsonString = (raw: string): string => {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
};

export function parseRunFailure(content: unknown): RunFailure | null {
  if (typeof content !== 'string' || !content.startsWith(FAILURE_PREFIX)) return null;
  const raw = content.slice(FAILURE_PREFIX.length).trim();

  // 「Response body: X」与前面某段完全相同时只留一份
  const segments: string[] = [];
  for (const part of raw.split(' | ').map((s) => s.trim())) {
    const body = part.replace(/^Response body:\s*/, '');
    if (part && !segments.includes(part) && !segments.includes(body)) segments.push(part);
  }
  const detail = segments.join('\n');

  const message = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw)?.[1];
  const status = /\bstatus (\d{3})\b/.exec(raw)?.[1];
  const summary = message
    ? `${unquoteJsonString(message)}${status ? `（HTTP ${status}）` : ''}`
    : segments[0] || raw;

  return { summary, detail };
}
