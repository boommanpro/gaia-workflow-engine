/**
 * 页签标题格式契约（2026-12-06 交互审查）：
 * 此前全站标题写死为同一句，多开页签 / 历史 / 书签无法区分，也看不出运行与未保存状态。
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../i18n', () => ({
  t: (key: string) => (key === 'title.default' ? 'AI 工作流编辑器' : key),
}));

const { formatDocumentTitle, defaultDocumentTitle } = await import('../use-document-title');

describe('formatDocumentTitle', () => {
  it('有页面名：页面名在前、应用名在后', () => {
    expect(formatDocumentTitle('分数计算')).toBe('分数计算 · Gaia');
  });

  it('没有页面名（或只有空白）回落到默认标题', () => {
    expect(formatDocumentTitle()).toBe('Gaia — AI 工作流编辑器');
    expect(formatDocumentTitle('   ')).toBe(defaultDocumentTitle());
    expect(formatDocumentTitle(null, { status: '运行中', unsaved: true })).toBe(
      defaultDocumentTitle()
    );
  });

  it('状态前缀排在最前：页签被截断时最先看到的是状态', () => {
    expect(formatDocumentTitle('天气查询', { status: '运行中' })).toBe('运行中 · 天气查询 · Gaia');
  });

  it('未保存：页面名前加 ●，可与状态前缀叠加', () => {
    expect(formatDocumentTitle('分数计算', { unsaved: true })).toBe('● 分数计算 · Gaia');
    expect(formatDocumentTitle('分数计算', { status: '待回复', unsaved: true })).toBe(
      '待回复 · ● 分数计算 · Gaia'
    );
  });
});
