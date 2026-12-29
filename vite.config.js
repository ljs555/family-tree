import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

// 版本号规则：
// - 构建（npm run build）：取当前时间戳，每次发版都是新值
// - 开发（npm run dev）：固定 'dev'，由 Vite 的 HMR 负责热更新，不做版本比对
export default defineConfig(({ command }) => {
  const buildVersion = command === 'build' ? String(Date.now()) : 'dev'

  return {
    plugins: [
      react(),
      // 自定义插件：把版本号注入 index.html，并在构建完成后输出 dist/version.json
      {
        name: 'inject-build-version',
        transformIndexHtml(html) {
          return html.replace(/__BUILD_VERSION__/g, buildVersion)
        },
        // 构建结束：写一份 version.json，页面轮询它就能知道线上是否发了新版
        closeBundle() {
          try {
            const dir = resolve(process.cwd(), 'dist')
            mkdirSync(dir, { recursive: true })
            writeFileSync(resolve(dir, 'version.json'), JSON.stringify({ version: buildVersion }))
          } catch (e) {
            console.warn('写出 version.json 失败：', e)
          }
        },
      },
    ],
    // 使用相对路径，适配 GitHub Pages 等子路径部署（如 https://用户名.github.io/仓库名/）
    base: './',
    server: {
      port: 5173,
      host: '127.0.0.1',
    },
  }
})
