/**
 * ChatMessageList —— 对话正文的渲染层（通用模式与专家模式共用）。
 *
 * 排版基调对齐 ZCode/Claude Code 式对话流：
 *   · AI 的正文不套气泡、不带头像，直接排版 —— 正文松、过程紧
 *   · 用户消息是左对齐的浅灰圆角气泡，与 AI 正文同列起头
 *   · 工具调用 / 思考 / 计划全部走极简折叠行，不把过程糊在脸上
 *   · 复制、调试这类动作收成 hover 才出现的小图标
 *   · 对话居中成一条窄栏，宽屏不会拉成一整行
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Tooltip, Toast } from '@douyinfe/semi-ui';
import {
  IconCopy,
  IconChevronDown,
  IconChevronRight,
  IconFile,
  IconTerminal,
} from '@douyinfe/semi-icons';

import { useLanguage, t } from '../i18n';
import type { DisplayMessage } from '../agent/types';
import SubagentCard from '../agent/SubagentCard';
import { useRuntime } from '../agent/runtime/store';
import { PlanCard } from '../agent/PlanCard';
import Markdown from '../agent/Markdown';
import { LiveAssistantContent, TimelineView, ThinkingItem } from '../agent/LiveAssistantMessage';
import {
  useAgent,
  useLatestArtifact,
  useLiveMessageId,
  useQueueLength,
  useRunStreaming,
} from '../agent/AgentContext';
import { ToolSteps } from './ToolSteps';
import { CHAT, CHAT_COLUMN_WIDTH, ChatStyles } from './theme';
import { TaskCollapse } from './TaskCollapse';
import { splitAttachments } from './attachments';
import { AskCard } from './AskCard';
import { LiveCanvasCard, ReleaseCard } from './ArtifactCards';

/** token 数缩写（dsh token-format 观感）：12345 → 12.3k */
const fmtTok = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

const MONO: React.CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };

/** 时间戳 → HH:mm（无效值返回空串，不占位） */
const fmtTime = (ts?: number): string => {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 本轮耗时（ms → 秒，向上取整）；无数据返回 undefined，折叠行退化为「执行过程」 */
const durMsToSec = (ms?: number): number | undefined =>
  ms != null && ms > 0 ? Math.round(ms / 1000) : undefined;

/** 历史时间线渲染体：过程项（思考/工具/播报）折叠进「任务耗时」，正文文本块直接渲染 */
const HistoryTimeline: React.FC<{
  timeline: NonNullable<DisplayMessage['timeline']>;
  elapsedSec?: number;
}> = ({ timeline, elapsedSec }) => {
  const processItems = timeline.filter((i) => i.kind !== 'text');
  const textItems = timeline.filter((i) => i.kind === 'text');
  return (
    <>
      {processItems.length > 0 && (
        <TaskCollapse elapsedSec={elapsedSec}>
          <TimelineView timeline={processItems} streaming={false} />
        </TaskCollapse>
      )}
      {textItems.length > 0 && <TimelineView timeline={textItems} streaming={false} />}
    </>
  );
};

/** 助手头像：品牌色圆角方块 + 黑白版品牌 monogram（小写 g + 节点圆点，currentColor 跟随主题反转） */
const AssistantAvatar: React.FC = () => (
  <span
    aria-hidden
    style={{
      width: 30,
      height: 30,
      borderRadius: 9,
      flexShrink: 0,
      background: CHAT.accent,
      color: CHAT.accentFg,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    {/* 黑白版 g· monogram：矢量重制自品牌徽标（负空间 g + 碗中节点球），与 favicon/桌面图标同形，
        全部 currentColor；viewBox 0 0 780 1081 */}
    <svg width="20" height="20" viewBox="0 0 780 1081" fill="none">
      <path
        d="M747 2 L736 0 L635 0 L622 2 L608 8 L596 20 L591 31 L587 55 L546 33 L516 21 L479 10 L441 3 L374 0 L327 5 L286 14 L220 39 L182 60 L152 81 L128 101 L96 133 L72 163 L49 199 L21 261 L5 323 L0 374 L1 418 L5 450 L21 508 L51 568 L84 613 L135 663 L163 684 L193 702 L229 719 L260 730 L319 743 L390 747 L455 741 L485 734 L516 723 L562 698 L612 657 L612 724 L609 751 L599 791 L587 819 L568 849 L539 879 L509 900 L469 918 L427 928 L376 930 L341 925 L298 911 L271 897 L235 870 L210 843 L185 806 L176 798 L166 794 L146 794 L101 806 L78 816 L48 836 L34 852 L30 869 L38 894 L52 919 L74 949 L99 976 L122 996 L161 1023 L222 1052 L256 1063 L307 1074 L350 1079 L415 1080 L493 1071 L557 1053 L586 1041 L633 1015 L669 988 L695 963 L719 934 L734 911 L754 871 L767 833 L776 786 L779 746 L779 44 L777 32 L770 17 L759 7 Z M395 121 L440 125 L487 138 L530 159 L571 190 L607 231 L634 279 L649 326 L655 381 L651 426 L638 473 L617 516 L586 557 L545 593 L497 620 L450 635 L395 641 L350 637 L303 624 L260 603 L219 572 L183 531 L156 483 L141 436 L135 381 L139 336 L152 289 L173 246 L204 205 L245 169 L293 142 L340 127 Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <circle cx="395" cy="381" r="255" fill="currentColor" />
    </svg>
  </span>
);

/** 消息头：名称 + 时间（助手消息的身份行） */
const MessageTitle: React.FC<{ ts?: number }> = ({ ts }) => (
  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
    <span style={{ fontSize: 13, fontWeight: 600, color: CHAT.text }}>{t('workspace.brand')}</span>
    {ts ? <span style={{ fontSize: 11, color: CHAT.textFaint }}>{fmtTime(ts)}</span> : null}
  </div>
);

/**
 * 回复尾部的本轮用量（dsh TurnUsagePanel 同位）：小字持久展示，点击弹单轮账本卡
 * （输入/缓存/输出拆分 + 耗时/速度 + 模型）。账目来自 run_end + /turn-usage 聚合。
 */
const TokenUsagePill: React.FC<{
  usage: {
    promptTokens: number;
    completionTokens: number;
    durationMs?: number;
    cachedTokens?: number;
    model?: string;
  };
}> = ({ usage }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const total = usage.promptTokens + usage.completionTokens;
  if (total <= 0) return null;

  const hasCache =
    usage.cachedTokens != null && usage.cachedTokens > 0 && usage.promptTokens > usage.cachedTokens;
  const cachePct = hasCache ? (usage.cachedTokens! / usage.promptTokens) * 100 : null;
  const secs =
    usage.durationMs != null && usage.durationMs > 0 ? (usage.durationMs / 1000).toFixed(1) : null;
  const speed =
    secs && usage.completionTokens > 0
      ? Math.round(usage.completionTokens / (usage.durationMs! / 1000))
      : null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClick = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick, true);
    };
  }, [open]);

  return (
    <span ref={rootRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        aria-expanded={open}
        title={t('chat.turnUsageTitle')}
        onClick={() => setOpen((v) => !v)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          padding: '1px 8px',
          borderRadius: 999,
          fontSize: 11,
          border: 'none',
          background: 'transparent',
          color: CHAT.textFaint,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          transition: 'background .14s, color .14s',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = CHAT.hover;
          e.currentTarget.style.color = CHAT.textSub;
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent';
          e.currentTarget.style.color = CHAT.textFaint;
        }}
      >
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <ellipse cx="12" cy="5" rx="8" ry="3" />
          <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
          <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
        </svg>
        {t('chat.turnUsageConsumed')} <b style={{ ...MONO, fontWeight: 600 }}>{fmtTok(total)}</b>
        {cachePct != null && (
          <>
            {' · '}
            {t('chat.usageCacheShort')}{' '}
            <b style={{ ...MONO, fontWeight: 600 }}>{Math.round(cachePct)}%</b>
          </>
        )}
      </button>
      {open && (
        <div
          className="chat-fade"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 8px)',
            left: 0,
            width: 300,
            background: 'var(--g-bg-raised)',
            border: `1px solid ${CHAT.line}`,
            borderRadius: 12,
            boxShadow: 'var(--g-panel-shadow, 0 6px 24px rgba(20,20,40,0.12))',
            padding: '13px 16px 14px',
            zIndex: 40,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              fontSize: 12.5,
              fontWeight: 600,
              color: CHAT.text,
            }}
          >
            {t('chat.turnUsageTitle')}
            <span
              style={{
                marginLeft: 'auto',
                fontWeight: 500,
                ...MONO,
                fontSize: 11.5,
                color: CHAT.textSub,
              }}
            >
              {total.toLocaleString()} tokens
            </span>
          </div>
          <div style={{ height: 1, background: CHAT.lineSoft, margin: '10px 0 11px' }} />
          <dl
            style={{
              display: 'grid',
              gridTemplateColumns: 'auto 1fr',
              rowGap: 7,
              columnGap: 18,
              fontSize: 12,
              margin: 0,
            }}
          >
            <dt style={{ color: CHAT.textMuted, fontWeight: 400 }}>{t('chat.usageInput')}</dt>
            <dd
              style={{
                margin: 0,
                textAlign: 'right',
                ...MONO,
                fontSize: 11.5,
                color: CHAT.textBody,
              }}
            >
              {(usage.promptTokens - (hasCache ? usage.cachedTokens! : 0)).toLocaleString()}
            </dd>
            {hasCache && (
              <>
                <dt style={{ color: CHAT.textMuted, fontWeight: 400 }}>{t('chat.usageCached')}</dt>
                <dd
                  style={{
                    margin: 0,
                    textAlign: 'right',
                    ...MONO,
                    fontSize: 11.5,
                    color: CHAT.textBody,
                  }}
                >
                  {usage.cachedTokens!.toLocaleString()}
                </dd>
              </>
            )}
            <dt style={{ color: CHAT.textMuted, fontWeight: 400 }}>{t('chat.usageOutput')}</dt>
            <dd
              style={{
                margin: 0,
                textAlign: 'right',
                ...MONO,
                fontSize: 11.5,
                color: CHAT.textBody,
              }}
            >
              {usage.completionTokens.toLocaleString()}
            </dd>
            {(secs || speed) && (
              <>
                <dt style={{ color: CHAT.textMuted, fontWeight: 400 }}>
                  {t('chat.turnUsageTimeSpeed')}
                </dt>
                <dd
                  style={{
                    margin: 0,
                    textAlign: 'right',
                    ...MONO,
                    fontSize: 11.5,
                    color: CHAT.textBody,
                  }}
                >
                  {secs ?? '—'}
                  {speed ? ` · ${speed} tok/s` : ''}
                </dd>
              </>
            )}
            {usage.model && (
              <>
                <dt style={{ color: CHAT.textMuted, fontWeight: 400 }}>{t('chat.usageModel')}</dt>
                <dd
                  style={{
                    margin: 0,
                    textAlign: 'right',
                    ...MONO,
                    fontSize: 11.5,
                    color: CHAT.textBody,
                  }}
                >
                  {usage.model}
                </dd>
              </>
            )}
          </dl>
          <div
            style={{
              marginTop: 10,
              paddingTop: 8,
              borderTop: `1px solid ${CHAT.lineSoft}`,
              fontSize: 11,
              color: CHAT.textFaint,
            }}
          >
            {t('chat.turnUsageNote')}
          </div>
        </div>
      )}
    </span>
  );
};

/**
 * 上下文压缩注记（dsh CompactionItem 皮肤）：icon 芯片 + 标题 + 一行摘要，
 * 可展开看摘要正文。数据仍是后端 compaction 产物的【前情摘要】消息。
 */
const CompactionCard: React.FC<{ content: string; compact?: boolean }> = ({ content, compact }) => {
  const [open, setOpen] = useState(false);
  const lines = content.split('\n');
  const summary = (lines[0] || '').replace(/^【前情摘要】\s*/, '');
  const body = lines.slice(1).join('\n').trim();
  const expandable = body.length > 0;
  return (
    <div
      className="chat-fade"
      style={{ display: 'flex', justifyContent: 'center', padding: '6px 0' }}
    >
      <div style={{ maxWidth: '86%', minWidth: 0 }}>
        <button
          type="button"
          aria-expanded={expandable ? open : undefined}
          onClick={() => expandable && setOpen((v) => !v)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            width: '100%',
            textAlign: 'left',
            border: 'none',
            background: 'none',
            padding: '5px 8px',
            margin: 0,
            marginLeft: -8,
            borderRadius: 9,
            cursor: expandable ? 'pointer' : 'default',
            fontFamily: 'inherit',
          }}
          onMouseEnter={(e) => {
            if (expandable) e.currentTarget.style.background = CHAT.hover;
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <span
            style={{
              width: 22,
              height: 22,
              borderRadius: 7,
              background: CHAT.accentSoft,
              border: `1px solid ${CHAT.accentBorder}`,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: CHAT.textSub,
              flexShrink: 0,
            }}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M4 8h16M4 16h10" />
            </svg>
          </span>
          <span
            style={{
              fontSize: compact ? 12 : 12.5,
              fontWeight: 600,
              color: CHAT.text,
              flexShrink: 0,
            }}
          >
            {t('chat.compactionTitle')}
          </span>
          <span style={{ flex: '0 1 26px', height: 1, background: CHAT.line }} />
          <span
            style={{
              fontSize: compact ? 11.5 : 12,
              color: CHAT.textMuted,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {summary}
          </span>
          {expandable && (
            <span style={{ color: CHAT.textFaint, flexShrink: 0, display: 'inline-flex' }}>
              {open ? <IconChevronDown size="small" /> : <IconChevronRight size="small" />}
            </span>
          )}
        </button>
        {open && expandable && (
          <div
            style={{
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              padding: '8px 10px 2px',
              lineHeight: 1.6,
              fontSize: compact ? 12 : 12.5,
              color: CHAT.textSub,
            }}
          >
            {body}
          </div>
        )}
      </div>
    </div>
  );
};

const IconButton: React.FC<{
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ title, onClick, children }) => (
  <Tooltip content={title} position="top">
    <button
      type="button"
      onClick={onClick}
      aria-label={title}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 26,
        height: 26,
        border: 'none',
        borderRadius: 7,
        background: 'transparent',
        color: CHAT.textMuted,
        cursor: 'pointer',
        transition: 'background .14s, color .14s',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = CHAT.hover;
        e.currentTarget.style.color = CHAT.textSub;
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'transparent';
        e.currentTarget.style.color = CHAT.textMuted;
      }}
    >
      {children}
    </button>
  </Tooltip>
);

const TypingIndicator: React.FC = () => (
  <div
    className="chat-fade"
    style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '6px 0 2px' }}
  >
    {[0, 1, 2].map((i) => (
      <span
        key={i}
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: CHAT.textFaint,
          display: 'inline-block',
          animation: `chat-typing 1.2s ${i * 0.16}s infinite ease-in-out`,
        }}
      />
    ))}
  </div>
);

interface ChatMessageListProps {
  /** 侧边栏等窄容器使用 */
  compact?: boolean;
  /** 关闭底部留白（专家模式侧边栏已经由外层留白） */
  dense?: boolean;
  /** 2026-10-17：todo 改由顶部 TodoCard 固定渲染，消息流不再内嵌计划卡 */
  hidePlanCards?: boolean;
}

export const ChatMessageList: React.FC<ChatMessageListProps> = ({
  compact = false,
  dense = false,
  hidePlanCards = false,
}) => {
  const { sendMessage, currentSessionKey } = useAgent();
  const messages = useRuntime((s) => s.messages);
  const streaming = useRunStreaming();
  const liveMessageId = useLiveMessageId();
  const queueLength = useQueueLength();
  useLanguage();
  /** run 期间最新的 workflow 产物 —— 驱动对话流里的画布活卡（随版本原地生长） */
  const liveWorkflowArtifact = useLatestArtifact('workflow');

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const [showJump, setShowJump] = useState(false);
  /** live 现场是否已有内容（typing 门控；不订阅整份时间线，避免逐帧重渲染本组件） */
  const hasLiveContent = useRuntime((s) => s.timeline.length > 0);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.role === 'assistant' && m.content) return m.id;
    }
    return null;
  }, [messages]);

  // 跟随滚动：内容高度变化（流式增长 / 展开）时，贴底用户在单帧内跟随。
  // 不再按流式帧读 scrollHeight（逐帧强制同步布局是展开时间线后卡顿的元凶），
  // ResizeObserver 的回调本身就在布局之后，无需再强制 layout。
  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const observer = new ResizeObserver(() => {
      if (!stickRef.current) return;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        el.scrollTop = el.scrollHeight;
      });
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickRef.current = distance < 80;
    setShowJump(distance > 220);
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleOptionClick = useCallback(
    (option: string) => {
      if (!streaming) void sendMessage(option);
    },
    [streaming, sendMessage]
  );

  const copyMessage = useCallback((content: string) => {
    void navigator.clipboard.writeText(content).then(
      () => Toast.success(t('chat.copied')),
      () => Toast.error(t('chat.copyFailed'))
    );
  }, []);

  const openDebug = useCallback((id: string) => {
    const evt = new CustomEvent('gaia:open-debug', { detail: id });
    window.dispatchEvent(evt);
  }, []);

  /** 历史窗口（owb TURN_WINDOW 对标）：默认只渲染最近 10 个用户轮次，更早的收在按钮里 */
  const [turnsWindow, setTurnsWindow] = useState(10);

  /** 把连续的工具消息切成一「组」，交给 ToolSteps 折叠渲染 */
  const items = useMemo(() => {
    const nodes: React.ReactNode[] = [];
    // 轮次起点（每个 user 消息开启一轮）：默认只保留最近 turnsWindow 轮
    const userIdx: number[] = [];
    messages.forEach((mm, idx) => {
      if (mm.role === 'user') userIdx.push(idx);
    });
    const firstVisibleIdx =
      userIdx.length > turnsWindow ? userIdx[userIdx.length - turnsWindow] : 0;
    const hiddenCount = firstVisibleIdx > 0 ? firstVisibleIdx : 0;
    let i = 0;
    if (hiddenCount > 0) {
      i = hiddenCount;
      nodes.push(
        <div key="older-turns" style={{ textAlign: 'center', padding: '6px 0' }}>
          <button
            type="button"
            onClick={() => setTurnsWindow((w) => w + 10)}
            style={{
              border: `1px solid ${CHAT.line || '#eee'}`,
              background: 'transparent',
              borderRadius: 8,
              padding: '4px 14px',
              fontSize: 12,
              color: CHAT.textSub,
              cursor: 'pointer',
            }}
          >
            {t('chat.showEarlier', { n: hiddenCount })}
          </button>
        </div>
      );
    }
    while (i < messages.length) {
      const m = messages[i];
      const iterStart = i;
      try {
        if (
          m.role === 'assistant' &&
          m.id !== liveMessageId &&
          !m.content &&
          !m.thinking &&
          !m.subagentSteps &&
          !m.subagentResult &&
          !m.planSteps &&
          !m.toolSteps &&
          !m.ask
        ) {
          // 空的助手占位消息（历史重建的产物）：无正文无卡片，直接跳过
          i += 1;
          continue;
        }

        if (m.subagentSteps || m.subagentResult) {
          nodes.push(<SubagentCard key={`sub-${m.id}`} message={m} />);
          i += 1;
          continue;
        }

        // ask_user 提问卡：流式期间也可交互（工具正挂起等待这个回答）；与助手消息同栏位，视觉上同属 AI 发起
        if (m.ask) {
          nodes.push(
            <div
              key={`ask-${m.id}`}
              className="chat-fade"
              style={{ display: 'flex', gap: 12, padding: '4px 0' }}
            >
              <AssistantAvatar />
              <div style={{ minWidth: 0, flex: 1 }}>
                <AskCard ask={m.ask} sessionKey={currentSessionKey || undefined} />
              </div>
            </div>
          );
          i += 1;
          continue;
        }

        if (m.role === 'tool') {
          // 计划行的消费必须与「是否渲染」解耦：hidePlanCards 时跳过渲染但必须前进 i，
          // 否则掉进下面的分组循环后 break 不推进，外层 while 用同一个 i 无限重跑（页面冻死）。
          if (m.planSteps && m.planSteps.length > 0) {
            if (!hidePlanCards) {
              nodes.push(<PlanCard key={m.id} steps={m.planSteps} />);
            }
            i += 1;
            continue;
          }
          if (m.artifact) {
            // 试运行（test_report）不再单独渲染卡：run 本身就是一次工具调用，
            // IN/OUT 由工具行承载（dsh 同款语义）；发布（release）仍保留收口卡
            if (m.artifact.type === 'release') {
              nodes.push(<ReleaseCard key={m.id} artifact={m.artifact} />);
            }
            i += 1;
            continue;
          }
          const group: DisplayMessage[] = [];
          while (i < messages.length && messages[i].role === 'tool') {
            const tm = messages[i];
            if (tm.planSteps && tm.planSteps.length > 0) break;
            if (!tm.content && !tm.toolCall && !tm.subagentSteps) {
              i += 1;
              continue;
            }
            group.push(tm);
            i += 1;
          }
          if (group.length > 0) {
            nodes.push(
              <ToolSteps key={`tools-${group[0].id}`} messages={group} compact={compact} />
            );
          }
          continue;
        }

        if (m.role === 'user') {
          // 上下文摘要（后端 compaction 产物）：dsh CompactionItem 皮肤的系统注记卡，不占用户气泡
          if (m.content && m.content.startsWith('【前情摘要】')) {
            nodes.push(<CompactionCard key={m.id} content={m.content} compact={compact} />);
            i += 1;
            continue;
          }
          // 用户新开一轮对话块：右对齐气泡 + 头像，与上一轮之间留呼吸感（首条消息顶部留白由容器 padding 承担）
          const atts = m.content ? splitAttachments(m.content) : { text: '', files: [] };
          nodes.push(
            <div
              key={m.id}
              className="chat-fade"
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 12,
                padding: '2px 0',
                marginTop: 22,
              }}
            >
              <div
                style={{
                  maxWidth: compact ? '88%' : '78%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-end',
                  gap: 6,
                  minWidth: 0,
                }}
              >
                {atts.text && (
                  <div
                    style={{
                      padding: '9px 14px',
                      borderRadius: 16,
                      background: CHAT.userBubble,
                      color: CHAT.userBubbleText,
                      fontSize: compact ? 13 : 14,
                      lineHeight: 1.65,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                    }}
                  >
                    {atts.text}
                  </div>
                )}
                {atts.files.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      gap: 6,
                      flexWrap: 'wrap',
                      justifyContent: 'flex-end',
                    }}
                  >
                    {atts.files.map((name) => (
                      <span
                        key={name}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '5px 10px',
                          borderRadius: 10,
                          border: `1px solid ${CHAT.line}`,
                          background: CHAT.bgSunken,
                          fontSize: 12,
                          color: CHAT.textSub,
                          maxWidth: 260,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                        }}
                      >
                        <IconFile size="small" />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
                      </span>
                    ))}
                  </div>
                )}
                {m.images && m.images.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      gap: 6,
                      flexWrap: 'wrap',
                      justifyContent: 'flex-end',
                    }}
                  >
                    {m.images.map((img, index) => (
                      <img
                        key={index}
                        src={img}
                        alt=""
                        style={{
                          width: 96,
                          height: 96,
                          objectFit: 'cover',
                          borderRadius: 12,
                          border: `1px solid ${CHAT.line}`,
                          display: 'block',
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
          i += 1;
          continue;
        }

        // assistant：一次 run 合并为一条回复 —— 头像 + 身份行在前，过程行折叠，正文在后
        // 发送失败行（[错误] 前缀，阶段 3.3）：就地挂「重试」按钮，重发它的前一条用户输入 ——
        // 输入框内容可能已被用户改动，重试必须用失败时的原文
        const isErrorRow =
          m.role === 'assistant' && typeof m.content === 'string' && m.content.startsWith('[错误]');
        // 审计 A30：重试要连同当时的图片一起重发（此前只取文本，图片静默丢失）
        const retrySource = isErrorRow
          ? [...messages.slice(0, i)]
              .reverse()
              .find((x) => x.role === 'user' && x.content && !x.content.startsWith('【'))
          : undefined;
        const retryText = retrySource?.content;
        const retryImages = retrySource?.images?.length ? retrySource.images : undefined;
        nodes.push(
          <div
            key={m.id}
            className="chat-msg chat-fade"
            style={{ display: 'flex', gap: 12, padding: '4px 0' }}
          >
            <AssistantAvatar />
            <div style={{ minWidth: 0, flex: 1 }}>
              <MessageTitle ts={m.timestamp} />
              {isErrorRow && retryText && (
                <div style={{ marginBottom: 6 }}>
                  <button
                    type="button"
                    onClick={() => void sendMessage(retryText, retryImages)}
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: CHAT.accent,
                      background: 'transparent',
                      border: `1px solid ${CHAT.accent}`,
                      borderRadius: 8,
                      padding: '4px 12px',
                      cursor: 'pointer',
                    }}
                  >
                    {t('chat.retrySend')}
                  </button>
                </div>
              )}
              {/* TRAE 式极简（2026-10-17 二次反馈）：思考 + 工具过程默认收进「任务耗时」一行，
                点击才展开。live 行的过程由 store 时间线渲染（LiveAssistantContent 内），
                此处只管历史消息 —— 条件里排除 liveMessageId 防止双路重复 */}
              {!m.timeline?.length &&
                m.id !== liveMessageId &&
                (m.thinking || (m.toolSteps && m.toolSteps.length > 0)) && (
                  <TaskCollapse elapsedSec={durMsToSec(m.tokenUsage?.durationMs)}>
                    {m.thinking && <ThinkingItem text={m.thinking} />}
                    {m.toolSteps && m.toolSteps.length > 0 && (
                      <ToolSteps
                        messages={m.toolSteps.map((ts) => ({
                          id: `ts-${ts.id}`,
                          role: 'tool' as const,
                          content: '',
                          toolCall: ts,
                          timestamp: m.timestamp,
                        }))}
                        compact={compact}
                      />
                    )}
                  </TaskCollapse>
                )}
              {m.planSteps && m.planSteps.length > 0 && !hidePlanCards && (
                <PlanCard key={`plan-${m.id}`} steps={m.planSteps} />
              )}
              {/* live 行渲染体不要求 streaming=true：done→reload 交接期（streaming 已落定、
                历史重载未返回）store.timeline 仍持有完整内容，避免闪一帧空回复 */}
              {m.id === liveMessageId ? (
                <LiveAssistantContent />
              ) : m.timeline && m.timeline.length > 0 ? (
                <HistoryTimeline
                  timeline={m.timeline}
                  elapsedSec={durMsToSec(m.tokenUsage?.durationMs)}
                />
              ) : (
                <Markdown
                  content={m.content}
                  onOptionClick={handleOptionClick}
                  optionsDisabled={streaming}
                  optionsRetired={!!lastAssistantId && m.id !== lastAssistantId}
                />
              )}
              <div
                className="chat-msg-actions"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  marginTop: 4,
                  marginLeft: -4,
                }}
              >
                <IconButton title={t('chat.copy')} onClick={() => copyMessage(m.content)}>
                  <IconCopy size="small" />
                </IconButton>
                {m.debugEntryId && (
                  <IconButton
                    title={t('chat.debug')}
                    onClick={() => openDebug(m.debugEntryId as string)}
                  >
                    <IconTerminal size="small" />
                  </IconButton>
                )}
                {m.tokenUsage && m.id !== liveMessageId && <TokenUsagePill usage={m.tokenUsage} />}
              </div>
            </div>
          </div>
        );
        i += 1;
      } finally {
        // 防御：任何分支忘记推进游标都在这里兜底，消息分组循环永不死循环
        if (i === iterStart) i += 1;
      }
    }
    return nodes;
  }, [
    messages,
    compact,
    streaming,
    liveMessageId,
    lastAssistantId,
    handleOptionClick,
    copyMessage,
    openDebug,
  ]);

  const lastMsg = messages[messages.length - 1];
  // 打字点只兜「无 live 占位行」的空窗（历史末条是 assistant 且非 live，如重连间隙）；
  // live 行自身已带 WaitingDots + 状态行，再渲染 TypingIndicator 会出现两个 AI 头像
  const showTyping =
    streaming &&
    !!lastMsg &&
    lastMsg.role === 'assistant' &&
    lastMsg.id !== liveMessageId &&
    !hasLiveContent;

  // 画布活卡只在「这一轮真的动过画布」时出现：streaming 开始时记下当前产物版本，
  // 版本号在本轮内发生过变化才亮卡；run 结束即定格（对话流交还给快照卡）。
  const [liveCanvasVersion, setLiveCanvasVersion] = useState<number | null>(null);
  const prevStreamingRef = useRef(false);
  const versionAtStartRef = useRef<number | null>(null);

  useEffect(() => {
    if (streaming && !prevStreamingRef.current) {
      versionAtStartRef.current = liveWorkflowArtifact?.version ?? null;
      setLiveCanvasVersion(null);
    }
    if (streaming && liveWorkflowArtifact) {
      if (
        versionAtStartRef.current !== null &&
        versionAtStartRef.current !== liveWorkflowArtifact.version
      ) {
        setLiveCanvasVersion(liveWorkflowArtifact.version);
      } else if (versionAtStartRef.current === null && liveWorkflowArtifact.version > 0) {
        // run 从零构建：本会话此前没有产物，第一次 upsert 就算「动了」
        versionAtStartRef.current = 0;
        setLiveCanvasVersion(liveWorkflowArtifact.version);
      }
    }
    if (!streaming && prevStreamingRef.current) {
      setLiveCanvasVersion(null);
      versionAtStartRef.current = null;
    }
    prevStreamingRef.current = streaming;
  }, [streaming, liveWorkflowArtifact]);

  return (
    <div style={{ position: 'relative', height: '100%', minHeight: 0 }}>
      <ChatStyles />
      <div
        ref={scrollRef}
        className="chat-scroll"
        onScroll={handleScroll}
        style={{
          height: '100%',
          overflowY: 'auto',
          padding: dense ? '4px 0 8px' : compact ? '10px 12px 12px' : '18px 24px 24px',
        }}
      >
        <div
          ref={contentRef}
          style={{
            maxWidth: compact ? '100%' : CHAT_COLUMN_WIDTH,
            margin: '0 auto',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {items}
          {streaming && liveCanvasVersion !== null && liveWorkflowArtifact && (
            <LiveCanvasCard artifact={liveWorkflowArtifact} />
          )}
          {showTyping && <TypingIndicator />}
          {queueLength > 0 && streaming && (
            <div
              className="chat-fade"
              style={{
                marginTop: 8,
                fontSize: 12,
                color: CHAT.textMuted,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  border: `1.5px solid ${CHAT.line}`,
                  borderTopColor: CHAT.accent,
                  borderRadius: '50%',
                  animation: 'chat-spin .8s linear infinite',
                  display: 'inline-block',
                }}
              />
              {t('chat.queued', { count: queueLength })}
            </div>
          )}
        </div>
      </div>

      {showJump && (
        <button
          type="button"
          onClick={() => scrollToBottom('smooth')}
          title={t('chat.scrollToBottom')}
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: 12,
            width: 32,
            height: 32,
            borderRadius: '50%',
            border: `1px solid ${CHAT.line}`,
            background: 'var(--g-bg-raised)',
            color: CHAT.textSub,
            boxShadow: '0 3px 10px rgba(20,20,40,0.1)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <IconChevronDown />
        </button>
      )}
    </div>
  );
};

export default ChatMessageList;
