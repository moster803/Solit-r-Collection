/** Hash routes: '#/' (launcher), '#/play/<game>[?deal=<n>]' and '#/daily/<YYYY-MM-DD>' ("Tagesaufgabe"). */

import { parseDealNumber } from '../engine/rng';

export type Route = { name: 'launcher' } | { name: 'play'; game: string; deal: number | null } | { name: 'daily'; day: string };

export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#/, '');
  const [path = '', query = ''] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'play' && parts[1] && /^[a-z0-9-]+$/.test(parts[1])) {
    const deal = new URLSearchParams(query).get('deal');
    return { name: 'play', game: parts[1], deal: deal ? parseDealNumber(deal) : null };
  }
  // an older build knows no such address and opens the start page
  if (parts[0] === 'daily' && parts[1] && /^\d{4}-\d\d-\d\d$/.test(parts[1])) return { name: 'daily', day: parts[1] };
  return { name: 'launcher' };
}

export function routeHash(r: Route): string {
  if (r.name === 'play') return `#/play/${r.game}` + (r.deal !== null ? `?deal=${r.deal}` : '');
  if (r.name === 'daily') return `#/daily/${r.day}`;
  return '#/';
}

export function sameRoute(a: Route | null, b: Route): boolean {
  if (!a || a.name !== b.name) return false;
  if (a.name === 'play' && b.name === 'play') return a.game === b.game && a.deal === b.deal;
  if (a.name === 'daily' && b.name === 'daily') return a.day === b.day;
  return true;
}
