/**
 * ShellContentPage —— 外壳内「标题 + 可选新建按钮 + 自滚动正文」这一类页面的共用骨架。
 *
 * 工作流管理、定时任务、设置区（模板管理 / Agent 配置中心）都是这个形态：
 * 顶栏左侧是页面标题，子页面经 Outlet context 的 setHeaderAction 注入顶栏右侧的主动作。
 */
import { Outlet } from 'react-router-dom';
import { useState } from 'react';

import { Tooltip } from '@douyinfe/semi-ui';
import { IconPlus } from '@douyinfe/semi-icons';

import { useDocumentTitle } from '../../hooks/use-document-title';
import { ServerConfigGuard } from '../../components/ServerConfigGuard';
import { ShellPage } from '../../components/app-shell';
import { CHAT } from '../../chat/theme';
import type { AdminOutletContext } from './AdminLayout';

type HeaderAction = Parameters<AdminOutletContext['setHeaderAction']>[0];

export const ShellContentPage = ({ title }: { title: string }) => {
  const [headerAction, setHeaderAction] = useState<HeaderAction>(null);
  const outletContext: AdminOutletContext = { setHeaderAction };
  useDocumentTitle(title);

  return (
    <ShellPage
      title={
        <h1
          style={{
            margin: 0,
            fontSize: 15,
            fontWeight: 600,
            letterSpacing: '-0.01em',
            color: CHAT.text,
          }}
        >
          {title}
        </h1>
      }
      actions={
        headerAction && (
          <Tooltip content={headerAction.label} position="bottom">
            <button
              type="button"
              onClick={headerAction.onClick}
              aria-label={headerAction.label}
              className="g-plain-btn is-primary"
              style={{ width: 30, height: 30, padding: 0 }}
            >
              <IconPlus />
            </button>
          </Tooltip>
        )
      }
      bodyStyle={{ display: 'block', overflowY: 'auto', background: CHAT.bg, padding: 24 }}
    >
      <ServerConfigGuard>
        <Outlet context={outletContext} />
      </ServerConfigGuard>
    </ShellPage>
  );
};

export default ShellContentPage;
