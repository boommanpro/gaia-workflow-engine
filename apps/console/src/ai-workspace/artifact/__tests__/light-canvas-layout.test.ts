/**
 * 产物面板预览的主轴方向与 fit 上限（2026-12-06 交互审查）：
 * 预览此前固定横排。默认面板 419×759（竖长），三节点直链横排时节点只有 103×26px、
 * 整行占画布高度 3%。契约：按「哪种排法 fit 得更大」选方向，横排（与编辑器同向）优先。
 */
import { describe, expect, it } from 'vitest';

import {
  MAX_FIT_SCALE,
  capViewBox,
  fitScaleOf,
  graphExtent,
  pickOrientation,
} from '../light-canvas-layout';

/** 默认右栏里的画布区（实测值） */
const PORTRAIT_PANEL = { w: 419, h: 759 };

describe('graphExtent', () => {
  it('横排：层数撑宽度，单层节点数撑高度', () => {
    expect(graphExtent(3, 1, 'horizontal')).toEqual({ w: 488, h: 86 });
  });

  it('竖排是横排的转置：层数撑高度，单层节点数撑宽度', () => {
    expect(graphExtent(3, 1, 'vertical')).toEqual({ w: 176, h: 218 });
    expect(graphExtent(4, 3, 'vertical')).toEqual({ w: 444, h: 284 });
  });
});

describe('pickOrientation', () => {
  it('竖长面板里的三节点直链：竖排（节点约为横排的 2.8 倍）', () => {
    expect(pickOrientation(3, 1, PORTRAIT_PANEL)).toBe('vertical');
    const horizontal = fitScaleOf(graphExtent(3, 1, 'horizontal'), PORTRAIT_PANEL);
    const vertical = fitScaleOf(graphExtent(3, 1, 'vertical'), PORTRAIT_PANEL);
    expect(horizontal).toBeCloseTo(0.859, 2);
    expect(vertical / horizontal).toBeGreaterThan(2.7);
  });

  it('竖长面板里的长链 / 带分支的图：同样竖排', () => {
    expect(pickOrientation(10, 1, PORTRAIT_PANEL)).toBe('vertical');
    expect(pickOrientation(4, 3, PORTRAIT_PANEL)).toBe('vertical');
  });

  it('横宽 / 方形面板：始终横排（与编辑器同向），哪怕竖排 fit 得更大', () => {
    expect(pickOrientation(3, 1, { w: 1200, h: 400 })).toBe('horizontal');
    const landscape = { w: 900, h: 500 };
    expect(fitScaleOf(graphExtent(6, 2, 'vertical'), landscape)).toBeGreaterThan(
      fitScaleOf(graphExtent(6, 2, 'horizontal'), landscape)
    );
    expect(pickOrientation(6, 2, landscape)).toBe('horizontal');
    expect(pickOrientation(6, 2, { w: 600, h: 600 })).toBe('horizontal');
  });

  it('竖长面板里两种排法差不多大时不切换：横排优先，避免来回跳', () => {
    // 单节点两种排法外包尺寸相同
    expect(pickOrientation(1, 1, PORTRAIT_PANEL)).toBe('horizontal');
    // 1 层 × 5 个并排的节点：竖排反而更宽，保持横排
    expect(pickOrientation(1, 5, PORTRAIT_PANEL)).toBe('horizontal');
  });

  it('容器尺寸未知或为 0：回落横排', () => {
    expect(pickOrientation(3, 1, null)).toBe('horizontal');
    expect(pickOrientation(3, 1, { w: 0, h: 759 })).toBe('horizontal');
  });
});

describe('capViewBox', () => {
  it('没超上限：原样返回', () => {
    const viewBox = { x: -28, y: -28, ...graphExtent(3, 1, 'vertical') };
    expect(capViewBox(viewBox, PORTRAIT_PANEL)).toBe(viewBox);
  });

  it('超上限：viewBox 等量扩开到容器同比例，内容仍居中，缩放恰为上限', () => {
    const wide = { w: 719, h: 759 };
    const viewBox = { x: -28, y: -28, ...graphExtent(1, 1, 'vertical') };
    expect(fitScaleOf(viewBox, wide)).toBeGreaterThan(MAX_FIT_SCALE);

    const capped = capViewBox(viewBox, wide);
    expect(fitScaleOf(capped, wide)).toBeCloseTo(MAX_FIT_SCALE, 5);
    expect(capped.x + capped.w / 2).toBeCloseTo(viewBox.x + viewBox.w / 2, 5);
    expect(capped.y + capped.h / 2).toBeCloseTo(viewBox.y + viewBox.h / 2, 5);
  });

  it('容器尺寸未知：不处理', () => {
    const viewBox = { x: 0, y: 0, w: 10, h: 10 };
    expect(capViewBox(viewBox, null)).toBe(viewBox);
  });
});
