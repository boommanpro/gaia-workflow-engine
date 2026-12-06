/**
 * 全局搜索键盘契约（2026-12-06 交互审查）：
 *  · 输入法选词期间按回车只确认候选词，不打开结果（此前中文用户选词即误跳转）
 *  · 无关键词时按组限额：会话再多，工作流 / 模板仍然列出（此前先截前 24 条再分组，
 *    会话一多另外两组永远不显示）
 *  · Esc 挂在 document：焦点不在面板内也能关
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';

const navigate = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
vi.mock('../../../i18n', () => ({
  useLanguage: () => {},
  t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${opts.n}` : key),
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconSearch: () => null }));
vi.mock('../../../agent/api', () => ({
  agentApi: {
    listSessions: async () =>
      Array.from({ length: 30 }, (_, i) => ({ sessionKey: `s${i}`, title: `会话 ${i}` })),
  },
}));
vi.mock('../../../services/workflow-api', () => ({
  workflowApi: {
    listWorkflows: async () => [{ workflowCode: 'wf_score', workflowName: '分数计算' }],
    listTemplates: async () => [{ templateCode: 'tpl_weather', templateName: '天气模板' }],
  },
}));

const { GlobalSearch } = await import('../GlobalSearch');

let container: HTMLElement;
let root: Root;
const onClose = vi.fn();

const mount = async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<GlobalSearch visible onClose={onClose} />);
  });
};

const input = () => container.querySelector('input') as HTMLInputElement;
const options = () => Array.from(container.querySelectorAll('[role="option"]'));

const keydown = (init: KeyboardEventInit & { keyCode?: number }) =>
  act(() => {
    input().dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    );
  });

beforeEach(() => {
  navigate.mockClear();
  onClose.mockClear();
  // jsdom 未实现 scrollIntoView
  (Element.prototype as any).scrollIntoView = vi.fn();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('GlobalSearch', () => {
  it('无关键词：每组限额，三组都在；被折叠的条数有提示', async () => {
    await mount();
    const text = container.textContent || '';
    expect(text).toContain('分数计算');
    expect(text).toContain('天气模板');
    expect(options().filter((o) => o.textContent?.includes('会话 '))).toHaveLength(8);
    expect(text).toContain('shell.searchMore:22');
  });

  it('输入法选词期间的回车不打开结果；选词结束后的回车才打开', async () => {
    await mount();
    keydown({ key: 'Enter', isComposing: true });
    keydown({ key: 'Enter', keyCode: 229 });
    expect(navigate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    keydown({ key: 'Enter' });
    expect(navigate).toHaveBeenCalledWith('/chat/s0');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('↓ 移动选中项并滚入可见区；结果项不进 Tab 序列', async () => {
    await mount();
    expect(options()[0].getAttribute('aria-selected')).toBe('true');
    keydown({ key: 'ArrowDown' });
    expect(options()[1].getAttribute('aria-selected')).toBe('true');
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[1].id);
    expect((Element.prototype as any).scrollIntoView).toHaveBeenCalled();
    expect(options().every((o) => o.getAttribute('tabindex') === '-1')).toBe(true);
  });

  it('焦点不在面板内时 Esc 仍可关闭', async () => {
    await mount();
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
