import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getGitHubPagesBasePath,
  getRouteFromLocation,
  isGitHubPagesHost,
  normalizeRoutePath,
  resolveAssetUrl,
  usesHashRouting,
} from './routing';

test('detects GitHub Pages hostnames accurately', () => {
  assert.equal(isGitHubPagesHost('nazmul.github.io'), true);
  assert.equal(isGitHubPagesHost('localhost'), false);
  assert.equal(isGitHubPagesHost('nazmulanammollah.dev'), false);
});

test('extracts repo base path on GitHub Pages project sites', () => {
  assert.equal(
    getGitHubPagesBasePath({ hostname: 'nazmul.github.io', pathname: '/my-portfolio/' }),
    '/my-portfolio',
  );
  assert.equal(
    getGitHubPagesBasePath({ hostname: 'nazmul.github.io', pathname: '/my-portfolio/blog' }),
    '/my-portfolio',
  );
  assert.equal(
    getGitHubPagesBasePath({ hostname: 'nazmul.github.io', pathname: '/portfolio' }),
    '',
  );
  assert.equal(
    getGitHubPagesBasePath({ hostname: 'example.com', pathname: '/portfolio' }),
    '',
  );
});

test('uses hash routing on GitHub Pages project subpaths and resolves routes', () => {
  const ghLoc = { hostname: 'nazmul.github.io', pathname: '/my-site/', hash: '' };
  assert.equal(usesHashRouting(ghLoc), true);
  assert.equal(getRouteFromLocation(ghLoc), '/');
  assert.equal(getRouteFromLocation({ ...ghLoc, hash: '#/portfolio/demo' }), '/portfolio/demo');
  assert.equal(getRouteFromLocation({ ...ghLoc, pathname: '/my-site/index.html' }), '/');

  const rootLoc = { hostname: 'nazmul.dev', pathname: '/portfolio/', hash: '' };
  assert.equal(usesHashRouting(rootLoc), false);
  assert.equal(getRouteFromLocation(rootLoc), '/portfolio');
  assert.equal(
    getRouteFromLocation({ hostname: 'nazmul.github.io', pathname: '/', hash: '#/biography' }),
    '/biography',
  );
  assert.equal(
    getRouteFromLocation({ hostname: 'nazmul.dev', pathname: '/', hash: '#services' }),
    '/',
  );
});

test('normalizes route paths safely', () => {
  assert.equal(normalizeRoutePath(''), '/');
  assert.equal(normalizeRoutePath('#/blog/'), '/blog');
  assert.equal(normalizeRoutePath('videos?tab=1'), '/videos');
});

test('resolves local asset URLs for GitHub Pages and explicit base paths', () => {
  assert.equal(
    resolveAssetUrl('/assets/brand/logo.jpg', {
      baseUrl: './',
      hostname: 'nazmul.github.io',
      pathname: '/my-site/',
    }),
    './assets/brand/logo.jpg',
  );
  assert.equal(
    resolveAssetUrl('/src/assets/images/bg.jpg', {
      baseUrl: '/my-site/',
      hostname: 'nazmul.github.io',
      pathname: '/my-site/',
    }),
    '/my-site/src/assets/images/bg.jpg',
  );
  assert.equal(
    resolveAssetUrl('/assets/brand/logo.jpg', {
      baseUrl: '/',
      hostname: 'nazmul.dev',
      pathname: '/portfolio',
    }),
    '/assets/brand/logo.jpg',
  );
  assert.equal(
    resolveAssetUrl('https://cdn.example.com/photo.jpg', {
      baseUrl: './',
      hostname: 'nazmul.github.io',
      pathname: '/my-site/',
    }),
    'https://cdn.example.com/photo.jpg',
  );
});
