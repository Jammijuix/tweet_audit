import type { Metadata } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import { SKIP_HOME_SCRIPT, THEME_SCRIPT } from "@/lib/beforePaint";
import "./globals.css";

const title = Bricolage_Grotesque({ variable: "--font-title", subsets: ["latin"], weight: "800" });
const text = Figtree({ variable: "--font-text", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "TweetAudit: people change, old tweets don’t",
  description:
    "TweetAudit reads your X archive, finds the old tweets that could hurt you and tells you why. Your tweets are never saved on our server.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${title.variable} ${text.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT + SKIP_HOME_SCRIPT }} />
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
