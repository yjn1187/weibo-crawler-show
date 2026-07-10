import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "浮光微博档案｜本地微博影像浏览器",
  description: "在浏览器中安全、优雅地浏览本地微博存档、图片与视频。",
  openGraph: {
    title: "浮光微博档案",
    description: "让散落在硬盘里的微博，重新发光。",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "浮光微博档案" }],
  },
  twitter: { card: "summary_large_image", images: ["/og.png"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
