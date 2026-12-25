import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import FamilyTree from './FamilyTree'
import PersonDetail from './PersonDetail'
import PersonForm from './PersonForm'
import ParticleIntro from './ParticleIntro'
import { sampleData } from './sampleData'
import { loadTree, saveTree } from './cloud'

// 生成短 id
const genId = () => 'p' + Math.random().toString(36).slice(2, 8)

// 固定账号列表：账号、密码、角色（本地版直接内联，避免依赖被锁的 store 配置）
const ACCOUNTS = [
  { account: 'admin', password: '123456', role: 'admin', label: '管理员' },
  { account: 'member', password: '123456', role: 'viewer', label: '只读成员' },
]

function verifyAccount(account, password) {
  return ACCOUNTS.find((a) => a.account === account && a.password === password) || null
}

function getRole(account) {
  if (!account) return 'viewer'
  return account.role === 'admin' ? 'admin' : 'viewer'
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
  const [showIntro, setShowIntro] = useState(false)
  // 待删除的人物 id（用于自定义确认弹窗）
  const [pendingDelete, setPendingDelete] = useState(null)

  // 启动时加载族谱数据：优先云端，其次本地缓存，最后示例数据
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const tree = await loadTree({ seed: sampleData })
      if (!cancelled) {
        setData(tree)
        setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // 数据变化时持久化到云端（云端失败时自动降级本地缓存，不阻塞 UI）
  const dataRef = useRef(data)
  useEffect(() => {
    dataRef.current = data
  }, [data])
  useEffect(() => {
    if (data && !loading) {
      saveTree(data)
    }
  }, [data, loading])

  const handleSelectPerson = useCallback((id) => {
    setSelectedId(id)
  }, [])

  // 注意：所有 Hooks 必须在条件 return 之前调用
  const personById = useMemo(() => {
    const m = {}
    ;(data?.persons || []).forEach((p) => (m[p.id] = p))
    return m
  }, [data])

  const selectedPerson = selectedId ? personById[selectedId] : null

  const searchResults = useMemo(() => {
    if (!search.trim()) return []
    return (data?.persons || []).filter((p) => p.name.includes(search.trim()))
  }, [search, data])

  // 当前账号权限角色：admin 可编辑，viewer 只读
  const role = useMemo(() => {
    if (!currentAccount) return 'viewer'
    return getRole(currentAccount)
  }, [currentAccount])

  const canEdit = role === 'admin'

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
    }
  }

  const handleLogout = () => {
    sessionStorage.removeItem('family.auth')
    sessionStorage.removeItem('family.account')
    setCurrentAccount(null)
    setAuthed(false)
    setLoginPassword('')
  }

  // 数据尚未加载 -> 加载提示
  if (loading || !data) {
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="login-logo">📜</div>
          <h2>家族族谱</h2>
          <p className="login-sub">正在加载族谱数据…</p>
        </div>
      </div>
    )
  }

  // 未登录 -> 登录页
  if (!authed) {
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="login-logo">📜</div>
          <h2>家族族谱</h2>
          <p className="login-sub">请输入账号密码登录</p>

          <label className="login-field">
            <span>账号</span>
            <input
              type="text"
              placeholder="请输入账号"
              value={loginAccount}
              onChange={(e) => { setLoginAccount(e.target.value); setLoginError('') }}
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
            />
          </label>

          <label className="login-field">
            <span>密码</span>
            <input
              type="password"
              placeholder="请输入密码"
              value={loginPassword}
              onChange={(e) => { setLoginPassword(e.target.value); setLoginError('') }}
              onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
            />
          </label>

          <label className="login-remember">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span>记住账号密码</span>
          </label>

          {loginError && <div className="login-error">{loginError}</div>}

          <button className="btn-login" onClick={handleLogin}>
            登录
          </button>

          <p className="login-foot">
            管理员账号 admin · 只读账号 member · 密码均为 123456
          </p>
        </div>
      </div>
    )
  }

  // 登录成功后的 3D 粒子特效开场，结束后回归族谱树
  if (showIntro) {
    return <ParticleIntro persons={data.persons} onDone={() => setShowIntro(false)} />
  }

  const handleSavePerson = (form) => {
    if (!canEdit) return
    setData((prev) => {
      const persons = [...prev.persons]
      const marriages = prev.marriages.map((m) => ({ ...m, children: [...m.children] }))
      if (form.id) {
        // 编辑
        const idx = persons.findIndex((p) => p.id === form.id)
        if (idx >= 0) persons[idx] = form
      } else {
        // 新增
        const newPerson = { ...form, id: genId() }
        persons.push(newPerson)

        // 建立父子连线：把新子女挂到父母所在的婚姻下
        let fatherId = form.fatherId || ''
        let motherId = form.motherId || ''

        // 若只填了父或母，自动补全配偶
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

        if (fatherId || motherId) {
          const marriage = marriages.find(
            (m) =>
              (fatherId && m.husbandId === fatherId) ||
              (motherId && m.wifeId === motherId)
          )
          if (marriage) {
            // 并入已有婚姻（父母本是一对）
            marriage.husbandId = marriage.husbandId || fatherId
            marriage.wifeId = marriage.wifeId || motherId
            if (!marriage.children.includes(newPerson.id)) {
              marriage.children.push(newPerson.id)
            }
          } else {
            // 新建婚姻
            marriages.push({
              id: 'm' + genId(),
              husbandId: fatherId || null,
              wifeId: motherId || null,
              children: [newPerson.id],
            })
          }
        }
      }
      return { ...prev, persons, marriages }
    })
    setEditingPerson(null)
    setShowAddForm(false)
    setAddChildPreset(null)
  }

  // 点击某节点后，为其添加子女：根据性别预填父/母，世代 +1
  const handleAddChild = (person) => {
    if (!canEdit || !person) return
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
    const id = pendingDelete
    if (!id) return
    setData((prev) => ({
      ...prev,
      persons: prev.persons.filter((p) => p.id !== id),
      marriages: prev.marriages
        .map((m) => ({ ...m, children: m.children.filter((c) => c !== id) }))
        .filter((m) => m.husbandId !== id && m.wifeId !== id),
    }))
    setSelectedId(null)
    setPendingDelete(null)
  }

  const cancelDelete = () => {
    setPendingDelete(null)
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>家族族谱</h1>
        <div className="header-actions">
          <input
            className="search-input"
            placeholder="搜索姓名…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {searchResults.length > 0 && search && (
            <div className="search-dropdown">
              {searchResults.map((p) => (
                <div
                  key={p.id}
                  className="search-item"
                  onClick={() => { setSelectedId(p.id); setSearch('') }}
                >
                  {p.name} · 第{p.generation}世
                </div>
              ))}
            </div>
          )}
          <span className={`role-badge ${canEdit ? 'role-admin' : 'role-viewer'}`}>
            {canEdit ? '管理员' : '只读'}
          </span>
          {canEdit && (
            <button className="btn-primary" onClick={() => setShowAddForm(true)}>
              + 新增人物
            </button>
          )}
          <button className="btn-logout" onClick={handleLogout}>
            退出登录
          </button>
        </div>
      </header>

      <div className="main">
        <div className="tree-area">
          {data.persons.length === 0 ? (
            <div className="empty-tree">
              <div className="empty-icon">🌳</div>
              <h3>你的族谱还是空的</h3>
              <p>点击右上角「+ 新增人物」，开始录入你的第一位家族成员</p>
              <button className="btn-primary" onClick={() => setShowAddForm(true)}>
                + 新增第一个人物
              </button>
            </div>
          ) : (
            <FamilyTree data={data} onSelectPerson={handleSelectPerson} />
          )}
        </div>

        {selectedPerson && (
          <PersonDetail
            person={selectedPerson}
            canEdit={canEdit}
            onClose={() => setSelectedId(null)}
            onEdit={(p) => setEditingPerson(p)}
            onDelete={handleDeletePerson}
            onAddChild={handleAddChild}
          />
        )}
      </div>

      {showAddForm && (
        <PersonForm
          persons={data.persons}
          preset={addChildPreset}
          onSave={handleSavePerson}
          onCancel={handleCancelForm}
        />
      )}

      {editingPerson && (
        <PersonForm
          person={editingPerson}
          persons={data.persons}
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
    </div>
  )
}
