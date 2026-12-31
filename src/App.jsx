import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import FamilyTree from './FamilyTree'
import PersonDetail from './PersonDetail'
import PersonForm from './PersonForm'
import ParticleIntro from './ParticleIntro'
import MemberList from './MemberList'
import { sampleData } from './sampleData'
import { loadTree, saveTree, loadPrev } from './cloud'
import { encryptBackup, decryptBackup, isEncryptedBackup } from './backupCrypto'
import {
  genShareToken,
  buildShareLink,
  desensitizeTree,
  publishShare,
  revokeShare,
  fetchShared,
  SHARE_SETUP_SQL,
} from './share'
import SyncPanel from './SyncPanel'
import {
  loadSyncConfig,
  saveSyncConfig,
  clearSyncConfig,
  getLocalUpdatedAt,
  setLocalUpdatedAt,
  packModel,
  unpackModel,
  signIn,
  pushRemote,
  pullRemote,
  pullRemoteMeta,
} from './sync'

// 生成短 id
const genId = () => 'p' + Math.random().toString(36).slice(2, 8)

// 只读分享：URL 带上 ?share=token&u=项目地址&k=anon key 时进入"只看不改"的分享页
const SHARE_PARAMS = (() => {
  try {
    const q = new URLSearchParams(window.location.search)
    const token = q.get('share')
    if (!token) return null
    return { token, url: q.get('u') || '', key: q.get('k') || '' }
  } catch (e) {
    return null
  }
})()

// 把某个子女挂到父母所在的婚姻下（找不到匹配的婚姻则新建一条）
// 新增人物、编辑人物时共用，保证树上的父子连线与表单里选的父亲/母亲一致
function attachChildToParents(marriages, childId, fatherId, motherId) {
  if (!fatherId && !motherId) return
  const marriage = marriages.find(
    (m) => (fatherId && m.husbandId === fatherId) || (motherId && m.wifeId === motherId)
  )
  if (marriage) {
    // 并入已有婚姻：缺哪一方就补哪一方
    marriage.husbandId = marriage.husbandId || fatherId || null
    marriage.wifeId = marriage.wifeId || motherId || null
    if (!marriage.children.includes(childId)) {
      marriage.children.push(childId)
    }
  } else {
    // 没有对应婚姻：新建一条
    marriages.push({
      id: 'm' + genId(),
      husbandId: fatherId || null,
      wifeId: motherId || null,
      children: [childId],
    })
  }
}

// 固定账号列表：账号、密码、角色（本地版直接内联，避免依赖被锁的 store 配置）
const ACCOUNTS = [
  { account: 'admin', password: '123456', role: 'admin', label: '管理员' },
  { account: 'lushi', password: '123456', role: 'viewer', label: '只读成员' },
]

// 站名（登录页大标题）：可以在登录页直接改写，改完立即存本地，下次打开还是自定义的名字
const SITE_NAME_KEY = 'family.siteName'
const DEFAULT_SITE_NAME = '家族族谱'
const SITE_NAME_HINT = '请输入你的族谱名称'
const SITE_NAME_MAX = 12

// 第一次打开时是空的，让输入框显示「请输入你的族谱名称」的提示；填过之后就一直用存下来的名字
function loadSiteName() {
  try {
    return localStorage.getItem(SITE_NAME_KEY) || ''
  } catch (e) {
    return ''
  }
}

function verifyAccount(account, password) {
  return ACCOUNTS.find((a) => a.account === account && a.password === password) || null
}

function getRole(account) {
  if (!account) return 'viewer'
  return account.role === 'admin' ? 'admin' : 'viewer'
}

// 左侧导航项：key 对应右侧显示的内容
const NAV_ITEMS = [
  { key: 'overview', label: '族谱总览' },
  { key: 'members', label: '家族成员' },
  { key: 'trees', label: '族谱管理' },
  { key: 'settings', label: '设置中心' },
  { key: 'help', label: '帮助中心' },
]

// 导航图标路径（统一 24×24 线性图标，颜色跟随文字）
const NAV_ICONS = {
  overview: 'M3 10.5 12 3l9 7.5M5.5 9.5V21h13V9.5',
  members:
    'M8 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 21c0-3.6 2.5-6 5.5-6s5.5 2.4 5.5 6M16 4.6a3.2 3.2 0 0 1 0 6.4M17.5 15c2.3.4 4 2.6 4 6',
  trees:
    'M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2.5h7A1.5 1.5 0 0 1 19 9v9.5A1.5 1.5 0 0 1 17.5 20h-13A1.5 1.5 0 0 1 3 18.5Z',
  settings:
    'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.1a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.6 9.2a2.5 2.5 0 1 1 3.9 2.6c-.7.5-1.5 1-1.5 2M12 17.2h.01',
}

function NavIcon({ name }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={NAV_ICONS[name]} />
    </svg>
  )
}

// 登录页品牌图标：一棵抽象的树（与侧栏品牌图标同一风格）
function LogoSvg() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="26"
      height="26"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 5.5 10.5 12.5h11L16 5.5Z" />
      <path d="M16 11.5 8.5 20h15L16 11.5Z" />
      <path d="M16 20v6.5" />
    </svg>
  )
}

export default function App() {
  const [authed, setAuthed] = useState(() => {
    return sessionStorage.getItem('family.auth') === '1'
  })
  const [currentAccount, setCurrentAccount] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('family.account') || 'null')
    } catch (e) {
      return null
    }
  })
  const [data, setData] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [editingPerson, setEditingPerson] = useState(null)
  const [showAddForm, setShowAddForm] = useState(false)
  // 添加子女时的预设（父/母 id + 世代），null 表示普通新增
  const [addChildPreset, setAddChildPreset] = useState(null)
  const [search, setSearch] = useState('')
  // 记住账号密码：从 localStorage 读取已记住的凭据
  const [loginAccount, setLoginAccount] = useState(() => {
    try { return JSON.parse(localStorage.getItem('family.remember') || 'null')?.account || '' } catch (e) { return '' }
  })
  const [loginPassword, setLoginPassword] = useState(() => {
    try { return JSON.parse(localStorage.getItem('family.remember') || 'null')?.password || '' } catch (e) { return '' }
  })
  const [remember, setRemember] = useState(() => {
    return !!localStorage.getItem('family.remember')
  })
  const [loginError, setLoginError] = useState('')
  // 登录失败次数：作为错误提示的 key，保证每次失败都能重新播一遍抖动动画
  const [loginFail, setLoginFail] = useState(0)
  // 站名：登录页标题位置就是个输入框，随时可以改，改完立刻存本地
  const [siteName, setSiteName] = useState(loadSiteName)
  const handleSiteNameInput = (value) => {
    const next = value.slice(0, SITE_NAME_MAX)
    setSiteName(next)
    try {
      localStorage.setItem(SITE_NAME_KEY, next)
    } catch (e) {
      // 隐私模式等写不进本地存储时忽略，本次页面内依然生效
    }
  }
  // 清空后不做处理：保持空白，让「请输入你的族谱名称」的提示重新出现
  const handleSiteNameBlur = () => {
    if (siteName !== siteName.trim()) handleSiteNameInput(siteName.trim())
  }
  const [showIntro, setShowIntro] = useState(false)
  // 待删除的人物 id（用于自定义确认弹窗）
  const [pendingDelete, setPendingDelete] = useState(null)
  // 待删除的族谱树 id（用于确认弹窗）
  const [pendingDeleteTree, setPendingDeleteTree] = useState(null)
  // 横屏模式：把族谱画布旋转 90° 铺满屏幕（纯 CSS，手机都能用）
  const [landscape, setLandscape] = useState(false)
  // 左侧导航当前项：overview 画布 / members 列表 / trees 族谱管理 / settings 设置 / help 帮助
  const [nav, setNav] = useState('overview')
  // 设置中心里「导入备份」用的隐藏文件选择框
  const settingsBackupRef = useRef(null)
  // 族谱画布对外暴露的方法（搜索定位用：focusPerson）
  const treeApiRef = useRef(null)
  // 字辈：侧栏竖排输入框里记录整族字辈用字，改完立刻存本地
  const [zibei, setZibei] = useState(() => {
    try {
      return localStorage.getItem('family.zibei') || ''
    } catch (e) {
      return ''
    }
  })
  // 字辈框最多两列：按当前框的高度算出"一列能排几个字"，×2 就是上限
  const zibeiCapacity = (el) => {
    if (!el) return 24
    const cs = getComputedStyle(el)
    const size = (parseFloat(cs.fontSize) || 15) + (parseFloat(cs.letterSpacing) || 0)
    const perColumn = Math.max(1, Math.floor((el.clientHeight - 16) / size))
    return Math.min(40, perColumn * 2)
  }

  const handleZibeiInput = (value, el) => {
    // 去掉换行和空格，并限制在两列以内（第三列开始不接收）
    const next = value.replace(/[\s\u3000]+/g, '').slice(0, zibeiCapacity(el))
    setZibei(next)
    try {
      localStorage.setItem('family.zibei', next)
    } catch (e) {
      // 隐私模式写不进本地存储时忽略
    }
  }
  // 字辈输入框元素：用来量"两列能放多少字"
  const zibeiElRef = useRef(null)
  // 竖排的文字默认贴着右边，框变宽后要靠右侧内边距把它推回中间
  const centerZibeiText = (el, value) => {
    if (!el) return
    const cs = getComputedStyle(el)
    const step = (parseFloat(cs.fontSize) || 15) + (parseFloat(cs.letterSpacing) || 0)
    const perColumn = Math.max(1, Math.floor((el.clientHeight - 16) / step))
    // 当前内容占几列（最多两列），按列宽把多余空间平均分到左右两侧
    const cols = Math.min(2, Math.max(1, Math.ceil((value || '').length / perColumn) || 1))
    const boxW = el.getBoundingClientRect().width - 2 /* 左右各 1px 边框 */
    const pad = Math.max(0, Math.round((boxW - cols * step) / 2))
    el.style.paddingRight = pad + 'px'
    el.style.paddingLeft = pad + 'px'
  }
  useEffect(() => {
    const el = zibeiElRef.current
    if (!el) return
    if (zibei.length > zibeiCapacity(el)) handleZibeiInput(zibei, el)
    centerZibeiText(el, zibei)
  }, [zibei])
  useEffect(() => {
    // 屏幕旋转 / 窗口缩放后重新居中（框宽变了）
    const onResize = () => centerZibeiText(zibeiElRef.current, profileRef.current.zibei)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // 站名 / 字辈的最新值（上传云端时从 ref 取，避免防抖回调里拿到旧闭包）
  const profileRef = useRef({ siteName, zibei })
  profileRef.current = { siteName, zibei }

  // 来自云端的站名 / 字辈改动要不要回推：置 true 后由上传 effect 消费一次
  const skipProfilePushRef = useRef(false)

  // 把云端带回来的站名 / 字辈应用到本机（同时写 localStorage）
  const applyRemoteProfile = (remote) => {
    if (!remote) return
    if (
      (typeof remote.siteName === 'string' && remote.siteName !== profileRef.current.siteName) ||
      (typeof remote.zibei === 'string' && remote.zibei !== profileRef.current.zibei)
    ) {
      skipProfilePushRef.current = true // 这波改动是从云端来的，别再推回去
    }
    if (typeof remote.siteName === 'string' && remote.siteName !== profileRef.current.siteName) {
      handleSiteNameInput(remote.siteName)
    }
    if (typeof remote.zibei === 'string' && remote.zibei !== profileRef.current.zibei) {
      // 先原样落地（此时画布里的字辈框可能还没挂载），再由 [zibei] 的 effect 按两列容量裁一次
      const next = remote.zibei.slice(0, 40)
      setZibei(next)
      try {
        localStorage.setItem('family.zibei', next)
      } catch (e) {}
    }
  }
  // 正在重命名的族谱页签 id 与输入框内容
  const [renamingTreeId, setRenamingTreeId] = useState(null)
  const [renameValue, setRenameValue] = useState('')

  // 跨设备同步：配置（token + gistId）、提示文案、进行中状态
  const [syncCfg, setSyncCfg] = useState(() => loadSyncConfig())
  const [syncMsg, setSyncMsg] = useState('')
  const [syncBusy, setSyncBusy] = useState(false)
  // 拉取云端数据后不要再把它当作"用户修改"上传回去
  const skipPushRef = useRef(false)
  const pushTimerRef = useRef(null)

  // 启动时加载族谱数据（多份族谱模型 { trees, activeTreeId }）
  const [loading, setLoading] = useState(true)
  // 撤销：skipPrevRef 标记“这次保存不要覆盖快照”；canUndo 控制按钮是否可点
  const skipPrevRef = useRef(false)
  const [canUndo, setCanUndo] = useState(false)

  // ===== 只读分享 =====
  // shared：分享页的数据（不需要登录）；shareToken：管理员本机记住的分享 token
  const [shared, setShared] = useState(SHARE_PARAMS ? { loading: true } : null)
  const [shareSelectedId, setShareSelectedId] = useState(null)
  const [shareLandscape, setShareLandscape] = useState(false)
  const [shareToken, setShareToken] = useState(() => {
    try {
      return localStorage.getItem('family.share.token') || ''
    } catch (e) {
      return ''
    }
  })
  const [shareBusy, setShareBusy] = useState(false)
  const [shareMsg, setShareMsg] = useState('')
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      let model = await loadTree({ seed: sampleData })
      // 已开启同步：如果云端比本地新，就用云端的
      const cfg = loadSyncConfig()
      if (cfg?.accessToken) {
        try {
          const payload = await pullRemote(cfg)
          const remote = unpackModel(payload)
          if (remote && remote.updatedAt > getLocalUpdatedAt()) {
            skipPushRef.current = true
            model = remote.model
            setLocalUpdatedAt(remote.updatedAt)
            applyRemoteProfile(remote)
            setSyncMsg('已从云端同步最新族谱')
          }
        } catch (e) {
          setSyncMsg(`云端同步失败：${e.message}`)
        }
      }
      if (!cancelled) {
        setData(model)
        setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // 分享查看模式：不带账号也能看，按 token 拉取脱敏快照
  useEffect(() => {
    if (!SHARE_PARAMS) return
    let cancelled = false
    ;(async () => {
      try {
        const payload = await fetchShared(SHARE_PARAMS.url, SHARE_PARAMS.key, SHARE_PARAMS.token)
        if (!cancelled) setShared({ loading: false, title: payload.title || '族谱', data: payload.data })
      } catch (e) {
        if (!cancelled) setShared({ loading: false, error: e.message })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // 数据变化时持久化（降级本地缓存，不阻塞 UI）
  useEffect(() => {
    if (data && !loading) {
      // 只读账号不写本地、也不上传云端：即使界面出现漏网入口，也不可能改动数据
      if (!canEdit) return
      // 撤销动作本身不再写快照，否则会把“撤销前的状态”冲掉
      saveTree(data, { keepPrev: skipPrevRef.current })
      skipPrevRef.current = false
      setCanUndo(true)

      const ts = Date.now()
      setLocalUpdatedAt(ts)

      // 已开启同步：防抖 900ms 后自动上传，避免连续编辑时反复请求
      const cfg = loadSyncConfig()
      if (skipPushRef.current) {
        skipPushRef.current = false
      } else if (cfg?.accessToken) {
        clearTimeout(pushTimerRef.current)
        pushTimerRef.current = setTimeout(async () => {
          try {
            await pushRemote(loadSyncConfig(), packModel(data, ts, profileRef.current))
            setSyncMsg(`已同步到云端 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`)
          } catch (e) {
            setSyncMsg(`上传失败：${e.message}`)
          }
        }, 900)
      }
    }
  }, [data, loading])

  // 只改了站名 / 字辈也要同步：单独防抖 1.2 秒上传一次（不动族谱数据）
  const profileSyncReadyRef = useRef(false)
  useEffect(() => {
    // 首屏这次不算改动，跳过，避免刚打开就把旧数据推上云端
    if (!profileSyncReadyRef.current) {
      profileSyncReadyRef.current = true
      return
    }
    if (skipProfilePushRef.current) {
      // 这次改动来自云端拉取，不需要再传回去
      skipProfilePushRef.current = false
      return
    }
    if (!canEdit || !data) return
    const cfg = loadSyncConfig()
    if (!cfg?.accessToken) return
    const timer = setTimeout(async () => {
      try {
        // 必须用「现在」的时间戳：否则云端时间戳仍是旧的，别的设备拉取时判断不出有更新
        const ts = Date.now()
        await pushRemote(loadSyncConfig(), packModel(data, ts, profileRef.current))
        setLocalUpdatedAt(ts)
        setSyncMsg(`字辈 / 站名已同步到云端 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`)
      } catch (e) {
        // 网络问题就静默跳过，等下次改数据时一起上传
      }
    }, 1200)
    return () => clearTimeout(timer)
    // 依赖里带 authed：在登录页改了族谱名称、随后登录时，effect 会重跑一次把改动补传上去
  }, [siteName, zibei, authed])

  // ===== 跨设备同步：连接 / 手动上传 / 手动拉取 / 断开 =====
  const handleSyncLogin = async ({ url, anonKey, email, password, mode }) => {
    if (blockReadonly()) return
    setSyncBusy(true)
    setSyncMsg(mode === 'signup' ? '正在注册同步账号…' : '正在登录同步账号…')
    try {
      const cfg = await signIn({ url, anonKey, email, password, mode })
      saveSyncConfig(cfg)
      setSyncCfg(cfg)
      // 登录后先看看云端有没有数据：有且比本地新就拉取，没有就上传当前数据
      const payload = await pullRemote(cfg)
      const remote = unpackModel(payload)
      if (remote && remote.updatedAt > getLocalUpdatedAt()) {
        skipPushRef.current = true
        setData(remote.model)
        setLocalUpdatedAt(remote.updatedAt)
        applyRemoteProfile(remote)
        setSyncMsg('同步已开启，已拉取云端最新族谱')
      } else {
        const ts = Date.now()
        await pushRemote(cfg, packModel(data, ts, profileRef.current))
        setLocalUpdatedAt(ts)
        setSyncMsg('同步已开启，当前族谱已上传云端')
      }
    } catch (e) {
      setSyncMsg(`同步失败：${e.message}`)
    } finally {
      setSyncBusy(false)
    }
  }

  const handleSyncPush = async () => {
    if (blockReadonly()) return
    const cfg = loadSyncConfig()
    if (!cfg?.accessToken) return
    setSyncBusy(true)
    setSyncMsg('正在上传…')
    try {
      const ts = Date.now()
      await pushRemote(cfg, packModel(data, ts, profileRef.current))
      setLocalUpdatedAt(ts)
      setSyncMsg('已上传当前族谱到云端')
    } catch (e) {
      setSyncMsg(`上传失败：${e.message}`)
    } finally {
      setSyncBusy(false)
    }
  }

  const handleSyncPull = async () => {
    if (blockReadonly()) return
    const cfg = loadSyncConfig()
    if (!cfg?.accessToken) return
    setSyncBusy(true)
    setSyncMsg('正在拉取云端数据…')
    try {
      const payload = await pullRemote(cfg)
      const remote = unpackModel(payload)
      if (!remote) throw new Error('云端还没有族谱数据')
      skipPushRef.current = true
      setData(remote.model)
      setLocalUpdatedAt(remote.updatedAt)
      applyRemoteProfile(remote)
      setSelectedId(null)
      setSyncMsg('已用云端数据覆盖本机数据')
    } catch (e) {
      setSyncMsg(`拉取失败：${e.message}`)
    } finally {
      setSyncBusy(false)
    }
  }

  // ===== 只读分享：发布快照 / 撤销 / 复制链接 =====
  const handlePublishShare = async () => {
    if (blockReadonly()) return
    const cfg = loadSyncConfig()
    if (!cfg?.accessToken || !cfg.url || !cfg.anonKey) {
      setShareMsg('请先在上方开启「跨设备同步」')
      return
    }
    if (!activeTree) return
    setShareBusy(true)
    setShareMsg('正在发布分享快照…')
    try {
      const token = shareToken || genShareToken()
      const payload = { title: activeTree.title, ...desensitizeTree(activeTree) }
      await publishShare(cfg, token, payload)
      try {
        localStorage.setItem('family.share.token', token)
      } catch (e) {}
      setShareToken(token)
      setShareMsg(`分享已发布（${payload.persons.length} 人，已隐去事迹与出生）`)
    } catch (e) {
      setShareMsg(`分享失败：${e.message}`)
    } finally {
      setShareBusy(false)
    }
  }

  const handleRevokeShare = async () => {
    if (blockReadonly()) return
    const cfg = loadSyncConfig()
    if (!cfg?.url || !shareToken) return
    setShareBusy(true)
    try {
      await revokeShare(cfg, shareToken)
      try {
        localStorage.removeItem('family.share.token')
      } catch (e) {}
      setShareToken('')
      setShareMsg('分享已撤销，旧链接立即失效')
    } catch (e) {
      setShareMsg(`撤销失败：${e.message}`)
    } finally {
      setShareBusy(false)
    }
  }

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareLink)
      setShareMsg('链接已复制，发给家人即可')
    } catch (e) {
      setShareMsg('复制失败，请手动选中链接复制')
    }
  }

  const handleSyncDisconnect = () => {
    clearSyncConfig()
    setSyncCfg(null)
    setSyncMsg('已断开同步，数据仍保留在本机')
  }

  // 撤销上一次修改：回到上一步的数据（只能退一步）
  const handleUndo = () => {
    if (blockReadonly()) return
    const prev = loadPrev()
    if (!prev || !prev.trees?.length) {
      setBackupMsg('没有可撤销的修改')
      return
    }
    skipPrevRef.current = true // 这次写回不再覆盖快照
    setData(prev)
    setSelectedId(null)
    setBackupMsg('已撤销上一次修改')
  }

  // ===== 备份 / 恢复 =====
  const [backupMsg, setBackupMsg] = useState('')
  useEffect(() => {
    if (!backupMsg) return
    const timer = setTimeout(() => setBackupMsg(''), 3000)
    return () => clearTimeout(timer)
  }, [backupMsg])

  // 导出：把全部族谱数据存成一个文件
  // 默认要求设置密码加密（AES-GCM），文件被转发或上传网盘也解不开；密码留空才导出明文
  const handleExportBackup = async () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      activeTreeId: data.activeTreeId,
      trees: data.trees,
    }
    const pwd = window.prompt(
      '为备份设置一个密码（至少 6 位，恢复时需要输入）。\n留空 = 导出不加密的明文备份。',
      ''
    )
    if (pwd === null) return // 用户取消

    const stamp = new Date().toISOString().slice(0, 10)
    let text
    let filename
    if (pwd.trim()) {
      if (pwd.length < 6) {
        setBackupMsg('密码至少 6 位，已取消导出')
        return
      }
      const again = window.prompt('再输入一次密码确认（忘记密码将无法恢复）', '')
      if (again !== pwd) {
        setBackupMsg('两次密码不一致，已取消导出')
        return
      }
      try {
        const envelope = await encryptBackup(payload, pwd)
        text = JSON.stringify(envelope)
        filename = `族谱备份-${stamp}.enc.json`
      } catch (e) {
        setBackupMsg(`加密失败：${e.message}`)
        return
      }
    } else {
      text = JSON.stringify(payload, null, 2)
      filename = `族谱备份-${stamp}.json`
    }

    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
    setBackupMsg(
      pwd.trim()
        ? `已导出 ${data.trees.length} 页族谱（已加密，请牢记密码）`
        : `已导出 ${data.trees.length} 页族谱（未加密）`
    )
  }

  // 恢复：读文件（明文或加密都可），校验后整体覆盖本地数据
  const handleImportBackup = async (file) => {
    if (blockReadonly()) return
    if (!file) return
    const text = await file.text().catch(() => '')
    try {
      let parsed = JSON.parse(text)
      // 加密备份：先要密码，解密后再走原来的结构校验
      if (isEncryptedBackup(parsed)) {
        const pwd = window.prompt(`「${file.name}」是加密备份，请输入导出时设置的密码`, '')
        if (pwd === null) return
        try {
          parsed = await decryptBackup(parsed, pwd)
        } catch (e) {
          setBackupMsg(`解密失败：${e.message}`)
          return
        }
      }

      if (!Array.isArray(parsed.trees) || parsed.trees.length === 0) {
        throw new Error('文件里没有族谱数据')
      }
      const valid = parsed.trees.every(
        (t) => t && Array.isArray(t.persons) && Array.isArray(t.marriages)
      )
      if (!valid) throw new Error('族谱数据结构不正确')
      if (!window.confirm(`将用备份覆盖当前的 ${data.trees.length} 页族谱，确定继续？`)) return
      const activeTreeId = parsed.trees.some((t) => t.id === parsed.activeTreeId)
        ? parsed.activeTreeId
        : parsed.trees[0].id
      setData({ trees: parsed.trees, activeTreeId })
      setSelectedId(null)
      setBackupMsg(`已恢复 ${parsed.trees.length} 页族谱`)
    } catch (err) {
      setBackupMsg(`导入失败：${err.message}`)
    }
  }

  // 全屏看谱：进入时尝试整页全屏并锁定横屏（安卓 Chrome 支持，iOS 会失败，
  // 失败也不影响使用，用户把手机横过来即可）
  const toggleLandscapeMode = useCallback(async () => {
    const next = !landscape
    setLandscape(next)
    try {
      if (next) {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.()
        if (screen.orientation && screen.orientation.lock) {
          await screen.orientation.lock('landscape')
        }
      } else {
        if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock()
        if (document.fullscreenElement) await document.exitFullscreen()
      }
    } catch (e) {
      // 浏览器不支持全屏或方向锁定时忽略，布局已经切换完成
    }
  }, [landscape])

  const handleSelectPerson = useCallback((id) => {
    // 横屏下也可以查看人物信息，只是弹窗里不给编辑/添加按钮（见 PersonDetail 的 canEdit）
    setSelectedId(id)
  }, [])

  // 当前激活的族谱树（"页"）
  const activeTree = useMemo(() => {
    if (!data) return null
    return data.trees.find((t) => t.id === data.activeTreeId) || data.trees[0] || null
  }, [data])

  // 当前激活树的 persons / marriages（传给 FamilyTree、表单等）
  const activePersons = activeTree?.persons || []
  const activeMarriages = activeTree?.marriages || []

  // 传给画布的数据对象必须用 useMemo 缓存：
  // 否则每次 App re-render（例如点开人物弹窗、改选中状态）都会生成新对象，
  // 画布组件里依赖 data 的 effect 就会重跑 —— 整棵树被销毁重建，出现"闪一下"。
  const graphData = useMemo(
    () => ({
      rootId: activeTree?.rootId || null,
      persons: activeTree?.persons || [],
      marriages: activeTree?.marriages || [],
    }),
    [activeTree]
  )

  // 注意：所有 Hooks 必须在条件 return 之前调用
  const personById = useMemo(() => {
    const m = {}
    activePersons.forEach((p) => (m[p.id] = p))
    return m
  }, [activePersons])

  const selectedPerson = selectedId ? personById[selectedId] : null

  const searchResults = useMemo(() => {
    const kw = search.trim()
    if (!kw) return []
    // 名字或字辈包含关键字都算命中
    return activePersons.filter((p) => (p.name || '').includes(kw) || (p.zi || '').includes(kw))
  }, [search, activePersons])

  // 搜索框下方的轻提示（没找到 / 命中多个人时说明一下）
  const [searchHint, setSearchHint] = useState('')
  useEffect(() => {
    if (!searchHint) return
    const timer = setTimeout(() => setSearchHint(''), 2800)
    return () => clearTimeout(timer)
  }, [searchHint])

  // 定位到某个人：切回树形视图 → 打开详情 → 画布居中并高亮
  const locatePerson = (person) => {
    if (!person) return
    setNav('overview')
    setSelectedId(person.id)
    setSearch('')
    // 等这一帧把画布切回可见后再定位，避免容器尺寸还在变
    requestAnimationFrame(() => treeApiRef.current?.focusPerson?.(person.id))
  }

  // 回车定位：名字优先精确匹配，其次字辈/包含匹配
  const handleSearchLocate = () => {
    const kw = search.trim()
    if (!kw) return
    const list = activePersons.filter((p) => (p.name || '').includes(kw) || (p.zi || '').includes(kw))
    if (!list.length) {
      setSearchHint('没有找到「' + kw + '」，可以试试名字或字辈里的字')
      return
    }
    const target = list.find((p) => p.name === kw) || list[0]
    if (list.length > 1) setSearchHint('共 ' + list.length + ' 人匹配，已定位「' + target.name + '」')
    else setSearchHint('')
    locatePerson(target)
  }

  // 当前账号权限角色：admin 可编辑，viewer 只读
  const role = useMemo(() => {
    if (!currentAccount) return 'viewer'
    return getRole(currentAccount)
  }, [currentAccount])

  // 分享页用的画布数据（useMemo 保证引用稳定，避免画布反复重建）
  const shareGraphData = useMemo(
    () => ({
      rootId: shared?.data?.rootId || null,
      persons: shared?.data?.persons || [],
      marriages: shared?.data?.marriages || [],
    }),
    [shared]
  )
  const sharePerson = useMemo(() => {
    const list = shared?.data?.persons || []
    return shareSelectedId ? list.find((p) => p.id === shareSelectedId) || null : null
  }, [shared, shareSelectedId])
  // 管理员这边的分享链接（需要已开启同步才有项目地址与 anon key）
  const shareLink = useMemo(
    () => (syncCfg && shareToken ? buildShareLink(shareToken, syncCfg.url, syncCfg.anonKey) : ''),
    [syncCfg, shareToken]
  )

  const canEdit = role === 'admin'

  // 自动拉取：页面开着时每 45 秒、以及切回页面 / 窗口时静默检查云端有没有更新。
  // 这样另一台设备改了字辈、站名或族谱，这边不用手动点「拉取」也会自动更新。
  // （放在 canEdit 之后，才能把它放进依赖：登录 / 退出时重新挂载监听）
  useEffect(() => {
    // 管理员参与，未登录的登录页也参与（这样登录页的族谱名称也能自动跟随云端）；
    // 只读账号不参与，避免自动写入本机数据
    const allowed = canEdit || !currentAccount
    if (!allowed || !syncCfg?.accessToken) return undefined
    let stopped = false
    const check = async () => {
      if (stopped || document.hidden) return
      try {
        // 先只问一下时间戳（几十字节）：云端没变就不下载整份族谱，省流量
        const remoteTs = await pullRemoteMeta(loadSyncConfig())
        if (!remoteTs || stopped) return
        if (remoteTs <= getLocalUpdatedAt() + 1000) return
        const remote = await pullRemote(loadSyncConfig())
        if (!remote || stopped) return
        // 云端比本机新（留 1 秒余量，避免时钟抖动导致两台设备来回对推）
        if (remote.updatedAt > getLocalUpdatedAt() + 1000) {
          skipPushRef.current = true
          setLocalUpdatedAt(remote.updatedAt)
          setData(remote.model)
          applyRemoteProfile(remote)
          setSyncMsg('已自动同步云端最新内容')
        }
      } catch (e) {
        // 网络问题静默跳过，等下一轮
      }
    }
    const timer = setInterval(check, 45000)
    const onWake = () => {
      if (!document.hidden) check()
    }
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('focus', onWake)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
    }
    // 登录 / 退出时重新挂载监听
  }, [canEdit, authed, syncCfg?.accessToken])

  // 只读账号守卫：所有会改动数据的操作先过这道检查，返回 true 表示已拦下
  const blockReadonly = () => {
    if (canEdit) return false
    setBackupMsg('只读账号不能修改族谱数据')
    return true
  }

  const handleLogin = () => {
    const acc = verifyAccount(loginAccount.trim(), loginPassword)
    if (acc) {
      // 记住账号密码：勾选则写入 localStorage，否则清除
      if (remember) {
        localStorage.setItem('family.remember', JSON.stringify({ account: loginAccount.trim(), password: loginPassword }))
      } else {
        localStorage.removeItem('family.remember')
      }
      sessionStorage.setItem('family.auth', '1')
      sessionStorage.setItem('family.account', JSON.stringify(acc))
      setCurrentAccount(acc)
      setAuthed(true)
      setLoginError('')
      // 登录成功 -> 播放 3D 粒子特效，结束后回归族谱树
      setShowIntro(true)
    } else {
      setLoginError('账号或密码错误')
      setLoginFail((n) => n + 1)
    }
  }

  // 登录按钮点击：先在点击位置生成一圈水波纹，再执行登录
  const handleLoginClick = (e) => {
    const btn = e.currentTarget
    const rect = btn.getBoundingClientRect()
    const ripple = document.createElement('span')
    ripple.className = 'btn-ripple'
    ripple.style.left = `${e.clientX - rect.left}px`
    ripple.style.top = `${e.clientY - rect.top}px`
    btn.appendChild(ripple)
    setTimeout(() => ripple.remove(), 620)
    handleLogin()
  }

  const handleLogout = () => {
    sessionStorage.removeItem('family.auth')
    sessionStorage.removeItem('family.account')
    setCurrentAccount(null)
    setAuthed(false)
    setLoginPassword('')
  }

  // 数据尚未加载 -> 加载提示（沿用登录页的新版式，只把表单换成提示）
  // ===== 只读分享查看页：家人打开 ?share=… 链接时走这里，不需要登录 =====
  if (SHARE_PARAMS && shared) {
    return (
      <div className="share-app">
        <div className="share-bar">
          <div className="share-brand">📜 {shared.title || '族谱'} · 只读分享</div>
          <div className="share-bar-actions">
            <span className="share-badge">只读</span>
            <a className="share-home" href={window.location.pathname}>
              进入完整版
            </a>
          </div>
        </div>
        <div className={'share-canvas' + (shareLandscape ? ' landscape-mode' : '')}>
          {shared.loading ? (
            <div className="share-state">正在读取分享的族谱…</div>
          ) : shared.error ? (
            <div className="share-state">
              <p>无法打开这个分享：{shared.error}</p>
              <p className="share-hint">链接可能已被撤销，请向分享者索要新链接。</p>
            </div>
          ) : (
            <>
              <FamilyTree
                data={shareGraphData}
                title={shared?.title || '族谱'}
                onSelectPerson={(id) => setShareSelectedId(id)}
                landscape={shareLandscape}
                onToggleLandscape={() => setShareLandscape((v) => !v)}
                noViewSwitch
              />
              {sharePerson && (
                <PersonDetail
                  person={sharePerson}
                  persons={shareGraphData.persons}
                  marriages={shareGraphData.marriages}
                  canEdit={false}
                  landscape={shareLandscape}
                  readonlyText="这是只读分享链接，只能查看不能编辑"
                  onClose={() => setShareSelectedId(null)}
                />
              )}
            </>
          )}
        </div>
      </div>
    )
  }

  if (loading || !data) {
    return (
      <div className="login-page">
        <section className="login-hero">
          <div className="login-hero-deco" />
          <div className="login-hero-inner">
            <div className="hero-mark">
              <LogoSvg />
            </div>
            <h1>{siteName || DEFAULT_SITE_NAME}</h1>
            <p className="hero-slogan">修谱 · 承脉 · 传家</p>
          </div>
        </section>
        <section className="login-card">
          <h2>正在载入族谱</h2>
          <p className="login-sub">正在加载数据</p>
          <div className="login-loading">
            <span />
          </div>
        </section>
      </div>
    )
  }

  // 未登录 -> 登录页（左侧品牌区 + 右侧表单卡，与主界面同一套蓝色/山水风格）
  if (!authed) {
    return (
      <div className="login-page">
        {/* 左：品牌区（蓝色渐变 + 水墨山峦 + 栏底树影） */}
        <section className="login-hero">
          <div className="login-hero-deco" />
          <div className="login-hero-mountains" />
          <div className="login-hero-mist" />
          {/* 顶部左右两侧竖排古训 */}
          <div className="hero-motto hero-motto-left">参天之木　必有其根</div>
          <div className="hero-motto hero-motto-right">怀山之水　必有其源</div>
          <div className="login-hero-inner">
            <div className="hero-mark">
              <LogoSvg />
            </div>
            {/* 标题位置直接就是输入框：点一下就能改名（字体、字号沿用原来大标题） */}
            {/* 宽度跟着字数走：虚线下划线和浅底只包住文字，不横跨整行；
                还没填过名字时按提示文字的长度撑开，保证「请输入你的族谱名称」完整显示 */}
            <input
              className="hero-title-input"
              style={{ width: (Math.max(siteName.length || SITE_NAME_HINT.length, 4) + 0.8) + 'em' }}
              value={siteName}
              onChange={(e) => handleSiteNameInput(e.target.value)}
              onBlur={handleSiteNameBlur}
              placeholder={SITE_NAME_HINT}
              maxLength={SITE_NAME_MAX}
              aria-label="族谱名称，点击可修改"
              title="点击可修改名称"
            />
            <p className="hero-en">FAMILY CHRONICLE</p>
            <p className="hero-slogan">修谱 · 承脉 · 传家</p>
            {/* 三句修身齐家的古训 */}
            <ul className="hero-points">
              <li>
                <span className="q-text">慎终追远，民德归厚矣</span>
                <span className="q-from">《论语 · 学而》</span>
              </li>
              <li>
                <span className="q-text">积善之家，必有余庆</span>
                <span className="q-from">《周易 · 坤卦》</span>
              </li>
              <li>
                <span className="q-text">尊祖故敬宗，敬宗故收族</span>
                <span className="q-from">《礼记 · 大传》</span>
              </li>
            </ul>
          </div>
          {/* 竖排题字：祖德流芳 宗功耀世 诗书继世 忠厚传家 */}
          <div className="hero-verse">祖德流芳　宗功耀世　诗书继世　忠厚传家</div>
          {/* 朱红闲章 */}
          <div className="hero-seal-red">修谱</div>
          <div className="hero-seal">家谱</div>
        </section>

        {/* 右：登录表单 */}
        <section className="login-card">
          {/* 四角云纹装饰 */}
          <div className="scroll-frame" aria-hidden="true">
            <i className="c1" />
            <i className="c2" />
            <i className="c3" />
            <i className="c4" />
          </div>
          <h2>
            欢迎回来
            <span className="seal-mini">谱</span>
          </h2>
          <p className="login-sub">请登录后查看与维护族谱</p>
          <div className="login-divider">
            <span>账户登录</span>
          </div>

          <label className="login-field">
            <span>账号</span>
            <div className="login-input">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="3.5" />
                <path d="M4.5 20c0-3.6 3.4-6 7.5-6s7.5 2.4 7.5 6" />
              </svg>
              <input
                type="text"
                placeholder="请输入账号"
                value={loginAccount}
                onChange={(e) => { setLoginAccount(e.target.value); setLoginError('') }}
                onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
              />
            </div>
          </label>

          <label className="login-field">
            <span>密码</span>
            <div className="login-input">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="4.5" y="10" width="15" height="10" rx="2.5" />
                <path d="M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10" />
              </svg>
              <input
                type="password"
                placeholder="请输入密码"
                value={loginPassword}
                onChange={(e) => { setLoginPassword(e.target.value); setLoginError('') }}
                onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
              />
            </div>
          </label>

          <label className="login-remember">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span>记住账号密码</span>
          </label>

          {loginError && (
            <div className="login-error" key={loginFail}>
              <span className="login-error-dot" />
              {loginError}
            </div>
          )}

          <button className="btn-login" onClick={handleLoginClick}>
            <span className="btn-login-text">登录</span>
          </button>

          <p className="login-sign">岁次丙午 · 谨修族谱</p>
        </section>
      </div>
    )
  }

  // 登录成功后的 3D 粒子特效开场，结束后回归族谱树
  if (showIntro) {
    return <ParticleIntro persons={activePersons} onDone={() => setShowIntro(false)} />
  }

  const handleSavePerson = (form) => {
    if (blockReadonly()) return
    if (!activeTree) return
    setData((prev) => {
      const trees = prev.trees.map((t) =>
        t.id === activeTree.id
          ? { ...t, persons: [...t.persons], marriages: t.marriages.map((m) => ({ ...m, children: [...m.children] })) }
          : t
      )
      const tree = trees.find((t) => t.id === activeTree.id)
      const persons = tree.persons
      const marriages = tree.marriages
      if (form.id) {
        // 编辑：先更新人物本身
        const idx = persons.findIndex((p) => p.id === form.id)
        if (idx >= 0) persons[idx] = form
        // 父亲/母亲可能在表单里被改过：先从所有婚姻的子女列表里摘掉，再按新父母重新挂载
        marriages.forEach((m) => {
          m.children = m.children.filter((c) => c !== form.id)
        })
        attachChildToParents(marriages, form.id, form.fatherId || '', form.motherId || '')
      } else {
        // 新增（配偶候选里可能带 spouseOf，表示“给谁添加配偶”，不写进人物数据）
        const { spouseOf, ...personData } = form
        const newPerson = { ...personData, id: genId() }
        persons.push(newPerson)

        if (spouseOf) {
          // 给已有的人添加配偶：优先补全 TA 那条缺一方的婚姻，否则新建一段婚姻
          const target = persons.find((p) => p.id === spouseOf)
          const isNewMale = newPerson.gender === '男'
          let marriage = marriages.find(
            (m) =>
              (m.husbandId === spouseOf && !m.wifeId) || (m.wifeId === spouseOf && !m.husbandId)
          )
          if (marriage) {
            if (marriage.husbandId === spouseOf) marriage.wifeId = newPerson.id
            else marriage.husbandId = newPerson.id
          } else {
            marriages.push({
              id: genId(),
              husbandId: isNewMale ? newPerson.id : spouseOf,
              wifeId: isNewMale ? spouseOf : newPerson.id,
              children: [],
            })
          }
          if (target && !tree.rootId) tree.rootId = target.id
        } else {
          // 若只填了父或母，自动补全配偶，保证挂到同一段婚姻下
          let fatherId = form.fatherId || ''
          let motherId = form.motherId || ''

          if (fatherId && !motherId) {
            const spouseMarriage = marriages.find(
              (m) => m.husbandId === fatherId && m.wifeId
            )
            if (spouseMarriage) motherId = spouseMarriage.wifeId
          } else if (motherId && !fatherId) {
            const spouseMarriage = marriages.find(
              (m) => m.wifeId === motherId && m.husbandId
            )
            if (spouseMarriage) fatherId = spouseMarriage.husbandId
          }

          attachChildToParents(marriages, newPerson.id, fatherId, motherId)
        }

        // 若新增的是第一个人物，且 rootId 为空，则设其为根
        if (!tree.rootId) tree.rootId = newPerson.id
      }
      return { ...prev, trees }
    })
    setEditingPerson(null)
    setShowAddForm(false)
    setAddChildPreset(null)
    // 编辑保存后重新打开该人物的信息弹窗，让用户直接看到修改结果
    if (form.id) setSelectedId(form.id)
  }

  // 给已有的人添加配偶：性别取相反、世代相同，保存时自动建立婚姻关系
  const handleAddSpouse = (person) => {
    if (!canEdit || !person) return
    setSelectedId(null)
    setAddChildPreset({
      spouseOf: person.id,
      gender: person.gender === '女' ? '男' : '女',
      generation: person.generation || 1,
    })
    setShowAddForm(true)
  }

  // 点击某节点后，为其添加子女：根据性别预填父/母，世代 +1
  const handleAddChild = (person) => {
    if (!canEdit || !person) return
    // 先关掉人物信息弹窗，避免它盖住“添加子女”表单
    setSelectedId(null)
    const preset = { generation: (person.generation || 1) + 1 }
    if (person.gender === '男') {
      preset.fatherId = person.id
    } else {
      preset.motherId = person.id
    }
    setAddChildPreset(preset)
    setShowAddForm(true)
  }

  const handleCancelForm = () => {
    setShowAddForm(false)
    setAddChildPreset(null)
    setEditingPerson(null)
  }

  const handleDeletePerson = (id) => {
    if (!canEdit) return
    setPendingDelete(id)
  }

  const confirmDelete = () => {
    if (blockReadonly()) return
    const id = pendingDelete
    if (!id || !activeTree) return
    setData((prev) => ({
      ...prev,
      trees: prev.trees.map((t) =>
        t.id === activeTree.id
          ? {
              ...t,
              // 删除人物，同时清掉其他人身上指向它的父亲/母亲引用，避免留下无效 id
              persons: t.persons
                .filter((p) => p.id !== id)
                .map((p) =>
                  p.fatherId === id || p.motherId === id
                    ? {
                        ...p,
                        fatherId: p.fatherId === id ? '' : p.fatherId,
                        motherId: p.motherId === id ? '' : p.motherId,
                      }
                    : p
                ),
              rootId: t.rootId === id ? null : t.rootId,
              marriages: t.marriages
                .map((m) => ({ ...m, children: m.children.filter((c) => c !== id) }))
                .filter((m) => m.husbandId !== id && m.wifeId !== id),
            }
          : t
      ),
    }))
    setSelectedId(null)
    setPendingDelete(null)
  }

  const cancelDelete = () => {
    setPendingDelete(null)
  }

  // 新增一页族谱树
  const handleAddTree = () => {
    if (!canEdit) return
    const newTree = {
      id: 't' + genId(),
      title: `族谱 ${(data?.trees?.length || 0) + 1}`,
      rootId: null,
      persons: [],
      marriages: [],
    }
    setData((prev) => ({
      trees: [...(prev.trees || []), newTree],
      activeTreeId: newTree.id,
    }))
    setSelectedId(null)
    // 新建后直接进入重命名状态，方便立刻给它起名字
    setRenamingTreeId(newTree.id)
    setRenameValue(newTree.title)
  }

  // 进入重命名状态（双击页签或点 ✎）
  const startRenameTree = (tree) => {
    if (!canEdit || !tree) return
    setRenamingTreeId(tree.id)
    setRenameValue(tree.title)
  }

  // 提交重命名：空标题视为取消
  const commitRenameTree = () => {
    if (!canEdit) {
      setRenamingTreeId(null)
      return
    }
    const treeId = renamingTreeId
    const title = renameValue.trim()
    setRenamingTreeId(null)
    if (!treeId || !title) return
    setData((prev) => ({
      ...prev,
      trees: prev.trees.map((t) => (t.id === treeId ? { ...t, title } : t)),
    }))
  }

  // 切换当前激活的族谱树（页签）
  const handleSwitchTree = (treeId) => {
    setData((prev) => ({ ...prev, activeTreeId: treeId }))
    setSelectedId(null)
    setSearch('')
  }

  // 请求删除族谱树
  const handleDeleteTree = (treeId) => {
    if (!canEdit) return
    setPendingDeleteTree(treeId)
  }

  // 确认删除族谱树
  const confirmDeleteTree = () => {
    if (blockReadonly()) return
    const treeId = pendingDeleteTree
    if (!treeId) return
    setData((prev) => {
      const trees = prev.trees.filter((t) => t.id !== treeId)
      // 若删除的是当前激活页，则切换到剩余的第一页
      let activeTreeId = prev.activeTreeId
      if (activeTreeId === treeId) {
        activeTreeId = trees[0]?.id || null
      }
      return { trees, activeTreeId }
    })
    setSelectedId(null)
    setSearch('')
    setPendingDeleteTree(null)
  }

  const cancelDeleteTree = () => {
    setPendingDeleteTree(null)
  }

  return (
    <div className="app">
      {/* ===== 左侧导航栏 ===== */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark">
            {/* 品牌图标：上一下二的族谱结构（长辈在上、两位后代在下、中间用连线相连）。
                原来"圆冠 + 竖杆"缩小到 20px 时容易被看成一把钥匙，换成这个更像族谱 */}
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="9" y="3.5" width="6" height="5" rx="1.4" />
              <path d="M12 8.5V12M6.5 12h11M6.5 12v3M17.5 12v3" />
              <rect x="3.5" y="15" width="6" height="5" rx="1.4" />
              <rect x="14.5" y="15" width="6" height="5" rx="1.4" />
            </svg>
          </div>
          <div className="brand-text">
            <strong>{siteName || DEFAULT_SITE_NAME}</strong>
            <span>传承家族记忆</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              className={`nav-item ${nav === item.key ? 'active' : ''}`}
              onClick={() => setNav(item.key)}
            >
              <NavIcon name={item.key} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* 备份 / 恢复 / 撤销 已统一收进「设置中心 → 数据安全」，侧栏只保留字辈输入框 */}

        {/* 导航与字辈之间的分隔：两侧渐隐细线 + 中间一段短横 */}
        <div className="sidebar-sep" aria-hidden="true">
          <span>⸻</span>
        </div>

        {/* 字辈：竖排输入框，填满导航与「退出」之间的空白，透明底直接写 */}
        <div className="sidebar-zibei">
          {/* 用 textarea 而不是 input：竖排时一列写满会自动换到左边一列，
              手机上就能显示成「两列竖排」，而不是被截断只看到一列 */}
          <textarea
            ref={(el) => {
              // 回调 ref：字辈框第一次挂载（登录后侧栏出现）时就立即居中，
              // 之前只依赖 [zibei]，数据没变就不会重跑，导致首屏文字贴着右边
              zibeiElRef.current = el
              if (el) requestAnimationFrame(() => centerZibeiText(el, profileRef.current.zibei))
            }}
            className="zibei-input"
            value={zibei}
            onChange={(e) => handleZibeiInput(e.target.value, e.target)}
            placeholder="字辈"
            aria-label="家族字辈，竖排记录"
            title="家族字辈：竖排记录，随时可改，自动保存在本机"
            spellCheck={false}
            wrap="soft"
          />
        </div>

        {/* 字辈与「退出」之间的分隔：同一套细线 + 中间短横 */}
        <div className="sidebar-sep" aria-hidden="true">
          <span>⸻</span>
        </div>

        {/* 栏底树影 + 账号信息 */}
        <div className="sidebar-deco" />
        <div className="sidebar-foot">
          <span className="sidebar-user">{currentAccount?.label || '未登录'}</span>
          <button className="sidebar-logout" onClick={handleLogout}>
            <span className="logout-full">退出登录</span>
            <span className="logout-short">退出</span>
          </button>
        </div>
      </aside>

      {/* ===== 右侧工作区 ===== */}
      <div className="workspace">
        <header className="topbar">
          {/* 族谱页签：切换 / 重命名 / 删除 */}
          <div className="topbar-tabs">
            {data.trees.map((t) => (
              <div
                key={t.id}
                className={`tree-tab ${t.id === data.activeTreeId ? 'active' : ''}`}
                onClick={() => handleSwitchTree(t.id)}
                onDoubleClick={() => startRenameTree(t)}
                title={canEdit ? '双击可重命名' : undefined}
              >
                {renamingTreeId === t.id ? (
                  <input
                    className="tree-tab-input"
                    value={renameValue}
                    autoFocus
                    onChange={(e) => setRenameValue(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRenameTree()
                      if (e.key === 'Escape') setRenamingTreeId(null)
                    }}
                    onBlur={commitRenameTree}
                  />
                ) : (
                  <>
                    <span className="tree-tab-label">{t.title}</span>
                    {t.persons.length > 0 && <span className="tree-tab-count">{t.persons.length}</span>}
                    {canEdit && (
                      <button
                        className="tree-tab-rename"
                        onClick={(e) => { e.stopPropagation(); startRenameTree(t) }}
                        title="重命名这页族谱"
                      >
                        ✎
                      </button>
                    )}
                    {canEdit && (
                      <button
                        className="tree-tab-close"
                        onClick={(e) => { e.stopPropagation(); handleDeleteTree(t.id) }}
                        title="删除此族谱"
                      >
                        ×
                      </button>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="topbar-actions">
            <div className="search-wrap">
              <svg
                className="search-icon"
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
              <input
                className="search-input"
                placeholder="搜索姓名 / 字辈，回车定位"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSearchLocate()
                }}
              />
              {searchResults.length > 0 && search && (
                <div className="search-dropdown">
                  {searchResults.map((p) => (
                    <div
                      key={p.id}
                      className="search-item"
                      onClick={() => locatePerson(p)}
                    >
                      {p.name}
                      {p.zi ? ' · ' + p.zi : ''} · 第{p.generation}世
                    </div>
                  ))}
                </div>
              )}
              {searchHint && <div className="search-hint">{searchHint}</div>}
            </div>
            <span className={`role-badge ${canEdit ? 'role-admin' : 'role-viewer'}`}>
              {canEdit ? '管理员' : '只读'}
            </span>
            {canEdit && (
              <button className="btn-primary" onClick={handleAddTree}>
                + 新增族谱
              </button>
            )}
          </div>
        </header>

        <main className="main">
          {/* 族谱总览（树形视图）与家族成员（列表视图）共用一块画布卡片 */}
          {(nav === 'overview' || nav === 'members') && (
            <div
              className={`tree-area ${landscape ? 'landscape-mode' : ''} ${nav === 'members' ? 'list-mode' : ''}`}
            >
              {activePersons.length === 0 ? (
                <div className="empty-tree">
                  <div className="empty-icon">🌳</div>
                  <h3>这页族谱还是空的</h3>
                  <p>点击右上角「+ 新增族谱」，开始录入家族成员</p>
                  {canEdit && (
                    <button className="btn-primary" onClick={() => setShowAddForm(true)}>
                      + 新增第一个人物
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/*
                    画布常驻挂载：切到「列表视图」时只把它隐藏，而不是卸载。
                    否则每次切回来都要重新 new Graph + 重新自适应缩放，视觉上会闪一下。
                  */}
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      visibility: nav === 'members' ? 'hidden' : 'visible',
                      pointerEvents: nav === 'members' ? 'none' : 'auto',
                    }}
                  >
                    <FamilyTree
                      ref={treeApiRef}
                      data={graphData}
                      title={activeTree?.title || '族谱'}
                      onSelectPerson={handleSelectPerson}
                      landscape={landscape}
                      onToggleLandscape={toggleLandscapeMode}
                      onChangeView={(v) => setNav(v === 'list' ? 'members' : 'overview')}
                    />
                  </div>
                  {nav === 'members' && (
                    <MemberList
                      persons={activePersons}
                      onSelect={handleSelectPerson}
                      onChangeView={(v) => setNav(v === 'list' ? 'members' : 'overview')}
                    />
                  )}
                </>
              )}
            </div>
          )}

          {/* 族谱管理：多页族谱的进入 / 重命名 / 删除 */}
          {nav === 'trees' && (
            <section className="panel-card">
              <div className="panel-head">
                <div>
                  <h2>族谱管理</h2>
                  <p className="panel-sub">共 {data.trees.length} 页族谱，数据只存在本机浏览器</p>
                </div>
                {canEdit && (
                  <button className="btn-primary" onClick={handleAddTree}>
                    + 新增族谱
                  </button>
                )}
              </div>

              {data.trees.length === 0 ? (
                <p className="panel-empty">还没有族谱，点右上角「+ 新增族谱」新建一页。</p>
              ) : (
                <ul className="tree-manage-list">
                  {data.trees.map((t) => (
                    <li
                      key={t.id}
                      className={`tree-manage-row ${t.id === data.activeTreeId ? 'active' : ''}`}
                    >
                      <div className="tm-main">
                        <span className="tm-title">{t.title}</span>
                        <span className="tm-meta">
                          {t.persons.length} 位成员 · {t.marriages.length} 段婚姻
                          {t.id === data.activeTreeId ? ' · 当前查看' : ''}
                        </span>
                      </div>
                      <div className="tm-actions">
                        <button
                          className="tree-tool"
                          onClick={() => { handleSwitchTree(t.id); setNav('overview') }}
                        >
                          进入
                        </button>
                        {canEdit && (
                          <button
                            className="tree-tool"
                            onClick={() => {
                              handleSwitchTree(t.id)
                              setNav('overview')
                              startRenameTree(t)
                            }}
                          >
                            重命名
                          </button>
                        )}
                        {canEdit && (
                          <button className="tree-tool danger" onClick={() => handleDeleteTree(t.id)}>
                            删除
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* 设置中心：数据安全（备份 / 恢复 / 撤销）与账号信息 */}
          {nav === 'settings' && (
            <section className="panel-card">
              <div className="panel-head">
                <div>
                  <h2>设置中心</h2>
                  <p className="panel-sub">数据安全与账号信息</p>
                </div>
              </div>

              <div className="panel-section">
                <h3>数据安全 · 备份 / 恢复 / 撤销</h3>
                <p>
                  族谱默认存在当前浏览器本地；开启下面「跨设备同步」后，还会同时存在你自己的 Supabase 私有表里。
                  换设备或清缓存前建议先「备份」把 JSON 另存一份（可设密码加密）；改错了可以「撤销」回到上一步。
                </p>
                <div className="panel-actions">
                  <button
                    className="btn-primary"
                    onClick={handleExportBackup}
                    title="把全部族谱导出为 JSON 备份文件（可设密码加密）"
                  >
                    备份
                  </button>
                  <button
                    className="btn-ghost"
                    disabled={!canEdit}
                    onClick={() => settingsBackupRef.current?.click()}
                    title="从 JSON 备份文件恢复（仅管理员）"
                  >
                    恢复
                  </button>
                  <button
                    className="btn-ghost"
                    disabled={!canEdit || !canUndo}
                    onClick={handleUndo}
                    title="回到上一次修改前的数据（只能退一步）"
                  >
                    撤销
                  </button>
                </div>
                <p className="panel-tip">
                  「撤销」只保留上一次修改前的状态，且没有可撤销内容时按钮为灰色。
                </p>
              </div>

              {canEdit ? (
                <SyncPanel
                  cfg={syncCfg}
                  status={syncMsg}
                  busy={syncBusy}
                  onLogin={handleSyncLogin}
                  onPush={handleSyncPush}
                  onPull={handleSyncPull}
                  onDisconnect={handleSyncDisconnect}
                />
              ) : (
                <div className="panel-section">
                  <h3>跨设备同步</h3>
                  <p>只读账号不能配置同步、上传或覆盖数据，请用管理员账号操作。</p>
                </div>
              )}

              {canEdit && (
                <div className="panel-section">
                  <h3>只读分享</h3>
                  {!syncCfg ? (
                    <p>
                      分享链接需要先在上方开启「跨设备同步」（用你已有的 Supabase 项目即可）。
                      开启后可以把当前这一页族谱发布成只读快照，家人打开链接就能看，不需要账号。
                    </p>
                  ) : (
                    <>
                      <p>
                        把当前这一页族谱发布成只读快照：拿到链接的人都能查看但无法编辑；
                        快照会隐去「事迹」与「出生」，只保留姓名、性别、世代、字辈、卒年与亲属关系。
                      </p>
                      <div className="panel-actions">
                        <button className="btn-primary" disabled={shareBusy} onClick={handlePublishShare}>
                          {shareToken ? '更新分享快照' : '生成分享链接'}
                        </button>
                        {shareToken && (
                          <button className="btn-ghost" disabled={shareBusy} onClick={handleRevokeShare}>
                            撤销分享
                          </button>
                        )}
                      </div>
                      {shareToken && (
                        <div className="share-link-row">
                          <input
                            className="share-link-input"
                            readOnly
                            value={shareLink}
                            onFocus={(e) => e.target.select()}
                          />
                          <button className="btn-ghost" onClick={handleCopyShare}>
                            复制
                          </button>
                        </div>
                      )}
                      {shareMsg && <p className="sync-status">{shareMsg}</p>}
                      <details className="share-guide">
                        <summary>第一次使用？点开执行这段 SQL</summary>
                        <pre className="sync-sql">{SHARE_SETUP_SQL}</pre>
                      </details>
                    </>
                  )}
                </div>
              )}

              <div className="panel-section">
                <h3>当前账号</h3>
                <p>
                  {currentAccount?.label || '只读成员'}（{canEdit ? '可编辑族谱' : '只读，不能修改'}）
                </p>
              </div>
            </section>
          )}

          {/* 帮助中心：常用操作说明 */}
          {nav === 'help' && (
            <section className="panel-card">
              <div className="panel-head">
                <div>
                  <h2>帮助中心</h2>
                  <p className="panel-sub">常用操作速查</p>
                </div>
              </div>

              <ul className="help-list">
                <li>点击树上的名字，弹出此人的完整信息（父母、配偶、子女、事迹）。</li>
                <li>按住空白处拖动可平移，滚轮或双指捏合可缩放。</li>
                <li>画布右上角可切换树形 / 列表视图；滚轮或双指捏合缩放，按住空白处拖动平移。</li>
                <li>人多的族谱可<b>双击某个节点</b>收起该分支（被收起的人描边变橙色），再双击一次展开；画布左上角可一键展开全部。</li>
                <li>右上角搜索框支持按<b>姓名或字辈</b>查找：输入后按回车，画布会自动展开挡住他的分支、把他放大居中并高亮，同时弹出详情。</li>
                <li>左侧栏：备份（可设密码加密）、恢复、撤销；画布右下角：横屏全屏、导出图片、打印。</li>
                <li>「打印」输出的是谱书版式（A4 纵向：封面 + 按世分节的表格，内容排满整页再续下一页，不打印事迹），人多也不会糊。</li>
                <li>手机端点「打印」会直接生成一份 PDF 文件（下载后可保存或转发），不需要依赖手机的打印功能。</li>
                <li>备份文件设了密码就一定要记住：没有密码无法恢复，也无人能从文件里还原出族谱。</li>
                <li>编辑人物时留空父母会解除亲子关系，保存后请检查连线是否正确。</li>
                <li>只读账号（lushi）只能查看，不能编辑、添加或删除。</li>
                <li>设置中心 → 只读分享：生成链接发给家人，无需账号即可查看（隐去事迹与出生），可随时撤销。</li>
              </ul>
            </section>
          )}

          {selectedPerson && (
            <PersonDetail
              person={selectedPerson}
              persons={activePersons}
              marriages={activeMarriages}
              canEdit={canEdit && !landscape}
              landscape={landscape}
              readonlyText={landscape ? '横屏模式仅供查看，点「退出横屏」后可编辑' : undefined}
              onClose={() => setSelectedId(null)}
              onEdit={(p) => { setSelectedId(null); setEditingPerson(p) }}
              onDelete={handleDeletePerson}
              onAddChild={handleAddChild}
              onAddSpouse={handleAddSpouse}
            />
          )}
        </main>
      </div>

      {showAddForm && canEdit && (
        <PersonForm
          persons={activePersons}
          marriages={activeMarriages}
          preset={addChildPreset}
          onSave={handleSavePerson}
          onCancel={handleCancelForm}
        />
      )}

      {editingPerson && canEdit && (
        <PersonForm
          person={editingPerson}
          persons={activePersons}
          marriages={activeMarriages}
          onSave={handleSavePerson}
          onCancel={handleCancelForm}
        />
      )}

      {pendingDelete && (
        <div className="confirm-overlay">
          <div className="confirm-dialog">
            <h3>确认删除</h3>
            <p>确定删除此人？相关关系也会一并移除。</p>
            <div className="confirm-actions">
              <button className="btn-ghost" onClick={cancelDelete}>取消</button>
              <button className="btn-danger" onClick={confirmDelete}>删除</button>
            </div>
          </div>
        </div>
      )}

      {pendingDeleteTree && (
        <div className="confirm-overlay">
          <div className="confirm-dialog">
            <h3>确认删除族谱</h3>
            <p>确定删除这页族谱？其中的所有人物和关系都会被永久删除，且无法恢复。</p>
            <div className="confirm-actions">
              <button className="btn-ghost" onClick={cancelDeleteTree}>取消</button>
              <button className="btn-danger" onClick={confirmDeleteTree}>删除</button>
            </div>
          </div>
        </div>
      )}

      {backupMsg && <div className="backup-toast">{backupMsg}</div>}

      {/* 「恢复」共用的隐藏文件选择框（侧栏与设置中心都用它触发） */}
      <input
        ref={settingsBackupRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files && e.target.files[0]
          e.target.value = '' // 允许再次选同一个文件
          handleImportBackup(file)
        }}
      />
    </div>
  )
}
