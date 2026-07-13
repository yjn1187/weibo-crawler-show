import { listUsers, readArchive } from "@/lib/server-archive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const source = new URL(request.url).searchParams.get("source");
    if (!source) return Response.json(await listUsers(), { headers: { "Cache-Control": "no-store" } });
    return Response.json({ source, posts: await readArchive(source) });
  } catch (error) {
    const message = error instanceof Error && error.message === "INVALID_USER" ? "未找到该微博用户" : error instanceof Error && error.message.startsWith("INVALID_CONFIG") ? `微博数据源配置格式不正确${error.message.includes(":") ? `（第 ${error.message.split(":")[1]} 行）` : ""}` : "无法读取微博数据目录";
    return Response.json({ error: message }, { status: 400 });
  }
}
