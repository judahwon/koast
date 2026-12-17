import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// GitHub Pages 프로젝트 경로(/koast)는 배포 빌드에만 적용한다.
// 로컬 dev 서버는 base 없이 http://localhost:3369/ 로 접근한다.
const base = process.env.NODE_ENV === 'production' ? '/koast' : '/';

export default defineConfig({
  site: 'https://judahwon.github.io',
  base,
  output: 'static',
  server: { port: 3369, host: true },
  integrations: [react(), sitemap()],
  vite: {
    plugins: [tailwindcss()],
    // 포트가 사용 중이면 다음 포트로 넘어가지 않고 실패하게 해서 주소를 3369 로 고정한다.
    server: { strictPort: true },
  },
});
