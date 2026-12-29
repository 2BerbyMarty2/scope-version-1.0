---
name: db-migration
description: Change the S.C.O.P.E. SQLite schema safely. Use before adding, altering or removing a table or column, changing the stored shape of a JSON record, or touching SCHEMA_VERSION in server/src/ProjectRepository.ts.
---

# Database migration

The database is the user's real work: `data/.scope/projects.sqlite`. Everything is in
`server/src/ProjectRepository.ts`; `PRAGMA user_version` holds the version and the constructor
migrates in one transaction.

## Before editing

**The user's app may be running on their real database, and it restarts or reopens it with whatever
code is on disk.** A half-written migration would run on real data and stamp the new version. Check
with `lsof -nP -iTCP:5173 -iTCP:5174 -sTCP:LISTEN` and ask the user to stop it. Don't stop it yourself.

Never open the real file to experiment. `corepack pnpm demo` uses `data/.scope/demo/`; tests use a
temporary folder; a manual server takes `SCOPE_PROJECT_DB=<temp file>`.

## Write it

1. Raise `SCHEMA_VERSION` by one.
2. Add `if (version < N) { … }` after the last step. **Never edit an earlier step**: existing
   databases have already run it.
3. A new database runs every step from 0, so the same code serves both.
4. A table that belongs to a project: `REFERENCES projects(id) ON DELETE CASCADE`.
5. A new column needs a default or must allow null. Old JSON records must still parse: new fields in
   a Zod schema are optional or have defaults.
6. Don't drop or rewrite user data without asking. To change a column's type or constraints, copy to
   a new table inside the same transaction and check the row count.

The `.bak` copy (`VACUUM INTO`, beside the database) is made automatically before a migration. Leave
that in place.

## Also check

- Project bundles (`shared/src/projectBundleSchema.ts`): should the new data be exported and
  imported? If the file's shape changes, raise `BUNDLE_VERSION` and keep reading older files.
- Deleting a project, and reassigning or removing a directory, handle the new rows.
- Readers of the record: the client, `routes/agent.ts` (never leak paths or descriptions).

## Test

In `server/test/project-repository.test.ts`, follow the existing migration tests: build a database at
version N−1 (create it, drop what N adds, set `PRAGMA user_version`), reopen it, and assert that the
old data is intact, the new part works, and one `.v<N-1>-…bak` exists. Also check a fresh database.
Then run the `verify` skill.

## Finish

Update the version number in `AGENTS.md` ("currently N"). Tell the user the database will be upgraded
the next time the app starts, where the backup goes, and that older code will then refuse to open it.
