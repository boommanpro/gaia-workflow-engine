/**
 * 平台与快捷键修饰键。
 *
 * 应用级快捷键只认「本平台的主修饰键」：macOS 是 ⌘，其余是 Ctrl。
 * 不能写成 metaKey || ctrlKey —— macOS 文本框里 Ctrl+B（光标左移）、Ctrl+K（删到行尾）
 * 是系统自带的编辑键，会被应用快捷键抢走。
 */
export const isMac = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '');

/** 仅按下主修饰键（不带 Shift / Alt，也不带另一侧的 Ctrl / ⌘） */
export const isPrimaryModifier = (e: {
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean => {
  if (e.altKey || e.shiftKey) return false;
  return isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
};

/** 提示文案里的修饰键写法：⌘B / Ctrl+B */
export const modKeyLabel = (): string => (isMac() ? '⌘' : 'Ctrl+');
