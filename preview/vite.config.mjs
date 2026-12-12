import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const here = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
  root: resolve(here, '../client'),
  plugins: [{ name: 'preview-fields', enforce: 'pre', transform(code, id) {
    if (!id.endsWith('/client/src/App.tsx')) return;
    return code.replace('import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };', '').replace('actionFields<typeof Actions>()', '({ addTodo: { title: {}, note: {}, estimateMinutes: {} }, updateTodo: { title: {}, note: {}, estimateMinutes: {} } })');
  } }, react(), tailwindcss()],
  resolve: { alias: [
    { find: '@hatch/space-sdk/fields', replacement: resolve(here, 'fields.js') },
    { find: '@hatch/space-sdk/client', replacement: resolve(here, 'sdk.jsx') },
    { find: '@hatch/space-sdk/icons', replacement: resolve(here, 'icons.jsx') },
    { find: /^tailwindcss$/, replacement: resolve(here, 'node_modules/tailwindcss/index.css') },
    { find: /^tailwindcss-safe-area$/, replacement: resolve(here, 'node_modules/tailwindcss-safe-area/index.css') },
    ...['react', 'react-dom', '@tanstack/react-query', 'recharts'].map(name => ({ find: new RegExp('^' + name + '(?=/|$)'), replacement: resolve(here, 'node_modules', name) }))
  ] },
  server: { host: '127.0.0.1', port: 4173, strictPort: true, fs: { allow: [resolve(here, '..')] } }
});
