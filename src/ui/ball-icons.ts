import { color } from '../game/constants.ts';
import type { Broadcast } from '../game/broadcast.ts';

// Only the opening lag uses this unnumbered yellow cue (never the yellow 1).
function ballIconTone(id: number) {
  if (!Number.isInteger(id) || id < 0 || id > 16) throw new RangeError('无效球号');
  if (id === 0) return 'cue';
  if (id === 16) return 'lag';
  if (id === 8) return 'eight';
  return id < 8 ? 'solid' : 'stripe';
}

// The stripe's ends follow the same r=18.5 circle as the rim (3:4:5 triangle).
// No per-instance SVG ids or clip paths: many copies can share the same page.
export function ballIconMarkup(id: number) {
  const tone = ballIconTone(id);
  const label = id === 0 ? '母球' : id === 16 ? '比球黄球' : id === 8 ? '黑八' : `${id}号球`;
  const paint = id === 16 ? '#ffc333' : color[id > 8 ? id - 8 : id];
  const stripe = tone === 'stripe';
  const underlined = id === 6 || id === 9;
  const band = stripe
    ? `<path fill="${paint}" d="M5.2 8.9h29.6a18.5 18.5 0 0 1 0 22.2H5.2a18.5 18.5 0 0 1 0-22.2Z"/>`
    : '';
  const badge =
    id === 0 || id === 16
      ? ''
      : `
    <circle cx="20" cy="20" r="${id >= 10 ? 11.3 : 10.5}" fill="#fff8e7" stroke="#1a15132b" stroke-width="0.8"/>
    <text x="20" y="${underlined ? 25 : 26.5}" fill="#110e0e" text-anchor="middle" font-family="Arial, sans-serif" font-weight="bold" font-size="${id >= 10 ? 17 : 19}" ${id >= 10 ? 'textLength="17" lengthAdjust="spacingAndGlyphs"' : ''}>${id}</text>
    ${underlined ? '<path d="M16 27.2h8" stroke="#110e0e" stroke-width="1.5"/>' : ''}`;
  return `<svg class="ballIcon ballIcon--${tone}" viewBox="0 0 40 40" role="img" aria-label="${label}" focusable="false">
    <circle cx="20" cy="20" r="18.5" fill="${stripe ? '#fff9e5' : paint}"/>${band}${badge}
    <circle cx="20" cy="20" r="18.5" stroke="#fff9e58c" stroke-width="1.25" fill="none"/>
  </svg>`;
}

export function appendBallIcons(parent: Element, ids: readonly number[], decorative = false) {
  if (!ids.length) return;
  const strip = document.createElement('span');
  strip.className = 'ballStrip';
  if (decorative) strip.setAttribute('aria-hidden', 'true');
  // Only validated numeric IDs enter the SVG template, never game or user text.
  strip.innerHTML = ids.map(ballIconMarkup).join('');
  parent.append(strip);
}

export function renderResult(target: HTMLElement, result: Broadcast, live = false) {
  const copy = document.createElement('span');
  copy.className = 'resultCopy';
  copy.textContent = live && result.next ? `${result.event}，${result.next}` : result.event;
  if (live && result.groups) {
    const groups = document.createElement('small');
    groups.textContent = result.groups;
    copy.append(groups);
  }
  target.replaceChildren();
  appendBallIcons(target, result.balls);
  target.append(copy);
}
