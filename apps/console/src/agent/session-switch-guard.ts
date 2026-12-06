/**
 * 切会话「未保存」守卫的判定规则（纯函数，便于回归）。
 *
 * 历史问题：判定看的是「画布归属 ≠ 目标会话」，于是编辑器带回来的官方工作流画布
 * （归属 null 或别的会话）会在切会话时被反复提示「未保存」——那是陈旧内容，
 * 切换本来就会清掉，弹窗只是噪音。
 *
 * 现行规则：只有当「正要离开的这段会话自己」的画布存在未同步修改时才确认。
 */
export interface SessionSwitchGuardInput {
  /** 当前会话（正要离开的会话）；深链刷新后可能为 null */
  prevSessionKey: string | null;
  /** 目标会话 */
  targetSessionKey: string;
  /** 画布归属的会话 */
  canvasOwner: string | null | undefined;
  /** 服务端是否正在流式运行（此时不打断） */
  streaming: boolean;
  /** 本地是否有未同步到服务端草稿的修改（内容指纹判定） */
  hasUnsyncedChanges: boolean;
}

export function shouldConfirmSessionSwitch(input: SessionSwitchGuardInput): boolean {
  const { prevSessionKey, targetSessionKey, canvasOwner, streaming, hasUnsyncedChanges } = input;
  if (streaming) return false;
  if (!hasUnsyncedChanges) return false;
  if (prevSessionKey == null) return false;
  if (canvasOwner !== prevSessionKey) return false;
  return prevSessionKey !== targetSessionKey;
}
