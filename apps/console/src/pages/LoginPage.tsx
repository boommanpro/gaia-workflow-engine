/**
 * LoginPage —— 管理面登录页（2026-12-12 安全基线提案 A4）。
 *
 * 独立路由（无 AppShell）：gaia.auth.enabled=true 时任意 /api 401 会跳到这里。
 * 登录成功回跳 returnTo；enabled=false 时本页不可达（闸门只在 401 时触发）。
 * 视觉稿：prototype/security-baseline.html 视图 ①。
 */
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useEffect, useState } from 'react';

import { getApiBaseUrl } from '../utils/apiConfig';
import { useLanguage, t } from '../i18n';

const ACCENT = 'var(--g-accent)';
const LINE = 'var(--g-line)';
const SUB = 'var(--g-text-sub)';
const MUTED = 'var(--g-text-muted)';

export const LoginPage = () => {
  useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get('returnTo') || '/';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // 已登录（会话仍有效）直接回跳
  useEffect(() => {
    void (async () => {
      try {
        const resp = await fetch(`${getApiBaseUrl()}/auth/status`);
        const body = (await resp.json()) as { authenticated?: boolean };
        if (body?.authenticated) {
          navigate(returnTo, { replace: true });
        }
      } catch {
        // 后端不可达时留在登录页（提交时会给错误反馈）
      }
    })();
    // 仅挂载时检查一次会话状态
  }, []);

  const doLogin = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const resp = await fetch(`${getApiBaseUrl()}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const body = (await resp.json()) as {
        success?: boolean;
        message?: string;
        error?: string;
      };
      if (resp.ok && body?.success) {
        navigate(returnTo, { replace: true });
        return;
      }
      setError(body?.message || t('login.failed'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--g-bg-app)',
      }}
    >
      <div
        style={{
          width: 380,
          border: `1px solid ${LINE}`,
          borderRadius: 16,
          background: 'var(--g-bg-raised)',
          boxShadow: 'var(--g-panel-shadow)',
          padding: '34px 32px 28px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 9,
              background: ACCENT,
              color: 'var(--g-accent-fg)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: 14,
            }}
          >
            G
          </span>
          <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.01em' }}>Gaia</span>
        </div>
        <p style={{ color: MUTED, fontSize: 12.5, margin: '0 0 22px' }}>{t('login.subtitle')}</p>
        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'block', fontSize: 12.5, color: SUB, marginBottom: 6 }}>
            {t('login.username')}
          </label>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            style={{
              width: '100%',
              border: `1px solid ${LINE}`,
              borderRadius: 9,
              padding: '9px 12px',
              fontSize: 13.5,
              background: 'var(--g-bg)',
              color: 'var(--g-text)',
              outline: 'none',
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && username && password) void doLogin();
            }}
          />
        </div>
        <div style={{ marginBottom: 14 }}>
          <label style={{ display: 'block', fontSize: 12.5, color: SUB, marginBottom: 6 }}>
            {t('login.password')}
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            style={{
              width: '100%',
              border: `1px solid ${LINE}`,
              borderRadius: 9,
              padding: '9px 12px',
              fontSize: 13.5,
              background: 'var(--g-bg)',
              color: 'var(--g-text)',
              outline: 'none',
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && username && password) void doLogin();
            }}
          />
        </div>
        <div style={{ color: 'var(--g-danger)', fontSize: 12, minHeight: 16, marginBottom: 12 }}>
          {error}
        </div>
        <button
          type="button"
          onClick={() => void doLogin()}
          disabled={submitting || !username || !password}
          style={{
            width: '100%',
            border: 'none',
            background: ACCENT,
            color: 'var(--g-accent-fg)',
            padding: '10px 0',
            borderRadius: 10,
            fontSize: 14,
            fontWeight: 600,
            cursor: submitting || !username || !password ? 'not-allowed' : 'pointer',
            opacity: submitting || !username || !password ? 0.6 : 1,
          }}
        >
          {submitting ? t('login.submitting') : t('login.submit')}
        </button>
        <div
          style={{
            marginTop: 18,
            color: 'var(--g-text-faint)',
            fontSize: 11.5,
            textAlign: 'center',
            lineHeight: 1.7,
          }}
        >
          {t('login.footnote')}
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
