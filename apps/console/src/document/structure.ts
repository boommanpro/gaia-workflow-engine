/**
 * 画布结构键 —— 节点 id 集 + 连线集，用于判断「结构是否真的变了」。
 *
 * 空文档必须有一个明确的键：此前编辑器把「空 nodes 数组」算成 "|"，
 * 与「两个空集合」无法区分，首屏挂载竞态里会被当成结构变化而重挂整只画布
 * （表现为进入编辑器后画布又重建一次）。这里统一返回 'empty'。
 */
export function structureKeyOfDsl(dsl: unknown): string {
  const d = (dsl || {}) as {
    nodes?: Array<{ id?: string }>;
    edges?: Array<{ sourceNodeID?: string; targetNodeID?: string }>;
  };
  const nodes = Array.isArray(d.nodes) ? d.nodes : [];
  const edges = Array.isArray(d.edges) ? d.edges : [];
  if (nodes.length === 0 && edges.length === 0) return 'empty';
  return [
    nodes
      .map((n) => n.id)
      .sort()
      .join(','),
    edges
      .map((e) => `${e.sourceNodeID}->${e.targetNodeID}`)
      .sort()
      .join(','),
  ].join('|');
}
