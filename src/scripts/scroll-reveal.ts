/** Chaque élément est observé seul : une grille haute ne doit pas attendre d'être à moitié visible. */
const REVEAL_SELECTOR = '.reveal, .reveal-stagger-item';

const observerOptions: IntersectionObserverInit = {
	threshold: 0,
	rootMargin: '0px 0px -32px 0px',
};

export function initScrollReveal(): void {
	if (typeof window === 'undefined') return;

	const elements = document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR);

	if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
		elements.forEach((el) => el.classList.add('is-revealed'));
		return;
	}

	const observer = new IntersectionObserver((entries) => {
		// Décalage entre les éléments qui apparaissent ensemble (une ligne de cartes), pas selon leur rang dans la page
		let stagger = 0;
		for (const entry of entries) {
			if (!entry.isIntersecting) continue;
			const el = entry.target as HTMLElement;
			if (el.classList.contains('reveal-stagger-item')) {
				el.style.setProperty('--stagger', String(stagger++));
			}
			el.classList.add('is-revealed');
			observer.unobserve(el);
		}
	}, observerOptions);

	elements.forEach((el) => observer.observe(el));
}
