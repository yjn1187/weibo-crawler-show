import "server-only";

import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

export type ServerMedia = { url: string; name: string; type: "image" | "video"; liveUrl?: string; liveName?: string };
export type ServerPost = { id: string; date: string; time: string; text: string; media: ServerMedia[] };
export type UserSource = { id: string; name: string; group: string };
type LibraryConfig = { id: string; name: string; path: string };
type UserConfig = { id: string; name: string; path: string; group: string };
type SourcesConfig = { libraries?: LibraryConfig[]; users?: UserConfig[] };
type ResolvedSource = UserSource & { userDir: string };

const imageExt = /\.(jpe?g|png|gif|webp|avif)$/i;
const videoExt = /\.(mp4|mov|webm|m4v)$/i;
const archiveMonth = /^\d{4}-\d{2}$/;
let sourceCache: { expires: number; value: Promise<ResolvedSource[]> } | null = null;

function automaticId(kind: "library" | "user", value: string) {
  return `${kind}-${createHash("sha256").update(path.resolve(value)).digest("hex").slice(0, 12)}`;
}

function parseConfig(content: string): SourcesConfig {
  const config: SourcesConfig = { libraries: [], users: [] };
  content.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) return;
    const parts = line.split("|").map((part) => part.trim());
    if (parts.length !== 3 || !parts[1] || !parts[2]) throw new Error(`INVALID_CONFIG:${index + 1}`);
    if (parts[0] === "库" || parts[0].toLowerCase() === "library") config.libraries!.push({ id: automaticId("library", parts[2]), name: parts[1], path: parts[2] });
    else if (parts[0] === "用户" || parts[0].toLowerCase() === "user") config.users!.push({ id: automaticId("user", parts[2]), name: parts[1], group: "独立用户", path: parts[2] });
    else throw new Error(`INVALID_CONFIG:${index + 1}`);
  });
  return config;
}

async function loadConfig(): Promise<{ config: SourcesConfig; configured: boolean }> {
  const configPath = path.resolve(/* turbopackIgnore: true */ process.env.WEIBO_SOURCES_CONFIG?.trim() || "weibo-sources.txt");
  let config: SourcesConfig = {};
  let hasFile = false;
  try {
    config = parseConfig(await readFile(configPath, "utf8"));
    hasFile = true;
  } catch (error) {
    const code = error instanceof Error && "code" in error ? (error as NodeJS.ErrnoException).code : undefined;
    if (code !== "ENOENT") throw new Error("INVALID_CONFIG");
  }
  const legacy = process.env.WEIBO_LIBRARY_DIR?.trim();
  if (legacy && !(config.libraries || []).some((library) => path.resolve(library.path) === path.resolve(legacy))) config.libraries = [{ id: automaticId("library", legacy), name: "微博库", path: legacy }, ...(config.libraries || [])];
  return { config, configured: hasFile || Boolean(legacy) };
}

function validateEntry(entry: LibraryConfig | UserConfig) {
  if (!entry || typeof entry.path !== "string" || !entry.path.trim()) throw new Error("INVALID_CONFIG");
}

async function hasArchiveMonths(dir: string) {
  const children = await readdir(dir, { withFileTypes: true });
  return children.some((child) => child.isDirectory() && archiveMonth.test(child.name));
}

async function scanConfiguredSources(): Promise<ResolvedSource[]> {
  const { config } = await loadConfig();
  const sources: ResolvedSource[] = [];
  for (const library of config.libraries || []) {
    try {
      validateEntry(library);
      const libraryDir = await realpath(path.resolve(library.path));
      const entries = await readdir(libraryDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
        const userDir = path.join(libraryDir, entry.name);
        if (await hasArchiveMonths(userDir).catch(() => false)) sources.push({ id: `${library.id}:${entry.name}`, name: entry.name, group: library.name || library.id, userDir });
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("INVALID_CONFIG")) throw error;
    }
  }
  for (const user of config.users || []) {
    try {
      validateEntry(user);
      const userDir = await realpath(path.resolve(user.path));
      if (!(await stat(userDir)).isDirectory()) continue;
      sources.push({ id: `user:${user.id}`, name: user.name || path.basename(userDir), group: user.group || "独立用户", userDir });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("INVALID_CONFIG")) throw error;
    }
  }
  const ids = new Set<string>();
  for (const source of sources) {
    if (ids.has(source.id)) throw new Error("INVALID_CONFIG");
    ids.add(source.id);
  }
  return sources.sort((a, b) => a.group.localeCompare(b.group, "zh-CN") || a.name.localeCompare(b.name, "zh-CN"));
}

async function configuredSources() {
  const now = Date.now();
  if (sourceCache && sourceCache.expires > now) return sourceCache.value;
  const value = scanConfiguredSources();
  sourceCache = { expires: now + 5_000, value };
  value.catch(() => { if (sourceCache?.value === value) sourceCache = null; });
  return value;
}

export async function listUsers() {
  const { configured } = await loadConfig();
  const users = await configuredSources();
  return { users: users.map(({ id, name, group }) => ({ id, name, group })), configured };
}

export async function resolveUserDir(sourceId: string) {
  if (!sourceId || sourceId.includes("\0")) throw new Error("INVALID_USER");
  const source = (await configuredSources()).find((item) => item.id === sourceId);
  if (!source) throw new Error("INVALID_USER");
  return source;
}

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return (await Promise.all(entries.map(async (entry) => entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]))).flat();
}

function mediaUrl(sourceId: string, userDir: string, file: string) {
  const relative = path.relative(userDir, file).split(path.sep).map(encodeURIComponent).join("/");
  return `/api/media?source=${encodeURIComponent(sourceId)}&path=${relative}`;
}

export async function readArchive(sourceId: string) {
  const { userDir } = await resolveUserDir(sourceId);
  const files = await walk(userDir);
  const fileSet = new Set(files);
  const markdown = files.filter((file) => /\d{4}-\d{2}-\d{2}\.md$/i.test(path.basename(file)));
  const posts: ServerPost[] = [];
  await Promise.all(markdown.map(async (file) => {
    const date = path.basename(file).replace(/\.md$/i, "");
    const content = await readFile(file, "utf8");
    for (const block of content.split(/\n---\s*(?:\n|$)/)) {
      const time = block.match(/^###\s+(\d{2}:\d{2}:\d{2})/m)?.[1];
      if (!time) continue;
      const id = block.match(/<!--\s*weibo_id:\s*([^\s]+)\s*-->/)?.[1] || `${date}-${time}`;
      const refs = [...block.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => decodeURIComponent(match[1]));
      let text = block.replace(/^###.*$/m, "").replace(/^##\s+\d{4}-\d{2}-\d{2}\s+\[[^\]]+\]\s+微博存档\s*$/gm, "").replace(/<!--.*?-->/gs, "").replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/\[Live Photo[^\]]*\]\([^)]+\)/gi, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/^#{1,6}\s+/gm, "").trim();
      const postVideos = files.filter((candidate) => videoExt.test(candidate) && path.basename(candidate).includes(id));
      if (postVideos.length) text = text.split("\n").filter((line) => !["网页链接", "视频", "转发视频"].includes(line.replace(/^\s*>\s?/, "").trim())).map((line) => line.replace(/[\w\u3400-\u9fff]+的(?:微博|优酷)视频\s*$/, "").trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
      const media: ServerMedia[] = [], used = new Set<string>();
      const mediaIndex = (filename: string) => path.basename(filename).match(/_(\d+)\.[^.]+$/)?.[1] || "1";
      for (const ref of refs) {
        const candidate = path.resolve(path.dirname(file), ref.replace(/^\.\//, ""));
        if (!fileSet.has(candidate) || (!imageExt.test(candidate) && !videoExt.test(candidate))) continue;
        const live = imageExt.test(candidate) ? postVideos.find((video) => mediaIndex(video) === mediaIndex(candidate)) : undefined;
        if (live) used.add(live);
        media.push({ url: mediaUrl(sourceId, userDir, candidate), name: path.basename(candidate), type: videoExt.test(candidate) ? "video" : "image", liveUrl: live ? mediaUrl(sourceId, userDir, live) : undefined, liveName: live ? path.basename(live) : undefined });
      }
      for (const video of postVideos.filter((candidate) => !used.has(candidate))) media.push({ url: mediaUrl(sourceId, userDir, video), name: path.basename(video), type: "video" });
      posts.push({ id, date, time, text, media });
    }
  }));
  return posts.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
}
