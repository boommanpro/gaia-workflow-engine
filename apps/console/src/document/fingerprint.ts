/**
 * DSL 内容指纹 —— 「本地内容与服务端草稿是否等价」的唯一判据。
 *
 * 为什么需要指纹而不是简单的开关标记：
 *  · 服务端广播会附 _meta（修订号等），连 _meta 一起比对会把回声判成不同；
 *  · 服务端存草稿按「null = 删除键」清洗（stripNulls），画布序列化携带的
 *    format:null 之类字段回来就没了；
 *  · 画布的基线内容是服务端权威内容时，脏标记可能因历史事件残留为 true，
 *    只有内容真的不同才算「有未保存修改」。
 */

/** 规范化序列化（对象键排序）：只比较内容等价性，不比较键序 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(',')}}`;
}

/** 递归剥除 null 值（与服务端 stripNulls 的存储语义对齐，仅用于指纹比较） */
function stripNulls(value: unknown): unknown {
  if (value === null) return undefined;
  if (Array.isArray(value)) {
    return value.map(stripNulls).filter((x) => x !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const stripped = stripNulls(v);
      if (stripped !== undefined) out[k] = stripped;
    }
    return out;
  }
  return value;
}

/** DSL 内容指纹：只取 nodes/edges（_meta 与键序不参与比较） */
export function contentFingerprint(dsl: unknown): string {
  const d = (dsl || {}) as { nodes?: unknown; edges?: unknown };
  return canonicalJson({
    nodes: stripNulls(d.nodes) || [],
    edges: stripNulls(d.edges) || [],
  });
}
