import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function LivePhotoPage({ searchParams }: { searchParams: Promise<{ media?: string; poster?: string }> }) {
  const { media = "", poster = "" } = await searchParams;
  const validMedia = media.startsWith("/api/media?") ? media : "";
  const validPoster = poster.startsWith("/api/media?") ? poster : undefined;

  if (!validMedia) return <main className="live-page"><section className="live-error"><h1>无法播放 Live Photo</h1><p>视频地址无效或已经失效。</p><Link href="/">返回微博档案</Link></section></main>;

  return <main className="live-page"><header><b>LIVE</b><span>Live Photo · 有声播放</span><Link href="/" aria-label="关闭播放器">×</Link></header><div className="live-stage"><video src={validMedia} poster={validPoster} autoPlay playsInline controls preload="auto" /></div><p>如果浏览器阻止自动播放，请点击画面中央的播放按钮。</p></main>;
}
