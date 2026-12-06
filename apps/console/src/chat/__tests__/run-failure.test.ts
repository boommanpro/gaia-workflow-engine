/**
 * 「本次执行失败」消息解析（2026-12-06 交互审查）：
 * 后端把原始异常链整段落库，前端此前当正文直接渲染——同一段上游 JSON 重复两遍糊给用户。
 * 样本取自真实会话。
 */
import { describe, expect, it } from 'vitest';

import { parseRunFailure } from '../run-failure';

const UPSTREAM =
  '{"error":{"type":"invalid_request_error","message":"这把客户端 Key 只能用于生图工作台，不能调用对话接口"}}';
const REAL_SAMPLE =
  '⚠️ 本次执行失败：AgentScope 运行异常：HTTP transport error during streaming: ' +
  `HTTP request failed with status 403 | ${UPSTREAM} | Response body: ${UPSTREAM}`;

describe('parseRunFailure', () => {
  it('不是失败消息：返回 null（普通回复照常走 Markdown）', () => {
    expect(parseRunFailure('你好，我是 Gaia')).toBeNull();
    expect(parseRunFailure('')).toBeNull();
    expect(parseRunFailure(undefined)).toBeNull();
    expect(parseRunFailure('[错误] 发送失败')).toBeNull();
  });

  it('原因取上游 JSON 的 message，并带上 HTTP 状态码', () => {
    expect(parseRunFailure(REAL_SAMPLE)?.summary).toBe(
      '这把客户端 Key 只能用于生图工作台，不能调用对话接口（HTTP 403）'
    );
  });

  it('详情里重复的 Response body 只留一份', () => {
    const detail = parseRunFailure(REAL_SAMPLE)?.detail ?? '';
    expect(detail.split(UPSTREAM)).toHaveLength(2);
    expect(detail).not.toContain('Response body:');
    expect(detail).toContain('HTTP request failed with status 403');
  });

  it('没有上游 JSON：原因取异常链第一段', () => {
    const failure = parseRunFailure('⚠️ 本次执行失败：连接超时 | java.net.SocketTimeoutException');
    expect(failure?.summary).toBe('连接超时');
    expect(failure?.detail).toBe('连接超时\njava.net.SocketTimeoutException');
  });

  it('message 里的转义字符按 JSON 规则还原', () => {
    const failure = parseRunFailure('⚠️ 本次执行失败：x | {"message":"第一行\\n\\"引用\\""}');
    expect(failure?.summary).toBe('第一行\n"引用"');
  });
});
