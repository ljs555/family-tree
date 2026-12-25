import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 生成构建版本号（时间戳），用于 index.html 的自动刷新机制
const buildVersion = () => String(Date.now())

export default defineConfig({
  plugins: [
    react(),
    // 自定义插件：构建时把 index.html 里的 __BUILD_VERSION__ 替换为真实版本号
    {
      name: 'inject-build-version',
      transformIndexHtml(html) {
        return html.replace(/__BUILD_VERSION__/g, buildVersion())
      },
    },
  ],
  // 使用相对路径，适配 GitHub Pages 等子路径部署（如 https://用户名.github.io/仓库名/）
  base: './',
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
})
