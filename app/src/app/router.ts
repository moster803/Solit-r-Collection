/** Hash routes: '#/' (launcher) and '#/play/<game>[?deal=<n>]'. */

import { parseDealNumber } from '../engine/rng';

export type Route = { name: 'launcher' } | { name: 'play'; game: string; deal: number | null };

export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#/, '');
  const [path = '', query = ''] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'play' && parts[1] && /^[a-z0-9-]+$/.test(parts[1])) {
    const deal = new URLSearchParams(query).get('deal');
    return { name: 'play', game: parts[1], deal: deal ? parseDealNumber(deal) : null };
  }
  return { name: 'launcher' };
}

export function routeHash(r: Route): string {
  if (r.name === 'play') return `#/play/${r.game}` + (r.deal !== null ? `?deal=${r.deal}` : '');
  return '#/';
}

export function sameRoute(a: Route | null, b: Route): boolean {
  if (!a || a.name !== b.name) return false;
  if (a.name === 'play' && b.name === 'play') return a.game === b.game && a.deal === b.deal;
  return true;
}
