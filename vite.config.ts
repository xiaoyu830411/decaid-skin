/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import legacy from '@vitejs/plugin-legacy'

// base './'：skin 安装后被服务在子目录（web-ui/easy-mode/），资源必须相对引用。
export default defineConfig({
  base: './',
  plugins: [
    react(),
    legacy({ targets: ['chrome >= 64', 'android >= 9'] }),
  ],
  build: {
    target: 'es2018',
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
})
