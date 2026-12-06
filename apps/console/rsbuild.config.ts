/**
 * Copyright (c) 2025 Bytedance Ltd. and/or its affiliates
 * SPDX-License-Identifier: MIT
 */

import { pluginReact } from '@rsbuild/plugin-react';
import { pluginLess } from '@rsbuild/plugin-less';
import { defineConfig } from '@rsbuild/core';
import path from 'path';
import dotenv from 'dotenv';
import fs from 'fs';

// 加载环境变量文件
const envFile = process.env.ENV_FILE || (process.env.NODE_ENV === 'production' ? '.env.production' : '.env.development');
const envPath = path.resolve(process.cwd(), envFile);

if (fs.existsSync(envPath)) {
  const envConfig = dotenv.config({ path: envPath });
  Object.assign(process.env, envConfig.parsed);
}

/**
 * 静态资源前缀。默认站点根 '/'：相对前缀 './' 在 /chat/<key> 这类深层路由下会被解析成
 * /chat/static/…，刷新即白屏、favicon 也取不到。electron（app://）与 GitHub Pages 子路径
 * 各自在 .env.electron / .env.github 里显式覆盖。
 */
const ASSET_PREFIX = process.env.ASSET_PREFIX || '/';

export default defineConfig({
  plugins: [pluginReact(), pluginLess()],
  source: {
    entry: {
      index: './src/main.tsx',
    },
    /**
     * support inversify @injectable() and @inject decorators
     */
    decorators: {
      version: 'legacy',
    },
    define: {
      'process.env.REACT_APP_SERVER_DOMAIN': JSON.stringify(process.env.REACT_APP_SERVER_DOMAIN ),
      'process.env.REACT_APP_SERVER_PORT': JSON.stringify(process.env.REACT_APP_SERVER_PORT ),
      'process.env.REACT_APP_SERVER_PROTOCOL': JSON.stringify(process.env.REACT_APP_SERVER_PROTOCOL ),
      'process.env.REACT_APP_API_BASE_URL': JSON.stringify(process.env.REACT_APP_API_BASE_URL ),
      'process.env.ASSET_PREFIX': JSON.stringify(process.env.ASSET_PREFIX || ''),
    },
  },
  html: {
    // 标题、图标只在 index.html 模板里声明（模板自带 <title> 时这里的 title 配置本就不生效）
    template: path.resolve(__dirname, './index.html'),
    templateParameters: {
      // 供 index.html 模板拼接 public 资源路径（favicon 等）
      assetPrefix: ASSET_PREFIX,
    },
    // rsbuild 发现 public/favicon.ico 会再注入一条不带 sizes 的 <link rel="icon">，排在模板之后，
    // 浏览器会优先选它而不是模板里随主题反转的 SVG；图标以模板为准，去掉自动注入的这条
    tags: (tags) => tags.filter((tag) => !(tag.tag === 'link' && tag.attrs?.rel === 'icon')),
  },
  output: {
    assetPrefix: ASSET_PREFIX,
    distPath: {
      root: 'dist',
    },
  },
  server: {
    historyApiFallback: true,
    proxy: {
      '/api': {
        // GAIA_API_TARGET：并行开发/测试时可把前端指到另一个后端实例（如 48081）
        target: process.env.GAIA_API_TARGET || 'http://127.0.0.1:48080',
        changeOrigin: true,
      },
    },
  },
  tools: {
    rspack: (config) => {
      // 三方（monaco-editor 0.52 ESM）无法在应用侧修复的打包告警，显式忽略：
      // · worker 文件里的动态 require（Critical dependency）
      // · worker/语言服务里对 __filename/__dirname 的引用（rspack 已 mock）
      config.ignoreWarnings = [
        ...(config.ignoreWarnings || []),
        /Critical dependency: require function is used/,
        /"__filename" is used and has been mocked/,
        /"__dirname" is used and has been mocked/,
      ];
      // GitHub Pages SPA fallback: 构建完成后复制 dist/index.html 为 dist/404.html
      // 当直接访问 /admin/workflows 等深链时，GitHub Pages 返回 404.html，
      // 其内容与构建后的 index.html 完全相同（含注入的 JS/CSS），从而让 React Router 接管路由
      const fs = require('fs');
      class CopyIndexTo404Plugin {
        apply(compiler: any) {
          compiler.hooks.afterEmit.tap('CopyIndexTo404Plugin', () => {
            const src = path.resolve(__dirname, './dist/index.html');
            const dest = path.resolve(__dirname, './dist/404.html');
            if (fs.existsSync(src)) {
              fs.copyFileSync(src, dest);
            }
          });
        }
      }
      config.plugins = config.plugins || [];
      config.plugins.push(new CopyIndexTo404Plugin());
      /**
       * ignore warnings from @coze-editor/editor/language-typescript
       * （与上方 monaco 告警合并，勿覆盖——覆盖会吃掉前面的过滤规则）
       */
      config.ignoreWarnings = [
        ...(config.ignoreWarnings || []),
        /Critical dependency: the request of a dependency is an expression/,
      ];
    },
  },
});
