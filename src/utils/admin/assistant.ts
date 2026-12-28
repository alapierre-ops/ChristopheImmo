import Anthropic from '@anthropic-ai/sdk';
import { getSecret } from 'astro:env/server';
import type { PropertyJson } from '../properties';
import { findInconsistencies } from '../property-consistency';
import { isPropertyEdits, type PropertyEdits } from '../property-edits';
import { FIELD_LABELS, FIELD_NAMES, getFieldText } from '../property-fields';
import { AdminError } from './http';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };
export type AssistantReply = { reply: string; edits: PropertyEdits };

const MODEL = 'claude-opus-5-6';
/** Netlify coupe une fonction au bout de 60 secondes : on s'arrête avant, avec un message clair. */
const TIMEOUT_MS = 50_000;
const MAX_TOKENS = 16_000;

const SYSTEM = `Tu aides Christophe à modifier les annonces de son site de locations meublées à Avignon. Il écrit en français, tu réponds en français, simplement et brièvement, en le vouvoyant.

Tu reçois à chaque message l'état actuel des annonces (le brouillon ouvert dans son espace admin) et sa demande. Tu réponds avec les modifications à faire. Elles sont appliquées au brouillon, Christophe voit l'avant/après, puis c'est lui qui enregistre. Tu ne publies rien.

Comment modifier :
- "replacements" : remplace un texte exact partout où il apparaît, dans les biens et les champs indiqués. C'est le bon choix pour les changements répétés (année de bail, orthographe, prix cité dans un texte). "find" doit être copié à l'identique depuis l'annonce, espaces et accents compris, et contenir assez de contexte pour ne pas toucher autre chose : « 500 m des » plutôt que « m ».
- "values" : réécrit un champ en entier. À réserver aux champs courts, ou à un texte vraiment réécrit. Une valeur vide efface le champ.
- Les remplacements sont appliqués d'abord, dans l'ordre, puis les valeurs. Ne modifie pas le même champ des deux façons.
- Le titre, l'adresse, le loyer, la surface et le nombre de pièces ne peuvent pas être vides. price, surface et rooms sont des nombres seuls. available et isColocation valent « oui » ou « non ». features contient un équipement par ligne. Dans longDescription, une ligne vide sépare deux paragraphes.

Règles :
- Fais ce qui est demandé, et rien d'autre : pas de reformulation ni de correction en plus. Si tu remarques autre chose, dis-le dans ta réponse sans le modifier.
- La même information est souvent écrite à plusieurs endroits : champ, description courte, description complète, équipements, caution. Quand une information change, change-la partout dans l'annonce concernée. Exemples : la période de bail et les dates dans les textes ; le loyer total, le loyer par personne, le détail des charges et la caution.
- N'invente jamais une information, un prix ou une date. S'il manque quelque chose, ou si la demande peut se comprendre de plusieurs façons avec un résultat différent, ne modifie rien et pose une seule question courte.
- Si aucun bien n'est nommé, il s'agit sans doute de celui ouvert à l'écran. « Toutes les annonces » veut dire toutes.
- Garde le style de Christophe : mêmes tournures, mêmes abréviations, même mise en forme.
- Tu ne peux pas toucher aux photos, à la carte, à l'ordre des biens, ni ajouter ou supprimer un bien : indique-lui de le faire dans le formulaire.

Dans "reply", dis en une à trois phrases ce que tu as changé et dans quels biens, ou pose ta question. Pas de liste des changements : l'avant/après s'affiche juste en dessous. Nomme les biens par leur titre, jamais par leur numéro, et les champs par leur nom en français.`;

const textList = { type: 'array', items: { type: 'string' } } as const;
const fieldName = { type: 'string', enum: FIELD_NAMES } as const;

const REPLY_SCHEMA = {
	type: 'object',
	additionalProperties: false,
	required: ['reply', 'replacements', 'values'],
	properties: {
		reply: { type: 'string', description: 'Réponse affichée à Christophe.' },
		replacements: {
			type: 'array',
			description: 'Remplacements exacts. Liste vide si aucun.',
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['ids', 'fields', 'find', 'replace'],
				properties: {
					ids: { ...textList, description: 'Numéros des biens concernés.' },
					fields: { type: 'array', items: fieldName },
					find: { type: 'string' },
					replace: { type: 'string' },
				},
			},
		},
		values: {
			type: 'array',
			description: 'Champs réécrits en entier. Liste vide si aucun.',
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['id', 'field', 'value'],
				properties: { id: { type: 'string' }, field: fieldName, value: { type: 'string' } },
			},
		},
	},
};

/** L'assistant est facultatif : sans clé, l'admin fonctionne comme avant. */
export const isAssistantEnabled = () => Boolean(getSecret('ANTHROPIC_API_KEY'));

function describe(property: PropertyJson) {
	const fields = FIELD_NAMES.map((name) => [name, getFieldText(property, name)] as const);
	const warnings = findInconsistencies(property);
	return {
		id: property.id,
		...Object.fromEntries(fields.filter(([, text]) => text !== '')),
		...(warnings.length ? { contradictions_reperees: warnings } : {}),
	};
}

function buildRequest(request: string, properties: PropertyJson[], selectedId: string | null) {
	const today = new Date().toLocaleDateString('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' });
	return [
		`<champs>\n${JSON.stringify(FIELD_LABELS)}\n</champs>`,
		`<annonces>\n${JSON.stringify(properties.map(describe), null, 1)}\n</annonces>`,
		`Nous sommes le ${today}. Bien ouvert à l'écran : ${selectedId ?? 'aucun'}.`,
		`<demande>\n${request}\n</demande>`,
	].join('\n\n');
}

function toAdminError(error: unknown): AdminError {
	if (error instanceof Anthropic.APIUserAbortError || error instanceof Anthropic.APIConnectionTimeoutError) {
		return new AdminError("L'assistant a mis trop de temps. Essayez une demande plus petite, par exemple un bien à la fois.", 504);
	}
	console.error('[admin] assistant :', error);
	if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
		return new AdminError("L'assistant n'est pas accessible : la clé ANTHROPIC_API_KEY est refusée.", 502);
	}
	if (error instanceof Anthropic.RateLimitError) {
		return new AdminError("L'assistant a atteint sa limite d'utilisation. Réessayez plus tard.", 503);
	}
	return new AdminError("L'assistant ne répond pas. Réessayez dans un instant, ou utilisez le formulaire.", 502);
}

export async function askAssistant(
	request: string,
	history: ChatMessage[],
	properties: PropertyJson[],
	selectedId: string | null
): Promise<AssistantReply> {
	const apiKey = getSecret('ANTHROPIC_API_KEY');
	if (!apiKey) throw new AdminError("L'assistant n'est pas configuré : ANTHROPIC_API_KEY manquant.", 503);

	const client = new Anthropic({ apiKey, maxRetries: 1 });
	const response = await client.messages
		.create(
			{
				model: MODEL,
				max_tokens: MAX_TOKENS,
				system: SYSTEM,
				output_config: { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA } },
				messages: [...history, { role: 'user', content: buildRequest(request, properties, selectedId) }],
			},
			{ signal: AbortSignal.timeout(TIMEOUT_MS) }
		)
		.catch((error: unknown) => {
			throw toAdminError(error);
		});

	if (response.stop_reason === 'max_tokens') {
		throw new AdminError('La demande est trop longue pour une seule fois. Essayez un bien à la fois.', 502);
	}
	const text = response.content.findLast((block) => block.type === 'text')?.text;
	const answer = response.stop_reason === 'end_turn' && text ? parse(text) : null;
	if (!answer) {
		console.error(`[admin] assistant : réponse inutilisable (${response.stop_reason})`);
		throw new AdminError("L'assistant n'a pas su répondre. Reformulez votre demande.", 502);
	}
	return answer;
}

function parse(text: string): AssistantReply | null {
	try {
		const { reply, ...edits } = JSON.parse(text);
		return typeof reply === 'string' && isPropertyEdits(edits) ? { reply, edits } : null;
	} catch {
		return null;
	}
}
