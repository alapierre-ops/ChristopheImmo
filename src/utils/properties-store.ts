import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hasGitHubConfig, putGitHubTextFile } from './github-store';
import type { PropertyJson } from './properties';

const PROPERTIES_PATH = join(process.cwd(), 'src/data/properties.json');

export async function readPropertiesFile(): Promise<PropertyJson[]> {
	const raw = await readFile(PROPERTIES_PATH, 'utf8');
	const data = JSON.parse(raw) as PropertyJson[];
	if (!Array.isArray(data)) {
		throw new Error('properties.json must contain an array.');
	}
	return data;
}

function validateProperties(properties: PropertyJson[]): string | null {
	if (!Array.isArray(properties)) return 'Les données doivent être un tableau.';
	for (const [index, property] of properties.entries()) {
		if (!property.id?.trim()) return `Propriété #${index + 1} : id requis.`;
		if (!property.title?.trim()) return `Propriété ${property.id} : titre requis.`;
		if (typeof property.price !== 'number' || Number.isNaN(property.price)) {
			return `Propriété ${property.id} : prix invalide.`;
		}
		if (typeof property.surface !== 'number' || Number.isNaN(property.surface)) {
			return `Propriété ${property.id} : surface invalide.`;
		}
		if (typeof property.rooms !== 'number' || Number.isNaN(property.rooms)) {
			return `Propriété ${property.id} : nombre de pièces invalide.`;
		}
	}
	const ids = properties.map((p) => p.id);
	if (new Set(ids).size !== ids.length) return 'Les identifiants doivent être uniques.';
	return null;
}

async function writePropertiesLocally(properties: PropertyJson[]): Promise<void> {
	const content = `${JSON.stringify(properties, null, 2)}\n`;
	await writeFile(PROPERTIES_PATH, content, 'utf8');
}

async function commitPropertiesToGitHub(properties: PropertyJson[]): Promise<void> {
	if (!hasGitHubConfig()) return;
	const content = `${JSON.stringify(properties, null, 2)}\n`;
	await putGitHubTextFile('src/data/properties.json', content, 'chore(admin): update properties.json');
}

export type SavePropertiesResult = {
	mode: 'local' | 'github' | 'local+github';
	message: string;
};

export async function savePropertiesFile(
	properties: PropertyJson[]
): Promise<SavePropertiesResult> {
	const validationError = validateProperties(properties);
	if (validationError) {
		throw new Error(validationError);
	}

	const hasGitHub = hasGitHubConfig();

	if (import.meta.env.DEV) {
		await writePropertiesLocally(properties);
		if (hasGitHub) {
			await commitPropertiesToGitHub(properties);
			return {
				mode: 'local+github',
				message: 'Fichier local mis à jour et commit GitHub envoyé (rebuild Netlify en cours).',
			};
		}
		return {
			mode: 'local',
			message: 'Fichier properties.json mis à jour localement.',
		};
	}

	if (hasGitHub) {
		await commitPropertiesToGitHub(properties);
		return {
			mode: 'github',
			message: 'Modifications envoyées sur GitHub. Le site sera reconstruit automatiquement.',
		};
	}

	throw new Error(
		'En production, configurez GITHUB_TOKEN et GITHUB_REPO pour sauvegarder les modifications.'
	);
}
