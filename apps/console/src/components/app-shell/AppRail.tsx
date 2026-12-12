/**
 * AppRail —— 应用态侧边栏（对话优先 IA）。
 *
 * 结构：【新建任务 / 工作流管理（同款导航行）】→【项目列表（任务按项目分组）】。
 * 新建任务不弹窗：直接进入空白任务（draft- 草稿会话），选项在欢迎页的
 * 「任务设置」面板里调，发出第一条消息时生效。
 * 偏后台的能力（模板管理 / Agent 配置中心）在左下角「设置」二级区，不在这里出现。
 */
import { NavLink, useHref, useLocation, useNavigate } from 'react-router-dom';
import React from 'react';

import { useLanguage, t } from '../../i18n';
import { getWorkflowOfSession } from '../../ai-workspace/session-scope';
import { useAgent } from '../../agent/AgentContext';
import { ProjectRail } from './ProjectRail';

/** 带加号的对话气泡：新建任务 */
const IconChatPlus: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    <path d="M12 7v6M9 10h6" />
  </svg>
);

const IconWorkflow: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="5" rx="1.5" />
    <rect x="14" y="13" width="7" height="8" rx="1.5" />
    <path d="M10 6.5h4M10 6.5a2 2 0 0 1 2 2v6a2 2 0 0 0 2 2" />
  </svg>
);

/** 定时任务：时钟 */
const IconSchedule: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.2 2" />
  </svg>
);

/** 模板中心：网格卡片 */
const IconTemplates: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <path d="M3 9h18M9 21V9" />
  </svg>
);

/** 审批中心：手掌（AI 干活、人拍板） */
const IconHandApproval: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M18 11V6a2 2 0 0 0-4 0v5" />
    <path d="M14 10V4a2 2 0 0 0-4 0v6" />
    <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
  </svg>
);

export const AppRail: React.FC = () => {
  useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const { createSession, sessions, currentSessionKey } = useAgent();
  /** 会话链接的真实地址（含 basename），供 ⌘ 点击新开页签 / 右键复制链接 */
  const chatBase = useHref('/chat');
  /** 只有对话页才高亮「当前会话」：在工作流管理等页面，高亮的应该只有那个导航项 */
  const onChatPage = location.pathname.startsWith('/chat');

  /**
   * 新建任务：建一个 draft- 草稿会话并跳到对话页。默认携带上一次对话的上下文——
   *   顶部入口：当前对话（若是真实会话）的项目 + 其绑定的工作流；
   *   项目 ⊕ ：该项目最近一次对话的工作流；
   * 选项在欢迎页「任务设置」可改，首条消息发送时才物化生效。
   */
  const startNewTask = (folderId: number | null) => {
    let ref = null;
    if (folderId != null) {
      ref = sessions.find((s) => s.folderId === folderId) || null;
    } else if (currentSessionKey && !currentSessionKey.startsWith('draft-')) {
      ref = sessions.find((s) => s.sessionKey === currentSessionKey) || null;
    }
    if (!ref) ref = sessions[0] || null;
    const resolvedFolder = folderId != null ? folderId : ref?.folderId ?? null;
    const inheritCode = ref ? getWorkflowOfSession(ref.sessionKey) : null;
    void createSession(undefined, {
      scope: resolvedFolder != null ? 'work' : 'chat',
      folderId: resolvedFolder,
      inheritWorkflowCode: inheritCode,
      navigateToDraft: true,
    });
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* 主导航：新建任务是动作（按钮）；工作流管理 / 定时任务是去处（真实链接，选中态由 NavLink 的 aria-current 驱动） */}
      <nav style={{ padding: '0 8px 10px', flexShrink: 0 }}>
        <button type="button" className="g-rail-item" onClick={() => startNewTask(null)}>
          <IconChatPlus />
          <span>{t('shell.newTask')}</span>
        </button>
        <NavLink to="/workflows" className="g-rail-item">
          <IconWorkflow />
          <span>{t('admin.workflows')}</span>
        </NavLink>
        <NavLink to="/automations" className="g-rail-item">
          <IconSchedule />
          <span>{t('admin.automations')}</span>
        </NavLink>
        <NavLink to="/templates" className="g-rail-item">
          <IconTemplates />
          <span>{t('admin.templateCenter')}</span>
        </NavLink>
        <NavLink to="/approvals" className="g-rail-item">
          <IconHandApproval />
          <span>{t('admin.approvals')}</span>
        </NavLink>
      </nav>

      {/* 项目列表（任务按项目分组） */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <ProjectRail
          sessionHref={(key) => `${chatBase}/${key}`}
          highlightCurrent={onChatPage}
          onSelect={(key) => {
            // 审计 A45：已在目标会话地址时不重复压栈（同路径 navigate 会产生无谓的历史记录）
            if (location.pathname !== `/chat/${key}`) {
              navigate(`/chat/${key}`);
            }
          }}
          onNewTask={startNewTask}
        />
      </div>
    </div>
  );
};

export default AppRail;
