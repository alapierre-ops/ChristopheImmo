// @ts-check
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import netlify from '@astrojs/netlify';
import { defineConfig } from 'astro/config';

/** Adresse publique, utilisée dans les URL canoniques et les aperçus de partage (OG). */
const site = 'https://christopheimmo.axel-lapierre.dev';

function robotsTxtIntegration() {
	return {
		name: 'robots-txt',
		hooks: {
			/** @param {{ dir: URL }} opts */
			'astro:build:done': ({ dir }) => {
				// Pas de Disallow : Google doit pouvoir lire les pages pour voir leur `noindex`.
				const body = ['User-agent: *', 'Allow: /', ''].join('\n');
				writeFileSync(fileURLToPath(new URL('robots.txt', dir)), body);
			},
		},
	};
}

// https://astro.build/config
export default defineConfig({
	site,
	output: 'static',
	adapter: netlify(),
	integrations: [robotsTxtIntegration()],
	vite: {
		// Avoids dev-server 504 "Outdated Optimize Dep" on Leaflet after dep changes / HMR
		optimizeDeps: {
			include: ['leaflet'],
		},
	},
});
