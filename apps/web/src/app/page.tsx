import { AnnouncementBar } from "@/components/layout/announcement-bar";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { StorefrontPreviewProvider } from "@/components/home/storefront-preview-provider";
import { SearchInterface } from "@/components/home/search-interface";
import { HeroSection } from "@/components/home/hero-section";
import { CategoriesSection } from "@/components/home/categories-section";
import { FeaturedProducts } from "@/components/home/featured-products";
import { TrendingCollections } from "@/components/home/trending-collections";
import { SellerDiscovery } from "@/components/home/seller-discovery";
import { EcoPromotion } from "@/components/home/eco-promotion";
import { NewsletterSection } from "@/components/home/newsletter-section";

/** StoreSide Phase 1 customer-facing homepage (Server Component composition). */
export default function HomePage() {
  return (
    <StorefrontPreviewProvider>
      <div className="flex min-h-screen flex-col">
        <AnnouncementBar />
        <SiteHeader />

        <main id="main-content" className="flex-1">
          <SearchInterface />
          <HeroSection />
          <CategoriesSection />
          <FeaturedProducts />
          <TrendingCollections />
          <SellerDiscovery />
          <EcoPromotion />
          <NewsletterSection />
        </main>

        <SiteFooter />
      </div>
    </StorefrontPreviewProvider>
  );
}
