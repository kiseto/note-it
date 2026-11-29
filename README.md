# Note It

Run `pnpm install` to install dependencies, then run `pnpm dev` to start the development server.

Open [localhost:3000](http://localhost:3000) to view the app.

`NOTES_STORAGE` defaults to `indexeddb`. The workspace stores notes in the current browser profile without database credentials or an account. To use the existing PostgreSQL workspace, set `NOTES_STORAGE=postgres` and supply a server-only `DATABASE_URL`. For PostgreSQL migrations, use a direct `DATABASE_URL_UNPOOLED` against an explicitly approved target.

Open **Backup & restore** in the workspace toolbar to download a JSON copy of saved notes or preview an import. Backups work with either provider. A restore adds notes only when all records can be applied without changing saved notes. IndexedDB data belongs to the current browser profile and site origin. Keep exported files somewhere you can access if that browser data is cleared.
