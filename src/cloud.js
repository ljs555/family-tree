// 本地数据层：族谱数据持久化到浏览器 localStorage（纯静态方案 A）
// 不依赖任何后端，适合部署到 GitHub Pages 等纯静态托管。
// 数据存在每个访问者自己的浏览器里，换设备/清缓存不会共享。
//
// 数据模型（多页族谱）：
//   {
//     trees: [ { id, title, rootId, persons: [], marriages: [] }, ... ],
//     activeTreeId: 'xxx'
//   }
// 每个 tree 是一份独立的族谱树（一"页"），可切换、可新增。

const LOCAL_KEY = 'family.trees'
const LEGACY_KEY = 'family.tree' // 旧的单份族谱 key，迁移用
const PREV_KEY = 'family.trees.prev' // 上一次的数据快照，供“撤销上次修改”使用

function readLocal() {
  try {
    // 优先读新 key，其次读旧 key（旧数据迁移）
    let raw = localStorage.getItem(LOCAL_KEY)
    if (raw == null) {
      raw = localStorage.getItem(LEGACY_KEY)
    }
    return raw ? JSON.parse(raw) : null
  } catch (e) {
    return null
  }
}

// 写入本地；每次写入前把旧数据存到 PREV_KEY，误删/误改可以撤销一次
function writeLocal(data, { keepPrev = false } = {}) {
  try {
    const next = JSON.stringify(data)
    if (!keepPrev) {
      const current = localStorage.getItem(LOCAL_KEY)
      if (current && current !== next) localStorage.setItem(PREV_KEY, current)
    }
    localStorage.setItem(LOCAL_KEY, next)
  } catch (e) {
    // ignore
  }
}

// 读取上一次的数据快照（没有则返回 null）
export function loadPrev() {
  try {
    const raw = localStorage.getItem(PREV_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && Array.isArray(parsed.trees) ? parsed : null
  } catch (e) {
    return null
  }
}

// 空族谱（单页）工厂
export function emptyTree() {
  return { id: genTreeId(), title: '族谱', rootId: null, persons: [], marriages: [] }
}

function genTreeId() {
  return 't' + Math.random().toString(36).slice(2, 10)
}

// 把旧的单份族谱数据迁移为多份模型
function migrateLegacy(raw) {
  // 旧格式：{ rootId, persons, marriages } 直接是单份树
  if (raw && !Array.isArray(raw.trees) && Array.isArray(raw.persons)) {
    const tree = {
      id: genTreeId(),
      title: '族谱',
      rootId: raw.rootId || null,
      persons: raw.persons || [],
      marriages: raw.marriages || [],
    }
    return { trees: [tree], activeTreeId: tree.id }
  }
  return raw
}

// 启动时加载：返回多份族谱模型。本地有数据则用，否则 seed（示例数据）
export async function loadTree({ seed = null } = {}) {
  let raw = readLocal()
  raw = migrateLegacy(raw)

  if (raw && Array.isArray(raw.trees) && raw.trees.length > 0) {
    // 确保 activeTreeId 有效
    if (!raw.trees.some((t) => t.id === raw.activeTreeId)) {
      raw.activeTreeId = raw.trees[0].id
    }
    return raw
  }

  // 已有数据、但用户把族谱全部删除了（trees 是空数组）：
  // 保持空状态返回，不能再用 seed 重新灌入示例数据，否则删掉的族谱会“复活”
  if (raw && Array.isArray(raw.trees)) {
    return { trees: [], activeTreeId: null }
  }

  // 完全没有本地数据：用 seed 起步（seed 是单份树，包一层）
  if (seed) {
    const tree = {
      id: genTreeId(),
      title: '族谱',
      rootId: seed.rootId || null,
      persons: seed.persons || [],
      marriages: seed.marriages || [],
    }
    const model = { trees: [tree], activeTreeId: tree.id }
    writeLocal(model)
    return model
  }

  return { trees: [], activeTreeId: null }
}

// 保存多份族谱模型到本地
export async function saveTree(model, options = {}) {
  writeLocal(model, options)
  return { ok: true }
}
