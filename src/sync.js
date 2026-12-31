// 跨设备同步：Supabase（Postgres + 账号登录）
// 使用方式：
//   1. 在 Supabase 建一个项目，按设置中心里的 SQL 建好 family_tree 表与行级权限；
//   2. 电脑端填「项目 URL / anon key / 邮箱 / 密码」，点「登录并开启同步」；
//   3. 手机端填同样的四样内容（或同账号再登录一次），即可看到同一份族谱。
// 安全：数据行按 auth.uid() 隔离，只有本账号能读写，别人拿到 URL 也读不到内容。
// 冲突策略：按 updatedAt 取最新（后写的覆盖先写的）。

const CFG_KEY = 'family.sync'          // { url, anonKey, email, accessToken, refreshToken, expiresAt, userId }
const AT_KEY = 'family.trees.at'       // 本地数据最后修改时间
const TABLE = 'family_tree'

export function loadSyncConfig() {
  try {
    const raw = localStorage.getItem(CFG_KEY)
    return raw ? JSON.parse(raw) : null
  } catch (e) {
    return null
  }
}

export function saveSyncConfig(cfg) {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(cfg))
  } catch (e) {}
}

export function clearSyncConfig() {
  try {
    localStorage.removeItem(CFG_KEY)
  } catch (e) {}
}

export function getLocalUpdatedAt() {
  const v = Number(localStorage.getItem(AT_KEY))
  return Number.isFinite(v) ? v : 0
}

export function setLocalUpdatedAt(ts) {
  try {
    localStorage.setItem(AT_KEY, String(ts))
  } catch (e) {}
}

// 把多页族谱模型打包成云端存储的结构
// extra 里带上站名与字辈：这两项也跟着账号走，电脑和手机看到同一份
export function packModel(model, updatedAt, extra = {}) {
  return {
    version: 1,
    updatedAt: updatedAt || Date.now(),
    activeTreeId: model.activeTreeId,
    trees: model.trees,
    siteName: typeof extra.siteName === 'string' ? extra.siteName : undefined,
    zibei: typeof extra.zibei === 'string' ? extra.zibei : undefined,
  }
}

// 解析云端数据，返回 { model, updatedAt }；结构不对返回 null
export function unpackModel(payload) {
  if (!payload || !Array.isArray(payload.trees)) return null
  const trees = payload.trees
  const activeTreeId = trees.some((t) => t.id === payload.activeTreeId)
    ? payload.activeTreeId
    : trees[0]?.id || null
  return {
    model: { trees, activeTreeId },
    updatedAt: Number(payload.updatedAt) || 0,
    // 站名 / 字辈：老数据里没有这两个字段，返回 null 表示"云端没存过"
    siteName: typeof payload.siteName === 'string' ? payload.siteName : null,
    zibei: typeof payload.zibei === 'string' ? payload.zibei : null,
  }
}

// 登录 / 注册（Supabase Auth 的 REST 接口，不需要引入 SDK）
// mode: 'signin' 登录，'signup' 注册
export async function signIn({ url, anonKey, email, password, mode = 'signin' }) {
  const base = String(url || '').replace(/\/+$/, '')
  if (!/^https?:\/\//.test(base)) throw new Error('项目 URL 格式不对，应形如 https://xxxx.supabase.co')
  const endpoint =
    mode === 'signup'
      ? `${base}/auth/v1/signup`
      : `${base}/auth/v1/token?grant_type=password`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const raw = String(body.error_description || body.msg || body.message || '')
    // 把 Supabase 的英文错误翻译成能直接照做的中文提示
    if (/invalid login credentials/i.test(raw) || body.error === 'invalid_grant') {
      throw new Error(
        '邮箱或密码不对。若还没注册过，请先点「首次使用：注册账号」；若忘了密码，可到 Supabase → Authentication → Users 里点该用户重置'
      )
    }
    if (/email not confirmed/i.test(raw)) {
      throw new Error(
        '账号还没确认：到 Supabase → Authentication → Users → 找到该邮箱 → ⋯ → Confirm email，然后再登录'
      )
    }
    if (/user already registered/i.test(raw)) {
      throw new Error('这个邮箱已注册过，直接点「登录并开启同步」即可')
    }
    if (/signups not allowed|signup.*disabled/i.test(raw)) {
      throw new Error('项目关闭了注册：请在 Supabase → Authentication → Users 里手动 Add user 创建账号')
    }
    if (/password.*(short|least|characters)/i.test(raw)) {
      throw new Error('密码太短：至少 6 位（建议 8 位以上）')
    }
    throw new Error(raw || `登录失败（HTTP ${res.status}）`)
  }
  // 注册后若项目要求邮箱确认，这里拿不到 access_token
  if (!body.access_token) {
    throw new Error('注册成功，请到邮箱点击确认链接，然后回来点「登录同步」')
  }
  return {
    url: base,
    anonKey,
    email,
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + (body.expires_in || 3600) * 1000,
    userId: body.user?.id || null,
  }
}

// 令牌快过期时自动刷新，返回可用的配置
export async function ensureToken(cfg) {
  if (!cfg?.accessToken) throw new Error('尚未登录同步账号')
  if (Date.now() < (cfg.expiresAt || 0) - 60000) return cfg
  const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: cfg.refreshToken }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.access_token) {
    throw new Error('同步登录已过期，请到设置中心重新登录')
  }
  const next = {
    ...cfg,
    accessToken: body.access_token,
    refreshToken: body.refresh_token || cfg.refreshToken,
    expiresAt: Date.now() + (body.expires_in || 3600) * 1000,
  }
  saveSyncConfig(next)
  return next
}

function headers(cfg) {
  return {
    apikey: cfg.anonKey,
    Authorization: `Bearer ${cfg.accessToken}`,
    'Content-Type': 'application/json',
  }
}

// 上传：按 user_id 覆盖写一行（upsert）
export async function pushRemote(cfg, payload) {
  const c = await ensureToken(cfg)
  const res = await fetch(`${c.url}/rest/v1/${TABLE}`, {
    method: 'POST',
    headers: { ...headers(c), Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([
      { user_id: c.userId, data: payload, updated_at: new Date(payload.updatedAt).toISOString() },
    ]),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`上传失败（HTTP ${res.status}）${text ? '：' + text.slice(0, 80) : ''}`)
  }
}

// 轻量探测：只取 updated_at 这一个字段（几十字节），用来判断云端有没有更新。
// 定时轮询先走这里，避免每次都把整份族谱下载下来（100 人同时浏览时会放大成大量流量）
export async function pullRemoteMeta(cfg) {
  const c = await ensureToken(cfg)
  const res = await fetch(`${c.url}/rest/v1/${TABLE}?select=updated_at&limit=1`, {
    headers: headers(c),
    cache: 'no-store',
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`读取云端失败（HTTP ${res.status}）${text ? '：' + text.slice(0, 120) : ''}`)
  }
  const rows = await res.json()
  if (!Array.isArray(rows) || !rows.length || !rows[0].updated_at) return 0
  return new Date(rows[0].updated_at).getTime() || 0
}

// 读取：只可能拿到自己那一行（由行级权限保证）
export async function pullRemote(cfg) {
  const c = await ensureToken(cfg)
  const res = await fetch(`${c.url}/rest/v1/${TABLE}?select=data,updated_at&limit=1`, {
    headers: headers(c),
    cache: 'no-store',
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`读取云端失败（HTTP ${res.status}）${text ? '：' + text.slice(0, 120) : ''}`)
  }
  const rows = await res.json()
  if (!Array.isArray(rows) || !rows.length) return null
  return rows[0].data
}

// 给设置中心展示的建表 SQL
export const SETUP_SQL = `create table if not exists public.family_tree (
  user_id uuid primary key default auth.uid(),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.family_tree enable row level security;

create policy "own row select" on public.family_tree
  for select using (auth.uid() = user_id);

create policy "own row insert" on public.family_tree
  for insert with check (auth.uid() = user_id);

create policy "own row update" on public.family_tree
  for update using (auth.uid() = user_id);`
