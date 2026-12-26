import type { PropertyJson } from '../utils/properties';
import { applyImageOrder, toImagePaths } from '../utils/property-images';
import { findPropertyProblem } from '../utils/property-validation';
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

async function api<T>(path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`/api/admin/${path}`, init).catch(() => {
		throw new Error('Connexion impossible. Vérifiez votre accès à Internet.');
	});
	const data = await res.json().catch(() => ({}));
	if (res.ok) return data as T;
	const message = data.error ?? `Erreur du serveur (${res.status}).`;
	if (res.status === 401 && path !== 'login') {
		showLogin('Session expirée : reconnectez-vous, vos modifications sont conservées.');
		throw new SessionExpired(message);
	}
	throw new Error(message);
}

const sendJson = (method: string, body: unknown): RequestInit => ({
	method,
	headers: { 'Content-Type': 'application/json' },
	body: JSON.stringify(body),
});

// --- État ---

function isDirty(): boolean {
	return (
		saved !== null &&
		(newPhotos.size > 0 ||
			deletedPhotos.size > 0 ||
			JSON.stringify(properties) !== JSON.stringify(saved.properties))
	);
}

function useSnapshot(snapshot: Snapshot) {
	saved = snapshot;
	properties = clone(snapshot.properties);
	newPhotos.clear();
	deletedPhotos.clear();
	if (!selected()) selectedId = properties[0]?.id ?? null;
}

/** Donne une valeur à un champ, ou retire le champ s'il est vide. */
function assign(target: Record<string, unknown>, key: string, value: unknown) {
	if (value === undefined || value === '') delete target[key];
	else target[key] = value;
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

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
	const el = document.createElement(tag);
	el.className = className;
	el.textContent = text;
	return el;
}

function refreshSaveBar() {
	const dirty = isDirty();
	saveBtn.disabled = busy || !dirty;
	resetBtn.disabled = busy || !dirty;
	if (dirty && !busy) setSaveStatus('Modifications non enregistrées.');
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
}

function renderMap(recenter: boolean) {
	const zone = selected()?.coordinates;
	map ??= createZoneMap($('admin-map'), placeZone);
	map.show(zone, recenter);
	radiusInput.disabled = !zone;
	$<HTMLButtonElement>('remove-map-btn').disabled = !zone;
}

function fieldValue(property: PropertyJson, name: string): unknown {
	if (name === 'available') return property.available !== false;
	if (name === 'features') return property.features.join('\n');
	if (name === 'longDescription') {
		const text = property.longDescription;
		return Array.isArray(text) ? text.join('\n\n') : text;
	}
	const [key, charge] = name.split('.');
	const value = (property as Record<string, any>)[key];
	return charge ? value?.[charge] : value;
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
		const value = fieldValue(property, field.name);
		if (field instanceof HTMLInputElement && field.type === 'checkbox') field.checked = Boolean(value);
		else field.value = value === undefined || value === null ? '' : String(value);
	}
	radiusInput.value = property.coordinates
		? String(property.coordinates.radiusMeters ?? DEFAULT_RADIUS)
		: '';
	renderEditorHead(property);
	renderPhotos();
	renderMap(true);
}

function select(id: string) {
	selectedId = id;
	setPhotoStatus('');
	render();
	const { top } = form.getBoundingClientRect();
	if (top < 0 || top > window.innerHeight / 2) form.scrollIntoView();
}

// --- Modifications ---

/** Ne touche que le champ modifié : le reste de l'annonce garde exactement sa forme d'origine. */
function updateField(field: HTMLInputElement | HTMLTextAreaElement) {
	const property = selected();
	if (!property) return;
	const target = property as unknown as Record<string, any>;
	const { name } = field;
	const text = field.value.trim();
	const [key, charge] = name.split('.');

	if (name === 'available') assign(target, name, (field as HTMLInputElement).checked ? undefined : false);
	else if (name === 'isColocation') {
		assign(target, name, (field as HTMLInputElement).checked || undefined);
	} else if (name === 'features') {
		property.features = text.split('\n').map((line) => line.trim()).filter(Boolean);
	} else if (name === 'longDescription') {
		property.longDescription = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
	} else if (charge) {
		const charges = { ...target[key] };
		assign(charges, charge, text);
		assign(target, key, Object.keys(charges).length ? charges : undefined);
	} else if (field.type === 'number') target[name] = Number(text);
	else if (name === 'title' || name === 'address') target[name] = text;
	else assign(target, name, text);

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

// --- Enregistrement et session ---

function setBusy(value: boolean) {
	busy = value;
	form.inert = value;
	$('property-list').inert = value;
	$<HTMLButtonElement>('add-property-btn').disabled = value;
	renderPhotos();
	refreshSaveBar();
}

async function save() {
	if (!saved || busy || !isDirty()) return;
	const problem = findPropertyProblem(properties);
	if (problem) {
		if (problem.id && problem.id !== selectedId) select(problem.id);
		setSaveStatus(problem.message, 'error');
		return;
	}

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
saveBtn.addEventListener('click', save);
resetBtn.addEventListener('click', reset);
window.addEventListener('beforeunload', (event) => {
	if (busy || isDirty()) event.preventDefault();
});

api<{ authenticated: boolean }>('login')
	.then(({ authenticated }) => (authenticated ? openApp() : showLogin()))
	.catch((error) => showLogin(error instanceof Error ? error.message : ''));
