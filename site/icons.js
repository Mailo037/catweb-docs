/** Icons of the website. They are the ones of the Web Runner: 24 px grid, one stroke width, round ends. */
const ICONS = {
  logo: ['M4.5 20V6.2c0-1.5 1.6-2.2 2.7-1.3l2.1 1.7a10.5 10.5 0 0 1 5.4 0l2.1-1.7c1.1-.9 2.7-.2 2.7 1.3V20', 'M9.2 12.2a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3zM14.8 12.2a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3z'],
  menu: ['M5 7.5h14M5 12h14M5 16.5h14'],
  more: ['', 'M5.5 10.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM12 10.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM18.5 10.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z'],
  x: ['M7 7l10 10M17 7L7 17'],
  check: ['M5.5 12.5l4.2 4.2L18.5 7.5'],
  search: ['M10.8 4.8a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM15.3 15.3l4 4'],
  page: ['M7.5 4h5.7l5.3 5.3v7.7a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM13 4.3v3.2a2 2 0 0 0 2 2h3.2'],
  script: ['M7.5 4h5.7l5.3 5.3v7.7a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM9.7 11l-2 2.2 2 2.2M13.3 11l2 2.2-2 2.2'],
  play: ['M8 6.3v11.4a1.3 1.3 0 0 0 2 1.1l9-5.7a1.3 1.3 0 0 0 0-2.2l-9-5.7a1.3 1.3 0 0 0-2 1.1z', 'M8 6.3v11.4a1.3 1.3 0 0 0 2 1.1l9-5.7a1.3 1.3 0 0 0 0-2.2l-9-5.7a1.3 1.3 0 0 0-2 1.1z'],
  copy: ['M10.5 8.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM15.5 5.7a2 2 0 0 0-1.8-1.2H6.5a2 2 0 0 0-2 2v7.2c0 .8.5 1.5 1.2 1.8'],
  external: ['M13.5 5H19v5.5M19 5l-7.5 7.5M10.5 5.5h-3a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-3'],
  link: ['M10.2 13.8a3.5 3.5 0 0 0 5 0l2.8-2.8a3.5 3.5 0 0 0-5-5l-1 1M13.8 10.2a3.5 3.5 0 0 0-5 0L6 13a3.5 3.5 0 0 0 5 5l1-1'],
  sun: ['M12 8.3a3.7 3.7 0 1 1 0 7.4 3.7 3.7 0 0 1 0-7.4zM12 3.5v1M12 19.5v1M3.5 12h1M19.5 12h1M6 6l.7.7M17.3 17.3l.7.7M6 18l.7-.7M17.3 6.7l.7-.7'],
  moon: ['M19 14.2A7.5 7.5 0 1 1 9.8 5a6 6 0 0 0 9.2 9.2z']
};

export function iconSvg(name, size = 18) {
  const [outline, solid] = ICONS[name];
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${outline ? `<path d="${outline}"/>` : ''}${solid ? `<path d="${solid}" fill="currentColor" stroke="none"/>` : ''}</svg>`;
}
