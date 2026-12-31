import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { loadGraph } from './g6Loader'
import { buildGraphData, NODE_W, NODE_H } from './graphData'
import { printBook } from './printBook'

// 缩放范围：与 graph 的 zoomRange 保持一致，滚轮缩放时也用它做上下限
const ZOOM_MIN = 0.25
const ZOOM_MAX = 3

// 节点左侧的小头像（内联 SVG，白色小人压在浅色圆底上）。
// 用 data URI 而不是字体图标，缩放时不会糊，导出图片时也能一起画出。
const AVATAR_SRC =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">` +
      `<circle cx="9" cy="9" r="9" fill="#ffffff" fill-opacity="0.24"/>` +
      `<circle cx="9" cy="6.5" r="2.8" fill="#ffffff" fill-opacity="0.95"/>` +
      `<path d="M3.1 15.4C3.9 12.4 6.2 10.8 9 10.8s5.1 1.6 5.9 4.6z" fill="#ffffff" fill-opacity="0.95"/>` +
      `</svg>`
  )

// 算出所有节点的内容包围盒（图坐标系），用于自适应缩放
function getContentBBox(nodes) {
  if (!nodes.length) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  nodes.forEach((n) => {
    const x = n.style?.x ?? 0
    const y = n.style?.y ?? 0
    minX = Math.min(minX, x - NODE_W / 2)
    maxX = Math.max(maxX, x + NODE_W / 2)
    minY = Math.min(minY, y - NODE_H / 2)
    maxY = Math.max(maxY, y + NODE_H / 2)
  })
  return { minX, minY, maxX, maxY }
}

// 自适应视图：按画布尺寸算出能完整显示整棵树的缩放比例，再平移把内容居中。
// 说明：手动坐标 + 固定布局下 G6 的 fitView/fitCenter 不生效，所以自己算缩放和位移。
async function fitViewForScreen(graph, bbox, width, height) {
  if (!graph || !bbox || !width || !height) return
  const padding = 32
  const bw = bbox.maxX - bbox.minX
  const bh = bbox.maxY - bbox.minY
  if (!bw || !bh) return
  // 只缩小不放大（上限 1），避免人少时被拉得过大
  const zoom = Math.max(ZOOM_MIN, Math.min((width - padding * 2) / bw, (height - padding * 2) / bh, 1))
  await graph.zoomTo(zoom, false, [width / 2, height / 2])
  // getViewportByCanvas 只接受数组坐标 [x, y]
  const center = graph.getViewportByCanvas([(bbox.minX + bbox.maxX) / 2, (bbox.minY + bbox.maxY) / 2])
  await graph.translateBy([width / 2 - center[0], height / 2 - center[1]], false)
}

// 画布默认手势：拖动平移 + 双指缩放（滚轮缩放另见 handleWheel）
const DEFAULT_BEHAVIORS = [
  'drag-canvas',
  { type: 'zoom-canvas', trigger: ['pinch'], sensitivity: 0.6 },
]

const FamilyTree = forwardRef(function FamilyTree(
  { data, title = '族谱', onSelectPerson, landscape, onToggleLandscape, onChangeView, noViewSwitch },
  ref
) {
  const containerRef = useRef(null)
  const graphRef = useRef(null)
  // 记录画布当前渲染的是「哪一份数据 + 哪一套收起状态」，用于区分"首次创建"和"需要重排"
  const layoutRef = useRef({ data: null, collapsed: null })
  // 被收起的分支：这些人物本身仍然显示，但他们的后代整体隐藏（点节点下方的小徽标切换）
  const [collapsed, setCollapsed] = useState(() => new Set())
  // 收起/展开某个人的后代分支
  const toggleCollapse = (personId) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(personId)) next.delete(personId)
      else next.add(personId)
      return next
    })
  }
  // 画布的点击回调只在挂载时绑定一次，用 ref 取到最新的切换函数，避免闭包拿到旧函数
  const toggleCollapseRef = useRef(toggleCollapse)
  toggleCollapseRef.current = toggleCollapse
  // 搜索定位：需要展开祖先分支时先记下来，等重排完成后再居中高亮
  const pendingFocusRef = useRef(null)
  const highlightTimerRef = useRef(null)
  useEffect(() => () => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
  }, [])

  // 把某个节点居中、放大到能看清的倍数，并闪一下橙色高亮
  const centerAndHighlight = (graph, personId) => {
    const el = containerRef.current
    const node = graph?.getNodeData?.(personId)
    if (!el || !node?.style) return
    const w = el.clientWidth
    const h = el.clientHeight
    // 桌面上人物详情弹窗会盖住画布正中，所以把目标人物放到偏右的位置，
    // 保证"弹窗打开的同时"还能看到被高亮的那个人；窄屏（手机上弹窗几乎占满）就正常居中。
    const anchorX = w >= 620 ? w * 0.76 : w / 2
    const anchorY = w >= 620 ? h * 0.5 : h * 0.42
    // 整棵树缩得很小时先放大到 0.9；本来就放大了就保持用户的倍数
    const zoom = Math.min(ZOOM_MAX, Math.max(graph.getZoom(), 0.9))
    try {
      graph.zoomTo(zoom, false, [anchorX, anchorY])
      const p = graph.getViewportByCanvas([node.style.x, node.style.y])
      graph.translateBy([anchorX - p[0], anchorY - p[1]], false)
      graph.setElementState(personId, ['highlight'])
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
      // 高亮持续 6 秒：关掉详情弹窗后还能一眼看到刚才定位的是谁
      highlightTimerRef.current = setTimeout(() => {
        try {
          graph.setElementState(personId, [])
        } catch (e) {
          // 画布可能已销毁，忽略
        }
      }, 6000)
    } catch (e) {
      console.warn('focus person warn', e)
    }
  }

  // 搜索定位（App 的搜索框和横屏全屏里的搜索框共用）：
  // 被收起的祖先分支先自动展开，再居中 + 高亮
  const focusPersonLocally = (personId) => {
      const graph = graphRef.current
      if (!graph || !containerRef.current) return false
      const persons = data?.persons || []
      const marriages = data?.marriages || []
      const byId = new Map(persons.map((p) => [p.id, p]))
      // 找某个人的父母：先看挂在谁的婚姻下面，再看人物自身的 fatherId / motherId
      const parentsOf = (id) => {
        const m = marriages.find((mm) => (mm.children || []).includes(id))
        const fid = m?.husbandId || byId.get(id)?.fatherId
        const mid = m?.wifeId || byId.get(id)?.motherId
        return [fid, mid].filter(Boolean)
      }
      // 沿着祖先链往上走，收集所有「被收起」的祖先
      const toExpand = []
      const seen = new Set([personId])
      const queue = [personId]
      while (queue.length) {
        const cur = queue.shift()
        parentsOf(cur).forEach((pid) => {
          if (seen.has(pid)) return
          seen.add(pid)
          if (collapsed.has(pid)) toExpand.push(pid)
          queue.push(pid)
        })
      }
      // 本人被收起（后代被隐藏）时也展开自己，保证定位后能看到子女
      if (collapsed.has(personId) && !toExpand.includes(personId)) toExpand.push(personId)

      if (toExpand.length) {
        setCollapsed((prev) => {
          const next = new Set(prev)
          toExpand.forEach((id) => next.delete(id))
          return next
        })
        // 重排完成后在增量更新 effect 里再居中
        pendingFocusRef.current = personId
        return true
      }
      requestAnimationFrame(() => centerAndHighlight(graph, personId))
      return true
  }

  // 把方法暴露给 App（顶栏搜索框用）
  useImperativeHandle(ref, () => ({ focusPerson: focusPersonLocally }))

  // 横屏全屏里的搜索：同样是姓名 / 字辈，回车定位 + 弹详情
  const [quickQuery, setQuickQuery] = useState('')
  const [quickHint, setQuickHint] = useState('')
  useEffect(() => {
    if (!quickHint) return
    const timer = setTimeout(() => setQuickHint(''), 2800)
    return () => clearTimeout(timer)
  }, [quickHint])

  const handleQuickLocate = () => {
    const kw = quickQuery.trim()
    if (!kw) return
    const persons = data?.persons || []
    const list = persons.filter((p) => (p.name || '').includes(kw) || (p.zi || '').includes(kw))
    if (!list.length) {
      setQuickHint('没有找到「' + kw + '」，可以试试名字或字辈里的字')
      return
    }
    const target = list.find((p) => p.name === kw) || list[0]
    setQuickHint(list.length > 1 ? '共 ' + list.length + ' 人匹配，已定位「' + target.name + '」' : '')
    setQuickQuery('')
    focusPersonLocally(target.id)
    onSelectPerson?.(target.id) // 横屏下详情是只读的，正好用来核对
  }

  const [err, setErr] = useState(null)
  // G6 是按需加载的，加载完成、画布建好之后才置 true（用于显示加载提示、触发首次数据同步）
  const [ready, setReady] = useState(false)
  // 导出/打印的提示文案，2.6 秒后自动消失
  const [toast, setToast] = useState('')

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 2600)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!containerRef.current) return

    let graph
    let handleResize
    let handleWheel
    let resizeObserver
    let revealTimer
    let pendingClick = null // 单击延后执行用的定时器（用来区分单击 / 双击）
    let disposed = false

    layoutRef.current = { data, collapsed } // 首次创建用的就是这份数据与收起状态

    // G6 不在首屏加载，这里先把引擎下载下来（同一页面只会下载一次），再建画布
    const setup = async () => {
    let Graph
    try {
      Graph = await loadGraph()
    } catch (e) {
      console.error('画布引擎加载失败:', e)
      setErr('画布加载失败，请检查网络后刷新页面重试')
      return
    }
    if (disposed || !containerRef.current) return

    try {
      const { nodes, edges } = buildGraphData(data, { collapsed })
      // 内容包围盒（用于渲染后的自适应缩放）
      const bbox = getContentBBox(nodes)

      // 移动端检测：手机降低设备像素比 + 关闭节点阴影，提升缩放流畅度
      const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || containerRef.current.clientWidth < 520


      graph = new Graph({
        container: containerRef.current,
        width: containerRef.current.clientWidth,
        height: containerRef.current.clientHeight,
        // DPR：移动端用 1.5 折中（兼顾文字清晰度与缩放流畅度），桌面端最高 2
        devicePixelRatio: isMobile ? 1.5 : Math.min(window.devicePixelRatio || 2, 2),
        data: { nodes, edges },
        layout: {
          type: 'fixed-layout',
        },
        node: {
          type: 'rect',
          animation: { enter: false },
          state: {
            // 搜索定位时的高亮：橙色描边 + 光晕，2.4 秒后自动取消
            highlight: {
              stroke: '#ff8a3d',
              lineWidth: 4,
              shadowColor: 'rgba(255,138,61,0.55)',
              shadowBlur: 20,
            },
          },
          style: {
            size: [NODE_W, NODE_H],
            radius: 10,
            labelText: (d) => d.data?.name ?? d.label ?? d.id,
            labelFill: '#fff',
            // 手机端字号略大、字重更粗，提升文字清晰度
            labelFontSize: isMobile ? 14 : 13,
            labelFontWeight: 600,
            labelPlacement: 'center',
            // 左侧留出头像位置，名字整体右移一点
            labelOffsetX: 9,
            // 男性：蓝色渐变；女性：粉色渐变（l(90) 表示自上而下）
            fill: (d) =>
              d.data?.gender === '女'
                ? 'l(90) 0:#f887ab 1:#ea4f88'
                : 'l(90) 0:#69a4fb 1:#2f74e6',
            // 被收起的分支：描边改成橙色、加粗一点，一眼能看出这里还藏着后代
            stroke: (d) => (d.data?.collapsed ? '#ff8a3d' : 'rgba(255,255,255,0.75)'),
            lineWidth: (d) => (d.data?.collapsed ? 2.5 : 1.5),
            // 左侧圆形小人头像
            iconSrc: AVATAR_SRC,
            iconWidth: 18,
            iconHeight: 18,
            iconX: -30,
            iconY: -9,
            // 移动端关闭阴影，桌面端保留（阴影在缩放重绘时开销较大）
            shadowColor: isMobile ? 'transparent' : 'rgba(47,116,230,0.28)',
            shadowBlur: isMobile ? 0 : 10,
            shadowOffsetY: isMobile ? 0 : 3,
            cursor: 'pointer',
          },
        },
        edge: {
          type: 'polyline',
          animation: { enter: false },
          style: {
            stroke: (d) => (d.data?.kind === 'spouse' ? '#c3d6ee' : '#9bbcdf'),
            lineWidth: (d) => (d.data?.kind === 'spouse' ? 1.6 : 1.4),
            endArrow: (d) =>
              d.data?.kind === 'spouse' ? false : { size: 7, fill: '#9bbcdf' },
            radius: (d) => (d.data?.kind === 'child' ? 12 : 0),
          },
        },
        behaviors: DEFAULT_BEHAVIORS,
        // 限制缩放范围，避免放大到过大导致重绘开销剧增、卡顿
        zoomRange: [ZOOM_MIN, ZOOM_MAX],
        // 移动端开启更高性能的渲染：关闭阴影等（在 node 配置里已按 isMobile 处理）
      })

      // 单击 = 打开人物详情；双击 = 收起 / 展开该分支（不再画「−」徽标，彻底避免点不中）。
      // 单击要延后 300ms 左右再执行，留出"第二下点击"的判定时间，
      // 否则双击会先弹一次人物详情再收起分支。
      graph.on('node:click', (evt) => {
        const id = evt.target.id
        if (pendingClick && pendingClick.id === id) {
          // 同一个节点连着点两下：判定为双击，取消待执行的"打开详情"
          clearTimeout(pendingClick.timer)
          pendingClick = null
          toggleCollapseRef.current?.(id)
          return
        }
        if (pendingClick) clearTimeout(pendingClick.timer)
        pendingClick = {
          id,
          timer: setTimeout(
            () => {
              pendingClick = null
              onSelectPerson?.(id)
            },
            isMobile ? 320 : 300
          ),
        }
      })

      // 鼠标滚轮缩放：以鼠标所在位置为缩放中心，指数步长让每一格滚轮的缩放幅度一致
      handleWheel = (e) => {
        e.preventDefault()
        const rect = containerRef.current.getBoundingClientRect()
        const current = graph.getZoom()
        // deltaY > 0（向下滚）→ 缩小；系数 0.0015 时一格滚轮约放大/缩小 16%
        const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, current * Math.exp(-e.deltaY * 0.0015)))
        if (next === current) return
        // 注意：G6 的缩放中心 origin 必须是数组 [x, y]（内部按 [0]/[1] 取值），传对象会得到 NaN
        graph.zoomTo(next, false, [e.clientX - rect.left, e.clientY - rect.top])
      }
      containerRef.current.addEventListener('wheel', handleWheel, { passive: false })

      // 先隐藏画布，等"自适应缩放 + 居中"算完再淡入。
      // 否则会先以 100% 缩放画出半棵树，再瞬间跳到适配视图 —— 视觉上就是"闪一下"。
      const container = containerRef.current
      container.style.opacity = '0'

      const reveal = () => {
        if (containerRef.current) containerRef.current.style.opacity = '1'
        setReady(true)
      }
      graph.render().then(async () => {
        graphRef.current = graph
        await fitViewForScreen(graph, bbox, container.clientWidth, container.clientHeight)
        reveal()
      }).catch((e) => {
        console.warn('render/fitView warn', e)
        reveal()
      })
      // 兜底：万一渲染回调异常，400ms 后也一定显示出来，避免画布一直透明
      revealTimer = setTimeout(reveal, 400)

      handleResize = () => {
        if (containerRef.current) {
          const w = containerRef.current.clientWidth
          const h = containerRef.current.clientHeight
          graph.setSize(w, h)
          // 尺寸变化后重新适配视图
          fitViewForScreen(graph, bbox, w, h).catch((e) => console.warn('fitView warn', e))
        }
      }
      window.addEventListener('resize', handleResize)

      // 监听容器尺寸变化（手机旋转、详情面板展开等场景）
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          handleResize()
        })
        resizeObserver.observe(containerRef.current)
      }
    } catch (e) {
      console.error('FamilyTree render error:', e)
      setErr(String(e?.stack || e?.message || e))
    }
    }
    setup()

    return () => {
      disposed = true
      if (revealTimer) clearTimeout(revealTimer)
      if (pendingClick) clearTimeout(pendingClick.timer)
      if (resizeObserver) resizeObserver.disconnect()
      if (handleResize) window.removeEventListener('resize', handleResize)
      if (handleWheel && containerRef.current) {
        containerRef.current.removeEventListener('wheel', handleWheel)
      }
      if (graph) graph.destroy()
      graphRef.current = null
    }
    // 只在挂载时创建一次画布；数据变化由下面的增量更新 effect 处理，
    // 避免"新增子女/配偶后整棵树被销毁重建"造成的闪屏
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 数据变化（新增子女、添加配偶、编辑、删除…）或收起/展开分支时，
  // 在原画布上更新数据并重新适配视图（不销毁重建，所以不会闪）
  useEffect(() => {
    const graph = graphRef.current
    const el = containerRef.current
    if (!graph || !el) return
    // 数据和收起状态都没变（例如父组件只是重新渲染），不需要重排
    if (layoutRef.current.data === data && layoutRef.current.collapsed === collapsed) return
    layoutRef.current = { data, collapsed }
    try {
      const { nodes, edges } = buildGraphData(data, { collapsed })
      const bbox = getContentBBox(nodes)
      graph.setData({ nodes, edges })
      graph.render().then(async () => {
        if (graphRef.current !== graph || !containerRef.current) return
        try {
          await fitViewForScreen(graph, bbox, containerRef.current.clientWidth, containerRef.current.clientHeight)
        } catch (e) {
          console.warn('fitView warn', e)
        }
        // 搜索定位：刚才为了看到目标人物展开了分支，重排完再把镜头对到他身上
        const pending = pendingFocusRef.current
        if (pending) {
          pendingFocusRef.current = null
          centerAndHighlight(graph, pending)
        }
      }).catch((e) => console.warn('re-render warn', e))
    } catch (e) {
      console.warn('FamilyTree update warn', e)
    }
  }, [data, collapsed, ready])

  // 导出图片：先把画布"放大重绘"成高分辨率再截图。
  // 原因：人一多，自适应缩放会把整棵树压得很小，此时按屏幕尺寸截图，
  // 像素本来就不够，放大看必然发糊。这里按内容规模临时放大 2~5 倍，
  // 导出高清图：把画布尺寸改成"和内容同比例"，再放大重绘一遍后截图。
  // 关键点：不再沿用屏幕画布的宽高比（那样人多时上下全是空白、内容只占很小一块），
  // 而是按内容包围盒的比例决定输出尺寸，让像素几乎全部用在树上；放大倍数同时受
  // zoomRange（最大 3 倍）与总像素上限（约 4000 万）约束，避免内存爆掉。
  const buildPaperImage = async () => {
    const graph = graphRef.current
    const el = containerRef.current
    if (!graph || !el) throw new Error('画布还未就绪')

    const { nodes } = buildGraphData(data, { collapsed })
    const bbox = getContentBBox(nodes)
    if (!bbox) throw new Error('当前没有可导出的内容')

    const baseW = el.clientWidth
    const baseH = el.clientHeight
    const bw = bbox.maxX - bbox.minX
    const bh = bbox.maxY - bbox.minY
    if (!bw || !bh) throw new Error('当前没有可导出的内容')

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const PAD = 40 // 导出图四周留白（CSS 像素）
    const TARGET_LONG_SIDE = 3000 // 内容长边目标像素（设备像素）
    // 上限必须保守：画布实际像素 = CSS 尺寸 × devicePixelRatio，
    // 面积过大时浏览器会直接丢弃 GPU 纹理甚至整页崩溃（表现为"导出后卡在加载页"）
    const MAX_SIDE = 4096 // 单边上限（CSS 像素）
    const MAX_AREA = 8e6 // 像素面积上限（按 2 倍 DPR 估算，约 4096×1953）

    // 放大倍数：内容长边尽量达到目标像素，至少 1 倍，最多 2 倍（降低爆内存风险）
    let scale = TARGET_LONG_SIDE / (Math.max(bw, bh) * Math.max(dpr, 1))
    scale = Math.max(1, Math.min(2, ZOOM_MAX, scale))

    let outW = Math.round(bw * scale) + PAD * 2
    let outH = Math.round(bh * scale) + PAD * 2
    // 单边超限 / 面积超限时等比缩小
    const kSide = Math.min(1, MAX_SIDE / Math.max(outW, outH))
    const kArea = Math.min(1, Math.sqrt(MAX_AREA / (outW * outH * 4)))
    const k = Math.min(kSide, kArea)
    if (k < 1) {
      outW = Math.max(320, Math.round(outW * k))
      outH = Math.max(320, Math.round(outH * k))
      scale = Math.max(0.6, scale * k)
    }

    let dataURL
    try {
      graph.setSize(outW, outH)
      // 按 exportScale 精确缩放（不能用 fitViewForScreen，它最多只放大到 1 倍）
      await graph.zoomTo(scale, false, [outW / 2, outH / 2])
      const center = graph.getViewportByCanvas([(bbox.minX + bbox.maxX) / 2, (bbox.minY + bbox.maxY) / 2])
      await graph.translateBy([outW / 2 - center[0], outH / 2 - center[1]], false)
      // 等两帧，确保放大后的重绘完成再截图
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      dataURL = await graph.toDataURL()
    } catch (err) {
      // 大图可能超出浏览器限制而失败：退回按 1 倍导出一次，保证有结果、不拖垮页面
      try {
        outW = Math.min(MAX_SIDE, Math.max(320, Math.round(bw) + PAD * 2))
        outH = Math.min(MAX_SIDE, Math.max(320, Math.round(bh) + PAD * 2))
        graph.setSize(outW, outH)
        await graph.zoomTo(1, false, [outW / 2, outH / 2])
        const c2 = graph.getViewportByCanvas([(bbox.minX + bbox.maxX) / 2, (bbox.minY + bbox.maxY) / 2])
        await graph.translateBy([outW / 2 - c2[0], outH / 2 - c2[1]], false)
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        dataURL = await graph.toDataURL()
      } catch (e2) {
        throw new Error('图片尺寸过大，导出失败，请先收起部分分支后再试')
      }
    } finally {
      // 无论成功失败都还原到原尺寸与自适应视图
      try {
        graph.setSize(baseW, baseH)
        await fitViewForScreen(graph, bbox, baseW, baseH)
      } catch (e) {
        // 还原失败不影响导出结果
      }
    }

    const img = new Image()
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = () => reject(new Error('画布转图片失败'))
      img.src = dataURL
    })
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#f6fbff' // 与族谱画布一致的浅蓝底色（画布本身是透明的）
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0)
    // 标记是否因为尺寸上限被压缩过：过大的族谱建议先收起分支再导出
    canvas.capped = k < 1
    return canvas
  }

  // 导出：下载当前视图的 PNG（高清：临时放大画布重绘后再截图）
  const handleExport = async () => {
    try {
      setToast('正在生成高清图片…')
      // 让提示先渲染出来，再开始放大重绘（放大期间画面会短暂变化）
      await new Promise((r) => setTimeout(r, 30))
      const canvas = await buildPaperImage()
      const link = document.createElement('a')
      link.download = `族谱-${new Date().toISOString().slice(0, 10)}.png`
      link.href = canvas.toDataURL('image/png')
      link.click()
      setToast(
        canvas.capped
          ? `已导出 PNG（${canvas.width}×${canvas.height}），内容过大已按上限导出，收起部分分支会更清晰`
          : `已导出 PNG（${canvas.width}×${canvas.height}）`
      )
    } catch (e) {
      setToast(`导出失败：${e?.message || e}`)
    }
  }

  // 打印：按「世」分节的谱书版式（A4 纵向，内容自然流式排满整页再续下一页），不再是整张图缩放
  const handlePrint = async () => {
    const model = {
      title,
      persons: data?.persons || [],
      marriages: data?.marriages || [],
    }
    // 手机端：浏览器基本会忽略 window.print()，所以直接生成 PDF 文件下载
    const isMobile =
      /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
    if (isMobile) {
      try {
        setToast('正在生成 PDF…')
        // 先让提示渲染出来，再做耗时的绘制（人多时会有几百毫秒）
        await new Promise((r) => setTimeout(r, 30))
        // 按需加载 PDF 模块（含 jsPDF），不占用首屏体积
        const { saveBookPdf } = await import('./printPdf')
        const pages = saveBookPdf(model)
        setToast(`已生成 PDF（${pages} 页），请在下载列表里打开`)
      } catch (e) {
        setToast(`生成 PDF 失败：${e?.message || e}`)
      }
      return
    }
    try {
      printBook(model)
      setToast('已生成谱书版式（按世分节、整页排满），正在打开打印预览')
    } catch (e) {
      setToast(`打印失败：${e?.message || e}`)
    }
  }

  return (
    <div
      ref={containerRef}
      className="tree-canvas"
      style={{ width: '100%', height: '100%', position: 'relative', transition: 'opacity 0.18s ease' }}
    >
      {err && (
        <div style={{ position: 'absolute', top: 0, left: 0, background: '#fee', color: '#c00', padding: 12, fontSize: 12, whiteSpace: 'pre-wrap' }}>
          {err}
        </div>
      )}
      {/* G6 是按需加载的，第一次进画布时会有短暂等待，给个居中提示 */}
      {!err && !ready && <div className="tree-loading">正在加载族谱画布…</div>}
      {/* 有分支被收起时，左上角给一个一键展开的入口 */}
      {!err && collapsed.size > 0 && (
        <button className="collapse-chip" onClick={() => setCollapsed(new Set())} title="展开所有被收起的后代分支">
          已收起 {collapsed.size} 个分支 · 展开全部
        </button>
      )}
      {!err && (
        <>
          {/* 画布顶部浮层：只保留右上角的树形 / 列表视图切换（只读分享页不需要） */}
          {!noViewSwitch && <div className="canvas-topbar">
            {/* 横屏全屏会盖住顶栏（连同顶栏的搜索框），所以这里单独给一份搜索 */}
            {landscape && (
              <div className="landscape-search">
                <input
                  className="landscape-search-input"
                  placeholder="搜索姓名 / 字辈，回车定位"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleQuickLocate()
                  }}
                  aria-label="搜索族谱成员并定位"
                />
                {quickHint && <div className="landscape-search-hint">{quickHint}</div>}
              </div>
            )}
            <div className="canvas-views">
              <button className="view-btn active" onClick={() => onChangeView?.('tree')}>
                树形视图
              </button>
              <button className="view-btn" onClick={() => onChangeView?.('list')}>
                列表视图
              </button>
            </div>
          </div>}

          {/* 画布右下角：横屏全屏 / 导出图片 / 打印（备份、恢复、撤销已移到左侧导航栏） */}
          <div className="tree-tools">
            <button className="tree-tool" onClick={onToggleLandscape} title="把族谱树旋转成横屏铺满屏幕">
              {landscape ? '退出横屏' : '横屏全屏'}
            </button>
            <button className="tree-tool" onClick={handleExport} title="把当前视图保存为 PNG 图片">
              导出图片
            </button>
            <button className="tree-tool" onClick={handlePrint} title="按 A4 横向打印">
              打印
            </button>
          </div>
        </>
      )}
      {toast && <div className="tree-toast">{toast}</div>}
    </div>
  )
})

export default FamilyTree
