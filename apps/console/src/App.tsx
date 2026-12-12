import { Routes, Route, Navigate, Link, useLocation, useParams } from 'react-router-dom';
import { Component, type ErrorInfo, type ReactNode } from 'react';
// 审计 A35：ErrorBoundary 挂 location key —— 路由切换即复位，崩溃页不再黏住后续导航

import { Releases } from './pages/Releases';
import { NotFound } from './pages/NotFound';
import { LoginPage } from './pages/LoginPage';
import { LandingPage } from './pages/LandingPage';
import { Home } from './pages/Home';
import { AppChatPage } from './pages/app/AppChatPage';
import { WorkflowsLayout } from './pages/admin/WorkflowsLayout';
import { WorkflowManagement } from './pages/admin/WorkflowManagement';
import { TemplateCenterPage } from './pages/admin/TemplateCenterPage';
import { TemplateCenterLayout } from './pages/admin/TemplateCenterLayout';
import { AutomationsManagement } from './pages/admin/AutomationsManagement';
import { AutomationsLayout } from './pages/admin/AutomationsLayout';
import { ApprovalsCenter } from './pages/admin/ApprovalsCenter';
import { AgentConfigManagement } from './pages/admin/AgentConfigManagement';
import { AdminLayout } from './pages/admin/AdminLayout';
import { t } from './i18n';
import { Editor, TemplateEditor } from './editor';
import ScrollPage from './components/ScrollPage';
import { ModalSweeper } from './components/safe-modal';
import { AppShellLayout } from './components/app-shell';
import { AiWorkspace } from './ai-workspace';
import { AgentProvider } from './agent';

/** 路由级兜底：任何页面组件崩溃时给出错误提示和出路，绝不整页白屏。
 *  审计 A35：resetKey（pathname）变化时复位崩溃态——此前崩溃页黏住所有后续导航。 */
class RouteErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[app] route crashed:', error, info);
  }

  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            background: 'var(--g-bg)',
            color: 'var(--g-text)',
          }}
        >
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{t('shell.crashTitle')}</h1>
          <div
            style={{
              maxWidth: 640,
              color: 'var(--g-text-muted)',
              fontSize: 12,
              fontFamily: 'monospace',
              wordBreak: 'break-all',
              textAlign: 'center',
              padding: '0 24px',
            }}
          >
            {String(this.state.error?.message || this.state.error)}
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <button
              type="button"
              className="g-plain-btn is-primary"
              onClick={() => window.location.reload()}
            >
              {t('shell.crashReload')}
            </button>
            {/* 站内链接走路由（带 basename，子路径部署也回得去）；点击即换路由，崩溃态随 resetKey 复位 */}
            <Link to="/" className="g-plain-btn">
              {t('shell.crashHome')}
            </Link>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/** 旧地址 /c/:sessionKey → 新地址 /chat/:sessionKey */
const LegacyChatRedirect = () => {
  const { sessionKey } = useParams<{ sessionKey: string }>();
  return <Navigate to={sessionKey ? `/chat/${sessionKey}` : '/chat'} replace />;
};

/** 旧地址 /admin/* → 新地址：工作流管理是应用态一级页面 /workflows，其余进设置区 /manage/* */
const LegacyAdminRedirect = () => {
  const { pathname } = useLocation();
  const next = pathname.replace(/^\/admin\/workflows/, '/workflows').replace(/^\/admin/, '/manage');
  return <Navigate to={next} replace />;
};

/** 旧地址 /work/c/:sessionKey → 统一任务地址 /chat/:sessionKey（Chat/Work 双 scope 已合并） */
const LegacyWorkRedirect = () => {
  const { sessionKey } = useParams<{ sessionKey: string }>();
  return <Navigate to={sessionKey ? `/chat/${sessionKey}` : '/chat'} replace />;
};

/**
 * 路由表 —— 对话优先 IA：
 *
 *   /                    产品宣传首页（大输入框直通对话 + 管理入口）
 *   /chat, /chat/:sessionKey     对话主页（任务即会话，项目分组的入口在左栏 AppRail）
 *   /workflows                   工作流管理（应用态一级页面：打开编辑器 / 更多低频操作）
 *   /automations                 定时任务中心（应用态一级页面：定时场景自动调用工作流）
 *   /manage/*                    设置二级区（模板管理 / Agent 配置中心；左下角「设置」进入）
 *   /editor/:workflowCode        专家模式 · 画布主位（工具页，无内嵌对话）
 *
 *   /releases          版本记录
 *
 * 注意：任何新增的前端路由都不要以 /api 开头。
 * 开发服务器把 /api 前缀代理到了后端（rsbuild.config.ts 的 proxy），
 * 以 /api 开头的前端路由会被代理吞掉直接命中后端，页面报 Whitelabel 404。
 */
function App() {
  const location = useLocation();
  return (
    <AgentProvider>
      {/* 100% 而非 100vw/100vh：vw 含滚动条宽度（常显滚动条的系统会横向溢出），vh 在移动端含地址栏 */}
      <div style={{ width: '100%', height: '100%', overflow: 'hidden' }}>
        {/* 审计 A1：清理 animationend 竞态下未卸载的 Modal 遮罩（兜底，主修复是 motion=false） */}
        <ModalSweeper />
        {/* 审计 A35：resetKey=pathname —— 崩溃状态随路由切换复位，不重挂子树 */}
        <RouteErrorBoundary resetKey={location.pathname}>
          <Routes>
            {/* 产品宣传首页 */}
            <Route path="/" element={<LandingPage />} />

            {/* 对话应用（对话运行面：和已发布工作流对话；无外壳极简布局，2026-12-12 提案） */}
            <Route path="/app" element={<AppChatPage />} />
            <Route path="/app/:workflowCode" element={<AppChatPage />} />

            {/* 管理面登录（无外壳；仅 gaia.auth.enabled=true 的部署可达，401 闸门跳转进来） */}
            <Route path="/login" element={<LoginPage />} />

            {/* 应用外壳（左栏 / 顶栏 / 右栏）只挂载一次：下面这些页面切换时外壳不重建 */}
            <Route element={<AppShellLayout />}>
              {/* 对话主页（任务即会话） */}
              <Route path="/chat" element={<AiWorkspace />} />
              <Route path="/chat/:sessionKey" element={<AiWorkspace />} />

              {/* 工作流管理（应用态一级页面） */}
              <Route path="/workflows" element={<WorkflowsLayout />}>
                <Route index element={<WorkflowManagement />} />
              </Route>

              {/* 定时任务中心（应用态一级页面：定时场景自动调用工作流） */}
              <Route path="/automations" element={<AutomationsLayout />}>
                <Route index element={<AutomationsManagement />} />
              </Route>

              {/* 审批中心（HITL：审批节点挂起的工作流在此决策续跑，2026-12-12 提案） */}
              <Route path="/approvals" element={<ApprovalsCenter />} />

              {/* 模板中心（应用态一级页面：内置 + 用户模板浏览/使用/分享，2026-12-12 提案） */}
              <Route path="/templates" element={<TemplateCenterLayout />}>
                <Route index element={<TemplateCenterPage />} />
              </Route>

              {/* 设置二级区（偏后台的能力；左下角「设置」进入）。
                  模板管理已归一到模板中心（2026-12-12）：旧地址与 /manage 索引重定向，书签不失效 */}
              <Route path="/manage" element={<AdminLayout />}>
                <Route index element={<Navigate to="/templates" replace />} />
                <Route path="templates" element={<Navigate to="/templates" replace />} />
                <Route path="agent-config" element={<AgentConfigManagement />} />
              </Route>
            </Route>

            {/* 旧地址重定向 */}
            <Route path="/c/:sessionKey" element={<LegacyChatRedirect />} />
            <Route path="/work" element={<Navigate to="/chat" replace />} />
            <Route path="/work/c/:sessionKey" element={<LegacyWorkRedirect />} />
            <Route path="/admin/*" element={<LegacyAdminRedirect />} />

            {/* 内容页 */}
            <Route
              path="/preview"
              element={
                <ScrollPage>
                  <Home />
                </ScrollPage>
              }
            />
            <Route
              path="/releases"
              element={
                <ScrollPage>
                  <Releases />
                </ScrollPage>
              }
            />

            {/* 专家模式 */}
            <Route path="/editor" element={<Editor />} />
            <Route path="/editor/:workflowCode" element={<Editor />} />
            <Route path="/template-editor/:templateCode" element={<TemplateEditor />} />

            {/* 未知地址：明确的 404 页（不再静默跳到对话页） */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </RouteErrorBoundary>
      </div>
    </AgentProvider>
  );
}

export default App;
