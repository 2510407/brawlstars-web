const PATHS: Record<string, string> = {
  ball: '<circle cx="12" cy="12" r="10"/><path d="m12 7 5 4-2 6H9l-2-6zM12 2v5M3 9l4 2m10 0 4-2M6 21l3-4m6 0 3 4" fill="none" stroke="#17213b" stroke-width="1.6"/>',
  trophy: '<path d="M7 3h10v5a5 5 0 0 1-10 0V3Zm3 10h4v5h-4zM7 20h10v2H7zM7 5H3v3a4 4 0 0 0 5 4M17 5h4v3a4 4 0 0 1-5 4"/>',
  skull: '<path d="M4 10a8 8 0 1 1 16 0v5l-4 2v4h-3v-3h-2v3H8v-4l-4-2v-5Z"/><path d="m7 9 4 1-2 4H6zm10 0-4 1 2 4h3z" fill="#17213b" stroke="none"/>',
  gem: '<path d="m6 3 12 0 4 7-10 12L2 10 6 3Z"/><path d="m6 3 3 7 3 12 3-12 3-7M2 10h20" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".5"/>',
  star: '<path d="m12 1 3.4 7 7.6 1.1-5.5 5.3 1.3 7.6-6.8-3.6L5.2 22l1.3-7.6L1 9.1 8.6 8z"/>',
  brawlers: '<path d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z"/>',
  settings: '<path d="m9 2 1 3h4l1-3 4 2-1 3 2 3 3 1v4l-3 1-2 2 1 3-4 2-1-3h-4l-1 3-4-2 1-3-2-2-3-1v-4l3-1 2-3-1-3z"/><circle cx="12" cy="12" r="4" fill="#17213b" stroke="none"/>',
  close: '<path d="m5 5 14 14M19 5 5 19" fill="none" stroke="currentColor" stroke-width="4"/>',
  sound: '<path d="M3 9h4l6-6v18l-6-6H3zM16 7q8 5 0 10"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9 8a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 3v1" fill="none" stroke="#17213b" stroke-width="2.5"/>',
  history: '<path d="M4 5h16v17H4zM8 2h8v6H8z"/><path d="M8 12h8M8 16h8" stroke="#17213b" stroke-width="2"/>',
  play: '<path d="m7 3 15 9L7 21z"/>',
  pause: '<path d="M5 3h5v18H5zm9 0h5v18h-5z"/>',
  fullscreen: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" fill="none" stroke="currentColor" stroke-width="3"/>',
  bolt: '<path d="m14 1-11 13h8l-1 9L22 9h-9z"/>',
  check: '<path d="m3 12 6 7L22 4" fill="none" stroke="currentColor" stroke-width="4"/>',
  back: '<path d="m14 4-8 8 8 8M7 12h15" fill="none" stroke="currentColor" stroke-width="4"/>',
  target: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="12" cy="12" r="3"/><path d="M12 0v6m0 12v6M0 12h6m12 0h6" stroke="currentColor" stroke-width="2"/>'
};

export function icon(name: string, className = '') { return `<svg class="icon ${className}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${PATHS[name] ?? PATHS.star}</svg>`; }
export const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
