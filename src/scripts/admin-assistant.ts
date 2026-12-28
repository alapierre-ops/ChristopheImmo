import type { FieldChange } from '../utils/property-edits';
import { diffWords, shortenDiff } from '../utils/word-diff';
import { element } from './admin-dom';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };
/** Ce que l'admin a fait d'une réponse de l'assistant. */
export type AssistantResult = {
	reply: string;
	changes: FieldChange[];
	/** Modifications impossibles et contradictions restantes. */
	notes: string[];
};

type Options = {
	/** Envoie la demande et applique la réponse au brouillon. `null` si la session a expiré. */
	ask: (request: string, history: ChatMessage[]) => Promise<AssistantResult | null>;
	/** Annule des modifications. Renvoie le nombre de champs rétablis, ou `null` si c'est impossible pour l'instant. */
	undo: (changes: FieldChange[]) => number | null;
	open: (id: string) => void;
};

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** L'avant/après d'un champ, avec les mots retirés et ajoutés. */
function renderChange({ label, before, after }: FieldChange) {
	const item = element('li', 'admin-change');
	const text = element('p', 'admin-change__text');
	const parts = shortenDiff(diffWords(before, after));
	text.append(
		...parts.map((part) => {
			if (part.type === 'same') return part.text;
			const mark = document.createElement(part.type === 'added' ? 'ins' : 'del');
			mark.textContent = part.text;
			return mark;
		})
	);
	item.append(element('span', 'admin-change__label', label), text);
	return item;
}

export function createAssistant({ ask, undo, open }: Options) {
	const panel = byId('assistant');
	const log = byId('assistant-log');
	const form = byId<HTMLFormElement>('assistant-form');
	const input = byId<HTMLTextAreaElement>('assistant-input');
	const send = byId<HTMLButtonElement>('assistant-send');
	const history: ChatMessage[] = [];
	let busy = false;

	function addMessage(kind: 'user' | 'assistant' | 'error', text: string) {
		const message = element('div', `admin-message admin-message--${kind}`);
		message.append(element('p', 'admin-message__text', text));
		log.append(message);
		log.classList.remove('admin-hidden');
		log.scrollTop = log.scrollHeight;
		return message;
	}

	function renderChanges(changes: FieldChange[]) {
		const box = element('div', 'admin-changes');
		for (const id of new Set(changes.map((change) => change.id))) {
			const own = changes.filter((change) => change.id === id);
			const title = element('button', 'admin-changes__title', own[0].title);
			title.type = 'button';
			title.title = 'Ouvrir ce bien';
			title.addEventListener('click', () => open(id));
			const items = element('ul', 'admin-changes__list');
			items.append(...own.map(renderChange));
			box.append(title, items);
		}
		const cancel = element('button', 'admin-btn admin-btn--secondary', 'Annuler ces modifications');
		cancel.type = 'button';
		cancel.addEventListener('click', () => {
			const reverted = busy ? null : undo(changes);
			if (reverted === null) return;
			cancel.disabled = true;
			cancel.textContent =
				reverted === changes.length
					? 'Modifications annulées'
					: `${reverted} champ(s) rétabli(s) sur ${changes.length} : les autres ont changé depuis`;
			if (!reverted) return;
			history.push(
				{ role: 'user', content: `J'ai annulé des modifications (${reverted} champ(s) sur ${changes.length}).` },
				{ role: 'assistant', content: "C'est noté." }
			);
		});
		box.append(cancel);
		return box;
	}

	async function submit() {
		const request = input.value.trim();
		if (!request || busy) return;
		busy = true;
		send.disabled = true;
		addMessage('user', request);
		input.value = '';
		const pending = addMessage('assistant', 'Je regarde les annonces…');
		pending.classList.add('is-pending');
		try {
			const result = await ask(request, history);
			pending.remove();
			if (!result) {
				input.value = request;
				return;
			}
			const { reply, changes, notes } = result;
			const message = addMessage('assistant', reply);
			if (notes.length) {
				const list = element('ul', 'admin-message__notes');
				list.append(...notes.map((note) => element('li', '', note)));
				message.append(list);
			}
			if (changes.length) message.append(renderChanges(changes));
			// Le début de la réponse d'abord : l'avant/après peut être long.
			log.scrollTop = message.offsetTop - log.offsetTop;
			// L'assistant doit savoir ce qui n'a pas marché s'il est relancé.
			const outcome = [reply || '…', ...notes].join('\n').slice(0, 4000);
			history.push({ role: 'user', content: request }, { role: 'assistant', content: outcome });
		} catch (error) {
			pending.remove();
			addMessage('error', error instanceof Error ? error.message : 'Erreur inattendue.');
			input.value = request;
		} finally {
			busy = false;
			send.disabled = false;
			input.focus({ preventScroll: true });
		}
	}

	form.addEventListener('submit', (event) => {
		event.preventDefault();
		void submit();
	});
	input.addEventListener('keydown', (event) => {
		if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
		event.preventDefault();
		void submit();
	});

	return { show: (enabled: boolean) => panel.classList.toggle('admin-hidden', !enabled) };
}
