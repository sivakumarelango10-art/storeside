import type { Metadata } from "next";
import { StoresDirectoryClient } from "@/components/stores/stores-directory-client";

export const metadata: Metadata = {
  title: "Independent Stores",
  description:
    "Discover independent makers, ceramicists, textile weavers, and eco-conscious storefronts on StoreSide.",
};

/** Public seller directory route (/stores). */
export default function StoresDirectoryPage() {
  return (
    <main id="main-content" className="flex-1 bg-white">
      <StoresDirectoryClient />
    </main>
  );
}
