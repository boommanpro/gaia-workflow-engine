/**
 * WorkflowsLayout —— 工作流管理页骨架（应用态一级页面）。
 *
 * 左栏 = 外壳布局路由提供的 AppRail（新建任务 / 工作流管理 / 定时任务 / 项目列表）；
 * 子页面（WorkflowManagement）通过 Outlet context 注入顶栏动作按钮（如新建）。
 */
import { useLanguage, t } from '../../i18n';
import { ShellContentPage } from './ShellContentPage';

export const WorkflowsLayout = () => {
  useLanguage();
  return <ShellContentPage title={t('admin.workflows')} />;
};

export default WorkflowsLayout;
