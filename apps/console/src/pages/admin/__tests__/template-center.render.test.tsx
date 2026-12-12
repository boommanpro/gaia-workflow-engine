/**
 * 模板中心渲染契约（2026-12-12 模板中心提案验收 B1）：
 *  · 内置 + 用户模板合并渲染（来源标签 内置/我的，分类、节点数）
 *  · 分类筛选生效（点「办公」后只留该分类卡片）
 *  · 用户模板卡片带 导出/删除 动作；内置模板没有
 * jsdom 环境：Semi canvas 依赖 stub，与 automations.render.test.tsx 同一套。
 */
import { Outlet } from 'react-router-dom';

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';

const LayoutStub = ({ context }: { context: { setHeaderAction: unknown } }) => (
  <Outlet context={context} />
);

const ctxStub: any = new Proxy(
  {},
  {
    get: (_t, key) => (key === 'canvas' ? {} : () => ctxStub),
    set: () => true,
  }
);
(HTMLCanvasElement.prototype as any).getContext = () => ctxStub;
class ResizeObserverStub {
  observe() {}

  unobserve() {}

  disconnect() {}
}
if (!(globalThis as any).ResizeObserver) {
  (globalThis as any).ResizeObserver = ResizeObserverStub;
}

const builtinFixture = [
  {
    templateCode: 'daily-competitor-brief',
    templateName: '每日竞品快报',
    templateDesc: '抓取内容源，LLM 汇总快报。',
    category: '办公',
    nodeCount: 4,
    source: 'builtin',
  },
  {
    templateCode: 'github-release-monitor',
    templateName: 'GitHub Release 监控',
    templateDesc: '检查新版本并生成摘要。',
    category: '开发',
    nodeCount: 4,
    source: 'builtin',
  },
];

const userFixture = [
  {
    id: 7,
    templateCode: 'my-notes-flow',
    templateName: '会议纪要结构化（我的）',
    templateDesc: '自建模板。',
    category: '办公',
    source: 'user',
    templateData: JSON.stringify({
      nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      edges: [],
    }),
  },
];

const exportUrlSpy = vi.fn(() => 'http://127.0.0.1:48080/api/template/7/export');

vi.mock('../../../services/workflow-api', () => ({
  workflowApi: {
    listBuiltinTemplates: vi.fn(async () => builtinFixture),
    listTemplates: vi.fn(async () => userFixture),
    getBuiltinTemplate: vi.fn(async () => builtinFixture[0]),
    getTemplateById: vi.fn(async (id: number) => userFixture.find((t) => t.id === id)),
    exportTemplateUrl: exportUrlSpy,
    deleteTemplate: vi.fn(async () => true),
    importTemplate: vi.fn(async () => ({ success: true, templateId: 9 })),
    createWorkflow: vi.fn(async () => true),
  },
}));

let container: HTMLElement;
let root: Root;

const renderPage = async () => {
  const { MemoryRouter, Routes, Route } = await import('react-router-dom');
  const { TemplateCenterPage } = await import('../TemplateCenterPage');
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<LayoutStub context={{ setHeaderAction: () => {} }} />}>
            <Route index element={<TemplateCenterPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
};

const buttonIn = (text: string): HTMLButtonElement | null => {
  const buttons = Array.from(container.querySelectorAll('button'));
  return (buttons.find((b) => (b.textContent ?? '').trim() === text) as HTMLButtonElement) ?? null;
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('模板中心列表渲染', () => {
  it('合并渲染内置与用户模板：来源标签 / 分类 / 节点数', { timeout: 30_000 }, async () => {
    await renderPage();
    const text = container.textContent ?? '';
    expect(text).toContain('每日竞品快报');
    expect(text).toContain('GitHub Release 监控');
    expect(text).toContain('会议纪要结构化（我的）');
    expect(text).toContain('内置');
    expect(text).toContain('我的');
    expect(text).toContain('4 节点');
    expect(text).toContain('3 节点');
  });

  it('用户模板卡片带「⋯ 更多操作」入口（导出/编辑内容/编辑信息/删除收进下拉）；内置模板没有', async () => {
    await renderPage();
    // Semi Dropdown 菜单懒渲染：未展开时「导出/删除」不在 DOM，只断言 ⋯ 触发器
    const moreBtns = container.querySelectorAll('button[title="更多操作"]');
    expect(moreBtns.length).toBe(1);
    expect((container.textContent ?? '').match(/使用此模板/g)?.length).toBe(3);
  });

  it('分类筛选：点「开发」后只留该分类卡片', { timeout: 30_000 }, async () => {
    await renderPage();
    const devBtn = buttonIn('开发');
    expect(devBtn).not.toBeNull();
    await act(async () => {
      devBtn!.click();
      await Promise.resolve();
    });
    const text = container.textContent ?? '';
    expect(text).toContain('GitHub Release 监控');
    expect(text).not.toContain('每日竞品快报');
    expect(text).not.toContain('会议纪要结构化（我的）');
  });
});
