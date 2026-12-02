import { defineConfig } from 'vite';
import { cp, mkdir, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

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
  }],
  server: { host: true, port: 5173, allowedHosts: true },
  preview: { host: true, port: 4173, allowedHosts: true },
});
