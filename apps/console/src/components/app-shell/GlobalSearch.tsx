/**
 * GlobalSearch —— ⌘/Ctrl + K 唤起的全局搜索面板（命令面板式）。
 *
 * 统一搜索三类对象：会话 / 工作流 / 模板。
 * 打开时并行拉取，任一失败不影响其余；键盘 ↑↓ 选择、Enter 打开、Esc 关闭。
 *
 * 键盘契约：焦点始终留在输入框（结果项不进 Tab 序列，Tab 被拦在面板内）；
 * 输入法选词期间的回车只确认候选词，不打开结果；↑↓ 移动时选中项自动滚入可见区；
 * 关闭后焦点回到打开前的元素。
 */
import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { IconSearch } from '@douyinfe/semi-icons';

import { workflowApi } from '../../services/workflow-api';
import { useLanguage, t } from '../../i18n';
import { CHAT } from '../../chat/theme';
import { agentApi } from '../../agent/api';
import { IconChatLine, IconManageSliders, IconWorkFolder } from './icons';

type SearchGroup = 'session' | 'workflow' | 'template';

interface SearchItem {
  group: SearchGroup;
  key: string;
  title: string;
  sub: string;
}

const GROUP_ORDER: SearchGroup[] = ['session', 'workflow', 'template'];
const GROUP_LABEL_KEY: Record<SearchGroup, string> = {
  session: 'shell.searchGroupSessions',
  workflow: 'shell.searchGroupWorkflows',
  template: 'shell.searchGroupTemplates',
};

const GROUP_ICON: Record<SearchGroup, React.ReactNode> = {
  session: <IconChatLine size={15} />,
  workflow: <IconWorkFolder size={15} />,
  template: <IconManageSliders size={15} />,
};

/** 没输入关键词时每组最多列几条：按组限额，会话再多也不会把工作流 / 模板挤没 */
const IDLE_LIMIT_PER_GROUP = 8;
/** 有关键词时每组最多渲染几条（防止超长列表拖慢输入） */
const QUERY_LIMIT_PER_GROUP = 50;

const optionId = (item: SearchItem): string => `gs-opt-${item.group}-${item.key}`;

export interface GlobalSearchProps {
  visible: boolean;
  onClose: () => void;
}

export const GlobalSearch: React.FC<GlobalSearchProps> = ({ visible, onClose }) => {
  useLanguage();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<SearchItem[]>([]);
  const [active, setActive] = useState(0);
  /** 审计 A36：三源全部失败 */
  const [loadFailed, setLoadFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  /** 拉取三源数据（打开与重试共用）；三源全挂 → loadFailed（审计 A36） */
  const runLoad = useCallback(() => {
    setLoading(true);
    Promise.allSettled([
      agentApi.listSessions(),
      workflowApi.listWorkflows(),
      workflowApi.listTemplates(),
    ])
      .then(([sessions, workflows, templates]) => {
        const next: SearchItem[] = [];
        if (sessions.status === 'fulfilled') {
          sessions.value.forEach((s) =>
            next.push({
              group: 'session',
              key: s.sessionKey,
              title: s.title || t('agent.unnamedSession'),
              sub: s.sessionKey,
            })
          );
        }
        if (workflows.status === 'fulfilled') {
          workflows.value.forEach((w) =>
            next.push({
              group: 'workflow',
              key: w.workflowCode,
              title: w.workflowName,
              sub: w.workflowCode,
            })
          );
        }
        if (templates.status === 'fulfilled') {
          templates.value.forEach((tp) =>
            next.push({
              group: 'template',
              key: tp.templateCode,
              title: tp.templateName,
              sub: tp.templateCode,
            })
          );
        }
        setItems(next);
        // 审计 A36：三源全挂时明确提示加载失败（不再伪装成「没有匹配的结果」）
        const failed = [sessions, workflows, templates].filter(
          (r) => r.status === 'rejected'
        ).length;
        setLoadFailed(failed === 3);
      })
      .finally(() => setLoading(false));
  }, []);

  // 每次打开都重新拉取一次，保证结果新鲜；关闭时清空输入
  useEffect(() => {
    if (!visible) return;
    setQuery('');
    setActive(0);
    setLoadFailed(false);
    runLoad();
  }, [visible, runLoad]);

  // 打开时聚焦输入框；关闭时把焦点还给打开前的元素（键盘用户不会被甩到页面开头）
  useEffect(() => {
    if (!visible) return;
    const opener = document.activeElement as HTMLElement | null;
    const timer = setTimeout(() => inputRef.current?.focus(), 30);
    return () => {
      clearTimeout(timer);
      if (opener?.isConnected) opener.focus();
    };
  }, [visible]);

  // Esc 挂在 document 上：焦点不在面板内（比如点了面板空白处）也能关
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const limit = q ? QUERY_LIMIT_PER_GROUP : IDLE_LIMIT_PER_GROUP;
    return GROUP_ORDER.map((group) => {
      const matched = items.filter(
        (it) =>
          it.group === group &&
          (!q || it.title.toLowerCase().includes(q) || it.sub.toLowerCase().includes(q))
      );
      return { group, items: matched.slice(0, limit), hidden: Math.max(0, matched.length - limit) };
    }).filter((g) => g.items.length > 0);
  }, [items, query]);

  const flat = useMemo(() => grouped.flatMap((g) => g.items), [grouped]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  // 键盘移动选中项时滚入可见区（鼠标悬停改选中不滚，否则列表会追着指针跑）
  const keyboardNavRef = useRef(false);
  useEffect(() => {
    if (!keyboardNavRef.current) return;
    keyboardNavRef.current = false;
    const item = flat[active];
    if (item) document.getElementById(optionId(item))?.scrollIntoView({ block: 'nearest' });
  }, [active, flat]);

  const open = (item: SearchItem) => {
    onClose();
    if (item.group === 'session') navigate(`/chat/${item.key}`);
    else if (item.group === 'workflow') navigate(`/editor/${item.key}`);
    else navigate(`/template-editor/${item.key}`);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // 输入法选词期间的按键属于输入法（回车 = 确认候选词）；Safari 的确认回车发生在
    // compositionend 之后，需 keyCode 229 兜底（与 ChatComposer 审计 A12 同一处理）
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setActive((v) => (flat.length ? (v + 1) % flat.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      keyboardNavRef.current = true;
      setActive((v) => (flat.length ? (v - 1 + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = flat[active];
      if (item) open(item);
    } else if (e.key === 'Tab') {
      // 焦点陷阱：Tab 只在面板内的停靠点（输入框、失败态的重试按钮）之间循环，不漏到背后的页面
      e.preventDefault();
      const stops = Array.from(
        e.currentTarget.querySelectorAll<HTMLElement>('input, button:not([tabindex="-1"])')
      );
      const next = stops[(stops.indexOf(document.activeElement as HTMLElement) + 1) % stops.length];
      (next ?? inputRef.current)?.focus();
    }
  };

  if (!visible) return null;

  let cursor = -1;
  const activeItem = flat[active];

  return (
    <div
      onMouseDown={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        background: CHAT.overlay,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-start',
        paddingTop: '12vh',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('shell.search')}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        style={{
          width: 580,
          maxWidth: '92vw',
          maxHeight: '64vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--g-bg-raised)',
          borderRadius: 14,
          boxShadow: CHAT.panelShadow,
          border: `1px solid ${CHAT.line}`,
          overflow: 'hidden',
        }}
      >
        {/* 搜索输入 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            padding: '12px 14px',
            borderBottom: `1px solid ${CHAT.lineSoft}`,
            flexShrink: 0,
          }}
        >
          <span style={{ display: 'flex', color: CHAT.textMuted, flexShrink: 0 }}>
            <IconSearch size="default" />
          </span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('shell.searchPlaceholder')}
            role="combobox"
            aria-expanded="true"
            aria-controls="gs-listbox"
            aria-activedescendant={activeItem ? optionId(activeItem) : undefined}
            aria-label={t('shell.searchPlaceholder')}
            style={{
              flex: 1,
              minWidth: 0,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: 14,
              color: CHAT.text,
              fontFamily: 'inherit',
            }}
          />
          <kbd
            style={{
              fontSize: 10.5,
              color: CHAT.textFaint,
              border: `1px solid ${CHAT.line}`,
              borderRadius: 5,
              padding: '1px 5px',
              flexShrink: 0,
            }}
          >
            Esc
          </kbd>
        </div>

        {/* 结果 */}
        <div
          id="gs-listbox"
          role="listbox"
          aria-label={t('shell.search')}
          className="chat-scroll"
          style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 6 }}
        >
          {loading ? (
            <div
              style={{
                padding: '26px 8px',
                textAlign: 'center',
                fontSize: 12.5,
                color: CHAT.textFaint,
              }}
            >
              {t('Loading')}
            </div>
          ) : loadFailed ? (
            // 审计 A36：数据源全挂 → 明确失败态 + 重试
            <div
              style={{
                padding: '20px 8px',
                textAlign: 'center',
                fontSize: 12.5,
                color: CHAT.danger,
              }}
            >
              <div style={{ marginBottom: 8 }}>{t('shell.searchLoadFailed')}</div>
              <button
                type="button"
                onClick={() => {
                  setLoadFailed(false);
                  runLoad();
                }}
                style={{
                  fontSize: 12,
                  padding: '4px 14px',
                  borderRadius: 7,
                  cursor: 'pointer',
                  border: '1px solid currentColor',
                  background: 'transparent',
                  color: 'inherit',
                }}
              >
                {t('testCase.retry')}
              </button>
            </div>
          ) : flat.length === 0 ? (
            <div
              style={{
                padding: '26px 8px',
                textAlign: 'center',
                fontSize: 12.5,
                color: CHAT.textFaint,
              }}
            >
              {t('shell.searchEmpty')}
            </div>
          ) : (
            grouped.map((g) => (
              <div key={g.group} style={{ marginBottom: 4 }}>
                <div
                  style={{
                    padding: '6px 10px 4px',
                    fontSize: 10.5,
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    color: CHAT.textFaint,
                  }}
                >
                  {t(GROUP_LABEL_KEY[g.group])}
                </div>
                {g.items.map((item) => {
                  cursor += 1;
                  const index = cursor;
                  const isActive = index === active;
                  return (
                    <button
                      key={`${item.group}-${item.key}`}
                      id={optionId(item)}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      tabIndex={-1}
                      // mousemove 而非 mouseenter：键盘滚动列表时，静止的指针不会把选中项抢回去
                      onMouseMove={() => {
                        if (!isActive) setActive(index);
                      }}
                      // 点击结果不让输入框失焦（焦点始终留在输入框）
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => open(item)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        border: 'none',
                        textAlign: 'left',
                        background: isActive ? CHAT.accentSoft : 'transparent',
                        color: isActive ? CHAT.accent : CHAT.textBody,
                        padding: '8px 10px',
                        borderRadius: 8,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }}
                    >
                      <span
                        style={{
                          display: 'flex',
                          flexShrink: 0,
                          color: isActive ? CHAT.accent : CHAT.textMuted,
                        }}
                      >
                        {GROUP_ICON[item.group]}
                      </span>
                      <span
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: 13,
                          fontWeight: 500,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.title}
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          color: CHAT.textFaint,
                          flexShrink: 0,
                          maxWidth: 180,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.sub}
                      </span>
                    </button>
                  );
                })}
                {g.hidden > 0 && (
                  <div style={{ padding: '4px 10px 6px', fontSize: 11.5, color: CHAT.textFaint }}>
                    {t('shell.searchMore', { n: g.hidden })}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default GlobalSearch;
