import { expect, it, vi } from 'vitest';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';

import { AgentConfigManagement } from '../AgentConfigManagement';

const api = vi.hoisted(() => ({
  listToolDefinitions: async () => [
    { toolName: 'web_search', toolGroup: 'common', enabled: false },
  ],
  listConfigs: vi.fn().mockResolvedValue([]),
  saveConfig: vi.fn(),
  setToolDefinitionEnabled: vi.fn(),
}));
vi.mock('../../../agent/api', () => ({ agentApi: api }));
vi.mock('../../../i18n', () => ({ t: (k: string) => k, useLanguage: vi.fn() }));
vi.mock('../McpServerSection', () => ({ McpServerSection: () => null }));
vi.mock('../SkillLibraryEditor', () => ({ SkillLibraryEditor: () => null }));
vi.mock('../ModelManagement', () => ({ ModelManagement: () => null }));
vi.mock('../ExternalServicesTab', () => ({ ExternalServicesTab: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Tabs: ({ children }: any) => children,
  TabPane: ({ itemKey, children }: any) => (itemKey === 'tools' ? children : null),
  Table: ({ dataSource, columns }: any) =>
    dataSource.length
      ? columns.find((c: any) => c.key === 'actions').render(null, dataSource[0])
      : null,
  Modal: ({ visible, children }: any) => (visible ? children : null),
  Typography: { Text: ({ children }: any) => <span>{children}</span> },
  TextArea: 'textarea',
  Switch: () => null,
  Tag: 'span',
  Toast: { warning: vi.fn(), success: vi.fn() },
  Button: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
  Input: () => <input />,
  Select: ({ multiple, value, optionList, onChange }: any) =>
    multiple ? null : (
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {optionList.map((o: any) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    ),
}));

it('web_search 仅显式选择 Parallel 时免密钥，保存重开不启用工具', async () => {
  const el = document.createElement('div');
  const root = createRoot(el);
  const click = (label: string) =>
    act(async () => {
      Array.from(el.querySelectorAll('button'))
        .find((b) => b.textContent === label)!
        .click();
    });
  try {
    await act(async () => root.render(<AgentConfigManagement />));
    await click('配置');
    const select = el.querySelector('select')!;
    expect(select.value).toBe('keenable');
    const choose = (value: string) =>
      act(async () => {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
    for (const provider of ['keenable', 'tavily', 'tinyfish']) {
      await choose(provider);
      expect(el.querySelector('input')).not.toBeNull();
      await click('保存');
      expect(api.saveConfig).not.toHaveBeenCalled();
    }
    expect(Array.from(select.options, (o) => o.value)).toContain('parallel');
    await choose('parallel');
    expect(el.querySelector('input')).toBeNull();
    await click('保存');
    const [config, apply] = api.saveConfig.mock.calls[0];
    expect(apply).toBe(true);
    expect(config.configKey).toBe('tool:web_search');
    expect(JSON.parse(config.configData)).toEqual({ provider: 'parallel' });
    api.listConfigs.mockResolvedValue([config]);
    await act(async () => root.render(<AgentConfigManagement key="reload" />));
    await click('配置✓');
    expect(el.querySelector('select')!.value).toBe('parallel');
    api.listConfigs.mockResolvedValue([{ ...config, configData: '{"apiKey":"legacy"}' }]);
    await act(async () => root.render(<AgentConfigManagement key="legacy" />));
    await click('配置✓');
    expect(el.querySelector('select')!.value).toBe('tavily');
    expect(api.setToolDefinitionEnabled).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
  }
});
