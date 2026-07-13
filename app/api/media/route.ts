import { open, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { resolveUserDir } from "@/lib/server-archive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const contentTypes: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".m4v": "video/x-m4v" };

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const source = url.searchParams.get("source") || "";
    const relative = url.searchParams.get("path") || "";
    const { userDir } = await resolveUserDir(source);
    const target = await realpath(path.resolve(userDir, relative));
    if (!target.startsWith(`${userDir}${path.sep}`)) throw new Error("INVALID_PATH");
    const info = await stat(target);
    const type = contentTypes[path.extname(target).toLowerCase()];
    if (!info.isFile() || !type) throw new Error("INVALID_PATH");
    const range = request.headers.get("range");
    let start = 0, end = info.size - 1, status = 200;
    if (range) {
      const match = range.match(/^bytes=(\d*)-(\d*)$/);
      if (!match) return new Response(null, { status: 416 });
      start = match[1] ? Number(match[1]) : 0;
      end = match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
      if (start > end) return new Response(null, { status: 416 });
      status = 206;
    }
    const handle = await open(target, "r");
    const stream = handle.createReadStream({ start, end });
    return new Response(stream as unknown as BodyInit, { status, headers: { "Content-Type": type, "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes", ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${info.size}` } : {}), "Cache-Control": "private, max-age=3600" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
