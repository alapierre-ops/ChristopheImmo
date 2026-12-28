import type { PropertyJson } from '../utils/properties';
import { findInconsistencies } from '../utils/property-consistency';
import { applyEdits, revertChanges, type PropertyEdits } from '../utils/property-edits';
import { assign, getFieldText, isFieldName, setFieldText } from '../utils/property-fields';
import { applyImageOrder, toImagePaths } from '../utils/property-images';
import { findPropertyProblem } from '../utils/property-validation';
import { createAssistant, type AssistantResult, type ChatMessage } from './admin-assistant';
import { element } from './admin-dom';
import { preparePhoto } from './admin-image';
import { createZoneMap, DEFAULT_RADIUS } from './admin-map';

type Snapshot = {
	properties: PropertyJson[];
	revision: string;
	images: Record<string, string[]>;
};
type NewPhoto = { folder: string; filename: string; blob: string; preview: string };
type StatusType = 'error' | 'success' | 'info';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const form = $<HTMLFormElement>('property-form');
const saveBtn = $<HTMLButtonElement>('save-btn');
const resetBtn = $<HTMLButtonElement>('reset-btn');
const uploadInput = $<HTMLInputElement>('image-upload');
const radiusInput = $<HTMLInputElement>('radius');
const gallery = $('image-gallery');
const previewBtn = $<HTMLButtonElement>('preview-btn');
const previewDialog = $<HTMLDialogElement>('preview-dialog');
const previewFrame = $<HTMLIFrameElement>('preview-frame');
const warningsDialog = $<HTMLDialogElement>('warnings-dialog');
const useImageCdn = $('admin').dataset.imageCdn === 'true';

/** Dernière version enregistrée ; `null` tant que rien n'est chargé. */
let saved: Snapshot | null = null;
let properties: PropertyJson[] = [];
let selectedId: string | null = null;
/** Photos envoyées au serveur mais pas encore rattachées au site, par chemin. */
const newPhotos = new Map<string, NewPhoto>();
/** Aperçus gardés après l'enregistrement, le temps que le site se reconstruise. */
const previews = new Map<string, string>();
/** Photos retirées, par chemin. */
const deletedPhotos = new Map<string, { folder: string; filename: string }>();
let busy = false;
let draggedPhoto: string | null = null;
let map: ReturnType<typeof createZoneMap> | null = null;

const photoKey = (folder: string, filename: string) => `${folder}/${filename}`;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const selected = () => properties.find((p) => p.id === selectedId);

// --- Serveur ---

class SessionExpired extends Error {}

async function request(url: string, init?: RequestInit): Promise<Response> {
	const res = await fetch(url, init).catch(() => {
		throw new Error('Connexion impossible. Vérifiez votre accès à Internet.');
	});
	if (res.ok) return res;
	const data = await res.json().catch(() => ({}));
	const message = data.error ?? `Erreur du serveur (${res.status}).`;
	if (res.status === 401 && !url.endsWith('/login')) {
		showLogin('Session expirée : reconnectez-vous, vos modifications sont conservées.');
		throw new SessionExpired(message);
	}
	throw new Error(message);
}

const api = <T>(path: string, init?: RequestInit): Promise<T> =>
	request(`/api/admin/${path}`, init).then((res) => res.json());

const sendJson = (method: string, body: unknown): RequestInit => ({
	method,
	headers: { 'Content-Type': 'application/json' },
	body: JSON.stringify(body),
});

// --- État ---

/** Texte de comparaison qui ignore l'ordre des champs : un champ vidé puis rétabli se retrouve à la fin. */
const contentOf = (value: unknown) =>
	JSON.stringify(value, (_key, item) =>
		item && typeof item === 'object' && !Array.isArray(item)
			? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
			: item
	);

function isDirty(): boolean {
	return (
		saved !== null &&
		(newPhotos.size > 0 ||
			deletedPhotos.size > 0 ||
			contentOf(properties) !== contentOf(saved.properties))
	);
}

function useSnapshot(snapshot: Snapshot) {
	saved = snapshot;
	properties = clone(snapshot.properties);
	newPhotos.clear();
	deletedPhotos.clear();
	if (!selected()) selectedId = properties[0]?.id ?? null;
}

function photosOf(property: PropertyJson): string[] {
	const folder = property.imagesFolder;
	if (!folder) return [];
	const added = [...newPhotos.values()].filter((p) => p.folder === folder).map((p) => p.filename);
	const existing = (saved?.images[folder] ?? []).filter(
		(filename) => !deletedPhotos.has(photoKey(folder, filename))
	);
	return applyImageOrder([...existing, ...added], property.imageOrder);
}

// --- Affichage ---

function setStatus(el: HTMLElement, message: string, type: StatusType = 'info') {
	el.textContent = message;
	el.classList.toggle('admin-hidden', !message);
	for (const t of ['error', 'success', 'info']) {
		el.classList.toggle(`admin-status--${t}`, t === type);
	}
}

const setSaveStatus = (message: string, type?: StatusType) =>
	setStatus($('admin-status'), message, type);
const setPhotoStatus = (message: string, type?: StatusType) =>
	setStatus($('images-status'), message, type);

function showError(error: unknown, show = setSaveStatus) {
	if (error instanceof SessionExpired) show('');
	else show(error instanceof Error ? error.message : 'Erreur inattendue.', 'error');
}

function showLogin(message = '') {
	$('admin-app').classList.add('admin-hidden');
	$('admin-login').classList.remove('admin-hidden');
	setStatus($('login-error'), message, 'error');
	$('password').focus();
}

function button(label: string, title: string, onClick: () => void, disabled = false) {
	const el = document.createElement('button');
	el.type = 'button';
	el.textContent = label;
	el.title = title;
	el.setAttribute('aria-label', title);
	el.disabled = disabled;
	el.addEventListener('click', onClick);
	return el;
}

const UNSAVED = 'Modifications non enregistrées.';

function refreshSaveBar() {
	const dirty = isDirty();
	saveBtn.disabled = busy || !dirty;
	resetBtn.disabled = busy || !dirty;
	previewBtn.disabled = busy || !selected();
	if (dirty && !busy) setSaveStatus(UNSAVED);
	else if (!dirty && $('admin-status').textContent === UNSAVED) setSaveStatus('');
}

function renderList() {
	$('property-count').textContent = String(properties.length);
	$('property-list').replaceChildren(
		...properties.map((property, index) => {
			const item = element('li', 'admin-property-item');
			item.classList.toggle('is-active', property.id === selectedId);

			const open = element('button', 'admin-property-item__open');
			open.type = 'button';
			if (property.id === selectedId) open.setAttribute('aria-current', 'true');
			const available = property.available !== false;
			open.append(
				element('span', 'admin-property-item__title', property.title || 'Sans titre'),
				element('span', 'admin-property-item__meta', `${property.price || '…'} €/mois`),
				element(
					'span',
					`admin-badge admin-badge--${available ? 'available' : 'unavailable'}`,
					available ? 'Disponible' : 'Indisponible'
				)
			);
			if (findInconsistencies(property).length) {
				open.append(element('span', 'admin-badge admin-badge--warning', 'À vérifier'));
			}
			open.addEventListener('click', () => select(property.id));

			const moves = element('div', 'admin-property-item__moves');
			moves.append(
				button('↑', 'Monter', () => moveProperty(index, -1), index === 0),
				button('↓', 'Descendre', () => moveProperty(index, 1), index === properties.length - 1)
			);
			item.append(open, moves);
			return item;
		})
	);
}

function photoSource(folder: string, filename: string): string {
	const local = previews.get(photoKey(folder, filename));
	if (local) return local;
	const [path] = toImagePaths(folder, [encodeURIComponent(filename)]);
	return useImageCdn ? `/.netlify/images?${new URLSearchParams({ url: path, w: '400' })}` : path;
}

function renderPhotos() {
	const property = selected();
	if (!property) return;
	const folder = property.imagesFolder ?? '';
	const photos = photosOf(property);
	$('image-count').textContent = String(photos.length);
	uploadInput.disabled = busy;

	gallery.replaceChildren(
		...photos.map((filename, index) => {
			const card = element('li', 'admin-image-card');
			card.draggable = !busy;

			const img = document.createElement('img');
			img.loading = 'lazy';
			img.alt = `Photo ${index + 1}`;
			img.src = photoSource(folder, filename);
			// Photo enregistrée mais pas encore en ligne.
			img.addEventListener(
				'error',
				() => (img.src = `/api/admin/images?${new URLSearchParams({ folder, filename })}`),
				{ once: true }
			);

			const actions = element('div', 'admin-image-card__actions');
			actions.append(
				button('←', 'Avancer la photo', () => movePhoto(index, index - 1), busy || index === 0),
				button(
					'→',
					'Reculer la photo',
					() => movePhoto(index, index + 1),
					busy || index === photos.length - 1
				),
				button('✕', `Supprimer la photo ${index + 1}`, () => deletePhoto(filename), busy)
			);
			card.append(
				img,
				element('span', 'admin-image-card__badge', index === 0 ? 'Couverture' : String(index + 1)),
				actions
			);

			card.addEventListener('dragstart', (event) => {
				draggedPhoto = filename;
				event.dataTransfer?.setData('text/plain', filename);
				card.classList.add('is-dragging');
			});
			card.addEventListener('dragend', () => {
				draggedPhoto = null;
				card.classList.remove('is-dragging');
			});
			card.addEventListener('dragover', (event) => {
				if (!draggedPhoto || draggedPhoto === filename) return;
				event.preventDefault();
				card.classList.add('is-drop-target');
			});
			card.addEventListener('dragleave', () => card.classList.remove('is-drop-target'));
			card.addEventListener('drop', (event) => {
				event.preventDefault();
				card.classList.remove('is-drop-target');
				if (draggedPhoto) movePhoto(photos.indexOf(draggedPhoto), index);
			});
			return card;
		})
	);
}

function renderEditorHead(property: PropertyJson) {
	$('editor-title').textContent = property.title || 'Sans titre';
	const online = saved?.properties.some((p) => p.id === property.id);
	const link = $<HTMLAnchorElement>('view-link');
	link.classList.toggle('admin-hidden', !online);
	link.href = `/bien/${property.id}`;
	$('colocation-fields').classList.toggle('admin-hidden', !property.isColocation);

	const warnings = findInconsistencies(property);
	$('property-warnings').classList.toggle('admin-hidden', !warnings.length);
	$('property-warnings-list').replaceChildren(...warnings.map((text) => element('li', '', text)));
}

function renderMap(recenter: boolean) {
	const zone = selected()?.coordinates;
	map ??= createZoneMap($('admin-map'), placeZone);
	map.show(zone, recenter);
	radiusInput.disabled = !zone;
	$<HTMLButtonElement>('remove-map-btn').disabled = !zone;
}

function fields() {
	return [...form.elements].filter(
		(el): el is HTMLInputElement | HTMLTextAreaElement =>
			(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.name !== ''
	);
}

function render() {
	const property = selected();
	renderList();
	refreshSaveBar();
	form.classList.toggle('admin-hidden', !property);
	$('editor-empty').classList.toggle('admin-hidden', Boolean(property));
	if (!property) return;

	for (const field of fields()) {
		if (!isFieldName(field.name)) continue;
		const text = getFieldText(property, field.name);
		if (field instanceof HTMLInputElement && field.type === 'checkbox') field.checked = text === 'oui';
		else field.value = text;
	}
	radiusInput.value = property.coordinates
		? String(property.coordinates.radiusMeters ?? DEFAULT_RADIUS)
		: '';
	renderEditorHead(property);
	renderPhotos();
	renderMap(true);
}

function select(id: string) {
	previewRequest++;
	selectedId = id;
	setPhotoStatus('');
	render();
	const { top } = form.getBoundingClientRect();
	if (top < 0 || top > window.innerHeight / 2) form.scrollIntoView();
}

// --- Modifications ---

function updateField(field: HTMLInputElement | HTMLTextAreaElement) {
	const property = selected();
	if (!property || !isFieldName(field.name)) return;
	const isCheckbox = field instanceof HTMLInputElement && field.type === 'checkbox';
	setFieldText(property, field.name, isCheckbox ? (field.checked ? 'oui' : 'non') : field.value);

	renderEditorHead(property);
	renderList();
	refreshSaveBar();
}

function moveProperty(index: number, step: number) {
	const [property] = properties.splice(index, 1);
	properties.splice(index + step, 0, property);
	renderList();
	refreshSaveBar();
}

function addProperty() {
	const used = [...properties, ...(saved?.properties ?? [])];
	const id = String(Math.max(0, ...used.map((p) => Number.parseInt(p.id, 10) || 0)) + 1);
	properties.unshift({
		id,
		title: 'Nouveau bien',
		address: '',
		price: 0,
		surface: 0,
		rooms: 1,
		imagesFolder: `bien-${id}`,
		features: [],
	});
	select(id);
	$<HTMLInputElement>('title').select();
}

function deleteProperty() {
	const property = selected();
	if (!property) return;
	if (!window.confirm(`Supprimer « ${property.title} » et ses photos du site ?`)) return;
	const folder = property.imagesFolder;
	const index = properties.indexOf(property);
	properties.splice(index, 1);
	if (!properties.some((p) => p.imagesFolder === folder)) {
		for (const [key, photo] of newPhotos) if (photo.folder === folder) newPhotos.delete(key);
	}
	selectedId = (properties[index] ?? properties[index - 1])?.id ?? null;
	render();
}

function movePhoto(from: number, to: number) {
	const property = selected();
	if (!property || busy || from < 0) return;
	const order = photosOf(property);
	order.splice(to, 0, ...order.splice(from, 1));
	property.imageOrder = order;
	renderPhotos();
	refreshSaveBar();
}

function deletePhoto(filename: string) {
	const property = selected();
	const folder = property?.imagesFolder;
	if (!property || !folder || busy) return;
	const key = photoKey(folder, filename);
	if (!newPhotos.delete(key)) deletedPhotos.set(key, { folder, filename });
	const order = photosOf(property);
	assign(property as Record<string, any>, 'imageOrder', order.length ? order : undefined);
	renderPhotos();
	refreshSaveBar();
}

async function addPhotos(files: File[]) {
	const property = selected();
	if (!property || busy || !files.length) return;
	const folder = (property.imagesFolder ??= `bien-${property.id}`);
	const stamp = Date.now().toString(36);
	const errors: string[] = [];
	setBusy(true);

	for (const [index, file] of files.entries()) {
		setPhotoStatus(`Envoi de la photo ${index + 1} sur ${files.length}…`);
		try {
			const photo = await preparePhoto(file);
			const { blob } = await api<{ blob: string }>('images', {
				method: 'POST',
				headers: { 'Content-Type': 'image/jpeg' },
				body: photo,
			});
			// Nom toujours neuf : une photo remplacée ne reste pas en cache chez les visiteurs.
			const filename = `${folder.toLowerCase()}-${stamp}-${index + 1}.jpg`;
			const key = photoKey(folder, filename);
			const preview = URL.createObjectURL(photo);
			const order = photosOf(property);
			newPhotos.set(key, { folder, filename, blob, preview });
			previews.set(key, preview);
			property.imageOrder = [...order, filename];
		} catch (error) {
			errors.push(error instanceof Error ? error.message : 'Erreur inattendue.');
			if (error instanceof SessionExpired) break;
		}
	}

	setBusy(false);
	if (errors.length) setPhotoStatus(errors.join(' '), 'error');
	else setPhotoStatus('Photos ajoutées. Enregistrez pour les mettre en ligne.', 'success');
}

function placeZone(lat: number, lng: number) {
	const property = selected();
	if (!property) return;
	const radiusMeters = property.coordinates?.radiusMeters ?? DEFAULT_RADIUS;
	property.coordinates = { lat, lng, radiusMeters };
	radiusInput.value = String(radiusMeters);
	renderMap(false);
	refreshSaveBar();
}

// --- Aperçu ---

type PreviewView = 'fiche' | 'carte';
/** Change à chaque demande et à la fermeture : une réponse arrivée trop tard est ignorée. */
let previewRequest = 0;

async function showPreview(view: PreviewView) {
	const property = selected();
	if (!property || busy) return;
	const current = ++previewRequest;
	for (const tab of previewDialog.querySelectorAll<HTMLButtonElement>('[data-view]')) {
		tab.setAttribute('aria-pressed', String(tab.dataset.view === view));
	}
	const folder = property.imagesFolder ?? '';
	const images = photosOf(property).map(
		(filename) => previews.get(photoKey(folder, filename)) ?? toImagePaths(folder, [filename])[0]
	);
	previewBtn.disabled = true;
	try {
		const res = await request(`/admin/apercu/${view}`, sendJson('POST', { property, images }));
		const html = await res.text();
		if (current !== previewRequest) return;
		previewFrame.srcdoc = html;
		if (!previewDialog.open) previewDialog.showModal();
	} catch (error) {
		if (current !== previewRequest) return;
		previewDialog.close();
		showError(error);
	} finally {
		previewBtn.disabled = busy;
	}
}

// --- Assistant ---

async function askAssistant(text: string, history: ChatMessage[]): Promise<AssistantResult | null> {
	if (busy) throw new Error('Un enregistrement est en cours. Réessayez dans un instant.');
	setBusy(true);
	try {
		const { reply, edits } = await api<{ reply: string; edits: PropertyEdits }>(
			'assistant',
			sendJson('POST', { request: text, history, properties, selectedId })
		);
		const result = applyEdits(properties, edits);
		if (result.problem) {
			return { reply: `Je n'ai rien modifié. ${result.problem}`, changes: [], notes: [] };
		}
		properties = result.properties;
		const ids = new Set(result.changes.map(({ id }) => id));
		if (ids.size && !ids.has(selectedId ?? '')) selectedId = [...ids][0];
		const warnings = properties
			.filter(({ id }) => ids.has(id))
			.flatMap((p) => findInconsistencies(p).map((warning) => `À vérifier, ${p.title} : ${warning}`));
		return { reply, changes: result.changes, notes: [...result.missed, ...warnings] };
	} catch (error) {
		if (error instanceof SessionExpired) return null;
		throw error;
	} finally {
		setBusy(false);
		render();
	}
}

const assistant = createAssistant({
	ask: askAssistant,
	undo(changes) {
		// Pendant un enregistrement, le brouillon va être remplacé : l'annulation serait perdue.
		if (busy) return null;
		const reverted = revertChanges(properties, changes);
		render();
		return reverted;
	},
	open: (id) => {
		if (!busy && properties.some((p) => p.id === id)) select(id);
	},
});

// --- Enregistrement et session ---

function setBusy(value: boolean) {
	busy = value;
	form.inert = value;
	$('property-list').inert = value;
	$<HTMLButtonElement>('add-property-btn').disabled = value;
	renderPhotos();
	refreshSaveBar();
}

/** Contradictions dans les annonces modifiées. Les autres ne doivent pas gêner l'enregistrement. */
function findNewWarnings() {
	const before = new Map(saved?.properties.map((p) => [p.id, contentOf(p)]));
	return properties
		.filter((p) => contentOf(p) !== before.get(p.id))
		.map((property) => ({ property, warnings: findInconsistencies(property) }))
		.filter(({ warnings }) => warnings.length > 0);
}

function showWarnings(found: ReturnType<typeof findNewWarnings>) {
	$('warnings-list').replaceChildren(
		...found.flatMap(({ property, warnings }) => {
			const list = element('ul', 'admin-dialog__list');
			list.append(...warnings.map((text) => element('li', '', text)));
			return [element('h3', '', property.title), list];
		})
	);
	warningsDialog.returnValue = '';
	warningsDialog.showModal();
	warningsDialog.addEventListener(
		'close',
		() => {
			if (warningsDialog.returnValue === 'save') void save(true);
			else if (!found.some(({ property }) => property.id === selectedId)) select(found[0].property.id);
		},
		{ once: true }
	);
}

async function save(ignoreWarnings = false) {
	if (!saved || busy || !isDirty()) return;
	const problem = findPropertyProblem(properties);
	if (problem) {
		if (problem.id && problem.id !== selectedId) select(problem.id);
		setSaveStatus(problem.message, 'error');
		return;
	}
	const warnings = ignoreWarnings ? [] : findNewWarnings();
	if (warnings.length) return showWarnings(warnings);

	setBusy(true);
	setSaveStatus('Enregistrement…');
	let result: { message: string; type: StatusType } | null = null;
	let failure: unknown;
	try {
		useSnapshot(
			await api<Snapshot>(
				'properties',
				sendJson('PUT', {
					properties,
					revision: saved.revision,
					added: [...newPhotos.values()].map(({ folder, filename, blob }) => ({ folder, filename, blob })),
					deleted: [...deletedPhotos.values()],
				})
			)
		);
		result = {
			message: import.meta.env.DEV
				? 'Enregistré dans les fichiers du projet.'
				: 'Enregistré. Le site sera à jour dans une à deux minutes.',
			type: 'success',
		};
	} catch (error) {
		failure = error;
	}
	setBusy(false);
	if (result) {
		setPhotoStatus('');
		render();
		setSaveStatus(result.message, result.type);
	} else showError(failure);
}

function reset() {
	if (!saved || !window.confirm('Annuler toutes les modifications non enregistrées ?')) return;
	useSnapshot(saved);
	setPhotoStatus('');
	setSaveStatus('');
	render();
}

async function openApp() {
	$('admin-login').classList.add('admin-hidden');
	$('admin-app').classList.remove('admin-hidden');
	// Après une session expirée, les modifications en cours sont toujours là.
	if (saved) return refreshSaveBar();
	setSaveStatus('Chargement…');
	try {
		useSnapshot(await api<Snapshot>('properties'));
		setSaveStatus('');
		render();
	} catch (error) {
		showError(error);
	}
	api<{ enabled: boolean }>('assistant').then(
		({ enabled }) => assistant.show(enabled),
		() => assistant.show(false)
	);
}

$('login-form').addEventListener('submit', async (event) => {
	event.preventDefault();
	const input = $<HTMLInputElement>('password');
	const submit = $('login-form').querySelector('button')!;
	submit.disabled = true;
	try {
		await api('login', sendJson('POST', { password: input.value }));
		input.value = '';
		setStatus($('login-error'), '');
		await openApp();
	} catch (error) {
		showError(error, (message, type) => setStatus($('login-error'), message, type));
	} finally {
		submit.disabled = false;
	}
});

$('logout-btn').addEventListener('click', async () => {
	if (isDirty() && !window.confirm('Les modifications non enregistrées seront perdues. Continuer ?')) return;
	try {
		await api('logout', { method: 'POST' });
		saved = null;
		location.reload();
	} catch (error) {
		showError(error);
	}
});

form.addEventListener('submit', (event) => event.preventDefault());
form.addEventListener('input', ({ target }) => {
	if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
		if (target.name) updateField(target);
	}
});
radiusInput.addEventListener('input', () => {
	const zone = selected()?.coordinates;
	if (!zone) return;
	zone.radiusMeters = Number(radiusInput.value);
	renderMap(false);
	refreshSaveBar();
});
$('remove-map-btn').addEventListener('click', () => {
	const property = selected();
	if (!property) return;
	delete property.coordinates;
	radiusInput.value = '';
	renderMap(false);
	refreshSaveBar();
});
uploadInput.addEventListener('change', async () => {
	const files = [...(uploadInput.files ?? [])];
	uploadInput.value = '';
	await addPhotos(files);
});
$('add-property-btn').addEventListener('click', addProperty);
$('delete-property-btn').addEventListener('click', deleteProperty);
saveBtn.addEventListener('click', () => save());
previewBtn.addEventListener('click', () => showPreview('fiche'));
$('preview-close').addEventListener('click', () => previewDialog.close());
for (const tab of previewDialog.querySelectorAll<HTMLButtonElement>('[data-view]')) {
	tab.addEventListener('click', () => showPreview(tab.dataset.view as PreviewView));
}
// Vide le cadre : la page affichée ne doit pas continuer à tourner derrière.
previewDialog.addEventListener('close', () => {
	previewRequest++;
	previewFrame.removeAttribute('srcdoc');
});
resetBtn.addEventListener('click', reset);
window.addEventListener('beforeunload', (event) => {
	if (busy || isDirty()) event.preventDefault();
});

api<{ authenticated: boolean }>('login')
	.then(({ authenticated }) => (authenticated ? openApp() : showLogin()))
	.catch((error) => showLogin(error instanceof Error ? error.message : ''));
