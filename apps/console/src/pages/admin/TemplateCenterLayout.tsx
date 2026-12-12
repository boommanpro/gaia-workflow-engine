/**
 * TemplateCenterLayout —— 模板中心页骨架（应用态一级页面，2026-12-12 模板中心提案）。
 * 形态与 WorkflowsLayout / AutomationsLayout 一致：ShellContentPage + Outlet 注入顶栏动作。
 */
import { useLanguage, t } from '../../i18n';
import { ShellContentPage } from './ShellContentPage';

export const TemplateCenterLayout = () => {
  useLanguage();
  return <ShellContentPage title={t('admin.templateCenter')} />;
};

export default TemplateCenterLayout;
