type GitHubFileResponse = { sha?: string; content?: string; encoding?: string };

function getGitHubConfig() {
	const token = import.meta.env.GITHUB_TOKEN;
	const repo = import.meta.env.GITHUB_REPO;
	const branch = import.meta.env.GITHUB_BRANCH ?? 'main';
	if (!token || !repo) return null;
	return { token, repo, branch };
}

function githubHeaders(token: string, extra: Record<string, string> = {}) {
	return {
		Authorization: `Bearer ${token}`,
		Accept: 'application/vnd.github+json',
		'X-GitHub-Api-Version': '2022-11-28',
		...extra,
	};
}

function apiUrl(repo: string, filePath: string, branch: string) {
	return `https://api.github.com/repos/${repo}/contents/${filePath}?ref=${encodeURIComponent(branch)}`;
}

export function hasGitHubConfig(): boolean {
	return getGitHubConfig() !== null;
}

export async function getGitHubFileSha(filePath: string): Promise<string | undefined> {
	const config = getGitHubConfig();
	if (!config) return undefined;

	const res = await fetch(apiUrl(config.repo, filePath, config.branch), {
		headers: githubHeaders(config.token),
	});

	if (res.status === 404) return undefined;
	if (!res.ok) {
		throw new Error(`GitHub API error (${res.status}).`);
	}

	const data = (await res.json()) as GitHubFileResponse;
	return data.sha;
}

export async function putGitHubFile(
	filePath: string,
	content: Buffer,
	message: string
): Promise<void> {
	const config = getGitHubConfig();
	if (!config) {
		throw new Error('GITHUB_TOKEN et GITHUB_REPO requis pour cette opération.');
	}

	const sha = await getGitHubFileSha(filePath);
	const res = await fetch(`https://api.github.com/repos/${config.repo}/contents/${filePath}`, {
		method: 'PUT',
		headers: githubHeaders(config.token, { 'Content-Type': 'application/json' }),
		body: JSON.stringify({
			message,
			content: content.toString('base64'),
			branch: config.branch,
			...(sha ? { sha } : {}),
		}),
	});

	if (!res.ok) {
		const body = await res.text();
		throw new Error(`GitHub commit failed (${res.status}): ${body}`);
	}
}

export async function putGitHubTextFile(
	filePath: string,
	content: string,
	message: string
): Promise<void> {
	await putGitHubFile(filePath, Buffer.from(content, 'utf8'), message);
}

export async function listGitHubDirectory(dirPath: string): Promise<string[]> {
	const config = getGitHubConfig();
	if (!config) return [];

	const res = await fetch(apiUrl(config.repo, dirPath, config.branch), {
		headers: githubHeaders(config.token),
	});

	if (res.status === 404) return [];
	if (!res.ok) {
		throw new Error(`GitHub API error (${res.status}).`);
	}

	const data = (await res.json()) as Array<{ name?: string; type?: string }>;
	if (!Array.isArray(data)) return [];
	return data.filter((item) => item.type === 'file' && item.name).map((item) => item.name!);
}

export async function deleteGitHubFile(filePath: string, message: string): Promise<void> {
	const config = getGitHubConfig();
	if (!config) {
		throw new Error('GITHUB_TOKEN et GITHUB_REPO requis pour cette opération.');
	}

	const sha = await getGitHubFileSha(filePath);
	if (!sha) return;

	const res = await fetch(`https://api.github.com/repos/${config.repo}/contents/${filePath}`, {
		method: 'DELETE',
		headers: githubHeaders(config.token, { 'Content-Type': 'application/json' }),
		body: JSON.stringify({
			message,
			sha,
			branch: config.branch,
		}),
	});

	if (!res.ok) {
		const body = await res.text();
		throw new Error(`GitHub delete failed (${res.status}): ${body}`);
	}
}
