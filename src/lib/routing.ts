export interface LocationLike {
  hostname: string;
  pathname: string;
  hash: string;
}

export function isGitHubPagesHost(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase();
  return host.endsWith('.github.io');
}

export function normalizeRoutePath(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === '/') return '/';
  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  const noQuery = withoutHash.split('?')[0] || '/';
  const withLead = noQuery.startsWith('/') ? noQuery : `/${noQuery}`;
  if (withLead === '/') return '/';
  return withLead.replace(/\/+$/, '') || '/';
}

/**
 * Returns the app's deployment base directory for GitHub Pages project sites
 * (e.g., "/my-repo" for https://user.github.io/my-repo/...), or "" for root hosts.
 */
export function getGitHubPagesBasePath(loc: Pick<LocationLike, 'hostname' | 'pathname'>): string {
  if (!isGitHubPagesHost(loc.hostname)) return '';
  const hostPrefix = loc.hostname.toLowerCase().replace(/\.github\.io$/, '');
  const segments = (loc.pathname || '/').split('/').filter(Boolean);
  if (segments.length === 0) return '';
  const first = segments[0];
  // User/organization root site (e.g., username.github.io) has no repo prefix
  if (!first || first.toLowerCase() === `${hostPrefix}.github.io`) return '';
  // Known single-segment app routes should not be mistaken for a repo name
  const knownRoutes = new Set([
    'biography',
    'portfolio',
    'skills',
    'videos',
    'store',
    'blog',
    'contact',
    'about',
    'services',
    'projects',
    'blog-posts',
    'faq',
    'privacy-policy',
    'terms',
    'admin',
    'adminnazmul',
    'index.html',
  ]);
  if (knownRoutes.has(first.toLowerCase())) return '';
  return `/${first}`;
}

export function usesHashRouting(loc: Pick<LocationLike, 'hostname' | 'pathname'>): boolean {
  return isGitHubPagesHost(loc.hostname) && Boolean(getGitHubPagesBasePath(loc));
}

export function getRouteFromLocation(loc: LocationLike): string {
  if (usesHashRouting(loc)) {
    if (loc.hash && loc.hash.startsWith('#/')) {
      return normalizeRoutePath(loc.hash);
    }
    const base = getGitHubPagesBasePath(loc);
    const stripped =
      base && loc.pathname.startsWith(base) ? loc.pathname.slice(base.length) || '/' : loc.pathname;
    if (stripped === '/index.html') return '/';
    return normalizeRoutePath(stripped);
  }
  if (loc.hash && loc.hash.startsWith('#/') && (loc.pathname === '/' || loc.pathname === '/index.html')) {
    return normalizeRoutePath(loc.hash);
  }
  if (loc.pathname === '/index.html') return '/';
  return normalizeRoutePath(loc.pathname);
}

/**
 * Resolves root-relative local asset URLs (e.g. "/assets/..." or "/src/assets/...")
 * so they work cleanly both on root hosts and on GitHub Pages project subpaths.
 */
export function resolveAssetUrl(
  src: string | undefined,
  options?: { baseUrl?: string; hostname?: string; pathname?: string },
): string {
  if (!src) return '';
  const trimmed = src.trim();
  if (!trimmed) return '';
  // Leave external, data, blob, protocol-relative, and already-relative URLs untouched
  if (
    /^(?:https?:|data:|blob:|\/\/|\.\.?\/)/i.test(trimmed) ||
    !trimmed.startsWith('/')
  ) {
    return trimmed;
  }

  const runtimeBase =
    options?.baseUrl ??
    ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '');
  const hostname =
    options?.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const pathname =
    options?.pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');

  // If built with an explicit subpath base (e.g. "/my-repo/"), prepend it
  if (runtimeBase && runtimeBase !== '/' && runtimeBase !== './') {
    const cleanBase = runtimeBase.replace(/\/+$/, '');
    if (trimmed.startsWith(`${cleanBase}/`)) return trimmed;
    return `${cleanBase}${trimmed}`;
  }

  // On GitHub Pages project subpaths using hash routing, "./..." always resolves from repo root
  if (isGitHubPagesHost(hostname) && getGitHubPagesBasePath({ hostname, pathname })) {
    return `.${trimmed}`;
  }

  return trimmed;
}
