/**
 * AppShell —— 全站统一外壳（三区），作为布局路由只挂载一次。
 *
 * 布局：【左栏 Rail】｜【中区（TopBar + 内容）】｜【右栏 Inspector】
 *
 * 左栏内容由布局路由决定（应用态 AppRail / 设置区 SettingsRail）；
 * 顶栏标题、顶栏动作、右栏内容由各页面经 <ShellPage> 的插槽填入（见 shell-slots）。
 * 路由切换时外壳不重建：左栏滚动位置、面板宽度、搜索面板状态都原样保留。
 *
 * 折叠与快捷键（Codex 一致；主修饰键 macOS 为 ⌘，其余为 Ctrl）：
 *   · 主修饰键 + B      左栏隐藏 / 唤回（PanelLeft 图标）
 *   · 主修饰键 + .      右栏展开 / 收起（PanelRight 图标）
 *   · 主修饰键 + K      全局搜索开 / 关
 *   · 拖拽左右分隔线    调整宽度；拖到很窄即折叠；双击恢复默认；聚焦后可用 ← → 调整
 * 折叠状态与面板宽度持久化到 localStorage。
 *
 * 窄屏（视口 < NARROW_BREAKPOINT）：左右栏改为浮在内容之上的抽屉，默认收起，
 * 不再挤占中区；此时的开合是临时态，不改写用户在宽屏下的折叠偏好。
 */
import { Link, useLocation } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Tooltip } from '@douyinfe/semi-ui';
import { IconSearch } from '@douyinfe/semi-icons';

import { publicPath } from '../../utils/public-path';
import { isPrimaryModifier, modKeyLabel } from '../../utils/platform';
import { useLanguage, t } from '../../i18n';
import { CHAT, useThemeMode } from '../../chat/theme';
import { UserMenu } from './UserMenu';
import { ShellSlotsContext, type ShellPageState, type ShellSlots } from './shell-slots';
import { IconPanelLeft, IconPanelRight } from './icons';
import { GlobalSearch } from './GlobalSearch';

const RAIL_DEFAULT_WIDTH = 252;
const RAIL_MIN_WIDTH = 180;
const RAIL_MAX_WIDTH = 440;
/** 拖拽到该宽度以下即折叠 */
const RAIL_COLLAPSE_WIDTH = 150;

const INSPECTOR_DEFAULT_WIDTH = 420;
const INSPECTOR_MIN_WIDTH = 300;
const INSPECTOR_MAX_WIDTH = 720;
/** 拖拽到该宽度以下即折叠 */
const INSPECTOR_COLLAPSE_WIDTH = 260;

/** 视口窄于此值时左右栏改为抽屉 */
export const NARROW_BREAKPOINT = 900;
/** 宽屏下中区至少保留的宽度：右栏会让出空间，不把对话挤成一条缝 */
const CENTER_MIN_WIDTH = 360;
/** 方向键调整分隔线的步长 */
const KEYBOARD_RESIZE_STEP = 16;

/** 拖拽热区宽度（跨在分界线两侧），与 index.css 的 .g-resize-handle 同值 */
const HANDLE_SIZE = 7;

/** 顶栏高度（含底边线）。右栏面板的头部也用它，三栏的头部底线才在同一水平线上 */
export const TOPBAR_HEIGHT = 52;
const RAIL_STORAGE_KEY = 'gaia.appshell.railHidden';
const RAIL_WIDTH_KEY = 'gaia.appshell.railWidth';
const INSPECTOR_WIDTH_KEY = 'gaia.appshell.inspectorWidth';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const readStoredNumber = (key: string, fallback: number): number => {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
};

const writeStored = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
};

const useViewportWidth = (): number => {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
};

/**
 * 收起的面板要整体退出 Tab 序列与读屏树：visibility 负责前者，inert 兜底后者。
 * （React 18 的类型里还没有 inert，按原生属性透传。）
 */
const hiddenPanelProps = (hidden: boolean): Record<string, string | undefined> => ({
  inert: hidden ? '' : undefined,
});

export interface AppShellProps {
  /** 左栏主体（应用态导航 + 项目列表 / 设置区导航） */
  rail: React.ReactNode;
  /** 中区内容：通常是 <Outlet />，页面内部用 <ShellPage> 填充顶栏与右栏 */
  children: React.ReactNode;
}

/** 顶栏 / 左栏通用的小图标按钮 */
const IconButton: React.FC<{
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, onClick, children }) => (
  <Tooltip content={label} position="bottom">
    <button type="button" className="g-icon-btn" onClick={onClick} aria-label={label}>
      {children}
    </button>
  </Tooltip>
);

/**
 * 面板伸缩把手：拖拽调整宽度，双击恢复默认；聚焦后 ← → 调整、Enter 恢复默认。
 * 热区跨在分界线两侧（通过 left/right 定位由调用方给出），不占据布局空间。
 */
const ResizeHandle: React.FC<{
  /** 定位：left 或 right 的具体像素值 */
  position: React.CSSProperties;
  label: string;
  value: number;
  min: number;
  max: number;
  onPointerDown: (e: React.PointerEvent) => void;
  onReset: () => void;
  /** 方向键调整：dx > 0 表示分隔线向右移动 */
  onNudge: (dx: number) => void;
}> = ({ position, label, value, min, max, onPointerDown, onReset, onNudge }) => {
  const lastDownRef = useRef(0);
  // 在 pointerdown 里自行判断双击：比 dblclick 可靠（不受 preventDefault / 事件合成影响）
  const handlePointerDown = (e: React.PointerEvent) => {
    const now = Date.now();
    if (now - lastDownRef.current < 300) {
      lastDownRef.current = 0;
      onReset();
      return;
    }
    lastDownRef.current = now;
    onPointerDown(e);
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onNudge(-KEYBOARD_RESIZE_STEP);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onNudge(KEYBOARD_RESIZE_STEP);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onReset();
    }
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      title={label}
      className="g-resize-handle"
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      style={position}
    />
  );
};

export const AppShell: React.FC<AppShellProps> = ({ rail, children }) => {
  useLanguage();
  const themeMode = useThemeMode();
  const { pathname } = useLocation();
  const viewportWidth = useViewportWidth();
  const narrow = viewportWidth < NARROW_BREAKPOINT;

  const [railHidden, setRailHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem(RAIL_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  /** 窄屏抽屉态的左栏开合（临时态，不持久化） */
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [railWidth, setRailWidth] = useState<number>(() =>
    clamp(readStoredNumber(RAIL_WIDTH_KEY, RAIL_DEFAULT_WIDTH), RAIL_MIN_WIDTH, RAIL_MAX_WIDTH)
  );
  const [inspectorWidth, setInspectorWidth] = useState<number>(() =>
    clamp(
      readStoredNumber(INSPECTOR_WIDTH_KEY, INSPECTOR_DEFAULT_WIDTH),
      INSPECTOR_MIN_WIDTH,
      INSPECTOR_MAX_WIDTH
    )
  );
  /** 正在拖拽哪一侧；拖拽时关闭宽度过渡，保证跟手 */
  const [dragging, setDragging] = useState<'rail' | 'inspector' | null>(null);

  // ---------- 页面插槽 ----------
  const [titleEl, setTitleEl] = useState<HTMLElement | null>(null);
  const [actionsEl, setActionsEl] = useState<HTMLElement | null>(null);
  const [inspectorEl, setInspectorEl] = useState<HTMLElement | null>(null);
  const [page, setPageState] = useState<ShellPageState | null>(null);
  const setPage = useCallback((next: ShellPageState | null) => {
    setPageState((prev) =>
      prev &&
      next &&
      prev.inspectorAvailable === next.inspectorAvailable &&
      prev.inspectorOpen === next.inspectorOpen &&
      prev.inspectorAutoOpen === next.inspectorAutoOpen &&
      prev.toggleInspector === next.toggleInspector
        ? prev
        : next
    );
  }, []);
  const slots = useMemo<ShellSlots>(
    () => ({ titleEl, actionsEl, inspectorEl, setPage }),
    [titleEl, actionsEl, inspectorEl, setPage]
  );

  useEffect(() => writeStored(RAIL_STORAGE_KEY, railHidden ? '1' : '0'), [railHidden]);
  useEffect(() => writeStored(RAIL_WIDTH_KEY, String(railWidth)), [railWidth]);
  useEffect(() => writeStored(INSPECTOR_WIDTH_KEY, String(inspectorWidth)), [inspectorWidth]);

  // 抽屉是「去某处」的临时面板：换了页面或回到宽屏就收起
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname, narrow]);

  const hasInspector = page?.inspectorAvailable ?? false;
  const showInspector = hasInspector && (page?.inspectorOpen ?? false);
  const toggleInspector = page?.toggleInspector;
  /** 自动展开（产物到达）不播宽度动画：这次「打开」不是用户动作，滑入会挤窄对话列 */
  const inspectorAutoOpen = showInspector && (page?.inspectorAutoOpen ?? false);
  const railVisible = narrow ? drawerOpen : !railHidden;

  const toggleRail = useCallback(() => {
    if (narrow) setDrawerOpen((v) => !v);
    else setRailHidden((v) => !v);
  }, [narrow]);

  // 从宽屏缩到窄屏的那一刻，已展开的右栏会变成盖住正文的抽屉——先收起，要看再手动打开
  const wasNarrowRef = useRef(narrow);
  useEffect(() => {
    if (narrow && !wasNarrowRef.current && showInspector) toggleInspector?.();
    wasNarrowRef.current = narrow;
  }, [narrow, showInspector, toggleInspector]);

  // 快捷键：主修饰键 + B 左栏 / . 右栏 / K 搜索；窄屏 Esc 收起抽屉
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && narrow && drawerOpen && !searchOpen) {
        setDrawerOpen(false);
        return;
      }
      if (!isPrimaryModifier(e)) return;
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        toggleRail();
      } else if (key === '.') {
        if (!toggleInspector) return;
        e.preventDefault();
        toggleInspector();
      } else if (key === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [narrow, drawerOpen, searchOpen, toggleRail, toggleInspector]);

  // ---------- 实际生效的宽度 ----------
  const railWidthPx = narrow ? Math.min(railWidth, viewportWidth - 56) : railWidth;
  const inspectorWidthPx = narrow
    ? Math.min(inspectorWidth, viewportWidth)
    : Math.max(
        INSPECTOR_MIN_WIDTH,
        Math.min(inspectorWidth, viewportWidth - (railVisible ? railWidth : 0) - CENTER_MIN_WIDTH)
      );

  /** 通用拖拽：onMove 返回 true 表示结束拖拽 */
  const beginDrag = useCallback(
    (e: React.PointerEvent, kind: 'rail' | 'inspector', onMove: (dx: number) => boolean) => {
      if (e.button !== 0) return;
      const startX = e.clientX;
      setDragging(kind);
      // 不用 preventDefault（会连带抑制 dblclick），改用禁选来避免拖拽选中文本
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';

      let move: (ev: PointerEvent) => void = () => {};
      const cleanup = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setDragging(null);
      };
      move = (ev: PointerEvent) => {
        if (onMove(ev.clientX - startX)) cleanup();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    },
    []
  );

  /** 拖左栏分隔线：向右变宽，拖过阈值折叠并复位为默认宽度 */
  const onRailDragStart = (e: React.PointerEvent) => {
    const startW = railWidth;
    beginDrag(e, 'rail', (dx) => {
      const raw = startW + dx;
      if (raw <= RAIL_COLLAPSE_WIDTH) {
        setRailWidth(RAIL_DEFAULT_WIDTH);
        setRailHidden(true);
        return true;
      }
      setRailWidth(clamp(raw, RAIL_MIN_WIDTH, RAIL_MAX_WIDTH));
      return false;
    });
  };

  /** 拖右栏分隔线：向左变宽，拖过阈值折叠并复位为默认宽度 */
  const onInspectorDragStart = (e: React.PointerEvent) => {
    const startW = inspectorWidthPx;
    beginDrag(e, 'inspector', (dx) => {
      const raw = startW - dx;
      if (raw <= INSPECTOR_COLLAPSE_WIDTH) {
        setInspectorWidth(INSPECTOR_DEFAULT_WIDTH);
        toggleInspector?.();
        return true;
      }
      setInspectorWidth(clamp(raw, INSPECTOR_MIN_WIDTH, INSPECTOR_MAX_WIDTH));
      return false;
    });
  };

  const mod = modKeyLabel();
  const panelTransition = (prop: 'width' | 'transform', visible: boolean, active: boolean) =>
    active ? 'none' : `${prop} .2s ease, visibility 0s linear ${visible ? '0s' : '.2s'}`;

  const railStyle: React.CSSProperties = narrow
    ? {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        zIndex: 40,
        width: railWidthPx,
        transform: railVisible ? 'none' : 'translateX(-100%)',
        visibility: railVisible ? 'visible' : 'hidden',
        transition: panelTransition('transform', railVisible, false),
        boxShadow: railVisible ? CHAT.panelShadow : 'none',
      }
    : {
        width: railVisible ? railWidthPx : 0,
        flexShrink: 0,
        visibility: railVisible ? 'visible' : 'hidden',
        transition: panelTransition('width', railVisible, dragging === 'rail'),
      };

  const inspectorStyle: React.CSSProperties = narrow
    ? {
        position: 'absolute',
        top: 0,
        bottom: 0,
        right: 0,
        zIndex: 40,
        width: inspectorWidthPx,
        transform: showInspector ? 'none' : 'translateX(100%)',
        visibility: showInspector ? 'visible' : 'hidden',
        transition: panelTransition('transform', showInspector, false),
        boxShadow: showInspector ? CHAT.panelShadow : 'none',
      }
    : {
        width: showInspector ? inspectorWidthPx : 0,
        flexShrink: 0,
        visibility: showInspector ? 'visible' : 'hidden',
        transition: panelTransition(
          'width',
          showInspector,
          dragging === 'inspector' || inspectorAutoOpen
        ),
      };

  return (
    <ShellSlotsContext.Provider value={slots}>
      <div
        style={{
          position: 'relative',
          display: 'flex',
          height: '100%',
          width: '100%',
          overflow: 'hidden',
          background: CHAT.bgApp,
        }}
      >
        {/* ---------- 左栏 ---------- */}
        <aside
          {...hiddenPanelProps(!railVisible)}
          style={{ height: '100%', overflow: 'hidden', background: CHAT.bgSunken, ...railStyle }}
        >
          {/* 内层定宽：外层收起做宽度动画时内容不被挤压重排。
              分界线画在内层（border-box，算在定宽之内）：画在外层会让内层比外层内容区宽 1px、右缘被裁 */}
          <div
            style={{
              width: railWidthPx,
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box',
              borderRight: `1px solid ${CHAT.line}`,
            }}
          >
            <div
              style={{
                height: TOPBAR_HEIGHT,
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '0 8px 0 12px',
                flexShrink: 0,
              }}
            >
              <Link
                to="/"
                title={t('admin.returnHome')}
                aria-label={t('admin.returnHome')}
                style={{ display: 'flex', alignItems: 'center', minWidth: 0, flex: 1 }}
              >
                <img
                  src={publicPath(
                    themeMode === 'dark' ? 'logo-lockup-dark.svg' : 'logo-lockup.svg'
                  )}
                  alt="Gaia"
                  style={{ height: 32, width: 'auto', flexShrink: 0, display: 'block' }}
                />
              </Link>
              <IconButton label={t('shell.collapseRail', { mod })} onClick={toggleRail}>
                <IconPanelLeft />
              </IconButton>
              <IconButton
                label={t('shell.searchShortcut', { mod })}
                onClick={() => setSearchOpen(true)}
              >
                <IconSearch size="default" />
              </IconButton>
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              {rail}
            </div>

            <div style={{ borderTop: `1px solid ${CHAT.line}`, padding: 8, flexShrink: 0 }}>
              <UserMenu />
            </div>
          </div>
        </aside>

        {/* ---------- 中区（TopBar + 内容） ---------- */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            background: CHAT.bg,
          }}
        >
          <header
            style={{
              height: TOPBAR_HEIGHT,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '0 12px 0 14px',
              borderBottom: `1px solid ${CHAT.lineSoft}`,
            }}
          >
            {!railVisible && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                <IconButton label={t('shell.expandRail', { mod })} onClick={toggleRail}>
                  <IconPanelLeft />
                </IconButton>
                <IconButton
                  label={t('shell.searchShortcut', { mod })}
                  onClick={() => setSearchOpen(true)}
                >
                  <IconSearch size="default" />
                </IconButton>
              </div>
            )}

            {/* 插槽：页面标题 / 页面动作（ShellPage 经 portal 填入） */}
            <div
              ref={setTitleEl}
              style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}
            />
            <div
              ref={setActionsEl}
              className="g-shell-slot"
              style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}
            />

            {/* 右栏收起时，中区顶栏露出展开按钮（与左栏 PanelLeft 图标镜像）；展开后交给右栏自身右上角的收起按钮 */}
            {hasInspector && !showInspector && toggleInspector && (
              <IconButton label={t('shell.expandInspector', { mod })} onClick={toggleInspector}>
                <IconPanelRight />
              </IconButton>
            )}
          </header>

          <main style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {children}
          </main>
        </div>

        {/* ---------- 右栏 Inspector（内容由 ShellPage 经 portal 填入） ---------- */}
        {hasInspector && (
          <aside
            {...hiddenPanelProps(!showInspector)}
            style={{ height: '100%', overflow: 'hidden', background: CHAT.bg, ...inspectorStyle }}
          >
            {/* 右栏与中区的分界线由外壳统一画（页面填进来的面板不要再自带左边框，否则是 2px 的双线） */}
            <div
              ref={setInspectorEl}
              style={{
                width: inspectorWidthPx,
                height: '100%',
                display: 'flex',
                boxSizing: 'border-box',
                borderLeft: `1px solid ${CHAT.line}`,
              }}
            />
          </aside>
        )}

        {/* ---------- 窄屏抽屉的遮罩：点击空白处收起 ---------- */}
        {narrow && (railVisible || showInspector) && (
          <div
            aria-hidden
            onClick={() => {
              setDrawerOpen(false);
              if (showInspector) toggleInspector?.();
            }}
            style={{ position: 'absolute', inset: 0, zIndex: 35, background: CHAT.overlay }}
          />
        )}

        {/* ---------- 伸缩把手（跨在分界线两侧，浮在内容之上；抽屉态不可调宽） ---------- */}
        {!narrow && railVisible && (
          <ResizeHandle
            label={t('shell.resizeHint')}
            position={{ left: railWidthPx - HANDLE_SIZE / 2 }}
            value={railWidthPx}
            min={RAIL_MIN_WIDTH}
            max={RAIL_MAX_WIDTH}
            onPointerDown={onRailDragStart}
            onReset={() => setRailWidth(RAIL_DEFAULT_WIDTH)}
            onNudge={(dx) => setRailWidth((w) => clamp(w + dx, RAIL_MIN_WIDTH, RAIL_MAX_WIDTH))}
          />
        )}
        {!narrow && showInspector && (
          <ResizeHandle
            label={t('shell.resizeHint')}
            position={{ right: inspectorWidthPx - HANDLE_SIZE / 2 }}
            value={inspectorWidthPx}
            min={INSPECTOR_MIN_WIDTH}
            max={INSPECTOR_MAX_WIDTH}
            onPointerDown={onInspectorDragStart}
            onReset={() => setInspectorWidth(INSPECTOR_DEFAULT_WIDTH)}
            onNudge={(dx) =>
              setInspectorWidth((w) => clamp(w - dx, INSPECTOR_MIN_WIDTH, INSPECTOR_MAX_WIDTH))
            }
          />
        )}

        <GlobalSearch visible={searchOpen} onClose={() => setSearchOpen(false)} />
      </div>
    </ShellSlotsContext.Provider>
  );
};

export default AppShell;
