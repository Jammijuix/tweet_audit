import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SKIP_HOME_SCRIPT } from "@/lib/member";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  preload: false, // the home page does not use it
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  preload: false,
});

export const metadata: Metadata = {
  title: "TweetAudit: people change, old tweets don’t",
  description:
    "TweetAudit reads your X archive, finds the old tweets that could hurt you and tells you why. Your tweets are never saved on our server.",
};

// Apply saved/system theme before first paint to prevent flash
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('tweetaudit_theme')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT + SKIP_HOME_SCRIPT }} />
      </head>
      <body
        className="min-h-full flex flex-col bg-[var(--surface-page)] text-[var(--text-primary)] font-sans selection:bg-[var(--accent-fill)]/20"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
