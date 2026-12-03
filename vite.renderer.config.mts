import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// 多页面：主窗口 index.html + 登录窗 login.html（同一个渲染构建，避免多 forge 入口）
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        login: resolve(__dirname, 'login.html'),
      },
    },
  },
});
