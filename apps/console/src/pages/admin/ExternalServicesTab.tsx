/**
 * ExternalServicesTab —— Agent 配置中心「对外服务」页签（2026-12-12 MCP 工具暴露提案）。
 *
 * 已发布工作流自动成为 MCP 工具（/mcp/invoke）。本页签提供：
 * 端点信息 + 各客户端接入配置片段复制、实例 key 鉴权状态横幅（本地信任模式警示）、
 * 已暴露工具清单（= 上架工作流，发布/下架入口在工作流管理 → API 文档）。
 * 视觉稿：prototype/mcp-tools.html。
 */
import { useEffect, useMemo, useState } from 'react';

import { Modal } from '@douyinfe/semi-ui';

import { getAbsoluteApiUrl } from '../../utils/apiConfig';
import { workflowApi, type GaiaApiMeta } from '../../services/workflow-api';
import { useLanguage, t } from '../../i18n';

const ACCENT = 'var(--g-accent)';
const LINE = 'var(--g-line)';
const SUB = 'var(--g-text-sub)';
const MUTED = 'var(--g-text-muted)';

type SnippetKind = 'claude' | 'cursor' | 'generic';

const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 12,
  background: 'var(--g-bg)',
  padding: '16px 18px',
  marginBottom: 14,
};

const ghostBtnStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  background: 'var(--g-bg)',
  color: 'var(--g-text)',
  padding: '6px 12px',
  borderRadius: 8,
  fontSize: 12.5,
  cursor: 'pointer',
};

export const ExternalServicesTab: React.FC = () => {
  useLanguage();
  const [endpoint, setEndpoint] = useState('/mcp/invoke');
  const [authConfigured, setAuthConfigured] = useState(true);
  const [apis, setApis] = useState<GaiaApiMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [snippet, setSnippet] = useState<SnippetKind | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const [info, list] = await Promise.all([workflowApi.getMcpInfo(), workflowApi.listApis()]);
        if (cancelled) {
          return;
        }
        setEndpoint(info.endpoint || '/mcp/invoke');
        setAuthConfigured(!!info.authConfigured);
        setApis(Array.isArray(list) ? list : []);
      } catch {
        if (!cancelled) {
          setApis([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const absoluteUrl = useMemo(() => getAbsoluteApiUrl(endpoint), [endpoint]);

  const copyText = (text: string) => {
    void (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).catch(
      () => undefined
    );
  };

  const snippetBody = useMemo(() => {
    const cfg = {
      url: absoluteUrl,
      headers: { 'X-API-Key': '<GAIA_API_KEY>' },
    };
    return JSON.stringify({ mcpServers: { 'gaia-tools': cfg } }, null, 2);
  }, [absoluteUrl]);

  const snippetTitle: Record<SnippetKind, string> = {
    claude: t('external.claudeTitle'),
    cursor: t('external.cursorTitle'),
    generic: t('external.genericTitle'),
  };

  return (
    <div>
      {/* 鉴权状态横幅 */}
      {authConfigured ? (
        <div
          style={{
            background: 'var(--g-success-soft)',
            color: 'var(--g-success)',
            borderRadius: 10,
            padding: '10px 12px',
            fontSize: 12.5,
            lineHeight: 1.6,
            marginBottom: 14,
          }}
        >
          ✓ {t('external.authOk')}
        </div>
      ) : (
        <div
          style={{
            background: 'var(--g-warn-soft)',
            color: 'var(--g-warn)',
            borderRadius: 10,
            padding: '10px 12px',
            fontSize: 12.5,
            lineHeight: 1.6,
            marginBottom: 14,
          }}
        >
          ⚠ {t('external.authWarn')}
        </div>
      )}

      {/* 端点信息卡 */}
      <div style={cardStyle}>
        <div style={{ fontSize: 14, fontWeight: 650, marginBottom: 4 }}>
          {t('external.endpointTitle')}
        </div>
        <div style={{ color: MUTED, fontSize: 12.5, marginBottom: 12, lineHeight: 1.6 }}>
          {t('external.endpointDesc')}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div
            style={{
              flex: 1,
              minWidth: 280,
              border: `1px solid ${LINE}`,
              borderRadius: 9,
              background: 'var(--g-bg-sunken)',
              padding: '8px 12px',
              fontSize: 12.5,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              color: 'var(--g-text-body)',
              wordBreak: 'break-all',
            }}
          >
            {absoluteUrl}
          </div>
          <button type="button" style={ghostBtnStyle} onClick={() => copyText(absoluteUrl)}>
            {t('external.copyUrl')}
          </button>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {(['claude', 'cursor', 'generic'] as SnippetKind[]).map((k) => (
            <button key={k} type="button" style={ghostBtnStyle} onClick={() => setSnippet(k)}>
              {t(`external.snippet.${k}`)}
            </button>
          ))}
        </div>
      </div>

      {/* 已暴露工具清单 */}
      <div style={{ ...cardStyle, paddingBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 650, marginBottom: 4 }}>
          {t('external.listTitle')}
        </div>
        <div style={{ color: MUTED, fontSize: 12.5, marginBottom: 12, lineHeight: 1.6 }}>
          {t('external.listDesc')}
        </div>
        {loading ? (
          <div style={{ color: MUTED, fontSize: 13, padding: '20px 0' }}>
            {t('external.loading')}
          </div>
        ) : apis.length === 0 ? (
          <div style={{ color: MUTED, fontSize: 13, padding: '20px 0' }}>{t('external.empty')}</div>
        ) : (
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 12, overflow: 'hidden' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(150px,1.3fr) minmax(140px,1.1fr) 110px 130px',
                gap: 8,
                padding: '9px 16px',
                background: 'var(--g-bg-sunken)',
                color: MUTED,
                fontSize: 12,
                borderBottom: `1px solid ${LINE}`,
              }}
            >
              <span>{t('external.col.workflow')}</span>
              <span>{t('external.col.toolName')}</span>
              <span>{t('external.col.key')}</span>
              <span>{t('external.col.version')}</span>
            </div>
            {apis.map((a) => (
              <div
                key={a.workflowCode}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(150px,1.3fr) minmax(140px,1.1fr) 110px 130px',
                  gap: 8,
                  padding: '12px 16px',
                  borderBottom: '1px solid var(--g-line-soft)',
                  alignItems: 'center',
                  fontSize: 13,
                }}
              >
                <span
                  style={{
                    fontWeight: 600,
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {a.apiName || a.workflowCode}
                </span>
                <span
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 11.5,
                    color: SUB,
                  }}
                >
                  {a.workflowCode}
                </span>
                <span
                  style={{
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 11.5,
                    color: MUTED,
                  }}
                >
                  {a.apiKeyMasked || '—'}
                </span>
                <span style={{ color: SUB, fontSize: 12 }}>{a.versionNumber || '—'}</span>
              </div>
            ))}
          </div>
        )}
        <div style={{ color: MUTED, fontSize: 12.5, margin: '10px 2px 8px', lineHeight: 1.6 }}>
          {t('external.listFootnote')}
        </div>
      </div>

      {/* 配置片段弹窗 */}
      <Modal
        motion={false}
        title={snippet ? snippetTitle[snippet] : ''}
        visible={snippet !== null}
        onCancel={() => setSnippet(null)}
        footer={[
          <button
            key="copy"
            type="button"
            style={{
              border: 'none',
              background: ACCENT,
              color: 'var(--g-accent-fg)',
              padding: '6px 14px',
              borderRadius: 8,
              fontSize: 12.5,
              cursor: 'pointer',
            }}
            onClick={() => copyText(snippetBody)}
          >
            {t('external.copySnippet')}
          </button>,
        ]}
        width={620}
      >
        <pre
          style={{
            background: 'var(--g-bg-sunken)',
            border: `1px solid ${LINE}`,
            borderRadius: 10,
            padding: '12px 14px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 12,
            lineHeight: 1.7,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            margin: 0,
          }}
        >
          {snippetBody}
        </pre>
        <div style={{ color: MUTED, fontSize: 12, marginTop: 10, lineHeight: 1.6 }}>
          {t('external.snippetNote')}
        </div>
      </Modal>
    </div>
  );
};

export default ExternalServicesTab;
