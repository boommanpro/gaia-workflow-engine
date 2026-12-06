/**
 * AdminLayout — 设置二级区（/manage/*）的页面骨架（对话优先 IA）。
 *
 * 左下角「设置」进入这里。左栏（返回工作区 + 后台导航）由外壳布局路由按所在区域切换为
 * SettingsRail；本组件只负责中区：页面标题 + 子页面经 Outlet context 注入的顶栏动作。
 */
import { useLocation } from 'react-router-dom';

import { useLanguage, t } from '../../i18n';
import { ShellContentPage } from './ShellContentPage';

/** 子页面注入顶栏动作按钮的 context 形状 */
export interface AdminOutletContext {
  setHeaderAction: (action: { label: string; onClick: () => void } | null) => void;
}

const getPageTitle = (pathname: string): string => {
  if (pathname.startsWith('/manage/templates')) return t('admin.templates');
  if (pathname.startsWith('/manage/agent-config')) return t('agent.config.title');
  return t('admin.title.default');
};

export const AdminLayout = () => {
  const location = useLocation();
  // 订阅语言切换，语言变化时触发重渲染
  useLanguage();
  return <ShellContentPage title={getPageTitle(location.pathname)} />;
};

export default AdminLayout;
