// 只读分享：把某一页族谱的快照发布到 Supabase，家人打开链接即可查看，无需账号。
// 安全设计：
//   1. 分享表不对匿名用户开放（RLS 只允许本人管理），匿名访问只能通过 get_shared_tree 函数按 token 取；
//   2. 链接里虽然带着 anon key，但它只能调用这一个函数，拿不到别人的数据；
//   3. 快照在发布前脱敏：去掉「事迹」和「出生」信息，只留姓名、性别、世代、字辈、卒年、父母。

export const SHARE_SETUP_SQL = `-- 只读分享：分享表 + 按 token 取数据的函数
create table if not exists public.family_share (
  token text primary key,
  owner uuid not null default auth.uid(),
  title text,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.family_share enable row level security;

-- 只有本人能增删改查自己的分享（匿名用户完全不开放这张表）
drop policy if exists "owner manage share" on public.family_share;
create policy "owner manage share" on public.family_share
  for all using (auth.uid() = owner) with check (auth.uid() = owner);

-- 匿名读取只能走这个函数，且必须提供准确的 token
create or replace function public.get_shared_tree(p_token text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'title', title,
    'data', data,
    'updatedAt', updated_at
  )
  from public.family_share
  where token = p_token
$$;

grant execute on function public.get_shared_tree(text) to anon, authenticated;

-- 表级权限：建表的人（postgres）与你登录后的身份（authenticated）不是同一个角色，
-- 不给下面这几句授权，发布时就会报 403 / permission denied
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.family_share to authenticated;
grant select, insert, update, delete on public.family_share to service_role;`

// 生成分享 token：16 位随机串，足够难猜
export function genShareToken() {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += chars[bytes[i] % chars.length]
  return out
}

// 拼出分享链接：带上项目 URL 与 anon key（两者本就是公开信息，数据靠 RPC + token 保护）
export function buildShareLink(token, url, anonKey) {
  const base = `${window.location.origin}${window.location.pathname}`
  const q = new URLSearchParams({ share: token, u: url, k: anonKey })
  return `${base}?${q.toString()}`
}

// 脱敏：隐去事迹与出生日期，其余保留（卒年常用于族谱，保留）
export function desensitizeTree(tree) {
  return {
    rootId: tree.rootId || null,
    persons: (tree.persons || []).map((p) => ({
      id: p.id,
      name: p.name,
      gender: p.gender,
      generation: p.generation,
      zi: p.zi || '',
      death: p.death || '',
      fatherId: p.fatherId || '',
      motherId: p.motherId || '',
    })),
    marriages: (tree.marriages || []).map((m) => ({
      id: m.id,
      husbandId: m.husbandId,
      wifeId: m.wifeId,
      children: m.children || [],
    })),
  }
}

function restHeaders(cfg, extra = {}) {
  return {
    apikey: cfg.anonKey,
    Authorization: `Bearer ${cfg.accessToken}`,
    'Content-Type': 'application/json',
    ...extra,
  }
}

// 发布 / 更新分享快照（同一个 token 覆盖更新）
export async function publishShare(cfg, token, payload) {
  const res = await fetch(`${cfg.url}/rest/v1/family_share`, {
    method: 'POST',
    headers: restHeaders(cfg, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([
      {
        token,
        title: payload.title || '族谱',
        data: payload,
        updated_at: new Date().toISOString(),
      },
    ]),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    if (res.status === 403 || /42501|permission denied/i.test(text)) {
      throw new Error('缺少表权限：请在 Supabase SQL Editor 执行面板里那段 SQL 的 grant 语句（grant ... to authenticated）后重试')
    }
    throw new Error(`发布失败（HTTP ${res.status}）${text ? '：' + text.slice(0, 120) : ''}`)
  }
}

// 撤销分享：删掉这行数据，链接随即失效
export async function revokeShare(cfg, token) {
  const res = await fetch(`${cfg.url}/rest/v1/family_share?token=eq.${encodeURIComponent(token)}`, {
    method: 'DELETE',
    headers: restHeaders(cfg),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    if (res.status === 403 || /42501|permission denied/i.test(text)) {
      throw new Error('缺少表权限：请执行面板 SQL 里的 grant 语句后重试')
    }
    throw new Error(`撤销失败（HTTP ${res.status}）`)
  }
}

// 匿名读取分享（只带 anon key，不带登录令牌）
export async function fetchShared(url, anonKey, token) {
  const res = await fetch(`${url}/rest/v1/rpc/get_shared_tree`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`读取失败（HTTP ${res.status}）${text ? '：' + text.slice(0, 120) : ''}`)
  }
  const data = await res.json().catch(() => null)
  if (!data || !data.data) throw new Error('这个分享链接已失效')
  return data
}
