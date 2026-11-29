# Note It!

Note It! saves sticky notes in the current browser profile and website origin by default. PostgreSQL is available for explicitly configured installations.

## Local setup

Use pnpm `12.15.0`, pinned in `package.json`. The verification suite used Node.js `26.12.0`.

```sh
pnpm install --frozen-lockfile
pnpm dev --hostname 127.0.0.1
```

Open [Note It! locally](http://127.0.0.1:3000). IndexedDB needs no environment variables, account, or database service. An open workspace can save while offline. Opening or reloading the app offline depends on the browser and network.

To run the production build locally, use `pnpm build` and then `pnpm start --hostname 127.0.0.1`. The build fetches Geist from Google Fonts.

## Optional PostgreSQL

Set `NOTES_STORAGE=postgres` and provide a server-only `DATABASE_URL` when starting the app. Initialize an approved database with `pnpm exec drizzle-kit migrate` using a separate direct `DATABASE_URL_UNPOOLED`. Follow the [deployment guide](docs/deployment.md) for credentials, permissions, and access checks. Each provider has its own dataset. Export and restore to transfer notes between them.

## Backup and restore

Use **Backup & restore** to download or preview a JSON backup of saved notes. Restore adds records in one transaction and stops if any record conflicts. Backups contain plain note text. The app limit is 16 MiB. A PostgreSQL host can impose a smaller transport limit. [Backup contract](docs/api-contracts.md)
