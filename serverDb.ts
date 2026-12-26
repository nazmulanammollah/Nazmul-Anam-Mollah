import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface DbStoredUser {
  id: string;
  email: string;
  username?: string;
  displayName: string;
  role: 'admin' | 'user';
  passwordHash: string;
  salt: string;
  hashAlgorithm?: 'bcrypt' | 'scrypt';
  mustChangePassword: boolean;
  isActive: boolean;
  photoUrl: string;
  bio: string;
  notifyNewsletter: boolean;
  notifyCommentReplies: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface DbSessionRow {
  tokenHash: string;
  userId: string;
  email: string;
  role: 'admin' | 'user';
  expiresAt: number;
  createdAt: string;
}

export interface DbMediaFileRow {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  altText: string;
  folder: string;
  createdAt: string;
}

export interface DbContactRow {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: 'unread' | 'read' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface DbCommentRow {
  id: string;
  postId: string;
  authorUid: string;
  authorName: string;
  content: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface DbAnalyticsRow {
  id: string;
  path: string;
  title: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  createdAt: string;
}

export interface DbBackupPayload {
  version: number;
  exportedAt: string;
  meta: Record<string, string>;
  users: DbStoredUser[];
  siteConfigs: Record<string, { payload: Record<string, unknown>; updatedAtMs: number }>;
  cmsLists: Record<string, { items: Array<Record<string, unknown>>; updatedAtMs: number }>;
  cmsPages: Record<string, unknown>[];
  mediaFiles: DbMediaFileRow[];
  contacts: DbContactRow[];
  comments: DbCommentRow[];
  analytics: DbAnalyticsRow[];
}

export function slugifyTaxonomy(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0980-\u09ff\s-]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function isPublishablePost(item: Record<string, unknown>, nowMs = Date.now()): boolean {
  const status = String(item['status'] || '').toLowerCase();
  if (status === 'published') return true;
  if (status === 'scheduled' && typeof item['scheduledFor'] === 'string' && item['scheduledFor'].trim()) {
    const t = Date.parse(item['scheduledFor']);
    return Number.isFinite(t) && t <= nowMs;
  }
  return false;
}

export class AppDatabase {
  public readonly dbPath: string;
  public readonly dataDir: string;
  private readonly db: DatabaseSync;

  constructor(dataDir: string, dbFilename = 'database.sqlite') {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.dbPath = path.join(this.dataDir, dbFilename);
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.runMigrations();
    this.migrateLegacyJsonIfNeeded();
    this.pruneExpiredSessions();
  }

  public close(): void {
    this.db.close();
  }

  private runMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        username TEXT,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin', 'user')),
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL DEFAULT '',
        hash_algorithm TEXT NOT NULL DEFAULT 'bcrypt',
        must_change_password INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        photo_url TEXT NOT NULL DEFAULT '',
        bio TEXT NOT NULL DEFAULT '',
        notify_newsletter INTEGER NOT NULL DEFAULT 1,
        notify_comment_replies INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('admin', 'user')),
        expires_at INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS site_configs (
        config_type TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cms_lists (
        collection_name TEXT PRIMARY KEY,
        items_json TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS cms_pages (
        id TEXT PRIMARY KEY,
        record_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS media_files (
        id TEXT PRIMARY KEY,
        filename TEXT UNIQUE NOT NULL,
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        url TEXT NOT NULL,
        alt_text TEXT NOT NULL DEFAULT '',
        folder TEXT NOT NULL DEFAULT 'uploads',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS contacts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'unread',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS comments (
        id TEXT PRIMARY KEY,
        post_id TEXT NOT NULL,
        author_uid TEXT NOT NULL,
        author_name TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS analytics_events (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL,
        title TEXT NOT NULL,
        device_type TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_analytics_created ON analytics_events(created_at);
    `);

    const applied = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 1')
      .get();
    if (!applied) {
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)')
        .run(new Date().toISOString());
    }
  }

  private migrateLegacyJsonIfNeeded(): void {
    if (this.getMeta('json_migrated_v1') === 'true') return;

    const existingUsersCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number }).cnt || 0,
    );
    const existingConfigsCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS cnt FROM site_configs').get() as { cnt: number }).cnt || 0,
    );
    const existingPagesCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS cnt FROM cms_pages').get() as { cnt: number }).cnt || 0,
    );

    const authFile = path.join(this.dataDir, 'local-auth.json');
    const overridesFile = path.join(this.dataDir, 'cms-overrides.json');
    const pagesFile = path.join(this.dataDir, 'cms-pages.json');
    const engagementFile = path.join(this.dataDir, 'local-engagement.json');

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      // 1. Migrate legacy local-auth.json (never overwrites existing users)
      if (existingUsersCount === 0 && fs.existsSync(authFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(authFile, 'utf8')) as {
            sessionSecret?: string;
            adminSetupCompleted?: boolean;
            setupLocked?: boolean;
            adminInitializedAt?: string | null;
            adminPrimaryId?: string | null;
            users?: DbStoredUser[];
          };
          if (parsed.sessionSecret && parsed.sessionSecret.length >= 16) {
            this.setMeta('session_secret', parsed.sessionSecret);
          }
          if (Array.isArray(parsed.users)) {
            for (const u of parsed.users) {
              if (u?.id && u?.email && u?.passwordHash) {
                this.upsertUser(u);
              }
            }
          }
          const hasAdmin = this.hasActiveAdmin();
          if (parsed.adminSetupCompleted || parsed.setupLocked || hasAdmin) {
            this.setMeta('admin_setup_completed', 'true');
            this.setMeta('setup_locked', 'true');
            this.setMeta(
              'admin_initialized_at',
              parsed.adminInitializedAt || new Date().toISOString(),
            );
            this.setMeta('admin_primary_id', parsed.adminPrimaryId || 'admin_primary');
          }
        } catch {
          // ignore malformed legacy json
        }
      }

      // 2. Migrate legacy cms-overrides.json
      if (existingConfigsCount === 0 && fs.existsSync(overridesFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(overridesFile, 'utf8')) as {
            configs?: Record<string, { payload: Record<string, unknown>; updatedAtMs: number }>;
            lists?: Record<string, { items: Array<Record<string, unknown>>; updatedAtMs: number }>;
          };
          if (parsed.configs && typeof parsed.configs === 'object') {
            for (const [key, entry] of Object.entries(parsed.configs)) {
              if (entry?.payload) {
                this.saveSiteConfig(key, entry.payload, Number(entry.updatedAtMs || Date.now()));
              }
            }
          }
          if (parsed.lists && typeof parsed.lists === 'object') {
            for (const [key, entry] of Object.entries(parsed.lists)) {
              if (Array.isArray(entry?.items)) {
                this.saveCmsList(key, entry.items, Number(entry.updatedAtMs || Date.now()));
              }
            }
          }
        } catch {
          // ignore malformed legacy json
        }
      }

      // 3. Migrate legacy cms-pages.json
      if (existingPagesCount === 0 && fs.existsSync(pagesFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(pagesFile, 'utf8')) as
            | Record<string, unknown>[]
            | { pages?: Record<string, unknown>[] };
          const list = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.pages)
              ? parsed.pages
              : [];
          for (const rec of list) {
            if (rec && typeof rec['id'] === 'string') {
              this.saveCmsPage(rec['id'], rec);
            }
          }
        } catch {
          // ignore malformed legacy json
        }
      }

      // 4. Migrate legacy local-engagement.json
      if (fs.existsSync(engagementFile)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(engagementFile, 'utf8')) as {
            contacts?: DbContactRow[];
            comments?: DbCommentRow[];
            analytics?: DbAnalyticsRow[];
          };
          if (Array.isArray(parsed.contacts)) {
            for (const c of parsed.contacts) {
              if (c?.id && c?.email) this.upsertContact(c);
            }
          }
          if (Array.isArray(parsed.comments)) {
            for (const c of parsed.comments) {
              if (c?.id && c?.postId) this.upsertComment(c);
            }
          }
          if (Array.isArray(parsed.analytics)) {
            for (const a of parsed.analytics.slice(-5000)) {
              if (a?.id && a?.path) this.insertAnalyticsEvent(a);
            }
          }
        } catch {
          // ignore malformed legacy json
        }
      }

      this.setMeta('json_migrated_v1', 'true');
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  // --- Meta ---
  public getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row ? row.value : null;
  }

  public setMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, value, new Date().toISOString());
  }

  public getOrCreateSessionSecret(): string {
    const envSecret = process.env['SESSION_SECRET']?.trim();
    if (envSecret && envSecret.length >= 16) return envSecret;
    const saved = this.getMeta('session_secret');
    if (saved && saved.length >= 16) return saved;
    const generated = crypto.randomBytes(32).toString('hex');
    this.setMeta('session_secret', generated);
    return generated;
  }

  // --- Users & Admin Lock ---
  private mapUserRow(row: Record<string, unknown>): DbStoredUser {
    return {
      id: String(row['id']),
      email: String(row['email']),
      username: typeof row['username'] === 'string' && row['username'] ? row['username'] : undefined,
      displayName: String(row['display_name']),
      role: row['role'] === 'admin' ? 'admin' : 'user',
      passwordHash: String(row['password_hash']),
      salt: String(row['salt'] || ''),
      hashAlgorithm: row['hash_algorithm'] === 'scrypt' ? 'scrypt' : 'bcrypt',
      mustChangePassword: Boolean(row['must_change_password']),
      isActive: Boolean(row['is_active']),
      photoUrl: String(row['photo_url'] || ''),
      bio: String(row['bio'] || ''),
      notifyNewsletter: Boolean(row['notify_newsletter']),
      notifyCommentReplies: Boolean(row['notify_comment_replies']),
      createdAt: String(row['created_at']),
      updatedAt: String(row['updated_at']),
    };
  }

  public getAllUsers(): DbStoredUser[] {
    const rows = this.db
      .prepare('SELECT * FROM users ORDER BY created_at ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapUserRow(r));
  }

  public findUserByIdentifier(identifier: string): DbStoredUser | undefined {
    const norm = identifier.trim().toLowerCase();
    if (!norm) return undefined;
    const row = this.db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1')
      .get(norm, norm) as Record<string, unknown> | undefined;
    return row ? this.mapUserRow(row) : undefined;
  }

  public upsertUser(u: DbStoredUser): void {
    const nowIso = u.updatedAt || new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO users (
           id, email, username, display_name, role, password_hash, salt, hash_algorithm,
           must_change_password, is_active, photo_url, bio, notify_newsletter,
           notify_comment_replies, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           email = excluded.email,
           username = excluded.username,
           display_name = excluded.display_name,
           role = excluded.role,
           password_hash = excluded.password_hash,
           salt = excluded.salt,
           hash_algorithm = excluded.hash_algorithm,
           must_change_password = excluded.must_change_password,
           is_active = excluded.is_active,
           photo_url = excluded.photo_url,
           bio = excluded.bio,
           notify_newsletter = excluded.notify_newsletter,
           notify_comment_replies = excluded.notify_comment_replies,
           updated_at = excluded.updated_at`,
      )
      .run(
        u.id,
        u.email.trim().toLowerCase(),
        (u.username || '').trim().toLowerCase() || null,
        u.displayName,
        u.role,
        u.passwordHash,
        u.salt || '',
        u.hashAlgorithm || 'bcrypt',
        u.mustChangePassword ? 1 : 0,
        u.isActive ? 1 : 0,
        u.photoUrl || '',
        u.bio || '',
        u.notifyNewsletter ? 1 : 0,
        u.notifyCommentReplies ? 1 : 0,
        u.createdAt || nowIso,
        nowIso,
      );
  }

  public hasActiveAdmin(): boolean {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1")
      .get() as { cnt: number };
    return Number(row.cnt || 0) > 0;
  }

  public isAdminSetupLocked(): boolean {
    return (
      this.getMeta('admin_setup_completed') === 'true' ||
      this.getMeta('setup_locked') === 'true' ||
      this.hasActiveAdmin()
    );
  }

  public lockAdminSetup(adminId: string, initializedAtIso = new Date().toISOString()): void {
    this.setMeta('admin_setup_completed', 'true');
    this.setMeta('setup_locked', 'true');
    this.setMeta('admin_initialized_at', initializedAtIso);
    this.setMeta('admin_primary_id', adminId);
  }

  // --- Server-Side Sessions (Revocable) ---
  public createSession(rawToken: string, userId: string, email: string, role: 'admin' | 'user', expiresAt: number): void {
    this.pruneExpiredSessions();
    this.db
      .prepare(
        `INSERT OR REPLACE INTO sessions (token_hash, user_id, email, role, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(hashSessionToken(rawToken), userId, email.toLowerCase(), role, expiresAt, new Date().toISOString());
  }

  public getSession(rawToken: string): DbSessionRow | null {
    const row = this.db
      .prepare('SELECT * FROM sessions WHERE token_hash = ? LIMIT 1')
      .get(hashSessionToken(rawToken)) as Record<string, unknown> | undefined;
    if (!row) return null;
    const expiresAt = Number(row['expires_at']);
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) {
      this.deleteSession(rawToken);
      return null;
    }
    return {
      tokenHash: String(row['token_hash']),
      userId: String(row['user_id']),
      email: String(row['email']),
      role: row['role'] === 'admin' ? 'admin' : 'user',
      expiresAt,
      createdAt: String(row['created_at']),
    };
  }

  public deleteSession(rawToken: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(rawToken));
  }

  public deleteAllUserSessions(userId: string): void {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  public pruneExpiredSessions(): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  }

  // --- Site Configs ---
  public getAllSiteConfigs(): Record<string, { payload: Record<string, unknown>; updatedAtMs: number }> {
    const rows = this.db.prepare('SELECT * FROM site_configs').all() as Array<{
      config_type: string;
      payload_json: string;
      updated_at_ms: number;
    }>;
    const out: Record<string, { payload: Record<string, unknown>; updatedAtMs: number }> = {};
    for (const r of rows) {
      try {
        out[r.config_type] = {
          payload: JSON.parse(r.payload_json) as Record<string, unknown>,
          updatedAtMs: Number(r.updated_at_ms || 0),
        };
      } catch {
        // skip corrupted row
      }
    }
    return out;
  }

  public saveSiteConfig(configType: string, payload: Record<string, unknown>, updatedAtMs = Date.now()): void {
    this.db
      .prepare(
        `INSERT INTO site_configs (config_type, payload_json, updated_at_ms) VALUES (?, ?, ?)
         ON CONFLICT(config_type) DO UPDATE SET payload_json = excluded.payload_json, updated_at_ms = excluded.updated_at_ms`,
      )
      .run(configType, JSON.stringify(payload), updatedAtMs);
  }

  // --- CMS Lists (projects, skills, blog_posts, media_assets) ---
  public getAllCmsLists(): Record<string, { items: Array<Record<string, unknown>>; updatedAtMs: number }> {
    const rows = this.db.prepare('SELECT * FROM cms_lists').all() as Array<{
      collection_name: string;
      items_json: string;
      updated_at_ms: number;
    }>;
    const out: Record<string, { items: Array<Record<string, unknown>>; updatedAtMs: number }> = {};
    for (const r of rows) {
      try {
        const parsed = JSON.parse(r.items_json);
        if (Array.isArray(parsed)) {
          out[r.collection_name] = {
            items: parsed as Array<Record<string, unknown>>,
            updatedAtMs: Number(r.updated_at_ms || 0),
          };
        }
      } catch {
        // skip corrupted row
      }
    }
    return out;
  }

  public getCmsList(collectionName: string): { items: Array<Record<string, unknown>>; updatedAtMs: number } | null {
    const row = this.db
      .prepare('SELECT * FROM cms_lists WHERE collection_name = ? LIMIT 1')
      .get(collectionName) as
      | { items_json: string; updated_at_ms: number }
      | undefined;
    if (!row) return null;
    try {
      const items = JSON.parse(row.items_json);
      return Array.isArray(items)
        ? { items: items as Array<Record<string, unknown>>, updatedAtMs: Number(row.updated_at_ms || 0) }
        : null;
    } catch {
      return null;
    }
  }

  public saveCmsList(collectionName: string, items: Array<Record<string, unknown>>, updatedAtMs = Date.now()): void {
    this.db
      .prepare(
        `INSERT INTO cms_lists (collection_name, items_json, updated_at_ms) VALUES (?, ?, ?)
         ON CONFLICT(collection_name) DO UPDATE SET items_json = excluded.items_json, updated_at_ms = excluded.updated_at_ms`,
      )
      .run(collectionName, JSON.stringify(items), updatedAtMs);
  }

  // --- CMS Pages ---
  public getAllCmsPages(): Record<string, unknown>[] {
    const rows = this.db.prepare('SELECT record_json FROM cms_pages').all() as Array<{ record_json: string }>;
    const out: Record<string, unknown>[] = [];
    for (const r of rows) {
      try {
        out.push(JSON.parse(r.record_json) as Record<string, unknown>);
      } catch {
        // skip corrupted row
      }
    }
    return out;
  }

  public saveCmsPage(id: string, record: Record<string, unknown>): void {
    const updatedAt =
      typeof record['lastModifiedAt'] === 'string' && record['lastModifiedAt']
        ? record['lastModifiedAt']
        : new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO cms_pages (id, record_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET record_json = excluded.record_json, updated_at = excluded.updated_at`,
      )
      .run(id, JSON.stringify(record), updatedAt);
  }

  public deleteCmsPage(id: string): void {
    this.db.prepare('DELETE FROM cms_pages WHERE id = ?').run(id);
  }

  // --- Media Files Registry ---
  public listMediaFiles(): DbMediaFileRow[] {
    const rows = this.db
      .prepare('SELECT * FROM media_files ORDER BY created_at DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r['id']),
      filename: String(r['filename']),
      originalName: String(r['original_name']),
      mimeType: String(r['mime_type']),
      sizeBytes: Number(r['size_bytes']),
      url: String(r['url']),
      altText: String(r['alt_text'] || ''),
      folder: String(r['folder'] || 'uploads'),
      createdAt: String(r['created_at']),
    }));
  }

  public getMediaFile(id: string): DbMediaFileRow | null {
    const r = this.db
      .prepare('SELECT * FROM media_files WHERE id = ? LIMIT 1')
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: String(r['id']),
      filename: String(r['filename']),
      originalName: String(r['original_name']),
      mimeType: String(r['mime_type']),
      sizeBytes: Number(r['size_bytes']),
      url: String(r['url']),
      altText: String(r['alt_text'] || ''),
      folder: String(r['folder'] || 'uploads'),
      createdAt: String(r['created_at']),
    };
  }

  public upsertMediaFile(item: DbMediaFileRow): void {
    this.db
      .prepare(
        `INSERT INTO media_files (id, filename, original_name, mime_type, size_bytes, url, alt_text, folder, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           filename = excluded.filename,
           original_name = excluded.original_name,
           mime_type = excluded.mime_type,
           size_bytes = excluded.size_bytes,
           url = excluded.url,
           alt_text = excluded.alt_text,
           folder = excluded.folder`,
      )
      .run(
        item.id,
        item.filename,
        item.originalName,
        item.mimeType,
        item.sizeBytes,
        item.url,
        item.altText || '',
        item.folder || 'uploads',
        item.createdAt || new Date().toISOString(),
      );
  }

  public deleteMediaFile(id: string): void {
    this.db.prepare('DELETE FROM media_files WHERE id = ?').run(id);
  }

  // --- Contacts ---
  public listContacts(): DbContactRow[] {
    const rows = this.db
      .prepare('SELECT * FROM contacts ORDER BY created_at DESC LIMIT 500')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r['id']),
      name: String(r['name']),
      email: String(r['email']),
      subject: String(r['subject']),
      message: String(r['message']),
      status:
        r['status'] === 'read' || r['status'] === 'archived' ? r['status'] : 'unread',
      createdAt: String(r['created_at']),
      updatedAt: String(r['updated_at']),
    }));
  }

  public upsertContact(c: DbContactRow): void {
    this.db
      .prepare(
        `INSERT INTO contacts (id, name, email, subject, message, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           updated_at = excluded.updated_at`,
      )
      .run(c.id, c.name, c.email, c.subject, c.message, c.status, c.createdAt, c.updatedAt);
  }

  public deleteContact(id: string): void {
    this.db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
  }

  // --- Comments ---
  public listComments(): DbCommentRow[] {
    const rows = this.db
      .prepare('SELECT * FROM comments ORDER BY created_at DESC LIMIT 500')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r['id']),
      postId: String(r['post_id']),
      authorUid: String(r['author_uid']),
      authorName: String(r['author_name']),
      content: String(r['content']),
      status:
        r['status'] === 'approved' || r['status'] === 'rejected' ? r['status'] : 'pending',
      createdAt: String(r['created_at']),
      updatedAt: String(r['updated_at']),
    }));
  }

  public upsertComment(c: DbCommentRow): void {
    this.db
      .prepare(
        `INSERT INTO comments (id, post_id, author_uid, author_name, content, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           content = excluded.content,
           status = excluded.status,
           updated_at = excluded.updated_at`,
      )
      .run(c.id, c.postId, c.authorUid, c.authorName, c.content, c.status, c.createdAt, c.updatedAt);
  }

  public deleteComment(id: string): void {
    this.db.prepare('DELETE FROM comments WHERE id = ?').run(id);
  }

  // --- Analytics ---
  public insertAnalyticsEvent(ev: DbAnalyticsRow): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO analytics_events (id, path, title, device_type, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(ev.id, ev.path, ev.title, ev.deviceType, ev.createdAt);
    const cntRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM analytics_events').get() as {
      cnt: number;
    };
    if (Number(cntRow.cnt || 0) > 5500) {
      this.db.exec(
        'DELETE FROM analytics_events WHERE id IN (SELECT id FROM analytics_events ORDER BY created_at ASC LIMIT 500)',
      );
    }
  }

  public listAnalyticsEvents(limitCount = 5000): DbAnalyticsRow[] {
    const rows = this.db
      .prepare('SELECT * FROM analytics_events ORDER BY created_at DESC LIMIT ?')
      .all(limitCount) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r['id']),
      path: String(r['path']),
      title: String(r['title']),
      deviceType:
        r['device_type'] === 'mobile' || r['device_type'] === 'tablet'
          ? r['device_type']
          : 'desktop',
      createdAt: String(r['created_at']),
    }));
  }

  // --- Transactional Backup & Restore ---
  public exportBackup(): DbBackupPayload {
    const metaRows = this.db.prepare('SELECT key, value FROM meta').all() as Array<{
      key: string;
      value: string;
    }>;
    const meta: Record<string, string> = {};
    for (const r of metaRows) {
      if (r.key === 'session_secret') continue; // never export signing secret
      meta[r.key] = r.value;
    }
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      meta,
      users: this.getAllUsers(),
      siteConfigs: this.getAllSiteConfigs(),
      cmsLists: this.getAllCmsLists(),
      cmsPages: this.getAllCmsPages(),
      mediaFiles: this.listMediaFiles(),
      contacts: this.listContacts(),
      comments: this.listComments(),
      analytics: this.listAnalyticsEvents(5000),
    };
  }

  public restoreBackup(payload: DbBackupPayload, options?: { preserveUsers?: boolean }): {
    configsRestored: number;
    listsRestored: number;
    pagesRestored: number;
    mediaRestored: number;
  } {
    let configsRestored = 0;
    let listsRestored = 0;
    let pagesRestored = 0;
    let mediaRestored = 0;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      if (payload.siteConfigs && typeof payload.siteConfigs === 'object') {
        for (const [k, v] of Object.entries(payload.siteConfigs)) {
          if (v?.payload && typeof v.payload === 'object') {
            this.saveSiteConfig(k, v.payload, Number(v.updatedAtMs || Date.now()));
            configsRestored++;
          }
        }
      }
      if (payload.cmsLists && typeof payload.cmsLists === 'object') {
        for (const [k, v] of Object.entries(payload.cmsLists)) {
          if (Array.isArray(v?.items)) {
            this.saveCmsList(k, v.items, Number(v.updatedAtMs || Date.now()));
            listsRestored++;
          }
        }
      }
      if (Array.isArray(payload.cmsPages)) {
        for (const rec of payload.cmsPages) {
          if (rec && typeof rec['id'] === 'string') {
            this.saveCmsPage(rec['id'], rec);
            pagesRestored++;
          }
        }
      }
      if (Array.isArray(payload.mediaFiles)) {
        for (const m of payload.mediaFiles) {
          if (m?.id && m?.filename && m?.url) {
            this.upsertMediaFile(m);
            mediaRestored++;
          }
        }
      }
      if (Array.isArray(payload.contacts)) {
        for (const c of payload.contacts) {
          if (c?.id && c?.email) this.upsertContact(c);
        }
      }
      if (Array.isArray(payload.comments)) {
        for (const c of payload.comments) {
          if (c?.id && c?.postId) this.upsertComment(c);
        }
      }
      if (!options?.preserveUsers && Array.isArray(payload.users)) {
        for (const u of payload.users) {
          if (u?.id && u?.email && u?.passwordHash) {
            this.upsertUser(u);
          }
        }
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    return { configsRestored, listsRestored, pagesRestored, mediaRestored };
  }
}
