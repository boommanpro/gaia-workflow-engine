/**
 * Copyright (c) 2025 Bytedance Ltd. and/or its affiliates
 * SPDX-License-Identifier: MIT
 */

/**
 * 对话应用页（2026-12-12 对话运行面提案 B）：和已发布的工作流对话。
 *
 * 极简布局（AppShellLayout 之外）——面向使用者，无 AppRail/编辑器导航。
 * 会话历史存 localStorage（R3：v1 前端本地；运行记录照常落库 trigger_channel=chat）。
 * 事件流为事件级（R1）：node_started/node_finished 折叠展示，run_finished.answer
 * 渲染为助手消息（answer 选取 = 后端 end 输出首个 string 字段）。
 */
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button, Empty, Input, Spin } from '@douyinfe/semi-ui';

import { getApiBaseUrl } from '../../utils/apiConfig';
import { workflowApi, type GaiaApiMeta } from '../../services/workflow-api';
import { useLanguage, t } from '../../i18n';
import { SseReader, type SseFrame } from '../../agent/runtime/sse-reader';

interface ChatMessage {
  role: 'user' | 'assistant' | 'notice';
  text: string;
  steps?: { text: string; done: boolean }[];
}

const SESSION_KEY_PREFIX = 'gaia_app_chat_';
const HISTORY_TURNS = 10;

function loadSession(code: string): ChatMessage[] {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY_PREFIX + code) || '[]');
  } catch (e) {
    return [];
  }
}

function saveSession(code: string, messages: ChatMessage[]) {
  try {
    localStorage.setItem(SESSION_KEY_PREFIX + code, JSON.stringify(messages.slice(-50)));
  } catch (e) {
    // 存储失败不影响会话
  }
}

export const AppChatPage: React.FC = () => {
  const { workflowCode } = useParams();
  const navigate = useNavigate();
  useLanguage();
  const [published, setPublished] = useState<GaiaApiMeta[]>();
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    workflowCode ? loadSession(workflowCode) : []
  );
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const runningRef = useRef(false);

  useEffect(() => {
    if (!workflowCode) {
      void workflowApi
        .listApis()
        .then((apis) => setPublished((apis || []).filter((a) => a.status === 'published')))
        .catch(() => setPublished([]));
    } else {
      setMessages(loadSession(workflowCode));
    }
  }, [workflowCode]);

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }
  }, [messages]);

  const appendMessage = useCallback(
    (msg: ChatMessage) => {
      setMessages((prev) => {
        const next = [...prev, msg];
        if (workflowCode) {
          saveSession(workflowCode, next);
        }
        return next;
      });
    },
    [workflowCode]
  );

  const patchLast = useCallback(
    (patch: (m: ChatMessage) => ChatMessage) => {
      setMessages((prev) => {
        if (prev.length === 0) return prev;
        const next = [...prev];
        next[next.length - 1] = patch(next[next.length - 1]);
        if (workflowCode) {
          saveSession(workflowCode, next);
        }
        return next;
      });
    },
    [workflowCode]
  );

  const waitForEvents = useCallback(
    async (executionId: string) => {
      const apiBase = getApiBaseUrl();
      let lastId: string | undefined;
      let retries = 0;
      const maxRetries = 20;
      // 终态前断线自动重连（Last-Event-ID 精确补投）；终态事件返回
      while (retries < maxRetries) {
        try {
          const response = await fetch(
            `${apiBase}/v1/app/${workflowCode}/chat/${executionId}/events`,
            {
              headers: lastId ? { 'Last-Event-ID': lastId } : undefined,
            }
          );
          if (!response.ok || !response.body) {
            throw new Error(`events ${response.status}`);
          }
          const reader = response.body.getReader();
          const sse = new SseReader();
          const decoder = new TextDecoder();
          let finished = false;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            for (const frame of sse.push(decoder.decode(value, { stream: true }))) {
              handleFrame(executionId, frame);
              if (frame.id) {
                lastId = frame.id;
              }
              if (
                frame.event === 'run_finished' ||
                frame.event === 'run_failed' ||
                frame.event === 'run_waiting'
              ) {
                finished = true;
                break;
              }
            }
            if (finished) break;
          }
          if (finished) return;
          retries = 0; // 正常断连重置退避
        } catch (e) {
          retries += 1;
        }
        await new Promise((r) => setTimeout(r, Math.min(1000 * retries, 3000)));
      }
      appendMessage({ role: 'notice', text: t('appChat.eventStreamLost') });

      function handleFrame(execId: string, frame: SseFrame) {
        let data: any = {};
        try {
          data = JSON.parse(frame.data || '{}');
        } catch (e) {
          // 忽略坏帧
        }
        if (frame.event === 'node_started') {
          patchLast((m) => ({
            ...m,
            steps: [
              ...(m.steps || []),
              { text: `${data.nodeId} · ${t('appChat.stepRunning')}`, done: false },
            ],
          }));
        } else if (frame.event === 'node_finished') {
          patchLast((m) => {
            const steps = [...(m.steps || [])];
            for (let i = steps.length - 1; i >= 0; i--) {
              if (!steps[i].done && steps[i].text.startsWith(data.nodeId)) {
                steps[i] = {
                  text: `${data.nodeId} · ${
                    data.status === 'failed' ? t('appChat.stepFailed') : t('appChat.stepDone')
                  }${data.timeCostMs ? ` ${(data.timeCostMs / 1000).toFixed(1)}s` : ''}`,
                  done: true,
                };
                break;
              }
            }
            return { ...m, steps };
          });
        } else if (frame.event === 'run_finished') {
          patchLast((m) => ({
            ...m,
            text: data.answer || t('appChat.emptyAnswer'),
            steps: undefined,
          }));
        } else if (frame.event === 'run_failed') {
          patchLast((m) => ({
            ...m,
            text: `${t('appChat.runFailed')}${data.error ? '：' + data.error : ''}`,
            steps: undefined,
          }));
        } else if (frame.event === 'run_waiting') {
          patchLast((m) => ({
            ...m,
            text: t('appChat.waitingApproval'),
            steps: undefined,
          }));
        }
      }
    },
    [workflowCode, appendMessage, patchLast]
  );

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text || runningRef.current || !workflowCode) return;
    runningRef.current = true;
    setRunning(true);
    setInput('');
    appendMessage({ role: 'user', text });
    // history 注入：最近 N 轮（start 未声明时后端忽略，零改动兼容）
    const history = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-HISTORY_TURNS)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
    appendMessage({ role: 'assistant', text: '', steps: [] });
    try {
      const res = await fetch(`${getApiBaseUrl()}/v1/app/${workflowCode}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: res.statusText }));
        patchLast((m) => ({
          ...m,
          text: err.message || t('appChat.triggerFailed'),
          steps: undefined,
        }));
        return;
      }
      const data = await res.json();
      await waitForEvents(data.executionId);
    } catch (e) {
      patchLast((m) => ({
        ...m,
        text: `${t('appChat.triggerFailed')}：${(e as Error).message}`,
        steps: undefined,
      }));
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }, [input, workflowCode, messages, appendMessage, patchLast, waitForEvents]);

  // ============ 无 code：已发布工作流选择列表 ============
  if (!workflowCode) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--g-bg-app, #fff)',
        }}
      >
        <div style={{ width: 420, maxHeight: '80vh', overflowY: 'auto' }}>
          <div style={{ textAlign: 'center', marginBottom: 16 }}>
            <div style={{ fontSize: 30 }}>💬</div>
            <div style={{ fontWeight: 650, fontSize: 16, marginTop: 6 }}>
              {t('appChat.pickTitle')}
            </div>
            <div style={{ color: 'var(--g-text-faint)', fontSize: 12, marginTop: 4 }}>
              {t('appChat.pickDesc')}
            </div>
          </div>
          {published === undefined ? (
            <div style={{ textAlign: 'center', padding: 24 }}>
              <Spin />
            </div>
          ) : published.length === 0 ? (
            <Empty description={t('appChat.pickEmpty')} style={{ padding: 24 }} />
          ) : (
            published.map((api) => (
              <div
                key={api.workflowCode}
                onClick={() => navigate(`/app/${api.workflowCode}`)}
                style={{
                  display: 'flex',
                  gap: 10,
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: '1px solid var(--g-line, #ececec)',
                  marginBottom: 8,
                  cursor: 'pointer',
                  background: 'var(--g-bg, #fff)',
                }}
              >
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 9,
                    background: 'var(--g-accent-soft, #f0f0f0)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  💬
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>
                    {api.apiName || api.workflowCode}
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--g-text-faint)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {api.apiDesc || api.workflowCode}
                  </div>
                </div>
              </div>
            ))
          )}
          <div style={{ textAlign: 'center', marginTop: 10 }}>
            <Link to="/workflows" style={{ fontSize: 12, color: 'var(--g-link, #2563eb)' }}>
              {t('appChat.backToWorkflows')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ============ 对话视图 ============
  return (
    <div
      style={{
        maxWidth: 680,
        height: '100%',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--g-bg, #fff)',
        borderLeft: '1px solid var(--g-line, #ececec)',
        borderRight: '1px solid var(--g-line, #ececec)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '12px 16px',
          borderBottom: '1px solid var(--g-line, #ececec)',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            width: 26,
            height: 26,
            borderRadius: 8,
            background: 'var(--g-accent, #0d0d0d)',
            color: 'var(--g-accent-fg, #fff)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: 12,
          }}
        >
          G
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 650, fontSize: 13.5 }}>{t('appChat.title')}</div>
          <div style={{ fontSize: 11, color: 'var(--g-text-faint)' }}>{workflowCode}</div>
        </div>
        <div style={{ flex: 1 }} />
        <Button size="small" theme="borderless" onClick={() => navigate('/app')}>
          {t('appChat.switch')}
        </Button>
      </div>

      <div
        ref={bodyRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        {messages.length === 0 ? (
          <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--g-text-sub, #5d5d5d)' }}>
            <div style={{ fontSize: 30, marginBottom: 8 }}>💬</div>
            <div style={{ fontWeight: 650, fontSize: 15, color: 'var(--g-text, #0d0d0d)' }}>
              {t('appChat.welcomeTitle')}
            </div>
            <div style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.8 }}>
              {t('appChat.welcomeDesc')}
            </div>
          </div>
        ) : null}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div
              key={i}
              style={{
                alignSelf: 'flex-end',
                maxWidth: '86%',
                padding: '9px 13px',
                borderRadius: 13,
                background: 'var(--g-accent, #0d0d0d)',
                color: 'var(--g-accent-fg, #fff)',
                borderBottomRightRadius: 4,
                fontSize: 13,
                lineHeight: 1.7,
                whiteSpace: 'pre-wrap',
              }}
            >
              {m.text}
            </div>
          ) : m.role === 'notice' ? (
            <div
              key={i}
              style={{ alignSelf: 'center', fontSize: 11.5, color: 'var(--g-text-faint)' }}
            >
              {m.text}
            </div>
          ) : (
            <div
              key={i}
              style={{
                alignSelf: 'flex-start',
                maxWidth: '86%',
                padding: '9px 13px',
                borderRadius: 13,
                background: 'var(--g-bg-sunken, #f9f9f9)',
                border: '1px solid var(--g-line-soft, #f2f2f2)',
                borderBottomLeftRadius: 4,
                fontSize: 13,
                lineHeight: 1.7,
                whiteSpace: 'pre-wrap',
                color: 'var(--g-text-body, #303030)',
              }}
            >
              {m.steps && m.steps.length > 0 ? (
                <details style={{ marginBottom: m.text ? 8 : 0 }}>
                  <summary
                    style={{
                      fontSize: 11.5,
                      color: 'var(--g-text-muted, #8f8f8f)',
                      cursor: 'pointer',
                    }}
                  >
                    {m.steps.every((s) => s.done)
                      ? t('appChat.stepsDone')
                      : t('appChat.stepsRunning')}
                  </summary>
                  <div
                    style={{
                      marginTop: 4,
                      fontSize: 11.5,
                      color: 'var(--g-text-muted, #8f8f8f)',
                      lineHeight: 1.9,
                    }}
                  >
                    {m.steps.map((s, j) => (
                      <div
                        key={j}
                        style={{ color: s.done ? 'var(--g-success, #1a7f37)' : undefined }}
                      >
                        {s.text}
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
              {m.text || (m.steps && m.steps.length ? '' : '')}
              {!m.text && m.steps && m.steps.length > 0 && !m.steps.every((s) => s.done) ? (
                <Spin size="small" />
              ) : null}
            </div>
          )
        )}
      </div>

      <div
        style={{
          borderTop: '1px solid var(--g-line, #ececec)',
          padding: '12px 14px',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <Input
            value={input}
            onChange={(v) => setInput(v)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={t('appChat.inputPlaceholder')}
            disabled={running}
          />
          <Button
            theme="solid"
            loading={running}
            onClick={() => void send()}
            style={{ height: 40, width: 44, padding: 0 }}
          >
            ↑
          </Button>
        </div>
        <div
          style={{
            fontSize: 10.5,
            color: 'var(--g-text-faint)',
            textAlign: 'center',
            marginTop: 7,
          }}
        >
          {t('appChat.legal')}
        </div>
      </div>
    </div>
  );
};

export default AppChatPage;
