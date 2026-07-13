import ArchiveClient, { type ThemeName } from "./archive-client";
import { listUsers, readArchive } from "@/lib/server-archive";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ source?: string; month?: string; theme?: string }> }) {
  let data: Awaited<ReturnType<typeof listUsers>> = { users: [], configured: true };
  let posts: Awaited<ReturnType<typeof readArchive>> = [];
  let selectedName = "";
  const params = await searchParams;
  const source = params.source || "";
  const selectedMonth = /^\d{4}-\d{2}$/.test(params.month || "") ? params.month! : "全部";
  const themeNames: ThemeName[] = ["paper", "mist", "night", "minimal", "skeuo", "liquid", "weibo", "bilibili"];
  const selectedTheme = themeNames.includes(params.theme as ThemeName) ? params.theme as ThemeName : undefined;
  try {
    data = await listUsers();
    const selected = data.users.find((user) => user.id === source);
    if (selected) {
      posts = await readArchive(source);
      selectedName = selected.name;
    }
  } catch {}
  return <ArchiveClient initialUsers={data.users} initialConfigured={data.configured} initialPosts={posts} initialName={selectedName} initialSourceId={selectedName ? source : ""} initialMonth={selectedMonth} initialTheme={selectedTheme} />;
}
