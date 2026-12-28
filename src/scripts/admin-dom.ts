export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
	const el = document.createElement(tag);
	el.className = className;
	el.textContent = text;
	return el;
}
