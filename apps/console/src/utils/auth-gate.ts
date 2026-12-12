/**
 * 管理面登录的前端闸门（2026-12-12 安全基线提案 A4）：
 * 401 UNAUTHORIZED → 跳 /login?returnTo=...；登录成功后回跳。
 * 两个 API client（workflow-api / agent/api）共用本帮助函数，不各自复制跳转逻辑。
 */
export const handleUnauthorized = (): void => {
  if (typeof window === 'undefined') return;
  const { pathname, search } = window.location;
  if (pathname.startsWith('/login') || pathname === '/') return;
  const returnTo = encodeURIComponent(pathname + search);
  window.location.href = `/login?returnTo=${returnTo}`;
};

/** 401 且响应体标记 UNAUTHORIZED（AuthInterceptor 专有码）才算登录闸门 */
export const isUnauthorizedGate = async (response: Response): Promise<boolean> => {
  if (response.status !== 401) return false;
  try {
    const body = (await response.clone().json()) as { code?: string };
    return body?.code === 'UNAUTHORIZED';
  } catch {
    return false;
  }
};
