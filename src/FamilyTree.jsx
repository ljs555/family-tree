import { useEffect, useRef, useState, useCallback } from 'react'
import { Graph, register, ExtensionCategory, BaseLayout } from '@antv/g6'
import { buildGraphData, NODE_W, NODE_H } from './graphData'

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

export default function FamilyTree({ data, onSelectPerson, landscape, onToggleLandscape, canEdit, canUndo, onUndo, onExportBackup, onImportBackup, onChangeView }) {
  const containerRef = useRef(null)
  const graphRef = useRef(null)
  const backupInputRef = useRef(null) // 隐藏的文件选择框，供“恢复”按钮触发
  const [err, setErr] = useState(null)
  // 导出/打印的提示文案，2.6 秒后自动消失
  const [toast, setToast] = useState('')
  // 当前缩放百分比（左上角缩放条显示）
  const [zoomPct, setZoomPct] = useState(100)

  // 把画布真实缩放比例同步到左上角的百分比文字
  const syncZoom = useCallback(() => {
    const g = graphRef.current
    if (g) setZoomPct(Math.round(g.getZoom() * 100))
  }, [])

  // 左上角放大 / 缩小：以画布中心为缩放中心
  const zoomBy = (factor) => {
    const g = graphRef.current
    const el = containerRef.current
    if (!g || !el) return
    const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, g.getZoom() * factor))
    g.zoomTo(next, false, [el.clientWidth / 2, el.clientHeight / 2]).then(syncZoom)
  }

  // 左上角「适应屏幕」：重新算包围盒后整棵树缩放居中
  const fitAll = () => {
    const g = graphRef.current
    const el = containerRef.current
    if (!g || !el) return
    const { nodes } = buildGraphData(data)
    fitViewForScreen(g, getContentBBox(nodes), el.clientWidth, el.clientHeight)
      .then(syncZoom)
      .catch((e) => console.warn('fitView warn', e))
  }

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
            stroke: 'rgba(255,255,255,0.75)',
            lineWidth: 1.5,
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
        const ret = graph.zoomTo(next, false, [e.clientX - rect.left, e.clientY - rect.top])
        if (ret && ret.then) ret.then(syncZoom)
        else syncZoom()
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
        )
          .then(syncZoom)
          .catch((e) => console.warn('fitView warn', e))
      }, 30)

      handleResize = () => {
        if (containerRef.current) {
          const w = containerRef.current.clientWidth
          const h = containerRef.current.clientHeight
          graph.setSize(w, h)
          // 尺寸变化后重新适配视图
          fitViewForScreen(graph, bbox, w, h)
            .then(syncZoom)
            .catch((e) => console.warn('fitView warn', e))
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
    ctx.fillStyle = '#f6fbff' // 与族谱画布一致的浅蓝底色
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
        <>
          {/* 画布顶部浮层：左边缩放条、右边视图切换。
              用同一个 flex 行容器摆放，手机上不会互相压住（放不下时自动换行）。 */}
          <div className="canvas-topbar">
            {/* 左：缩放比例 / 缩小 / 放大 / 适应屏幕 */}
            <div className="canvas-zoom">
              <span className="zoom-value">{zoomPct}%</span>
              <button className="zoom-btn" onClick={() => zoomBy(1 / 1.2)} title="缩小">
                −
              </button>
              <button className="zoom-btn" onClick={() => zoomBy(1.2)} title="放大">
                +
              </button>
              <button className="zoom-btn" onClick={fitAll} title="适应屏幕">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
                </svg>
              </button>
            </div>

            {/* 右：树形 / 列表视图切换 */}
            <div className="canvas-views">
              <button className="view-btn active" onClick={() => onChangeView?.('tree')}>
                树形视图
              </button>
              <button className="view-btn" onClick={() => onChangeView?.('list')}>
                列表视图
              </button>
            </div>
          </div>

          <div className="tree-tools">
            {canEdit && (
              <>
                <button className="tree-tool" onClick={onExportBackup} title="把全部族谱导出为 JSON 备份文件">
                  备份
                </button>
                <button className="tree-tool" onClick={() => backupInputRef.current?.click()} title="从 JSON 备份文件恢复">
                  恢复
                </button>
                <button
                  className="tree-tool"
                  onClick={onUndo}
                  disabled={!canUndo}
                  title="回到上一次修改前的数据（只能退一步）"
                >
                  撤销
                </button>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files && e.target.files[0]
                    e.target.value = '' // 允许再次选同一个文件
                    onImportBackup?.(file)
                  }}
                />
              </>
            )}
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
}
