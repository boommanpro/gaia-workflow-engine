/**
 * LightCanvas 的布局几何（纯函数，不依赖 DOM / React，便于单测）。
 *
 * 预览把工作流分成「层」（后端 ELK 的列）：层与层之间是主轴，层内兄弟节点沿交叉轴排开。
 * 主轴朝哪边由面板形状决定——
 *   · horizontal：层从左到右（与 /editor 编辑器同向），适合横宽的面板
 *   · vertical：层自上而下，适合竖长的面板
 * 产物面板默认 420px 宽、近 760px 高：三节点的直链横排时宽度先顶满，节点只有 103×26px、
 * 整行只占画布高度的 3%；竖排后同一面板里是 286×71px。所以方向按「哪种排法 fit 得更大」来选，
 * 而不是固定横向。
 */

/** 节点徽章尺寸（viewBox 用户单位） */
export const BADGE_W = 120;
export const BADGE_H = 30;
/** 层间距（主轴方向，要容得下连线与箭头） */
export const GAP_LAYER = 36;
/** 层内兄弟节点间距（交叉轴方向） */
export const GAP_SIBLING = 14;
/** viewBox 外边距 */
export const VB_PAD = 28;

/**
 * fit-all 的放大上限（屏幕 px / 用户单位）。只有一两个节点时不封顶会被放大成巨型色块；
 * 2.4 ≈ 默认 420px 宽面板里单列竖排的自然比例，文字约 21px。
 */
export const MAX_FIT_SCALE = 2.4;

/**
 * 竖排要比横排大出这个倍数才切换：横排与编辑器方向一致，是默认；
 * 留出余量也避免面板接近方形时两种排法来回跳。
 */
export const VERTICAL_BIAS = 1.15;

export type Orientation = 'horizontal' | 'vertical';

export interface Size {
  w: number;
  h: number;
}

export interface ViewBox extends Size {
  x: number;
  y: number;
}

const span = (count: number, size: number, gap: number): number =>
  Math.max(1, count) * size + Math.max(0, count - 1) * gap + VB_PAD * 2;

/** 给定层数与单层最多节点数，某个方向下整张图（含外边距）的外包尺寸 */
export function graphExtent(layers: number, maxPerLayer: number, orientation: Orientation): Size {
  return orientation === 'horizontal'
    ? { w: span(layers, BADGE_W, GAP_LAYER), h: span(maxPerLayer, BADGE_H, GAP_SIBLING) }
    : { w: span(maxPerLayer, BADGE_W, GAP_SIBLING), h: span(layers, BADGE_H, GAP_LAYER) };
}

/** 内容按 meet 方式放进容器时的缩放（屏幕 px / 用户单位） */
export const fitScaleOf = (content: Size, container: Size): number =>
  Math.min(container.w / content.w, container.h / content.h);

/**
 * 选主轴方向：只有竖长的面板才考虑竖排——两种排法各算一次 fit 缩放，
 * 竖排明显更大（× VERTICAL_BIAS）才用竖排；横宽面板一律横排（与编辑器同向）。
 * 容器尺寸未知（首帧未测量 / 无布局环境）时回落横排。
 */
export function pickOrientation(
  layers: number,
  maxPerLayer: number,
  container: Size | null
): Orientation {
  if (!container || container.w <= 0 || container.h <= 0) return 'horizontal';
  if (container.h <= container.w) return 'horizontal';
  const horizontal = fitScaleOf(graphExtent(layers, maxPerLayer, 'horizontal'), container);
  const vertical = fitScaleOf(graphExtent(layers, maxPerLayer, 'vertical'), container);
  return vertical > horizontal * VERTICAL_BIAS ? 'vertical' : 'horizontal';
}

/**
 * 给 fit 缩放封顶：超过 MAX_FIT_SCALE 时把 viewBox 向四周等量扩开到容器同比例，
 * 内容保持居中、按上限比例显示。
 */
export function capViewBox(viewBox: ViewBox, container: Size | null): ViewBox {
  if (!container || container.w <= 0 || container.h <= 0) return viewBox;
  if (fitScaleOf(viewBox, container) <= MAX_FIT_SCALE) return viewBox;
  const w = container.w / MAX_FIT_SCALE;
  const h = container.h / MAX_FIT_SCALE;
  return { x: viewBox.x - (w - viewBox.w) / 2, y: viewBox.y - (h - viewBox.h) / 2, w, h };
}
