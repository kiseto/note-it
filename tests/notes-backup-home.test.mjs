import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test, { after, before } from "node:test";

const { chromium } = await import(process.env.NOTES_TEST_PLAYWRIGHT ?? "playwright");
const indexeddb = new URL(process.env.NOTES_TEST_ORIGIN ?? "http://127.0.0.1:3000");
const postgres = process.env.NOTES_BACKUP_TEST_POSTGRES_ORIGIN;
assert.equal(indexeddb.hostname, "127.0.0.1");
if (postgres) assert.equal(new URL(postgres).hostname, "127.0.0.1");

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NOTES_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
});

const providerOrigins = [
  { provider: "IndexedDB", origin: indexeddb },
  { provider: "PostgreSQL", origin: postgres },
];
const viewports = [
  { name: "desktop", viewport: { width: 1280, height: 800 }, isMobile: false },
  { name: "mobile", viewport: { width: 360, height: 780 }, isMobile: true },
];

function backupFile(notes) {
  return { format: "note-it-backup", version: 4, notes };
}

async function selectFile(dialog, value) {
  await dialog.getByTestId("backup-file-input").setInputFiles({
    name: "note-it-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(value)),
  });
}

async function openBackupDialog(page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("menuitem", { name: "Backup & restore", exact: true }).click();
}

for (const { provider, origin } of providerOrigins) {
  for (const { name, viewport, isMobile } of viewports) {
    test(`${provider} ${name}: real workspace restore, export, conflict and reload`, { skip: !origin }, async () => {
      const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, acceptDownloads: true });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(8_000);
        const requests = [];
        page.on("request", (request) => {
          if (new URL(request.url()).pathname === "/api/notes/backup") requests.push(request);
        });
        await page.goto(new URL("/workspace", origin).href);
        const viewport = page.getByTestId("note-canvas-viewport");
        const navigation = page.getByRole("toolbar", { name: "Canvas zoom and navigation controls" });
        const camera = () => viewport.evaluate(({ dataset }) => [dataset.panX, dataset.panY, dataset.zoom]);
        let emptyCamera;
        if (provider === "IndexedDB") {
          await page.getByRole("button", { name: "Canvas", exact: true }).click();
          assert.equal(await navigation.count(), 0);
          assert.equal(await page.getByTestId("canvas-coords-indicator").count(), 0);
          emptyCamera = await camera();
          await page.getByRole("button", { name: "Restore backup", exact: true }).click();
        } else {
          // PostgreSQL browser contexts share a workspace, including earlier restores.
          await openBackupDialog(page);
        }
        const dialog = page.getByRole("dialog", { name: "Backup & restore" });
        await dialog.waitFor();
        assert.ok(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth));
        const note = {
          id: randomUUID(),
          title: `${provider} ${name} recovery`,
          content: "Portable note\nwith Unicode 🌿",
          color: "sage",
          status: "in_progress",
          priority: null,
          date: null,
          checklist: [],
          width: null,
          height: null,
          isMinimized: false,
          x: 1900,
          y: 1900,
          zIndex: isMobile ? 204 : 203,
          createdAt: "2024-02-29T23:11:04.023Z",
          updatedAt: "2024-03-01T00:01:02.345Z",
        };
        await selectFile(dialog, backupFile([note]));
        await dialog.getByText(/ready to add 1 note/i).waitFor();
        await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
        const choose = dialog.getByRole("button", { name: "Choose backup file" });
        await dialog.waitFor({ state: "visible" });
        await choose.waitFor();
        await page.waitForFunction((button) => document.activeElement === button, await choose.elementHandle());

        await selectFile(dialog, backupFile([note]));
        await dialog.getByRole("button", { name: "Confirm restore" }).click();
        await dialog.getByText("Backup restored", { exact: true }).waitFor();
        await dialog.getByText(/Restored 1 note to your workspace/).waitFor();
        await dialog.getByRole("button", { name: "Done", exact: true }).click();
        await dialog.waitFor({ state: "hidden" });
        const settings = page.getByRole("button", { name: "Settings", exact: true });
        await page.waitForFunction((button) => document.activeElement === button, await settings.elementHandle());
        const card = page.locator(`article[data-note-id="${note.id}"]`);
        await card.waitFor();
        if (provider === "IndexedDB") {
          await navigation.waitFor();
          await page.getByTestId("canvas-coords-indicator").waitFor();
          assert.deepEqual(await camera(), emptyCamera);
          await viewport.focus();
          await page.keyboard.press("+");
          assert.equal(await viewport.getAttribute("data-zoom"), "1.250");
        }

        await openBackupDialog(page);
        const downloading = page.waitForEvent("download");
        await dialog.getByRole("button", { name: "Download backup", exact: true }).click();
        const download = await downloading;
        const snapshot = JSON.parse(await readFile(await download.path(), "utf8"));
        assert.equal(snapshot.format, "note-it-backup");
        assert.equal(snapshot.version, 4);
        assert.deepEqual(snapshot.notes.find(({ id }) => id === note.id), note);

        await selectFile(dialog, backupFile([{ ...note, title: "Never overwrite the saved title" }]));
        await dialog.getByText("ID conflict", { exact: true }).waitFor();
        assert.equal(await dialog.getByRole("button", { name: "Confirm restore" }).count(), 0);
        await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
        await page.reload();
        await card.waitFor();
        assert.equal(await card.getByRole("textbox", { name: "Note title" }).inputValue(), note.title);
        if (provider === "IndexedDB") assert.equal(requests.length, 0);
        else assert.ok(requests.some((request) => new URL(request.url()).searchParams.get("mode") === "restore"));
      } finally {
        await context.close();
      }
    });
  }
}

test("a browser-blocked download is never reported as a completed save", async () => {
  const context = await browser.newContext({ acceptDownloads: false });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    await page.goto(new URL("/workspace", indexeddb).href);
    await openBackupDialog(page);
    const dialog = page.getByRole("dialog", { name: "Backup & restore" });
    const downloading = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download backup", exact: true }).click();
    const download = await downloading;
    assert.match(await download.failure(), /acceptDownloads/i);
    await dialog.getByText(/Download started for empty backup/i).waitFor();
    assert.equal(await dialog.getByText(/Downloaded empty backup/i).count(), 0);
  } finally {
    await context.close();
  }
});
