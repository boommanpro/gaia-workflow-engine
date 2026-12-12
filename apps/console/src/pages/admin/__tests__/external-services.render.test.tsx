/**
 * 「对外服务」页签渲染契约（2026-12-12 MCP 工具暴露提案验收 C1）：
 *  · 鉴权横幅两态（未配置 = 本地信任警示；已配置 = 绿色确认）
 *  · 端点 URL 为绝对地址；三个客户端片段按钮存在
 *  · 工具清单条目数 = 上架 API 数（列：工作流/工具名/Key 前缀/发布版本）
 * jsdom 环境：与 automations.render.test.tsx 同一套 stub。
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react-dom/test-utils';
import { createRoot, type Root } from 'react-dom/client';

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

let authConfigured = false;
const apisFixture = [
  {
    workflowCode: 'wf_weather',
    apiName: '天气查询',
    apiKeyMasked: 'sk-a3f2e91',
    versionNumber: 'v1.2',
    status: 'published',
  },
  {
    workflowCode: 'wf_brief',
    apiName: '每日快报',
    apiKeyMasked: 'sk-77be04d',
    versionNumber: 'v1.0',
    status: 'published',
  },
];

vi.mock('../../../services/workflow-api', () => ({
  workflowApi: {
    getMcpInfo: vi.fn(async () => ({
      endpoint: '/mcp/invoke',
      authConfigured,
    })),
    listApis: vi.fn(async () => apisFixture),
  },
}));

vi.mock('../../../utils/apiConfig', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/apiConfig')>();
  return {
    ...actual,
    getAbsoluteApiUrl: (path: string) => `http://127.0.0.1:48080${path}`,
  };
});

let container: HTMLElement;
let root: Root;

const renderTab = async () => {
  const { ExternalServicesTab } = await import('../ExternalServicesTab');
  await act(async () => {
    root.render(<ExternalServicesTab />);
  });
  await act(async () => {
    await Promise.resolve();
  });
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  authConfigured = false;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('对外服务页签', () => {
  it(
    '本地信任模式：黄色警示横幅 + 端点绝对地址 + 三个片段按钮 + 工具清单两条',
    { timeout: 30_000 },
    async () => {
      await renderTab();
      const text = container.textContent ?? '';
      expect(text).toContain('本地信任模式');
      expect(container.textContent).toContain('http://127.0.0.1:48080/mcp/invoke');
      expect(text).toContain('Claude Code 配置片段');
      expect(text).toContain('Cursor 配置片段');
      expect(text).toContain('通用 mcpServers JSON');
      expect(text).toContain('wf_weather');
      expect(text).toContain('wf_brief');
      expect(text).toContain('sk-a3f2e91');
      expect(text).toContain('v1.2');
    }
  );

  it('已配置实例 Key：绿色确认横幅', { timeout: 30_000 }, async () => {
    authConfigured = true;
    await renderTab();
    const text = container.textContent ?? '';
    expect(text).toContain('实例 Key 已配置');
    expect(text).not.toContain('本地信任模式');
  });
});
