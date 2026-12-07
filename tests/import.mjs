/**
 * 离线测试：一键导入链路里不依赖浏览器的部分。
 *   · 官网地址 → 会话 id
 *   · 官网 history_messages → 导出格式（export_format_version 3）
 *   · 手搓 ZIP 的结构（manifest/index/conversation 能原样读回、CRC32 正确）
 *   · guest 脚本可编译
 *   node tests/import.mjs
 */
import fs from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(join(ROOT, 'lib/client.js'), 'utf8')

let factory
const windowStub = {
  __ModuleLoader__: { load(definition) { factory = definition.factory } },
  localStorage: { getItem: () => null, setItem: () => {} },
  navigator: { language: 'zh-CN', userAgent: 'Mozilla/5.0' },
  setTimeout: (fn) => setTimeout(fn, 0),
  clearTimeout,
}
const documentStub = {
  documentElement: { getAttribute: () => 'zh' },
  head: { appendChild: () => {} },
  body: {},
  querySelector: () => null,
  createElement: () => ({ dataset: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {}, appendChild() {}, style: {} }),
  baseURI: 'http://127.0.0.1/ ',
}
const sandbox = {
  window: windowStub,
  document: documentStub,
  navigator: windowStub.navigator,
  localStorage: windowStub.localStorage,
  setTimeout,
  clearTimeout,
  queueMicrotask,
  console,
  URL,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  DataView,
  Int32Array,
  Array,
  JSON,
  Math,
  Date,
  String,
  Number,
  isFinite,
  isNaN,
}
sandbox.globalThis = sandbox
vm.createContext(sandbox)
vm.runInContext(source, sandbox, { filename: 'lib/client.js' })

const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useRef: (v) => ({ current: v }),
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect: () => {},
}
const exportsObject = factory((specifier) => { if (specifier === 'react') return React; throw new Error('unexpected require: ' + specifier) })
const I = exportsObject.__internals

const problems = []
function check(name, condition, detail) { if (!condition) problems.push(name + (detail ? ': ' + detail : '')) }

/* ── 1. 官网地址 → 会话 id ───────────────────────────────── */
check('session id from path', I.sessionIdFromUrl('https://chat.deepseek.com/a/chat/s/2f6d1cba-33aa-4b0e-9f77-1a2b3c4d5e6f') === '2f6d1cba-33aa-4b0e-9f77-1a2b3c4d5e6f')
check('session id from query', I.sessionIdFromUrl('https://chat.deepseek.com/?chat_session_id=abcdef012345') === 'abcdef012345')
check('session id absent', I.sessionIdFromUrl('https://chat.deepseek.com/') === '')
check('session id absent on blank', I.sessionIdFromUrl('about:blank#lease') === '')

/* ── 2. 时间与 fragment 映射 ─────────────────────────────── */
check('seconds → iso', I.isoFromTime(1764569000) === new Date(1764569000 * 1000).toISOString())
check('millis → iso', I.isoFromTime(1764569000000) === new Date(1764569000000).toISOString())
check('garbage time', I.isoFromTime('nope') === '')
check('request fragment', JSON.stringify(I.mapFragment({ type: 'REQUEST', content: 'hi' })) === JSON.stringify({ type: 'REQUEST', content: 'hi' }))
check('empty response dropped', I.mapFragment({ type: 'RESPONSE', content: '' }) === null)
check('unknown fragment dropped', I.mapFragment({ type: 'TIP', content: 'x' }) === null)
check('camelCase search fields', (function () {
  const mapped = I.mapFragment({ type: 'TOOL_SEARCH', queries: ['q'], results: [{ url: 'https://a', title: 'A', publishedAt: '2026-01-01T00:00:00Z' }] })
  return mapped !== null && mapped.results[0].published_at === '2026-01-01T00:00:00Z'
})())
check('search without rows dropped', I.mapFragment({ type: 'TOOL_SEARCH', queries: [], results: [] }) === null)

/* ── 3. 官网会话 → 导出格式 ─────────────────────────────── */
const session = { id: '2f6d1cba-33aa-4b0e-9f77-1a2b3c4d5e6f', title: 'Hello', updated_at: 1764570000 }
const messages = [
  { message_id: 1, parent_id: null, role: 'USER', status: 'FINISHED', inserted_at: 1764569000, fragments: [{ type: 'REQUEST', content: 'hi' }] },
  { message_id: 2, parent_id: 1, role: 'ASSISTANT', status: 'FINISHED', inserted_at: 1764569100, fragments: [{ type: 'RESPONSE', content: 'stale' }] },
  { message_id: 3, parent_id: 1, role: 'ASSISTANT', status: 'FINISHED', inserted_at: 1764569200, fragments: [{ type: 'THINK', content: 'hmm', elapsed_secs: 2 }, { type: 'RESPONSE', content: 'fresh' }] },
  { message_id: 4, parent_id: 3, role: 'USER', status: 'FINISHED', inserted_at: 1764569300, fragments: [{ type: 'REQUEST', content: 'more' }] },
  { message_id: 5, parent_id: 4, role: 'ASSISTANT', status: 'FINISHED', inserted_at: 1764569400, fragments: [{ type: 'RESPONSE', content: 'done' }] },
]
const payload = I.buildExport(session, messages, session.id)
check('payload built', payload !== null)
if (payload !== null) {
  const exported = payload.conversation.messages
  check('branch picked newest child', exported.some((m) => m.fragments.some((f) => f.content === 'fresh')) && !exported.some((m) => m.fragments.some((f) => f.content === 'stale')))
  check('linear ids', exported.map((m) => m.id).join(',') === '1,2,3,4')
  check('linear parents', exported[0].parent_id === null && exported.slice(1).every((m, i) => m.parent_id === exported[i].id))
  check('current message id', payload.conversation.current_message_id === exported[exported.length - 1].id)
  check('manifest version', payload.manifest.export_format_version === 3)
  check('index row', payload.index.length === 1 && payload.index[0].id === session.id && /T/.test(payload.index[0].updated_at))
  check('inserted_at is rfc3339', exported.every((m) => !Number.isNaN(Date.parse(m.inserted_at))))
}
check('no answer → null', I.buildExport(session, [{ message_id: 1, parent_id: null, role: 'USER', status: 'FINISHED', inserted_at: 1, fragments: [{ type: 'REQUEST', content: 'hi' }] }], session.id) === null)
check('empty conversation → null', I.buildExport(session, [], session.id) === null)

/* ── 4. ZIP 结构（用独立实现读回并校验 CRC32） ───────────── */
function referenceCrc32(bytes) {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i]
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xEDB88320 : crc >>> 1
  }
  return (crc ^ 0xFFFFFFFF) >>> 0
}
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let i = bytes.length - 22; i >= 0; i -= 1) if (view.getUint32(i, true) === 0x06054B50) { eocd = i; break }
  if (eocd < 0) throw new Error('no end of central directory')
  const count = view.getUint16(eocd + 10, true)
  let at = view.getUint32(eocd + 16, true)
  const entries = []
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(at, true) !== 0x02014B50) throw new Error('bad central header')
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const localOffset = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.slice(at + 46, at + 46 + nameLength))
    const localNameLength = view.getUint16(localOffset + 26, true)
    const localExtra = view.getUint16(localOffset + 28, true)
    const start = localOffset + 30 + localNameLength + localExtra
    const data = bytes.slice(start, start + size)
    entries.push({ name, method, crc, size, data })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return entries
}
if (payload !== null) {
  const archive = I.zipStore(I.archiveEntries(payload))
  const entries = readZip(archive)
  check('zip entries', entries.map((e) => e.name).join(',') === 'manifest.json,chat_session_index.json,chat_sessions/' + payload.id + '.json', entries.map((e) => e.name).join(','))
  check('zip store method', entries.every((e) => e.method === 0))
  check('zip crc32', entries.every((e) => e.crc === referenceCrc32(e.data)))
  check('zip declared size', entries.every((e) => e.size === e.data.length))
  const manifest = JSON.parse(new TextDecoder().decode(entries[0].data))
  const index = JSON.parse(new TextDecoder().decode(entries[1].data))
  const conversation = JSON.parse(new TextDecoder().decode(entries[2].data))
  check('zip manifest roundtrip', manifest.export_format_version === 3)
  check('zip index roundtrip', Array.isArray(index) && index[0].id === payload.id)
  check('zip conversation roundtrip', conversation.id === payload.id && conversation.messages.length === payload.conversation.messages.length)
}

/* ── 5. guest 脚本可编译且带上会话 id ───────────────────── */
const script = I.guestHistoryScript('abc-def-123456')
check('guest script has id', script.includes('abc-def-123456'))
try { new Function(script) } catch (error) { problems.push('guest script does not compile: ' + error.message) }
check('guest script reads userToken', script.includes('userToken'))
check('guest script calls history_messages', script.includes('/api/v0/chat/history_messages'))

/* ── 6. guest 脚本行为（假 window / 假 fetch，不联网） ──── */
const guestRequests = []
function guestSandbox(storage, payload, status) {
  const sandbox = {
    window: { localStorage: { getItem: (key) => (key in storage ? storage[key] : null) } },
    localStorage: { getItem: (key) => (key in storage ? storage[key] : null) },
    fetch: async (url, init) => {
      guestRequests.push({ url: String(url), headers: (init && init.headers) || null });
      return { ok: (status || 200) === 200, status: status || 200, text: async () => JSON.stringify(payload) }
    },
    encodeURIComponent,
    JSON,
    Promise,
    String,
    console,
  }
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  return sandbox
}
const goodPayload = { data: { biz_code: 0, biz_data: { chat_session: { id: 'abc' }, chat_messages: [{ message_id: 1, fragments: [] }] } } }
const signedIn = await vm.runInContext(I.guestHistoryScript('abc-def-123456'), guestSandbox({ userToken: JSON.stringify({ value: 'tok-123', __version: '0' }) }, goodPayload))
check('guest ok', signedIn && signedIn.ok === true && signedIn.messages.length === 1)
check('guest uses bearer token', guestRequests.length === 1 && guestRequests[0].headers && guestRequests[0].headers.authorization === 'Bearer tok-123')
check('guest asks right session', guestRequests.length === 1 && guestRequests[0].url.indexOf('chat_session_id=abc-def-123456') >= 0)
const signedOut = await vm.runInContext(I.guestHistoryScript('abc-def-123456'), guestSandbox({}, goodPayload))
check('guest without token', signedOut && signedOut.ok === false && signedOut.reason === 'unauthenticated')
const denied = await vm.runInContext(I.guestHistoryScript('abc-def-123456'), guestSandbox({ userToken: JSON.stringify({ value: 'tok' }) }, { code: 401, msg: 'no' }, 401))
check('guest http failure', denied && denied.ok === false && denied.reason === 'http' && denied.status === 401)
const bizless = await vm.runInContext(I.guestHistoryScript('abc-def-123456'), guestSandbox({ userToken: JSON.stringify({ value: 'tok' }) }, { data: { biz_code: 2, biz_msg: 'gone' } }))
check('guest biz failure', bizless && bizless.ok === false && bizless.reason === 'biz' && bizless.code === 2)
// guest 会话列表脚本
const sessionsScript = I.guestSessionsScript(60)
try { new Function(sessionsScript) } catch (error) { problems.push('sessions script does not compile: ' + error.message) }
check('sessions script hits fetch_page', sessionsScript.indexOf('/api/v0/chat_session/fetch_page') >= 0)
guestRequests.length = 0
const sessionsResult = await vm.runInContext(sessionsScript, guestSandbox(
  { userToken: JSON.stringify({ value: 'tok' }) },
  { data: { biz_data: { has_more: false, chat_sessions: [{ id: 'c1', title: 'T1', updated_at: 1764500000, pinned: true }, { id: 'c2', title: null, updated_at: 1764600000 }] } } },
))
check('sessions script maps rows', sessionsResult && sessionsResult.ok === true && sessionsResult.sessions.length === 2, JSON.stringify(sessionsResult).slice(0, 200))
check('sessions script keeps ids', sessionsResult && sessionsResult.sessions[0].id === 'c1' && sessionsResult.sessions[0].pinned === true)
check('sessions script normalises titles', sessionsResult && sessionsResult.sessions[1].title === '')
check('sessions script asks the first page', guestRequests.length === 1 && guestRequests[0].url.indexOf('count=60') >= 0 && guestRequests[0].url.indexOf('lte_cursor.pinned=false') >= 0, guestRequests.length === 1 ? guestRequests[0].url : '')
const sessionsDenied = await vm.runInContext(sessionsScript, guestSandbox({}, { data: {} }))
check('sessions script without token', sessionsDenied && sessionsDenied.ok === false && sessionsDenied.reason === 'unauthenticated')
const sessionsBizless = await vm.runInContext(sessionsScript, guestSandbox({ userToken: JSON.stringify({ value: 'tok' }) }, { data: { biz_code: 3, biz_msg: 'nope' } }))
check('sessions script biz failure', sessionsBizless && sessionsBizless.ok === false && sessionsBizless.reason === 'biz' && sessionsBizless.code === 3)
/* ── 7. 导入选择器（会话 + 工作区，无 primitives 的兜底外壳） ── */
function flatten(node, out) {
  if (node === null || node === undefined || node === false) return out
  if (Array.isArray(node)) { for (const child of node) flatten(child, out); return out }
  if (typeof node === 'object' && typeof node.type !== 'undefined') {
    out.push(node)
    flatten(node.children, out)
  }
  return out
}
function classOf(node) { return node && node.props && typeof node.props.className === 'string' ? node.props.className : '' }
function textOfNode(node) {
  if (typeof node === 'string') return node
  if (!node || typeof node !== 'object') return ''
  const kids = Array.isArray(node.children) ? node.children : []
  return kids.map(textOfNode).join('')
}
function firstWith(nodes, className) { return nodes.find((node) => classOf(node) === className) }

const workspaceList = [{ id: 'ws-a', title: 'A', path: '/a' }, { id: 'ws-b', title: 'B', path: '/b' }]
const sessionList = [{ id: 'chat-1', title: 'First chat', updated_at: 1764500000 }, { id: 'chat-2', title: 'Second chat', updated_at: 1764600000 }]
const basePicker = {
  open: true,
  loading: false,
  sessionsLoading: false,
  sessions: sessionList,
  sessionId: 'chat-2',
  defaultSessionId: 'chat-2',
  menu: '',
  menuRect: null,
  workspaces: workspaceList,
  defaultId: 'ws-b',
  selectedId: 'ws-b',
}
const pickedKinds = []
const chosenSessions = []
const chosenWorkspaces = []
let cancelled = 0
let confirmed = 0
let closedMenus = 0
const handlers = {
  onToggleMenu: (kind) => pickedKinds.push(kind),
  onChooseSession: (id) => chosenSessions.push(id),
  onChooseWorkspace: (id) => chosenWorkspaces.push(id),
  onCloseMenu: () => { closedMenus += 1 },
  onCancel: () => { cancelled += 1 },
  onConfirm: () => { confirmed += 1 },
}

const closedNodes = flatten(I.WorkspacePicker({ picker: basePicker, ...handlers }), [])
check('picker renders a dialog', closedNodes.some((node) => classOf(node) === 'dsw-dialog'))
const head = firstWith(closedNodes, 'dsw-dialog-head')
check('picker title', head !== undefined && textOfNode(head).indexOf('导入 DeepSeek 会话记录') >= 0, textOfNode(head))
const labels = closedNodes.filter((node) => classOf(node) === 'dsw-label').map(textOfNode)
check('picker has session + workspace rows', labels.join('/') === '会话/工作区', labels.join('/'))
const buttons = closedNodes.filter((node) => classOf(node) === 'dsw-ws-button')
check('picker has two dropdowns', buttons.length === 2, String(buttons.length))
check('session button shows the current chat', buttons[0] !== undefined && textOfNode(buttons[0]) === 'Second chat', textOfNode(buttons[0]))
check('workspace button shows the current workspace', buttons[1] !== undefined && textOfNode(buttons[1]) === 'B', textOfNode(buttons[1]))
check('no menu is open by default', !closedNodes.some((node) => classOf(node).indexOf('dsw-menu') === 0))
if (buttons[0]) buttons[0].props.onClick()
if (buttons[1]) buttons[1].props.onClick()
check('both rows toggle their own menu', pickedKinds.join('/') === 'session/workspace', pickedKinds.join('/'))
const fallbackConfirm = firstWith(closedNodes, 'dsw-tool is-primary')
check('picker confirm is enabled', fallbackConfirm !== undefined && fallbackConfirm.props.disabled === false)
if (fallbackConfirm) fallbackConfirm.props.onClick()
check('picker confirm callback', confirmed === 1)
const fallbackCancel = firstWith(closedNodes, 'dsw-tool')
if (fallbackCancel) fallbackCancel.props.onClick()
check('picker cancel callback', cancelled === 1)

const sessionMenuNodes = flatten(I.WorkspacePicker({ picker: { ...basePicker, menu: 'session', menuRect: { left: 10, top: 20, width: 260 } }, ...handlers }), [])
const sessionMenu = firstWith(sessionMenuNodes, 'dsw-menu is-floating')
check('session menu floats above the dialog', sessionMenu !== undefined && sessionMenu.props.style.left === '10px' && sessionMenu.props.style.top === '20px')
const sessionItems = sessionMenuNodes.filter((node) => classOf(node).indexOf('dsw-menu-item') === 0)
check('session menu lists every chat', sessionItems.length === 2, String(sessionItems.length))
const currentSessionItem = sessionItems.filter((node) => node.props['aria-checked'] === true)
check('session menu marks the selected chat', currentSessionItem.length === 1 && textOfNode(currentSessionItem[0]).indexOf('Second chat') >= 0)
check('session menu tags the current chat', sessionMenuNodes.filter((node) => classOf(node) === 'dsw-menu-tag').length === 1)
if (sessionItems[0]) sessionItems[0].props.onClick()
check('session choose callback', chosenSessions[0] === 'chat-1', String(chosenSessions[0]))

const wsMenuNodes = flatten(I.WorkspacePicker({ picker: { ...basePicker, menu: 'workspace' }, ...handlers }), [])
const wsItems = wsMenuNodes.filter((node) => classOf(node).indexOf('dsw-menu-item') === 0)
check('workspace menu lists every workspace', wsItems.length === 2, String(wsItems.length))
check('workspace menu shows paths', wsMenuNodes.some((node) => classOf(node) === 'dsw-menu-path' && textOfNode(node) === '/b'))
if (wsItems[0]) wsItems[0].props.onClick()
check('workspace choose callback', chosenWorkspaces[0] === 'ws-a', String(chosenWorkspaces[0]))

const loadingNodes = flatten(I.WorkspacePicker({ picker: { ...basePicker, loading: true, sessionsLoading: true, sessions: [], selectedId: '', defaultId: '' }, ...handlers }), [])
const loadingButtons = loadingNodes.filter((node) => classOf(node) === 'dsw-ws-button')
check('loading disables both dropdowns', loadingButtons.length === 2 && loadingButtons.every((node) => node.props.disabled === true))
check('loading shows a sessions hint', textOfNode(loadingButtons[0]) === '正在读取会话…', textOfNode(loadingButtons[0]))
const loadingConfirm = firstWith(loadingNodes, 'dsw-tool is-primary')
check('loading disables confirm', loadingConfirm !== undefined && loadingConfirm.props.disabled === true)
check('closed picker renders nothing', I.WorkspacePicker({ picker: { ...basePicker, open: false }, ...handlers }) === null)

/* ── 8. 有 primitives 时走官方 Modal/Button ─────────────── */
const FakeModal = function Modal() { return null }
const FakeButton = function Button() { return null }
const FakeFolder = function FolderIcon() { return null }
const FakeChat = function ChatIcon() { return null }
const FakeChevron = function ChevronIcon() { return null }
const fakePrimitives = { Modal: FakeModal, Button: FakeButton, IconFolderCloseRegular: FakeFolder, IconNewChatOutlineRegular: FakeChat, IconChevronDownOutlineRegular: FakeChevron }
const primitivesExports = factory((specifier) => {
  if (specifier === 'react') return React
  if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return fakePrimitives
  throw new Error('unexpected require: ' + specifier)
})
const modalNodes = flatten(primitivesExports.__internals.WorkspacePicker({ picker: basePicker, ...handlers }), [])
const modalNode = modalNodes.find((node) => node.type === FakeModal)
check('primitives modal is used', modalNode !== undefined && modalNode.props.open === true)
check('modal title matches the official dialog', modalNode !== undefined && modalNode.props.title === '导入 DeepSeek 会话记录')
check('modal has no description', modalNode !== undefined && modalNode.props.description === undefined)
check('modal footer cancels and imports', modalNode !== undefined && Array.isArray(modalNode.props.footer) && modalNode.props.footer.length === 2 && modalNode.props.footer[0].props.variant === 'outline' && modalNode.props.footer[1].props.variant === 'primary')
check('modal body has both rows', modalNodes.filter((node) => classOf(node) === 'dsw-field').length === 2)
check('dialog icons are used', modalNodes.some((node) => node.type === FakeFolder) && modalNodes.some((node) => node.type === FakeChat) && modalNodes.some((node) => node.type === FakeChevron))
console.log(JSON.stringify({ payload: payload ? { id: payload.id, messages: payload.conversation.messages.length } : null }, null, 2))
if (problems.length > 0) {
  console.error('FAIL: ' + problems.join('; '))
  process.exit(1)
}
console.log('IMPORT OK')