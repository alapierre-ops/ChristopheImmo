/// <reference types="astro/client" />

interface ImportMetaEnv {
	readonly ADMIN_PASSWORD?: string;
	readonly GITHUB_TOKEN?: string;
	readonly GITHUB_REPO?: string;
	readonly GITHUB_BRANCH?: string;
	readonly PUBLIC_POSTHOG_KEY?: string;
	readonly PUBLIC_SITE_URL?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
