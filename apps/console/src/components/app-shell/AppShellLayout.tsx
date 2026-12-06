/**
 * AppShellLayout —— 外壳布局路由。
 *
 * /chat、/workflows、/automations、/manage/* 都挂在这一个布局下：
 * 外壳只挂载一次，路由切换只换中区内容（<Outlet />）与页面插槽，
 * 左栏的滚动位置、展开态、面板宽度都不会因为换页而重建。
 * 左栏内容按所在区域二选一：设置区是 SettingsRail，其余是 AppRail。
 */
import { Outlet, useLocation } from 'react-router-dom';
import React from 'react';

import { SettingsRail } from './SettingsRail';
import { AppShell } from './AppShell';
import { AppRail } from './AppRail';

export const AppShellLayout: React.FC = () => {
  const { pathname } = useLocation();
  const inSettings = pathname.startsWith('/manage');
  return (
    <AppShell rail={inSettings ? <SettingsRail /> : <AppRail />}>
      <Outlet />
    </AppShell>
  );
};

export default AppShellLayout;
