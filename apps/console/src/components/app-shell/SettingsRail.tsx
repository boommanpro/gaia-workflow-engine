/**
 * SettingsRail —— 设置二级区（/manage/*）的左栏：返回工作区 + 后台导航。
 *
 * 偏后台的能力（模板管理 / Agent 配置中心）收纳在这里；
 * 主导航（新建任务 / 工作流管理 / 项目）在应用态左栏 AppRail，两态互斥。
 */
import { Link, NavLink } from 'react-router-dom';
import React from 'react';

import { useLanguage, t } from '../../i18n';
import { CHAT } from '../../chat/theme';

export const SettingsRail: React.FC = () => {
  useLanguage();

  const items = [
    { label: t('admin.templates'), path: '/manage/templates' },
    { label: t('agent.config.title'), path: '/manage/agent-config' },
  ];

  return (
    <nav style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '0 8px' }}>
      <Link
        to="/chat"
        className="g-rail-item"
        style={{
          background: CHAT.hover,
          boxShadow: `inset 0 0 0 1px ${CHAT.line}`,
          marginBottom: 8,
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0, color: CHAT.textMuted }}
        >
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        <span>{t('shell.backToWorkspace')}</span>
      </Link>
      {items.map((item) => (
        <NavLink key={item.path} to={item.path} className="g-rail-item">
          <span>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
};

export default SettingsRail;
