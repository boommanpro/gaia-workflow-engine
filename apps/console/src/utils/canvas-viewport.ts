/**
 * 画布首帧视口收敛的「布局稳定」等待器。
 *
 * 背景：flowgram 的 onLoad 在节点渲染之前触发，此刻节点还只有注册表里的默认尺寸；
 * 真实尺寸要等节点层渲染、表单引擎首次挂载后才回写（容器节点实测从 91×56 长到
 * 551×208）。用默认尺寸算出的 fitView 会在几百毫秒内被真实尺寸推翻，表现为
 * 「首次进入画布节点整体跳一下」。
 *
 * 做法：收敛前先把画布藏起来，按帧采样节点层签名，连续 quietFrames 帧不变
 * （或超时兜底）后才适配并显形 —— 用户看不到错误比例的那一帧。
 */

export interface LayoutSettleOptions {
  /** 超时兜底（毫秒）：无论是否稳定都必须收敛，不能把画布永久留在隐藏态 */
  maxMs?: number;
  /** 需要连续多少帧签名不变才算稳定 */
  quietFrames?: number;
  /** 时钟与调度器可注入（单测用），默认 performance.now + requestAnimationFrame */
  now?: () => number;
  schedule?: (callback: () => void) => void;
}

/**
 * 节点层签名：节点数 + 尺寸总和。尺寸变化（表单异步渲染、容器节点展开）
 * 会让签名变化，连续两帧不变即认为布局已落定。
 */
export function nodeLayerSignature(layer: Element | null | undefined): string {
  if (!layer || layer.childElementCount === 0) return 'none';
  let width = 0;
  let height = 0;
  // 用 children 而不是 :scope 选择器：jsdom/旧浏览器对 :scope 支持不一致
  Array.from(layer.children).forEach((el) => {
    const node = el as HTMLElement;
    width += node.offsetWidth;
    height += node.offsetHeight;
  });
  return `${layer.childElementCount}:${width}x${height}`;
}

/**
 * 等待布局稳定。`readSignature` 每帧调用一次；`done` 保证只执行一次。
 */
export function whenLayoutSettled(
  readSignature: () => string,
  done: () => void,
  options: LayoutSettleOptions = {}
): void {
  const maxMs = options.maxMs ?? 480;
  const quietFrames = options.quietFrames ?? 2;
  const now = options.now ?? (() => performance.now());
  const schedule = options.schedule ?? ((cb: () => void) => requestAnimationFrame(cb));

  const startedAt = now();
  let last = '';
  let stable = 0;
  let finished = false;

  const finish = (): void => {
    if (finished) return;
    finished = true;
    done();
  };

  const sample = (): void => {
    if (finished) return;
    const signature = readSignature();
    if (signature === last) {
      stable += 1;
    } else {
      last = signature;
      stable = 0;
    }
    if ((last !== 'none' && stable >= quietFrames) || now() - startedAt >= maxMs) {
      finish();
      return;
    }
    schedule(sample);
  };

  schedule(sample);
}
