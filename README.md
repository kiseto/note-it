# Note It

Run `pnpm install` to install dependencies, then run `pnpm dev` to start the development server.

Open [localhost:3000](http://localhost:3000) to view the app.

`NOTES_STORAGE` defaults to `indexeddb`. The workspace stores notes in the current browser profile without database credentials or an account. To use the existing PostgreSQL workspace, set `NOTES_STORAGE=postgres` and supply a server-only `DATABASE_URL`. For PostgreSQL migrations, use a direct `DATABASE_URL_UNPOOLED` against an explicitly approved target.
