import { useCallback, useEffect, useRef } from 'react'

// 3D 粒子特效开场动画：族谱中每个人的名字作为"粒子"，
// 在三维空间中旋转、聚散，最终聚成一棵家族树的形态。
// 零依赖，纯 Canvas 实现。播放完（或用户点击跳过）回调 onDone，回归族谱树。
export default function ParticleIntro({ persons = [], onDone }) {
  const canvasRef = useRef(null)
  // 防止「动画播完」和「点击跳过」同时触发导致 onDone 被调用两次
  const finishedRef = useRef(false)
  // 始终持有最新的 onDone，避免 effect 依赖频繁变化
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  const finish = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    onDoneRef.current?.()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')

    let w = (canvas.width = canvas.clientWidth)
    let h = (canvas.height = canvas.clientHeight)

    // 移动端检测：手机/平板降低渲染负担，保证流畅
    const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || w < 520

    // 空族谱（还没录入任何人）时没有名字粒子，直接跳过动画；
    // 否则下面按人数循环时会取到不存在的粒子而报错
    if (!persons.length) {
      finish()
      return
    }

    // 系统开启"减少动态效果"，或手机端人数过多时，直接跳过开场动画，避免掉帧卡顿
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced || (isMobile && persons.length > 150)) {
      finish()
      return
    }

    const DPR = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = w * DPR
    canvas.height = h * DPR
    ctx.scale(DPR, DPR)

    // 名字粒子数量上限：人多时按世代顺序等距抽样，画面依然"满"，但绘制量可控
    const MAX_NAMES = isMobile ? 28 : 90
    const people =
      persons.length <= MAX_NAMES
        ? persons
        : Array.from({ length: MAX_NAMES }, (_, i) => persons[Math.floor((i * persons.length) / MAX_NAMES)])

    // 族谱成员名字作为粒子
    const names = people.map((p) => p.name || '?').filter(Boolean)
    // 人名粒子数量必须与 names 数组等长，不能兜底成 1（否则会越界取到 undefined）
    const COUNT = names.length

    // 彩色点缀粒子（科技感光点）：环绕、闪烁，颜色丰富
    // 移动端大幅降低数量，避免卡顿
    const SPARK_COUNT = isMobile
      ? Math.min(130, Math.floor((w * h) / 5000))
      : Math.min(1200, Math.floor((w * h) / 700))
    const sparks = []
    const sparkHues = [195, 215, 260, 285, 320, 45, 150, 180] // 青、蓝、紫、品红、金、绿等
    for (let i = 0; i < SPARK_COUNT; i++) {
      sparks.push({
        x: (Math.random() - 0.5) * 1600,
        y: (Math.random() - 0.5) * 1600,
        z: (Math.random() - 0.5) * 1600,
        hue: sparkHues[Math.floor(Math.random() * sparkHues.length)],
        phase: Math.random() * Math.PI * 2,
        speed: 0.5 + Math.random() * 1.5,
        size: 0.6 + Math.random() * 2.2,
      })
    }

    // 计算世代范围，用于分层聚成树
    const gens = people.map((p) => p.generation || 1)
    const minGen = Math.min(...gens)
    const maxGen = Math.max(...gens)

    // 3D 名字粒子：初始随机散布，颜色更丰富（青蓝紫金）
    const nameHues = [195, 210, 230, 255, 280, 320, 45]
    const pts = names.map((name, i) => ({
      name,
      x: (Math.random() - 0.5) * 1300,
      y: (Math.random() - 0.5) * 1300,
      z: (Math.random() - 0.5) * 1300,
      hue: nameHues[i % nameHues.length],
      phase: Math.random() * Math.PI * 2,
    }))

    // 目标位置：按世代分层，聚成"家族树"——
    // 祖辈在顶部，后代在下方；同层成员沿水平轴左右展开。
    const genCount = maxGen - minGen + 1
    const byGen = {}
    people.forEach((p) => {
      const g = p.generation || 1
      ;(byGen[g] = byGen[g] || []).push(p)
    })

    const targets = pts.map((pt, i) => {
      const person = people[i]
      const g = person.generation || 1
      const siblings = byGen[g] || []
      const idx = siblings.findIndex((s) => s.id === person.id)
      const n = siblings.length
      // 世代越高（数字越小）越靠上；y 范围覆盖树冠到树根
      const gy = ((maxGen - g) / Math.max(1, genCount - 1)) * 760 - 380
      // 同层沿 X 均匀展开，越往下层人数越多、间距越小
      const spread = 120 + (maxGen - g) * 40
      const gx = n > 1 ? (idx / (n - 1) - 0.5) * spread : 0
      return {
        x: gx,
        y: gy,
        z: (Math.random() - 0.5) * 60,
      }
    })

    let raf = 0
    let start = performance.now()
    const DURATION = 5200 // 总时长 5.2 秒

    let frameNo = 0
    const render = (now) => {
      const t = now - start
      const progress = Math.min(1, t / DURATION)

      // 手机端隔帧绘制（约 30fps）：观感几乎不变，CPU 占用直接减半
      frameNo += 1
      if (isMobile && frameNo % 2 === 0) {
        raf = requestAnimationFrame(render)
        return
      }

      ctx.clearRect(0, 0, w, h)

      // 背景径向渐变
      const bg = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7)
      bg.addColorStop(0, '#10182b')
      bg.addColorStop(1, '#050810')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)

      // 三维旋转角度（聚拢前转动明显，聚拢后趋于静止）
      const rotY = (now * 0.00022) % (Math.PI * 2)
      const rotX = Math.sin(now * 0.00018) * 0.35

      // 聚散缓动：先持续散开旋转，后明显聚成家族树
      const gather = progress < 0.5 ? 0 : (progress - 0.5) / 0.5
      const ease = 1 - Math.pow(1 - gather, 3)

      const cx = w / 2
      const cy = h / 2
      const scale = Math.min(w, h) / 900
      const focal = 500 // 透视焦距

      // ---- 彩色点缀粒子（背景星空/星云，始终环绕旋转、闪烁） ----
      // 用 lighter 叠加发光，性能远高于 shadowBlur
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      const sparkRotY = (now * 0.00035) % (Math.PI * 2)
      const sparkCos = Math.cos(sparkRotY)
      const sparkSin = Math.sin(sparkRotY)
      for (let i = 0; i < SPARK_COUNT; i++) {
        const sp = sparks[i]
        const rx = sp.x * sparkCos - sp.z * sparkSin
        const rz = sp.x * sparkSin + sp.z * sparkCos
        // 缓慢上下漂移
        const py = sp.y + Math.sin(now * 0.0004 * sp.speed + sp.phase) * 80
        const pz = rz + Math.cos(now * 0.0003 * sp.speed + sp.phase) * 60
        const px = rx

        const s = focal / (focal + pz)
        const sx = cx + px * s * scale
        const sy = cy + py * s * scale

        // 闪烁：亮度随时间正弦变化
        const twinkle = 0.5 + 0.5 * Math.sin(now * 0.004 * sp.speed + sp.phase)
        const alpha = (0.25 + 0.75 * twinkle) * Math.min(1, s)
        const size = Math.max(0.4, sp.size * s)

        ctx.fillStyle = `hsla(${sp.hue}, 95%, 70%, ${alpha})`
        ctx.beginPath()
        ctx.arc(sx, sy, size, 0, Math.PI * 2)
        ctx.fill()
        // 偶尔画一个更大的光点提升层次
        if (sp.size > 2.2) {
          ctx.fillStyle = `hsla(${sp.hue}, 90%, 80%, ${alpha * 0.4})`
          ctx.beginPath()
          ctx.arc(sx, sy, size * 2.6, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.restore()

      // 字体设置是 Canvas 里较贵的操作：字号量化到 4px 档 + 只在变化时设置
      let lastFont = ''
      for (let i = 0; i < COUNT; i++) {
        const p = pts[i]
        const tg = targets[i]

        // 基础旋转
        const cx0 = p.x
        const cz0 = p.z
        const rx = cx0 * Math.cos(rotY) - cz0 * Math.sin(rotY)
        const rz = cx0 * Math.sin(rotY) + cz0 * Math.cos(rotY)
        let py = p.y * Math.cos(rotX) - rz * Math.sin(rotX)
        let pz = p.y * Math.sin(rotX) + rz * Math.cos(rotX)
        let px = rx

        // 向家族树目标位置插值
        px += (tg.x - px) * ease
        py += (tg.y - py) * ease
        pz += (tg.z - pz) * ease

        // 透视投影
        const s = focal / (focal + pz)
        const sx = cx + px * s * scale
        const sy = cy + py * s * scale

        // 字号与亮度随深度变化
        const rawSize = Math.max(10, 20 * s * (0.8 + 0.2 * Math.sin(now * 0.002 + p.phase)))
        const fontSize = Math.round(rawSize / 4) * 4
        const alpha = Math.min(1, 0.4 + s * 0.6)

        const font = `600 ${fontSize}px 'PingFang SC', 'Microsoft YaHei', sans-serif`
        if (font !== lastFont) {
          ctx.font = font
          lastFont = font
        }
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'

        // 名字粒子发光：移动端用 lighter 叠加（无 shadowBlur，性能好）；
        // 桌面端用 shadowBlur 做柔光，效果更佳
        ctx.fillStyle = `hsla(${p.hue}, 80%, 70%, ${alpha * 0.85})`
        ctx.fillText(p.name, sx, sy)
        if (!isMobile) {
          ctx.shadowColor = `hsla(${p.hue}, 95%, 65%, ${alpha})`
          ctx.shadowBlur = 16 * s
          ctx.fillStyle = `hsla(${p.hue}, 90%, 82%, ${alpha})`
          ctx.fillText(p.name, sx, sy)
          ctx.shadowBlur = 0
        }
      }

      // 进度 < 1 继续，否则结束
      if (progress < 1) {
        raf = requestAnimationFrame(render)
      } else {
        finish()
      }
    }

    raf = requestAnimationFrame(render)

    const onResize = () => {
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = w * DPR
      canvas.height = h * DPR
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
    }
  }, [persons, finish])

  return (
    <div className="particle-intro" onClick={finish}>
      <canvas ref={canvasRef} className="particle-canvas" />
      <div className="particle-title">家族族谱</div>
      <div className="particle-sub">血脉相连 · 源远流长</div>
      <div className="particle-skip">点击任意处跳过</div>
    </div>
  )
}
