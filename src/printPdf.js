// 谱书 PDF 导出（手机端点「打印」走这里）：
// 手机浏览器基本会忽略 window.print()，所以改成直接生成一个 .pdf 文件让用户保存/转发。
// 做法：用 Canvas 按 A4 纵向把谱书画出来（中文直接用系统字体绘制），
// 再把每页压成 JPEG、按最小 PDF 结构拼成文件 —— 不引入任何第三方库。
import { jsPDF } from 'jspdf'
import { buildIndex } from './printBook'

const PAGE_W = 794 // A4 纵向 96dpi 下的 CSS 像素
const PAGE_H = 1123
const SCALE = 2 // 2 倍渲染，最终每页 1588×2246 像素，缩放看也清楚
const PAD_X = 56
const PAD_TOP = 56
const PAD_BOTTOM = 64
const TABLE_W = 682
const LINE_H = 17
const FONT = '"PingFang SC","Microsoft YaHei","Songti SC","SimSun",serif'

// 七列宽度之和正好等于 TABLE_W
const COLS = [
  { label: '姓名', w: 92 },
  { label: '字辈', w: 70 },
  { label: '性别', w: 52 },
  { label: '生卒', w: 150 },
  { label: '父母', w: 108 },
  { label: '配偶', w: 108 },
  { label: '子女', w: 102 },
]

function setFont(ctx, size, bold) {
  ctx.font = (bold ? 'bold ' : '') + size + 'px ' + FONT
}

function makePage() {
  const canvas = document.createElement('canvas')
  canvas.width = PAGE_W * SCALE
  canvas.height = PAGE_H * SCALE
  const ctx = canvas.getContext('2d')
  ctx.scale(SCALE, SCALE)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  return { canvas, ctx }
}

// 按可用宽度折行，最多 3 行（再多也没法看，用省略号收尾）
function wrapText(ctx, text, maxW) {
  const s = String(text == null ? '' : text)
  if (!s) return ['—']
  const out = []
  let line = ''
  for (const ch of s) {
    if (line && ctx.measureText(line + ch).width > maxW) {
      if (out.length === 2) {
        out.push(line.slice(0, Math.max(0, line.length - 1)) + '…')
        return out
      }
      out.push(line)
      line = ch
    } else {
      line += ch
    }
  }
  if (line) out.push(line)
  return out.length ? out : ['—']
}

function drawCover(ctx, title, genCount, count, dateStr) {
  const cx = PAGE_W / 2
  ctx.textAlign = 'center'
  ctx.strokeStyle = '#b3382c'
  ctx.lineWidth = 2
  ctx.strokeRect(cx - 32, 330, 64, 64)
  setFont(ctx, 30, false)
  ctx.fillStyle = '#b3382c'
  ctx.fillText('谱', cx, 344)
  setFont(ctx, 40, false)
  ctx.fillStyle = '#1f2a3a'
  ctx.fillText(title, cx, 424)
  setFont(ctx, 17, false)
  ctx.fillStyle = '#4a6b96'
  ctx.fillText('家  族  族  谱', cx, 486)
  ctx.strokeStyle = '#a8bcd6'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(cx - 60, 524)
  ctx.lineTo(cx + 60, 524)
  ctx.stroke()
  setFont(ctx, 14, false)
  ctx.fillStyle = '#5b7391'
  ctx.fillText('共 ' + genCount + ' 世 · 收录 ' + count + ' 人', cx, 544)
  ctx.fillText(dateStr + ' 印', cx, 568)
  ctx.textAlign = 'left'
}

function drawTableHeader(ctx, y) {
  ctx.fillStyle = '#eef3fa'
  ctx.fillRect(PAD_X, y, TABLE_W, 26)
  ctx.strokeStyle = '#b9c6d6'
  ctx.lineWidth = 0.8
  ctx.strokeRect(PAD_X, y, TABLE_W, 26)
  setFont(ctx, 11.5, true)
  ctx.fillStyle = '#1f2a3a'
  let x = PAD_X
  COLS.forEach((col) => {
    ctx.fillText(col.label, x + 5, y + 7)
    x += col.w
    if (x < PAD_X + TABLE_W - 0.5) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, y + 26)
      ctx.stroke()
    }
  })
  return y + 26
}

function drawRow(ctx, y, cells, rowH) {
  ctx.strokeStyle = '#b9c6d6'
  ctx.lineWidth = 0.8
  ctx.strokeRect(PAD_X, y, TABLE_W, rowH)
  let x = PAD_X
  cells.forEach((cellLines, i) => {
    setFont(ctx, 10.5, i === 0)
    ctx.fillStyle = '#1f2a3a'
    cellLines.forEach((ln, li) => ctx.fillText(ln, x + 5, y + 5 + li * LINE_H))
    x += COLS[i].w
    if (x < PAD_X + TABLE_W - 0.5) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, y + rowH)
      ctx.stroke()
    }
  })
}

// 把谱书画成一组 A4 页（封面 + 按世分节的表格，内容排满一页再续下一页）
export function renderBookPages({ title = '族谱', persons = [], marriages = [], generatedAt = new Date() } = {}) {
  const rows = buildIndex(persons, marriages)
  const byGen = new Map()
  rows.forEach((r) => {
    const g = Number(r.person.generation) || 1
    if (!byGen.has(g)) byGen.set(g, [])
    byGen.get(g).push(r)
  })
  const gens = [...byGen.keys()].sort((a, b) => a - b)
  const dateStr = generatedAt.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })

  const pages = []
  const cover = makePage()
  drawCover(cover.ctx, title, gens.length, persons.length, dateStr)
  pages.push(cover.canvas)

  const bottom = PAGE_H - PAD_BOTTOM
  let page = makePage()
  let y = PAD_TOP
  const newPage = () => {
    pages.push(page.canvas)
    page = makePage()
    y = PAD_TOP
  }

  gens.forEach((g) => {
    const list = byGen.get(g)
    // 世标题至少要留出「标题 + 表头 + 一行」的高度，否则换页
    if (y + 86 > bottom) newPage()
    if (y > PAD_TOP) y += 8 // 每个世之间留一点空隙，不至于紧贴上一张表

    setFont(page.ctx, 16, true)
    page.ctx.fillStyle = '#1f2a3a'
    page.ctx.fillText('第 ' + g + ' 世', PAD_X, y)
    setFont(page.ctx, 11, false)
    page.ctx.fillStyle = '#6d839f'
    page.ctx.textAlign = 'right'
    page.ctx.fillText(list.length + ' 人', PAD_X + TABLE_W, y + 4)
    page.ctx.textAlign = 'left'
    y += 26
    page.ctx.strokeStyle = '#2f74e6'
    page.ctx.lineWidth = 1.6
    page.ctx.beginPath()
    page.ctx.moveTo(PAD_X, y)
    page.ctx.lineTo(PAD_X + TABLE_W, y)
    page.ctx.stroke()
    y += 8
    y = drawTableHeader(page.ctx, y)

    list.forEach((r) => {
      const p = r.person
      const years = [p.birth, p.death].filter(Boolean).join('—')
      const life = p.death ? years || '—' : years ? years + '（在世）' : '在世'
      const values = [
        p.name || '—',
        p.zi || '—',
        p.gender || '—',
        life,
        r.parents.join('、') || '—',
        r.spouses.join('、') || '—',
        r.children.join('、') || '—',
      ]
      const cells = values.map((v, i) => {
        setFont(page.ctx, 10.5, i === 0)
        return wrapText(page.ctx, v, COLS[i].w - 10)
      })
      const rowH = Math.max(...cells.map((c) => c.length)) * LINE_H + 10
      if (y + rowH > bottom) {
        newPage()
        y = drawTableHeader(page.ctx, y)
      }
      drawRow(page.ctx, y, cells, rowH)
      y += rowH
    })
  })
  pages.push(page.canvas)
  return pages
}

// 生成并下载 PDF：用 jsPDF 把每页 JPEG 装进标准 PDF 文档（自己手写 PDF 结构在部分手机阅读器上打不开）
export function saveBookPdf(model) {
  const pages = renderBookPages(model)
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait', compress: true })
  pages.forEach((canvas, i) => {
    if (i) pdf.addPage()
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 595.28, 841.89)
  })
  pdf.save('族谱-谱书-' + new Date().toISOString().slice(0, 10) + '.pdf')
  return pages.length
}
