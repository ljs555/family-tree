// 本地数据层：族谱数据持久化到浏览器 localStorage（纯静态方案 A）
// 不依赖任何后端，适合部署到 GitHub Pages 等纯静态托管。
// 数据存在每个访问者自己的浏览器里，换设备/清缓存不会共享。
//
// 接口与之前的云端版本保持一致（loadTree / saveTree），
// 上层 App.jsx 无需改动即可切换。

const LOCAL_KEY = 'family.tree'

function readLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY)
    return raw ? JSON.parse(raw) : null
  } catch (e) {
    return null
  }
}

function writeLocal(data) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(data))
  } catch (e) {
    // ignore
  }
}

// 启动时加载族谱：本地有数据则用，否则返回 seed（由上层决定示例数据）
export async function loadTree({ seed = null } = {}) {
  const local = readLocal()
  if (local) return local
  if (seed) {
    writeLocal(seed)
    return seed
  }
  return { rootId: null, persons: [], marriages: [] }
}

// 保存族谱到本地
export async function saveTree(treeData) {
  writeLocal(treeData)
  return { ok: true }
}
