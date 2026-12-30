// 谱书版式打印：按「世」分页，每世一张表（姓名/字辈/性别/生卒/父母/配偶/子女），
// 事迹单独成块写在同世表格之后；不再是"整张画布缩放到一页"，人多也不会糊。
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

      const notes = list
        .filter((r) => (r.person.note || '').trim())
        .map(
          (r) =>
            '<div class="note-item"><span class="note-name">' +
            esc(r.person.name) +
            '</span><div class="note-text">' +
            esc(r.person.note) +
            '</div></div>'
        )
        .join('')

      return [
        '<section class="gen">',
        '<h2><span class="gen-no">第 ' + g + ' 世</span><span class="gen-count">' + list.length + ' 人</span></h2>',
        '<table>',
        '<thead><tr><th>姓名</th><th>字辈</th><th>性别</th><th>生卒</th><th>父母</th><th>配偶</th><th>子女</th></tr></thead>',
        '<tbody>' + body + '</tbody>',
        '</table>',
        notes ? '<div class="notes"><h3>事迹</h3>' + notes + '</div>' : '',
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
    '.gen { page-break-before: always; }',
    '.gen h2 { display: flex; align-items: baseline; justify-content: space-between; margin: 0 0 8px; padding-bottom: 6px; border-bottom: 2px solid #2f74e6; font-size: 15pt; }',
    '.gen-count { font-size: 10pt; color: #6d839f; font-weight: 400; }',
    'table { width: 100%; border-collapse: collapse; font-size: 10pt; }',
    'th, td { border: 1px solid #b9c6d6; padding: 5px 6px; vertical-align: top; text-align: left; line-height: 1.5; }',
    'th { background: #eef3fa; font-weight: 600; }',
    'tr { page-break-inside: avoid; }',
    '.c-name { font-weight: 600; white-space: nowrap; }',
    '.c-zi, .c-sm { white-space: nowrap; }',
    '.notes { margin-top: 10px; page-break-inside: auto; }',
    '.notes h3 { margin: 0 0 6px; font-size: 11.5pt; color: #2f74e6; }',
    '.note-item { display: flex; gap: 8px; font-size: 10pt; line-height: 1.7; padding: 3px 0; border-bottom: 1px dotted #cdd9e8; page-break-inside: avoid; }',
    '.note-name { flex: 0 0 72px; font-weight: 600; }',
    '.note-text { flex: 1; white-space: pre-wrap; }',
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

// 用隐藏 iframe 打印，避免弹窗被浏览器拦截
export function printBook(model) {
  const html = buildBookHtml(model)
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
}
