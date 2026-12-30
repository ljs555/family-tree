// 将族谱数据转换为 AntV G6 的图数据结构，并手动计算坐标
// 核心：夫妻同一层（y 相同、水平并排），子女在父母下方
// 布局单位是「家庭」（丈夫 + 妻子），未成婚的人作为单人家庭

export const NODE_W = 96
export const NODE_H = 38
const SPOUSE_GAP = 12 // 夫妻节点中心间距的额外间隔
const FAMILY_GAP = 32 // 家庭之间的水平间距
const GEN_GAP = 88 // 世代之间的垂直间距

// options.collapsed：被"收起"的人物 id 集合。被收起的人仍然显示，
// 但其所有后代（子女、孙辈……）整体隐藏，布局只按剩下的主干计算，所以画面会明显变窄。
export function buildGraphData(data, options = {}) {
  const collapsed = options.collapsed instanceof Set ? options.collapsed : new Set(options.collapsed || [])
  const nodes = []
  const edges = []
  const personById = {}
  data.persons.forEach((p) => (personById[p.id] = p))

  // 1. 建立婚姻家庭
  const families = []
  const spouseFamily = {} // personId -> family（作为丈夫或妻子所属）

  data.marriages.forEach((m) => {
    const members = [m.husbandId, m.wifeId].filter(Boolean)
    const gen = members.length
      ? Math.min(...members.map((pid) => personById[pid]?.generation || 1))
      : 1
    const fam = {
      id: m.id,
      husbandId: m.husbandId || null,
      wifeId: m.wifeId || null,
      children: m.children || [],
      generation: gen,
    }
    families.push(fam)
    members.forEach((pid) => (spouseFamily[pid] = fam))
  })

  // 未成婚的人，作为单人家庭
  data.persons.forEach((p) => {
    if (!spouseFamily[p.id]) {
      const fam = {
        id: `single-${p.id}`,
        husbandId: p.gender === '男' ? p.id : null,
        wifeId: p.gender === '女' ? p.id : null,
        children: [],
        generation: p.generation || 1,
      }
      families.push(fam)
      spouseFamily[p.id] = fam
    }
  })

  // 2. 建立"家庭 -> 子家庭"的树关系
  const childrenOf = {} // familyId -> [childFamilyId]
  families.forEach((f) => (childrenOf[f.id] = []))

  families.forEach((f) => {
    f.children.forEach((childId) => {
      const childFam = spouseFamily[childId]
      if (childFam && childFam.id !== f.id && !childrenOf[f.id].includes(childFam.id)) {
        childrenOf[f.id].push(childFam.id)
      }
    })
  })

  // 2.1 兼容只在人物上写了 fatherId / motherId、却没写进 marriages.children 的数据：
  // 把这类人物补挂到父母所在家庭下，否则他会被当成“根家庭”排到最上面一排，
  // 还会拉出一条横穿画面的长连线
  data.persons.forEach((p) => {
    const parentId = p.fatherId || p.motherId
    if (!parentId) return
    const parentFam = spouseFamily[parentId]
    const childFam = spouseFamily[p.id]
    if (!parentFam || !childFam || parentFam.id === childFam.id) return
    if (!childrenOf[parentFam.id].includes(childFam.id)) {
      childrenOf[parentFam.id].push(childFam.id)
    }
  })

  // 2.2 计算"被收起"的后代家庭：从每个被收起的人的子家庭出发，整棵子树都隐藏
  const hiddenFamilies = new Set()
  collapsed.forEach((pid) => {
    const fam = spouseFamily[pid]
    if (!fam) return
    const stack = [...(childrenOf[fam.id] || [])]
    while (stack.length) {
      const fid = stack.pop()
      if (hiddenFamilies.has(fid)) continue
      hiddenFamilies.add(fid)
      ;(childrenOf[fid] || []).forEach((cid) => stack.push(cid))
    }
  })

  // 只保留没被隐藏的子家庭，布局（量宽度、定位）都基于它
  const kids = (famId) => (childrenOf[famId] || []).filter((cid) => !hiddenFamilies.has(cid))

  // 每个家庭展示的人数（用于统计"收起后一共隐藏了多少人"）
  const famPersonCount = {}
  families.forEach((f) => {
    famPersonCount[f.id] = (f.husbandId ? 1 : 0) + (f.wifeId ? 1 : 0)
  })
  const collapsedHidden = {} // 人物 id -> 被其收起隐藏的人数
  collapsed.forEach((pid) => {
    const fam = spouseFamily[pid]
    if (!fam) return
    let count = 0
    const stack = [...(childrenOf[fam.id] || [])]
    const seen = new Set()
    while (stack.length) {
      const fid = stack.pop()
      if (seen.has(fid)) continue
      seen.add(fid)
      count += famPersonCount[fid] || 0
      ;(childrenOf[fid] || []).forEach((cid) => stack.push(cid))
    }
    collapsedHidden[pid] = count
  })

  // 3. 找根家庭（被隐藏的家庭不算根）
  const hasParent = {}
  Object.values(childrenOf).forEach((childFams) => {
    childFams.forEach((cf) => {
      if (!hiddenFamilies.has(cf)) hasParent[cf] = true
    })
  })
  const rootFamilies = families.filter((f) => !hiddenFamilies.has(f.id) && !hasParent[f.id])

  // 4. 自底向上计算每个家庭子树宽度
  const subtreeWidth = {}

  function measure(famId, seen = new Set()) {
    // 数据异常（互为父母）时防止无限递归
    if (seen.has(famId)) return 0
    seen.add(famId)
    const f = families.find((ff) => ff.id === famId)
    const selfW = (f.husbandId && f.wifeId) ? NODE_W * 2 + SPOUSE_GAP : NODE_W
    const childFams = kids(famId)
    if (childFams.length === 0) {
      subtreeWidth[famId] = selfW
      return selfW
    }
    let w = 0
    childFams.forEach((cid) => (w += measure(cid, seen)))
    w += FAMILY_GAP * (childFams.length - 1)
    subtreeWidth[famId] = Math.max(selfW, w)
    return subtreeWidth[famId]
  }
  rootFamilies.forEach((f) => measure(f.id))

  // 5. 自顶向下定位
  const famX = {}
  const famY = {}

  function place(famId, x, y, seen = new Set()) {
    if (seen.has(famId)) return
    seen.add(famId)
    famX[famId] = x
    famY[famId] = y
    const childFams = kids(famId)
    if (childFams.length === 0) return
    let totalW = 0
    childFams.forEach((cid) => (totalW += subtreeWidth[cid] || 0))
    totalW += FAMILY_GAP * (childFams.length - 1)
    let curX = x - totalW / 2
    childFams.forEach((cid) => {
      const cw = subtreeWidth[cid] || 0
      place(cid, curX + cw / 2, y + GEN_GAP, seen)
      curX += cw + FAMILY_GAP
    })
  }

  let totalRootW = 0
  rootFamilies.forEach((f) => (totalRootW += subtreeWidth[f.id]))
  totalRootW += FAMILY_GAP * (rootFamilies.length - 1)
  let curRootX = 0
  rootFamilies.forEach((f) => {
    place(f.id, curRootX + subtreeWidth[f.id] / 2, 0)
    curRootX += subtreeWidth[f.id] + FAMILY_GAP
  })

  // 6. 生成节点坐标（被收起分支里的人不生成节点）
  data.persons.forEach((p) => {
    const fam = spouseFamily[p.id]
    if (fam && hiddenFamilies.has(fam.id)) return
    let x = 0
    let y = 0
    if (fam) {
      const isWife = fam.wifeId === p.id && fam.husbandId !== p.id
      const cx = famX[fam.id]
      if (fam.husbandId && fam.wifeId) {
        const offset = (NODE_W + SPOUSE_GAP) / 2
        x = isWife ? cx + offset : cx - offset
      } else {
        x = cx
      }
      y = famY[fam.id]
    }

    // 折叠按钮只挂在夫妻里的"代表"身上（优先丈夫），避免夫妻两人都出现一个按钮
    const badgeOwner = fam ? fam.husbandId || fam.wifeId : null
    const hiddenCount = collapsedHidden[p.id] || 0
    const hasKids = fam ? kids(fam.id).length > 0 : false

    nodes.push({
      id: p.id,
      label: p.name,
      style: { x, y },
      data: {
        name: p.name,
        gender: p.gender,
        birth: p.birth,
        death: p.death,
        generation: p.generation,
        zi: p.zi,
        note: p.note,
        full: p,
        // 能否收起 / 是否已收起 / 收起后隐藏了多少人（画布上的小徽标用这几个字段）
        collapsible: !!fam && badgeOwner === p.id && (hasKids || hiddenCount > 0),
        collapsed: collapsed.has(p.id),
        hiddenCount,
      },
    })
  })

  // 全部被隐藏时直接返回空图，避免下面的 Math.min 取到 Infinity
  if (!nodes.length) return { nodes, edges, personById }

  // 7. 整体平移，使内容从 (0,0) 开始（便于 autoFit 正确适配）
  const xs = nodes.map((n) => n.style.x)
  const ys = nodes.map((n) => n.style.y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  nodes.forEach((n) => {
    n.style.x = n.style.x - minX + 40
    n.style.y = n.style.y - minY + 40
  })

  // 7. 生成边（两端都被隐藏的连线不生成，否则会冒出没有节点的"孤儿"线）
  const visibleIds = new Set(nodes.map((n) => n.id))
  data.marriages.forEach((m) => {
    if (m.husbandId && m.wifeId && visibleIds.has(m.husbandId) && visibleIds.has(m.wifeId)) {
      edges.push({
        id: `spouse-${m.id}`,
        source: m.husbandId,
        target: m.wifeId,
        data: { kind: 'spouse' },
      })
    }
  })
  const childToParent = {}
  data.marriages.forEach((m) => {
    ;(m.children || []).forEach((c) => {
      childToParent[c] = m.husbandId || m.wifeId
    })
  })
  Object.keys(childToParent).forEach((childId) => {
    const parentId = childToParent[childId]
    if (parentId && visibleIds.has(childId) && visibleIds.has(parentId)) {
      edges.push({
        id: `child-${childId}-${parentId}`,
        source: parentId,
        target: childId,
        data: { kind: 'child' },
      })
    }
  })

  return { nodes, edges, personById }
}
