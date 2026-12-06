/**
 * 全站共用的顶部导航（首页 / API 文档等走这一个）。
 *
 * 两种形态：
 *  1) 常规站点页（文档等）：导航为站点入口（管理后台）；
 *  2) 首页：传入 `tabs`，把「对话 / 在线演示 / 发布日志」直接作为顶部 tab，
 *     站点入口（管理后台）移到右侧保留。
 *
 * 右侧统一挂载服务端连接状态灯，桌面端横向展开，移动端折叠为抽屉。
 */
import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLanguage, t } from '../i18n';
import { useThemeMode } from '../chat/theme';
import { ConnectionStatus } from './ConnectionStatus';
import { publicPath } from '../utils/public-path';

/**
 * 常规站点入口。
 * 「预览」「API 文档」「调用看板」不再是独立站点页：在线演示/发布日志收进首页 tab，
 * API 文档收敛到工作流管理行内按钮，这里只保留管理后台。
 */
const LINKS: { key: string; path: string }[] = [
  { key: 'landing.admin', path: '/workflows' },
];

/** 品牌标识：orbit+字标横排组合标识，与 /workflows 左上角（AppShell RailBrand）一致；暗色主题用反白版 */
const BrandMark: React.FC = () => {
  const mode = useThemeMode();
  return (
    <img
      src={publicPath(mode === 'dark' ? 'logo-lockup-dark.svg' : 'logo-lockup.svg')}
      alt="Gaia"
      style={{ height: 32, width: 'auto', display: 'block' }}
    />
  );
};

/** 仓库地址（首页右上角 GitHub 入口） */
const REPO_URL = 'https://github.com/boommanpro/gaia-workflow-engine';

/** GitHub 标记（octicon 路径，fill=currentColor 跟随主题文字色） */
const GitHubMark: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.41-5.25 5.69.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5Z" />
  </svg>
);

export const ContentTopNav: React.FC<{
  /** 当前高亮的路径；不传则按 location 自动判断 */
  active?: string;
  /** 是否显示「开始对话」CTA；首页自身不需要 */
  showCta?: boolean;
  /** 首页 tab 模式：把 tabs 作为顶部导航（对话 / 在线演示 / 发布日志） */
  tabs?: { key: string; labelKey: string }[];
  /** 当前选中的 tab key */
  activeTab?: string;
  /** tab 切换回调 */
  onTabChange?: (key: string) => void;
}> = ({ active, showCta = true, tabs, activeTab, onTabChange }) => {
  useLanguage();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  const isActive = (path: string) => active === path || location.pathname.startsWith(path);
  const hasTabs = !!tabs && tabs.length > 0;

  return (
    <header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        background: 'color-mix(in srgb, var(--g-bg) 92%, transparent)',
        backdropFilter: 'blur(12px)',
        borderBottom: '1px solid var(--g-line)',
      }}
    >
      <div className="mx-auto flex h-[60px] max-w-[1200px] items-center justify-between px-4 sm:px-6">
        <Link to="/" style={{ display: 'inline-block', cursor: 'pointer' }}>
          <BrandMark />
        </Link>

        {/* 桌面端：首页为顶部 tab，站点页为常规导航 */}
        <nav className="hidden items-center gap-1 md:flex">
          {hasTabs
            ? tabs!.map((tb) => (
                <button
                  key={tb.key}
                  onClick={() => onTabChange?.(tb.key)}
                  className="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors"
                  style={{
                    color: activeTab === tb.key ? 'var(--g-text)' : 'var(--g-text-sub)',
                    background: activeTab === tb.key ? 'var(--g-bg-hover)' : 'transparent',
                  }}
                >
                  {t(tb.labelKey)}
                </button>
              ))
            : LINKS.map((l) => (
                <Link
                  key={l.path}
                  to={l.path}
                  className="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors"
                  style={{
                    color: isActive(l.path) ? 'var(--g-text)' : 'var(--g-text-sub)',
                    background: isActive(l.path) ? 'var(--g-bg-hover)' : 'transparent',
                    border: `1px solid ${
                      isActive(l.path) ? 'var(--g-accent-border)' : 'var(--g-line)'
                    }`,
                  }}
                >
                  {t(l.key)}
                </Link>
              ))}
        </nav>

        <div className="flex items-center gap-2">
          {/* 仓库入口：放在站点入口（管理后台）左侧 */}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer noopener"
            aria-label="GitHub 仓库"
            title="GitHub"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--g-line)] text-[var(--g-text-body)] transition-colors hover:bg-[var(--g-bg-hover)]"
          >
            <GitHubMark />
          </a>
          {/* 首页 tab 模式下，站点入口移到右侧 */}
          {hasTabs && (
            <nav className="hidden items-center gap-1 md:flex">
              {LINKS.map((l) => (
                <Link
                  key={l.path}
                  to={l.path}
                  className="rounded-lg px-3.5 py-2 text-sm font-medium transition-colors"
                  style={{
                    color: isActive(l.path) ? 'var(--g-text)' : 'var(--g-text-sub)',
                    background: isActive(l.path) ? 'var(--g-bg-hover)' : 'transparent',
                    border: `1px solid ${
                      isActive(l.path) ? 'var(--g-accent-border)' : 'var(--g-line)'
                    }`,
                  }}
                >
                  {t(l.key)}
                </Link>
              ))}
            </nav>
          )}
          {showCta && (
            <Link
              to="/"
              className="hidden rounded-lg px-3 py-1.5 text-sm font-medium sm:block"
              style={{ background: 'var(--g-accent)', color: 'var(--g-accent-fg)' }}
            >
              {t('landing.workspace')}
            </Link>
          )}
          <ConnectionStatus />
          {/* 移动端抽屉开关 */}
          <button
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--g-line)] text-[var(--g-text-body)] md:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-label="menu"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="4" y1="7" x2="20" y2="7" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="17" x2="20" y2="17" />
            </svg>
          </button>
        </div>
      </div>

      {/* 移动端下拉抽屉：首页展示 tabs，站点页展示常规导航 */}
      {open && (
        <div className="border-t border-[var(--g-line)] bg-[var(--g-bg)] px-4 py-2 md:hidden">
          {hasTabs &&
            tabs!.map((tb) => (
              <button
                key={tb.key}
                onClick={() => {
                  onTabChange?.(tb.key);
                  setOpen(false);
                }}
                className="block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium"
                style={{
                  color: activeTab === tb.key ? 'var(--g-text)' : 'var(--g-text-body)',
                  background: activeTab === tb.key ? 'var(--g-bg-hover)' : 'transparent',
                }}
              >
                {t(tb.labelKey)}
              </button>
            ))}
          {LINKS.map((l) => (
            <Link
              key={l.path}
              to={l.path}
              onClick={() => setOpen(false)}
              className="block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium"
              style={{
                color: isActive(l.path) ? 'var(--g-text)' : 'var(--g-text-body)',
                background: isActive(l.path) ? 'var(--g-bg-hover)' : 'transparent',
              }}
            >
              {t(l.key)}
            </Link>
          ))}
          {showCta && (
            <Link
              to="/"
              onClick={() => setOpen(false)}
              className="mt-1 block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium"
              style={{ background: 'var(--g-accent)', color: 'var(--g-accent-fg)' }}
            >
              {t('landing.workspace')}
            </Link>
          )}
        </div>
      )}
    </header>
  );
};

export default ContentTopNav;
