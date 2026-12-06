/**
 * 应用快捷键修饰键契约（2026-12-06 交互审查）：
 * 此前判定写成 metaKey || ctrlKey —— macOS 文本框里的 Ctrl+B（光标左移）、Ctrl+K（删到行尾）
 * 被应用快捷键抢走；带 Shift / Alt 的浏览器组合键也会误触发。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { isPrimaryModifier, modKeyLabel } from '../platform';

const keys = (over: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>>) => ({
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...over,
});

afterEach(() => vi.unstubAllGlobals());

describe('isPrimaryModifier', () => {
  it('macOS：只认 ⌘，Ctrl 留给系统文本编辑键', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    expect(isPrimaryModifier(keys({ metaKey: true }))).toBe(true);
    expect(isPrimaryModifier(keys({ ctrlKey: true }))).toBe(false);
    expect(modKeyLabel()).toBe('⌘');
  });

  it('Windows / Linux：只认 Ctrl', () => {
    vi.stubGlobal('navigator', { platform: 'Win32' });
    expect(isPrimaryModifier(keys({ ctrlKey: true }))).toBe(true);
    expect(isPrimaryModifier(keys({ metaKey: true }))).toBe(false);
    expect(modKeyLabel()).toBe('Ctrl+');
  });

  it('带 Shift / Alt 的组合不算（那是浏览器或系统自己的快捷键）', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    expect(isPrimaryModifier(keys({ metaKey: true, shiftKey: true }))).toBe(false);
    expect(isPrimaryModifier(keys({ metaKey: true, altKey: true }))).toBe(false);
    expect(isPrimaryModifier(keys({ metaKey: true, ctrlKey: true }))).toBe(false);
  });

  it('没按修饰键不算', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    expect(isPrimaryModifier(keys({}))).toBe(false);
  });
});
