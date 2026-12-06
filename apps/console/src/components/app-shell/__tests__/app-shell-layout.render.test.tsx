/**
 * 外壳布局路由契约（2026-12-06 交互审查）：
 *  · 外壳只挂载一次：换页时左栏 DOM 节点不重建（此前每个路由各挂一份 AppShell，
 *    切页即整棵销毁重建，左栏滚动位置丢失）
 *  · 页面经 ShellPage 把标题 / 动作 portal 进顶栏插槽，正文留在 <main>
 *  · 左栏收起后整体退出 Tab 序列（此前只是 width:0，里面的按钮仍可被 Tab 聚焦）
 *  · 快捷键只认本平台主修饰键，且不吃带 Shift 的组合
 *  · 窄屏下左栏默认收起为抽屉
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('../../../i18n', () => ({
  useLanguage: () => {},
  t: (key: string) => key,
}));
vi.mock('../UserMenu', () => ({ UserMenu: () => null }));
vi.mock('../GlobalSearch', () => ({ GlobalSearch: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Tooltip: ({ children }: any) => children }));
vi.mock('@douyinfe/semi-icons', () => ({ IconSearch: () => null }));

const { MemoryRouter, Routes, Route, Outlet, useNavigate } = await import('react-router-dom');
const { AppShell } = await import('../AppShell');
const { ShellPage } = await import('../shell-slots');

let container: HTMLElement;
let root: Root;
let go: (path: string) => void;

const Layout = () => {
  go = useNavigate();
  return (
    <AppShell rail={<button data-testid="rail-item">rail</button>}>
      <Outlet />
    </AppShell>
  );
};

const Page = ({ name }: { name: string }) => (
  <ShellPage title={<h1>{name}</h1>} actions={<button>{`${name}-action`}</button>}>
    <p>{`${name}-body`}</p>
  </ShellPage>
);

const mount = () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(
      <MemoryRouter initialEntries={['/a']}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/a" element={<Page name="alpha" />} />
            <Route path="/b" element={<Page name="beta" />} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
  });
};

const press = (init: KeyboardEventInit) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
  });

const setViewport = (width: number) =>
  act(() => {
    (window as any).innerWidth = width;
    window.dispatchEvent(new Event('resize'));
  });

const rail = () => container.querySelector('aside') as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  (window as any).innerWidth = 1280;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AppShell 布局路由', () => {
  it('页面的标题 / 动作进顶栏，正文在 <main>', () => {
    mount();
    const header = container.querySelector('header') as HTMLElement;
    expect(header.querySelector('h1')?.textContent).toBe('alpha');
    expect(header.textContent).toContain('alpha-action');
    expect(container.querySelector('main')?.textContent).toBe('alpha-body');
  });

  it('换页只换插槽内容，左栏 DOM 节点不重建', () => {
    mount();
    const before = container.querySelector('[data-testid="rail-item"]');
    act(() => go('/b'));
    expect(container.querySelector('header h1')?.textContent).toBe('beta');
    expect(container.querySelector('main')?.textContent).toBe('beta-body');
    expect(container.textContent).not.toContain('alpha');
    expect(container.querySelector('[data-testid="rail-item"]')).toBe(before);
  });

  it('主修饰键 + B 收起左栏：整体 inert + 不可见，顶栏露出展开按钮', () => {
    mount();
    expect(rail().hasAttribute('inert')).toBe(false);

    // jsdom 的 navigator.platform 为空 → 非 macOS → 主修饰键是 Ctrl
    press({ key: 'b', ctrlKey: true });
    expect(rail().hasAttribute('inert')).toBe(true);
    expect(rail().style.visibility).toBe('hidden');
    expect(container.querySelector('header [aria-label="shell.expandRail"]')).not.toBeNull();
    expect(localStorage.getItem('gaia.appshell.railHidden')).toBe('1');

    press({ key: 'b', ctrlKey: true });
    expect(rail().hasAttribute('inert')).toBe(false);
  });

  it('非主修饰键、带 Shift 的组合不触发', () => {
    mount();
    press({ key: 'b', metaKey: true });
    press({ key: 'B', ctrlKey: true, shiftKey: true });
    expect(rail().hasAttribute('inert')).toBe(false);
  });

  it('窄屏：左栏默认收起为抽屉，展开不改写宽屏的折叠偏好', () => {
    mount();
    setViewport(700);
    expect(rail().hasAttribute('inert')).toBe(true);
    expect(rail().style.position).toBe('absolute');

    press({ key: 'b', ctrlKey: true });
    expect(rail().hasAttribute('inert')).toBe(false);
    expect(localStorage.getItem('gaia.appshell.railHidden')).toBe('0');

    // 回到宽屏：按持久化偏好（未折叠）展示，且不再是抽屉
    setViewport(1280);
    expect(rail().hasAttribute('inert')).toBe(false);
    expect(rail().style.position).toBe('');
  });
});
