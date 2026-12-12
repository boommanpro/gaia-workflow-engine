/**
 * Copyright (c) 2025 Bytedance Ltd. and/or its affiliates
 * SPDX-License-Identifier: MIT
 */

/**
 * 审批中心（2026-12-12 HITL 审批节点提案 C2）：跨工作流汇总待审批项，
 * 支持通过/拒绝（备注、修改后输入）与决策历史查看。桌面端 Tray 待审批
 * 计数与通知指向本页（trigger-surface 提案共享通知基建）。
 */
import { useNavigate } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';

import { Button, Empty, Input, Modal, Table, Tag, TextArea, Typography } from '@douyinfe/semi-ui';

import { workflowApi, type ApprovalPendingItem } from '../../services/workflow-api';
import { useLanguage, t } from '../../i18n';

const statusTagOf = (status?: string) => {
  switch (status) {
    case 'approved':
      return <Tag color="green">{t('approvals.status.approved')}</Tag>;
    case 'rejected':
      return <Tag color="red">{t('approvals.status.rejected')}</Tag>;
    default:
      return <Tag color="orange">{t('approvals.status.pending')}</Tag>;
  }
};

export const ApprovalsCenter: React.FC = () => {
  const navigate = useNavigate();
  useLanguage();
  const [pending, setPending] = useState<ApprovalPendingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [decidingId, setDecidingId] = useState<string>();
  const [comment, setComment] = useState('');
  const [editedInput, setEditedInput] = useState('');
  const [history, setHistory] = useState<ApprovalPendingItem[]>([]);

  const refresh = useCallback(async () => {
    try {
      const [pend, page] = await Promise.all([
        workflowApi.approvalPending(),
        workflowApi.approvalList(undefined, 1, 20),
      ]);
      setPending(pend.items || []);
      setHistory((page.records || []).filter((r) => r.status !== 'pending'));
    } catch (e) {
      // 列表拉取失败保持空态（面板可重试）
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const onDecide = async (item: ApprovalPendingItem, decision: 'approve' | 'reject') => {
    if (!item || decidingId) return;
    setDecidingId(item.approvalId);
    try {
      await workflowApi.approvalDecide(item.approvalId, {
        decision,
        comment: comment || undefined,
        editedInput: item.allowEditInput && editedInput ? editedInput : undefined,
      });
      setComment('');
      setEditedInput('');
      await refresh();
    } finally {
      setDecidingId(undefined);
    }
  };

  const openDecision = (item: ApprovalPendingItem) => {
    setComment('');
    setEditedInput('');
    Modal.confirm({
      title: `${item.title || t('approval.defaultTitle')}`,
      content: (
        <div>
          {item.prompt ? (
            <Typography.Paragraph style={{ fontSize: 12.5 }}>{item.prompt}</Typography.Paragraph>
          ) : null}
          {item.content?.content ? (
            <div
              style={{
                border: '1px solid var(--g-line, #ececec)',
                borderRadius: 8,
                padding: 10,
                maxHeight: 200,
                overflowY: 'auto',
                whiteSpace: 'pre-wrap',
                fontSize: 12.5,
                background: 'var(--g-bg-sunken, #f9f9f9)',
              }}
            >
              {item.content.content}
            </div>
          ) : null}
          {item.allowEditInput ? (
            <TextArea
              onChange={(v) => setEditedInput(v)}
              maxCount={2000}
              rows={2}
              placeholder={t('approval.editedPlaceholder')}
              style={{ marginTop: 10 }}
            />
          ) : null}
          <Input
            onChange={(v) => setComment(v)}
            placeholder={t('approval.commentPlaceholder')}
            style={{ marginTop: 10 }}
          />
        </div>
      ),
      okText: t('approval.approve'),
      cancelText: t('approval.reject'),
      onOk: () => onDecide(item, 'approve').catch(() => undefined),
      onCancel: () => {
        void onDecide(item, 'reject').catch(() => undefined);
        return Promise.resolve();
      },
      maskClosable: true,
    });
    void item;
  };

  const pendingCard = (item: ApprovalPendingItem) => (
    <div
      key={item.approvalId}
      style={{
        border: '1px solid var(--g-warn, #9a6700)',
        borderRadius: 12,
        padding: '12px 16px',
        marginBottom: 12,
        background: 'var(--g-warn-soft, #fdf6e3)',
        cursor: 'pointer',
      }}
      onClick={() => openDecision(item)}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Tag color="orange">{t('approvals.status.pending')}</Tag>
        <span style={{ fontWeight: 650, fontSize: 13.5 }}>
          {item.title || t('approval.defaultTitle')}
        </span>
        <span style={{ color: 'var(--g-text-faint, #b8b8b8)', fontSize: 11.5, marginLeft: 'auto' }}>
          {item.workflowCode || '—'}
        </span>
      </div>
      {item.prompt ? (
        <div
          style={{
            color: 'var(--g-text-sub, #5d5d5d)',
            fontSize: 12.5,
            marginTop: 6,
            lineHeight: 1.6,
          }}
        >
          {item.prompt}
        </div>
      ) : null}
      {item.content?.content ? (
        <div
          style={{
            marginTop: 8,
            padding: '8px 10px',
            border: '1px solid var(--g-line, #ececec)',
            borderRadius: 8,
            background: 'var(--g-bg, #fff)',
            fontSize: 12,
            lineHeight: 1.7,
            whiteSpace: 'pre-wrap',
            maxHeight: 140,
            overflow: 'hidden',
          }}
        >
          {item.content.content}
        </div>
      ) : null}
    </div>
  );

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '20px 24px' }}>
      <div style={{ maxWidth: 860, margin: '0 auto' }}>
        <h1 style={{ fontSize: 17, fontWeight: 650, margin: '0 0 4px' }}>{t('approvals.title')}</h1>
        <p style={{ color: 'var(--g-text-muted, #8f8f8f)', fontSize: 12.5, margin: '0 0 18px' }}>
          AI 干活、人拍板：审批节点挂起的工作流在此决策，通过/拒绝后自动续跑。
        </p>

        <h2 style={{ fontSize: 14, fontWeight: 650, margin: '0 0 10px' }}>
          {t('approvals.status.pending')}（{pending.length}）
        </h2>
        {loading ? null : pending.length === 0 ? (
          <Empty description={t('approvals.empty')} style={{ padding: 24 }} />
        ) : (
          pending.map(pendingCard)
        )}

        <h2 style={{ fontSize: 14, fontWeight: 650, margin: '24px 0 10px' }}>
          {t('approvals.recentDecisions')}
        </h2>
        <Table
          size="small"
          dataSource={history}
          rowKey={(r?: ApprovalPendingItem) => r?.approvalId || ''}
          pagination={{ pageSize: 10 }}
          columns={[
            {
              title: t('approvals.workflow'),
              dataIndex: 'workflowCode',
              width: 180,
              render: (v: string, r?: ApprovalPendingItem) => (
                <div>
                  <div style={{ fontWeight: 600 }}>{r?.title || '—'}</div>
                  <div style={{ color: 'var(--g-text-faint)', fontSize: 11.5 }}>{v || '—'}</div>
                </div>
              ),
            },
            {
              title: t('approvals.content'),
              dataIndex: 'content',
              render: (_: unknown, r?: ApprovalPendingItem) => (
                <span
                  style={{
                    display: 'inline-block',
                    maxWidth: 360,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    fontSize: 12.5,
                    color: 'var(--g-text-body)',
                  }}
                >
                  {r?.content?.content || '—'}
                </span>
              ),
            },
            {
              title: t('approvals.actions'),
              dataIndex: 'status',
              width: 110,
              render: (v: string) => statusTagOf(v),
            },
          ]}
        />
        <p style={{ color: 'var(--g-text-faint, #b8b8b8)', fontSize: 11.5, marginTop: 10 }}>
          <Button
            theme="borderless"
            size="small"
            style={{ paddingLeft: 0 }}
            onClick={() => navigate('/automations')}
          >
            {t('admin.automations')}
          </Button>
          · trigger_channel=chat/schedule/api 的运行同样可能产生审批项
        </p>
      </div>
    </div>
  );
};

export default ApprovalsCenter;
