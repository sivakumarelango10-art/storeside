import type { Metadata, Viewport } from "next";
import { Suspense, type ReactNode } from "react";
import localFont from "next/font/local";
import { AuthProvider } from "@/components/providers/auth-provider";
import { StorefrontProvider } from "@/components/providers/storefront-provider";
import { AnnouncementBar } from "@/components/layout/announcement-bar";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { getSiteMetadataBase } from "@/lib/seo";
import "./globals.css";

// Locally bundled SIL Open Font License (OFL-1.1) variable fonts — see ./fonts/LICENSE-*.txt.
const plusJakartaSans = localFont({
  src: [
    {
      path: "./fonts/plus-jakarta-sans-latin-wght-normal.woff2",
      weight: "200 800",
      style: "normal",
    },
    {
      path: "./fonts/plus-jakarta-sans-latin-wght-italic.woff2",
      weight: "200 800",
      style: "italic",
    },
  ],
  variable: "--font-jakarta",
  display: "swap",
});

const fraunces = localFont({
  src: [
    {
      path: "./fonts/fraunces-latin-wght-normal.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "./fonts/fraunces-latin-wght-italic.woff2",
      weight: "100 900",
      style: "italic",
    },
  ],
  variable: "--font-fraunces",
  display: "swap",
});

const geistMono = localFont({
  src: [
    {
      path: "./fonts/geist-mono-latin-wght-normal.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "./fonts/geist-mono-latin-wght-italic.woff2",
      weight: "100 900",
      style: "italic",
    },
  ],
  variable: "--font-geist-mono",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: getSiteMetadataBase(),
  title: {
    default: "StoreSide — Thoughtfully Made Goods from Independent Stores",
    template: "%s | StoreSide",
  },
  description:
    "Discover independent makers, small-batch home goods, botanical skincare, and plastic-free essentials gathered on StoreSide — a modern multi-tenant commerce platform built for conscious storefronts.",
  applicationName: "StoreSide",
  keywords: [
    "StoreSide",
    "independent stores",
    "eco-friendly ecommerce",
    "sustainable marketplace",
    "small batch makers",
    "multi-tenant storefront",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "StoreSide",
    title: "StoreSide — Thoughtfully Made Goods from Independent Stores",
    description:
      "Shop verified independent storefronts with plastic-free fulfillment and transparent materials, or open your own StoreSide storefront.",
  },
  twitter: {
    card: "summary_large_image",
    title: "StoreSide — Independent Stores, Thoughtfully Gathered",
    description:
      "Discover curated small-batch goods from independent makers and eco-conscious storefronts.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${fraunces.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-ink selection:bg-surface-sage">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-pine focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none"
        >
          Skip to main content
        </a>
        <AuthProvider>
          <StorefrontProvider>
            <div className="flex min-h-screen flex-col">
              <AnnouncementBar />
              <Suspense
                fallback={
                  <header
                    className="sticky top-0 z-40 h-16 border-b border-linen bg-white/95 backdrop-blur"
                    aria-hidden="true"
                  />
                }
              >
                <SiteHeader />
              </Suspense>
              <div className="flex flex-1 flex-col">{children}</div>
              <SiteFooter />
            </div>
          </StorefrontProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
