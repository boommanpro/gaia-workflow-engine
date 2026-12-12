/**
 * EditorCanvasBridge - 编辑器画布上下文桥接组件
 * 在编辑器页面内部渲染，通过 useClientContext 获取画布 API，
 * 将其映射为 CanvasContext 注入到 agent 工具执行器
 */
import { useEffect } from 'react';

import { usePanelManager } from '@flowgram.ai/panel-manager-plugin';
import {
  useClientContext,
  usePlaygroundTools,
  useService,
  WorkflowLinesManager,
  type WorkflowNodeEntity,
  type WorkflowPortEntity,
  type WorkflowLineEntity,
} from '@flowgram.ai/free-layout-editor';
import { FlowNodeFormData } from '@flowgram.ai/form-core';

import { serializeCanvasJSON } from '../utils/canvas-serialize';
import { setCanvasContext, type CanvasContext } from './canvas-context';
import { useAgent } from './AgentContext';
import { agentRunBridge } from './agent-run-bridge';
import { canvasSelectionStore, canvasSync } from '../document';

/**
 * 深度合并节点 data：数组整体替换，对象递归合并，其余直接覆盖
 */
function deepMergeNodeData(target: any, source: any): any {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (Array.isArray(source[key])) {
      result[key] = source[key]; // arrays replaced wholesale
    } else if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      result[key] = deepMergeNodeData(result[key] || {}, source[key]);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}

/**
 * 无需渲染任何 UI，仅作为画布上下文注入桥。
 *
 * `sync` 控制是否把画布接入全局 DSL store（双向同步）。
 * 真正的编辑器要接；模板编辑这类「独立画布」不接 —— 否则改个模板会把
 * 工作区里的产物顶掉。
 */
export const EditorCanvasBridge: React.FC<{ sync?: boolean; onReady?: () => void }> = ({
  sync = true,
  onReady,
}) => {
  const ctx = useClientContext();
  const tools = usePlaygroundTools();
  const linesManager = useService(WorkflowLinesManager);
  const panelManager = usePanelManager();
  const { injectCanvasInfo } = useAgent();

  // 画布就绪信号（2026-12-12 白屏优化 v4）：编辑器页的 Thinking 遮罩据此收起。
  // 判定链 = 画布显形（应用收敛 hideCanvas 结束）→ 节点尺寸就位 → 连线几何稳定
  // （签名含 [data-line-id] svg path 真实矩形——包裹 DIV 恒 0×0，v3 前量错元素）→
  // linesManager.forceUpdate() 强制重算连线（等效「鼠标划过」的自愈，验收实证）→
  // 再确认一轮稳定 → 揭幕。rAF 驱动：面板被遮挡冻结时门控同步暂停（遮罩留着，
  // 反正没人看见）；活跃帧上限 ≈15s 兜底防永久遮挡。
  useEffect(() => {
    if (!onReady) return;
    let cancelled = false;
    let raf = 0;
    let lastSig: string | null = null;
    let stableFrames = 0;
    let activeFrames = 0;
    let nudged = false;
    const sample = () => {
      if (cancelled) return;
      activeFrames += 1;
      try {
        const container = document.querySelector('.demo-container');
        const nodes = container
          ? (Array.from(container.querySelectorAll('[data-node-id]')) as HTMLElement[])
          : [];
        const linePaths = container
          ? (Array.from(container.querySelectorAll('[data-line-id] svg path')) as SVGPathElement[])
          : [];
        // 画布根显形标记：hideCanvas 在收敛前置 visibility:hidden
        const root = container?.querySelector('[class*="gedit-playground"]') as HTMLElement | null;
        const revealed = !root || root.style.visibility !== 'hidden';
        let sig = `${container ? container.childElementCount : -1}:`;
        let allSized = nodes.length > 0;
        for (const el of nodes) {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) allSized = false;
          sig += `n${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(
            r.height
          )}|`;
        }
        for (const el of linePaths) {
          const r = el.getBoundingClientRect();
          sig += `p${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(
            r.height
          )}|`;
        }
        if (sig === lastSig) stableFrames += 1;
        else {
          stableFrames = 0;
          lastSig = sig;
        }
        // 稳定 30 帧且尚未 nudge：强制重算连线一次，把「稳定地错」的中间态排掉
        if (revealed && allSized && stableFrames >= 30 && !nudged) {
          nudged = true;
          stableFrames = 0;
          try {
            linesManager.forceUpdate();
          } catch (e) {
            /* forceUpdate 失败不阻断揭幕 */
          }
          raf = requestAnimationFrame(sample);
          return;
        }
        if (revealed && allSized && nudged && stableFrames >= 20) {
          onReady();
          return;
        }
        if (activeFrames >= 900) {
          // ≈15s 活跃帧兜底：宁可露出也要保证编辑器可用
          onReady();
          return;
        }
      } catch (e) {
        onReady();
        return;
      }
      raf = requestAnimationFrame(sample);
    };
    raf = requestAnimationFrame(sample);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    if (!ctx?.document) return;

    const canvasContext: CanvasContext = {
      // 序列化收口：flowgram 1.0.12 的 toNodeJSON 钩子运行时未生效（见 canvas-serialize），
      // 实体 meta.compact（节点折叠态）经此并入 JSON
      toJSON: () => serializeCanvasJSON(ctx),

      createNodeByType: (
        type: string,
        position: { x: number; y: number } | undefined,
        data: any,
        parentId?: string
      ) => {
        const pos = position || ctx.document.getNodeDefaultPosition(type);
        // createWorkflowNodeByType 的第三参数是 WorkflowNodeJSON（{id,type,meta,data,...}），
        // 而非裸 data。需要包装成 { data } 才能让框架读到表单数据并传给 form 引擎初始化。
        return ctx.document.createWorkflowNodeByType(type, pos, { data }, parentId);
      },

      getNodeById: (id: string) => ctx.document.getNode(id),

      deleteNode: (id: string) => {
        const node = ctx.document.getNode(id);
        if (!node) return;
        if (!ctx.document.canRemove(node)) return;
        node.dispose();
      },

      addLine: (line: { sourceNodeID: string; targetNodeID: string; sourcePortID?: string }) => {
        const fromNode = ctx.document.getNode(line.sourceNodeID);
        const toNode = ctx.document.getNode(line.targetNodeID);
        if (!fromNode || !toNode) return;

        // 获取源节点的输出端口
        const outputPorts = (fromNode as any).ports?.outputPorts as
          | WorkflowPortEntity[]
          | undefined;
        if (!outputPorts || outputPorts.length === 0) return;

        // 如果指定了 sourcePortID，按 ID 查找；否则取第一个输出端口
        const fromPort =
          (line.sourcePortID
            ? outputPorts.find((p) => String(p.portID) === String(line.sourcePortID))
            : undefined) || outputPorts[0];

        // 插入中间节点场景：自动断开源端口已有的出边，避免旧直连边残留
        // 与 UI 交互路径（line-add-button）的 buildLine + line.dispose() 语义对齐
        const allLines = linesManager.getAllLines();
        for (const existing of allLines) {
          // 同源端口已有出边，且不是同一条（to 不同），则 dispose 旧边
          if (
            existing.from?.id === line.sourceNodeID &&
            existing.to?.id !== line.targetNodeID &&
            String(existing.fromPort?.portID) === String(fromPort?.portID) &&
            linesManager.canRemove(existing)
          ) {
            existing.dispose();
          }
        }

        // 使用 linesManager.createLine 创建连线
        linesManager.createLine({
          from: line.sourceNodeID,
          to: line.targetNodeID,
          fromPort: fromPort?.portID,
        });
      },

      removeLine: (from: string, to: string) => {
        const allLines = linesManager.getAllLines();
        const target = allLines.find(
          (line: WorkflowLineEntity) => line.from?.id === from && line.to?.id === to
        );
        if (target && linesManager.canRemove(target)) {
          target.dispose();
        }
      },

      updateNodeData: (nodeId: string, data: Record<string, any>) => {
        const node = ctx.document.getNode(nodeId) as any;
        if (!node) return false;
        // 节点表单数据由 form 引擎（FlowNodeFormData）管理，
        // node.updateData / node.data 都不存在；必须通过 formData.updateFormValues 写回。
        try {
          const formData = node.getData?.(FlowNodeFormData);
          if (formData?.formModel?.initialized) {
            const current = (typeof formData.toJSON === 'function' ? formData.toJSON() : {}) || {};
            const merged = deepMergeNodeData(current, data);
            formData.updateFormValues(merged);
            return true;
          }
        } catch {
          // form 引擎不可用时退回 extInfo 全量更新
        }
        const currentData = node.getJSONData?.() || {};
        const merged = deepMergeNodeData(currentData, data);
        if (node.updateExtInfo) {
          node.updateExtInfo(merged, true);
        }
        return true;
      },

      getAvailableVariables: () => {
        const doc = ctx.document.toJSON();
        const result: Array<{
          nodeId: string;
          nodeTitle: string;
          nodeType: string;
          outputs: Array<{ name: string; type: string }>;
        }> = [];
        for (const node of doc.nodes || []) {
          const outputs = node.data?.outputs?.properties;
          if (outputs && typeof outputs === 'object') {
            const vars = Object.entries(outputs).map(([name, schema]) => ({
              name,
              type: (schema as any)?.type || 'string',
            }));
            result.push({
              nodeId: node.id,
              nodeTitle: node.data?.title || node.id,
              nodeType: String(node.type),
              outputs: vars,
            });
          }
        }
        return result;
      },

      runWorkflow: async (inputs?: Record<string, any>) => {
        try {
          // Open test run panel
          panelManager.open('test-run-panel', 'right');
          // Fit view
          void tools.fitView();
          // The test run panel will handle actual execution
          return { success: true, result: { message: 'Test run panel opened' } };
        } catch (e) {
          return { success: false, error: (e as Error).message };
        }
      },

      runNode: async (nodeId: string, inputs?: Record<string, any>) => {
        try {
          panelManager.open('single-node-test-panel', 'right', {
            props: { nodeId },
          });
          return {
            success: true,
            result: { message: `Node test panel opened for ${nodeId}` },
          };
        } catch (e) {
          return { success: false, error: (e as Error).message };
        }
      },

      get selectedNodeId() {
        const selection = ctx.selection?.selection;
        if (!selection || selection.length === 0) return undefined;
        // selection 数组中可能包含节点和线条，取第一个节点的 id
        for (const entity of selection) {
          if (entity && typeof entity === 'object' && 'flowNodeType' in entity) {
            return (entity as WorkflowNodeEntity).id;
          }
        }
        return undefined;
      },
    };

    setCanvasContext(canvasContext);

    // ---- 画布 ↔ store 双向同步 ----
    // 之前这条线根本没接：AI 在专家模式改的 DSL 到不了画布，画布上手动改的也回不到 store。
    // 接上之后，「画布是 headless DSL 的一个视图」这句话才真正成立。
    if (sync)
      canvasSync.attach({
        toJSON: () => serializeCanvasJSON(ctx) as any,

        createNode: (node) => {
          // 必须带上原始 id，否则增量补丁下一轮就对不上了
          ctx.document.createWorkflowNodeByType(
            node.type,
            node.meta?.position,
            { id: node.id, data: node.data || {} } as any,
            node.parentId
          );
        },

        updateNode: (id, data) => {
          canvasContext.updateNodeData(id, data);
        },

        deleteNode: (id) => {
          const target = ctx.document.getNode(id);
          if (target && ctx.document.canRemove(target)) target.dispose();
        },

        addEdge: (edge) => {
          canvasContext.addLine(edge);
        },

        removeEdge: (edge) => {
          canvasContext.removeLine(edge.sourceNodeID, edge.targetNodeID);
        },

        replaceAll: (dsl) => {
          ctx.document.clear();
          ctx.document.fromJSON({ nodes: dsl.nodes, edges: dsl.edges } as any);
        },

        fitView: () => {
          // 数据推送后的视野收敛必须瞬时（easing=false）：canvas-sync 在挂载/对账/
          // AI 推送时都会走到这里，带动画的 fitView 会与用户正在进行的缩放叠加，
          // 表现为「画布慢慢漂移回全图」（2026-10-26 放大后漂移）。
          void tools.fitView(false);
        },

        selectNode: (id) => {
          const entity = ctx.document.getNode(id);
          if (entity) ctx.selection.selection = [entity];
        },

        highlightNodes: (ids) => {
          const entities = ids
            .map((id) => ctx.document.getNode(id))
            .filter((n): n is WorkflowNodeEntity => !!n);
          if (entities.length > 0) ctx.selection.selection = entities;
        },
      });

    // ---- 选中节点 → 外部可订阅状态（供 Copilot 做上下文引用） ----
    const pushSelection = () => {
      const selection = ctx.selection.selection || [];
      for (const entity of selection) {
        if (entity && typeof entity === 'object' && 'flowNodeType' in entity) {
          const node = entity as WorkflowNodeEntity;
          // 标题存在节点的 data 里（form 引擎维护），getJSONData 拿不到时就回落到文档快照，
          // 否则引用条会显示成 start_1 这种 id，比不显示还糟。
          let title = '';
          try {
            const json = (node as any).getJSONData?.() || {};
            title = json.data?.title || json.title || '';
          } catch {
            /* 忽略 */
          }
          if (!title) {
            try {
              const found = ctx.document
                .toJSON()
                .nodes.find((n: any) => String(n.id) === String(node.id));
              title = found?.data?.title || '';
            } catch {
              /* 忽略 */
            }
          }
          canvasSelectionStore.select({
            nodeId: node.id,
            nodeTitle: title || node.id,
            nodeType: String(node.flowNodeType || ''),
          });
          return;
        }
      }
      canvasSelectionStore.clear();
    };
    pushSelection();
    const selectionDisposer = ctx.selection.onSelectionChanged(() => {
      pushSelection();
    });

    // 进入画布时主动读取画布当前配置，注入到 Agent 对话中
    try {
      const doc = ctx.document.toJSON();
      const nodes = (doc.nodes || []).map((n: any) => ({
        id: String(n.id),
        type: String(n.type),
        title: n.data?.title || '',
      }));
      const edges = ((doc as any).edges || []).map((e: any) => ({
        from: String(e.from?.id || e.from || ''),
        to: String(e.to?.id || e.to || ''),
      }));
      // 延迟注入，确保 AgentContext 已初始化
      setTimeout(() => injectCanvasInfo({ nodes, edges }), 500);
    } catch {
      // 读取画布失败时静默
    }

    return () => {
      selectionDisposer?.dispose?.();
      canvasSelectionStore.clear();
      canvasSync.detach();
      setCanvasContext(null);
    };
  }, [ctx, tools, linesManager, panelManager, injectCanvasInfo, sync]);

  // Register as the agentRunBridge listener (canvas side).
  // Handles run requests sent before this listener was mounted via pending replay.
  useEffect(() => {
    agentRunBridge.onRequest((request) => {
      if (request.type === 'runWorkflow') {
        panelManager.open('test-run-panel', 'right');
        void tools.fitView();
        agentRunBridge.respond({
          requestId: request.id,
          success: true,
          result: { message: 'Test run panel opened' },
        });
      } else if (request.type === 'runNode' && request.nodeId) {
        panelManager.open('single-node-test-panel', 'right', {
          props: { nodeId: request.nodeId },
        });
        agentRunBridge.respond({
          requestId: request.id,
          success: true,
          result: { message: `Node test panel opened for ${request.nodeId}` },
        });
      }
    });
    return () => {
      agentRunBridge.offRequest();
    };
  }, [ctx, panelManager, tools]);

  return null;
};
