import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { RefreshOnReturn } from "@/components/RefreshOnReturn";
import { launchScreens } from "@/lib/launch-screens";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sarly Adre · Finance",
  description:
    "Consolidated accounts, commitments, reimbursements and benefit claims.",
  appleWebApp: {
    capable: true,
    title: "Finance",
    statusBarStyle: "black-translucent",
    startupImage: launchScreens,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#f4f5f6",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="app-body min-h-screen bg-canvas font-sans text-ink antialiased">
        <RefreshOnReturn />
        {children}
      </body>
    </html>
  );
}
