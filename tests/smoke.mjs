/**
 * 离线冒烟测试：在 Node 里跑 lib/client.js 的 ModuleLoader 工厂 + apply()，
 * 用假 ctx / 假 window 校验注册行为，不依赖 DSH 页面。
 *   node tests/smoke.mjs
 */
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(join(ROOT, 'lib/client.js'), 'utf8')

let factory
const styleTags = []

const windowStub = {
  __ModuleLoader__: {
    load(definition) {
      if (typeof definition.factory !== 'function') throw new Error('factory missing')
      factory = definition.factory
    },
  },
  dshDesktop: { protocolVersion: 1, browser: { acquire: async () => ({ lease: 'l', partition: 'p' }), release: async () => {} } },
  localStorage: {
    store: new Map(),
    getItem(k) { return this.store.has(k) ? this.store.get(k) : null },
    setItem(k, v) { this.store.set(k, String(v)) },
    removeItem(k) { this.store.delete(k) },
  },
  navigator: { language: 'zh-CN', userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 DeepSeek Harness/0.2.2 Electron/40.0.0 Safari/537.36' },
  setTimeout: (fn) => { const id = setTimeout(fn, 0); return id },
  clearTimeout,
  URL,
  console,
  open: () => { windowStub.openedExternally = (windowStub.openedExternally || 0) + 1 },
}

const documentStub = {
  documentElement: { getAttribute: (name) => (name === 'lang' ? 'zh' : null) },
  head: { appendChild: (tag) => styleTags.push(tag) },
  querySelector: () => null,
  createElement: () => ({ dataset: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {}, appendChild() {}, style: {} }),
  createTextNode: () => ({}),
}

const sandbox = {
  window: windowStub,
  document: documentStub,
  navigator: windowStub.navigator,
  localStorage: windowStub.localStorage,
  setTimeout: windowStub.setTimeout,
  clearTimeout,
  console,
  URL,
  queueMicrotask,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox, { filename: 'lib/client.js' })

if (typeof factory !== 'function') throw new Error('ModuleLoader factory was not registered')

// 极简 React：组件树只做惰性构造，不渲染。
const React = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useRef: (v) => ({ current: v }),
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect: () => {},
}
const exportsObject = factory((specifier) => {
  if (specifier === 'react') return React
  throw new Error('unexpected require: ' + specifier)
})

const calls = { tabs: [], slots: [], opened: [], locale: null }
const services = {
  sidebarRightTabs: { register: (definition) => { calls.tabs.push(definition); return () => {} } },
  sidebarRight: { openTab: (kind) => { calls.opened.push(kind); return true } },
}

const ctx = {
  effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
  inject(deps, callback) { return callback({ get: (name) => services[name] }) },
  get(name) { return services[name] },
  slots: {
    inject(_slot, callback) { return callback() },
    register(definition, component) { calls.slots.push({ definition, component }); return () => {} },
  },
  locale: {
    register(ns, dict) { calls.locale = { ns, keys: Object.keys(dict.zh || {}) }; return () => {} },
    bind(ns) { return (key) => (ns && key ? key : key) },
  },
}

exportsObject.apply(ctx)

const problems = []
if (calls.tabs.length !== 1) problems.push('tab type not registered')
if (calls.slots.length !== 5) problems.push('expected 5 slot registrations, got ' + calls.slots.length)
if (!calls.tabs[0] || calls.tabs[0].kind !== 'deepseek-web') problems.push('unexpected tab kind')
if (!calls.locale) problems.push('locale dictionary not registered')
// cordis 的 ctx.<service> 是访问许可：源码里读到的每个服务都必须在 exports.inject 里，
// 否则活动中的插件抛 "cannot get property X without inject"，apply 当场失败、插件不激活。
const declared = exportsObject.inject
if (!Array.isArray(declared)) problems.push('exports.inject must be an array')
else {
  const sourceText = fs.readFileSync(join(ROOT, 'src/client/index.js'), 'utf8')
  const touched = new Set()
  for (const match of sourceText.matchAll(/ctx\.([A-Za-z_$][\w$]*)/g)) touched.add(match[1])
  // ctx.effect / ctx.inject / ctx.get 是 Context 自带方法，不是服务，不用声明。
  const CORE_CTX = new Set(['effect', 'inject', 'get'])
  for (const name of touched) {
    if (CORE_CTX.has(name)) continue
    if (!declared.includes(name)) problems.push('ctx.' + name + ' is read but missing from exports.inject')
  }
}
if (styleTags.length !== 1) problems.push('stylesheet not injected')
if (!windowStub.__dshDeepSeekWeb || windowStub.__dshDeepSeekWeb.applied !== true) problems.push('probe not set')

// ── 网页版里的链接 → 侧栏网页标签 ─────────────────────────────────
const internals = exportsObject.__internals
// ── 图标：官方鲸鱼 + 地址栏（G 方案） ──────────────────────────────
const markSmall = internals.DeepSeekMark(16)
const markLarge = internals.DeepSeekMark({ size: 26, className: 'x' })
const fishPath = internals.FISH_LOGO_PATH

const flat = (node) => (node.type === 'svg' ? [node, ...node.children.filter(Boolean).flatMap((child) => (child.type === 'g'
  ? [child, ...child.children.filter(Boolean)] : [child]))] : [node])
const findMarkPart = (mark, type) => flat(mark).find((node) => node.type === type)
const markJson = (mark) => JSON.stringify(mark)
const iconChecks = {
  smallIsSvg: markSmall.type === 'svg' && markSmall.props.viewBox === '0 0 64 64',
  hasWhale: markJson(markSmall).includes('M22.9168'),
  hasBar: Boolean(findMarkPart(markSmall, 'rect')),
  barRounded: findMarkPart(markSmall, 'rect').props.rx === 5.25,
  hasDot: Boolean(findMarkPart(markSmall, 'circle')),
  smallStroke: findMarkPart(markSmall, 'rect').props.strokeWidth === 3.8,
  largeStroke: findMarkPart(markLarge, 'rect').props.strokeWidth === 3,
  smallDotBigger: findMarkPart(markSmall, 'circle').props.r === 2.3,
  largeDot: findMarkPart(markLarge, 'circle').props.r === 1.75,
  largeClass: markLarge.props.className === 'x',
  whalePath: fishPath.startsWith('M22.9168'),
}
if (!iconChecks.smallIsSvg) problems.push('icon should render a 64x64 svg at any size')
if (!iconChecks.hasWhale) problems.push('icon must draw the official DeepSeek whale path')
if (!iconChecks.hasBar || !iconChecks.barRounded) problems.push('icon should carry the address bar pill')
if (!iconChecks.hasDot) problems.push('icon should carry the address bar dot')
if (!iconChecks.smallStroke || !iconChecks.largeStroke) problems.push('address bar stroke should thicken below 20px')
if (!iconChecks.smallDotBigger || !iconChecks.largeDot) problems.push('address bar dot should grow below 20px')
if (!iconChecks.largeClass) problems.push('icon should pass the className through')
if (!iconChecks.whalePath) problems.push('whale path must be the official DeepSeek path')

const linkChecks = {}
const openedTabs = []
services.sidebarRight.openTab = (kind, options) => { openedTabs.push({ kind, options }); return undefined }

linkChecks.external = internals.externalLink('https://example.com/a?b=1#c')
linkChecks.rejectsJavascript = internals.externalLink('javascript:alert(1)')
linkChecks.rejectsCredentials = internals.externalLink('https://user:pass@example.com/')
linkChecks.rejectsEmpty = internals.externalLink('')

const opened = internals.openLinkInSidebar('https://example.com/read', 'session-1')
linkChecks.openReturns = opened
linkChecks.requested = openedTabs

linkChecks.consoleMatch = internals.linkRequestFromConsole({ message: internals.LINK_CHANNEL + 'https://example.com/x' })
linkChecks.consoleIgnore = internals.linkRequestFromConsole({ message: 'ordinary log line' })
linkChecks.scriptHasChannel = internals.linkBridgeScript().includes(internals.LINK_CHANNEL)

if (linkChecks.external !== 'https://example.com/a?b=1#c') problems.push('externalLink should normalize http(s) links')
if (linkChecks.rejectsJavascript !== null) problems.push('externalLink must reject javascript:')
if (linkChecks.rejectsCredentials !== null) problems.push('externalLink must reject credentialed URLs')
if (linkChecks.rejectsEmpty !== null) problems.push('externalLink must reject empty input')
if (opened !== true) problems.push('openLinkInSidebar should report success')
if (openedTabs.length !== 1) problems.push('link click should open exactly one sidebar tab')
if (openedTabs[0] && openedTabs[0].kind !== 'browser') problems.push('link should open the browser tab kind')
if (openedTabs[0] && (!openedTabs[0].options || !openedTabs[0].options.params || openedTabs[0].options.params.url !== 'https://example.com/read')) {
  problems.push('link should pass its URL as browser tab params')
}
if (linkChecks.consoleMatch !== 'https://example.com/x') problems.push('console bridge should pass its URL through')
if (linkChecks.consoleIgnore !== null) problems.push('console bridge must ignore unrelated logs')
if (!linkChecks.scriptHasChannel) problems.push('guest click script must report through the link channel')

// 右侧栏网页标签不可用时（或没有会话在屏幕上）退回系统浏览器，别把点击吞掉。
const rightService = services.sidebarRight
const savedOpenTab = rightService.openTab
delete rightService.openTab
const fallbackOpened = internals.openLinkInSidebar('https://example.com/fallback', 'session-1')
rightService.openTab = savedOpenTab
if (fallbackOpened !== true) problems.push('fallback should report success')
if (windowStub.openedExternally !== 1) problems.push('fallback should call window.open exactly once')

// ── 登录态续期：内存分区没了的凭据靠这份快照回填 ───────────────────
const sessionChecks = {}
const snapshot = JSON.stringify({
  v: 1, origin: internals.HOME_ORIGIN, at: '2026-01-01T00:00:00.000Z',
  local: { userToken: '{"value":"tok-123","expire_at":0}', lang: 'zh' },
  cookies: 'ds_session=abc; __cf_bm=short-lived',
})
const store = windowStub.localStorage
const otherSnapshot = JSON.stringify({ v: 1, origin: internals.HOME_ORIGIN, local: { userToken: '"tok-456"' }, cookies: '' })

sessionChecks.rememberOn = internals.rememberLogin()
sessionChecks.write = internals.writeSessionSnapshot(snapshot)
sessionChecks.read = internals.readSessionSnapshot() === snapshot
sessionChecks.rejectsForeignOrigin = internals.writeSessionSnapshot(JSON.stringify({
  v: 1, origin: 'https://evil.example', local: { userToken: 'x' },
})) === false
sessionChecks.rejectsNoToken = internals.writeSessionSnapshot(JSON.stringify({
  v: 1, origin: internals.HOME_ORIGIN, local: { other: 'x' },
})) === false
sessionChecks.keepsPrevious = internals.readSessionSnapshot() === snapshot

store.setItem(internals.REMEMBER_KEY, 'off')
sessionChecks.rememberOff = internals.rememberLogin() === false
sessionChecks.noWriteWhenOff = internals.writeSessionSnapshot(otherSnapshot) === false
store.setItem(internals.REMEMBER_KEY, 'on')

sessionChecks.readAfterOn = internals.readSessionSnapshot() === snapshot
sessionChecks.snapshotScriptHasOrigin = internals.guestSessionSnapshotScript().includes(internals.HOME_ORIGIN)
sessionChecks.restoreScriptHasPayload = internals.guestSessionRestoreScript(snapshot).includes('tok-123')
sessionChecks.restoreScriptSkipsCf = internals.guestSessionRestoreScript(snapshot).includes('name.indexOf("__")')

if (sessionChecks.rememberOn !== true) problems.push('login memory should default on')
if (sessionChecks.write !== true) problems.push('valid snapshot should be stored')
if (sessionChecks.read !== true) problems.push('stored snapshot should read back unchanged')
if (sessionChecks.rejectsForeignOrigin !== true) problems.push('snapshot from another origin must be rejected')
if (sessionChecks.rejectsNoToken !== true) problems.push('snapshot without userToken must be rejected')
if (sessionChecks.keepsPrevious !== true) problems.push('rejected snapshot must not overwrite the previous one')
if (sessionChecks.rememberOff !== true) problems.push('remember=off should disable login memory')
if (sessionChecks.noWriteWhenOff !== true) problems.push('remember=off must not store snapshots')
if (sessionChecks.readAfterOn !== true) problems.push('remember=on should keep the previous snapshot')
if (!sessionChecks.snapshotScriptHasOrigin) problems.push('snapshot script must pin the origin')
if (!sessionChecks.restoreScriptHasPayload) problems.push('restore script must carry the snapshot payload')
if (!sessionChecks.restoreScriptSkipsCf) problems.push('restore script must skip __-prefixed cookies')

// 注入脚本本身也要能跑：在 vm 里搭一个最小的网页版 document/localStorage。
function guestSandbox(initialLocal, initialCookies) {
  const map = new Map(Object.entries(initialLocal || {}))
  const jar = new Map()
  const storage = {
    get length() { return map.size },
    key(index) { return [...map.keys()][index] ?? null },
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(String(key), String(value)) },
    removeItem(key) { map.delete(key) },
    clear() { map.clear() },
  }
  let cookie = initialCookies || ''
  const document = {}
  Object.defineProperty(document, 'cookie', {
    get() { return cookie },
    set(value) {
      const pair = String(value).split(';')[0]
      jar.set(pair.split('=')[0], pair)
      cookie = cookie === '' ? pair : cookie + '; ' + pair
    },
  })
  const sandbox = {
    location: { origin: internals.HOME_ORIGIN, href: internals.HOME_ORIGIN + '/' },
    localStorage: storage,
    document,
    JSON, Date, Object, String, RegExp, console,
  }
  sandbox.window = sandbox
  vm.createContext(sandbox)
  return { sandbox, storage, jar }
}

const guestPage = guestSandbox({ userToken: '{"value":"tok-789"}', lang: 'zh' }, 'ds_session=abc; __cf_bm=stale')
const dump = vm.runInContext(internals.guestSessionSnapshotScript(), guestPage.sandbox)
const copied = guestSandbox()
const restored = JSON.parse(vm.runInContext(internals.guestSessionRestoreScript(dump), copied.sandbox))
const restoredAgain = JSON.parse(vm.runInContext(internals.guestSessionRestoreScript(dump), copied.sandbox))

sessionChecks.guestSnapshot = JSON.parse(dump).local.userToken === '{"value":"tok-789"}'
sessionChecks.guestRestore = restored.changed === true
sessionChecks.guestToken = copied.storage.getItem('userToken') === '{"value":"tok-789"}'
sessionChecks.guestIdempotent = restoredAgain.changed === false
sessionChecks.guestCookie = copied.jar.has('ds_session')
sessionChecks.guestSkipsCf = copied.jar.has('__cf_bm') === false

if (sessionChecks.guestSnapshot !== true) problems.push('guest snapshot must read localStorage')
if (sessionChecks.guestRestore !== true) problems.push('guest restore must report a change')
if (sessionChecks.guestToken !== true) problems.push('guest restore must write userToken back')
if (sessionChecks.guestIdempotent !== true) problems.push('guest restore must be idempotent')
if (sessionChecks.guestCookie !== true) problems.push('guest restore must restore readable cookies')
if (sessionChecks.guestSkipsCf !== true) problems.push('guest restore must skip __-prefixed cookies')

// 网页版里登出过：快照要能清掉，下次启动不把人自动登回去。
sessionChecks.clearWorks = internals.clearSessionSnapshot() === true
sessionChecks.clearedRead = internals.readSessionSnapshot() === null
if (sessionChecks.clearWorks !== true) problems.push('clearSessionSnapshot should report success')
if (sessionChecks.clearedRead !== true) problems.push('cleared snapshot must not be readable')

// ── 独立浮窗：与 dsh-gpt-web 同款（不依附会话） ──────────────────────
const floatSlot = calls.slots.find((entry) => entry.definition.name === 'shell.overlay')
if (!floatSlot) problems.push('float window must register into shell.overlay')
else {
  if (floatSlot.definition.id !== 'dsh-deepseek-web:float') problems.push('float slot id mismatch')
  if (typeof floatSlot.component !== 'function') problems.push('float slot needs a component')
}

// 默认关闭 → 打开 → 渲染单栏面板 + 八个抓手
if (typeof floatSlot === 'function' || (floatSlot && typeof floatSlot.component === 'function')) {
  const FloatWindow = floatSlot.component
  if (FloatWindow() !== null) problems.push('float window must render nothing while closed')
  internals.setFloatOpen(true)
  const tree = FloatWindow()
  if (!tree || tree.props.className !== 'dsw-float') problems.push('float window root class mismatch')
  if (tree && tree.props.role !== 'dialog') problems.push('float window must be a dialog')
  const kids = (tree ? tree.children : []).flat()
  const grips = kids.filter((child) => child && child.props && /dsw-grip/.test(String(child.props.className)))
  if (grips.length !== 8) problems.push('float window needs 8 resize grips, got ' + grips.length)
  const dirs = ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se']
  if (!dirs.every((dir) => grips.some((grip) => grip.props.className === 'dsw-grip is-' + dir))) problems.push('grips must cover n/s/w/e/nw/ne/sw/se')
  if (!grips.every((grip) => typeof grip.props.onPointerDown === 'function')) problems.push('every grip must start a resize')

  const Panel = internals.DeepSeekPage
  const fakeDrag = { onPointerDown() {}, onPointerMove() {}, onPointerUp() {} }
  const compact = Panel({ variant: 'float', fullscreen: false, drag: fakeDrag, onClose() {}, onToggleFullscreen() {} })
  const bar = compact.children[0]
  if (bar.props.className !== 'dsw-bar is-compact is-drag') problems.push('float toolbar must be compact and draggable')
  if (typeof bar.props.onPointerDown !== 'function') problems.push('float toolbar must drag the window')
  if (!bar.children.some((child) => child && child.props && child.props.title === '全屏')) problems.push('float toolbar needs a fullscreen button')
  if (!bar.children.some((child) => child && child.props && child.props.title === '关闭')) problems.push('float toolbar needs a close button')
  const fullBar = Panel({ variant: 'float', fullscreen: true, drag: fakeDrag, onClose() {}, onToggleFullscreen() {} }).children[0]
  if (!fullBar.children.some((child) => child && child.props && child.props.title === '还原')) problems.push('fullscreen must switch the button to restore')
  if (compact.children.filter((child) => child && child.props && /dsw-bar/.test(String(child.props.className))).length !== 1) problems.push('panel must have exactly one toolbar')

  // 浮窗打开时侧栏实例让位（同一账号只留一份网页进程）
  const swapped = Panel({ sessionId: 's1' })
  if (!(swapped.children[0] && swapped.children[0].props.className === 'dsw-swapped')) problems.push('sidebar instance must yield to the float window')
  internals.setFloatOpen(false)
  const back = Panel({ sessionId: 's1' })
  if (!(back.children[0] && back.children[0].props.className === 'dsw-bar')) problems.push('sidebar instance must come back when float closes')

  // 八向几何
  const VIEW = { width: 1200, height: 900 }
  const BASE = { x: 100, y: 100, w: 460, h: 600 }
  const same = (rect, x, y, w, h) => rect.x === x && rect.y === y && rect.w === w && rect.h === h
  if (!same(internals.rectAfterDrag(BASE, 40, 30, VIEW), 140, 130, 460, 600)) problems.push('drag must only move the window')
  if (!same(internals.rectAfterResize(BASE, 'e', 40, 0, VIEW), 100, 100, 500, 600)) problems.push('east edge resize')
  if (!same(internals.rectAfterResize(BASE, 'w', 50, 0, VIEW), 150, 100, 410, 600)) problems.push('west edge resize')
  if (!same(internals.rectAfterResize(BASE, 's', 0, 30, VIEW), 100, 100, 460, 630)) problems.push('south edge resize')
  if (!same(internals.rectAfterResize(BASE, 'n', 0, 30, VIEW), 100, 130, 460, 570)) problems.push('north edge resize')
  if (!same(internals.rectAfterResize(BASE, 'se', 40, 30, VIEW), 100, 100, 500, 630)) problems.push('south-east resize')
  if (!same(internals.rectAfterResize(BASE, 'nw', 20, 10, VIEW), 120, 110, 440, 590)) problems.push('north-west resize')
  if (!same(internals.rectAfterResize(BASE, 'ne', 20, 10, VIEW), 100, 110, 480, 590)) problems.push('north-east resize')
  if (!same(internals.rectAfterResize(BASE, 'sw', 20, -30, VIEW), 120, 100, 440, 570)) problems.push('south-west resize')
  if (internals.rectAfterResize(BASE, 'e', -400, 0, VIEW).w !== internals.FLOAT_MIN.width) problems.push('width must clamp to the minimum')
  if (internals.rectAfterResize(BASE, 's', 0, -900, VIEW).h !== internals.FLOAT_MIN.height) problems.push('height must clamp to the minimum')
}

// ── 左栏导航行 + 主区面板：与会话无关的入口（和「插件市场」同一机制） ──
const navRow = calls.slots.find((entry) => entry.definition.name === 'sidebar.panellist')
if (!navRow) problems.push('nav row must register into sidebar.panellist')
else {
  if (navRow.definition.id !== internals.PANEL_ID) problems.push('nav row id must equal the panel id')
  if (typeof navRow.definition.label !== 'function') problems.push('nav row needs a label')
  if (typeof navRow.component !== 'function') problems.push('nav row needs a glyph component')
  else {
    const glyph = navRow.component({ size: 18 })
    if (!glyph || glyph.type !== 'svg') problems.push('nav glyph must draw the brand mark')
    if (glyph && glyph.props.width !== 18) problems.push('nav glyph must honour the size prop')
  }
}

const mainPanel = calls.slots.find((entry) => entry.definition.name === 'main')
if (!mainPanel) problems.push('main panel must be registered')
else {
  if (mainPanel.definition.key !== internals.PANEL_ID) problems.push('main panel key must equal the panel id')
  if (typeof mainPanel.component !== 'function') problems.push('main panel needs a component')
  else {
    const tree = mainPanel.component()
    if (!tree || tree.props.className !== 'dsw-main') problems.push('main panel must host the panel body')
  }
  const withBack = internals.DeepSeekPage({ variant: 'main', onClose() {} })
  if (!withBack.children[0].children.some((child) => child && child.props && child.props.title === '回到会话')) problems.push('main panel needs a back-to-chat control')
}

console.log(JSON.stringify({
  tabs: calls.tabs.map((t) => ({ id: t.id, kind: t.kind, keepMounted: t.keepMounted, guide: (t.guide || []).length })),
  slots: calls.slots.map((s) => ({ name: s.definition.name, key: s.definition.key || s.definition.id, hasComponent: typeof s.component === 'function' })),
  localeKeys: calls.locale ? calls.locale.keys.length : 0,
  autoOpenScheduled: true,
  probe: windowStub.__dshDeepSeekWeb,
  icon: iconChecks,
  links: linkChecks,
  session: sessionChecks,
}, null, 2))

if (problems.length) {
  console.error('FAIL: ' + problems.join('; '))
  process.exit(1)
}
console.log('SMOKE OK')
