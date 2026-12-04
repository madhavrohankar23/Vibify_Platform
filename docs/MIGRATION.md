# Export, import, validation and recovery

The original project is backed up in `.migration/original-project.zip`. This includes the old SQL schema, edge function and configuration. The backup contains configuration values and must remain private; `.migration` and `.env` are ignored by Git.

## Run

Set `SUPABASE_URL` and either `SUPABASE_SERVICE_ROLE_KEY` (full administrative export) or `SUPABASE_PUBLIC_KEY` (only visible records) in `.env`, then run:

```powershell
npm run migrate
```

The script exports each source table in pages, checks returned counts, attempts administrative account export and recursively enumerates accessible storage. It never writes to the source database. A public key can produce empty results for protected tables that actually contain data; the manifest explicitly records that limitation.

Each run creates `.migration/<timestamp>/` containing:

- `source.json`: source records, users when accessible, storage metadata, export coverage and warnings.
- `target-before.ejson`: BSON-aware snapshot of all existing target collections, including GridFS chunks.
- Original media bytes with SHA-256 hashes.
- `manifest.json`: source/backup hashes, write journal, inserted UUIDs, media mapping, counts, content verification, relation validation and final collection fingerprints.

Existing target documents are never blindly overwritten. Import preserves public UUIDs, relations, source timestamps and metadata. Source asset URLs become authenticated local GridFS URLs. Duplicate imports skip existing IDs and original-media URLs. Validation checks record counts, source field values, references, conversation membership, reply ownership and GridFS checksums. A changed target record causes validation to report a conflict instead of overwriting application activity.

For offline exports, provide the same JSON shape as `source.json` (a `tables` object keyed by the original table names, plus a `users` array). A trusted administrative export may include original bcrypt hashes as `encrypted_password` or `password_hash`; only valid bcrypt hashes are imported. Media already migrated is reused.

```powershell
npm run migrate -- --source .migration/<timestamp>/source.json
npm run db:check
```

## Rollback

Stop application writes before attempting rollback:

```powershell
npm run migration:rollback -- .migration/<timestamp>
```

Rollback verifies the target database name, backup checksum, final collection fingerprints and every inserted record before deleting only the records and files introduced by that run. If the application changed those collections afterwards, rollback refuses to destroy the newer data. Interrupted, unverified writes also require inspection. The full target snapshot remains available for deliberate administrative recovery; the script never drops the source or target database.

Automated rollback tests use randomly named `vibify_test_*` databases. The real `vibify` migration has never been rolled back.

## Existing accounts

Without access to authentication records, the migration reserves each existing `user_id` with `needs_claim=true`, retains its profile and content, and creates no replacement password. Set `LEGACY_AUTH_URL` and `LEGACY_AUTH_PUBLIC_KEY` for temporary verified claims: an existing user signs in with their original email/password, the backend verifies the original provider's confirmed identity, requires the same imported UUID, and stores a new local bcrypt hash. Subsequent sign-ins use MongoDB.

If old passwords cannot be verified, import a trusted administrative export with verified emails before password recovery, and configure `SMTP_URL` / `MAIL_FROM`. Accounts with no safely imported password remain locked until a one-time reset verifies mailbox access. Do not assign guessed passwords or claim an account based only on a public username. A later export that conflicts with an existing record is deliberately reported for administrative reconciliation rather than silently merging accounts.

Google OAuth requires your own Google client credentials and the exact callback `APP_ORIGIN/api/auth/google/callback`. Google accounts that cannot be mapped to an exported email/subject cannot automatically claim an anonymous imported identity.

## Privacy

No browser data is imported. In particular, this script does not collect private device-local wellness information. Any future Bloom synchronization needs an explicit, separate consent flow.
