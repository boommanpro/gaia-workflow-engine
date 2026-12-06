/**
 * 会话行契约（2026-12-06 交互审查）：
 *  · 每行是一个真实链接（此前是不可聚焦的 div：Tab 到不了、不能 ⌘ 点击新开页签）
 *  · 普通左键点击走 onSelect（应用内切换）；带修饰键的点击交还浏览器
 *  · highlightCurrent=false 时不高亮当前会话（在工作流管理页等处，此前会出现两个选中项）
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../AgentContext', () => ({
  useAgent: () => ({
    sessions: [
      { sessionKey: 's1', title: '天气查询' },
      { sessionKey: 's2', title: '成绩判定' },
    ],
    currentSessionKey: 's1',
    switchSession: async () => {},
    createSession: async () => {},
    deleteSession: async () => {},
    renameSession: async () => {},
  }),
}));
vi.mock('../../i18n', () => ({ useLanguage: () => {}, t: (key: string) => key }));
vi.mock('../../components/safe-modal', () => ({ appConfirm: () => {} }));
vi.mock('@douyinfe/semi-ui', () => ({
  Tooltip: ({ children }: any) => children,
  Button: () => null,
  Toast: { error: () => {} },
}));
vi.mock('@douyinfe/semi-icons', () => ({
  IconPlus: () => null,
  IconDelete: () => null,
  IconEdit: () => null,
}));

const { SessionList } = await import('../SessionList');

let container: HTMLElement;
let root: Root;

const mount = (props: Parameters<typeof SessionList>[0]) => {
  act(() => {
    root.render(<SessionList hideChrome variant="nested" {...props} />);
  });
};

const link = (key: string) =>
  container.querySelector<HTMLAnchorElement>(`a[href$="/chat/${key}"]`) as HTMLAnchorElement;

const click = (el: HTMLElement, init: MouseEventInit = {}) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
  act(() => {
    el.dispatchEvent(event);
  });
  return event;
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('SessionList 会话行', () => {
  it('每行是带地址的链接，地址由 sessionHref 决定（含路由 basename）', () => {
    mount({ sessionHref: (key) => `/gaia-workflow-engine/chat/${key}` });
    expect(link('s1').getAttribute('href')).toBe('/gaia-workflow-engine/chat/s1');
    expect(link('s2').textContent).toContain('成绩判定');
  });

  it('普通点击：拦下默认跳转，走 onSelect', () => {
    const onSelect = vi.fn();
    mount({ onSelect });
    const event = click(link('s2'));
    expect(onSelect).toHaveBeenCalledWith('s2');
    expect(event.defaultPrevented).toBe(true);
  });

  it('⌘ / Ctrl 点击：不拦截，交给浏览器新开页签', () => {
    const onSelect = vi.fn();
    mount({ onSelect });
    expect(click(link('s2'), { metaKey: true }).defaultPrevented).toBe(false);
    expect(click(link('s2'), { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('默认高亮当前会话；highlightCurrent=false 时没有任何选中行', () => {
    mount({});
    expect(link('s1').getAttribute('aria-current')).toBe('page');
    expect(link('s2').hasAttribute('aria-current')).toBe(false);

    mount({ highlightCurrent: false });
    expect(container.querySelector('[aria-current]')).toBeNull();
    expect(container.querySelector('.is-current')).toBeNull();
  });
});
