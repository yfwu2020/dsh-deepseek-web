/**
 * 宿主半的路由测试：不启动 DSH，只用假 ctx / 假 req / 假 res 跑一遍 apply()，
 * 验证 `/dsh-deepseek-web/api/target` 的准入与返回。
 *
 * 重点是**准入门控**：这条路由挂在 webServer 上，而 webserver 不做鉴权，
 * 所以行为必须与 DSH 官方 `/api` 一致（401 未登录 / 403 不受信任 / undefined 放行）。
 *
 *   node tests/host.mjs
 */
import { createRequire } from 'node:module'

const problems = []
let assertions = 0
function check(label, condition) {
  assertions += 1
  if (!condition) problems.push(label)
}

/** 假响应：记录状态码、头与体。 */
function fakeResponse() {
  return {
    status: 0,
    headers: null,
    body: '',
    writeHead(status, headers) { this.status = status; this.headers = headers || {} },
    end(payload) { if (typeof payload === 'string') this.body = payload },
  }
}

/** 假 ctx：捕获注册出去的路由，并提供 get('connection') 的不同形态。 */
function harness(connection) {
  const captured = []
  const ctx = {
    get(name) {
      if (name === 'connection') return connection
      if (name === 'workspaceRegistry') return undefined
      return undefined
    },
    effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    webServer: {
      register(route) { captured.push(route); return () => {} },
    },
    logger: { info() {} },
  }
  return { ctx, captured }
}

const require = createRequire(import.meta.url)
const host = await import(require.resolve('../index.js'))
const ROUTE = '/dsh-deepseek-web/api/target'

async function callWith(connection, request) {
  const { ctx, captured } = harness(connection)
  host.apply(ctx)
  const route = captured.find((entry) => entry.path === ROUTE)
  if (!route) return null
  const res = fakeResponse()
  route.handler(request || { method: 'GET', url: ROUTE }, res)
  return { res, route }
}

// ① 路由注册
{
  const { ctx, captured } = harness(undefined)
  host.apply(ctx)
  const route = captured.find((entry) => entry.path === ROUTE)
  check('必须注册目标工作区路由', route !== undefined)
  check('路由必须是精确匹配', route && route.kind === 'exact')
  check('路由必须提供 handler', route && typeof route.handler === 'function')
}

// ② connection 服务缺席（老宿主 / 非 Web 装配）→ 保持原行为
{
  const out = await callWith(undefined, { method: 'GET', url: ROUTE })
  check('缺 connection 服务时不能拦请求', out && out.res.status === 200)
  check('放行时必须回 JSON', out && /application\/json/.test(String(out.res.headers['content-type'])))
}

// ③ 准入通过（requestRejection 返回 undefined）→ 正常返回
{
  const connection = { requestRejection: () => undefined }
  const out = await callWith(connection, { method: 'GET', url: ROUTE })
  check('准入通过时必须照常响应', out && out.res.status === 200)
}

// ④ 未登录 → 401，且不能泄露任何工作区数据
{
  const connection = { requestRejection: () => 401 }
  const out = await callWith(connection, { method: 'GET', url: ROUTE })
  check('未登录必须 401', out && out.res.status === 401)
  const body = out ? JSON.parse(out.res.body || '{}') : {}
  check('401 必须回 unauthenticated', body.reason === 'unauthenticated')
  check('401 不能带 workspaces 列表', body.workspaces === undefined && body.workspaceId === undefined)
}

// ⑤ Host/Origin 不受信任 → 403
{
  const connection = { requestRejection: () => 403 }
  const out = await callWith(connection, { method: 'GET', url: ROUTE })
  check('不受信任的来源必须 403', out && out.res.status === 403)
  const body = out ? JSON.parse(out.res.body || '{}') : {}
  check('403 必须回 untrusted-origin', body.reason === 'untrusted-origin')
}

// ⑥ 门自己抛错 → 失败关闭（403），不能放行
{
  const connection = { requestRejection() { throw new Error('boom') } }
  const out = await callWith(connection, { method: 'GET', url: ROUTE })
  check('准入抛错时必须失败关闭（403）', out && out.res.status === 403)
}

// ⑦ 准入先于方法判定：未准入的 POST 不该拿到 405
{
  const connection = { requestRejection: () => 401 }
  const out = await callWith(connection, { method: 'POST', url: ROUTE })
  check('未准入的请求不该先回 405', out && out.res.status === 401)
}

// ⑧ 已准入的 POST → 405（原来的语义保持不变）
{
  const connection = { requestRejection: () => undefined }
  const out = await callWith(connection, { method: 'POST', url: ROUTE })
  check('已准入的非 GET/HEAD 必须 405', out && out.res.status === 405)
  check('405 必须回 Allow 头', out && out.res.headers.allow === 'GET, HEAD')
}

// ⑨ HEAD：只回头不回体
{
  const connection = { requestRejection: () => undefined }
  const out = await callWith(connection, { method: 'HEAD', url: ROUTE })
  check('HEAD 必须 200', out && out.res.status === 200)
  check('HEAD 不能回体', out && out.res.body === '')
}

if (problems.length > 0) {
  console.error('FAIL')
  for (const problem of problems) console.error('  · ' + problem)
  process.exit(1)
}
console.log('PASS · host（' + assertions + ' 条断言）')
