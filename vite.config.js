import { defineConfig } from 'vite'
import { labAPI } from './lab-server.js'

const middleware = server => { server.middlewares.use(labAPI) }
export default defineConfig({
  base: './',
  build: { rollupOptions: { input: ['index.html', 'connectome.html', 'genetics.html'] } },
  plugins: [{ name: 'tadpole-lab', configureServer: middleware, configurePreviewServer: middleware }],
})
