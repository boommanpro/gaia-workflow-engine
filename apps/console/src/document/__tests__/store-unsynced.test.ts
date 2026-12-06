/**
 * 「未保存」判定回归（2026-12-06 切会话误弹未保存）：
 * hasUnsyncedChanges 以内容指纹与服务端基线比较，而不是只看事件置位的开关。
 *  · 服务端权威内容（keepClean）应用后：本地即服务端 → 不应提示未保存；
 *  · 同一内容被再次广播（AI 回声 / 表单规整）：即使脏开关残留为 true，也不算未保存；
 *  · 用户真实修改（含纯布局拖动）：相对基线确实不同 → 必须提示。
 */
import { describe, expect, it } from 'vitest';

import { WorkflowDocument } from '../workflow-document';
import { workflowDocumentStore } from '../store';

const dslOf = (position = { x: 100, y: 100 }) => ({
  nodes: [
    {
      id: 'start_1',
      type: 'start',
      data: { title: 'Start' },
      meta: { position },
    },
  ],
  edges: [],
});

function applyServer(dsl: any): void {
  workflowDocumentStore.applyServerDoc(WorkflowDocument.fromJSON(dsl).toJSON(), 1, {
    keepClean: true,
  });
}

describe('workflowDocumentStore.hasUnsyncedChanges', () => {
  it('服务端内容应用后不提示未保存；用户改坐标后提示；重新对齐后又消失', () => {
    workflowDocumentStore.clear();
    applyServer(dslOf());
    expect(workflowDocumentStore.hasUnsyncedChanges()).toBe(false);

    // 纯布局拖动也算未保存（拖完不保存就丢）
    workflowDocumentStore.replace(WorkflowDocument.fromJSON(dslOf({ x: 400, y: 300 })), {
      kind: 'layout',
      source: 'user',
      reason: 'user-layout',
    });
    expect(workflowDocumentStore.hasUnsyncedChanges()).toBe(true);

    // 保存 = 推送成功后 markSaved，基线随内容更新
    workflowDocumentStore.markSaved();
    expect(workflowDocumentStore.hasUnsyncedChanges()).toBe(false);
    workflowDocumentStore.clear();
  });

  it('内容与服务端基线一致时，残留的脏开关不构成未保存（回声误报）', () => {
    workflowDocumentStore.clear();
    const dsl = dslOf();
    applyServer(dsl);

    // 模拟历史脏开关残留：AI 事件不带 keepClean 但内容与服务端完全一致
    workflowDocumentStore.applyServerDoc(WorkflowDocument.fromJSON(dsl).toJSON(), 2);
    expect(workflowDocumentStore.getSnapshot().meta.dirtySinceSave).toBe(true);
    expect(workflowDocumentStore.hasUnsyncedChanges()).toBe(false);
    workflowDocumentStore.clear();
  });

  it('指纹忽略键序与 null 字段（服务端 stripNulls / 画布序列化差异不算修改）', () => {
    workflowDocumentStore.clear();
    applyServer({
      nodes: [
        {
          id: 'start_1',
          type: 'start',
          meta: { position: { x: 100, y: 100 } },
          data: { title: 'Start', format: null },
        },
      ],
      edges: [],
    });

    workflowDocumentStore.replace(
      WorkflowDocument.fromJSON({
        edges: [],
        nodes: [
          {
            data: { title: 'Start' },
            meta: { position: { x: 100, y: 100 } },
            type: 'start',
            id: 'start_1',
          },
        ],
      }),
      { kind: 'replace', source: 'user', reason: 'user-edit' }
    );

    expect(workflowDocumentStore.hasUnsyncedChanges()).toBe(false);
    workflowDocumentStore.clear();
  });

  it('空画布永远不算未保存（避免切换时对空画布弹窗）', () => {
    workflowDocumentStore.clear();
    expect(workflowDocumentStore.hasUnsyncedChanges()).toBe(false);
  });
});
