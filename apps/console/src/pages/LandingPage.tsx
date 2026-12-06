/**
 * 产品首页（DeepSeek/OpenAI 风）：Tab 化的入口页。
 *
 *  对话      —— 发起对话 → 创建 API（默认 tab，地址栏不带 hash）
 *  在线演示  —— 可交互工作流画布（只读）  → /#demo
 *  发布日志  —— 版本历史时间线            → /#releases
 *
 * tab 状态落在 URL hash 上：可收藏、可分享、可前进后退（URL 即状态）。
 *
 * 输入即发起一段新对话 → 创建会话并跳转到 /chat/:key（AI 工作区），
 * 由工作区自动发送首条消息。这就是「以对话为核心创建 API」的入口。
 *
 * 布局：flex column + 内容区 flex:1，内容不足一屏时 footer 贴底。
 */
import { useLocation, useNavigate } from 'react-router-dom';
import React, { useCallback, useRef, useState } from 'react';

import { useLanguage, t } from '../i18n';
import WorkflowDemoCanvas from '../components/WorkflowDemoCanvas';
import ReleaseTimeline from '../components/ReleaseTimeline';
import ContentTopNav from '../components/ContentTopNav';
import { setInitialPrompt } from '../agent/initialPrompt';
import { useAgent } from '../agent';

const EXAMPLES = ['landing.chip1', 'landing.chip2', 'landing.chip3', 'landing.chip4'];

/** 单条消息最多附带的图片数（与工作区输入框保持一致） */
const MAX_IMAGES = 4;

type TabKey = 'chat' | 'demo' | 'releases';

const TABS: { key: TabKey; labelKey: string }[] = [
  { key: 'chat', labelKey: 'landing.tabChat' },
  { key: 'demo', labelKey: 'landing.tabDemo' },
  { key: 'releases', labelKey: 'landing.tabReleases' },
];

/** hash → tab（'#demo' / '#releases'；其余一律归到默认对话 tab） */
const tabFromHash = (hash: string): TabKey => {
  const key = hash.replace(/^#/, '');
  return key === 'demo' || key === 'releases' ? key : 'chat';
};

export const LandingPage: React.FC = () => {
  useLanguage();
  const navigate = useNavigate();
  // URL 即状态：tab 落在地址栏 hash 上（/#demo、/#releases），可收藏、可分享、可前进后退；
  // 对话 tab 是默认态不带 hash，保持首页地址干净
  const location = useLocation();
  const tab = tabFromHash(location.hash);
  const switchTab = (key: string) => {
    const next = key as TabKey;
    if (next === tab) return;
    navigate(next === 'chat' ? { hash: '' } : { hash: `#${next}` });
  };
  const { createSession } = useAgent();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // IME 合成期间按回车不应发送（中文候选词未确认）
  const isComposingRef = useRef(false);

  /** 读取单个 File 为 base64 data URL */
  const readFileAsDataURL = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  /** 追加图片（最多 4 张），供选择 / 粘贴 / 拖拽共用 */
  const addImageFiles = useCallback(async (files: File[]) => {
    const picked = files.filter((f) => f.type.startsWith('image/'));
    if (picked.length === 0) return;
    const dataUrls = await Promise.all(picked.map(readFileAsDataURL));
    setImages((prev) => [...prev, ...dataUrls].slice(0, MAX_IMAGES));
  }, []);

  const onPickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    void addImageFiles(Array.from(e.target.files ?? []));
    // 清空以便重复选择同一文件
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  /** 粘贴时识别剪贴板中的图片 */
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length === 0) return;
    e.preventDefault();
    void addImageFiles(files);
  };

  const handleSend = async () => {
    const prompt = text.trim();
    if ((!prompt && images.length === 0) || busy) return;
    setBusy(true);
    try {
      const key = await createSession();
      // 带上目标会话：工作区只在 URL 落到这个会话时才消费这条消息
      setInitialPrompt(prompt, key, images.length > 0 ? images : undefined);
      navigate(`/chat/${key}`);
    } catch {
      // 创建失败也不阻塞输入
      setBusy(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !isComposingRef.current && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div
      style={{
        height: '100%',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--g-bg)',
        color: 'var(--g-text)',
      }}
    >
      <ContentTopNav
        active="/"
        showCta={false}
        tabs={TABS}
        activeTab={tab}
        onTabChange={switchTab}
      />

      {/* 内容区：flex:1，撑满剩余空间让 footer 贴底 */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        {/* ---------- 对话 tab：居中经典式 ---------- */}
        {tab === 'chat' && (
          <div className="mx-auto flex w-full max-w-[980px] flex-1 flex-col items-center px-6 pt-10 pb-16 sm:px-10">
            <h1
              className="text-center font-extrabold leading-tight"
              style={{ letterSpacing: '-0.02em', fontSize: 'clamp(28px, 3.4vw, 48px)' }}
            >
              {t('landing.title')}
            </h1>
            <p
              className="mt-4 max-w-[720px] text-center leading-relaxed text-[var(--g-text-sub)]"
              style={{ fontSize: 'clamp(15px, 1.1vw, 17px)' }}
            >
              {t('landing.subtitle')}
            </p>

            {/* 大输入框：支持图片（点击选择 / 粘贴 / 拖拽），四周留出内边距 */}
            <div
              className="mt-10 w-full rounded-[26px] border bg-[var(--g-bg-raised)] p-6 shadow-[0_14px_44px_rgba(0,0,0,0.08)] transition-colors"
              style={{ borderColor: dragOver ? 'var(--g-accent)' : 'var(--g-line)' }}
              onDragOver={(e) => {
                e.preventDefault();
                if (!dragOver) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void addImageFiles(Array.from(e.dataTransfer.files));
              }}
            >
              {images.length > 0 && (
                <div className="mb-4 flex flex-wrap gap-3 px-1">
                  {images.map((src, idx) => (
                    <div key={idx} className="relative">
                      <img
                        src={src}
                        alt=""
                        className="h-20 w-20 rounded-xl object-cover"
                        style={{ border: '1px solid var(--g-line)' }}
                      />
                      <button
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full"
                        style={{ background: 'var(--g-accent)', color: 'var(--g-accent-fg)' }}
                        aria-label={t('landing.removeImage')}
                        title={t('landing.removeImage')}
                      >
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                        >
                          <path d="M5 5l14 14M19 5L5 19" />
                        </svg>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={() => {
                  isComposingRef.current = false;
                }}
                placeholder={t('landing.placeholder')}
                rows={10}
                className="w-full resize-none border-0 bg-transparent px-2 py-2 text-[17px] leading-relaxed outline-none"
                style={{ color: 'var(--g-text)', fontFamily: 'inherit' }}
              />

              <div className="flex items-center justify-between px-2 pb-1 pt-3">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--g-line)] text-[var(--g-text-sub)] transition-colors hover:border-[var(--g-text-sub)] hover:text-[var(--g-text)]"
                    title={t('landing.attach')}
                    aria-label={t('landing.attach')}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden
                    >
                      <rect x="3" y="3" width="18" height="18" rx="3" />
                      <circle cx="9" cy="9" r="1.6" />
                      <path d="M21 15l-5-5L5 21" />
                    </svg>
                  </button>

                  {/* 历史对话入口已移除：会话统一在 /chat 工作区侧栏管理 */}

                  <span className="text-[12px] text-[var(--g-text-muted)]">
                    {images.length > 0 ? `${images.length}/${MAX_IMAGES}` : t('landing.examples')} ·
                    Enter ↵
                  </span>
                </div>
                <button
                  onClick={() => void handleSend()}
                  disabled={(!text.trim() && images.length === 0) || busy}
                  className="flex h-10 w-10 items-center justify-center rounded-full transition-opacity disabled:opacity-40"
                  style={{ background: 'var(--g-accent)', color: 'var(--g-accent-fg)' }}
                  aria-label={t('landing.send')}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d="M3.4 20.4l17.6-8.4L3.4 3.6l-.1 6.3 12 2.1-12 2.1z" />
                  </svg>
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={onPickFiles}
                style={{ display: 'none' }}
              />
            </div>

            {/* 示例 chips */}
            <div className="mt-7 flex flex-wrap justify-center gap-2.5">
              {EXAMPLES.map((k) => (
                <button
                  key={k}
                  onClick={() => setText(t(k))}
                  className="rounded-full border border-[var(--g-line)] bg-[var(--g-bg)] px-4 py-2 text-[13px] text-[var(--g-text-sub)] transition-colors hover:border-[var(--g-text-sub)] hover:text-[var(--g-text)]"
                >
                  {t(k)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ---------- 在线演示 tab ---------- */}
        {tab === 'demo' && (
          <div className="mx-auto w-full px-5 py-5 sm:px-8">
            <div className="mb-4 text-center">
              <h2
                className="text-[26px] font-bold sm:text-[34px]"
                style={{ letterSpacing: '-0.02em' }}
              >
                {t('landing.demoTitle')}
              </h2>
              <p className="mt-2 text-[15px] text-[var(--g-text-sub)]">
                {t('landing.demoSubtitle')}
              </p>
            </div>
            <div
              style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid var(--g-line)' }}
            >
              <WorkflowDemoCanvas height="clamp(560px, calc(100vh - 260px), 1000px)" />
            </div>
          </div>
        )}

        {/* ---------- 发布日志 tab：单列，标题区 + 时间线 ---------- */}
        {tab === 'releases' && (
          <div className="mx-auto w-full max-w-[1120px] px-6 py-10 sm:px-10">
            <div className="mb-8 border-b pb-6" style={{ borderColor: 'var(--g-line)' }}>
              <h2
                className="text-[26px] font-bold sm:text-[32px]"
                style={{ letterSpacing: '-0.02em' }}
              >
                {t('releases.title')}
              </h2>
              <p className="mt-2 text-[15px] text-[var(--g-text-sub)]">{t('releases.subtitle')}</p>
            </div>
            <ReleaseTimeline />
          </div>
        )}
      </main>

      <footer className="py-8 text-center text-xs text-[var(--g-text-faint)]">
        © 2026 Gaia · {t('landing.footer')}
      </footer>
    </div>
  );
};

export default LandingPage;
