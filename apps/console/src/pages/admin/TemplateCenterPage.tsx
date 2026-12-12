/**
 * TemplateCenterPage —— 模板中心（2026-12-12 模板中心提案）。
 *
 * 内置模板（只读资源目录）+ 用户/导入模板（DB）合并展示；分类筛选 + 搜索 + 卡片网格。
 * 使用模板 → 创建工作流（内置 templateCode=builtin:<code> / 用户模板传原编码）→ 跳编辑器；
 * 导入 = 拉取 → 校验链 → 凭证扫描（命中阻断）→ 存为 imported 模板；
 * 导出 = 后端剥离凭证后下载。视觉稿：prototype/template-gallery.html。
 */
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Dropdown, Toast } from '@douyinfe/semi-ui';

import {
  workflowApi,
  type BuiltinTemplate,
  type GaiaWorkflowTemplate,
  type TemplateImportResult,
} from '../../services/workflow-api';
import { useLanguage, t } from '../../i18n';
import { appConfirm } from '../../components/safe-modal';
import type { AdminOutletContext } from './AdminLayout';

/** 卡片视图模型：内置/用户两来源合并后的统一形状 */
interface TemplateCard {
  key: string;
  templateCode: string;
  templateName: string;
  templateDesc: string;
  category: string;
  source: 'builtin' | 'user' | 'imported';
  nodeCount: number;
  id?: number;
}

const ACCENT = 'var(--g-accent)';
const LINE = 'var(--g-line)';
const MUTED = 'var(--g-text-muted)';
const SUB = 'var(--g-text-sub)';

const cardGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
  gap: 14,
};

const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 14,
  background: 'var(--g-bg)',
  padding: '16px 16px 14px',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const ghostBtnStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  background: 'var(--g-bg)',
  color: 'var(--g-text)',
  padding: '5px 12px',
  borderRadius: 8,
  fontSize: 12.5,
  cursor: 'pointer',
};

const primaryBtnStyle: React.CSSProperties = {
  border: 'none',
  background: ACCENT,
  color: 'var(--g-accent-fg)',
  padding: '7px 16px',
  borderRadius: 9,
  fontSize: 13,
  cursor: 'pointer',
};

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'var(--g-overlay)',
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'center',
  padding: '7vh 16px 16px',
  zIndex: 100,
};

const modalStyle: React.CSSProperties = {
  width: 620,
  maxWidth: '100%',
  maxHeight: '86vh',
  overflowY: 'auto',
  background: 'var(--g-bg-raised)',
  borderRadius: 14,
  boxShadow: 'var(--g-panel-shadow)',
  border: `1px solid ${LINE}`,
};

const fieldLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12.5,
  color: SUB,
  marginBottom: 6,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  border: `1px solid ${LINE}`,
  borderRadius: 9,
  padding: '8px 10px',
  fontSize: 13,
  background: 'var(--g-bg)',
  color: 'var(--g-text)',
  outline: 'none',
};

const warnBoxStyle: React.CSSProperties = {
  background: 'var(--g-warn-soft)',
  color: 'var(--g-warn)',
  borderRadius: 10,
  padding: '9px 12px',
  fontSize: 12.5,
  lineHeight: 1.6,
  marginBottom: 14,
};

const CODE_GENERATE_SUFFIX = Math.floor(Math.random() * 900 + 100);

export const TemplateCenterPage = () => {
  useLanguage();
  const navigate = useNavigate();
  const { setHeaderAction } = useOutletContext<AdminOutletContext>();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [cards, setCards] = useState<TemplateCard[]>([]);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');

  // 使用模板弹窗（内嵌内容预览：节点链 + 凭证提示）
  const [useTarget, setUseTarget] = useState<TemplateCard | null>(null);
  const [useName, setUseName] = useState('');
  const [useCode, setUseCode] = useState('');
  const [useError, setUseError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [previewNodes, setPreviewNodes] = useState<
    Array<{ type: string; title: string; credentialWarn: boolean }>
  >([]);
  const [previewLoading, setPreviewLoading] = useState(false);

  // 导入弹窗
  const [showImport, setShowImport] = useState(false);
  const [importMode, setImportMode] = useState<'url' | 'json'>('url');
  const [importUrl, setImportUrl] = useState('');
  const [importJson, setImportJson] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 新建空白模板弹窗（归一：原模板管理页的「从零创作」能力）
  const [showBlank, setShowBlank] = useState(false);
  const [blankName, setBlankName] = useState('');
  const [blankCategory, setBlankCategory] = useState('');
  const [blankCode, setBlankCode] = useState('');
  const [blankError, setBlankError] = useState<string | null>(null);
  const [blankSaving, setBlankSaving] = useState(false);

  useEffect(() => {
    setHeaderAction({
      label: t('templateCenter.import'),
      onClick: () => setShowImport(true),
    });
    return () => setHeaderAction(null);
  }, [setHeaderAction]);

  const load = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [builtin, user] = await Promise.all([
        workflowApi.listBuiltinTemplates(),
        workflowApi.listTemplates(),
      ]);
      const fromBuiltin: TemplateCard[] = builtin.map((b: BuiltinTemplate) => ({
        key: `builtin:${b.templateCode}`,
        templateCode: b.templateCode,
        templateName: b.templateName,
        templateDesc: b.templateDesc || '',
        category: b.category || '',
        source: 'builtin',
        nodeCount: b.nodeCount || 0,
      }));
      const fromUser: TemplateCard[] = (user || []).map((u: GaiaWorkflowTemplate) => ({
        key: `user:${u.id}`,
        templateCode: u.templateCode,
        templateName: u.templateName,
        templateDesc: u.templateDesc || '',
        category: u.category || '',
        source: (u.source as TemplateCard['source']) || 'user',
        nodeCount: countNodes(u.templateData),
        id: u.id,
      }));
      setCards([...fromBuiltin, ...fromUser]);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // 首次加载一次即可；load 依赖 cards 会造成循环刷新
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    cards.forEach((c) => {
      if (c.category) {
        set.add(c.category);
      }
    });
    return ['all', ...Array.from(set)];
  }, [cards]);

  const visible = useMemo(
    () =>
      cards.filter(
        (c) =>
          (category === 'all' || c.category === category) &&
          (!search ||
            (c.templateName + c.templateDesc).toLowerCase().includes(search.toLowerCase()))
      ),
    [cards, category, search]
  );

  const openUse = (card: TemplateCard) => {
    setUseTarget(card);
    setUseName(`${card.templateName} ${CODE_GENERATE_SUFFIX}`);
    setUseCode(suggestCode(card.templateCode));
    setUseError(null);
    setPreviewNodes([]);
    // 内容预览：拉模板 DSL 解析节点链（builtin 走资源端点，用户模板走详情）
    void (async () => {
      setPreviewLoading(true);
      try {
        const detail =
          card.source === 'builtin'
            ? await workflowApi.getBuiltinTemplate(card.templateCode)
            : await workflowApi.getTemplateById(card.id!);
        const dataStr =
          typeof detail.templateData === 'string'
            ? detail.templateData
            : JSON.stringify(detail.templateData ?? {});
        const parsed = JSON.parse(dataStr) as {
          nodes?: Array<{
            id: string;
            type: string;
            data?: {
              title?: string;
              inputsValues?: Record<string, { type?: string; content?: unknown }>;
            };
          }>;
        };
        const nodes = (parsed.nodes ?? []).map((n) => ({
          type: n.type,
          title: n.data?.title || n.type,
          credentialWarn:
            n.type === 'llm' &&
            (() => {
              const iv = n.data?.inputsValues ?? {};
              const v = iv.apiKey;
              const content =
                v && typeof v === 'object' ? String(v.content ?? '') : v != null ? String(v) : '';
              return !content.trim();
            })(),
        }));
        setPreviewNodes(nodes);
      } catch {
        setPreviewNodes([]); // 预览失败不阻塞使用
      } finally {
        setPreviewLoading(false);
      }
    })();
  };

  const doUse = async () => {
    if (!useTarget) {
      return;
    }
    const code = useCode.trim();
    if (!useName.trim() || !code) {
      setUseError(t('templateCenter.nameCodeRequired'));
      return;
    }
    setCreating(true);
    setUseError(null);
    try {
      const templateCode =
        useTarget.source === 'builtin'
          ? `builtin:${useTarget.templateCode}`
          : useTarget.templateCode;
      const ok = await workflowApi.createWorkflow({
        workflowCode: code,
        workflowName: useName.trim(),
        templateCode,
      });
      if (ok === false) {
        setUseError(t('templateCenter.createFailed'));
        return;
      }
      Toast.success(t('templateCenter.createdToast'));
      setUseTarget(null);
      navigate(`/editor/${code}`);
    } catch (e) {
      setUseError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  };

  const doImport = async () => {
    setImportError(null);
    setImporting(true);
    try {
      const payload =
        importMode === 'url'
          ? ({ source: 'url', url: importUrl.trim() } as const)
          : ({ source: 'json', json: importJson } as const);
      const result = (await workflowApi.importTemplate(payload)) as TemplateImportResult;
      if (result && (result.success || result.templateId)) {
        Toast.success(t('templateCenter.importedToast'));
        setShowImport(false);
        setImportUrl('');
        setImportJson('');
        await load();
        return;
      }
      if (result?.error === 'CREDENTIAL_HIT') {
        const paths = (result.findings || []).map((f) => `${f.nodeId} · ${f.fieldPath}`).join('；');
        setImportError(`${t('templateCenter.errCredentialHit')}${paths ? `：${paths}` : ''}`);
        return;
      }
      setImportError(result?.detail || result?.error || t('templateCenter.importFailed'));
    } catch (e) {
      setImportError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const doDelete = (card: TemplateCard) => {
    if (!card.id) {
      return;
    }
    appConfirm({
      title: t('templateCenter.deleteTitle'),
      content: t('templateCenter.deleteContent').replace('{{name}}', card.templateName),
      onOk: async () => {
        await workflowApi.deleteTemplate(card.id!);
        Toast.success(t('templateCenter.deletedToast'));
        await load();
      },
    });
  };

  // 编辑信息弹窗（2026-12-12 归一第一步：管理中心能力并入模板中心；编码不可改——它是引用身份）
  const [editInfoTarget, setEditInfoTarget] = useState<TemplateCard | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const openEditInfo = (card: TemplateCard) => {
    setEditInfoTarget(card);
    setEditName(card.templateName);
    setEditDesc(card.templateDesc);
    setEditCategory(card.category);
    setEditError(null);
  };

  const doSaveEditInfo = async () => {
    if (!editInfoTarget?.id) {
      return;
    }
    if (!editName.trim()) {
      setEditError(t('templateCenter.nameCodeRequired'));
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      await workflowApi.updateTemplate({
        id: editInfoTarget.id,
        templateCode: editInfoTarget.templateCode,
        templateName: editName.trim(),
        templateDesc: editDesc.trim(),
        category: editCategory.trim(),
      });
      Toast.success(t('templateCenter.savedToast'));
      setEditInfoTarget(null);
      await load();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : String(e));
    } finally {
      setEditSaving(false);
    }
  };

  const doCreateBlank = async () => {
    if (!blankName.trim() || !blankCode.trim()) {
      setBlankError(t('templateCenter.nameCodeRequired'));
      return;
    }
    setBlankSaving(true);
    setBlankError(null);
    try {
      const ok = await workflowApi.createTemplate({
        templateCode: blankCode.trim(),
        templateName: blankName.trim(),
        templateDesc: '',
        category: blankCategory.trim(),
        templateData: JSON.stringify(
          {
            nodes: [
              {
                id: 'start_0',
                type: 'start',
                meta: { position: { x: 180, y: 200 } },
                data: { title: 'Start', outputs: { type: 'object', properties: {} } },
              },
              {
                id: 'end_0',
                type: 'end',
                meta: { position: { x: 460, y: 200 } },
                data: {
                  title: 'End',
                  inputsValues: {},
                  inputs: { type: 'object', properties: {} },
                },
              },
            ],
            edges: [{ sourceNodeID: 'start_0', targetNodeID: 'end_0' }],
          },
          null,
          2
        ),
      });
      if (ok === false) {
        setBlankError(t('templateCenter.createFailed'));
        return;
      }
      Toast.success(t('templateCenter.createdBlankToast'));
      setShowBlank(false);
      navigate(`/template-editor/${blankCode.trim()}`);
    } catch (e) {
      setBlankError(e instanceof Error ? e.message : String(e));
    } finally {
      setBlankSaving(false);
    }
  };

  return (
    <div>
      {/* 分类 + 搜索 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 16,
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            border: `1px solid ${LINE}`,
            borderRadius: 9,
            overflow: 'hidden',
          }}
        >
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              style={{
                border: 'none',
                background: category === c ? 'var(--g-accent-soft)' : 'transparent',
                color: category === c ? 'var(--g-text)' : SUB,
                fontWeight: category === c ? 600 : 400,
                padding: '5px 12px',
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              {c === 'all' ? t('templateCenter.catAll') : c}
            </button>
          ))}
        </div>
        <div
          style={{
            marginLeft: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <button
            type="button"
            style={ghostBtnStyle}
            onClick={() => {
              setShowBlank(true);
              setBlankName('');
              setBlankCategory('');
              setBlankCode(`tpl-${Date.now().toString(36)}`);
              setBlankError(null);
            }}
          >
            {t('templateCenter.newBlank')}
          </button>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('templateCenter.searchPlaceholder')}
            style={{ ...inputStyle, width: 220 }}
          />
        </div>
      </div>

      {loading && (
        <div style={{ color: MUTED, fontSize: 13, padding: '32px 0' }}>
          {t('templateCenter.loading')}
        </div>
      )}
      {!loading && loadError && (
        <div style={{ color: 'var(--g-danger)', fontSize: 13, padding: '32px 0' }}>
          {t('templateCenter.loadFailed')}
        </div>
      )}
      {!loading && !loadError && visible.length === 0 && (
        <div
          style={{
            border: `1px dashed ${LINE}`,
            borderRadius: 14,
            padding: '56px 24px',
            textAlign: 'center',
            color: MUTED,
          }}
        >
          <div
            style={{
              fontSize: 15,
              fontWeight: 600,
              color: 'var(--g-text)',
              marginBottom: 8,
            }}
          >
            {t('templateCenter.emptyTitle')}
          </div>
          <div
            style={{
              fontSize: 12.5,
              color: 'var(--g-text-faint)',
              lineHeight: 1.7,
              maxWidth: 420,
              margin: '0 auto',
            }}
          >
            {t('templateCenter.emptyHint')}
          </div>
        </div>
      )}

      <div style={cardGridStyle}>
        {visible.map((c) => (
          <div
            key={c.key}
            style={cardStyle}
            onClick={() => openUse(c)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') openUse(c);
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: 'var(--g-accent-soft)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                📄
              </span>
              <span
                style={{
                  fontWeight: 650,
                  fontSize: 14,
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {c.templateName}
              </span>
              <span
                style={{
                  fontSize: 11,
                  padding: '1px 8px',
                  borderRadius: 999,
                  background:
                    c.source === 'builtin' ? 'var(--g-success-soft)' : 'var(--g-bg-sunken)',
                  color: c.source === 'builtin' ? 'var(--g-success)' : MUTED,
                  border: c.source === 'builtin' ? 'none' : `1px solid var(--g-line-soft)`,
                  flexShrink: 0,
                }}
              >
                {sourceLabel(c.source)}
              </span>
            </div>
            <div
              style={{
                color: SUB,
                fontSize: 12.5,
                lineHeight: 1.65,
                minHeight: 42,
              }}
            >
              {c.templateDesc || '—'}
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                marginTop: 4,
              }}
            >
              <span
                style={{
                  color: 'var(--g-text-faint)',
                  fontSize: 11.5,
                  flex: 1,
                  minWidth: 0,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {[c.category, t('templateCenter.nodeCount').replace('{{n}}', String(c.nodeCount))]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {c.source !== 'builtin' && (
                <span
                  style={{ display: 'inline-flex', flexShrink: 0 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Dropdown
                    trigger="click"
                    position="bottomRight"
                    render={
                      <Dropdown.Menu>
                        <Dropdown.Item
                          onClick={() =>
                            window.open(workflowApi.exportTemplateUrl(c.id!, false), '_blank')
                          }
                        >
                          {t('templateCenter.export')}
                        </Dropdown.Item>
                        <Dropdown.Item
                          onClick={() => navigate(`/template-editor/${c.templateCode}`)}
                        >
                          {t('templateCenter.editContent')}
                        </Dropdown.Item>
                        <Dropdown.Item onClick={() => openEditInfo(c)}>
                          {t('templateCenter.editInfo')}
                        </Dropdown.Item>
                        <Dropdown.Divider />
                        <Dropdown.Item type="danger" onClick={() => doDelete(c)}>
                          {t('templateCenter.delete')}
                        </Dropdown.Item>
                      </Dropdown.Menu>
                    }
                  >
                    <button
                      type="button"
                      className="icon-btn"
                      title={t('templateCenter.moreActions')}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 7,
                        border: `1px solid ${LINE}`,
                        background: 'var(--g-bg)',
                        color: SUB,
                        cursor: 'pointer',
                        fontSize: 14,
                        lineHeight: 1,
                      }}
                    >
                      ⋯
                    </button>
                  </Dropdown>
                </span>
              )}
              <button
                type="button"
                style={{
                  ...primaryBtnStyle,
                  padding: '4px 12px',
                  fontSize: 12.5,
                  flexShrink: 0,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  openUse(c);
                }}
              >
                {t('templateCenter.use')}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* 使用模板弹窗 */}
      {useTarget && (
        <div
          style={overlayStyle}
          onClick={(e) => {
            if (e.target === e.currentTarget) setUseTarget(null);
          }}
        >
          <div style={modalStyle}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '16px 20px 0',
                fontSize: 15,
                fontWeight: 600,
              }}
            >
              {t('templateCenter.useTitle')}
              <button
                type="button"
                className="icon-btn"
                style={{
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                }}
                onClick={() => setUseTarget(null)}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: '14px 20px 6px' }}>
              <div
                style={{
                  border: `1px solid ${LINE}`,
                  borderRadius: 12,
                  background: 'var(--g-bg-sunken)',
                  padding: '12px 14px',
                  marginBottom: 14,
                }}
              >
                <div style={{ fontWeight: 650, fontSize: 13.5 }}>{useTarget.templateName}</div>
                <div
                  style={{
                    color: SUB,
                    fontSize: 12.5,
                    marginTop: 5,
                    lineHeight: 1.6,
                  }}
                >
                  {useTarget.templateDesc || '—'}
                </div>
                {previewLoading ? (
                  <div style={{ color: 'var(--g-text-faint)', fontSize: 12, marginTop: 10 }}>
                    {t('templateCenter.previewLoading')}
                  </div>
                ) : (
                  previewNodes.length > 0 && (
                    <div
                      style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}
                    >
                      {previewNodes.map((n, i) => (
                        <div
                          key={`${n.type}-${i}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 12.5,
                            background: 'var(--g-bg)',
                            border: '1px solid var(--g-line-soft)',
                            borderRadius: 8,
                            padding: '6px 10px',
                          }}
                        >
                          <span
                            style={{
                              fontSize: 11,
                              padding: '1px 7px',
                              borderRadius: 6,
                              flexShrink: 0,
                              background: 'var(--g-accent-soft)',
                              color: SUB,
                            }}
                          >
                            {n.type}
                          </span>
                          <span
                            style={{
                              color: 'var(--g-text-body)',
                              minWidth: 0,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {n.title}
                          </span>
                          {n.credentialWarn && (
                            <span
                              style={{
                                marginLeft: 'auto',
                                color: 'var(--g-warn)',
                                fontSize: 11.5,
                                flexShrink: 0,
                              }}
                            >
                              ⚠ {t('templateCenter.previewCredentialWarn')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
              <div style={warnBoxStyle}>⚠ {t('templateCenter.useWarn')}</div>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.newName')}</label>
                <input
                  style={inputStyle}
                  value={useName}
                  onChange={(e) => setUseName(e.target.value)}
                />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.newCode')}</label>
                <input
                  style={{
                    ...inputStyle,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 12,
                  }}
                  value={useCode}
                  onChange={(e) => setUseCode(e.target.value)}
                />
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--g-text-faint)',
                    marginTop: 5,
                  }}
                >
                  {t('templateCenter.createHelp')}
                </div>
              </div>
              {useError && (
                <div
                  style={{
                    color: 'var(--g-danger)',
                    fontSize: 12.5,
                    marginBottom: 10,
                  }}
                >
                  {useError}
                </div>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 10,
                padding: '14px 20px 18px',
              }}
            >
              <button type="button" style={ghostBtnStyle} onClick={() => setUseTarget(null)}>
                {t('templateCenter.cancel')}
              </button>
              {useTarget.source !== 'builtin' && (
                <button
                  type="button"
                  style={ghostBtnStyle}
                  onClick={() => {
                    const target = useTarget;
                    setUseTarget(null);
                    navigate(`/template-editor/${target.templateCode}`);
                  }}
                >
                  {t('templateCenter.editContent')}
                </button>
              )}
              <button
                type="button"
                style={primaryBtnStyle}
                disabled={creating}
                onClick={() => void doUse()}
              >
                {creating ? t('templateCenter.creating') : t('templateCenter.createAndOpen')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 导入弹窗 */}
      {showImport && (
        <div
          style={overlayStyle}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowImport(false);
          }}
        >
          <div style={modalStyle}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '16px 20px 0',
                fontSize: 15,
                fontWeight: 600,
              }}
            >
              {t('templateCenter.importTitle')}
              <button
                type="button"
                style={{
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                }}
                onClick={() => setShowImport(false)}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: '14px 20px 6px' }}>
              <div
                style={{
                  display: 'inline-flex',
                  border: `1px solid ${LINE}`,
                  borderRadius: 9,
                  overflow: 'hidden',
                  marginBottom: 14,
                }}
              >
                {(['url', 'json'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setImportMode(m);
                      setImportError(null);
                    }}
                    style={{
                      border: 'none',
                      background: importMode === m ? 'var(--g-accent-soft)' : 'transparent',
                      color: importMode === m ? 'var(--g-text)' : SUB,
                      fontWeight: importMode === m ? 600 : 400,
                      padding: '6px 14px',
                      fontSize: 12.5,
                      cursor: 'pointer',
                    }}
                  >
                    {m === 'url' ? t('templateCenter.fromUrl') : t('templateCenter.fromJson')}
                  </button>
                ))}
              </div>
              {importMode === 'url' ? (
                <div style={{ marginBottom: 14 }}>
                  <label style={fieldLabelStyle}>{t('templateCenter.templateUrl')}</label>
                  <input
                    style={{
                      ...inputStyle,
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      fontSize: 12,
                    }}
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                    placeholder="https://raw.githubusercontent.com/…/gaia-template.json"
                  />
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--g-text-faint)',
                      marginTop: 5,
                    }}
                  >
                    {t('templateCenter.urlHelp')}
                  </div>
                </div>
              ) : (
                <div style={{ marginBottom: 14 }}>
                  <label style={fieldLabelStyle}>{t('templateCenter.templateJson')}</label>
                  <textarea
                    style={{
                      ...inputStyle,
                      minHeight: 120,
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                      fontSize: 12,
                    }}
                    value={importJson}
                    onChange={(e) => setImportJson(e.target.value)}
                  />
                  <div style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      style={ghostBtnStyle}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {t('templateCenter.chooseFile')}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setImportJson(await file.text());
                        }
                        e.target.value = '';
                      }}
                    />
                  </div>
                </div>
              )}
              <div style={warnBoxStyle}>⚠ {t('templateCenter.importWarn')}</div>
              {importError && (
                <div
                  style={{
                    color: 'var(--g-danger)',
                    fontSize: 12.5,
                    marginBottom: 10,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {importError}
                </div>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 10,
                padding: '14px 20px 18px',
              }}
            >
              <button type="button" style={ghostBtnStyle} onClick={() => setShowImport(false)}>
                {t('templateCenter.cancel')}
              </button>
              <button
                type="button"
                style={primaryBtnStyle}
                disabled={importing}
                onClick={() => void doImport()}
              >
                {importing ? t('templateCenter.importing') : t('templateCenter.importDo')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 编辑信息弹窗（归一：原模板管理页的元数据编辑能力） */}
      {editInfoTarget && (
        <div
          style={overlayStyle}
          onClick={(e) => {
            if (e.target === e.currentTarget && !editSaving) setEditInfoTarget(null);
          }}
        >
          <div style={modalStyle}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '16px 20px 0',
                fontSize: 15,
                fontWeight: 600,
              }}
            >
              {t('templateCenter.editInfoTitle')}
              <button
                type="button"
                style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}
                onClick={() => setEditInfoTarget(null)}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: '14px 20px 6px' }}>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.editTemplateName')}</label>
                <input
                  style={inputStyle}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.editTemplateDesc')}</label>
                <textarea
                  style={{ ...inputStyle, minHeight: 70 }}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.categoryLabel')}</label>
                <input
                  style={inputStyle}
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  placeholder={t('templateCenter.categoryPlaceholder')}
                />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.editTemplateCode')}</label>
                <input
                  style={{
                    ...inputStyle,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 12,
                  }}
                  value={editInfoTarget.templateCode}
                  disabled
                />
                <div style={{ fontSize: 11.5, color: 'var(--g-text-faint)', marginTop: 5 }}>
                  {t('templateCenter.editCodeHelp')}
                </div>
              </div>
              {editError && (
                <div style={{ color: 'var(--g-danger)', fontSize: 12.5, marginBottom: 10 }}>
                  {editError}
                </div>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 10,
                padding: '14px 20px 18px',
              }}
            >
              <button type="button" style={ghostBtnStyle} onClick={() => setEditInfoTarget(null)}>
                {t('templateCenter.cancel')}
              </button>
              <button
                type="button"
                style={{ ...primaryBtnStyle, opacity: editSaving ? 0.6 : 1 }}
                disabled={editSaving}
                onClick={() => void doSaveEditInfo()}
              >
                {editSaving ? t('templateCenter.saving') : t('templateCenter.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新建空白模板弹窗（归一：原模板管理页能力） */}
      {showBlank && (
        <div
          style={overlayStyle}
          onClick={(e) => {
            if (e.target === e.currentTarget && !blankSaving) setShowBlank(false);
          }}
        >
          <div style={modalStyle}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '16px 20px 0',
                fontSize: 15,
                fontWeight: 600,
              }}
            >
              {t('templateCenter.newBlankTitle')}
              <button
                type="button"
                style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}
                onClick={() => setShowBlank(false)}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: '14px 20px 6px' }}>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.editTemplateName')}</label>
                <input
                  style={inputStyle}
                  value={blankName}
                  onChange={(e) => setBlankName(e.target.value)}
                  placeholder={t('templateCenter.newBlankNamePlaceholder')}
                />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.editTemplateCode')}</label>
                <input
                  style={{
                    ...inputStyle,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 12,
                  }}
                  value={blankCode}
                  onChange={(e) => setBlankCode(e.target.value)}
                />
                <div style={{ fontSize: 11.5, color: 'var(--g-text-faint)', marginTop: 5 }}>
                  {t('templateCenter.createHelp')}
                </div>
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={fieldLabelStyle}>{t('templateCenter.categoryLabel')}</label>
                <input
                  style={inputStyle}
                  value={blankCategory}
                  onChange={(e) => setBlankCategory(e.target.value)}
                  placeholder={t('templateCenter.categoryPlaceholder')}
                />
              </div>
              <div style={warnBoxStyle}>⚠ {t('templateCenter.newBlankWarn')}</div>
              {blankError && (
                <div style={{ color: 'var(--g-danger)', fontSize: 12.5, marginBottom: 10 }}>
                  {blankError}
                </div>
              )}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 10,
                padding: '14px 20px 18px',
              }}
            >
              <button type="button" style={ghostBtnStyle} onClick={() => setShowBlank(false)}>
                {t('templateCenter.cancel')}
              </button>
              <button
                type="button"
                style={{ ...primaryBtnStyle, opacity: blankSaving ? 0.6 : 1 }}
                disabled={blankSaving}
                onClick={() => void doCreateBlank()}
              >
                {blankSaving ? t('templateCenter.saving') : t('templateCenter.newBlankDo')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function sourceLabel(source: TemplateCard['source']): string {
  if (source === 'builtin') {
    return t('templateCenter.sourceBuiltin');
  }
  if (source === 'imported') {
    return t('templateCenter.sourceImported');
  }
  return t('templateCenter.sourceMine');
}

/** 粗略统计模板 DSL 节点数（解析失败按 0，不阻塞列表） */
function countNodes(templateData?: string): number {
  if (!templateData) {
    return 0;
  }
  try {
    const parsed = JSON.parse(templateData) as { nodes?: unknown[] };
    return Array.isArray(parsed.nodes) ? parsed.nodes.length : 0;
  } catch {
    return 0;
  }
}

/** 由模板编码派生新工作流编码建议（保留可读性 + 随机后缀降低撞名率） */
function suggestCode(templateCode: string): string {
  const base = templateCode.replace(/[^a-zA-Z0-9_]/g, '-').slice(0, 40);
  return `wf-${base}`;
}

export default TemplateCenterPage;
