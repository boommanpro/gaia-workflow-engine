/**
 * 未知地址兜底页：明确告诉用户「这个地址不存在」并给出去处，
 * 不再静默跳到对话页（那样输错地址、失效书签都得不到任何反馈）。
 */
import { Link, useLocation } from 'react-router-dom';
import React from 'react';

import { useLanguage, t } from '../i18n';
import { useDocumentTitle } from '../hooks/use-document-title';

export const NotFound: React.FC = () => {
  useLanguage();
  const { pathname } = useLocation();
  useDocumentTitle(t('shell.notFoundTitle'));

  return (
    <main
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: '0 24px',
        background: 'var(--g-bg)',
        color: 'var(--g-text)',
        textAlign: 'center',
      }}
    >
      <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{t('shell.notFoundTitle')}</h1>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--g-text-sub)' }}>
        {t('shell.notFoundDesc')}
      </p>
      <code
        style={{
          maxWidth: 560,
          fontSize: 12,
          color: 'var(--g-text-muted)',
          wordBreak: 'break-all',
        }}
      >
        {pathname}
      </code>
      <div style={{ display: 'flex', gap: 12, marginTop: 4 }}>
        <Link to="/chat" className="g-plain-btn is-primary">
          {t('shell.notFoundBack')}
        </Link>
        <Link to="/" className="g-plain-btn">
          {t('admin.returnHome')}
        </Link>
      </div>
    </main>
  );
};

export default NotFound;
