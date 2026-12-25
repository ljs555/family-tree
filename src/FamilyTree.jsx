import { useEffect, useRef, useState } from 'react'
import { Graph, register, ExtensionCategory, BaseLayout } from '@antv/g6'
import { buildGraphData } from './graphData'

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
// - 桌面端：fitCenter 让整棵树居中完整显示
// - 手机端：内容较宽时仍缩小到完整可见，但设置一个最小缩放，避免文字过小
function fitViewForScreen(graph, containerWidth) {
  if (!graph) return
  try {
    graph.fitCenter()
    // 小屏（手机）下，若缩得过小则限制最小缩放，保证节点文字可读
    if (containerWidth > 0 && containerWidth < 520) {
      const current = graph.getZoom()
      const MIN_ZOOM = 0.6
      if (current < MIN_ZOOM) {
        graph.zoomTo(MIN_ZOOM)
        graph.fitCenter()
      }
    }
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
          // zoom-canvas 显式开启双指(pinch) + 滚轮(wheel)缩放，适配手机双指缩放
          // sensitivity 调低，缩放步长更细腻、视觉更平滑
          { type: 'zoom-canvas', trigger: ['pinch', 'wheel'], sensitivity: 0.6 },
          'drag-element',
        ],
        // 限制缩放范围，避免放大到过大导致重绘开销剧增、卡顿
        zoomRange: [0.25, 3],
        // 移动端开启更高性能的渲染：关闭阴影等（在 node 配置里已按 isMobile 处理）
      })

      graph.on('node:click', (evt) => {
        onSelectPerson?.(evt.target.id)
      })

      graph.render()
      graphRef.current = graph

      // 手动坐标渲染后，适配视图
      setTimeout(() => {
        try {
          fitViewForScreen(graph, containerRef.current.clientWidth)
        } catch (e) {
          console.warn('fitView warn', e)
        }
      }, 30)

      handleResize = () => {
        if (containerRef.current) {
          graph.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight)
          // 尺寸变化后重新适配视图
          fitViewForScreen(graph, containerRef.current.clientWidth)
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
