import L from 'leaflet';

type Zone = { lat: number; lng: number; radiusMeters?: number };

const AVIGNON: L.LatLngTuple = [43.9493, 4.8055];
export const DEFAULT_RADIUS = 160;

/** Carte de l'éditeur : un clic place la zone. */
export function createZoneMap(el: HTMLElement, onPick: (lat: number, lng: number) => void) {
	const map = L.map(el, { scrollWheelZoom: false }).setView(AVIGNON, 13);
	L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
		maxZoom: 19,
		attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
	}).addTo(map);
	map.on('click', ({ latlng }) => onPick(latlng.lat, latlng.lng));

	let circle: L.Circle | null = null;

	return {
		show(zone: Zone | undefined, recenter: boolean) {
			map.invalidateSize();
			circle?.remove();
			circle = null;
			if (zone) {
				circle = L.circle([zone.lat, zone.lng], {
					radius: zone.radiusMeters || DEFAULT_RADIUS,
					color: '#4f46e5',
					weight: 2,
					fillOpacity: 0.18,
					interactive: false,
				}).addTo(map);
			}
			if (!recenter) return;
			if (circle) map.fitBounds(circle.getBounds(), { maxZoom: 15, animate: false });
			else map.setView(AVIGNON, 13, { animate: false });
		},
	};
}
