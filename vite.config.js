import { defineConfig } from 'vite';
import { cp, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validateLayout, formatLayout } from './src/editor/layoutSchema.js';

const LAYOUT_FILE = resolve('src/world/level-layout.json');

/**
 * Level Designer Console (editor.html) dev-server endpoints. Dev only (`apply: 'serve'`): production builds and the
 * game at `/` never see them.
 *   GET  /__editor/layout  -> the level-layout.json currently on disk
 *   POST /__editor/save    -> validate + write level-layout.json (atomic), answers { ok, bytes } or { ok: false, errors }
 *   GET  /?editor          -> 302 to /editor.html
 */
function levelEditorApi() {
  const send = (res, code, body) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  return {
    name: 'grindworks-level-editor-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://local');
        if (url.pathname === '/' && url.searchParams.has('editor')) {
          url.searchParams.delete('editor');
          res.statusCode = 302;
          res.setHeader('Location', `/editor.html${url.search}`);
          res.end();
          return;
        }
        if (!url.pathname.startsWith('/__editor/')) return next();
        try {
          if (req.method === 'GET' && url.pathname === '/__editor/layout') {
            return send(res, 200, JSON.parse(await readFile(LAYOUT_FILE, 'utf8')));
          }
          if (req.method === 'POST' && url.pathname === '/__editor/save') {
            // JSON-only + same-origin: a cross-site page can't write the file (non-simple content type => preflight).
            if (!String(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, { ok: false, errors: ['expected application/json'] });
            const origin = req.headers.origin;
            if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { ok: false, errors: ['cross-origin save refused'] });
            let raw = '';
            for await (const chunk of req) { raw += chunk; if (raw.length > 2e6) return send(res, 413, { ok: false, errors: ['payload too large'] }); }
            let layout;
            try { layout = JSON.parse(raw); } catch { return send(res, 400, { ok: false, errors: ['body is not valid JSON'] }); }
            const errors = validateLayout(layout);
            if (errors.length) return send(res, 422, { ok: false, errors });
            const text = formatLayout(layout);
            const tmp = `${LAYOUT_FILE}.${process.pid}.tmp`;
            await writeFile(tmp, text);
            await rename(tmp, LAYOUT_FILE);
            server.config.logger.info(`[editor] saved src/world/level-layout.json (${text.length} bytes)`, { timestamp: true });
            return send(res, 200, { ok: true, bytes: text.length, file: 'src/world/level-layout.json' });
          }
          return send(res, 404, { ok: false, errors: ['unknown editor endpoint'] });
        } catch (err) {
          return send(res, 500, { ok: false, errors: [String(err?.message ?? err)] });
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [{
    name: 'copy-music',
    apply: 'build',
    async writeBundle(outputOptions) {
      const destination = resolve(outputOptions.dir, 'music');
      await mkdir(destination, { recursive: true });
      const files = await readdir('music');
      await Promise.all(files.filter(file => file.endsWith('.m4a')).map(file =>
        cp(resolve('music', file), resolve(destination, file))
      ));
    },
  }, levelEditorApi()],
  build: {
    rollupOptions: {
      input: { main: resolve('index.html'), editor: resolve('editor.html') },
    },
  },
  server: { host: true, port: 5173, allowedHosts: true },
  preview: { host: true, port: 4173, allowedHosts: true },
});
