// 谱书版式打印：按「世」分节，每世一张表（姓名/字辈/性别/生卒/父母/配偶/子女）。
// 不再强制"每世一页"，也不打印事迹：内容从上往下自然流式排版，排满一页再接着排下一页
// （跨页时表头会自动重复）。不再是"整张画布缩放到一页"，人多也不会糊。
// 纯字符串拼装 + 隐藏 iframe 打印，不引入任何依赖。

const esc = (v) =>
  String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// 把人物关系整理成"父母 / 配偶 / 子女"的文字，逻辑与人物弹窗一致
function buildIndex(persons = [], marriages = []) {
  const byId = {}
  persons.forEach((p) => {
    byId[p.id] = p
  })
  const nameOf = (id) => (id && byId[id] ? byId[id].name : '')

  return persons.map((p) => {
    const parentMarriage = marriages.find((m) => (m.children || []).includes(p.id))
    const fatherId = parentMarriage?.husbandId || p.fatherId || ''
    const motherId = parentMarriage?.wifeId || p.motherId || ''
    const own = marriages.filter((m) => m.husbandId === p.id || m.wifeId === p.id)
    const spouses = own
      .map((m) => nameOf(m.husbandId === p.id ? m.wifeId : m.husbandId))
      .filter(Boolean)
    const children = []
    own.forEach((m) => {
      ;(m.children || []).forEach((cid) => {
        const n = nameOf(cid)
        if (n && !children.includes(n)) children.push(n)
      })
    })
    const parents = [nameOf(fatherId), nameOf(motherId)].filter(Boolean)
    return { person: p, parents, spouses, children }
  })
}

export function buildBookHtml({ title = '族谱', persons = [], marriages = [], generatedAt = new Date() }) {
  const rows = buildIndex(persons, marriages)
  // 按世代分组（世代数字越小越靠前）
  const byGen = new Map()
  rows.forEach((r) => {
    const g = Number(r.person.generation) || 1
    if (!byGen.has(g)) byGen.set(g, [])
    byGen.get(g).push(r)
  })
  const gens = [...byGen.keys()].sort((a, b) => a - b)
  const count = persons.length
  const dateStr = generatedAt.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })

  const genSections = gens
    .map((g) => {
      const list = byGen.get(g)
      const body = list
        .map((r) => {
          const p = r.person
          const years = [p.birth, p.death].filter(Boolean).join('—')
          const life = p.death ? years || '—' : (years ? years + '（在世）' : '在世')
          return [
            '<tr>',
            '<td class="c-name">' + esc(p.name) + '</td>',
            '<td class="c-zi">' + esc(p.zi || '—') + '</td>',
            '<td class="c-sm">' + esc(p.gender || '—') + '</td>',
            '<td class="c-sm">' + esc(life) + '</td>',
            '<td>' + esc(r.parents.join('、') || '—') + '</td>',
            '<td>' + esc(r.spouses.join('、') || '—') + '</td>',
            '<td>' + esc(r.children.join('、') || '—') + '</td>',
            '</tr>',
          ].join('')
        })
        .join('')

      return [
        '<section class="gen">',
        '<h2><span class="gen-no">第 ' + g + ' 世</span><span class="gen-count">' + list.length + ' 人</span></h2>',
        '<table>',
        '<thead><tr><th>姓名</th><th>字辈</th><th>性别</th><th>生卒</th><th>父母</th><th>配偶</th><th>子女</th></tr></thead>',
        '<tbody>' + body + '</tbody>',
        '</table>',
        '</section>',
      ].join('')
    })
    .join('')

  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />',
    '<title>' + esc(title) + ' · 谱书</title>',
    '<style>',
    '@page { size: A4 portrait; margin: 16mm 14mm; }',
    '* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
    'body { margin: 0; font-family: "KaiTi","STKaiti","SimSun",serif; color: #1f2a3a; }',
    '.cover { height: 245mm; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; page-break-after: always; }',
    '.cover-seal { width: 64px; height: 64px; border: 2px solid #b3382c; color: #b3382c; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-size: 30px; letter-spacing: 2px; }',
    '.cover h1 { margin: 6px 0 0; font-size: 34pt; letter-spacing: 10px; font-weight: 600; }',
    '.cover-sub { margin: 0; font-size: 13pt; letter-spacing: 12px; color: #4a6b96; }',
    '.cover-rule { width: 120px; height: 1px; background: #a8bcd6; margin: 8px 0; }',
    '.cover-meta { margin: 0; font-size: 11pt; color: #5b7391; letter-spacing: 2px; }',
    '.gen { margin: 0 0 14px; page-break-inside: auto; }',
    '.gen h2 { display: flex; align-items: baseline; justify-content: space-between; margin: 0 0 8px; padding-bottom: 6px; border-bottom: 2px solid #2f74e6; font-size: 15pt; page-break-after: avoid; break-after: avoid; }',
    '.gen-count { font-size: 10pt; color: #6d839f; font-weight: 400; }',
    'table { width: 100%; border-collapse: collapse; font-size: 10pt; }',
    'thead { display: table-header-group; }', // 表格跨页时每页重复表头
    'th, td { border: 1px solid #b9c6d6; padding: 5px 6px; vertical-align: top; text-align: left; line-height: 1.5; }',
    'th { background: #eef3fa; font-weight: 600; }',
    'tr { page-break-inside: avoid; }',
    '.c-name { font-weight: 600; white-space: nowrap; }',
    '.c-zi, .c-sm { white-space: nowrap; }',
    '</style></head><body>',
    '<section class="cover">',
    '<div class="cover-seal">谱</div>',
    '<h1>' + esc(title) + '</h1>',
    '<p class="cover-sub">家 族 族 谱</p>',
    '<div class="cover-rule"></div>',
    '<p class="cover-meta">共 ' + gens.length + ' 世 · 收录 ' + count + ' 人</p>',
    '<p class="cover-meta">' + esc(dateStr) + ' 印</p>',
    '</section>',
    genSections || '<section class="gen"><p>这页族谱还没有人物。</p></section>',
    '</body></html>',
  ].join('\n')
}

// 手机端谱书页面顶部加的「打印 / 保存为 PDF」按钮条（只在屏幕上显示，打印时自动隐藏）。
// 原因：手机浏览器基本不会执行 iframe 里的 print()（没有用户手势、部分浏览器直接忽略），
// 所以改成把谱书打开成一个正常页面，让用户自己点按钮或走浏览器菜单里的"打印/存储为 PDF"。
function withPrintBar(html) {
  const bar = [
    '<div class="print-bar">',
    '<span class="print-tip">点右侧按钮打印；也可以在浏览器菜单里选「打印 / 存储为 PDF」</span>',
    '<button class="print-go" onclick="window.print()">打印 / 保存为 PDF</button>',
    '</div>',
    '<style>',
    '.print-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 99; display: flex; align-items: center; gap: 10px; padding: 10px 14px calc(10px + env(safe-area-inset-bottom)); background: rgba(255,255,255,0.97); border-top: 1px solid #cfdff3; font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; box-shadow: 0 -6px 18px rgba(31,84,165,0.10); }',
    '.print-tip { flex: 1; font-size: 12px; line-height: 1.5; color: #5b7391; }',
    '.print-go { flex: 0 0 auto; padding: 9px 16px; font-size: 14px; color: #fff; background: #2f74e6; border: 0; border-radius: 999px; }',
    'body { padding-bottom: 76px; }',
    '@media print { .print-bar { display: none; } body { padding-bottom: 0; } }',
    '</style>',
  ].join('')
  return html.replace('</body>', bar + '</body>')
}

// 手机端：把谱书开成一个新页面，页面底部自带「打印 / 保存为 PDF」按钮
function openPrintablePage(html) {
  const full = withPrintBar(html)
  let win = null
  try {
    win = window.open('', '_blank')
  } catch (e) {
    win = null
  }
  if (win) {
    try {
      win.document.open()
      win.document.write(full)
      win.document.close()
      return 'window'
    } catch (e) {
      // 少数浏览器不允许写 about:blank，下面再用 Blob 方式试一次
    }
  }
  try {
    const url = URL.createObjectURL(new Blob([full], { type: 'text/html' }))
    const win2 = window.open(url, '_blank')
    if (win2) {
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      return 'blob'
    }
  } catch (e) {
    // 忽略，返回 blocked
  }
  return 'blocked'
}

// 用隐藏 iframe 打印，避免弹窗被浏览器拦截
function printInIframe(html) {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;'
  document.body.appendChild(iframe)

  const win = iframe.contentWindow
  const doc = win.document
  doc.open()
  doc.write(html)
  doc.close()

  let done = false
  const run = () => {
    if (done) return
    done = true
    try {
      win.focus()
      win.print()
    } catch (e) {
      // 忽略：某些浏览器在无焦点时不允许打印
    }
    // 打印对话框关闭前不删除 iframe，留足时间后清理
    setTimeout(() => iframe.remove(), 60000)
  }

  if (doc.readyState === 'complete') setTimeout(run, 250)
  else iframe.onload = () => setTimeout(run, 250)
  setTimeout(run, 2000) // 兜底
  return 'iframe'
}

// 打印入口：桌面端沿用隐藏 iframe 直接唤起打印对话框；
// 手机端改用新页面 + 页面内按钮（iframe 里的 print() 在手机上基本无效）。
// 返回值说明实际走了哪条路，调用方据此给不同的提示文案。
export function printBook(model) {
  const html = buildBookHtml(model)
  const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.matchMedia?.('(pointer: coarse)').matches
  if (isMobile) return openPrintablePage(html)
  return printInIframe(html)
}
