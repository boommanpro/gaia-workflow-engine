/**
 * 画布文档序列化收口：把实体上的节点级视图 meta（compact 折叠态）合并进 toJSON 结果。
 *
 * 背景（2026-12-01 用户实测复现）：flowgram 1.0.12 的 free-layout-editor 预设虽在
 * WorkflowDocumentOptions 里重绑了 toNodeJSON/fromNodeJSON 包装，但运行时该 rebind
 * 未生效（实测 doc.options.toNodeJSON === undefined），use-editor-props 里的
 * toNodeJSON 钩子从未被调用 —— meta.compact 进不了任何序列化出口（发布落版 /
 * 会话草稿 / store 回流），表现为「组件折叠后发布，重进又是展开态」。
 *
 * 不用 flowgram 原型补丁：bundler 会把 src 与 flowgram 内部解析成两个模块实例，
 * patch 打不到运行时实际用的那份（flowgram-compat.ts 同款教训）。改为在应用层
 * 把所有持久化序列化收口到本函数，从实体 getNodeMeta() 单点读回视图 meta。
 *
 * 使用点：EditorCanvasBridge 的两处 binding.toJSON（store 回流 / AI 工具链，
 * 会话草稿推送与自动同步经 store 间接受益）、editor.tsx 的发布路径。
 */

/** 画布上下文里本函数用到的最小能力集（结构化类型，避免耦合 ClientContext） */
export interface CanvasSerializeContext {
  document: {
    toJSON: () => any;
    getNode: (id: string) => { getNodeMeta?: () => { compact?: boolean } } | undefined;
  };
}

export function serializeCanvasJSON(ctx: CanvasSerializeContext): any {
  const json = ctx.document.toJSON();
  try {
    mergeViewMeta(ctx, json?.nodes);
  } catch {
    /* 实体读取失败时按原始 JSON 返回 */
  }
  return json;
}

/** 递归对齐节点 meta.compact 与实体事实（blocks 内嵌节点同样处理） */
function mergeViewMeta(ctx: CanvasSerializeContext, nodes: any[]): void {
  for (const node of nodes || []) {
    if (!node || typeof node !== 'object' || !node.id) continue;
    const compact = Boolean(ctx.document.getNode(String(node.id))?.getNodeMeta?.()?.compact);
    if (compact) {
      node.meta = { ...(node.meta || {}), compact: true };
    } else if (node.meta && typeof node.meta === 'object' && 'compact' in node.meta) {
      // 实体已展开（compact 被删）：序列化里同样剥掉，避免残留旧值
      const { compact: _dropped, ...rest } = node.meta;
      node.meta = rest;
    }
    if (Array.isArray(node.blocks)) mergeViewMeta(ctx, node.blocks);
  }
}
