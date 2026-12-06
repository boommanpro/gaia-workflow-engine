/**
 * 切会话「未保存」守卫判定回归（2026-12-06）：
 * 只有「正要离开的会话自己」的画布有未同步修改时才需要确认；
 * 归属别的会话 / 无归属（编辑器带回来的官方工作流）都是陈旧内容，切换会按归属清空，
 * 弹窗属于噪音 —— 这是用户反馈「切会话经常提示未保存」的根因。
 */
import { describe, expect, it } from 'vitest';

import { shouldConfirmSessionSwitch } from '../session-switch-guard';

const base = {
  prevSessionKey: 'sess-a',
  targetSessionKey: 'sess-b',
  canvasOwner: 'sess-a',
  streaming: false,
  hasUnsyncedChanges: true,
};

describe('shouldConfirmSessionSwitch', () => {
  it('离开的会话自己的画布有未同步修改 → 需要确认', () => {
    expect(shouldConfirmSessionSwitch(base)).toBe(true);
  });

  it('画布归属别的会话（旧内容残留）→ 不确认', () => {
    expect(shouldConfirmSessionSwitch({ ...base, canvasOwner: 'sess-c' })).toBe(false);
  });

  it('画布无归属（编辑器官方工作流带回）→ 不确认', () => {
    expect(shouldConfirmSessionSwitch({ ...base, canvasOwner: null })).toBe(false);
    expect(shouldConfirmSessionSwitch({ ...base, canvasOwner: undefined })).toBe(false);
  });

  it('深链刷新后 prevSessionKey 为空 → 不确认', () => {
    expect(shouldConfirmSessionSwitch({ ...base, prevSessionKey: null })).toBe(false);
  });

  it('内容与服务端一致（指纹相同）→ 不确认，即使脏标记曾置位', () => {
    expect(shouldConfirmSessionSwitch({ ...base, hasUnsyncedChanges: false })).toBe(false);
  });

  it('服务端流式运行中不打断', () => {
    expect(shouldConfirmSessionSwitch({ ...base, streaming: true })).toBe(false);
  });

  it('目标就是当前会话（URL 对齐重放）→ 不确认', () => {
    expect(shouldConfirmSessionSwitch({ ...base, targetSessionKey: 'sess-a' })).toBe(false);
  });
});
