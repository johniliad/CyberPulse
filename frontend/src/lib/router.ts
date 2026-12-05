import { useEffect, useState } from 'react';

export type Route =
  | { name: 'landing' }
  | { name: 'profile'; fresh?: boolean }
  | { name: 'question'; id: string; index: number }
  | { name: 'review'; id: string }
  | { name: 'compare' }
  | { name: 'results'; id: string }
  | { name: 'methodology'; id: string }
  | { name: 'methodology-public' }
  | { name: 'about' }
  | { name: 'report'; id: string }
  | { name: 'not-found' };

export function parseHash(hash = window.location.hash): Route {
  if (hash === '' || hash === '#') {
    const pathname = window.location.pathname.replace(/\/$/, '');
    if (pathname === '/methodology') return { name: 'methodology-public' };
    if (pathname === '/about') return { name: 'about' };
  }
  const path = hash.replace(/^#/, '') || '/';
  let parts: string[];
  try {
    parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return { name: 'not-found' };
  }
  if (path === '/' || parts.length === 0) {
    return { name: 'landing' };
  }
  if (path === '/compare') return { name: 'compare' };
  if (path === '/methodology') return { name: 'methodology-public' };
  if (path === '/about') return { name: 'about' };
  if (path === '/assessment/profile') return { name: 'profile' };
  if (path === '/assessment/profile/new') return { name: 'profile', fresh: true };
  if (parts[0] === 'assessment' && parts.length >= 3) {
    const id = parts[1];
    if (parts[2] === 'question' && parts.length === 4) {
      const index = Number.parseInt(parts[3], 10);
      if (Number.isInteger(index)) return { name: 'question', id, index };
    }
    if (parts[2] === 'review' && parts.length === 3) return { name: 'review', id };
    if (parts[2] === 'results' && parts.length === 3) return { name: 'results', id };
    if (parts[2] === 'methodology' && parts.length === 3) return { name: 'methodology', id };
    if (parts[2] === 'report' && parts.length === 3) return { name: 'report', id };
  }
  return { name: 'not-found' };
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'landing': return '/';
    case 'profile': return route.fresh ? '#/assessment/profile/new' : '#/assessment/profile';
    case 'question': return `#/assessment/${encodeURIComponent(route.id)}/question/${route.index}`;
    case 'review': return `#/assessment/${encodeURIComponent(route.id)}/review`;
    case 'compare': return '#/compare';
    case 'results': return `#/assessment/${encodeURIComponent(route.id)}/results`;
    case 'methodology': return `#/assessment/${encodeURIComponent(route.id)}/methodology`;
    case 'methodology-public': return '/methodology';
    case 'about': return '/about';
    case 'report': return `#/assessment/${encodeURIComponent(route.id)}/report`;
    default: return '#/';
  }
}

export function navigate(route: Route): void {
  const href = hrefFor(route);
  if (!href.startsWith('#')) {
    if (window.location.pathname !== href || window.location.hash !== '') window.location.assign(href);
    return;
  }
  if (window.location.hash === href) return;
  window.location.hash = href;
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash());
  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash());
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      window.setTimeout(() => document.getElementById('main-content')?.focus({ preventScroll: true }), 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}
