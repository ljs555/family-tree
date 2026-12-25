import { useEffect, useRef, useState } from 'react'
import { Graph, register, ExtensionCategory, BaseLayout } from '@antv/g6'
import { buildGraphData } from './graphData'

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

// 根据屏幕宽度适配视图：
// 首次加载让整棵树完整居中显示，自适应任意屏幕（含手机）。
// 用户随后可手动双指/滚轮缩放查看细节。
function fitViewForScreen(graph) {
  if (!graph) return
  try {
    graph.fitCenter()
  } catch (e) {
    /* ignore */
  }
}

export default function FamilyTree({ data, onSelectPerson }) {
  const containerRef = useRef(null)
  const graphRef = useRef(null)
  const [err, setErr] = useState(null)

  useEffect(() => {
    if (!containerRef.current) return

    let graph
    let handleResize
    let handleWheel
    let resizeObserver

    try {
      const { nodes, edges } = buildGraphData(data)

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
        behaviors: [
          'drag-canvas',
          // 双指(pinch)缩放交给 G6：注意 G6 的 trigger 数组只要包含 pinch，
          // 就只绑定双指而不会绑定滚轮，所以滚轮缩放另写监听（见下面的 handleWheel）
          { type: 'zoom-canvas', trigger: ['pinch'], sensitivity: 0.6 },
          // 注意：不启用 drag-element，节点固定不可拖动
        ],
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

      // 手动坐标渲染后，适配视图
      setTimeout(() => {
        try {
          fitViewForScreen(graph)
        } catch (e) {
          console.warn('fitView warn', e)
        }
      }, 30)

      handleResize = () => {
        if (containerRef.current) {
          graph.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight)
          // 尺寸变化后重新适配视图
          fitViewForScreen(graph)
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

  return (
    <div ref={containerRef} style={{ width: '100%', height: '100%' }}>
      {err && (
        <div style={{ position: 'absolute', top: 0, left: 0, background: '#fee', color: '#c00', padding: 12, fontSize: 12, whiteSpace: 'pre-wrap' }}>
          {err}
        </div>
      )}
    </div>
  )
}
