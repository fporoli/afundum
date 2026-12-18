import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, defaultClientConditions, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { inPluginOrder, pluginApiMismatch } from '../../packages/shared/src/pluginApi.ts';
import { PRODUCT } from '../../packages/shared/src/product.ts';

/**
 * `virtual:apensum-plugins`: imports the web entry (package.json `apensum.web`) of every plugin
 * under <repo>/plugins/<id> and exports them as an array (apps/web/src/plugins.ts reads it), and
 * `permissions`: the permission objects of every plugin's manifest (`apensum.permissions`).
 * A plugin is part of the bundle when its folder is there at build time; docs/PLUGINS.md.
 */
function apensumPlugins(): Plugin {
  const id = 'virtual:apensum-plugins';
  const resolved = `\0${id}`;
  const dir = resolve(import.meta.dirname, process.env.APENSUM_PLUGINS_DIR?.trim() || '../../plugins');
  const manifests = () => {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && existsSync(join(dir, e.name, 'package.json')))
      .map((e) => ({ name: e.name, manifest: JSON.parse(readFileSync(join(dir, e.name, 'package.json'), 'utf8')).apensum }))
      .filter((p) => p.manifest);
  };
  return {
      name: 'apensum-plugins',
      resolveId: (source) => (source === id ? resolved : undefined),
      load(source) {
        if (source !== resolved) return undefined;
        // A plugin after the plugins it requires (apensum.requires); a missing one stops the build.
        const found = inPluginOrder(manifests());
        // A changed manifest (permissions, version, names) rebuilds this module; a new plugin folder needs a restart.
        for (const p of found) this.addWatchFile(join(dir, p.name, 'package.json'));
        for (const p of found) {
          const mismatch = pluginApiMismatch(p.manifest.id ?? p.name, p.manifest.apensumApi);
          if (mismatch) throw new Error(mismatch);
        }
        const files = found.filter((p) => p.manifest.web).map((p) => join(dir, p.name, p.manifest.web));
        const permissions = found.flatMap((p) => p.manifest.permissions ?? []);
        return [
          ...files.map((f, i) => `import plugin${i} from ${JSON.stringify(f)};`),
          `export default [${files.map((_, i) => `plugin${i}`).join(', ')}];`,
          `export const permissions = ${JSON.stringify(permissions)};`,
          `export const manifests = ${JSON.stringify(found.map((p) => ({ id: p.manifest.id, legacyNames: p.manifest.legacyNames === true, module: p.manifest.module?.id ?? null })))};`,
        ].join('\n');
      },
    };
  }

  // The dev server's ports come from the env file (`npm run dev:web` runs through scripts/with-env.mjs): WEB_PORT, and the
  // host-run API on API_PORT, which the pages call unless VITE_API_URL says otherwise (the defaults are afundum's dev, N=3).
  const webPort = Number(process.env.WEB_PORT || 3003);
  const apiPort = Number(process.env.API_PORT || 8003);

  export default defineConfig(({ command }) => {
    // Only the dev server: a build gets VITE_API_URL from its environment (apps/web/Dockerfile).
    if (command === 'serve') process.env.VITE_API_URL ||= `http://localhost:${apiPort}/api/v1`;
    return {
    // index.html names the product as %PRODUCT_NAME% (packages/shared/src/product.ts).
    plugins: [react(), apensumPlugins(), { name: 'product-name', transformIndexHtml: (html: string) => html.replaceAll('%PRODUCT_NAME%', PRODUCT.name) }],
    // `source` makes @apensum/shared resolve to its TypeScript sources, so the web build never needs it built first.
    resolve: { conditions: ['source', ...defaultClientConditions] },
    server: { port: webPort, strictPort: true, proxy: { '/api': `http://localhost:${apiPort}` } },
    build: {
      rolldownOptions: {
        // The app, and a website's members' page (public.html, publicMain.tsx), which runs only the plugins' public routes.
        input: { main: resolve(import.meta.dirname, 'index.html'), public: resolve(import.meta.dirname, 'public.html') },
        output: {
          codeSplitting: {
            groups: [
              { name: 'react-vendor', test: /\/node_modules\/(react|react-dom|scheduler)\// },
              { name: 'mui-charts', test: /\/node_modules\/(@mui\/x-charts|d3-)/ },
              { name: 'mui-pickers', test: /\/node_modules\/(@mui\/x-date-pickers|dayjs)\// },
              { name: 'mui-core', test: /\/node_modules\/(@mui\/|@emotion\/)/ },
              { name: 'i18n-dictionaries', test: /\/src\/dictionaries\.ts$/ },
            ],
          },
        },
      },
    },
  };
});
