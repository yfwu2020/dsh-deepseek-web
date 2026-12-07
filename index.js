/**
 * @yfwu2020/dsh-deepseek-web —— 宿主半。
 *
 * 这个插件主体在客户端：右侧栏注册「DeepSeek 网页版」标签页，用桌面壳批准的
 * Electron <webview> 内嵌 chat.deepseek.com；网页的载入、登录态、Cookie 全在桌面壳
 * 的沙箱 guest 里，宿主不碰。
 *
 * 宿主半只提供一件事：把「标签页当前的聊天会话」映射到它所在的 DSH 工作区。
 * 客户端的一键导入需要 workspaceId 才能调用官方导入路由
 * （POST api/deepseek-chat-import/archive?workspaceId=…），而工作区归属只有宿主侧的
 * workspaceRegistry 知道，所以这里挂一个只读查询路由：
 *
 *   GET /dsh-deepseek-web/api/target?sessionId=<dsh session id>
 *   -> { ok, workspaceId, title, path, count }
 *
 * 给了 sessionId 就找包含该会话的工作区；找不到（或没给）时退回到最近更新的工作区。
 */
export const name = '@yfwu2020/dsh-deepseek-web'

/** 需要 Web 服务器来挂路由；工作区表通过 ctx.get 软取，缺席时路由如实报告。 */
export const inject = ['webServer']

/** 目标工作区查询路径（客户端用相对文档基址的同名路径请求）。 */
const TARGET_ROUTE = '/dsh-deepseek-web/api/target'

/** 取 workspaceRegistry 的列表快照；服务缺席或结构异常时返回空数组。 */
function workspaceRows(ctx) {
  let list = []
  try {
    const registry = ctx.get ? ctx.get('workspaceRegistry') : undefined
    if (registry && typeof registry.list === 'function') list = registry.list() || []
  } catch {
    return []
  }
  const rows = []
  for (const entry of Array.isArray(list) ? list : []) {
    const record = (entry && entry.record) || {}
    const id = entry && entry.id
    if (typeof id !== 'string' || id === '') continue
    rows.push({
      id,
      title: typeof record.title === 'string' ? record.title : '',
      path: typeof record.path === 'string' ? record.path : '',
      sessionIds: Array.isArray(record.sessionIds) ? record.sessionIds : [],
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
    })
  }
  return rows
}

/** 会话所在的工作区，找不到时最近更新的那个。 */
function pickWorkspace(rows, sessionId) {
  if (sessionId) {
    const owner = rows.find((row) => row.sessionIds.includes(sessionId))
    if (owner) return owner
  }
  return rows
    .slice()
    .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))[0]
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

/** HEAD 只回头，不回体（WebServer 不替我们省）。 */
function end(res, status, body, head) {
  if (head) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end()
    return
  }
  json(res, status, body)
}

export function apply(ctx) {
  const handleTarget = (req, res) => {
    const method = (req.method || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' })
      res.end()
      return
    }
    let sessionId = ''
    try {
      const url = new URL(String(req.url || '/'), 'http://localhost')
      sessionId = url.searchParams.get('sessionId') || ''
    } catch {
      sessionId = ''
    }
    const rows = workspaceRows(ctx)
    const chosen = pickWorkspace(rows, sessionId)
    const head = method === 'HEAD'
    if (!chosen) {
      end(res, 200, { ok: false, reason: 'no-workspace', count: 0, workspaces: [] }, head)
      return
    }
    end(res, 200, {
      ok: true,
      // 客户端用 defaultId 预选「当前工作区」，同时把整张表交给它的选择器。
      workspaceId: chosen.id,
      defaultId: chosen.id,
      title: chosen.title,
      path: chosen.path,
      matched: sessionId !== '' && chosen.sessionIds.includes(sessionId),
      count: rows.length,
      workspaces: rows.map((row) => ({ id: row.id, title: row.title, path: row.path })),
    }, head)
  }
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: TARGET_ROUTE, handler: handleTarget }), 'dsh-deepseek-web: target workspace route')
  ctx.logger?.info?.('[dsh-deepseek-web] 目标工作区查询就绪：' + TARGET_ROUTE)
}