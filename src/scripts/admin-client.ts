import type { PropertyJson } from '../utils/properties';

type AdminState = {
	properties: PropertyJson[];
	selectedId: string | null;
	dirty: boolean;
};

const state: AdminState = {
	properties: [],
	selectedId: null,
	dirty: false,
};

const loginView = document.getElementById('admin-login')!;
const appView = document.getElementById('admin-app')!;
const loginForm = document.getElementById('login-form') as HTMLFormElement;
const loginError = document.getElementById('login-error')!;
const propertyList = document.getElementById('property-list')!;
const propertyForm = document.getElementById('property-form') as HTMLFormElement;
const editorTitle = document.getElementById('editor-title')!;
const statusEl = document.getElementById('admin-status')!;
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;
const logoutBtn = document.getElementById('logout-btn')!;
const addPropertyBtn = document.getElementById('add-property-btn')!;
const deletePropertyBtn = document.getElementById('delete-property-btn')!;
const backLink = document.getElementById('back-link')!;
const imageGallery = document.getElementById('image-gallery')!;
const imagesFolderHint = document.getElementById('images-folder-hint')!;
const imagesStatus = document.getElementById('images-status')!;
const imageUploadInput = document.getElementById('image-upload-input') as HTMLInputElement;
const imagesFolderInput = document.getElementById('imagesFolder') as HTMLInputElement;

type GalleryImage = { filename: string; url: string };

type ImageGalleryState = {
	folder: string;
	order: string[];
	images: GalleryImage[];
};

let imageState: ImageGalleryState | null = null;
let draggedFilename: string | null = null;
let imagesBusy = false;

function showStatus(message: string, type: 'error' | 'success' | 'info' = 'info') {
	statusEl.textContent = message;
	statusEl.className = `admin-status admin-status--${type}`;
	statusEl.classList.remove('admin-hidden');
}

function clearStatus() {
	statusEl.classList.add('admin-hidden');
	statusEl.textContent = '';
}

function setImagesStatus(message: string, isError = false) {
	imagesStatus.textContent = message;
	imagesStatus.className = `admin-images-status${isError ? ' admin-status--error' : ''}`;
	imagesStatus.classList.remove('admin-hidden');
}

function clearImagesStatus() {
	imagesStatus.classList.add('admin-hidden');
	imagesStatus.textContent = '';
}

function syncPropertyImageOrder(order: string[]) {
	if (!state.selectedId) return;
	const index = state.properties.findIndex((p) => p.id === state.selectedId);
	if (index === -1) return;
	state.properties[index] = {
		...state.properties[index],
		imageOrder: order.length ? order : undefined,
	};
}

function renderImageGallery() {
	imageGallery.innerHTML = '';
	const folder = getFieldValue('imagesFolder').trim();

	if (!state.selectedId || !folder) {
		imageGallery.classList.add('is-empty');
		imagesFolderHint.textContent = 'Définissez un dossier images pour gérer les photos.';
		return;
	}

	imagesFolderHint.textContent = `Dossier : public/images/${folder}/`;

	if (!imageState?.images.length) {
		imageGallery.classList.add('is-empty');
		return;
	}

	imageGallery.classList.remove('is-empty');

	for (const [index, image] of imageState.images.entries()) {
		const card = document.createElement('article');
		card.className = 'admin-image-card';
		card.draggable = !imagesBusy;
		card.dataset.filename = image.filename;
		card.innerHTML = `
			<span class="admin-image-card__badge">${index === 0 ? 'Couverture' : `#${index + 1}`}</span>
			<button type="button" class="admin-image-card__delete" aria-label="Supprimer ${escapeHtml(image.filename)}">×</button>
			<img class="admin-image-card__preview" src="${escapeHtml(image.url)}" alt="${escapeHtml(image.filename)}" loading="lazy" />
			<div class="admin-image-card__meta">${escapeHtml(image.filename)}</div>
		`;

		card.addEventListener('dragstart', (event) => {
			draggedFilename = image.filename;
			card.classList.add('is-dragging');
			event.dataTransfer?.setData('text/plain', image.filename);
			event.dataTransfer!.effectAllowed = 'move';
		});

		card.addEventListener('dragend', () => {
			draggedFilename = null;
			card.classList.remove('is-dragging');
			imageGallery.querySelectorAll('.is-drop-target').forEach((el) => {
				el.classList.remove('is-drop-target');
			});
		});

		card.addEventListener('dragover', (event) => {
			event.preventDefault();
			if (!draggedFilename || draggedFilename === image.filename) return;
			card.classList.add('is-drop-target');
		});

		card.addEventListener('dragleave', () => {
			card.classList.remove('is-drop-target');
		});

		card.addEventListener('drop', async (event) => {
			event.preventDefault();
			card.classList.remove('is-drop-target');
			if (!draggedFilename || !imageState || draggedFilename === image.filename) return;
			const fromIndex = imageState.order.indexOf(draggedFilename);
			const toIndex = imageState.order.indexOf(image.filename);
			if (fromIndex === -1 || toIndex === -1) return;

			const nextOrder = [...imageState.order];
			nextOrder.splice(fromIndex, 1);
			nextOrder.splice(toIndex, 0, draggedFilename);
			await saveImageOrder(nextOrder);
		});

		card.querySelector('.admin-image-card__delete')?.addEventListener('click', async () => {
			if (!window.confirm(`Supprimer ${image.filename} ?`)) return;
			await deleteImage(image.filename);
		});

		imageGallery.appendChild(card);
	}
}

async function loadImages() {
	clearImagesStatus();
	imageState = null;
	renderImageGallery();

	const propertyId = state.selectedId;
	const folder = getFieldValue('imagesFolder').trim();
	if (!propertyId || !folder) return;

	try {
		const res = await fetch(`/api/admin/images?propertyId=${encodeURIComponent(propertyId)}`);
		const data = (await res.json()) as ImageGalleryState & { error?: string };
		if (!res.ok) {
			setImagesStatus(data.error ?? 'Impossible de charger les images.', true);
			return;
		}
		imageState = {
			folder: data.folder,
			order: data.order,
			images: data.images,
		};
		syncPropertyImageOrder(data.order);
		renderImageGallery();
	} catch {
		setImagesStatus('Erreur réseau lors du chargement des images.', true);
	}
}

async function saveImageOrder(order: string[]) {
	if (!state.selectedId || imagesBusy) return;
	imagesBusy = true;
	renderImageGallery();

	try {
		const res = await fetch('/api/admin/images', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ propertyId: state.selectedId, order }),
		});
		const data = (await res.json()) as ImageGalleryState & { error?: string };
		if (!res.ok) {
			setImagesStatus(data.error ?? 'Erreur lors du réordonnancement.', true);
			return;
		}
		imageState = {
			folder: data.folder,
			order: data.order,
			images: data.images,
		};
		syncPropertyImageOrder(data.order);
		setImagesStatus('Ordre des photos enregistré.');
		renderImageGallery();
	} catch {
		setImagesStatus('Erreur réseau lors du réordonnancement.', true);
	} finally {
		imagesBusy = false;
		renderImageGallery();
	}
}

async function uploadImages(files: FileList | File[]) {
	if (!state.selectedId || imagesBusy) return;
	const list = Array.from(files).filter((file) => file.size > 0);
	if (!list.length) return;

	imagesBusy = true;
	setImagesStatus(`Envoi de ${list.length} photo(s)…`);
	renderImageGallery();

	const form = new FormData();
	form.append('propertyId', state.selectedId);
	for (const file of list) {
		form.append('files', file, file.name);
	}

	try {
		const res = await fetch('/api/admin/images', { method: 'POST', body: form });
		const data = (await res.json()) as ImageGalleryState & { error?: string; uploaded?: string[] };
		if (!res.ok) {
			setImagesStatus(data.error ?? 'Erreur lors de l’upload.', true);
			return;
		}
		imageState = {
			folder: data.folder,
			order: data.order,
			images: data.images,
		};
		syncPropertyImageOrder(data.order);
		setImagesStatus(`${data.uploaded?.length ?? list.length} photo(s) ajoutée(s).`);
		renderImageGallery();
	} catch {
		setImagesStatus('Erreur réseau lors de l’upload.', true);
	} finally {
		imagesBusy = false;
		imageUploadInput.value = '';
		renderImageGallery();
	}
}

async function deleteImage(filename: string) {
	if (!state.selectedId || imagesBusy) return;
	imagesBusy = true;
	setImagesStatus(`Suppression de ${filename}…`);
	renderImageGallery();

	try {
		const res = await fetch('/api/admin/images', {
			method: 'DELETE',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ propertyId: state.selectedId, filename }),
		});
		const data = (await res.json()) as ImageGalleryState & { error?: string };
		if (!res.ok) {
			setImagesStatus(data.error ?? 'Erreur lors de la suppression.', true);
			return;
		}
		imageState = {
			folder: data.folder,
			order: data.order,
			images: data.images,
		};
		syncPropertyImageOrder(data.order);
		setImagesStatus('Photo supprimée.');
		renderImageGallery();
	} catch {
		setImagesStatus('Erreur réseau lors de la suppression.', true);
	} finally {
		imagesBusy = false;
		renderImageGallery();
	}
}

function setView(authenticated: boolean) {
	loginView.classList.toggle('admin-hidden', authenticated);
	appView.classList.toggle('admin-hidden', !authenticated);
}

function normalizeLongDescription(value: unknown): string[] {
	if (Array.isArray(value)) {
		return value.map((p) => String(p).trim()).filter(Boolean);
	}
	if (typeof value === 'string' && value.trim()) {
		return value.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
	}
	return [];
}

function getSelectedProperty(): PropertyJson | undefined {
	return state.properties.find((p) => p.id === state.selectedId);
}

function renderPropertyList() {
	propertyList.innerHTML = '';
	for (const property of state.properties) {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = `admin-property-item${property.id === state.selectedId ? ' is-active' : ''}`;
		btn.dataset.id = property.id;

		const available = property.available !== false;
		btn.innerHTML = `
			<span class="admin-property-item__title">${escapeHtml(property.title || 'Sans titre')}</span>
			<span class="admin-property-item__meta">#${escapeHtml(property.id)} · ${property.price} €/mois</span>
			<span class="admin-badge ${available ? 'admin-badge--available' : 'admin-badge--unavailable'}">
				${available ? 'Disponible' : 'Indisponible'}
			</span>
		`;
		btn.addEventListener('click', () => selectProperty(property.id));
		propertyList.appendChild(btn);
	}
}

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function setFieldValue(name: string, value: string | number | boolean | undefined) {
	const field = propertyForm.elements.namedItem(name);
	if (!field) return;
	if (field instanceof HTMLInputElement) {
		if (field.type === 'checkbox') {
			field.checked = Boolean(value);
		} else {
			field.value = value === undefined || value === null ? '' : String(value);
		}
	} else if (field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
		field.value = value === undefined || value === null ? '' : String(value);
	}
}

function getFieldValue(name: string): string {
	const field = propertyForm.elements.namedItem(name);
	if (!field) return '';
	if (field instanceof HTMLInputElement && field.type === 'checkbox') {
		return field.checked ? 'true' : 'false';
	}
	if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
		return field.value;
	}
	return '';
}

function renderParagraphs(paragraphs: string[]) {
	const container = document.getElementById('long-description-paragraphs')!;
	container.innerHTML = '';
	if (paragraphs.length === 0) paragraphs = [''];

	for (const [index, paragraph] of paragraphs.entries()) {
		const row = document.createElement('div');
		row.className = 'admin-paragraph-row';
		row.innerHTML = `
			<textarea class="long-desc-paragraph" rows="4" placeholder="Paragraphe ${index + 1}">${escapeHtml(paragraph)}</textarea>
			<button type="button" class="admin-btn admin-btn--danger remove-paragraph-btn">Suppr.</button>
		`;
		row.querySelector('.remove-paragraph-btn')?.addEventListener('click', () => {
			row.remove();
			markDirty();
		});
		row.querySelector('textarea')?.addEventListener('input', markDirty);
		container.appendChild(row);
	}
}

function readParagraphs(): string[] {
	return Array.from(propertyForm.querySelectorAll<HTMLTextAreaElement>('.long-desc-paragraph'))
		.map((el) => el.value.trim())
		.filter(Boolean);
}

function readFeatures(): string[] {
	return getFieldValue('features')
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
}

function fillForm(property: PropertyJson) {
	editorTitle.textContent = `Édition — ${property.title}`;
	setFieldValue('id', property.id);
	setFieldValue('title', property.title);
	setFieldValue('address', property.address);
	setFieldValue('price', property.price);
	setFieldValue('surface', property.surface);
	setFieldValue('rooms', property.rooms);
	setFieldValue('shortDescription', property.shortDescription ?? '');
	setFieldValue('imagesFolder', property.imagesFolder ?? '');
	setFieldValue('features', (property.features ?? []).join('\n'));
	setFieldValue('priceNote', property.priceNote ?? '');
	setFieldValue('leaseType', property.leaseType ?? '');
	setFieldValue('leasePeriod', property.leasePeriod ?? '');
	setFieldValue('floor', property.floor ?? '');
	setFieldValue('parking', property.parking ?? '');
	setFieldValue('available', property.available !== false);
	setFieldValue('isColocation', Boolean(property.isColocation));
	setFieldValue('colocationPrice', property.colocationPrice ?? '');
	setFieldValue('colocationDetails', property.colocationDetails ?? '');
	setFieldValue('charge_edf', property.additionalCharges?.edf ?? '');
	setFieldValue('charge_gdf', property.additionalCharges?.gdf ?? '');
	setFieldValue('charge_internet', property.additionalCharges?.internet ?? '');
	setFieldValue('charge_deposit', property.additionalCharges?.deposit ?? '');
	setFieldValue('coord_lat', property.coordinates?.lat ?? '');
	setFieldValue('coord_lng', property.coordinates?.lng ?? '');
	setFieldValue('coord_radius', property.coordinates?.radiusMeters ?? '');
	renderParagraphs(normalizeLongDescription(property.longDescription));
	void loadImages();
}

function readFormIntoProperty(): PropertyJson {
	const lat = getFieldValue('coord_lat');
	const lng = getFieldValue('coord_lng');
	const radius = getFieldValue('coord_radius');

	const additionalCharges: PropertyJson['additionalCharges'] = {};
	const edf = getFieldValue('charge_edf').trim();
	const gdf = getFieldValue('charge_gdf').trim();
	const internet = getFieldValue('charge_internet').trim();
	const deposit = getFieldValue('charge_deposit').trim();
	if (edf) additionalCharges.edf = edf;
	if (gdf) additionalCharges.gdf = gdf;
	if (internet) additionalCharges.internet = internet;
	if (deposit) additionalCharges.deposit = deposit;

	const existing = getSelectedProperty();

	const property: PropertyJson = {
		id: getFieldValue('id').trim(),
		title: getFieldValue('title').trim(),
		address: getFieldValue('address').trim(),
		price: Number(getFieldValue('price')),
		surface: Number(getFieldValue('surface')),
		rooms: Number(getFieldValue('rooms')),
		shortDescription: getFieldValue('shortDescription').trim() || undefined,
		longDescription: readParagraphs(),
		imagesFolder: getFieldValue('imagesFolder').trim() || undefined,
		features: readFeatures(),
		priceNote: getFieldValue('priceNote').trim() || undefined,
		leaseType: getFieldValue('leaseType').trim() || undefined,
		leasePeriod: getFieldValue('leasePeriod').trim() || undefined,
		floor: getFieldValue('floor').trim() || undefined,
		parking: getFieldValue('parking').trim() || undefined,
		isColocation: getFieldValue('isColocation') === 'true' || undefined,
		colocationPrice: getFieldValue('colocationPrice').trim() || undefined,
		colocationDetails: getFieldValue('colocationDetails').trim() || undefined,
		additionalCharges: Object.keys(additionalCharges).length ? additionalCharges : undefined,
	};

	if (getFieldValue('available') !== 'true') {
		property.available = false;
	}

	if (lat && lng) {
		property.coordinates = {
			lat: Number(lat),
			lng: Number(lng),
			...(radius ? { radiusMeters: Number(radius) } : {}),
		};
	}

	if (existing?.imageOrder?.length) {
		property.imageOrder = existing.imageOrder;
	}

	return property;
}

function markDirty() {
	state.dirty = true;
	saveBtn.disabled = false;
}

function persistCurrentFormToState() {
	if (!state.selectedId) return;
	const index = state.properties.findIndex((p) => p.id === state.selectedId);
	if (index === -1) return;
	const updated = readFormIntoProperty();
	const newId = updated.id;
	state.properties[index] = updated;
	if (newId !== state.selectedId) {
		state.selectedId = newId;
	}
}

function selectProperty(id: string) {
	if (state.dirty && state.selectedId) {
		persistCurrentFormToState();
	}
	state.selectedId = id;
	state.dirty = false;
	saveBtn.disabled = true;
	const property = getSelectedProperty();
	if (property) fillForm(property);
	renderPropertyList();
	clearStatus();
}

async function loadProperties() {
	const res = await fetch('/api/admin/properties');
	if (!res.ok) throw new Error('Impossible de charger les propriétés.');
	const data = (await res.json()) as { properties: PropertyJson[] };
	state.properties = data.properties;
	state.selectedId = data.properties[0]?.id ?? null;
	state.dirty = false;
	renderPropertyList();
	if (state.selectedId) {
		const property = getSelectedProperty();
		if (property) fillForm(property);
	}
}

async function checkSession() {
	const res = await fetch('/api/admin/login');
	const data = (await res.json()) as { authenticated: boolean };
	return data.authenticated;
}

loginForm.addEventListener('submit', async (event) => {
	event.preventDefault();
	loginError.classList.add('admin-hidden');
	const password = (loginForm.elements.namedItem('password') as HTMLInputElement).value;

	const res = await fetch('/api/admin/login', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ password }),
	});

	if (!res.ok) {
		const data = (await res.json()) as { error?: string };
		loginError.textContent = data.error ?? 'Connexion impossible.';
		loginError.classList.remove('admin-hidden');
		return;
	}

	setView(true);
	await loadProperties();
});

logoutBtn.addEventListener('click', async () => {
	await fetch('/api/admin/logout', { method: 'POST' });
	state.properties = [];
	state.selectedId = null;
	state.dirty = false;
	setView(false);
	loginForm.reset();
	clearStatus();
});

propertyForm.addEventListener('input', markDirty);
propertyForm.addEventListener('change', markDirty);

propertyForm.addEventListener('submit', async (event) => {
	event.preventDefault();
	persistCurrentFormToState();
	saveBtn.disabled = true;

	try {
		const res = await fetch('/api/admin/properties', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ properties: state.properties }),
		});
		const data = (await res.json()) as { error?: string; message?: string };
		if (!res.ok) {
			showStatus(data.error ?? 'Erreur lors de la sauvegarde.', 'error');
			saveBtn.disabled = false;
			return;
		}
		state.dirty = false;
		renderPropertyList();
		showStatus(data.message ?? 'Sauvegarde réussie.', 'success');
	} catch {
		showStatus('Erreur réseau lors de la sauvegarde.', 'error');
		saveBtn.disabled = false;
	}
});

addPropertyBtn.addEventListener('click', () => {
	if (state.dirty && state.selectedId) {
		persistCurrentFormToState();
	}
	const nextId = String(
		Math.max(0, ...state.properties.map((p) => Number.parseInt(p.id, 10) || 0)) + 1
	);
	const newProperty: PropertyJson = {
		id: nextId,
		title: 'Nouvelle propriété',
		address: '',
		price: 0,
		surface: 0,
		rooms: 1,
		features: [],
		longDescription: [],
	};
	state.properties.unshift(newProperty);
	state.selectedId = nextId;
	state.dirty = true;
	saveBtn.disabled = false;
	fillForm(newProperty);
	renderPropertyList();
});

deletePropertyBtn.addEventListener('click', () => {
	if (!state.selectedId) return;
	if (!window.confirm('Supprimer cette propriété ?')) return;
	state.properties = state.properties.filter((p) => p.id !== state.selectedId);
	state.selectedId = state.properties[0]?.id ?? null;
	state.dirty = true;
	saveBtn.disabled = false;
	renderPropertyList();
	if (state.selectedId) {
		fillForm(getSelectedProperty()!);
	} else {
		propertyForm.reset();
		editorTitle.textContent = 'Aucune propriété sélectionnée';
	}
});

document.getElementById('add-paragraph-btn')?.addEventListener('click', () => {
	const container = document.getElementById('long-description-paragraphs')!;
	const row = document.createElement('div');
	row.className = 'admin-paragraph-row';
	row.innerHTML = `
		<textarea class="long-desc-paragraph" rows="4" placeholder="Nouveau paragraphe"></textarea>
		<button type="button" class="admin-btn admin-btn--danger remove-paragraph-btn">Suppr.</button>
	`;
	row.querySelector('.remove-paragraph-btn')?.addEventListener('click', () => {
		row.remove();
		markDirty();
	});
	row.querySelector('textarea')?.addEventListener('input', markDirty);
	container.appendChild(row);
	markDirty();
});

imagesFolderInput?.addEventListener('change', () => {
	void loadImages();
});

imageUploadInput?.addEventListener('change', () => {
	if (imageUploadInput.files?.length) {
		void uploadImages(imageUploadInput.files);
	}
});

backLink.addEventListener('click', (event) => {
	if (state.dirty && !window.confirm('Des modifications non enregistrées seront perdues. Continuer ?')) {
		event.preventDefault();
	}
});

(async () => {
	try {
		if (await checkSession()) {
			setView(true);
			await loadProperties();
		} else {
			setView(false);
		}
	} catch {
		setView(false);
	}
})();
