/**
 * 布局稳定等待器回归（2026-12-06 画布首帧抖动）：
 * 连续 quietFrames 帧签名不变即收敛；空层/持续变化走超时兜底；
 * done 只执行一次（收敛动作会 fitView 并显形画布，重复执行会让画面二次跳动）。
 */
import { describe, expect, it } from 'vitest';

import { nodeLayerSignature, whenLayoutSettled } from '../canvas-viewport';

/** 可手动推进的调度器：每次 tick 执行一个排队回调 */
function manualScheduler() {
  const queue: Array<() => void> = [];
  return {
    schedule: (cb: () => void) => {
      queue.push(cb);
    },
    tick: (times = 1) => {
      for (let i = 0; i < times; i += 1) {
        const next = queue.shift();
        next?.();
      }
    },
    get pending() {
      return queue.length;
    },
  };
}

describe('whenLayoutSettled', () => {
  it('签名连续两帧不变即收敛，且 done 只执行一次', () => {
    const scheduler = manualScheduler();
    const signatures = ['2:600x200', '2:600x200', '2:600x200'];
    let index = 0;
    let doneCalls = 0;
    whenLayoutSettled(
      () => signatures[Math.min(index++, signatures.length - 1)],
      () => {
        doneCalls += 1;
      },
      { schedule: scheduler.schedule, now: () => 0, maxMs: 10_000 }
    );

    // 第 1 帧：签名首次出现（stable=0，不稳定）；第 2 帧：stable=1；第 3 帧：stable=2 → 收敛
    scheduler.tick(2);
    expect(doneCalls).toBe(0);
    scheduler.tick(1);
    expect(doneCalls).toBe(1);
    scheduler.tick(5);
    expect(doneCalls).toBe(1);
  });

  it('尺寸仍在变化时不收敛（表单异步渲染 / 容器节点展开）', () => {
    const scheduler = manualScheduler();
    const signatures = ['1:91x56', '1:551x208', '1:551x208'];
    let index = 0;
    let doneCalls = 0;
    whenLayoutSettled(
      () => signatures[Math.min(index++, signatures.length - 1)],
      () => {
        doneCalls += 1;
      },
      { schedule: scheduler.schedule, now: () => 0, maxMs: 10_000 }
    );

    scheduler.tick(2);
    expect(doneCalls).toBe(0);
    scheduler.tick(2);
    expect(doneCalls).toBe(1);
  });

  it('节点层始终为空时走超时兜底，绝不把画布永久留在隐藏态', () => {
    const scheduler = manualScheduler();
    let clock = 0;
    let doneCalls = 0;
    whenLayoutSettled(
      () => 'none',
      () => {
        doneCalls += 1;
      },
      {
        schedule: (cb) => {
          clock += 100;
          scheduler.schedule(cb);
        },
        now: () => clock,
        maxMs: 300,
      }
    );

    scheduler.tick(1); // clock=100
    scheduler.tick(1); // clock=200
    expect(doneCalls).toBe(0);
    scheduler.tick(1); // clock=300 → 超时
    expect(doneCalls).toBe(1);
  });
});

describe('nodeLayerSignature', () => {
  it('空层返回 none；有子节点时统计数量与尺寸总和', () => {
    expect(nodeLayerSignature(null)).toBe('none');
    expect(nodeLayerSignature(undefined)).toBe('none');
    // 单测跑在 node 环境，用鸭子类型替代真实 DOM（只要 children/childElementCount）
    const emptyLayer = { childElementCount: 0, children: [] } as unknown as Element;
    expect(nodeLayerSignature(emptyLayer)).toBe('none');

    const layer = {
      childElementCount: 2,
      children: [
        { offsetWidth: 300, offsetHeight: 80 },
        { offsetWidth: 92, offsetHeight: 92 },
      ],
    } as unknown as Element;
    expect(nodeLayerSignature(layer)).toBe('2:392x172');
  });
});
