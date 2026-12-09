# dsh-deepseek-web

在 DSH 里直接打开 **DeepSeek 网页版**（`https://chat.deepseek.com`）：右侧栏一个标签页，
手机号 + 短信验证码登录后照常聊天，不跳系统浏览器、不依赖 API Key。

```
右侧栏「+」→ DeepSeek 网页版      （或）会话标题栏的鲸鱼按钮
面板工具条的「浮窗」→ 弹成独立窗口（不依附会话，切会话也不关）
```

页面加载后会在 1.5s 自动打开一次（这个插件的全部意义就是那个标签页）。不想要：

```js
localStorage.setItem('dsh-deepseek-web:auto-open', 'off')
```

文案跟随 DSH 的语言设置（`ctx.locale.register` + `bind`，切换语言即时生效）。

面板标题栏不写标题文字，只剩**图标 + 一颗状态点**：绿=网页版已连上、黄=未登录/加载中、
红=加载失败、灰=启动中；完整文字在悬停提示里（`title` / `aria-label`），面板身份由侧栏标签名承载。

## 独立浮窗（不依附会话）

右侧栏是「会话的座位」：`rightbar.session` 与 `sidebar.right.pane.tab` 都声明成
`scope: "session"`，没有会话就没有那棵子树，开合由宿主按会话管理 —— 插件改不了座位本身。
所以另有一扇不依附会话的门，做法与 [dsh-gpt-web](../dsh-gpt-web) 完全一致：

- 浮窗挂在 **`shell.overlay`**（`kind: list, scope: root`），没有会话、刚启动、切会话都不会被关掉。
- 入口有两个：
  1. **左侧栏导航行「DeepSeek 网页版」**（`sidebar.panellist` 列表项 + 同名 `main` 面板，
     和「插件市场」完全同一机制）—— 与会话无关，**没有会话、刚启动时也在**；
     点它就在中间区域打开一个整幅面板，工具条上的「回到会话」返回对话；
  2. 面板工具条的「浮窗」按钮（面板已经打开时的一键弹窗）。
- 弹出去后侧栏显示占位卡片和「收回侧栏」。
- **只有一条标题栏**：浮窗复用面板那条工具栏（紧凑档：图标按钮 + 浮窗标题），不再叠一条。
- **可拖动**：按在标题条空白处拖；按在按钮上不算拖动。
- **可调大小**：四条边 + 四个角共 8 个抓手；最小 360×300，最大夹在窗口边缘内。
- **可全屏**：铺满整个应用窗口，Esc 或「还原」退出。
- **同一时刻只保留一份网页进程**：浮窗开着时侧栏标签让位，不会在同一个账号分区开两份。
- 本插件**不注册任何全局快捷键**。

## 它怎么做到的

- chat.deepseek.com 回 `Content-Security-Policy: frame-ancestors 'none'`，**iframe 一定被拒**；
  唯一能内嵌的路是桌面壳批准的 Electron `<webview>` guest。
- 本插件调用桌面壳暴露的 `window.dshDesktop.browser`（`protocolVersion === 1`）：
  `acquire(workspace)` 拿一张租约 → 建 `<webview name=lease partition=partition src="about:blank#lease">`
  → `dom-ready` 后 `loadURL(...)`。主进程在 `will-attach-webview` 里逐项校验，租约之外一律拒绝挂载。
- guest 跑在独立沙箱里：`nodeIntegration: false`、`contextIsolation: true`、`sandbox: true`，
  没有 preload、没有下载、没有权限授予——网页拿不到 DSH 的任何东西。

## 一键把当前会话导入 DSH

工具条右侧的「导入到 DSH」把**网页里当前打开的这个会话**写成一条 DSH 会话（在右侧栏的会话列表里出现，能继续对话）。

点开先弹一个工作区选择器，样式就是 DSH 自己的弹窗——用页面的 seed 模块
`@deepseek-ai/dsh-client-ui-primitives` 里的 `Modal` / `Button` / 图标渲染，和官方
「DeepSeek 会话导入」的弹窗同一套原语（拿不到原语时退回自带的同款兜底样式）。
弹窗只留两行：文件名、导出说明这些官方流程里的东西在这里没有意义，全部省掉。

- **会话**：导哪个官网会话，默认就是网页里当前打开的那个。点开是官网会话列表
  （guest 里调 `GET /api/v0/chat_session/fetch_page`，和官网侧栏同一份数据，取最近 60 条），
  当前那个带 `当前` 标记；当前会话不在第一页里时会补一条，保证默认值总能选。
- **工作区**：落到哪个 DSH 工作区，默认就是**当前工作区**（右侧栏这个标签页所属 DSH 会话的归属工作区）。

两个菜单都是浮层（fixed 定位，弹窗自身会裁剪溢出），点菜单外的地方或选中即收起。取消、右上角关闭都不做事。

链路是复用官方导入器，不自己造 Session：

1. 在 guest 里读官网自己的登录 token（`localStorage.userToken`），调它自己的
   `GET /api/v0/chat/history_messages?chat_session_id=…`，把原始会话交回 DSH 页面。
2. 页面把会话映射成官网导出格式（`export_format_version: 3`）——REQUEST / RESPONSE / THINK /
   TOOL_SEARCH / TOOL_OPEN / READ_LINK / FILE 会保留，其余 fragment 丢弃；分支取每层最新的那条，
   丢空消息后重排成一条线性链。
3. 现搓一个 store（不压缩）ZIP（三个条目：`manifest.json`、`chat_session_index.json`、
   `chat_sessions/<id>.json`），`POST api/deepseek-chat-import/archive?workspaceId=…`。
4. 官方 `@deepseek-ai/dsh-deepseek-chat-import` 负责写入、附件、标题、投影缓存；完成后本插件刷新会话列表。

工作区表由宿主半的只读路由提供 —— 这条路由**先过 DSH 宿主准入**（`connection.requestRejection`：
Host/Origin 围栏 + 浏览器登录态），未登录回 401、来源不受信任回 403，和官方 `/api` 同一道门
（`webServer` 本身不做鉴权，路由归属者必须自己过一遍）。
`GET /dsh-deepseek-web/api/target?sessionId=…` →
`{ workspaces: [{ id, title, path }], defaultId }`，其中 `defaultId` 是 workspaceRegistry 里
包含该会话的工作区（会话不属于任何工作区时退到最近更新的那个）。客户端只把选中的 `id` 拼进
导入请求的 `?workspaceId=`，不做任何工作区写操作。

需要知道的边界：

- 官方导入 bundle 关掉时路由直接 404，按钮会提示「DSH 的『DeepSeek 会话导入』插件未启用」，不会写坏任何东西。
- 只导**文字类**内容：官网的图片/文件只留成不可打开的合成文件卡片（我们拿不到字节）。
- 官网做了「重新生成」的多分支会话，导入的是当前展示的那条路径（每层取最新的孩子）。
- 改了**宿主半**（`index.js`）必须重启 DSH 才生效；纯客户端改动热更新即可。

## 网页版里的链接：点一下就开在右侧栏

网页版答里的链接（参考答案、正文里的外链）**不再被吞掉**：点一下，DSH 就在右侧栏开一个
自带的「网页」标签页显示它——地址栏、前进后退、切走再回来都还在，DeepSeek 那个标签页
原样留在旁边，不用退出去重开。

两条路都接了：

1. **`window.open` 弹窗**：桌面壳按租约把弹窗请求转给租约持有者（就是本插件，走
   `dshDesktop.browser.onOpenRequested`），我们把它交给右侧栏网页标签，而不是主进程那条
   「拒绝 + 打开系统浏览器」的默认路。
2. **`<a href>` 同标签跳转**：`dom-ready` 时往 guest 里注入一段捕获阶段监听，跨站 http(s)
   链接就地拦下、经 `console-message` 回传给宿主，同样开成侧栏网页标签；站内路由
   （同 origin）与带修饰键的点击（⌘/Ctrl+中键新开）保持原样。

守卫：只放行 `http(s)` 且不带账号密码的 URL；`javascript:`/`file:`/`data:` 一律丢弃。
右侧栏网页标签类型不可用时（没装、或屏幕上没有会话），退回 `window.open`
（即「在浏览器打开」），绝不把点击变成没反应。

## 登录态能保持多久

| 场景 | 结果 |
| --- | --- |
| 关掉标签页再打开 | 仍登录（分区按 workspace 常驻于本次进程） |
| 切换会话 / 切换右侧栏标签 | 仍登录（标签页 `keepMounted`） |
| **退出 DSH 再启动** | **自动恢复**（插件侧的登录态快照；token 过期时仍需重新登录） |

为什么原本会掉：桌面壳给侧栏网页发的是**内存分区** `dsh-sidebar-browser-<uuid>`，没有
`persist:` 前缀，进程一退 Cookie 和 localStorage 一起没。分区由主进程按租约签发，插件
改不了——所以本插件退一步，自己把登录凭据快照下来：

1. 打开网页版期间，每 15s（以及整页加载 / 路由变化后）把 `https://chat.deepseek.com`
   的 `localStorage`（含 `userToken`）和可读 Cookie 存到 DSH 渲染进程的 localStorage：
   `dsh-deepseek-web:session`（随用户数据目录保留）。
2. 下次启动，网页版第一份文档 `dom-ready` 时把快照回填进去，**改动了就刷新一次**，站点
   按「已登录」启动；没改动就不刷新，每份 guest 只尝试一次。
3. 只认带非空 `userToken` 的网页版快照；`__cf_bm` 这类 Cloudflare 短时票据不回填，
   免得旧票据被判无效。HttpOnly Cookie 读不到，本来也拿不到。

隐私与开关（都是本机行为）：

```js
// 不再记忆登录（已经不存的快照不会再回填）
localStorage.setItem('dsh-deepseek-web:remember', 'off')
// 立刻清掉已存快照
localStorage.removeItem('dsh-deepseek-web:session')
```

快照是明文，存在 DSH 的用户数据里（`localStorage`）。它等价于把登录凭据留在本机；
介意的话用上面两行关掉/清掉，退回「每次重新登录」。

## 图标

`icon.svg`（插件卡片）和面板里的标识是同一套几何：**一页网页** —— 上面是内容（官方鲸鱼），
下面是地址栏（胶囊 + 左侧站点圆点），地址栏表示「网页版」。鲸鱼用官方路径
（`FISH_LOGO_PATH`，取自 DSH 原语包 `@deepseek-ai/dsh-client-ui-primitives`，
viewBox `0 0 23.16 17.04`），和官方品牌标识一笔不差。

画布 64×64，几何按「几乎填满画布」设计（约 90%，和 DSH 自带图标同一视觉密度；插件卡片的蓝底版
再内缩一档留白），尺寸只缩放。
小于 20px 时地址栏描边加粗一档、圆点放大一点，15/16px 下不至于细成一条灰线。
引导位传进来的 `size`（22/26）与 `className` 也认。八个候选方向留档在
`prototypes/icon-options.html`（可切浅色/深色/品牌蓝）。

## 装配

```jsonc
// profile package.json
"dependencies": { "@yfwu2020/dsh-deepseek-web": "link:/path/to/dsh-deepseek-web" },
"dsh": { "profile": { "bundles": [ ..., "@yfwu2020/dsh-deepseek-web" ] } }
```

或把 `cordis.patch.yml` 里的 insert 行并进 profile 的 patch。

## 构建与自检

```sh
npm install
npm run build   # src/client/index.js -> lib/client.js（ModuleLoader 懒加载格式）
npm test        # 离线冒烟：假 window/ctx 跑一遍 apply，校验注册结果
```

## 已知边界

- 只在 **DSH 桌面版**可用：Web 版 DSH 没有 `dshDesktop.browser`，面板会给出说明而不是白屏。
- guest 的 UA 会摘掉 `Electron/x`、`DeepSeek Harness/x` 两个 token（保留真实 Chromium 版本），
  否则站点会弹「使用环境异常」提示。
- 站点弹窗不挂新窗口：`window.open` 与跨站 `<a>` 都改开成右侧栏「网页」标签（见上）；
  短信验证码登录不需要弹窗。
- guest 不授予摄像头/麦克风/剪贴板读取等权限——网页版里依赖这些的功能不可用。
