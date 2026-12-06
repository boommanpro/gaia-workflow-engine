/**
 * 浏览器页签标题：「[状态 · ]页面名 · Gaia」。
 *
 * 多开页签、历史记录、书签都靠它区分；状态前缀让切走的用户不用切回来就知道
 * AI 是否还在跑、是否在等自己回复、画布是否有未保存的修改。
 */
import { useEffect } from 'react';

import { t } from '../i18n';

const APP_NAME = 'Gaia';

export interface DocumentTitleState {
  /** 状态前缀，如「运行中」「待回复」 */
  status?: string | null;
  /** 有未保存修改：页面名前加 ● */
  unsaved?: boolean;
}

export const defaultDocumentTitle = (): string => `${APP_NAME} — ${t('title.default')}`;

export const formatDocumentTitle = (
  page?: string | null,
  state: DocumentTitleState = {}
): string => {
  const name = page?.trim();
  if (!name) return defaultDocumentTitle();
  const status = state.status?.trim();
  return `${status ? `${status} · ` : ''}${state.unsaved ? '● ' : ''}${name} · ${APP_NAME}`;
};

/** 页面挂载期间接管标题，卸载时还原为默认标题（跳转过程中不残留上一页的名字） */
export function useDocumentTitle(page?: string | null, state: DocumentTitleState = {}): void {
  const { status, unsaved } = state;
  useEffect(() => {
    document.title = formatDocumentTitle(page, { status, unsaved });
  }, [page, status, unsaved]);
  useEffect(
    () => () => {
      document.title = defaultDocumentTitle();
    },
    []
  );
}
