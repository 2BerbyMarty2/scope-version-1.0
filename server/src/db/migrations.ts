import { randomUUID } from 'node:crypto'
import { seedProjects } from '../sampleProjects.ts'
import { type DbContext, ProjectError, SCHEMA_VERSION, validateProject } from './connection.ts'

// Runs forward-only SQLite migrations up to SCHEMA_VERSION, backing up the file first when upgrading.
export function migrateDatabase(
  ctx: DbContext,
  file: string,
  create: boolean,
  workspaceId: string | undefined,
  gone: () => Error,
) {
  const { db } = ctx
  db.exec('PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON')
  const previousVersion = Number(db.prepare('PRAGMA user_version').get()?.user_version)
  if (previousVersion > 0 && previousVersion < SCHEMA_VERSION) {
    db.prepare('VACUUM INTO ?').run(file + '.v' + previousVersion + '-' + randomUUID() + '.bak')
  }
  ctx.transaction(() => {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
    if (version > SCHEMA_VERSION) throw new ProjectError(503, 'This database requires a different version of S.C.O.P.E.')
    if (version === 0) {
      if (!create) throw gone()
      db.exec('CREATE TABLE projects (id TEXT PRIMARY KEY, name_key TEXT UNIQUE NOT NULL, record TEXT NOT NULL)')
      for (const sample of seedProjects) ctx.writeProject(validateProject(sample))
    }
    if (version < 2) {
      db.exec(`
        CREATE TABLE annotation_classes (
          project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
          revision INTEGER NOT NULL, classes TEXT NOT NULL
        );
        CREATE TABLE image_annotations (
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          directory_id TEXT NOT NULL, directory_path TEXT NOT NULL, name TEXT NOT NULL,
          fingerprint TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
          boxes TEXT NOT NULL,
          PRIMARY KEY (project_id, directory_id, directory_path, name)
        );
      `)
    }
    if (version < 3) db.exec('ALTER TABLE image_annotations ADD COLUMN source_revision TEXT')
    if (version < 4) {
      // Every saved revision is kept, so an export can refer to the exact steps it used.
      db.exec(`
        CREATE TABLE recipes (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          name TEXT NOT NULL, name_key TEXT NOT NULL, revision INTEGER NOT NULL,
          UNIQUE (project_id, name_key)
        );
        CREATE TABLE recipe_revisions (
          recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
          revision INTEGER NOT NULL, steps TEXT NOT NULL, saved_at TEXT NOT NULL,
          PRIMARY KEY (recipe_id, revision)
        );
      `)
    }
    if (version < 5) {
      db.exec(`CREATE TABLE exports (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        path TEXT UNIQUE NOT NULL, record TEXT NOT NULL
      )`)
    }
    if (version < 6) {
      db.exec(`CREATE TABLE runs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        record TEXT NOT NULL
      )`)
    }
    if (version < 7) {
      // Folders confirmed in the system picker, so they can be read again without it.
      db.exec(`CREATE TABLE folder_grants (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        directory_id TEXT NOT NULL, directory_path TEXT NOT NULL, root TEXT NOT NULL,
        PRIMARY KEY (project_id, directory_id)
      )`)
    }
    if (version < 8) {
      db.exec(`CREATE TABLE graphs (
        project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL, content TEXT NOT NULL
      )`)
    }
    if (version < 9) {
      // Tells this database apart from another workspace's. It travels with backups.
      db.exec(`CREATE TABLE workspace (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        id TEXT NOT NULL, created_at TEXT NOT NULL
      )`)
      db.prepare('INSERT INTO workspace (singleton, id, created_at) VALUES (1, ?, ?)')
        .run(workspaceId ?? randomUUID(), new Date().toISOString())
    }
    if (version < 10) {
      // Managed project datasets, their indexed files, and persisted import jobs (Plan 17.2 / 17.4).
      db.exec(`
        CREATE TABLE IF NOT EXISTS datasets (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          source_kind TEXT NOT NULL,
          source_ref TEXT,
          source_version TEXT,
          license TEXT,
          source_url TEXT,
          fingerprint TEXT NOT NULL,
          file_count INTEGER NOT NULL,
          image_count INTEGER NOT NULL,
          total_bytes INTEGER NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_datasets_project ON datasets(project_id);

        CREATE TABLE IF NOT EXISTS dataset_files (
          id TEXT PRIMARY KEY,
          dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          rel_path TEXT NOT NULL,
          kind TEXT NOT NULL,
          size INTEGER NOT NULL,
          sha256 TEXT NOT NULL,
          UNIQUE (dataset_id, rel_path)
        );
        CREATE INDEX IF NOT EXISTS idx_dataset_files_dataset ON dataset_files(dataset_id);

        CREATE TABLE IF NOT EXISTS import_jobs (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          dataset_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          name TEXT NOT NULL,
          source_ref TEXT NOT NULL,
          source_version TEXT,
          state TEXT NOT NULL,
          phase TEXT,
          done INTEGER NOT NULL DEFAULT 0,
          total INTEGER NOT NULL DEFAULT 0,
          error TEXT,
          started_at TEXT NOT NULL,
          finished_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_import_jobs_project ON import_jobs(project_id);
      `)
    }
    if (version < 11) {
      // Derived dataset provenance (Plan 19.2 / 18.3): records parent dataset and pinned recipe revision.
      const cols = new Set(
        db.prepare('PRAGMA table_info(datasets)').all().map((row) => String(row.name)),
      )
      if (!cols.has('parent_dataset_id')) db.exec('ALTER TABLE datasets ADD COLUMN parent_dataset_id TEXT')
      if (!cols.has('recipe_id')) db.exec('ALTER TABLE datasets ADD COLUMN recipe_id TEXT')
      if (!cols.has('recipe_name')) db.exec('ALTER TABLE datasets ADD COLUMN recipe_name TEXT')
      if (!cols.has('recipe_revision')) db.exec('ALTER TABLE datasets ADD COLUMN recipe_revision INTEGER')
    }
    if (version < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
  })
}
