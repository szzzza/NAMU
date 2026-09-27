import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv, Plugin} from 'vite';

function lucideTreeShakePlugin(): Plugin {
  return {
    name: 'lucide-tree-shake',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('/src/') || !code.includes('lucide-react')) return null;
      return code.replace(/import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"];?/g, (_, imports) => {
        const items = imports.split(',').map((s: string) => s.trim()).filter(Boolean);
        return items
          .map((item: string) => {
            const parts = item.split(/\s+as\s+/);
            const orig = parts[0].trim();
            const alias = parts[1] ? parts[1].trim() : orig;
            if (!orig || orig.startsWith('type ') || orig === 'LucideIcon' || orig === 'LucideProps') {
              return '';
            }
            const kebab = orig
              .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
              .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
              .replace(/([a-zA-Z])([0-9])/g, '$1-$2')
              .toLowerCase();
            return `import ${alias} from 'lucide-react/dist/esm/icons/${kebab}.js';`;
          })
          .filter(Boolean)
          .join('\n');
      });
    },
  };
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: '/',
    plugins: [lucideTreeShakePlugin(), react(), tailwindcss()],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: [
        { find: /^date-fns\/locale$/, replacement: 'date-fns/locale/ko' },
        { find: '@', replacement: path.resolve(__dirname, '.') },
      ],
      dedupe: ['react', 'react-dom'],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-datepicker',
        'date-fns',
        'date-fns/locale',
        'motion/react',
        'recharts',
        'react-markdown',
        'react-daum-postcode',
        'pdf-lib',
        '@pdf-lib/fontkit',
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
    build: {
      chunkSizeWarningLimit: 3000,
      sourcemap: false,
      minify: false,
      rollupOptions: {
        external: ['@techstark/opencv-js'],
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/lucide-react')) {
              return 'lucide';
            }
          },
        },
      },
    },
  };
});
