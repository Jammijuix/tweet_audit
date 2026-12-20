import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TweetAudit — AI Twitter/X Archive Sanitizer",
  description:
    "Audit, filter, and sanitize historical Twitter/X posts using Gemini structured outputs and customizable personal-brand personas.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased dark`}
    >
      <body
        className="min-h-full flex flex-col bg-[#070a0f] text-slate-100 font-sans selection:bg-emerald-500/30 selection:text-emerald-200"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
