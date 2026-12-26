import { getSecret } from 'astro:env/server';
import { AdminError } from './http';
import {
	conflictMessage,
	groupImages,
	imagePath,
	PROPERTIES_PATH,
	revisionOf,
	type AdminStore,
} from './store';

const REPO = 'alapierre-ops/ChristopheImmo';
const BRANCH = 'main';

type TreeEntry = { path: string; type: string; sha: string };
type Head = { commit: string; tree: string; files: Map<string, string> };

export function createGitHubStore(): AdminStore {
	const token = getSecret('GITHUB_TOKEN');
	if (!token) throw new AdminError('Enregistrement non configuré : GITHUB_TOKEN manquant.', 503);

	async function request(path: string, method = 'GET', body?: unknown): Promise<Response> {
		return fetch(`https://api.github.com/repos/${REPO}/git/${path}`, {
			method,
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: 'application/vnd.github+json',
				'X-GitHub-Api-Version': '2022-11-28',
				'User-Agent': 'site-admin',
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	}

	async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
		const res = await request(path, method, body);
		if (res.ok) return res.json() as Promise<T>;
		console.error(`[admin] GitHub ${method} ${path} : ${res.status} ${await res.text()}`);
		if (res.status === 401 || res.status === 403) {
			throw new AdminError('GitHub refuse l’accès : le jeton GITHUB_TOKEN est expiré ou incomplet.', 502);
		}
		throw new AdminError('GitHub ne répond pas correctement. Réessayez dans un instant.', 502);
	}

	async function readHead(): Promise<Head> {
		const ref = await call<{ object: { sha: string } }>(`ref/heads/${BRANCH}`);
		const commit = await call<{ tree: { sha: string } }>(`commits/${ref.object.sha}`);
		const { tree, truncated } = await call<{ tree: TreeEntry[]; truncated: boolean }>(
			`trees/${commit.tree.sha}?recursive=1`
		);
		if (truncated) throw new AdminError('Trop de fichiers dans le dépôt pour les lister.', 502);
		const files = new Map(tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
		return { commit: ref.object.sha, tree: commit.tree.sha, files };
	}

	async function readBlob(sha: string): Promise<Buffer> {
		const { content } = await call<{ content: string }>(`blobs/${sha}`);
		return Buffer.from(content, 'base64');
	}

	return {
		async read() {
			const { files } = await readHead();
			const revision = files.get(PROPERTIES_PATH);
			if (!revision) throw new AdminError(`${PROPERTIES_PATH} introuvable sur GitHub.`, 502);
			return {
				properties: JSON.parse((await readBlob(revision)).toString('utf8')),
				revision,
				images: groupImages([...files.keys()]),
			};
		},

		async saveBlob(data) {
			const { sha } = await call<{ sha: string }>('blobs', 'POST', {
				content: data.toString('base64'),
				encoding: 'base64',
			});
			return sha;
		},

		async readImage(image) {
			const sha = (await readHead()).files.get(imagePath(image));
			return sha ? readBlob(sha) : null;
		},

		async commit({ revision, content, added, deleted }) {
			const head = await readHead();
			const current = head.files.get(PROPERTIES_PATH);
			// Nouvel essai après une réponse perdue en route : le premier enregistrement est déjà en place.
			const alreadySaved =
				current === revisionOf(content) &&
				added.every((image) => head.files.get(imagePath(image)) === image.blob) &&
				deleted.every((image) => !head.files.has(imagePath(image)));
			if (alreadySaved) return;
			if (current !== revision) throw new AdminError(conflictMessage, 409);

			const file = { mode: '100644', type: 'blob' };
			const { sha: tree } = await call<{ sha: string }>('trees', 'POST', {
				base_tree: head.tree,
				tree: [
					{ ...file, path: PROPERTIES_PATH, content },
					...added.map((image) => ({ ...file, path: imagePath(image), sha: image.blob })),
					...deleted
						.map(imagePath)
						.filter((path) => head.files.has(path))
						.map((path) => ({ ...file, path, sha: null })),
				],
			});
			if (tree === head.tree) return;

			const { sha: commit } = await call<{ sha: string }>('commits', 'POST', {
				message: 'Mettre à jour les annonces depuis l’espace admin.',
				tree,
				parents: [head.commit],
			});

			// Sans `force` : GitHub refuse (422) si quelqu'un a poussé entre la lecture et ici.
			const res = await request(`refs/heads/${BRANCH}`, 'PATCH', { sha: commit, force: false });
			if (res.status === 422 || res.status === 409) throw new AdminError(conflictMessage, 409);
			if (!res.ok) {
				console.error(`[admin] GitHub PATCH ref : ${res.status} ${await res.text()}`);
				throw new AdminError('GitHub a refusé l’enregistrement. Réessayez dans un instant.', 502);
			}
		},
	};
}
