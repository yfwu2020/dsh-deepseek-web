/**
 * @yfwu2020/dsh-deepseek-web —— 客户端半（右侧栏「DeepSeek 网页版」标签页）。
 *
 * 目标：在 DSH 里直接打开 https://chat.deepseek.com 并用手机号 + 短信验证码登录，
 * 登录后照常聊天，像桌面版客户端一样贴在本应用里。
 *
 * 实现走桌面壳的**唯一**合法通道：`window.dshDesktop.browser`（protocolVersion 1）。
 *   acquire(workspace) -> { lease, partition }   ← 主进程为这个 workspace 发一张 guest 租约
 *   <webview name=lease partition=partition src="about:blank#lease">
 *   dom-ready 之后 loadURL(...)                  ← 只有主进程批准的租约才允许挂载
 *   release(lease)                               ← 卸载时归还
 *
 * 为什么不用 iframe：chat.deepseek.com 回了 `Content-Security-Policy: frame-ancestors 'none'`，
 * iframe 一律被浏览器拒绝；只有独立的 webview guest 不受这条限制。
 *
 * 生命周期：分区（partition）由主进程按 workspace 常驻，所以关掉标签页再打开，
 * Cookie 还在；**退出 DSH 后分区随进程消失，需要重新登录** —— 界面上如实说明。
 */
window.__ModuleLoader__.load({
  id: '@yfwu2020/dsh-deepseek-web',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    var React = require('react')
    var h = React.createElement

    /** 标签页类型标识：注册类型、挂 body、开标签三处必须一致。 */
    var TAB_ID = '@yfwu2020/dsh-deepseek-web'
    var TAB_KIND = 'deepseek-web'
    /** 网页版主页；未登录时站点自己会跳到 /sign_in。 */
    var HOME = 'https://chat.deepseek.com/'
    var SIGN_IN = 'https://chat.deepseek.com/sign_in'
    /** 登录态快照只认这个 origin（guest 的 boot 文档、别的站点一概不落盘）。 */
    var HOME_ORIGIN = 'https://chat.deepseek.com'
    /** guest 分区键：主进程按它在本次进程内复用同一个分区（登录态因此跨标签页保留）。 */
    var WORKSPACE_KEY = 'dsh-deepseek-web'
    /** 右侧栏里「网页」标签页的类型：网页版里点开的链接落到这里（DSH 自带浏览器标签）。 */
    var BROWSER_TAB_KIND = 'browser'
    /** guest → 宿主的链接点击通道：guest 里 console.log 前缀，宿主侧听 console-message 收。 */
    var LINK_CHANNEL = 'dsh-deepseek-web:open-link:'
    var HINT_KEY = 'dsh-deepseek-web:hint-dismissed'
    /** 登录态快照（DSH 渲染进程的 localStorage，跨重启保留）。 */
    var SESSION_KEY = 'dsh-deepseek-web:session'
    /** 关掉登录态续期：localStorage.setItem('dsh-deepseek-web:remember', 'off')。 */
    var REMEMBER_KEY = 'dsh-deepseek-web:remember'
    var CSS_ID = '@yfwu2020/dsh-deepseek-web/panel.css'

    // ───────────────────────────── 文案 ─────────────────────────────

    var COPY = {
      zh: {
        title: 'DeepSeek 网页版',
        desc: '内嵌 chat.deepseek.com，手机号登录后直接聊',
        openTitle: '打开 DeepSeek 网页版',
        reload: '刷新',
        signIn: '登录页',
        external: '在浏览器打开',
        retry: '重试',
        booting: '正在启动内嵌浏览器…',
        loading: '正在打开 chat.deepseek.com…',
        signInState: '未登录 · 手机号 + 验证码登录',
        readyState: '网页版已打开',
        failed: '加载失败',
        unsupported: '需要 DSH 桌面版（Electron）才能内嵌网页',
        unsupportedHint: '当前是浏览器版 DSH：网页版 DeepSeek 不允许被 iframe 内嵌（frame-ancestors none），请到桌面版使用本面板。',
        hintTitle: '用手机号 + 短信验证码登录',
        hintBody: '验证码直接在本面板里输入。登录状态会记在本机，重启 DSH 后自动恢复；想清掉就执行 localStorage.removeItem(\'dsh-deepseek-web:session\')。',
        hintOk: '知道了',
        errorFallback: '网络或站点返回错误',
        importBtn: '导入到 DSH',
        importTitle: '把当前这个官网会话导入 DSH，导入后可继续对话',
        importing: '正在导入…',
        importProgress: '写入会话 {done}/{total}',
        importDone: '已导入 {count} 个会话 → {where}',
        importNoSession: '当前页面不是某个会话，先打开一个对话',
        importNoContent: '这个会话没有可导入的内容',
        importNoWorkspace: '找不到可用的工作区',
        importLogin: '需要先在网页里登录 chat.deepseek.com',
        importDisabled: 'DSH 的「DeepSeek 会话导入」插件未启用',
        importFailed: '导入失败',
        pickerTitle: '导入 DeepSeek 会话记录',
        sessionLabel: '会话',
        workspaceLabel: '工作区',
        sessionsLoading: '正在读取会话…',
        sessionCurrent: '当前会话',
        pickerUntitled: '（无标题）',
        pickerNoSession: '未选择会话',
        workspaceCurrent: '当前',
        workspaceLoading: '正在读取工作区…',
        importCancel: '取消',
        importConfirm: '导入',
        floatTitle: 'DeepSeek 浮窗',
        floatOpen: '浮窗',
        navLabel: 'DeepSeek 网页版',
        panelBack: '回到会话',
        floatOpenTitle: '在独立浮窗里打开：不依附任何会话，切会话也不关',
        floatClose: '关闭',
        floatFull: '全屏',
        floatRestore: '还原',
        floatResize: '拖动调整大小',
        floatRunning: 'DeepSeek 网页版正在独立浮窗里运行（同一个网页进程只保留一份）',
        floatBack: '收回侧栏',
      },
      en: {
        title: 'DeepSeek Web',
        desc: 'Embedded chat.deepseek.com — sign in with your phone number',
        openTitle: 'Open DeepSeek Web',
        reload: 'Reload',
        signIn: 'Sign in',
        external: 'Open in browser',
        retry: 'Retry',
        booting: 'Starting embedded browser…',
        loading: 'Opening chat.deepseek.com…',
        signInState: 'Signed out · sign in with your phone',
        readyState: 'Web chat loaded',
        failed: 'Failed to load',
        unsupported: 'Embedding needs DSH Desktop (Electron)',
        unsupportedHint: 'This is the browser build of DSH. chat.deepseek.com sends frame-ancestors none, so it cannot be iframed. Use DSH Desktop.',
        hintTitle: 'Sign in with phone + SMS code',
        hintBody: 'Enter the SMS code right in this panel. Login is remembered on this machine and restored after a DSH restart; clear it with localStorage.removeItem(\'dsh-deepseek-web:session\').',
        hintOk: 'Got it',
        errorFallback: 'Network or site error',
        importBtn: 'Import to DSH',
        importTitle: 'Import this DeepSeek chat into DSH and keep the conversation going',
        importing: 'Importing…',
        importProgress: 'Writing sessions {done}/{total}',
        importDone: 'Imported {count} session(s) → {where}',
        importNoSession: 'This page is not a chat — open a conversation first',
        importNoContent: 'This conversation has nothing to import',
        importNoWorkspace: 'No workspace available',
        importLogin: 'Sign in to chat.deepseek.com first',
        importDisabled: 'The DSH “DeepSeek chat import” plugin is off',
        importFailed: 'Import failed',
        pickerTitle: 'Import DeepSeek chat',
        sessionLabel: 'Chat',
        workspaceLabel: 'Workspace',
        sessionsLoading: 'Loading chats…',
        sessionCurrent: 'Current chat',
        pickerUntitled: '(untitled)',
        pickerNoSession: 'No chat selected',
        workspaceCurrent: 'current',
        workspaceLoading: 'Loading workspaces…',
        importCancel: 'Cancel',
        importConfirm: 'Import',
        floatTitle: 'DeepSeek floating panel',
        floatOpen: 'Float',
        navLabel: 'DeepSeek Web',
        panelBack: 'Back to chat',
        floatOpenTitle: 'Open in a floating window: tied to no session and survives session switches',
        floatClose: 'Close',
        floatFull: 'Full screen',
        floatRestore: 'Restore',
        floatResize: 'Drag to resize',
        floatRunning: 'DeepSeek Web is running in the floating panel (one live web page at a time)',
        floatBack: 'Move back to sidebar',
      },
    }

    function localeKey() {
      try {
        var nav = String(navigator.language || '')
        if (/^zh/i.test(nav)) return 'zh'
        var root = document.documentElement
        var lang = String(root.getAttribute('lang') || root.getAttribute('data-locale') || '')
        if (/^zh/i.test(lang)) return 'zh'
        if (/^en/i.test(nav)) return 'en'
        return 'zh'
      } catch (e) {
        return 'zh'
      }
    }

    var TEXT = COPY[localeKey()] || COPY.zh

    /**
     * 文案解析：优先用宿主 locale 服务（`ctx.locale.bind`，跟随「设置 → 通用 → 语言」，
     * 之后切换语言面板会立刻跟着变），拿不到才退回按 navigator / <html lang> 选的字典。
     * apply() 里会把 `t` 换成绑定版本，所以这里必须是可重新赋值的模块变量。
     */
    var t = function (key) {
      var value = TEXT[key]
      return value === undefined ? key : value
    }

    // ───────────────────────────── 样式 ─────────────────────────────

    var CSS = [
      '.dsw-root{position:relative;display:flex;flex-direction:column;height:100%;min-height:0;font:var(--dsw-font-s-14);color:var(--dsw-alias-label-primary)}',
      '.dsw-bar{flex:0 0 auto;box-sizing:border-box;display:flex;align-items:center;gap:8px;height:38px;padding:0 9px 0 11px;border-bottom:.5px solid var(--dsw-alias-border-l3);min-width:0}',
      '.dsw-logo{display:inline-flex;align-items:center;flex:0 0 auto;color:var(--dsw-alias-state-business-primary)}',
      // 连接状态：只有一颗点，文字放 title/aria-label。颜色即状态，悬停可读全文。
      '.dsw-state{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;flex:0 0 auto;color:var(--dsw-alias-label-tertiary);background:color-mix(in srgb,currentColor 16%,transparent)}',
      '.dsw-state .dsw-dot{width:6px;height:6px;border-radius:50%;background:currentColor;flex:0 0 auto}',
      '.dsw-state.is-ready{color:var(--dsw-alias-state-success-primary)}',
      '.dsw-state.is-signin{color:var(--dsw-alias-state-warn-primary)}',
      '.dsw-state.is-error{color:var(--dsw-alias-state-error-primary)}',
      '.dsw-state.is-booting .dsw-dot,.dsw-state.is-loading .dsw-dot{animation:dsw-pulse 1.4s ease-in-out infinite}',
      '@keyframes dsw-pulse{0%,100%{opacity:1}50%{opacity:.35}}',
      '@media (prefers-reduced-motion:reduce){.dsw-state .dsw-dot{animation:none}}',
      '.dsw-grow{flex:1 1 auto;min-width:4px}',
      '.dsw-backdrop{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:16px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 62%,transparent)}',
      '.dsw-dialog{box-sizing:border-box;display:flex;flex-direction:column;width:100%;max-width:420px;max-height:100%;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.18);overflow:hidden}',
      '.dsw-dialog-head{flex:0 0 auto;padding:12px 14px 8px;font:var(--dsw-font-s-strong-14);color:var(--dsw-alias-label-primary)}',
      // 对话框正文按官方导入弹窗的「字段行」排（72px 标签列 + 控件列）。
      '.dsw-dialog-body{flex:1 1 auto;min-height:0;padding:0 18px 6px}',
      '.dsw-fields{display:flex;flex-direction:column;gap:12px}',
      '.dsw-field{display:grid;grid-template-columns:72px minmax(0,1fr);align-items:center;gap:12px;min-height:32px}',
      '.dsw-label{color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsw-value{display:flex;align-items:center;gap:8px;min-width:0}',
      '.dsw-ws-anchor{position:relative;min-width:0;max-width:100%}',
      '.dsw-ws-button{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;height:32px;padding:0 10px;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-button-elevated-fill);color:var(--dsw-alias-label-primary);font-size:14px;line-height:22px;cursor:pointer}',
      '.dsw-ws-button>svg{flex:none}',
      '.dsw-ws-button:disabled{cursor:default;opacity:.6}',
      '.dsw-ws-button:not(:disabled):hover{background:var(--dsw-alias-button-floating-hover)}',
      '.dsw-ws-button:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}',
      '.dsw-ws-button-title{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}',
      '.dsw-menu{position:absolute;z-index:5;top:calc(100% + 6px);left:0;min-width:100%;max-width:340px;max-height:280px;overflow:auto;padding:4px;box-sizing:border-box;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);box-shadow:0 12px 32px rgba(0,0,0,.24);display:flex;flex-direction:column;gap:2px}',
      // 弹窗自己会裁剪溢出内容，浮层菜单必须脱离文档流盖在上面。
      '.dsw-menu.is-floating{position:fixed;top:auto;left:auto;z-index:2147483000;max-width:340px;min-width:0}',
      '.dsw-menu-item{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;width:100%;padding:6px 8px;box-sizing:border-box;border:0;border-radius:6px;background:none;text-align:left;color:var(--dsw-alias-label-primary);cursor:pointer;font-size:13px;line-height:20px}',
      '.dsw-menu-item:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsw-menu-item.is-selected{background:var(--dsw-alias-state-business-tertiary)}',
      '.dsw-menu-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsw-menu-tag{flex:0 0 auto;font-size:11px;line-height:16px;color:var(--dsw-alias-state-business-primary);border:1px solid currentColor;border-radius:999px;padding:0 6px}',
      '.dsw-menu-path{flex:1 1 100%;min-width:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsw-dialog-foot{flex:0 0 auto;display:flex;justify-content:flex-end;gap:8px;padding:10px 12px 12px}',
      '.dsw-import{flex:0 1 auto;min-width:0;max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:var(--dsw-font-xxxs-11);color:var(--dsw-alias-label-tertiary)}',
      '.dsw-import.is-done{color:var(--dsw-alias-state-success-primary)}',
      '.dsw-import.is-error{color:var(--dsw-alias-state-error-primary)}',
      '.dsw-tool.is-busy{opacity:.6;cursor:progress}',
      '.dsw-tool[disabled]{opacity:.55;cursor:default}',
      '.dsw-tool[disabled]:hover{color:var(--dsw-alias-label-secondary);background:none}',
      '.dsw-tool{box-sizing:border-box;flex:0 0 auto;height:26px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:none;color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxxs-11);cursor:pointer;white-space:nowrap}',
      '.dsw-tool:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsw-tool:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      '.dsw-tool.is-primary{color:var(--dsw-alias-state-business-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,var(--dsw-alias-border-l2))}',
      '.dsw-hint{flex:0 0 auto;display:flex;align-items:flex-start;gap:9px;padding:8px 11px;border-bottom:.5px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-label-secondary);font:var(--dsw-font-xxxs-11);line-height:1.65}',
      '.dsw-hint b{display:block;font:var(--dsw-font-xxs-strong-12);color:var(--dsw-alias-label-primary);margin-bottom:2px}',
      '.dsw-hint-body{flex:1 1 auto;min-width:0}',
      '.dsw-hint button{flex:0 0 auto;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);border-radius:6px;height:22px;padding:0 8px;font:var(--dsw-font-xxxs-11);cursor:pointer}',
      '.dsw-hint button:hover{color:var(--dsw-alias-label-primary)}',
      '.dsw-stage{flex:1 1 auto;min-height:0;display:flex;position:relative;background:var(--dsw-alias-bg-base)}',
      '.dsw-view{flex:1 1 auto;width:100%;height:100%;min-height:0;border:0;display:flex;background:var(--dsw-alias-bg-base)}',
      '.dsw-overlay{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:28px;text-align:center;color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12);line-height:1.7;background:var(--dsw-alias-bg-base)}',
      '.dsw-overlay strong{color:var(--dsw-alias-label-primary);font:var(--dsw-font-s-strong-14)}',
      '.dsw-overlay p{margin:0;max-width:340px}',
      // 和同一排其它插件图标同色（primary）：之前写 secondary，深色主题下看着发灰。
      '.dsw-open{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-primary);cursor:pointer}',
      '.dsw-open:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsw-open:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      '.dsw-open svg{display:block}',
      // ── 独立浮窗（与 dsh-gpt-web 同一套观感，前缀换成 dsw-） ──
      '.dsw-bar.is-compact{gap:6px;padding:0 6px 0 10px}',
      '.dsw-bar.is-drag{cursor:grab;touch-action:none;user-select:none}',
      '.dsw-bar.is-drag:active{cursor:grabbing}',
      '.dsw-icon{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dsw-icon:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsw-icon:disabled{opacity:.45;cursor:default}',
      '.dsw-icon:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      '.dsw-icon.is-primary{color:var(--dsw-alias-state-business-primary)}',
      '.dsw-float{position:fixed;z-index:30;box-sizing:border-box;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;box-shadow:0 24px 64px rgba(0,0,0,.28);overflow:hidden}',
      '.dsw-float.is-full{inset:8px;width:auto;height:auto;border-radius:12px}',
      '.dsw-float-title{flex:1 1 auto;min-width:0;font:var(--dsw-font-xxs-strong-12);color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dsw-grip{position:absolute;z-index:3;touch-action:none}',
      '.dsw-grip.is-n{top:0;left:12px;right:12px;height:5px;cursor:ns-resize}',
      '.dsw-grip.is-s{bottom:0;left:12px;right:12px;height:5px;cursor:ns-resize}',
      '.dsw-grip.is-w{left:0;top:12px;bottom:12px;width:5px;cursor:ew-resize}',
      '.dsw-grip.is-e{right:0;top:12px;bottom:12px;width:5px;cursor:ew-resize}',
      '.dsw-grip.is-nw{top:0;left:0;width:13px;height:13px;cursor:nwse-resize}',
      '.dsw-grip.is-ne{top:0;right:0;width:13px;height:13px;cursor:nesw-resize}',
      '.dsw-grip.is-sw{bottom:0;left:0;width:13px;height:13px;cursor:nesw-resize}',
      '.dsw-grip.is-se{bottom:0;right:0;width:15px;height:15px;cursor:nwse-resize}',
      '.dsw-grip.is-se:after{content:"";position:absolute;right:4px;bottom:4px;width:7px;height:7px;border-right:1.5px solid var(--dsw-alias-border-l2);border-bottom:1.5px solid var(--dsw-alias-border-l2);border-radius:0 0 2px 0}',
      '.dsw-main{display:flex;flex-direction:column;box-sizing:border-box;width:100%;height:100%;min-height:0;background:var(--dsw-alias-bg-base)}',
      '.dsw-swapped{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:28px;text-align:center;color:var(--dsw-alias-label-tertiary);font:var(--dsw-font-xxs-12);line-height:1.7}',
      '.dsw-swapped p{margin:0;max-width:300px}',
    ].join('')

    var cssRefs = 0

    function injectCss() {
      cssRefs += 1
      if (typeof document === 'undefined') return false
      if (document.querySelector('style[data-plugin-css="' + CSS_ID + '"]') === null) {
        var tag = document.createElement('style')
        tag.dataset.plugin = '@yfwu2020/dsh-deepseek-web'
        tag.dataset.pluginCss = CSS_ID
        tag.textContent = CSS
        document.head.appendChild(tag)
      }
      return true
    }

    function releaseCss() {
      cssRefs -= 1
      if (cssRefs > 0) return
      cssRefs = 0
      if (typeof document === 'undefined') return
      var tag = document.querySelector('style[data-plugin-css="' + CSS_ID + '"]')
      if (tag !== null) tag.remove()
    }

    // ───────────────────────────── 图标 ─────────────────────────────
    //
    // 两个条件：① DeepSeek 的鲸鱼；② 它是「网页版」。
    // 定稿是「一页网页」：上面是内容（官方鲸鱼），下面是地址栏（胶囊 + 左侧站点圆点）。
    // 鲸鱼直接用 DSH 原语包里的官方路径（FISH_LOGO_PATH，viewBox 0 0 23.16 17.04），
    // 和官方品牌标识一笔不差（眼睛是路径里的孔，填充色下自然露出底色）。
    //
    // 画布固定 64×64，尺寸变化只缩放；小于 20px 时线加粗一档、圆点放大一点，
    // 16/15px 下地址栏不至于细成一条灰线。

    /** 官方鲸鱼路径：与 @deepseek-ai/dsh-client-ui-primitives 的 FISH_LOGO_PATH 一致。 */
    var FISH_LOGO_PATH = 'M22.9168 1.43018C22.6713 1.31018 22.5658 1.53918 22.4223 1.65519C22.3733 1.69269 22.3318 1.74169 22.2903 1.78669C21.9317 2.1697 21.5127 2.42121 20.9657 2.39121C20.1657 2.34621 19.4827 2.59771 18.8787 3.20973C18.7502 2.45521 18.3236 2.0047 17.6746 1.71569C17.3351 1.56568 16.9916 1.41518 16.7536 1.08867C16.5876 0.856163 16.5421 0.597155 16.4591 0.341647C16.4061 0.187643 16.3536 0.0301382 16.1761 0.00363739C15.9836 -0.0263635 15.9081 0.135141 15.8326 0.270145C15.5306 0.822162 15.4136 1.43018 15.4251 2.0462C15.4516 3.43174 16.0366 4.53527 17.1991 5.3203C17.3311 5.4103 17.3651 5.5003 17.3236 5.63181C17.2441 5.90231 17.1501 6.16482 17.0671 6.43533C17.0141 6.60784 16.9351 6.64584 16.7501 6.57033C16.1121 6.30383 15.5611 5.90931 15.074 5.4328C14.2475 4.63328 13.5 3.75075 12.568 3.05973C12.349 2.89822 12.13 2.74822 11.9034 2.60522C10.9524 1.68169 12.028 0.923165 12.277 0.833162C12.5375 0.739159 12.3675 0.41615 11.5259 0.42015C10.6844 0.42365 9.91439 0.705658 8.93286 1.08117C8.78935 1.13767 8.63835 1.17867 8.48384 1.21267C7.59332 1.04367 6.66829 1.00617 5.70226 1.11517C3.88321 1.31768 2.43016 2.1777 1.36213 3.64575C0.0790928 5.4103 -0.222916 7.41536 0.146595 9.50642C0.535106 11.7105 1.66014 13.535 3.38869 14.9616C5.18125 16.4406 7.24581 17.1657 9.60138 17.0266C11.0319 16.9441 12.6245 16.7526 14.421 15.2321C14.874 15.4576 15.3496 15.5476 16.1381 15.6151C16.7456 15.6716 17.3306 15.5851 17.7836 15.4911C18.4931 15.3411 18.4441 14.6841 18.1876 14.5636C16.1081 13.595 16.5646 13.9891 16.1496 13.67C17.2061 12.42 18.8202 10.1979 19.3182 7.17235C19.3672 6.83834 19.4297 6.36783 19.4222 6.09732C19.4182 5.93231 19.4562 5.86831 19.6447 5.84931C20.1657 5.78931 20.6712 5.64681 21.1357 5.3913C22.4833 4.65528 23.0268 3.44624 23.1548 1.9972C23.1738 1.77569 23.1508 1.54668 22.9168 1.43018ZM11.1749 14.4736C9.15936 12.889 8.18184 12.3675 7.77832 12.39C7.40081 12.4125 7.46881 12.8445 7.55182 13.126C7.63882 13.404 7.75182 13.5955 7.91033 13.8396C8.01983 14.0011 8.09533 14.2411 7.80083 14.4216C7.15181 14.8231 6.02327 14.2866 5.97027 14.2601C4.65673 13.4865 3.5587 12.4655 2.78467 11.069C2.03715 9.72493 1.60314 8.28289 1.53164 6.74384C1.51264 6.37233 1.62214 6.24082 1.99215 6.17332C2.47916 6.08332 2.98118 6.06432 3.46769 6.13582C5.52476 6.43633 7.27581 7.35586 8.74385 8.8129C9.58188 9.64243 10.2159 10.634 10.8689 11.6025C11.5634 12.631 12.3105 13.611 13.262 14.4146C13.598 14.6961 13.866 14.9101 14.1225 15.0681C13.349 15.1546 12.058 15.1731 11.1749 14.4746L11.1749 14.4736ZM12.141 8.25988C12.141 8.09488 12.273 7.96338 12.439 7.96338C12.4765 7.96338 12.5105 7.97088 12.541 7.98188C12.5825 7.99688 12.6205 8.01938 12.6505 8.05338C12.7035 8.10588 12.7335 8.18088 12.7335 8.25988C12.7335 8.42489 12.6015 8.55639 12.4355 8.55639C12.2695 8.55639 12.141 8.42489 12.141 8.25988ZM15.1415 9.79893C14.949 9.87793 14.7565 9.94544 14.5715 9.95294C14.2845 9.96794 13.9715 9.85143 13.8015 9.70893C13.5375 9.48742 13.3485 9.36342 13.2695 8.97691C13.2355 8.8119 13.2545 8.55639 13.2845 8.40989C13.3525 8.09438 13.277 7.89187 13.0545 7.70787C12.8735 7.55786 12.643 7.51636 12.39 7.51636C12.2955 7.51636 12.209 7.47486 12.1445 7.44136C12.039 7.38886 11.9519 7.25735 12.035 7.09585C12.0615 7.04335 12.19 6.91584 12.22 6.89334C12.5635 6.69784 12.9595 6.76184 13.326 6.90834C13.6655 7.04735 13.9225 7.30236 14.292 7.66287C14.6695 8.09838 14.7375 8.21838 14.9525 8.54539C15.1225 8.8009 15.277 9.06341 15.3831 9.36392C15.4471 9.55142 15.3641 9.70493 15.1415 9.79893Z'
    var FISH_LOGO_BOX = { width: 23.16, height: 17.04 }

    var MARK_BOX = 64
    // 几何按「几乎填满 64 画布」设计（约 90%）：DSH 自带图标都画到边，留白一多，
    // 同一个 size 下我们的图标看起来就会比旁边的小一圈。
    /** 内容区：鲸鱼。 */
    var MARK_WHALE = { top: 3.5, height: 42 }
    /** 地址栏：胶囊 + 左侧站点圆点（像一页网页的 URL 栏）。 */
    var MARK_BAR = { x: 3.5, y: 49.5, width: 57, height: 10.5, radius: 5.25 }
    var MARK_BAR_DOT = { cx: 11, cy: 54.75, radius: 1.75 }

    /** 鲸鱼在画布里的等比缩放与居中。 */
    function markWhale() {
      var scale = MARK_WHALE.height / FISH_LOGO_BOX.height
      return { scale: scale, x: (MARK_BOX - FISH_LOGO_BOX.width * scale) / 2 }
    }

    /**
     * 插件图标：鲸鱼 + 地址栏。
     * @param input 数字尺寸，或 DSH 引导位传进来的 { size, className }。
     */
    function DeepSeekMark(input) {
      var size = typeof input === 'number' ? input : input && typeof input.size === 'number' ? input.size : 16
      var className = input && typeof input === 'object' && typeof input.className === 'string' ? input.className : undefined
      var px = size
      var small = px < 20
      var stroke = small ? 3.8 : 3
      var dotRadius = small ? 2.3 : MARK_BAR_DOT.radius
      var whale = markWhale()
      return h('svg', {
        width: px,
        height: px,
        viewBox: '0 0 ' + MARK_BOX + ' ' + MARK_BOX,
        className: className,
        'aria-hidden': true,
        focusable: false,
      },
      h('g', {
        transform: 'translate(' + whale.x.toFixed(2) + ' ' + MARK_WHALE.top + ') scale(' + whale.scale.toFixed(4) + ')',
      },
      h('path', { d: FISH_LOGO_PATH, fill: 'currentColor' })),
      h('rect', {
        x: MARK_BAR.x,
        y: MARK_BAR.y,
        width: MARK_BAR.width,
        height: MARK_BAR.height,
        rx: MARK_BAR.radius,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: stroke,
      }),
      h('circle', {
        cx: MARK_BAR_DOT.cx,
        cy: MARK_BAR_DOT.cy,
        r: dotRadius,
        fill: 'currentColor',
      }))
    }

    // ────────────────────────── 内嵌浏览器 ──────────────────────────

    function signInFromUrl(url) {
      try {
        var parsed = new URL(url)
        if (parsed.hostname !== 'chat.deepseek.com') return 'ready'
        return /(^|\/)(sign[_-]?in|login|auth)(\/|$)/i.test(parsed.pathname) ? 'signin' : 'ready'
      } catch (e) {
        return 'ready'
      }
    }

    function noop() {}

    /**
     * 给 guest 一个「普通浏览器」的 UA。
     *
     * Electron 默认 UA 里带 `DeepSeek Harness/x` 与 `Electron/x`，chat.deepseek.com 的
     * 风控会据此弹「使用环境异常」的提示。把这两个 token 从宿主 UA 里摘掉即可：
     * 仍然保留真实的 macOS / Chromium 版本，不做伪造版本号那种更容易被识别的改写。
     */
    function guestUserAgent() {
      try {
        var ua = String(navigator.userAgent || '')
        ua = ua.replace(/\s*(?:Electron|DeepSeek Harness|dsh-desktop)\/[\w.\-]+/gi, '')
        return ua.replace(/\s{2,}/g, ' ').trim()
      } catch (e) {
        return ''
      }
    }

    // ─────────────────── 一键导入当前会话到 DSH ───────────────────

    /**
     * 为什么要绕这么一圈：DSH 里唯一被支持的“外来会话”入口是官方
     * `@deepseek-ai/dsh-deepseek-chat-import`（实验性 bundle）——它只吃官网导出的
     * `deepseek_data-*.zip`（manifest.json + chat_session_index.json + chat_sessions/*.json，
     * export_format_version = 3），再由它自己写 Session、附件、标题、投影缓存。
     * 所以这里不自己造 Session，而是在浏览器里**现搓一个同格式的 ZIP**：
     *   guest 取 → 官网 history_messages → 映射成导出格式 → ZIP（store，不压缩）→
     *   POST 官方路由 → 拿到 ndjson 进度/结果。官方插件关掉时只会 404，不写坏任何东西。
     */
    var IMPORT_ROUTE = 'api/deepseek-chat-import/archive'
    /** 宿主半提供的目标工作区查询（把标签页会话映射到工作区）。 */
    var TARGET_ROUTE = 'dsh-deepseek-web/api/target'
    /** 官网会话页形如 https://chat.deepseek.com/a/chat/s/<uuid>。 */
    var SESSION_PATH = /\/a\/chat\/s\/([0-9A-Za-z_-]{8,})/
    /** 导出格式里我们映射的 fragment 类型；其余一律丢弃。 */
    var EXPORT_FRAGMENTS = ['REQUEST', 'RESPONSE', 'THINK', 'TOOL_SEARCH', 'TOOL_OPEN', 'READ_LINK', 'FILE']

    /** 从 guest 地址里取官网会话 id；取不到返回空串。 */
    function sessionIdFromUrl(url) {
      var text = String(url || '')
      var path = SESSION_PATH.exec(text)
      if (path !== null) return path[1]
      var query = /[?&]chat_session_id=([^&#]+)/.exec(text)
      return query === null ? '' : decodeURIComponent(query[1])
    }

    /**
     * 时间归一：官网给的是秒（偶尔毫秒），导出格式要 RFC 3339。
     * 无法解析时返回空串，由调用方回退到会话时间。
     */
    function isoFromTime(value) {
      var number = typeof value === 'number' ? value : Number(value)
      if (!isFinite(number) || number <= 0) return ''
      var date = new Date(number > 1e12 ? number : number * 1000)
      return isNaN(date.getTime()) ? '' : date.toISOString()
    }

    /** 依次尝试若干字段名，取第一个字符串（兼容 snake_case / camelCase）。 */
    function textOf(source, keys) {
      if (!source || typeof source !== 'object') return ''
      for (var i = 0; i < keys.length; i += 1) {
        var value = source[keys[i]]
        if (typeof value === 'string') return value
      }
      return ''
    }

    function numberOrNull(value) {
      return typeof value === 'number' && isFinite(value) && value >= 0 ? value : null
    }

    /** 官网 fragment → 导出 fragment；不能忠实的形态直接丢（宁缺勿错）。 */
    function mapFragment(fragment) {
      if (!fragment || typeof fragment !== 'object') return null
      var type = String(fragment.type || '').toUpperCase()
      if (EXPORT_FRAGMENTS.indexOf(type) < 0) return null
      var content = textOf(fragment, ['content', 'text'])
      if (type === 'REQUEST' || type === 'RESPONSE') return content === '' ? null : { type: type, content: content }
      if (type === 'THINK') {
        if (content === '') return null
        var thought = { type: 'THINK', content: content }
        var elapsed = numberOrNull(fragment.elapsed_secs != null ? fragment.elapsed_secs : fragment.elapsedSecs)
        if (elapsed !== null) thought.elapsed_secs = elapsed
        return thought
      }
      if (type === 'TOOL_SEARCH') {
        var queries = Array.isArray(fragment.queries) ? fragment.queries.filter(function (item) { return typeof item === 'string' }) : []
        var rows = Array.isArray(fragment.results) ? fragment.results : (Array.isArray(fragment.search_results) ? fragment.search_results : [])
        if (queries.length === 0 && rows.length === 0) return null
        var search = {
          type: 'TOOL_SEARCH',
          queries: queries,
          results: rows.map(function (row) {
            var published = row && (row.published_at != null ? row.published_at : row.publishedAt)
            return {
              url: textOf(row, ['url']),
              title: textOf(row, ['title']) || null,
              snippet: textOf(row, ['snippet']) || null,
              published_at: typeof published === 'string' ? published : null,
            }
          }).filter(function (row) { return row.url !== '' }),
        }
        var stage = numberOrNull(fragment.stage_id != null ? fragment.stage_id : fragment.stageId)
        if (stage !== null) search.stage_id = stage
        if (typeof fragment.status === 'string') search.status = fragment.status
        return search
      }
      if (type === 'TOOL_OPEN') {
        var result = fragment.result && typeof fragment.result === 'object' ? fragment.result : null
        var opened = textOf(fragment, ['url']) || textOf(result, ['url'])
        return {
          type: 'TOOL_OPEN',
          status: typeof fragment.status === 'string' ? fragment.status : 'FINISHED',
          url: opened === '' ? null : opened,
          title: textOf(fragment, ['title']) || textOf(result, ['title']) || null,
        }
      }
      if (type === 'READ_LINK') {
        var links = Array.isArray(fragment.results) ? fragment.results : (Array.isArray(fragment.links) ? fragment.links : [])
        var mappedLinks = links.map(function (link) {
          return { url: textOf(link, ['url']) || null, title: textOf(link, ['title']) || null }
        }).filter(function (link) { return link.url !== null || link.title !== null })
        return mappedLinks.length === 0 ? null : { type: 'READ_LINK', results: mappedLinks }
      }
      if (type === 'FILE') {
        var files = Array.isArray(fragment.files) ? fragment.files : []
        var mappedFiles = []
        for (var i = 0; i < files.length; i += 1) {
          var entry = files[i]
          if (!entry || typeof entry !== 'object') continue
          var id = textOf(entry, ['id', 'file_id', 'fileId'])
          var fileName = textOf(entry, ['file_name', 'fileName', 'name'])
          if (id === '' || fileName === '') continue
          mappedFiles.push({
            id: id,
            file_name: fileName,
            file_size: typeof entry.file_size === 'number' ? entry.file_size : 0,
            is_image: entry.is_image === true || entry.isImage === true,
            // 我们没有图片字节：留 null，官方导入器会把它变成不可打开的合成文件卡片。
            export_path: null,
          })
        }
        return mappedFiles.length === 0 ? null : { type: 'FILE', files: mappedFiles }
      }
      return null
    }

    /** 消息排序权重：越“新”越大（时间优先，同时间用 id 兜底）。 */
    function messageRank(message) {
      var time = Number(message.inserted_at != null ? message.inserted_at : message.insertedAt)
      if (!isFinite(time)) time = 0
      var id = Number(message.message_id != null ? message.message_id : message.id)
      return (isFinite(time) ? time : 0) * 1000 + (isFinite(id) ? id % 1000 : 0)
    }

    /** 每层取“最新”的孩子，得到官网当前展示的那条路径。 */
    function pickBranch(messages) {
      var byId = {}
      var order = []
      var i
      for (i = 0; i < messages.length; i += 1) {
        var message = messages[i]
        if (!message || typeof message !== 'object') continue
        var id = Number(message.message_id != null ? message.message_id : message.id)
        if (!isFinite(id)) continue
        byId[id] = message
        order.push(id)
      }
      var children = {}
      var roots = []
      for (i = 0; i < order.length; i += 1) {
        var current = byId[order[i]]
        var parentId = Number(current.parent_id)
        if (current.parent_id == null || !isFinite(parentId) || byId[parentId] === undefined) {
          roots.push(current)
          continue
        }
        if (children[parentId] === undefined) children[parentId] = []
        children[parentId].push(current)
      }
      function latest(list) {
        var best = null
        for (var k = 0; k < list.length; k += 1) {
          if (best === null || messageRank(list[k]) >= messageRank(best)) best = list[k]
        }
        return best
      }
      var chain = []
      var node = latest(roots)
      var guard = 0
      while (node !== null && guard < 20000) {
        chain.push(node)
        var key = Number(node.message_id != null ? node.message_id : node.id)
        var next = children[key]
        node = next && next.length ? latest(next) : null
        guard += 1
      }
      return chain
    }

    /**
     * 官网会话 → 导出会话文件的消息数组（线性链）。
     * 空消息会被丢掉，再由我们重排 id/parent_id，避免官方的分支选择在半途断链。
     */
    function buildMessages(session, messages) {
      var chain = pickBranch(Array.isArray(messages) ? messages : [])
      var fallbackTime = isoFromTime(session && (session.updated_at != null ? session.updated_at : session.updatedAt)) || new Date().toISOString()
      var kept = []
      var hasRequest = false
      var hasResponse = false
      for (var i = 0; i < chain.length; i += 1) {
        var raw = chain[i]
        var fragments = Array.isArray(raw.fragments) ? raw.fragments.map(mapFragment).filter(function (item) { return item !== null }) : []
        if (fragments.length === 0) continue
        for (var j = 0; j < fragments.length; j += 1) {
          if (fragments[j].type === 'REQUEST') hasRequest = true
          if (fragments[j].type === 'RESPONSE') hasResponse = true
        }
        var role = String(raw.role || '').toUpperCase() === 'ASSISTANT' ? 'ASSISTANT' : 'USER'
        kept.push({
          role: role,
          status: typeof raw.status === 'string' && raw.status !== '' ? raw.status : 'FINISHED',
          inserted_at: isoFromTime(raw.inserted_at != null ? raw.inserted_at : raw.insertedAt) || fallbackTime,
          fragments: fragments,
        })
      }
      if (!hasRequest || !hasResponse) return null
      var exported = []
      for (var k = 0; k < kept.length; k += 1) {
        exported.push({
          id: k + 1,
          parent_id: k === 0 ? null : k,
          role: kept[k].role,
          status: kept[k].status,
          inserted_at: kept[k].inserted_at,
          fragments: kept[k].fragments,
        })
      }
      return exported
    }

    /** 组装导出格式的三个文件内容；内容不够时返回 null。 */
    function buildExport(session, messages, fallbackId) {
      var exported = buildMessages(session, messages)
      if (exported === null) return null
      var id = String((session && session.id) || fallbackId || '').replace(/[\\/\u0000]/g, '_')
      if (id === '') return null
      var title = session && typeof session.title === 'string' ? session.title : null
      var inserted = exported[0].inserted_at
      var updated = isoFromTime(session && (session.updated_at != null ? session.updated_at : session.updatedAt)) || exported[exported.length - 1].inserted_at
      return {
        id: id,
        title: title,
        manifest: { export_format_version: 3 },
        index: [{ id: id, inserted_at: inserted, updated_at: updated }],
        conversation: { id: id, title: title, current_message_id: exported[exported.length - 1].id, inserted_at: inserted, messages: exported },
      }
    }

    var CRC_TABLE = null
    function crc32(bytes) {
      if (CRC_TABLE === null) {
        CRC_TABLE = new Int32Array(256)
        for (var i = 0; i < 256; i += 1) {
          var value = i
          for (var bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1
          CRC_TABLE[i] = value
        }
      }
      var crc = -1
      for (var index = 0; index < bytes.length; index += 1) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[index]) & 0xFF]
      return (crc ^ -1) >>> 0
    }

    /**
     * 手搓 store（不压缩）ZIP：官方导入器对 stored 条目只校验“声明大小 == 实际字节数”，
     * 所以我们不需要引 zlib，也不依赖任何浏览器压缩 API。
     */
    function zipStore(entries) {
      var encoder = new TextEncoder()
      var chunks = []
      var central = []
      var offset = 0
      for (var i = 0; i < entries.length; i += 1) {
        var name = encoder.encode(entries[i].name)
        var data = entries[i].data
        var crc = crc32(data)
        var local = new Uint8Array(30 + name.length)
        var localView = new DataView(local.buffer)
        localView.setUint32(0, 0x04034B50, true)
        localView.setUint16(4, 20, true)
        localView.setUint16(6, 0x0800, true)
        localView.setUint16(8, 0, true)
        localView.setUint16(10, 0, true)
        localView.setUint16(12, 0x5C21, true)
        localView.setUint32(14, crc, true)
        localView.setUint32(18, data.length, true)
        localView.setUint32(22, data.length, true)
        localView.setUint16(26, name.length, true)
        localView.setUint16(28, 0, true)
        local.set(name, 30)
        chunks.push(local, data)
        var header = new Uint8Array(46 + name.length)
        var headerView = new DataView(header.buffer)
        headerView.setUint32(0, 0x02014B50, true)
        headerView.setUint16(4, 20, true)
        headerView.setUint16(6, 20, true)
        headerView.setUint16(8, 0x0800, true)
        headerView.setUint16(10, 0, true)
        headerView.setUint16(12, 0, true)
        headerView.setUint16(14, 0x5C21, true)
        headerView.setUint32(16, crc, true)
        headerView.setUint32(20, data.length, true)
        headerView.setUint32(24, data.length, true)
        headerView.setUint16(28, name.length, true)
        headerView.setUint16(30, 0, true)
        headerView.setUint16(32, 0, true)
        headerView.setUint16(34, 0, true)
        headerView.setUint16(36, 0, true)
        headerView.setUint32(38, 0, true)
        headerView.setUint32(42, offset, true)
        header.set(name, 46)
        central.push(header)
        offset += local.length + data.length
      }
      var centralSize = 0
      for (var c = 0; c < central.length; c += 1) centralSize += central[c].length
      var end = new Uint8Array(22)
      var endView = new DataView(end.buffer)
      endView.setUint32(0, 0x06054B50, true)
      endView.setUint16(4, 0, true)
      endView.setUint16(6, 0, true)
      endView.setUint16(8, entries.length, true)
      endView.setUint16(10, entries.length, true)
      endView.setUint32(12, centralSize, true)
      endView.setUint32(16, offset, true)
      endView.setUint16(20, 0, true)
      var total = offset + centralSize + end.length
      var out = new Uint8Array(total)
      var at = 0
      var parts = chunks.concat(central, [end])
      for (var p = 0; p < parts.length; p += 1) {
        out.set(parts[p], at)
        at += parts[p].length
      }
      return out
    }

    /** 导出格式的三个条目（manifest 放第一条，最省心的兼容姿势）。 */
    function archiveEntries(payload) {
      var encoder = new TextEncoder()
      return [
        { name: 'manifest.json', data: encoder.encode(JSON.stringify(payload.manifest)) },
        { name: 'chat_session_index.json', data: encoder.encode(JSON.stringify(payload.index)) },
        { name: 'chat_sessions/' + payload.id + '.json', data: encoder.encode(JSON.stringify(payload.conversation)) },
      ]
    }

    /**
     * 在 guest（chat.deepseek.com 自己的源）里跑的脚本：读官网自己的登录 token，
     * 调它自己的 /api/v0/chat/history_messages，把原始会话交回宿主页面。
     * 这里只能用它自己的 API —— 没有 cookie 之外的凭据可用。
     */
    function guestHistoryScript(sessionId) {
      return [
        '(function () {',
        '  var id = ' + JSON.stringify(String(sessionId)) + ';',
        '  function readValue(key) {',
        '    try {',
        '      var raw = window.localStorage.getItem(key);',
        '      if (!raw) return null;',
        '      var parsed = JSON.parse(raw);',
        '      if (parsed && typeof parsed === \'object\' && \'value\' in parsed) return parsed.value;',
        '      return parsed;',
        '    } catch (error) { return null; }',
        '  }',
        '  var token = readValue(\'userToken\');',
        '  if (!token) return Promise.resolve({ ok: false, reason: \'unauthenticated\' });',
        '  return fetch(\'/api/v0/chat/history_messages?chat_session_id=\' + encodeURIComponent(id), {',
        '    credentials: \'same-origin\',',
        '    headers: { authorization: \'Bearer \' + token },',
        '  }).then(function (response) {',
        '    return response.text().then(function (text) {',
        '      var json = null;',
        '      try { json = JSON.parse(text); } catch (error) { json = null; }',
        '      if (!response.ok) return { ok: false, reason: \'http\', status: response.status, body: String(text).slice(0, 300) };',
        '      if (!json) return { ok: false, reason: \'not-json\', body: String(text).slice(0, 300) };',
        '      var data = json.data || {};',
        '      var biz = data.biz_data || data;',
        '      if (!biz || !biz.chat_session) {',
        '        return { ok: false, reason: \'biz\', code: data.biz_code != null ? data.biz_code : json.code, message: data.biz_msg || json.msg || \'\' };',
        '      }',
        '      return { ok: true, session: biz.chat_session, messages: biz.chat_messages || [] };',
        '    });',
        '  }).catch(function (error) { return { ok: false, reason: \'network\', message: String((error && error.message) || error) }; });',
        '})()',
      ].join('\n')
    }

    /**
     * guest 侧会话列表：用官网自己的 /api/v0/chat_session/fetch_page（lte 游标首页），
     * 和官网侧栏「最近会话」是同一份数据。只取标题/时间，不碰消息体。
     */
    function guestSessionsScript(limit) {
      return [
        '(function () {',
        '  var count = ' + JSON.stringify(String(limit || 60)) + ';',
        '  function readValue(key) {',
        '    try {',
        '      var raw = window.localStorage.getItem(key);',
        '      if (!raw) return null;',
        '      var parsed = JSON.parse(raw);',
        '      if (parsed && typeof parsed === \'object\' && \'value\' in parsed) return parsed.value;',
        '      return parsed;',
        '    } catch (error) { return null; }',
        '  }',
        '  var token = readValue(\'userToken\');',
        '  if (!token) return Promise.resolve({ ok: false, reason: \'unauthenticated\' });',
        '  var query = \'count=\' + encodeURIComponent(count) + \'&lte_cursor.pinned=false\';',
        '  return fetch(\'/api/v0/chat_session/fetch_page?\' + query, {',
        '    credentials: \'same-origin\',',
        '    headers: { authorization: \'Bearer \' + token },',
        '  }).then(function (response) {',
        '    return response.text().then(function (text) {',
        '      var json = null;',
        '      try { json = JSON.parse(text); } catch (error) { json = null; }',
        '      if (!response.ok) return { ok: false, reason: \'http\', status: response.status, body: String(text).slice(0, 300) };',
        '      if (!json) return { ok: false, reason: \'not-json\', body: String(text).slice(0, 300) };',
        '      var data = json.data || {};',
        '      var biz = data.biz_data || data;',
        '      var rows = biz && Array.isArray(biz.chat_sessions) ? biz.chat_sessions : null;',
        '      if (rows === null) return { ok: false, reason: \'biz\', code: data.biz_code != null ? data.biz_code : json.code, message: data.biz_msg || json.msg || \'\' };',
        '      return {',
        '        ok: true,',
        '        sessions: rows.map(function (row) {',
        '          return {',
        '            id: row && typeof row.id === \'string\' ? row.id : \'\',',
        '            title: row && typeof row.title === \'string\' ? row.title : \'\',',
        '            updated_at: row && typeof row.updated_at === \'number\' ? row.updated_at : 0,',
        '            pinned: !!(row && row.pinned),',
        '          };',
        '        }).filter(function (row) { return row.id !== \'\'; }),',
        '      };',
        '    });',
        '  }).catch(function (error) { return { ok: false, reason: \'network\', message: String((error && error.message) || error) }; });',
        '})()',
      ].join('\n')
    }
    /**
     * 问宿主半要工作区表：`workspaces` 给选择器用，`defaultId` 是「当前工作区」
     * （标签页所在 DSH 会话的归属；找不到归属时宿主退到最近更新的那个）。
     */
    function fetchWorkspaces(sessionId) {
      var url = new URL(TARGET_ROUTE + (sessionId ? '?sessionId=' + encodeURIComponent(sessionId) : ''), document.baseURI)
      return fetch(url.href, { credentials: 'same-origin' }).then(function (response) {
        if (!response.ok) return null
        return response.json().then(function (json) {
          if (!json) return null
          var workspaces = Array.isArray(json.workspaces) ? json.workspaces.filter(function (item) { return item && typeof item.id === 'string' }) : []
          // 兼容只有单个结果的旧宿主半：至少把「当前工作区」当一项给选择器。
          if (workspaces.length === 0 && typeof json.workspaceId === 'string' && json.workspaceId !== '') {
            workspaces = [{ id: json.workspaceId, title: json.title || '', path: json.path || '' }]
          }
          if (workspaces.length === 0) return null
          var defaultId = json.defaultId || json.workspaceId || workspaces[0].id
          return { workspaces: workspaces, defaultId: defaultId }
        }, function () { return null })
      }).catch(function () { return null })
    }

    /** 把归档 POST 给官方导入路由，跟完 ndjson 进度，返回最终 outcome。 */
    function uploadArchive(blob, workspaceId, onProgress, signal) {
      return new Promise(function (resolve) {
        var url = new URL(IMPORT_ROUTE + '?' + new URLSearchParams({ workspaceId: String(workspaceId) }).toString(), document.baseURI)
        var xhr = new XMLHttpRequest()
        var settled = false
        var parsed = 0
        var outcome = null
        var invalid = false
        function settle(result) {
          if (settled) return
          settled = true
          resolve(result)
        }
        function take() {
          if (settled) return
          var text = xhr.responseText || ''
          for (var end = text.indexOf('\n', parsed); end >= 0; end = text.indexOf('\n', parsed)) {
            var line = text.slice(parsed, end)
            parsed = end + 1
            var value = null
            try { value = JSON.parse(line) } catch (error) { value = null }
            if (!value || (value.type !== 'progress' && value.type !== 'outcome')) { invalid = true; return }
            if (value.type === 'progress') {
              if (typeof value.done === 'number' && typeof value.total === 'number') onProgress({ phase: 'importing', done: value.done, total: value.total })
            } else {
              outcome = value.outcome
            }
          }
        }
        xhr.open('POST', url.href)
        xhr.setRequestHeader('content-type', 'application/octet-stream')
        xhr.upload.onprogress = function (event) {
          if (event.lengthComputable && event.total > 0) onProgress({ phase: 'uploading', fraction: event.loaded / event.total })
        }
        xhr.upload.onload = function () { onProgress({ phase: 'reading' }) }
        xhr.onprogress = function () { if (xhr.status === 200) take() }
        xhr.onload = function () {
          if (settled) return
          if (xhr.status !== 200) { settle({ ok: false, transport: 'HTTP ' + xhr.status, status: xhr.status }); return }
          take()
          if (invalid || !outcome) { settle({ ok: false, transport: 'invalid-answer' }); return }
          settle({ ok: true, outcome: outcome })
        }
        xhr.onerror = function () { settle({ ok: false, transport: 'network' }) }
        xhr.onabort = function () { settle({ ok: false, transport: 'aborted' }) }
        if (signal) signal.addEventListener('abort', function () { xhr.abort() }, { once: true })
        xhr.send(blob)
      })
    }

    /** 一键导入：guest 取会话 → 拼导出 ZIP → 官方路由写入 → 返回结果。 */
    async function importToDsh(view, options) {
      var opts = options || {}
      var url = ''
      try { url = view && typeof view.getURL === 'function' ? view.getURL() || '' : '' } catch (error) { url = '' }
      // 选择器选了哪个官网会话就导哪个；没选才退回「当前页面地址里的那个」。
      var sessionId = typeof opts.guestSessionId === 'string' && opts.guestSessionId !== '' ? opts.guestSessionId : sessionIdFromUrl(url)
      if (sessionId === '') return { ok: false, reason: 'no-session' }
      if (!view || typeof view.executeJavaScript !== 'function') return { ok: false, reason: 'no-guest' }
      var raw = null
      try {
        raw = await view.executeJavaScript(guestHistoryScript(sessionId), true)
      } catch (error) {
        return { ok: false, reason: 'guest', message: String((error && error.message) || error) }
      }
      if (!raw || raw.ok !== true) return { ok: false, reason: 'fetch', detail: raw || null }
      var payload = buildExport(raw.session, raw.messages, sessionId)
      if (payload === null) return { ok: false, reason: 'no-content' }
      // 工作区由调用方（选择器）决定；没给才回落到宿主算出的「当前工作区」。
      var workspaceId = typeof opts.workspaceId === 'string' && opts.workspaceId !== '' ? opts.workspaceId : ''
      var target = null
      if (workspaceId === '') {
        target = await fetchWorkspaces(opts.tabSessionId)
        if (target === null) return { ok: false, reason: 'no-workspace' }
        workspaceId = target.defaultId
      }
      var bytes = zipStore(archiveEntries(payload))
      var answer = await uploadArchive(new Blob([bytes], { type: 'application/zip' }), workspaceId, opts.onProgress || function () {}, opts.signal)
      if (!answer.ok) return { ok: false, reason: 'upload', upload: answer, workspace: target }
      var outcome = answer.outcome
      if (!outcome || outcome.ok !== true) return { ok: false, reason: 'host', upload: outcome, workspace: target }
      return { ok: true, result: outcome.value, workspace: target }
    }
    /**
     * 挂一个主进程批准的 webview guest。
     *
     * 注意：租约在**主进程**里签发，渲染进程只是把 `<webview>` 的属性摆对：
     * name = lease、partition = 主进程给的、src = about:blank#lease。
     * 任何一项对不上，主进程的 will-attach-webview 会直接拒绝挂载（这是安全边界，
     * 不是可以绕开的限制）。
     */
    function useGuest(stageRef, onPhase, currentSessionId, enabled) {
      var viewRef = React.useRef(null)

      var active = enabled !== false

      React.useEffect(function () {
        var stage = stageRef.current
        if (!stage) return
        // 「不挂载」= 这个实例暂时不该占一份网页进程（例如浮窗已经开着同一页）。
        if (!active) return

        var carrier = window.dshDesktop
        var bridge = carrier && carrier.protocolVersion === 1 ? carrier.browser : undefined
        if (!bridge || typeof bridge.acquire !== 'function') {
          onPhase({ phase: 'unsupported' })
          return
        }

        var disposed = false
        var view = null
        var lease = null
        var firstDocument = true
        var unsubscribeOpen = null
        // 登录态续期：只尝试一次回填；快照轮询在 guest 关掉时一起收。
        var restoredLogin = false
        var snapshotTimer = null
        var snapshotInterval = null
        // 见过 token 之后再见不到，就是网页版里登出了：清掉快照，别把登出吞了。
        var sawToken = false

        /** 这个标签页属于哪个 DSH 会话：链接要落在同一个会话的右侧栏里。 */
        function tabSessionId() {
          try {
            return currentSessionId ? currentSessionId() : undefined
          } catch (error) {
            return undefined
          }
        }

        /** 网页版里点开的链接（window.open / 跨站 <a>）都在这里收口。 */
        function onLinkRequested(raw) {
          if (disposed) return
          openLinkInSidebar(raw, tabSessionId())
        }

        /** 把网页版当前的登录凭据存一份到宿主（分区是内存的，重启就靠它）。 */
        function snapshotLogin() {
          snapshotTimer = null
          if (disposed || !view || !rememberLogin()) return
          if (typeof view.executeJavaScript !== 'function') return
          var target = view
          target.executeJavaScript(guestSessionSnapshotScript(), false).then(function (raw) {
            if (disposed) return
            var parsed = null
            try { parsed = raw ? JSON.parse(raw) : null } catch (error) { parsed = null }
            var token = parsed && parsed.local ? parsed.local.userToken : null
            var hasToken = typeof token === 'string' && token !== ''
            var cleared = false
            if (hasToken) {
              sawToken = true
            } else if (sawToken) {
              // 登出（或凭据被站点清掉）：跟着清，下次启动不再自动回填。
              cleared = clearSessionSnapshot()
              sawToken = false
            }
            var saved = cleared ? false : writeSessionSnapshot(raw)
            try {
              var probe = window.__dshDeepSeekWeb
              if (probe) probe.session = { saved: saved, cleared: cleared, at: new Date().toISOString() }
            } catch (error) { /* 忽略 */ }
          }).catch(noop)
        }

        /** 页面动过（加载完 / 路由变化）后稍等再存一次，避免打断正在进行的跳转。 */
        function scheduleSnapshot(delay) {
          if (disposed) return
          if (snapshotTimer !== null) clearTimeout(snapshotTimer)
          snapshotTimer = setTimeout(snapshotLogin, delay)
        }

        /**
         * 全新 guest 的第一份网页版文档：把上次的快照回填进去，改动过就刷新一次，
         * 让站点按「已登录」启动。每份 guest 只试一次，token 过期就老老实实去登录。
         */
        function restoreLogin() {
          if (!rememberLogin()) return
          var raw = readSessionSnapshot()
          if (raw === null || !view) return
          if (typeof view.executeJavaScript !== 'function') return
          var target = view
          target.executeJavaScript(guestSessionRestoreScript(raw), false).then(function (result) {
            if (disposed) return
            var outcome = null
            try { outcome = JSON.parse(result) } catch (error) { outcome = null }
            if (!outcome || outcome.changed !== true) return
            // 回填成功：此后一旦网页版把 token 清掉（登录失效/主动登出），快照跟着作废。
            sawToken = true
            target.reload()
          }).catch(noop)
        }

        function currentUrl() {
          try {
            return view && typeof view.getURL === 'function' ? view.getURL() || '' : ''
          } catch (e) {
            return ''
          }
        }

        function onNavigate() {
          if (disposed) return
          var url = currentUrl()
          if (!url || url.indexOf('about:blank') === 0) return
          onPhase({ phase: signInFromUrl(url), url: url })
          scheduleSnapshot(2000)
        }

        function onDomReady() {
          if (disposed || !view) return
          // 每份新文档都要重新挂一次点击拦截（boot 文档也挂，无副作用）。
          if (typeof view.executeJavaScript === 'function') {
            try {
              var injected = view.executeJavaScript(linkBridgeScript(), false)
              if (injected && typeof injected.catch === 'function') injected.catch(noop)
            } catch (e) { /* guest 还没就绪：下一份文档再挂 */ }
          }
          if (firstDocument) {
            firstDocument = false
            onPhase({ phase: 'loading' })
            view.loadURL(HOME).catch(noop)
            return
          }
          if (!restoredLogin) {
            restoredLogin = true
            restoreLogin()
          }
          onNavigate()
        }

        /** guest 的 console 回传 → 侧栏网页标签（见 linkBridgeScript）。 */
        function onConsoleMessage(event, level, message) {
          if (disposed) return
          var requested = linkRequestFromConsole(event, level, message)
          if (requested === null) return
          onLinkRequested(requested)
        }

        function onFinishLoad() {
          if (disposed) return
          onPhase({ phase: signInFromUrl(currentUrl()), url: currentUrl() })
          scheduleSnapshot(1200)
        }

        function onFail(event) {
          if (disposed) return
          if (event && event.errorCode === -3) return
          if (event && event.isMainFrame === false) return
          onPhase({ phase: 'error', message: (event && event.errorDescription) || t('errorFallback') })
        }

        bridge.acquire(WORKSPACE_KEY).then(function (reservation) {
          if (disposed) {
            bridge.release(reservation.lease).catch(noop)
            return
          }
          lease = reservation.lease
          view = document.createElement('webview')
          view.className = 'dsw-view'
          view.setAttribute('name', lease)
          view.setAttribute('partition', reservation.partition)
          view.setAttribute('allowpopups', '')
          view.setAttribute('src', 'about:blank#' + lease)
          var ua = guestUserAgent()
          if (ua) view.setAttribute('useragent', ua)
          view.addEventListener('dom-ready', onDomReady)
          view.addEventListener('did-navigate', onNavigate)
          view.addEventListener('did-navigate-in-page', onNavigate)
          view.addEventListener('did-finish-load', onFinishLoad)
          view.addEventListener('did-fail-load', onFail)
          view.addEventListener('console-message', onConsoleMessage)
          // 主进程把 guest 的 window.open 转给租约持有者（正是我们）：别丢，开到侧栏里。
          if (typeof bridge.onOpenRequested === 'function') {
            try {
              unsubscribeOpen = bridge.onOpenRequested(lease, onLinkRequested)
            } catch (e) { /* 老壳没有这个通道：只靠点击拦截 */ }
          }
          viewRef.current = view
          // 调试钩子：控制台里 `__dshDeepSeekWeb.view` 可看 guest 当前地址 / UA；
          // `linkBridge` 说明这台壳走的是哪条链接通道（ipc+click / click-only）。
          try {
            window.__dshDeepSeekWeb = window.__dshDeepSeekWeb || {}
            window.__dshDeepSeekWeb.view = view
            window.__dshDeepSeekWeb.linkBridge = typeof bridge.onOpenRequested === 'function' ? 'ipc+click' : 'click-only'
          } catch (e) { /* 忽略 */ }
          stage.appendChild(view)
          // 登录是 SPA 内的状态变化，不一定有整页加载：定时兜底存一次。
          snapshotInterval = setInterval(snapshotLogin, 15000)
        }).catch(function (error) {
          if (disposed) return
          onPhase({ phase: 'error', message: String((error && error.message) || error) })
        })

        return function () {
          disposed = true
          viewRef.current = null
          if (snapshotTimer !== null) clearTimeout(snapshotTimer)
          if (snapshotInterval !== null) clearInterval(snapshotInterval)
          snapshotTimer = null
          snapshotInterval = null
          if (unsubscribeOpen !== null) {
            try { unsubscribeOpen() } catch (e) { /* 租约已经没了 */ }
            unsubscribeOpen = null
          }
          if (view !== null) {
            try {
              view.removeEventListener('dom-ready', onDomReady)
              view.removeEventListener('did-navigate', onNavigate)
              view.removeEventListener('did-navigate-in-page', onNavigate)
              view.removeEventListener('did-finish-load', onFinishLoad)
              view.removeEventListener('did-fail-load', onFail)
              view.removeEventListener('console-message', onConsoleMessage)
            } catch (e) { /* 元素随 guest 一起没了 */ }
            try { view.remove() } catch (e) { /* 同上 */ }
            view = null
          }
          if (lease !== null) {
            var owned = lease
            lease = null
            bridge.release(owned).catch(noop)
          }
        }
      }, [active])

      return viewRef
    }

    /** 左栏导航行与主区面板共用的 id。 */
    var PANEL_ID = 'deepseek-web'
    /** layout 服务（点「回到会话」时清空 activePanelId）。 */
    var layoutService = null

    function closeMainPanel() {
      if (!layoutService || typeof layoutService.selectPanel !== 'function') return
      try { layoutService.selectPanel(null) } catch (error) { /* 面板已经卸了 */ }
    }

    // ─────────────────── 独立浮窗：状态、几何与图标零件 ───────────────────
    //
    // 与 dsh-gpt-web 的浮窗同一套实现（两边各自独立，不互相依赖）：右侧栏是「会话的座位」
    // （`rightbar.session` / `sidebar.right.pane.tab` 都是 scope: "session"），没有会话就
    // 打不开；浮窗挂在 root 作用域的 `shell.overlay` 里，不依附任何会话。

    var floatStore = { open: false, watchers: [] }

    function setFloatOpen(open) {
      var next = open === true
      if (floatStore.open === next) return floatStore.open
      floatStore.open = next
      var watchers = floatStore.watchers.slice()
      for (var i = 0; i < watchers.length; i += 1) {
        try { watchers[i](next) } catch (error) { /* 单个订阅者出错不影响其它 */ }
      }
      return next
    }

    function toggleFloat() {
      return setFloatOpen(!floatStore.open)
    }

    function useFloatOpen() {
      var [open, setOpen] = React.useState(floatStore.open)
      React.useEffect(function () {
        function watcher(next) { setOpen(next) }
        floatStore.watchers.push(watcher)
        setOpen(floatStore.open)
        return function () {
          var index = floatStore.watchers.indexOf(watcher)
          if (index >= 0) floatStore.watchers.splice(index, 1)
        }
      }, [])
      return open
    }

    function clampToViewport(value, min, max) {
      if (max < min) return min
      return Math.min(Math.max(value, min), max)
    }

    /** 浮窗最小尺寸。 */
    var FLOAT_MIN = { width: 360, height: 300 }

    /** 拖动整体：只挪位置，尺寸不变。 */
    function rectAfterDrag(start, dx, dy, viewport) {
      return {
        x: clampToViewport(start.x + dx, 8, viewport.width - start.w - 8),
        y: clampToViewport(start.y + dy, 8, viewport.height - start.h - 8),
        w: start.w,
        h: start.h,
      }
    }

    /** 按方向缩放：四条边各自独立，四个角等于相邻两条边同时生效。 */
    function rectAfterResize(start, dir, dx, dy, viewport) {
      var left = start.x
      var top = start.y
      var right = start.x + start.w
      var bottom = start.y + start.h
      if (String(dir).indexOf('w') >= 0) left = clampToViewport(start.x + dx, 8, right - FLOAT_MIN.width)
      if (String(dir).indexOf('e') >= 0) right = clampToViewport(start.x + start.w + dx, left + FLOAT_MIN.width, viewport.width - 8)
      if (String(dir).indexOf('n') >= 0) top = clampToViewport(start.y + dy, 8, bottom - FLOAT_MIN.height)
      if (String(dir).indexOf('s') >= 0) bottom = clampToViewport(start.y + start.h + dy, top + FLOAT_MIN.height, viewport.height - 8)
      return { x: left, y: top, w: right - left, h: bottom - top }
    }

    var FLOAT_GRIPS = ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se']

    /** 工具栏小图标：24 格描边路径，跟 currentColor 走。 */
    function Glyph(input) {
      var size = typeof input === 'number' ? input : input && typeof input.size === 'number' ? input.size : 13
      var d = input && typeof input.path === 'string' ? input.path : ''
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
      }, h('path', { d: d }))
    }

    var GLYPH = {
      import: 'M12 4v10M8 10l4 4 4-4M5 19h14',
      retry: 'M20 12a8 8 0 1 1-2.4-5.7M20 4v4h-4',
      signIn: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
      reload: 'M20 12a8 8 0 1 1-2.4-5.7M20 4v4h-4',
      external: 'M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
      full: 'M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5',
      restore: 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5',
      close: 'M6 6l12 12M18 6L6 18',
    }

    function IconButton(props) {
      return h('button', {
        type: 'button',
        className: 'dsw-icon' + (props.primary ? ' is-primary' : ''),
        title: props.title,
        'aria-label': props.title,
        onClick: props.onClick,
        disabled: props.disabled === true,
      }, Glyph({ path: props.path, size: 13 }))
    }

    function ToolButton(props) {
      return h('button', {
        type: 'button',
        className: 'dsw-tool' + (props.primary ? ' is-primary' : '') + (props.busy ? ' is-busy' : ''),
        onClick: props.onClick,
        title: props.title || props.children,
        disabled: props.disabled === true,
      }, props.children)
    }

    /** apply() 里塞进来的客户端服务（目前只用于导入后刷新会话列表；缺席不影响面板）。 */
    var services = {}

    /** 导入完成后让侧栏会话列表知道有新会话（导入不经过 live Agent，不会自己冒出来）。 */
    function refreshSessionList() {
      var sessions = services.sessions
      if (!sessions || typeof sessions.refresh !== 'function') return
      try {
        var outcome = sessions.refresh()
        if (outcome && typeof outcome.catch === 'function') outcome.catch(noop)
      } catch (error) { /* 刷新失败不影响导入结果 */ }
    }

    /** 只放行 http(s)、不带账号密码的链接；其余（javascript:、file:、data:…）一律丢弃。 */
    function externalLink(raw) {
      if (typeof raw !== 'string' || raw === '') return null
      var url
      try {
        url = new URL(raw)
      } catch (error) {
        return null
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
      if (url.username !== '' || url.password !== '') return null
      return url.href
    }

    /**
     * 右侧栏服务：可能比本插件晚就绪，所以每次现取；ctx 取不到时退回 apply 时那份。
     */
    function sidebarRightService() {
      var resolve = services.resolveSidebarRight
      if (typeof resolve === 'function') {
        try {
          var live = resolve()
          if (live) return live
        } catch (error) { /* 服务还没就绪：用下面那份 */ }
      }
      return services.sidebarRight
    }

    /**
     * 网页版里点出来的链接 → 右侧栏「网页」标签页（DSH 自带浏览器）。
     *
     * 为什么不是 `window.open`：guest 的弹窗被主进程按租约拒绝，渲染进程里再 open
     * 只会走系统浏览器；用户要的是「就在这里看」。所以优先用 DSH 的右侧栏浏览器标签，
     * 它跟官方会话里的链接是同一个去处（地址栏、前进后退、后台常驻都有）。
     * 万一那个标签类型没装（或当前没有会话在屏幕上），再退回系统浏览器，别把点击吞掉。
     */
    function openLinkInSidebar(raw, sessionId) {
      var url = externalLink(raw)
      if (url === null) return false
      var right = sidebarRightService()
      var params = { url: url }
      // openTab 打的是「屏幕上那个会话」，点链接时正是它；openTabIn 兜住后台会话。
      if (right && typeof right.openTab === 'function') {
        try {
          right.openTab(BROWSER_TAB_KIND, { params: params })
          return true
        } catch (error) { /* 没有会话在屏幕上：试下面按会话开 */ }
      }
      if (right && sessionId && typeof right.openTabIn === 'function') {
        try {
          right.openTabIn(sessionId, BROWSER_TAB_KIND, { params: params })
          return true
        } catch (error) { /* 网页标签类型不可用：往下走系统浏览器 */ }
      }
      try {
        window.open(url, '_blank', 'noopener')
        return true
      } catch (error) {
        return false
      }
    }

    /**
     * 注入 guest 的点击拦截脚本（每份新文档一份）。
     *
     * 主进程只把 `window.open` 的弹窗请求转给租约持有者；`<a href>` 的同标签跳转
     * 是允许的，会把整个面板导航走。这里在捕获阶段拦下「跨站 http(s) 链接」，
     * 既不改站内路由（相同 origin 直接放过），又把目标交给宿主开侧栏标签。
     * 通道用 console-message：guest 没有 preload，这是不碰主进程的唯一回传方式。
     */
    function linkBridgeScript() {
      return [
        '(function () {',
        '  if (window.__dshDeepSeekLinkBridge === true) return;',
        '  window.__dshDeepSeekLinkBridge = true;',
        '  var CHANNEL = ' + JSON.stringify(LINK_CHANNEL) + ';',
        '  function anchorOf(event) {',
        '    var path = typeof event.composedPath === "function" ? event.composedPath() : [];',
        '    for (var i = 0; i < path.length; i += 1) {',
        '      var node = path[i];',
        '      if (node && node.nodeType === 1 && node.tagName === "A") return node;',
        '    }',
        '    var element = event.target;',
        '    while (element && element.nodeType === 1) {',
        '      if (element.tagName === "A") return element;',
        '      element = element.parentNode;',
        '    }',
        '    return null;',
        '  }',
        '  document.addEventListener("click", function (event) {',
        '    if (event.defaultPrevented || event.button !== 0) return;',
        '    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;',
        '    var anchor = anchorOf(event);',
        '    if (anchor === null) return;',
        '    var href = anchor.getAttribute("href");',
        '    if (!href) return;',
        '    var url;',
        '    try { url = new URL(href, location.href); } catch (error) { return; }',
        '    if (url.protocol !== "http:" && url.protocol !== "https:") return;',
        '    if (url.username !== "" || url.password !== "") return;',
        '    if (url.origin === location.origin) return;',
        '    event.preventDefault();',
        '    event.stopPropagation();',
        '    console.log(CHANNEL + url.href);',
        '  }, true);',
        '})();',
      ].join('\n')
    }

    /**
     * guest 里的 console 回传：只认自己的前缀，其余日志一概不碰。
     * 两代事件签名都认：新版是 (event)，event.message；旧版是 (event, level, message, …)。
     */
    function linkRequestFromConsole(event, level, message) {
      var text = ''
      if (event && typeof event.message === 'string') text = event.message
      else if (typeof message === 'string') text = message
      if (text.slice(0, LINK_CHANNEL.length) !== LINK_CHANNEL) return null
      return text.slice(LINK_CHANNEL.length)
    }

    // ───────────────────── 登录态续期（跨 DSH 重启） ─────────────────────
    //
    // 为什么需要：桌面壳给侧栏网页发的是**内存分区**（`dsh-sidebar-browser-<uuid>`，
    // 没有 persist: 前缀），进程一退 Cookie 和 localStorage 一起没。分区由主进程按
    // 租约签发，插件改不了，于是退一步：把网页版自己的登录凭据（localStorage 里的
    // userToken 等 + 可读 Cookie）快照到 DSH 的 localStorage（它随用户数据保留），
    // 下次启动打开网页版时回填、再刷新一次，站点就当「已登录」启动。
    //
    // 边界：快照是明文，只存在本机 DSH 用户数据里；不想要就
    //   localStorage.setItem('dsh-deepseek-web:remember', 'off')
    // 或者删掉快照：localStorage.removeItem('dsh-deepseek-web:session')。

    /** 宿主渲染进程的 localStorage；隐私模式等取不到时返回 null。 */
    function hostStore() {
      try {
        return window.localStorage || null
      } catch (error) {
        return null
      }
    }

    /** 登录态续期开关（默认开）。 */
    function rememberLogin() {
      var store = hostStore()
      if (!store) return false
      try {
        return store.getItem(REMEMBER_KEY) !== 'off'
      } catch (error) {
        return false
      }
    }

    /** 快照是否可用：必须来自网页版 origin，且带着一个非空 userToken。 */
    function usableSnapshot(raw) {
      if (typeof raw !== 'string' || raw === '' || raw.length > 512 * 1024) return null
      var parsed = null
      try {
        parsed = JSON.parse(raw)
      } catch (error) {
        return null
      }
      if (!parsed || parsed.origin !== HOME_ORIGIN) return null
      if (!parsed.local || typeof parsed.local !== 'object') return null
      if (typeof parsed.local.userToken !== 'string' || parsed.local.userToken === '') return null
      return parsed
    }

    /** 读出可用快照（原始 JSON 字符串，直接塞回 guest）。 */
    function readSessionSnapshot() {
      var store = hostStore()
      if (!store) return null
      try {
        var raw = store.getItem(SESSION_KEY)
        return usableSnapshot(raw) === null ? null : raw
      } catch (error) {
        return null
      }
    }

    /** 写入快照；只认「带着 userToken 的网页版状态」，空登录态不覆盖旧快照。 */
    function writeSessionSnapshot(raw) {
      if (!rememberLogin()) return false
      if (usableSnapshot(raw) === null) return false
      var store = hostStore()
      if (!store) return false
      try {
        store.setItem(SESSION_KEY, raw)
        return true
      } catch (error) {
        return false
      }
    }

    /** 清掉快照：网页版里登出过，就别在下次启动时把人又登回去。 */
    function clearSessionSnapshot() {
      var store = hostStore()
      if (!store) return false
      try {
        store.removeItem(SESSION_KEY)
        return true
      } catch (error) {
        return false
      }
    }

    /** 快照脚本：当前 origin 的 localStorage 全量 + 可读 Cookie（HttpOnly 读不到）。 */
    function guestSessionSnapshotScript() {
      return [
        '(function () {',
        '  if (location.origin !== ' + JSON.stringify(HOME_ORIGIN) + ') return "";',
        '  var out = { v: 1, origin: location.origin, at: new Date().toISOString(), local: {}, cookies: document.cookie || "" };',
        '  try {',
        '    for (var i = 0; i < localStorage.length; i += 1) {',
        '      var key = localStorage.key(i);',
        '      if (key === null) continue;',
        '      var value = localStorage.getItem(key);',
        '      if (typeof value === "string") out.local[key] = value;',
        '    }',
        '  } catch (error) { return ""; }',
        '  try { return JSON.stringify(out); } catch (error) { return ""; }',
        '})()',
      ].join('\n')
    }

    /** 回填脚本：把快照写回网页版的 localStorage / Cookie，并报告是否真的改动了。 */
    function guestSessionRestoreScript(raw) {
      return [
        '(function (payload) {',
        '  if (location.origin !== ' + JSON.stringify(HOME_ORIGIN) + ') return "";',
        '  var snapshot = payload;',
        '  if (typeof snapshot === "string") {',
        '    try { snapshot = JSON.parse(snapshot); } catch (error) { return ""; }',
        '  }',
        '  if (!snapshot || snapshot.origin !== location.origin) return "";',
        '  var changed = false;',
        '  var local = snapshot.local || {};',
        '  for (var key in local) {',
        '    if (!Object.prototype.hasOwnProperty.call(local, key)) continue;',
        '    var value = local[key];',
        '    if (typeof value !== "string") continue;',
        '    try {',
        '      if (localStorage.getItem(key) === value) continue;',
        '      localStorage.setItem(key, value);',
        '      changed = true;',
        '    } catch (error) { /* 配额满之类：忽略这一条 */ }',
        '  }',
        '  var cookies = typeof snapshot.cookies === "string" ? snapshot.cookies : "";',
        '  if (cookies !== "") {',
        '    var parts = cookies.split(";");',
        '    for (var i = 0; i < parts.length; i += 1) {',
        '      var pair = parts[i].replace(/^\s+/, "");',
        '      if (pair === "") continue;',
        '      var equals = pair.indexOf("=");',
        '      if (equals <= 0) continue;',
        '      var name = pair.slice(0, equals);',
        '      // __cf_bm 这类是 Cloudflare 的短时票据：留着旧的反而会被判无效。',
        '      if (name.indexOf("__") === 0) continue;',
        '      try { document.cookie = name + "=" + pair.slice(equals + 1) + "; path=/; SameSite=Lax"; } catch (error) { /* 忽略 */ }',
        '    }',
        '  }',
        '  return JSON.stringify({ changed: changed, origin: location.origin, hasToken: typeof localStorage.getItem("userToken") === "string" });',
        '})(' + JSON.stringify(String(raw)) + ')',
      ].join('\n')
    }

    /** 导入结果 → 一句人话（中文/英文都走 t()）。 */
    function importNotice(outcome) {
      if (!outcome || typeof outcome !== 'object') return t('importFailed')
      if (outcome.reason === 'no-session') return t('importNoSession')
      if (outcome.reason === 'no-content') return t('importNoContent')
      if (outcome.reason === 'no-workspace') return t('importNoWorkspace')
      if (outcome.reason === 'fetch' || outcome.reason === 'guest') {
        var detail = outcome.detail || {}
        if (detail.reason === 'unauthenticated') return t('importLogin')
        if (detail.reason === 'http' && detail.status === 401) return t('importLogin')
        return t('importFailed') + ' · ' + String(detail.reason || outcome.reason) + (detail.status ? ' ' + detail.status : '')
      }
      if (outcome.reason === 'upload') {
        var upload = outcome.upload || {}
        if (upload.status === 404 || upload.transport === 'HTTP 404') return t('importDisabled')
        return t('importFailed') + (upload.transport ? ' · ' + upload.transport : '')
      }
      if (outcome.reason === 'host') {
        var failure = outcome.upload && outcome.upload.error ? outcome.upload.error : null
        if (failure && failure.reason === 'busy') return t('importFailed') + ' · busy'
        return t('importFailed') + (failure && failure.message ? ' · ' + failure.message : '')
      }
      return t('importFailed') + (outcome.message ? ' · ' + outcome.message : '')
    }

    /**
     * DSH 自己的 UI 原语（`@deepseek-ai/dsh-client-ui-primitives` 是页面 seed 模块）。
     * 用它渲染对话框，才能和官方「DeepSeek 会话导入」的弹窗长得一模一样
     * （同一个 Modal、同一套 Button 和图标）。取不到时退回下面自带的兜底样式。
     */
    var uiPrimitivesCache
    function uiPrimitives() {
      if (uiPrimitivesCache !== undefined) return uiPrimitivesCache
      uiPrimitivesCache = null
      try {
        var module = require('@deepseek-ai/dsh-client-ui-primitives')
        if (module && typeof module.Modal === 'function' && typeof module.Button === 'function') uiPrimitivesCache = module
      } catch (error) {
        uiPrimitivesCache = null
      }
      return uiPrimitivesCache
    }

    /** 按 id 在列表里找；找不到退到第一项。 */
    function pickById(list, id) {
      var items = list || []
      for (var i = 0; i < items.length; i += 1) {
        if (items[i].id === id) return items[i]
      }
      return items.length > 0 ? items[0] : null
    }

    /**
     * 浮层菜单。位置由调用方在打开时量好（`menuRect`）：弹窗本身会裁剪溢出内容，
     * 所以菜单必须 fixed 定位盖在上面，而不是 absolute 挂在按钮里。
     */
    function dropdownMenu(picker, props, items) {
      if (picker.menu !== props.kind) return null
      return h('div', {
        className: 'dsw-menu' + (picker.menuRect ? ' is-floating' : ''),
        role: 'menu',
        ref: props.menuRef,
        style: picker.menuRect ? { left: picker.menuRect.left + 'px', top: picker.menuRect.top + 'px', minWidth: picker.menuRect.width + 'px' } : null,
      },
      items.map(function (item) {
        return h('button', {
          key: item.id,
          type: 'button',
          role: 'menuitemradio',
          'aria-checked': item.selected === true,
          className: 'dsw-menu-item' + (item.selected === true ? ' is-selected' : ''),
          title: item.hint || item.title,
          onClick: item.onClick,
        },
        h('span', { className: 'dsw-menu-title' }, item.title),
        item.current === true ? h('span', { className: 'dsw-menu-tag' }, t('workspaceCurrent')) : null,
        item.subtitle ? h('span', { className: 'dsw-menu-path' }, item.subtitle) : null)
      }))
    }

    /** 一行「标签 + 下拉按钮」（按钮上写当前值），菜单挂在按钮下方。 */
    function pickerField(options) {
      var ui = uiPrimitives()
      return h('div', { className: 'dsw-field' },
        h('span', { className: 'dsw-label' }, options.label),
        h('div', { className: 'dsw-value' },
          h('div', { className: 'dsw-ws-anchor' },
            h('button', {
              type: 'button',
              className: 'dsw-ws-button',
              disabled: options.disabled === true,
              'aria-haspopup': 'menu',
              'aria-expanded': options.expanded === true,
              title: options.hint || options.value,
              onClick: options.onToggle,
            },
            typeof options.icon === 'function' ? options.icon(ui) : null,
            h('span', { className: 'dsw-ws-button-title' }, options.value),
            ui !== null && typeof ui.IconChevronDownOutlineRegular === 'function' ? h(ui.IconChevronDownOutlineRegular, { size: 14 }) : null),
            options.menu)))
    }

    /**
     * 导入前的选择器：和官方导入弹窗同一套外壳（标题 + 关闭 + 底部按钮），
     * 但只有两行——「会话」（导哪个官网会话，默认当前会话）和「工作区」（落到哪个 DSH 工作区，默认当前工作区）。
     * 文件选择与介绍文案在这里没有意义，全部省掉。
     */
    function WorkspacePicker(props) {
      var picker = props.picker
      var menuRef = React.useRef(null)
      var menuOpen = picker !== null && picker !== undefined && picker.open === true && typeof picker.menu === 'string' && picker.menu !== ''
      // 浮层菜单在弹窗外面：点菜单以外的地方（含两个下拉按钮，由它们自己开合）就收起来。
      React.useEffect(function () {
        if (!menuOpen) return undefined
        function onPointerDown(event) {
          var target = event && event.target
          var menu = menuRef.current
          if (menu !== null && menu !== undefined && target && typeof menu.contains === 'function' && menu.contains(target)) return
          if (target && typeof target.closest === 'function' && target.closest('.dsw-ws-button') !== null) return
          props.onCloseMenu()
        }
        document.addEventListener('mousedown', onPointerDown, true)
        return function () { document.removeEventListener('mousedown', onPointerDown, true) }
      }, [menuOpen])
      if (!picker || picker.open !== true) return null
      var ui = uiPrimitives()

      var session = pickById(picker.sessions, picker.sessionId)
      var sessionTitle = picker.sessionsLoading === true
        ? t('sessionsLoading')
        : session !== null ? (session.title || t('pickerUntitled'))
          : picker.sessionId !== '' ? t('sessionCurrent') : t('pickerNoSession')
      var sessionField = pickerField({
        label: t('sessionLabel'),
        value: sessionTitle,
        hint: session !== null ? (session.title || session.id) : picker.sessionId,
        disabled: picker.sessionsLoading === true,
        expanded: picker.menu === 'session',
        onToggle: function (event) { props.onToggleMenu('session', event) },
        icon: function (primitives) {
          return primitives !== null && typeof primitives.IconNewChatOutlineRegular === 'function' ? h(primitives.IconNewChatOutlineRegular, { size: 16 }) : null
        },
        menu: dropdownMenu(picker, { kind: 'session', menuRef: menuRef }, (picker.sessions || []).map(function (item) {
          return {
            id: item.id,
            title: item.title || t('pickerUntitled'),
            hint: item.title || item.id,
            current: item.id === picker.defaultSessionId,
            selected: item.id === picker.sessionId,
            onClick: function () { props.onChooseSession(item.id) },
          }
        })),
      })

      var workspace = pickById(picker.workspaces, picker.selectedId)
      var workspaceTitle = picker.loading === true
        ? t('workspaceLoading')
        : workspace !== null ? (workspace.title || workspace.path || workspace.id) : t('importNoWorkspace')
      var workspaceField = pickerField({
        label: t('workspaceLabel'),
        value: workspaceTitle,
        hint: workspace !== null ? (workspace.path || workspace.title || workspace.id) : '',
        disabled: picker.loading === true,
        expanded: picker.menu === 'workspace',
        onToggle: function (event) { props.onToggleMenu('workspace', event) },
        icon: function (primitives) {
          return primitives !== null && typeof primitives.IconFolderCloseRegular === 'function' ? h(primitives.IconFolderCloseRegular, { size: 16 }) : null
        },
        menu: dropdownMenu(picker, { kind: 'workspace', menuRef: menuRef }, (picker.workspaces || []).map(function (item) {
          return {
            id: item.id,
            title: item.title || item.path || item.id,
            hint: item.path || item.title || item.id,
            subtitle: item.path || '',
            current: item.id === picker.defaultId,
            selected: item.id === picker.selectedId,
            onClick: function () { props.onChooseWorkspace(item.id) },
          }
        })),
      })

      var ready = picker.loading !== true && workspace !== null
      var footer = ui !== null
        ? [
          h(ui.Button, { key: 'cancel', variant: 'outline', onClick: props.onCancel }, t('importCancel')),
          h(ui.Button, { key: 'import', variant: 'primary', disabled: ready === false, onClick: props.onConfirm }, t('importConfirm')),
        ]
        : [
          h('button', { key: 'cancel', type: 'button', className: 'dsw-tool', onClick: props.onCancel }, t('importCancel')),
          h('button', { key: 'import', type: 'button', className: 'dsw-tool is-primary', disabled: ready === false, onClick: props.onConfirm }, t('importConfirm')),
        ]
      var fields = h('div', { className: 'dsw-fields' }, sessionField, workspaceField)
      if (ui !== null) {
        return h(ui.Modal, {
          open: true,
          onClose: props.onCancel,
          closeLabel: t('importCancel'),
          title: t('pickerTitle'),
          footer: footer,
        }, fields)
      }
      return h('div', {
        className: 'dsw-backdrop',
        onMouseDown: function (event) { if (event.target === event.currentTarget) props.onCancel() },
      },
      h('div', { className: 'dsw-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('pickerTitle') },
        h('div', { className: 'dsw-dialog-head' }, t('pickerTitle')),
        h('div', { className: 'dsw-dialog-body' }, fields),
        h('div', { className: 'dsw-dialog-foot' }, footer)))
    }

    function DeepSeekPage(props) {
      var stageRef = React.useRef(null)
      // 浮窗与本标签页共用同一个账号分区：浮窗开着时就别在这里再开一份网页进程。
      var sidebarInstance = !!(props && props.sessionId)
      var mainInstance = !!(props && props.variant === 'main')
      var floatOpen = useFloatOpen()
      // 浮窗开着时侧栏/主区都让位：同一个账号只跑一份网页进程。
      var swapped = (sidebarInstance || mainInstance) && floatOpen
      var [state, setState] = React.useState({ phase: 'booting' })
      var [importState, setImportState] = React.useState({ phase: 'idle', text: '' })
      // 导入前的工作区选择器：默认选中「当前工作区」（宿主按标签页会话算出来的那个）。
      var [picker, setPicker] = React.useState({ open: false, loading: false, workspaces: [], defaultId: '', selectedId: '' })
      var importAbort = React.useRef(null)
      // 标签页被卸载时中止进行中的导入（已写入的会话不受影响）。
      React.useEffect(function () {
        return function () {
          var controller = importAbort.current
          if (controller && typeof controller.abort === 'function') controller.abort()
          importAbort.current = null
        }
      }, [])
      var [hintOpen, setHintOpen] = React.useState(function () {
        try {
          return window.localStorage.getItem(HINT_KEY) !== '1'
        } catch (e) {
          return true
        }
      })
      var viewRef = useGuest(stageRef, setState, function () { return props ? props.sessionId : undefined }, !swapped)

      function withView(action) {
        var view = viewRef.current
        if (!view) return
        try {
          action(view)
        } catch (e) { /* guest 还没挂上 */ }
      }

      function dismissHint() {
        setHintOpen(false)
        try {
          window.localStorage.setItem(HINT_KEY, '1')
        } catch (e) { /* 隐私模式 */ }
      }

      function emptyPicker() {
        return {
          open: false,
          loading: false,
          sessionsLoading: false,
          sessions: [],
          sessionId: '',
          defaultSessionId: '',
          menu: '',
          menuRect: null,
          workspaces: [],
          defaultId: '',
          selectedId: '',
        }
      }

      /** 局部更新选择器状态（两个异步来源并行回来时互不覆盖）。 */
      function patchPicker(patch) {
        setPicker(function (previous) {
          if (!previous || previous.open !== true) return previous
          return Object.assign({}, previous, patch)
        })
      }

      function closePicker() {
        setPicker(emptyPicker())
      }

      /**
       * 点「导入到 DSH」：弹选择器，并同时去取两份清单
       *   ① 官网会话列表（guest 里跑 executeJavaScript）
       *   ② DSH 工作区列表（宿主半路由）
       * 哪个先回来先显示；两份都失败也能用「当前会话 + 当前工作区」导入。
       */
      function openPicker() {
        if (importState.phase === 'working') return
        var view = viewRef.current
        if (!view) return
        var currentSessionId = ''
        try { currentSessionId = sessionIdFromUrl(view.getURL()) } catch (error) { currentSessionId = '' }
        setPicker(Object.assign(emptyPicker(), {
          open: true,
          loading: true,
          sessionsLoading: true,
          sessionId: currentSessionId,
          defaultSessionId: currentSessionId,
        }))

        fetchWorkspaces(props ? props.sessionId : undefined).then(function (target) {
          if (target === null) {
            patchPicker({ loading: false })
            return
          }
          patchPicker({
            loading: false,
            workspaces: target.workspaces,
            defaultId: target.defaultId,
            selectedId: target.defaultId,
          })
        })

        var pending = null
        try { pending = view.executeJavaScript(guestSessionsScript(60), true) } catch (error) { pending = null }
        if (!pending || typeof pending.then !== 'function') { patchPicker({ sessionsLoading: false }); return }
        pending.then(function (result) {
          if (!result || result.ok !== true || !Array.isArray(result.sessions)) {
            patchPicker({ sessionsLoading: false })
            return
          }
          setPicker(function (previous) {
            if (!previous || previous.open !== true) return previous
            var sessions = result.sessions.slice()
            // 当前会话不在第一页里（新建未保存、或在更早的分页）时补一条，保证默认值可选。
            var found = false
            for (var i = 0; i < sessions.length; i += 1) if (sessions[i].id === previous.sessionId) found = true
            if (!found && previous.sessionId !== '') sessions.unshift({ id: previous.sessionId, title: '', updated_at: 0, pinned: false })
            return Object.assign({}, previous, {
              sessionsLoading: false,
              sessions: sessions,
              sessionId: previous.sessionId || (sessions.length > 0 ? sessions[0].id : ''),
            })
          })
        }).catch(function () { patchPicker({ sessionsLoading: false }) })
      }

      function closeMenu() {
        if (picker.menu === '') return
        patchPicker({ menu: '', menuRect: null })
      }

      /**
       * 开/关某一行的菜单。菜单用 fixed 定位钉在按钮下方——弹窗自己有 overflow 裁剪，
       * absolute 的浮层会被切成半截，所以这里量一次按钮的矩形再摆。
       */
      function toggleMenu(kind, event) {
        if (picker.menu === kind) { closeMenu(); return }
        var rect = null
        try {
          var node = event && event.currentTarget
          rect = node && typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null
        } catch (error) { rect = null }
        var menuRect = null
        if (rect !== null) {
          var viewportWidth = (typeof window !== 'undefined' && window.innerWidth) || 1024
          var viewportHeight = (typeof window !== 'undefined' && window.innerHeight) || 768
          var width = Math.max(rect.width, 260)
          var left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8))
          var below = rect.bottom + 6
          var top = viewportHeight - below < 220 ? Math.max(8, rect.top - 6 - 280) : below
          menuRect = { left: left, top: top, width: width }
        }
        patchPicker({ menu: kind, menuRect: menuRect })
      }

      function chooseSession(sessionId) {
        patchPicker({ menu: '', menuRect: null, sessionId: sessionId })
      }

      function chooseWorkspace(workspaceId) {
        patchPicker({ menu: '', menuRect: null, selectedId: workspaceId })
      }

      function confirmPicker() {
        var workspaceId = picker.selectedId || picker.defaultId
        if (workspaceId === '') return
        var guestSessionId = picker.sessionId || picker.defaultSessionId || ''
        closePicker()
        startImport(workspaceId, guestSessionId)
      }

      /** 真正干活：guest 取会话 → 导出 ZIP → 导入到指定工作区（进度/结果落在工具条）。 */
      function startImport(workspaceId, guestSessionId) {
        if (importState.phase === 'working') return
        var view = viewRef.current
        if (!view) return
        var controller = typeof AbortController === 'function' ? new AbortController() : null
        importAbort.current = controller
        setImportState({ phase: 'working', text: t('importing') })
        importToDsh(view, {
          workspaceId: workspaceId,
          guestSessionId: guestSessionId || '',
          tabSessionId: props ? props.sessionId : undefined,
          signal: controller ? controller.signal : undefined,
          onProgress: function (progress) {
            if (!progress) return
            if (progress.phase === 'importing') {
              setImportState({
                phase: 'working',
                text: t('importProgress').replace('{done}', String(progress.done)).replace('{total}', String(progress.total)),
              })
            } else if (progress.phase === 'reading') {
              setImportState({ phase: 'working', text: t('importing') })
            }
          },
        }).then(function (outcome) {
          if (outcome && outcome.ok === true) {
            var count = outcome.result && Array.isArray(outcome.result.sessionIds) ? outcome.result.sessionIds.length : 0
            var where = outcome.workspace && outcome.workspace.title
            if (!where) where = String((outcome.result && outcome.result.workspacePath) || '').split('/').pop()
            setImportState({ phase: 'done', text: t('importDone').replace('{count}', String(count)).replace('{where}', where || 'DSH') })
            refreshSessionList()
          } else {
            setImportState({ phase: 'error', text: importNotice(outcome) })
          }
          try { (window.__dshDeepSeekWeb = window.__dshDeepSeekWeb || {}).lastImport = outcome } catch (error) { /* 忽略 */ }
        }).catch(function (error) {
          setImportState({ phase: 'error', text: t('importFailed') })
          try { (window.__dshDeepSeekWeb = window.__dshDeepSeekWeb || {}).lastImport = { ok: false, error: String((error && error.message) || error) } } catch (ignored) { /* 忽略 */ }
        })
      }

      var status = state.phase === 'signin' ? t('signInState')
        : state.phase === 'ready' ? t('readyState')
          : state.phase === 'loading' ? t('loading')
            : state.phase === 'error' ? t('failed')
              : state.phase === 'unsupported' ? t('unsupported')
                : t('booting')

      if (swapped) {
        return h('div', { className: 'dsw-root' },
          h('div', { className: 'dsw-swapped' },
            h('span', { className: 'dsw-logo' }, DeepSeekMark(26)),
            h('p', null, t('floatRunning')),
            h('button', {
              type: 'button',
              className: 'dsw-tool is-primary',
              onClick: function () { setFloatOpen(false) },
            }, t('floatBack'))))
      }

      // 浮窗实例复用同一根标题栏（紧凑档：图标按钮），不再叠第二条标题栏。
      var compact = !!(props && props.variant === 'float')
      var drag = compact && props ? props.drag : null
      var barProps = { className: 'dsw-bar' + (compact ? ' is-compact is-drag' : '') }
      if (drag && typeof drag.onPointerDown === 'function') {
        barProps.onPointerDown = drag.onPointerDown
        barProps.onPointerMove = drag.onPointerMove
        barProps.onPointerUp = drag.onPointerUp
        barProps.onPointerCancel = drag.onPointerUp
      }

      function action(kind, label, onClick, extra) {
        var primary = extra && extra.primary === true
        if (compact) {
          return h(IconButton, { title: label, path: GLYPH[kind], onClick: onClick, primary: primary })
        }
        return h(ToolButton, {
          title: label,
          onClick: onClick,
          primary: primary,
          busy: extra && extra.busy === true,
          disabled: extra && extra.disabled === true,
        }, extra && extra.text ? extra.text : label)
      }

      return h('div', { className: 'dsw-root' },
        h('div', barProps,
          // 标题文字也去掉：面板身份靠图标 + 侧栏标签名，标题栏只留图标和状态点。
          h('span', { className: 'dsw-logo', title: t('title'), 'aria-label': t('title') }, DeepSeekMark(15)),
          // 状态只留一个点：悬停看文字，省掉标题栏里的整句文案。
          h('span', {
            className: 'dsw-state is-' + state.phase,
            title: state.message || status,
            role: 'status',
            'aria-label': state.message || status,
          }, h('i', { className: 'dsw-dot' })),
          compact ? h('span', { className: 'dsw-float-title' }, t('floatTitle')) : null,
          h('span', { className: 'dsw-grow' }),
          importState.text !== ''
            ? h('span', { className: 'dsw-import is-' + importState.phase, title: importState.text }, importState.text)
            : null,
          sidebarInstance || mainInstance
            ? h(ToolButton, {
              title: t('floatOpenTitle'),
              primary: floatOpen,
              onClick: function () { toggleFloat() },
            }, t('floatOpen'))
            : null,
          action('import', t('importTitle'), openPicker, {
            text: t('importBtn'),
            busy: importState.phase === 'working',
            disabled: importState.phase === 'working' || state.phase === 'unsupported',
          }),
          state.phase === 'error'
            ? action('retry', t('retry'), function () { withView(function (view) { view.loadURL(HOME).catch(noop) }) }, { text: t('retry'), primary: true })
            : null,
          state.phase === 'signin'
            ? action('signIn', t('signIn'), function () { withView(function (view) { view.loadURL(SIGN_IN).catch(noop) }) }, { text: t('signIn'), primary: true })
            : null,
          action('reload', t('reload'), function () { withView(function (view) { view.reload() }) }, { text: t('reload') }),
          action('external', t('external'), function () {
            var url = null
            withView(function (view) { url = view.getURL() || null })
            window.open(url || HOME, '_blank')
          }, { text: t('external') }),
          compact
            ? h(IconButton, {
              title: props.fullscreen === true ? t('floatRestore') : t('floatFull'),
              path: props.fullscreen === true ? GLYPH.restore : GLYPH.full,
              onClick: props.onToggleFullscreen,
            })
            : null,
          mainInstance && !compact
            ? h(ToolButton, { title: t('panelBack'), onClick: props.onClose }, t('panelBack'))
            : null,
          compact
            ? h(IconButton, { title: t('floatClose'), path: GLYPH.close, onClick: props.onClose })
            : null),

        hintOpen && state.phase !== 'unsupported'
          ? h('div', { className: 'dsw-hint' },
            h('div', { className: 'dsw-hint-body' },
              h('b', null, t('hintTitle')),
              h('span', null, t('hintBody'))),
            h('button', { type: 'button', onClick: dismissHint }, t('hintOk')))
          : null,

        h('div', { className: 'dsw-stage', ref: stageRef },
          state.phase === 'unsupported'
            ? h('div', { className: 'dsw-overlay' },
              h('strong', null, t('unsupported')),
              h('p', null, t('unsupportedHint')))
            : state.phase === 'error'
              ? h('div', { className: 'dsw-overlay' },
                h('strong', null, t('failed')),
                h('p', null, state.message || t('errorFallback')),
                h('button', {
                  type: 'button',
                  className: 'dsw-tool is-primary',
                  onClick: function () { withView(function (view) { view.loadURL(HOME).catch(noop) }) },
                  style: { height: '26px', padding: '0 12px' },
                }, t('retry')))
              : null),

        h(WorkspacePicker, {
          picker: picker,
          onToggleMenu: toggleMenu,
          onChooseSession: chooseSession,
          onChooseWorkspace: chooseWorkspace,
          onCloseMenu: closeMenu,
          onCancel: closePicker,
          onConfirm: confirmPicker,
        }))
    }

    /**
     * 浮窗本体：面板 + 可拖动标题条 + 八向缩放 + 全屏（与 dsh-gpt-web 同款）。
     * 位置与尺寸共用一个 rect；未动过时锚定右上角，第一次拖动/缩放先量出真实矩形。
     */
    function DeepSeekFloatWindow() {
      var open = useFloatOpen()
      var panelRef = React.useRef(null)
      var gestureRef = React.useRef(null)
      var [rect, setRect] = React.useState(null)
      var [full, setFull] = React.useState(false)

      // 全屏时按 Esc 还原（只在本窗口有焦点时触发；guest 里的按键到不了这里）。
      React.useEffect(function () {
        if (!full) return undefined
        function onKeyDown(event) {
          if (event && event.key === 'Escape') setFull(false)
        }
        window.addEventListener('keydown', onKeyDown, true)
        return function () { window.removeEventListener('keydown', onKeyDown, true) }
      }, [full])

      if (!open) return null

      function viewportSize() {
        return { width: window.innerWidth || 1024, height: window.innerHeight || 768 }
      }

      function measure() {
        var panel = panelRef.current
        if (!panel || typeof panel.getBoundingClientRect !== 'function') return null
        var box = panel.getBoundingClientRect()
        return { x: box.left, y: box.top, w: box.width, h: box.height }
      }

      function isInteractive(target) {
        return !!(target && typeof target.closest === 'function' && target.closest('button'))
      }

      function beginGesture(event, mode, dir) {
        if (event.button !== 0) return
        if (mode === 'drag' && isInteractive(event.target)) return
        var start = measure()
        if (start === null) return
        event.preventDefault()
        event.stopPropagation()
        gestureRef.current = { mode: mode, dir: dir, px: event.clientX, py: event.clientY, start: start }
        if (event.currentTarget && typeof event.currentTarget.setPointerCapture === 'function') {
          try { event.currentTarget.setPointerCapture(event.pointerId) } catch (error) { /* 老壳 */ }
        }
      }

      function moveGesture(event) {
        var gesture = gestureRef.current
        if (!gesture || full) return
        var dx = event.clientX - gesture.px
        var dy = event.clientY - gesture.py
        var viewport = viewportSize()
        setRect(gesture.mode === 'drag'
          ? rectAfterDrag(gesture.start, dx, dy, viewport)
          : rectAfterResize(gesture.start, gesture.dir, dx, dy, viewport))
      }

      function endGesture() {
        gestureRef.current = null
      }

      var defaultHeight = Math.min(720, (window.innerHeight || 900) - 96)
      var style = full
        ? undefined
        : rect === null
          ? { right: '16px', top: '64px', width: '460px', height: defaultHeight + 'px' }
          : { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' }

      var grips = full ? [] : FLOAT_GRIPS.map(function (dir) {
        return h('div', {
          key: dir,
          className: 'dsw-grip is-' + dir,
          'aria-hidden': true,
          onPointerDown: function (event) { beginGesture(event, 'resize', dir) },
          onPointerMove: moveGesture,
          onPointerUp: endGesture,
          onPointerCancel: endGesture,
        })
      })

      return h('div', {
        className: 'dsw-float' + (full ? ' is-full' : ''),
        role: 'dialog',
        'aria-label': t('floatTitle'),
        ref: panelRef,
        style: style,
      },
      h(DeepSeekPage, {
        variant: 'float',
        fullscreen: full,
        onClose: function () { setFull(false); setFloatOpen(false) },
        onToggleFullscreen: function () { setFull(!full) },
        drag: {
          onPointerDown: function (event) { beginGesture(event, 'drag') },
          onPointerMove: moveGesture,
          onPointerUp: endGesture,
        },
      }),
      grips)
    }

    // ────────────────────────────── 挂载 ──────────────────────────────

    function apply(ctx) {
      var probe = (window.__dshDeepSeekWeb = window.__dshDeepSeekWeb || {})
      probe.applied = true

      // 会话列表服务（导入后刷新用）。用 ctx.get 软取：它没装上也不该拖垮面板。
      try { services.sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined } catch (error) { services.sessions = undefined }
      // 右侧栏服务（网页版里点链接 → 侧栏网页标签）。同样软取，缺席就退回系统浏览器。
      services.resolveSidebarRight = function () {
        return typeof ctx.get === 'function' ? ctx.get('sidebarRight') : undefined
      }
      try { services.sidebarRight = services.resolveSidebarRight() } catch (error) { services.sidebarRight = undefined }

      // 文案跟随宿主语言（设置 → 通用 → 语言），切换语言面板立刻生效。
      if (ctx.locale && typeof ctx.locale.register === 'function' && typeof ctx.locale.bind === 'function') {
        var LOCALE_NS = 'dsh-deepseek-web'
        ctx.effect(function () { return ctx.locale.register(LOCALE_NS, COPY) }, 'dsh-deepseek-web: locale')
        var bound = ctx.locale.bind(LOCALE_NS)
        t = function (key) {
          var value = bound(key)
          if (typeof value === 'string' && value !== key) return value
          var fallback = TEXT[key]
          return fallback === undefined ? key : fallback
        }
        probe.locale = 'bound'
      }

      var cssHold = injectCss()
      ctx.effect(function () { return function () { releaseCss(cssHold) } }, 'dsh-deepseek-web: css')

      /** 打开（或聚焦）右侧栏的 DeepSeek 标签页。 */
      function openTab() {
        var right = ctx.get ? ctx.get('sidebarRight') : undefined
        if (right && typeof right.openTab === 'function') {
          try {
            right.openTab(TAB_KIND)
            return true
          } catch (error) {
            probe.openError = String((error && error.message) || error)
            return false
          }
        }
        probe.openError = 'sidebarRight 不可用'
        return false
      }
      probe.open = openTab
      // 调试/自检：控制台里 `__dshDeepSeekWeb.openLink('https://…')` 走一遍链接开侧栏。
      probe.openLink = openLinkInSidebar
      // 调试：控制台里 `__dshDeepSeekWeb.float(true)` 开关浮窗。
      probe.float = toggleFloat

      if (!ctx.slots || typeof ctx.slots.inject !== 'function') {
        probe.error = 'ctx.slots 不可用'
        return
      }

      // ① 标签页类型 + 右侧栏引导页入口
      ctx.effect(function () {
        return ctx.inject(['sidebarRightTabs'], function (scoped) {
          var tabs = scoped.get('sidebarRightTabs')
          if (!tabs || typeof tabs.register !== 'function') {
            probe.tabType = '服务未就绪'
            return
          }
          probe.tabType = 'registered'
          return tabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            title: function () { return t('title') },
            keepMounted: true,
            guide: [{
              id: 'open',
              order: 36,
              title: function () { return t('title') },
              description: function () { return t('desc') },
              icon: DeepSeekMark,
            }],
          })
        })
      }, 'dsh-deepseek-web: tab type')

      // ② 标签页内容
      ctx.effect(function () {
        return ctx.slots.inject('sidebar.right.pane.tab', function () {
          probe.tabBody = 'registered'
          return ctx.slots.register({
            name: 'sidebar.right.pane.tab',
            key: TAB_ID,
            inject: function (sessionId) { return { sessionId: sessionId } },
          }, DeepSeekPage)
        })
      }, 'dsh-deepseek-web: tab body')

      // ③ 会话头部一键入口（不用先翻右侧栏的 +）
      //
      // order 取 8.4 而不是 8：这一行里 order 8 还被 dsh-pixel-room 占着（撞了就是插入顺序
      // 决定先后，不确定），9 被 dsh-think-flow 占着。写唯一值 8.4，让自家
      // dsh-gpt-web（8.6）**必定**紧挨在右边 —— 两个网页版图标签要成对出现。
      ctx.effect(function () {
        return ctx.slots.inject('conversation.session.header.utilities', function () {
          probe.headerButton = 'registered'
          return ctx.slots.register({
            name: 'conversation.session.header.utilities',
            id: 'dsh-deepseek-web:open',
            order: 8.4,
            registrant: 'dsh-deepseek-web',
          }, function OpenDeepSeekButton() {
            return h('button', {
              type: 'button',
              className: 'dsw-open',
              title: t('openTitle'),
              'aria-label': t('openTitle'),
              onClick: openTab,
            }, DeepSeekMark(15))
          })
        })
      }, 'dsh-deepseek-web: open button')

      // ③.4 左栏导航行 + 主区面板：与会话无关的入口，机制同「插件市场」。
      ctx.effect(function () {
        return ctx.inject(['layout'], function (scoped) {
          layoutService = scoped.layout
        })
      }, 'dsh-deepseek-web: layout')

      ctx.effect(function () {
        return ctx.slots.inject('main', function () {
          probe.mainPanel = 'registered'
          var disposeMain = ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
          }, function DeepSeekMainPanel() {
            return h('div', { className: 'dsw-main' }, h(DeepSeekPage, { variant: 'main', onClose: closeMainPanel }))
          })
          return function () {
            if (typeof disposeMain === 'function') disposeMain()
            try {
              if (layoutService && layoutService.panelInfo && typeof layoutService.panelInfo.getSnapshot === 'function') {
                if (layoutService.panelInfo.getSnapshot().activePanelId === PANEL_ID) layoutService.selectPanel(null)
              }
            } catch (error) { /* layout 已经卸了 */ }
          }
        })
      }, 'dsh-deepseek-web: main panel')

      ctx.effect(function () {
        return ctx.slots.inject('sidebar.panellist', function () {
          probe.navRow = 'registered'
          return ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 2,
            label: function () { return t('navLabel') },
          }, function DeepSeekNavGlyph(owner) {
            return DeepSeekMark(owner && typeof owner.size === 'number' ? owner.size : 16)
          })
        })
      }, 'dsh-deepseek-web: nav row')

      // ③.5 独立浮窗：root 作用域的 shell.overlay —— 不依附会话，没有会话也能开。
      ctx.effect(function () {
        return ctx.slots.inject('shell.overlay', function () {
          probe.floatWindow = 'registered'
          return ctx.slots.register({
            name: 'shell.overlay',
            id: 'dsh-deepseek-web:float',
          }, DeepSeekFloatWindow)
        })
      }, 'dsh-deepseek-web: float window')

      // ④ 每次页面加载自动打开一次（这个插件的全部意义就是那个标签页）。
      //    想彻底关掉：控制台执行
      //      localStorage.setItem('dsh-deepseek-web:auto-open', 'off')
      ctx.effect(function () {
        var timer = setTimeout(function () {
          try {
            if (window.localStorage.getItem('dsh-deepseek-web:auto-open') === 'off') return
          } catch (e) { /* 隐私模式照常打开 */ }
          openTab()
        }, 1500)
        return function () { clearTimeout(timer) }
      }, 'dsh-deepseek-web: auto open')
    }

    exports.apply = apply
    /**
     * 硬依赖服务名。cordis 的 inject 是访问许可，不是可选项：活动中的插件 ctx 上读
     * `ctx.<service>` 时，若该服务不在 inject 里，会直接抛
     *   cannot get property "<service>" without inject
     * apply 当场失败 → fiber FAILED → 整个插件不激活（界面上什么都看不到）。
     *   · slots  —— ctx.slots.*（所有界面入口都走槽位注册）
     *   · locale —— ctx.locale.register / bind（文案跟随宿主语言）
     * 其余（sidebarRightTabs / sidebarRight）走 ctx.inject() 软依赖 + ctx.get()，
     * 服务缺席时插件照样能起来。
     */
    exports.inject = ['slots', 'locale']
    exports.__internals = {
      signInFromUrl: signInFromUrl,
      COPY: COPY,
      // 网页版里的链接 → 侧栏网页标签（tests/smoke.mjs 用）。
      LINK_CHANNEL: LINK_CHANNEL,
      externalLink: externalLink,
      openLinkInSidebar: openLinkInSidebar,
      linkBridgeScript: linkBridgeScript,
      linkRequestFromConsole: linkRequestFromConsole,
      // 图标（tests/smoke.mjs 用）。
      DeepSeekMark: DeepSeekMark,
      FISH_LOGO_PATH: FISH_LOGO_PATH,
      // 登录态续期（tests/smoke.mjs 用）。
      SESSION_KEY: SESSION_KEY,
      REMEMBER_KEY: REMEMBER_KEY,
      HOME_ORIGIN: HOME_ORIGIN,
      rememberLogin: rememberLogin,
      usableSnapshot: usableSnapshot,
      readSessionSnapshot: readSessionSnapshot,
      writeSessionSnapshot: writeSessionSnapshot,
      clearSessionSnapshot: clearSessionSnapshot,
      guestSessionSnapshotScript: guestSessionSnapshotScript,
      guestSessionRestoreScript: guestSessionRestoreScript,
      // 导入链路里可以脱离浏览器单测的纯函数（tests/smoke.mjs 用）。
      sessionIdFromUrl: sessionIdFromUrl,
      isoFromTime: isoFromTime,
      mapFragment: mapFragment,
      buildExport: buildExport,
      archiveEntries: archiveEntries,
      zipStore: zipStore,
      guestHistoryScript: guestHistoryScript,
      guestSessionsScript: guestSessionsScript,
      importToDsh: importToDsh,
      WorkspacePicker: WorkspacePicker,
      // 独立浮窗（tests/smoke.mjs 用）。
      DeepSeekPage: DeepSeekPage,
      DeepSeekFloatWindow: DeepSeekFloatWindow,
      PANEL_ID: PANEL_ID,
      setFloatOpen: setFloatOpen,
      toggleFloat: toggleFloat,
      floatStore: floatStore,
      FLOAT_GRIPS: FLOAT_GRIPS,
      FLOAT_MIN: FLOAT_MIN,
      rectAfterDrag: rectAfterDrag,
      rectAfterResize: rectAfterResize,
      fetchWorkspaces: fetchWorkspaces,
    }

    return exports
  },
})
