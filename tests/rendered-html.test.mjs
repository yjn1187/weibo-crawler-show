import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("server library is configurable and exposed through safe APIs", async () => {
  const [archive, libraryRoute, mediaRoute, packageJson] = await Promise.all([
    readFile(new URL("lib/server-archive.ts", root), "utf8"),
    readFile(new URL("app/api/library/route.ts", root), "utf8"),
    readFile(new URL("app/api/media/route.ts", root), "utf8"),
    readFile(new URL("package.json", root), "utf8"),
  ]);

  assert.match(archive, /WEIBO_SOURCES_CONFIG/);
  assert.match(archive, /WEIBO_LIBRARY_DIR/);
  assert.match(archive, /parseConfig/);
  assert.match(archive, /parts\[0\] === "库"/);
  assert.match(archive, /configuredSources/);
  assert.match(libraryRoute, /readArchive\(source\)/);
  assert.match(mediaRoute, /target\.startsWith/);
  assert.match(mediaRoute, /Content-Range/);
  assert.match(packageJson, /"dev": "next dev --hostname 0\.0\.0\.0 --port 3002"/);
});

test("UI prefers server users and keeps local folder access tucked away", async () => {
  const [page, client, css, readme] = await Promise.all([
    readFile(new URL("app/page.tsx", root), "utf8"),
    readFile(new URL("app/archive-client.tsx", root), "utf8"),
    readFile(new URL("app/globals.css", root), "utf8"),
    readFile(new URL("README.md", root), "utf8"),
  ]);

  assert.match(page, /await listUsers\(\)/);
  assert.match(client, /fetch\("\/api\/library"\)/);
  assert.match(client, /className="library-picker"/);
  assert.match(client, /<details className="local-folder-menu">/);
  assert.match(css, /\.local-folder-menu/);
  assert.match(readme, /\.env\.local/);
});
