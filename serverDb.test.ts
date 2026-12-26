import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  AppDatabase,
  hashSessionToken,
  isPublishablePost,
  slugifyTaxonomy,
} from './serverDb.ts';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nam-db-test-'));
}

const dirsToClean: string[] = [];
after(() => {
  for (const d of dirsToClean) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('AppDatabase persistent SQLite layer', () => {
  it('initializes schema, locks admin once, and survives restart (close + reopen)', () => {
    const dir = makeTempDir();
    dirsToClean.push(dir);

    let db = new AppDatabase(dir);
    assert.equal(db.isAdminSetupLocked(), false);
    assert.equal(db.hasActiveAdmin(), false);

    db.upsertUser({
      id: 'admin_primary',
      email: 'owner@example.com',
      displayName: 'Site Owner',
      role: 'admin',
      passwordHash: '$2b$12$examplehashvalue0123456789012345678901234567890',
      salt: '',
      hashAlgorithm: 'bcrypt',
      mustChangePassword: false,
      isActive: true,
      photoUrl: '',
      bio: '',
      notifyNewsletter: true,
      notifyCommentReplies: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    db.lockAdminSetup('admin_primary', '2026-01-01T00:00:00.000Z');
    db.saveSiteConfig('main', { siteTitle: 'My Live Site', themeAccent: 'luxury-gold' }, 12345);
    db.saveCmsList('blog_posts', [{ id: 'p1', title: 'Hello', status: 'published' }], 12346);
    db.saveCmsPage('home', { id: 'home', lastModifiedAt: '2026-01-02T00:00:00.000Z' });
    db.close();

    // Simulate server restart
    db = new AppDatabase(dir);
    assert.equal(db.isAdminSetupLocked(), true);
    assert.equal(db.hasActiveAdmin(), true);
    assert.equal(db.findUserByIdentifier('OWNER@example.com')?.id, 'admin_primary');
    assert.equal(db.getAllSiteConfigs()['main']?.payload['siteTitle'], 'My Live Site');
    assert.equal(db.getCmsList('blog_posts')?.items[0]?.['id'], 'p1');
    assert.equal(db.getAllCmsPages().length, 1);
    db.close();
  });

  it('migrates legacy JSON files once without overwriting existing SQLite rows', () => {
    const dir = makeTempDir();
    dirsToClean.push(dir);

    fs.writeFileSync(
      path.join(dir, 'local-auth.json'),
      JSON.stringify({
        sessionSecret: 'legacy_secret_should_migrate_1234',
        adminSetupCompleted: true,
        setupLocked: true,
        adminPrimaryId: 'admin_primary',
        users: [
          {
            id: 'admin_primary',
            email: 'legacy@example.com',
            displayName: 'Legacy Admin',
            role: 'admin',
            passwordHash: '$2b$12$legacyhash01234567890123456789012345678901234',
            salt: '',
            hashAlgorithm: 'bcrypt',
            mustChangePassword: false,
            isActive: true,
            photoUrl: '',
            bio: '',
            notifyNewsletter: true,
            notifyCommentReplies: true,
            createdAt: '2025-12-01T00:00:00.000Z',
          },
        ],
      }),
    );
    fs.writeFileSync(
      path.join(dir, 'cms-overrides.json'),
      JSON.stringify({
        configs: { main: { payload: { siteTitle: 'From Legacy' }, updatedAtMs: 500 } },
        lists: {},
      }),
    );

    let db = new AppDatabase(dir);
    assert.equal(db.isAdminSetupLocked(), true);
    assert.equal(db.findUserByIdentifier('legacy@example.com')?.displayName, 'Legacy Admin');
    assert.equal(db.getAllSiteConfigs()['main']?.payload['siteTitle'], 'From Legacy');

    // Update SQLite and reopen — legacy JSON must NOT overwrite it
    db.saveSiteConfig('main', { siteTitle: 'Updated In SQLite' }, 999);
    db.close();

    db = new AppDatabase(dir);
    assert.equal(db.getAllSiteConfigs()['main']?.payload['siteTitle'], 'Updated In SQLite');
    db.close();
  });

  it('creates, validates, expires, and revokes server-side sessions', () => {
    const dir = makeTempDir();
    dirsToClean.push(dir);
    const db = new AppDatabase(dir);

    db.upsertUser({
      id: 'u1',
      email: 'u1@example.com',
      displayName: 'User One',
      role: 'admin',
      passwordHash: '$2b$12$hash0123456789012345678901234567890123456789012',
      salt: '',
      mustChangePassword: false,
      isActive: true,
      photoUrl: '',
      bio: '',
      notifyNewsletter: true,
      notifyCommentReplies: true,
      createdAt: new Date().toISOString(),
    });

    const rawToken = 'tok_test_abc123';
    db.createSession(rawToken, 'u1', 'u1@example.com', 'admin', Date.now() + 60_000);
    const session = db.getSession(rawToken);
    assert.ok(session);
    assert.equal(session.tokenHash, hashSessionToken(rawToken));
    assert.equal(session.userId, 'u1');

    db.deleteSession(rawToken);
    assert.equal(db.getSession(rawToken), null);

    // Expired session should return null
    const expiredToken = 'tok_expired';
    db.createSession(expiredToken, 'u1', 'u1@example.com', 'admin', Date.now() - 1000);
    assert.equal(db.getSession(expiredToken), null);

    // Revoke all user sessions
    db.createSession('tok_a', 'u1', 'u1@example.com', 'admin', Date.now() + 60_000);
    db.createSession('tok_b', 'u1', 'u1@example.com', 'admin', Date.now() + 60_000);
    db.deleteAllUserSessions('u1');
    assert.equal(db.getSession('tok_a'), null);
    assert.equal(db.getSession('tok_b'), null);
    db.close();
  });

  it('supports media CRUD and transactional backup/restore without exposing session_secret', () => {
    const dir = makeTempDir();
    dirsToClean.push(dir);
    const db = new AppDatabase(dir);

    db.getOrCreateSessionSecret();
    db.saveSiteConfig('seo', { defaultTitle: 'Original SEO' }, 100);
    db.upsertMediaFile({
      id: 'med_1',
      filename: 'hero.webp',
      originalName: 'hero.webp',
      mimeType: 'image/webp',
      sizeBytes: 2048,
      url: '/uploads/hero.webp',
      altText: 'Hero',
      folder: 'uploads',
      createdAt: new Date().toISOString(),
    });
    assert.equal(db.listMediaFiles().length, 1);

    const backup = db.exportBackup();
    assert.equal(backup.meta['session_secret'], undefined);
    assert.equal(backup.siteConfigs['seo']?.payload['defaultTitle'], 'Original SEO');

    // Restore into a fresh database
    const dir2 = makeTempDir();
    dirsToClean.push(dir2);
    const db2 = new AppDatabase(dir2);
    const summary = db2.restoreBackup(backup, { preserveUsers: true });
    assert.equal(summary.configsRestored, 1);
    assert.equal(summary.mediaRestored, 1);
    assert.equal(db2.getAllSiteConfigs()['seo']?.payload['defaultTitle'], 'Original SEO');

    db.deleteMediaFile('med_1');
    assert.equal(db.listMediaFiles().length, 0);
    db.close();
    db2.close();
  });

  it('evaluates scheduled posts and slugifies taxonomy labels cleanly', () => {
    const now = Date.parse('2026-06-01T12:00:00Z');
    assert.equal(isPublishablePost({ status: 'published' }, now), true);
    assert.equal(isPublishablePost({ status: 'draft' }, now), false);
    assert.equal(
      isPublishablePost({ status: 'scheduled', scheduledFor: '2026-06-01T11:00:00Z' }, now),
      true,
    );
    assert.equal(
      isPublishablePost({ status: 'scheduled', scheduledFor: '2026-06-02T11:00:00Z' }, now),
      false,
    );
    assert.equal(slugifyTaxonomy('Quran & Science!'), 'quran-and-science');
    assert.equal(slugifyTaxonomy('  UI/UX Design  '), 'uiux-design');
    assert.equal(slugifyTaxonomy('প্রযুক্তি ও সংবাদ'), 'প্রযুক্তি-ও-সংবাদ');
  });
});
