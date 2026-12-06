/**
 * AutomationsLayout —— 定时任务中心页骨架（应用态一级页面，与 /workflows 同构）。
 *
 * 左栏 = 外壳布局路由提供的 AppRail；
 * 子页面（AutomationsManagement）通过 Outlet context 注入顶栏「新建」动作按钮。
 */
import { useLanguage, t } from '../../i18n';
import { ShellContentPage } from './ShellContentPage';

export const AutomationsLayout = () => {
  useLanguage();
  return <ShellContentPage title={t('admin.automations')} />;
};

export default AutomationsLayout;
