# Backups

**By hand:** Admin -> Security -> Download full backup (main admin only). One ZIP, one JSON file per table.

**Automatic (weekly, free):** GitHub Actions "Weekly backup" runs every Monday 03:30 Bangladesh time. Setup once:
1. GitHub repo -> Settings -> Secrets and variables -> Actions -> New repository secret:
   - `BACKUP_DATABASE_URL` = a copy of the **`DATABASE_URL` from Render -> Environment** (not a connection string taken from the Neon dashboard: it must be the same database the site itself uses)
   - `BACKUP_PASSPHRASE` = a long phrase only you know (write it down: without it the backup cannot be opened)
   - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` = the same values as on Render, so a failed or skipped run sends a Telegram alert (optional, but without them a failure is only visible in the Actions log)
2. Actions -> Weekly backup -> Run workflow (to try it once).
3. Download: repo -> **Releases** -> the newest `backup-...` -> the `.tar.gz.enc` file (the 12 newest are kept).

If the run says **"this database has no tables"** or **"all ... tables in this database are empty"**, the secret `BACKUP_DATABASE_URL` points at the wrong database (for example the database of another Render service): copy the exact `DATABASE_URL` value from Render -> Environment and save the secret again. An all-empty database is rejected on purpose, so a wrong secret can never overwrite the newest good backup with an empty one.

An **incomplete** dump is rejected too, before any file is written: if a table of the `public` schema is in the database but missing from the dump (a table that cannot be read would otherwise be skipped silently), or if `admins`, `members` or `settings` has **zero rows**, the run fails and the message names the table and its row count — so a partial dump can never replace the newest good backup. `push_tokens` and `push_log` are left out of every backup on purpose, so they are not counted as missing.

If a run fails, the workflow also messages the admin Telegram chat(s) with the run link, so a broken secret does not go unnoticed until you need a restore.

Every run also looks back before it dumps: if the newest `backup-...` release is more than **8 days** old, if no release exists although the workflow has already run, or if no *scheduled* run was recorded for over 8 days (GitHub disables a schedule after 60 quiet days, and a schedule that never fires leaves no failed run to notice), the run warns — and the Telegram alert says "backup is behind" with the reason. Open Actions -> Weekly backup, then "Enable workflow" if it was turned off.

If `BACKUP_DATABASE_URL` or `BACKUP_PASSPHRASE` is not set at all, the run does **not** pass quietly: it is marked as a failed run (so it is red in Actions) and sends a "backup did NOT run" Telegram alert naming the missing secret. A silent skip would otherwise mean no backup for weeks without anyone noticing.

**Open a backup:**
```bash
openssl enc -d -aes-256-cbc -pbkdf2 -in bauet-backup.tar.gz.enc | tar -xz
```
It asks for the passphrase (typing it there keeps it out of your shell history).

Not inside: pictures (they stay on Cloudinary), password hashes, 2FA secrets, phone push tokens.

**Restore drill (test that a backup actually restores):**

1. **Identify the release** — open **Releases** and pick the `backup-...` you want to restore from (the 12 newest are kept).
2. **Download the encrypted archive** — `gh release download <tag> -n 'backup-*.tar.gz.enc'` (or click the asset in the browser).
3. **Decrypt** — `openssl enc -d -aes-256-cbc -pbkdf2 -in backup-*.tar.gz.enc -out backup.tar.gz` (it asks for the `BACKUP_PASSPHRASE`).
4. **Inspect the contents** — `tar -tzf backup.tar.gz` and confirm the expected tables (`admins`, `members`, `settings`) are present.
5. **Restore to a test database** — `PGPASSWORD=... psql "dbname=bauet_test" < backup.sql` (or `pg_restore` if the release stored a `pg_dump`-style dump).
6. **Compare row counts** — `SELECT count(*) FROM admins; SELECT count(*) FROM members; SELECT count(*) FROM settings;` and check they match the production snapshot.
7. **Clean up** — delete the temporary files and the throw-away test database.
