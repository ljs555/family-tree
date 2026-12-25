import { useEffect, useRef, useCallback } from 'react'

// 数字图片验证码：Canvas 绘制随机 4 位数字，含干扰线/噪点，点击刷新
export default function Captcha({ code, onRefresh }) {
  const canvasRef = useRef(null)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const w = canvas.width
    const h = canvas.height

    // 背景
    ctx.fillStyle = '#f2f5f9'
    ctx.fillRect(0, 0, w, h)

    // 干扰线
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(${120 + Math.random() * 100}, ${120 + Math.random() * 100}, ${160 + Math.random() * 80}, 0.5)`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(Math.random() * w, Math.random() * h)
      ctx.lineTo(Math.random() * w, Math.random() * h)
      ctx.stroke()
    }

    // 噪点
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(${Math.random() * 255}, ${Math.random() * 255}, ${Math.random() * 255}, 0.4)`
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5)
    }

    // 数字
    const chars = String(code).split('')
    const step = w / (chars.length + 1)
    ctx.font = 'bold 22px monospace'
    ctx.textBaseline = 'middle'
    chars.forEach((ch, i) => {
      ctx.fillStyle = `hsl(${Math.random() * 360}, 65%, 45%)`
      // 每个字符轻微随机旋转和位移，增加识别难度
      ctx.save()
      ctx.translate(step * (i + 1), h / 2 + (Math.random() * 6 - 3))
      ctx.rotate((Math.random() * 0.5 - 0.25))
      ctx.fillText(ch, 0, 0)
      ctx.restore()
    })
  }, [code])

  useEffect(() => {
    draw()
  }, [draw])

  return (
    <canvas
      ref={canvasRef}
      width={110}
      height={40}
      className="captcha-img"
      onClick={onRefresh}
      title="点击刷新验证码"
    />
  )
}
