import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // 使用相对路径，适配 GitHub Pages 等子路径部署（如 https://用户名.github.io/仓库名/）
  base: './',
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
})
