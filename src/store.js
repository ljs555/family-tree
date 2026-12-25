// 本地数据层：族谱数据 + 账号权限体系
// 使用 localStorage 持久化，刷新不丢。
//
// 结构：
//   family.tree   -> FamilyData   单份族谱数据（含人物的 isAdmin 标记）
//   family.users  -> Account[]    固定账号列表（账号 -> 绑定族谱成员）
//
// 权限模型（本地版，云端时替换为后端校验即可）：
//   - 每个账号可绑定一个族谱成员（personId）
//   - 管理员（isAdmin 标记的成员）拥有编辑全树 + 指定/取消管理员的权限
//   - 普通账号（绑定成员，非管理员）只能只读查看
//   - 账号绑定的成员是其"本人"，仅标识身份，不额外区分编辑范围

import { sampleData } from './sampleData.js'

const TREE_KEY = 'family.tree'
const USERS_KEY = 'family.users'

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch (e) {
    return fallback
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value))
}

// ---------- 族谱数据（单份） ----------

export function getTree() {
  return read(TREE_KEY, null)
}

export function saveTree(data) {
  write(TREE_KEY, data)
}

// 首次加载：无数据时用示例数据起步（也可传空树）
export function ensureTree({ seed = true } = {}) {
  const existing = getTree()
  if (existing) return existing
  const empty = { rootId: null, persons: [], marriages: [] }
  const initial = seed ? sampleData : empty
  saveTree(initial)
  return initial
}

// ---------- 账号体系 ----------

// 固定账号列表：账号、密码、角色（不绑定成员，只区分权限）
// 账号配置以代码为准，不持久化（"记住密码"另存于 family.remember）
const DEFAULT_ACCOUNTS = [
  { account: 'admin', password: '123456', role: 'admin', label: '管理员' },
  { account: 'member', password: '123456', role: 'viewer', label: '只读成员' },
]

export function getAccounts() {
  return DEFAULT_ACCOUNTS
}

export function saveAccounts(accs) {
  // 本地版账号固定，此函数仅保留接口占位（云端时用于持久化）
}

// 校验账号密码，成功返回账号对象，失败返回 null
export function verifyAccount(account, password) {
  const accs = getAccounts()
  return (
    accs.find((a) => a.account === account && a.password === password) || null
  )
}

// 判断某人是否为管理员（保留：读取族谱数据中该成员的 isAdmin 标记）
export function isAdminOf(data, personId) {
  if (!personId) return false
  const p = (data?.persons || []).find((x) => x.id === personId)
  return !!(p && p.isAdmin)
}

// 获取当前账号对应的权限角色：直接由账号 role 字段决定
// 返回 'admin' | 'viewer'
export function getRole(data, account) {
  if (!account) return 'viewer'
  return account.role === 'admin' ? 'admin' : 'viewer'
}
// test
