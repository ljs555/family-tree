// 冒烟测试：登录 → 打开人物 → 编辑保存 → 删除
// 用法：先 npm run dev，然后 npm run smoke（可用 SMOKE_URL 改地址）
// 每次运行都用全新的浏览器临时目录，所以数据是干净的示例数据，不会污染你本地数据。
import puppeteer from 'puppeteer-core'
import { existsSync } from 'node:fs'

const URL = process.env.SMOKE_URL || 'http://127.0.0.1:5173/'
const BROWSER_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 按文字点击：优先点真正的 button，其次点搜索项/跳过提示这类已知可点元素
// （不能随便点 div，父级 div 的 textContent 也包含目标文字，点了不会触发 React 事件）
async function clickText(page, text, { exact = false } = {}) {
  return page.evaluate(
    (t, ex) => {
      const match = (el) => {
        const s = (el.textContent || '').trim()
        return ex ? s === t : s.includes(t)
      }
      const hit =
        [...document.querySelectorAll('button')].find(match) ||
        [...document.querySelectorAll('.search-item, .particle-skip, a')].find(match)
      if (!hit) return false
      hit.click()
      return true
    },
    text,
    exact
  )
}

// 读当前激活族谱页签里的人数（页签文字形如「族谱 18」）
async function readPersonCount(page) {
  return page.evaluate(() => {
    const tab = document.querySelector('.tree-tab.active')
    const m = (tab?.textContent || '').match(/(\d+)/)
    return m ? Number(m[1]) : null
  })
}

async function waitFor(page, fn, timeout = 8000, label = '') {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await fn()) return true
    await sleep(120)
  }
  throw new Error(`等待超时：${label}`)
}

const executablePath = BROWSER_PATHS.find((p) => existsSync(p))
if (!executablePath) {
  console.error('找不到 Chrome / Edge，请先安装其中一个')
  process.exit(1)
}

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--window-size=1280,900'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 900 })

const errors = []
// 浏览器自动请求的图标 404 与功能无关，忽略掉，避免误报
const IGNORED_404 = /favicon\.ico|vite\.svg/
page.on('pageerror', (e) => errors.push(String(e)))
// 资源 404 单独记录（带 URL），比控制台里那句 "Failed to load resource" 更有用
page.on('response', (res) => {
  if (res.status() >= 400 && !IGNORED_404.test(res.url())) {
    errors.push(`HTTP ${res.status()} ${res.url()}`)
  }
})
page.on('console', (msg) => {
  if (msg.type() !== 'error') return
  const text = msg.text()
  // 这类消息由上面的 response 监听统一记录，这里跳过避免重复
  if (text.includes('Failed to load resource')) return
  errors.push(text)
})

try {
  await page.goto(URL, { waitUntil: 'networkidle2' })

  // 1) 登录
  await page.waitForSelector('input[placeholder="请输入账号"]')
  await page.type('input[placeholder="请输入账号"]', 'admin')
  await page.type('input[placeholder="请输入密码"]', '123456')
  await clickText(page, '登录', { exact: true })
  await waitFor(page, async () => (await readPersonCount(page)) !== null, 10000, '登录后进入族谱页')
  check('1. 登录', true, `当前族谱人数 ${await readPersonCount(page)}`)

  // 跳过开场动画（有就点，没有也继续）
  const introText = await page.evaluate(() => document.body.innerText.includes('点击任意处跳过'))
  if (introText) {
    await clickText(page, '点击任意处跳过')
    await sleep(600)
  }

  // 2) 打开人物（搜索定位后点开，等价于点节点）
  await page.waitForSelector('.search-input')
  await page.type('.search-input', '张德厚')
  await page.waitForSelector('.search-item', { timeout: 5000 })
  const opened = await clickText(page, '张德厚')
  await page.waitForSelector('.person-modal', { timeout: 8000 })
  const title = await page.$eval('.person-modal', (el) => el.textContent)
  check('2. 打开人物弹窗', opened && title.includes('张德厚'), '弹窗已显示')

  // 3) 编辑并保存（在事迹末尾追加标记）
  await clickText(page, '编辑此人')
  await page.waitForSelector('.form-overlay textarea')
  const marker = 'SMOKE-' + Date.now()
  await page.$eval(
    '.form-overlay textarea',
    (el, m) => {
      // React 受控组件必须用原型上的 value setter 赋值，直接 el.value 改了也不进 state
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value'
      ).set
      setter.call(el, (el.value ? el.value + ' ' : '') + m)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    },
    marker
  )
  await clickText(page, '保存', { exact: true })
  await page.waitForSelector('.form-overlay', { hidden: true, timeout: 8000 })
  await page.waitForSelector('.person-modal', { timeout: 8000 })
  await sleep(400)
  const editedOk = await page.evaluate(
    (m) => document.querySelector('.person-modal')?.textContent.includes(m) || false,
    marker
  )
  check('3. 编辑保存', editedOk, editedOk ? '弹窗已显示新事迹' : '未看到修改内容')

  // 4) 删除（页面用自定义确认弹窗，不是原生 confirm）
  const before = await readPersonCount(page)
  await clickText(page, '删除此人')
  await page.waitForSelector('.confirm-dialog', { timeout: 5000 })
  await clickText(page, '删除', { exact: true })
  await sleep(900)
  const after = await readPersonCount(page)
  check('4. 删除人物', before !== null && after === before - 1, `人数 ${before} → ${after}`)

  // 5) 全程无 JS 报错
  check('5. 控制台无报错', errors.length === 0, errors.slice(0, 3).join(' | '))
} catch (err) {
  check('执行过程', false, err.message)
} finally {
  await browser.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n共 ${results.length} 项，失败 ${failed} 项`)
  process.exit(failed === 0 ? 0 : 1)
}
