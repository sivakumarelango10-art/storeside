import type { Metadata, Viewport } from "next";
import { Suspense, type ReactNode } from "react";
import { Fraunces, Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { AuthProvider } from "@/components/providers/auth-provider";
import { StorefrontProvider } from "@/components/providers/storefront-provider";
import { AnnouncementBar } from "@/components/layout/announcement-bar";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { getSiteMetadataBase } from "@/lib/seo";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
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
