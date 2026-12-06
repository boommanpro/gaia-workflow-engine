/**
 * 结构键回归（2026-12-06 首屏抖动）：
 * 空文档必须能与「有节点」区分。旧实现里空 nodes 数组算出的键是 "|"，
 * 编辑器首屏订阅会在 store 尚未拿到数据时误判结构变化、重挂整只画布。
 */
import { describe, expect, it } from 'vitest';

import { structureKeyOfDsl } from '../structure';

describe('structureKeyOfDsl', () => {
  it('空文档与空集合统一返回 empty', () => {
    expect(structureKeyOfDsl(null)).toBe('empty');
    expect(structureKeyOfDsl({ nodes: [], edges: [] })).toBe('empty');
    expect(structureKeyOfDsl({ nodes: [] })).toBe('empty');
    expect(structureKeyOfDsl({})).toBe('empty');
  });

  it('节点 id 集与边集与顺序无关', () => {
    const a = structureKeyOfDsl({
      nodes: [{ id: 'b' }, { id: 'a' }],
      edges: [{ sourceNodeID: 'a', targetNodeID: 'b' }],
    });
    const b = structureKeyOfDsl({
      nodes: [{ id: 'a' }, { id: 'b' }],
      edges: [{ sourceNodeID: 'a', targetNodeID: 'b' }],
    });
    expect(a).toBe(b);
    expect(a).toBe('a,b|a->b');
  });

  it('只增删节点或只增删连线都会改变键', () => {
    const base = structureKeyOfDsl({ nodes: [{ id: 'a' }], edges: [] });
    expect(structureKeyOfDsl({ nodes: [{ id: 'a' }, { id: 'b' }], edges: [] })).not.toBe(base);
    expect(
      structureKeyOfDsl({ nodes: [{ id: 'a' }], edges: [{ sourceNodeID: 'a', targetNodeID: 'a' }] })
    ).not.toBe(base);
  });
});
