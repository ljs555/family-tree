// 将族谱数据转换为 AntV G6 的图数据结构，并手动计算坐标
// 核心：夫妻同一层（y 相同、水平并排），子女在父母下方
// 布局单位是「家庭」（丈夫 + 妻子），未成婚的人作为单人家庭

export const NODE_W = 76
export const NODE_H = 40
const SPOUSE_GAP = 12 // 夫妻节点中心间距的额外间隔
const FAMILY_GAP = 32 // 家庭之间的水平间距
const GEN_GAP = 88 // 世代之间的垂直间距

export function buildGraphData(data) {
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

  // 3. 找根家庭
  const hasParent = {}
  Object.values(childrenOf).forEach((childFams) => {
    childFams.forEach((cf) => (hasParent[cf] = true))
  })
  const rootFamilies = families.filter((f) => !hasParent[f.id])

  // 4. 自底向上计算每个家庭子树宽度
  const subtreeWidth = {}

  function measure(famId) {
    const f = families.find((ff) => ff.id === famId)
    const selfW = (f.husbandId && f.wifeId) ? NODE_W * 2 + SPOUSE_GAP : NODE_W
    const childFams = childrenOf[famId] || []
    if (childFams.length === 0) {
      subtreeWidth[famId] = selfW
      return selfW
    }
    let w = 0
    childFams.forEach((cid) => (w += measure(cid)))
    w += FAMILY_GAP * (childFams.length - 1)
    subtreeWidth[famId] = Math.max(selfW, w)
    return subtreeWidth[famId]
  }
  rootFamilies.forEach((f) => measure(f.id))

  // 5. 自顶向下定位
  const famX = {}
  const famY = {}

  function place(famId, x, y) {
    famX[famId] = x
    famY[famId] = y
    const childFams = childrenOf[famId] || []
    if (childFams.length === 0) return
    let totalW = 0
    childFams.forEach((cid) => (totalW += subtreeWidth[cid]))
    totalW += FAMILY_GAP * (childFams.length - 1)
    let curX = x - totalW / 2
    childFams.forEach((cid) => {
      const cw = subtreeWidth[cid]
      place(cid, curX + cw / 2, y + GEN_GAP)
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

  // 6. 生成节点坐标
  data.persons.forEach((p) => {
    const fam = spouseFamily[p.id]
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
      },
    })
  })

  // 7. 整体平移，使内容从 (0,0) 开始（便于 autoFit 正确适配）
  const xs = nodes.map((n) => n.style.x)
  const ys = nodes.map((n) => n.style.y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  nodes.forEach((n) => {
    n.style.x = n.style.x - minX + 40
    n.style.y = n.style.y - minY + 40
  })

  // 7. 生成边
  data.marriages.forEach((m) => {
    if (m.husbandId && m.wifeId) {
      edges.push({
        id: `spouse-${m.id}`,
        source: m.husbandId,
        target: m.wifeId,
        data: { kind: 'spouse' },
      })
    }
  })
  // 8. 子女连线：从"夫妻正下方的连接点"引出，而不是从父亲节点中心引出。
  //    否则连线会从配偶（妻子）节点背后穿过，视觉上像划过了她的名字。
  const nodeX = {}
  const nodeY = {}
  nodes.forEach((n) => {
    nodeX[n.id] = n.style.x
    nodeY[n.id] = n.style.y
  })

  data.marriages.forEach((m) => {
    const children = (m.children || []).filter((c) => personById[c])
    if (!children.length) return
    const parents = [m.husbandId, m.wifeId].filter((pid) => pid && personById[pid])
    if (!parents.length) return
    // 连接点：x 取父母的中点，y 在父母节点下方 18px
    const anchorId = `anchor-${m.id}`
    const sumX = parents.reduce((acc, pid) => acc + nodeX[pid], 0)
    const maxY = Math.max(...parents.map((pid) => nodeY[pid]))
    nodes.push({
      id: anchorId,
      label: '',
      style: { x: sumX / parents.length, y: maxY + NODE_H / 2 + 18 },
      data: { isAnchor: true },
    })
    children.forEach((childId) => {
      edges.push({
        id: `child-${childId}-${m.id}`,
        source: anchorId,
        target: childId,
        data: { kind: 'child' },
      })
    })
  })

  return { nodes, edges, personById }
}
