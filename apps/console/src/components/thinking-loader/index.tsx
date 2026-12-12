/**
 * Copyright (c) 2025 Bytedance Ltd. and/or its affiliates
 * SPDX-License-Identifier: MIT
 */

/**
 * Thinking 加载态（2026-12-12 编辑器白屏优化）：
 * 「Thinking」+ 三点脉冲，颜色取 --g-text-faint（与背景低对比、明暗主题自适应），
 * 容器铺 --g-bg-app——加载期间与页面底色一致，不再出现白闪。
 * 全局样式在 src/index.css（.thinking-*）。
 */
import { useLanguage } from '../../i18n';

export const ThinkingLoader: React.FC<{ text?: string }> = ({ text }) => {
  useLanguage();
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        height: '100%',
        width: '100%',
        background: 'var(--g-bg-app)',
      }}
    >
      <div className="thinking-row">
        <span className="thinking-text">Thinking</span>
        <span className="thinking-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      </div>
      {text ? <div className="thinking-sub">{text}</div> : null}
    </div>
  );
};

export default ThinkingLoader;
