import { useEffect, useRef, useState } from 'react'
import { Graph, register, ExtensionCategory, BaseLayout } from '@antv/g6'
import { buildGraphData, NODE_W, NODE_H } from './graphData'

// 缩放范围：与 graph 的 zoomRange 保持一致，滚轮缩放时也用它做上下限
const ZOOM_MIN = 0.25
const ZOOM_MAX = 3

// 自定义"固定坐标"布局：直接把节点数据里已有的 style.x / style.y 原样返回。
// 坐标已在 buildGraphData 里算好（夫妻同层并排）。
class FixedLayout extends BaseLayout {
  id = 'fixed-layout'

  async execute(data) {
    const { nodes = [] } = data
    return {
      nodes: nodes.map((node) => ({
        id: node.id,
        style: {
          x: node.style?.x ?? 0,
          y: node.style?.y ?? 0,
        },
      })),
      edges: (data.edges || []).map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
      })),
    }
  }
}

register(ExtensionCategory.LAYOUT, 'fixed-layout', FixedLayout)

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

export default function FamilyTree({ data, onSelectPerson, landscape, onToggleLandscape }) {
  const containerRef = useRef(null)
  const graphRef = useRef(null)
  const [err, setErr] = useState(null)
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

    try {
      const { nodes, edges } = buildGraphData(data)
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
          style: {
            size: [76, 40],
            radius: 8,
            labelText: (d) => d.data?.name ?? d.label ?? d.id,
            labelFill: '#fff',
            // 手机端字号略大、字重更粗，提升文字清晰度
            labelFontSize: isMobile ? 14 : 13,
            labelFontWeight: 700,
            labelPlacement: 'center',
            fill: (d) => (d.data?.gender === '女' ? '#e0568a' : '#4a7ee0'),
            stroke: '#fff',
            lineWidth: 2,
            // 移动端关闭阴影，桌面端保留（阴影在缩放重绘时开销较大）
            shadowColor: isMobile ? 'transparent' : 'rgba(0,0,0,0.15)',
            shadowBlur: isMobile ? 0 : 6,
            shadowOffsetY: isMobile ? 0 : 2,
            cursor: 'pointer',
          },
        },
        edge: {
          type: 'polyline',
          animation: { enter: false },
          style: {
            stroke: (d) => (d.data?.kind === 'spouse' ? '#f0a020' : '#8aa2c8'),
            lineWidth: (d) => (d.data?.kind === 'spouse' ? 2 : 1.5),
            endArrow: (d) => (d.data?.kind === 'spouse' ? false : true),
            radius: (d) => (d.data?.kind === 'child' ? 10 : 0),
          },
        },
        behaviors: DEFAULT_BEHAVIORS,
        // 限制缩放范围，避免放大到过大导致重绘开销剧增、卡顿
        zoomRange: [ZOOM_MIN, ZOOM_MAX],
        // 移动端开启更高性能的渲染：关闭阴影等（在 node 配置里已按 isMobile 处理）
      })

      graph.on('node:click', (evt) => {
        onSelectPerson?.(evt.target.id)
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

      graph.render()
      graphRef.current = graph

      // 手动坐标渲染后，适配视图（整棵树缩放至完整可见并居中）
      setTimeout(() => {
        fitViewForScreen(
          graph,
          bbox,
          containerRef.current.clientWidth,
          containerRef.current.clientHeight
        ).catch((e) => console.warn('fitView warn', e))
      }, 30)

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

    return () => {
      if (resizeObserver) resizeObserver.disconnect()
      if (handleResize) window.removeEventListener('resize', handleResize)
      if (handleWheel && containerRef.current) {
        containerRef.current.removeEventListener('wheel', handleWheel)
      }
      if (graph) graph.destroy()
      graphRef.current = null
    }
  }, [data, onSelectPerson])

  // 横屏模式下画布被 CSS 旋转了 90°，G6 自带手势仍按屏幕坐标计算，方向会错乱。
  // 这里关掉自带手势，用自定义指针处理把屏幕位移换算回画布坐标：
  // 旋转 90° 后「屏幕 x ↔ 画布 y」互换，所以画布平移量 = (Δy, -Δx)。
  useEffect(() => {
    const graph = graphRef.current
    const el = containerRef.current
    if (!graph || !el) return

    if (!landscape) {
      graph.setBehaviors(DEFAULT_BEHAVIORS)
      return
    }

    graph.setBehaviors([])
    const pointers = new Map()
    let lastDist = 0

    // 旋转后 G6 自己的命中判定会错位（它按未旋转的坐标算），所以点击节点由这里自己判断
    const NODE_W = 76
    const NODE_H = 40
    const hitTest = (localX, localY) => {
      const zoom = graph.getZoom()
      const halfW = (NODE_W * zoom) / 2 + 2
      const halfH = (NODE_H * zoom) / 2 + 2
      const ids = (data?.persons || []).map((p) => p.id)
      for (const id of ids) {
        const pos = graph.getElementPosition(id)
        if (!pos) continue
        const [cx, cy] = graph.getCanvasByViewport(pos)
        if (Math.abs(localX - cx) <= halfW && Math.abs(localY - cy) <= halfH) return id
      }
      return null
    }

    // 屏幕坐标 → 画布局部坐标（用于双指缩放的中心点）
    const toLocal = (clientX, clientY) => {
      const rect = el.getBoundingClientRect()
      return [clientY - rect.top, el.clientHeight - (clientX - rect.left)]
    }

    const onDown = (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 })
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        lastDist = Math.hypot(a.x - b.x, a.y - b.y)
      }
    }

    const onMove = (e) => {
      const p = pointers.get(e.pointerId)
      if (!p) return
      const prevX = p.x
      const prevY = p.y
      p.x = e.clientX
      p.y = e.clientY
      p.moved += Math.abs(p.x - prevX) + Math.abs(p.y - prevY)

      if (pointers.size === 1) {
        graph.translateBy([p.y - prevY, -(p.x - prevX)], false)
        return
      }

      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const dist = Math.hypot(a.x - b.x, a.y - b.y)
        if (lastDist > 0 && dist > 0) {
          const current = graph.getZoom()
          const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, current * (dist / lastDist)))
          if (next !== current) {
            graph.zoomTo(next, false, toLocal((a.x + b.x) / 2, (a.y + b.y) / 2))
          }
        }
        lastDist = dist
      }
    }

    const onUp = (e) => {
      const p = pointers.get(e.pointerId)
      pointers.delete(e.pointerId)
      if (pointers.size < 2) lastDist = 0
      // 轻点（几乎没移动）当作点击节点：屏幕上点哪就换算成画布坐标再查找
      if (p && p.moved < 8 && pointers.size === 0) {
        const [localX, localY] = toLocal(e.clientX, e.clientY)
        const id = hitTest(localX, localY)
        if (id) onSelectPerson?.(id)
      }
    }

    // 用捕获阶段监听：G6 在 canvas 上会拦掉指针事件（stopPropagation），
    // 挂在父元素上的冒泡监听收不到，横屏下会点不动节点
    el.addEventListener('pointerdown', onDown, true)
    el.addEventListener('pointermove', onMove, true)
    el.addEventListener('pointerup', onUp, true)
    el.addEventListener('pointercancel', onUp, true)
    return () => {
      el.removeEventListener('pointerdown', onDown, true)
      el.removeEventListener('pointermove', onMove, true)
      el.removeEventListener('pointerup', onUp, true)
      el.removeEventListener('pointercancel', onUp, true)
    }
  }, [landscape, data, onSelectPerson])

  // 把当前画布内容合成到纸张底色上（画布本身是透明的，直接导出会是黑/透明底）
  const buildPaperImage = async () => {
    const graph = graphRef.current
    if (!graph) throw new Error('画布还未就绪')
    const dataURL = await graph.toDataURL()
    const img = new Image()
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = () => reject(new Error('画布转图片失败'))
      img.src = dataURL
    })
    const pad = 40
    const canvas = document.createElement('canvas')
    canvas.width = img.width + pad * 2
    canvas.height = img.height + pad * 2
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#f7f1e3' // 与族谱画布一致的纸张底色
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, pad, pad)
    return canvas
  }

  // 导出：下载当前视图的 PNG
  const handleExport = async () => {
    try {
      const canvas = await buildPaperImage()
      const link = document.createElement('a')
      link.download = `族谱-${new Date().toISOString().slice(0, 10)}.png`
      link.href = canvas.toDataURL('image/png')
      link.click()
      setToast(`已导出 PNG（${canvas.width}×${canvas.height}）`)
    } catch (e) {
      setToast(`导出失败：${e?.message || e}`)
    }
  }

  // 打印：新窗口里按 A4 横向排版，自动唤起打印预览
  const handlePrint = async () => {
    try {
      const canvas = await buildPaperImage()
      const win = window.open('', '_blank')
      if (!win) {
        setToast('浏览器拦截了打印窗口，请允许弹窗后重试')
        return
      }
      win.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />
<title>家族族谱</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  html, body { margin: 0; padding: 0; }
  img { width: 100%; height: auto; display: block; }
</style></head><body><img src="${canvas.toDataURL('image/png')}" /></body></html>`)
      win.document.close()
      win.focus()
      setTimeout(() => win.print(), 300)
      setToast('已打开打印预览')
    } catch (e) {
      setToast(`打印失败：${e?.message || e}`)
    }
  }

  return (
    <div ref={containerRef} className="tree-canvas" style={{ width: '100%', height: '100%', position: 'relative' }}>
      {err && (
        <div style={{ position: 'absolute', top: 0, left: 0, background: '#fee', color: '#c00', padding: 12, fontSize: 12, whiteSpace: 'pre-wrap' }}>
          {err}
        </div>
      )}
      {!err && (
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
      )}
      {toast && <div className="tree-toast">{toast}</div>}
    </div>
  )
}
