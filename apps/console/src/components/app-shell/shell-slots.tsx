/**
 * 外壳插槽 —— 页面往「常驻外壳」里填内容的唯一通道。
 *
 * AppShell 作为布局路由只挂载一次（左栏、面板宽度、全局搜索都不随路由切换重建），
 * 各页面用 <ShellPage> 声明自己的顶栏标题 / 顶栏动作 / 右栏内容：
 * 这三块通过 portal 渲染进外壳预留的容器，正文留在原位（外壳的 <main> 里）。
 */
import { createPortal } from 'react-dom';
import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';

/** 页面告知外壳的右栏状态（开合由页面自己掌管） */
export interface ShellPageState {
  inspectorAvailable: boolean;
  inspectorOpen: boolean;
  toggleInspector: () => void;
  /**
   * 本次展开是否是自动展开（产物到达时页面代用户打开）。
   * 自动展开跳过宽度动画：滑入会把对话列挤窄、画布容器尺寸连续变化，
   * 而用户并没有触发这次「打开」，看起来就是一次无故的抖动。
   */
  inspectorAutoOpen?: boolean;
}

export interface ShellSlots {
  titleEl: HTMLElement | null;
  actionsEl: HTMLElement | null;
  inspectorEl: HTMLElement | null;
  setPage: (state: ShellPageState | null) => void;
}

export const ShellSlotsContext = createContext<ShellSlots | null>(null);

export interface ShellPageProps {
  /** 顶栏左侧标题区（页面主标题请用 <h1>） */
  title?: React.ReactNode;
  /** 顶栏右侧动作区 */
  actions?: React.ReactNode;
  /** 正文 */
  children: React.ReactNode;
  /** 正文容器额外样式（如管理页的内边距 + 自身滚动） */
  bodyStyle?: React.CSSProperties;
  /** 右栏内容；收起时可以传 undefined，但 inspectorAvailable 要保持 true 以保留展开按钮 */
  inspector?: React.ReactNode;
  /** 本页是否有右栏 */
  inspectorAvailable?: boolean;
  /** 右栏是否展开 */
  inspectorOpen?: boolean;
  /** 本次展开由页面自动触发（产物到达）：外壳据此跳过宽度动画 */
  inspectorAutoOpen?: boolean;
  /** 顶栏按钮 / 快捷键 / 拖到阈值折叠时调用 */
  onToggleInspector?: () => void;
}

export const ShellPage: React.FC<ShellPageProps> = ({
  title,
  actions,
  children,
  bodyStyle,
  inspector,
  inspectorAvailable = false,
  inspectorOpen = false,
  inspectorAutoOpen = false,
  onToggleInspector,
}) => {
  const slots = useContext(ShellSlotsContext);
  if (!slots) throw new Error('ShellPage 必须渲染在 AppShell 内');
  const { titleEl, actionsEl, inspectorEl, setPage } = slots;

  // 回调放 ref：外壳拿到的是稳定函数，页面每次渲染换新闭包也不会让外壳重渲染
  const toggleRef = useRef(onToggleInspector);
  toggleRef.current = onToggleInspector;
  const toggleInspector = useCallback(() => toggleRef.current?.(), []);

  useEffect(() => {
    setPage({ inspectorAvailable, inspectorOpen, inspectorAutoOpen, toggleInspector });
  }, [setPage, inspectorAvailable, inspectorOpen, inspectorAutoOpen, toggleInspector]);
  useEffect(() => () => setPage(null), [setPage]);

  return (
    <>
      {titleEl && createPortal(title, titleEl)}
      {actionsEl && createPortal(actions, actionsEl)}
      {inspectorEl && createPortal(inspector, inspectorEl)}
      <div
        style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', ...bodyStyle }}
      >
        {children}
      </div>
    </>
  );
};
