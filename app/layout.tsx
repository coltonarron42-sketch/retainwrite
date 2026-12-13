import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, JetBrains_Mono, Literata, Tinos } from "next/font/google";
import { SITE_URL } from "@/lib/config";
import "./globals.css";

const display = Literata({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["400", "500", "600", "700"],
});

// UI and body: Atkinson Hyperlegible Next. JetBrains Mono stays for code.
const dsSans = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-ds-sans",
  weight: ["400", "600", "700"],
});

const dsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-ds-mono",
  weight: ["400"],
});

const sans = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700"],
});

const paper = Tinos({
  subsets: ["latin"],
  variable: "--font-paper",
  weight: ["400", "700"],
});

// The on-screen keyboard resizes the page (Android), so a chat composer docked
// at the bottom stays visible above it. iOS ignores this; the dock lifts itself.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  title: {
    default: "RetainWrite",
    template: "%s · RetainWrite",
  },
  description:
    "A writing coach that meets you where you are. Haven't opened the book, or already have your idea? We got you. You finish a paper you actually understand.",
  metadataBase: new URL(SITE_URL),
  icons: {
    icon: [
      { url: "/brand/RetainWrite-favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/brand/RetainWrite-favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/RetainWrite-favicon-64.png", sizes: "64x64", type: "image/png" },
      { url: "/brand/RetainWrite-favicon.svg", type: "image/svg+xml" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${sans.variable} ${dsSans.variable} ${dsMono.variable} ${paper.variable} antialiased`}>
        {children}
      </body>
    </html>
  );
}
