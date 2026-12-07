"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Heart,
  LogIn,
  LogOut,
  Menu,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { PackageCheck } from "lucide-react";
import { NAV_LINKS } from "@/data/homepage";
import { formatCurrencyFromCents } from "@/lib/format";
import { StoreSideLogo } from "@/components/brand/storeside-logo";
import { useAuth } from "@/components/providers/auth-provider";
import {
  getCartItemKey,
  useStorefront,
} from "@/components/providers/storefront-provider";
import { Button } from "@/components/ui/button";

/** Sticky responsive site header with navigation drawer, wishlist link, and cart drawer. */
export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();

  const {
    isAuthenticated,
    isLoading: isAuthLoading,
    profile,
    signOut,
  } = useAuth();

  const {
    bagItems,
    totalBagCount,
    bagSubtotalCents,
    bagCurrency,
    updateBagQuantity,
    removeFromBag,
    clearBag,
    isBagOpen,
    setIsBagOpen,
    wishlistCount,
  } = useStorefront();

  const isSuperAdmin = profile?.platformRole === "super_admin";

  const canAccessStoresNav = Boolean(
    profile && profile.memberships.length > 0
  );

  const canAccessCatalogDashboard = Boolean(
    profile &&
      profile.memberships.some(
        (m) =>
          m.permissions.includes("*") ||
          m.permissions.includes("catalog:read") ||
          m.permissions.includes("catalog:write")
      )
  );

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await signOut();
    if (
      pathname.startsWith("/account") ||
      pathname.startsWith("/checkout") ||
      pathname.startsWith("/dashboard") ||
      pathname.startsWith("/admin")
    ) {
      router.replace("/login");
    }
  };

  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        setIsBagOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setIsBagOpen]);

  const handleSearchAction = () => {
    setMobileMenuOpen(false);
    if (pathname === "/") {
      const input = document.getElementById("storeside-search-input");
      if (input instanceof HTMLInputElement) {
        input.scrollIntoView({ behavior: "smooth", block: "center" });
        input.focus({ preventScroll: true });
        return;
      }
    }
    router.push("/products");
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-linen bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-3 sm:h-18 sm:gap-4 sm:px-6 lg:px-8">
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation-drawer"
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-linen bg-surface text-ink transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine xl:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <StoreSideLogo showTagline hideTaglineOnMobile />
          </div>

          <nav
            aria-label="Primary navigation"
            className="hidden min-w-0 flex-1 items-center justify-center gap-4 xl:flex xl:gap-6"
          >
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="whitespace-nowrap text-sm font-medium text-ink-secondary transition-colors hover:text-pine focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-4"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={handleSearchAction}
              aria-label="Search catalog"
              className="inline-flex h-10 w-9 items-center justify-center rounded-full border border-linen bg-surface text-ink-secondary transition-colors hover:border-[#cfc7b8] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine sm:w-auto sm:gap-2 sm:px-3.5 cursor-pointer"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span className="hidden text-xs font-semibold sm:inline">
                Search
              </span>
            </button>

            <Link
              href="/wishlist"
              aria-label={`Saved wishlist (${wishlistCount} items)`}
              className="relative inline-flex h-10 items-center gap-1.5 rounded-full border border-linen bg-white px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine sm:px-3"
            >
              <Heart
                className={
                  wishlistCount > 0
                    ? "h-4 w-4 fill-pine text-pine"
                    : "h-4 w-4 text-ink-secondary"
                }
                aria-hidden="true"
              />
              <span className="hidden md:inline">Wishlist</span>
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-surface-sage px-1.5 py-0.5 font-mono text-[11px] leading-none text-pine">
                {wishlistCount}
              </span>
            </Link>

            {isAuthLoading ? (
              <span
                aria-hidden="true"
                className="hidden h-10 w-24 animate-pulse rounded-full bg-surface-muted md:inline-block"
              />
            ) : isAuthenticated ? (
              <>
                {isSuperAdmin ? (
                  <Link
                    href="/admin"
                    className="hidden h-10 items-center gap-1.5 rounded-full border border-[#c8dacd] bg-pine px-3.5 text-xs font-semibold text-white transition-colors hover:bg-pine-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine lg:inline-flex"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>Platform Admin</span>
                  </Link>
                ) : null}
                {canAccessCatalogDashboard ? (
                  <Link
                    href="/dashboard"
                    className="hidden h-10 items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-3 text-xs font-semibold text-pine transition-colors hover:bg-[#dce8df] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine lg:inline-flex"
                  >
                    <Store className="h-4 w-4" aria-hidden="true" />
                    <span>Seller Studio</span>
                  </Link>
                ) : canAccessStoresNav ? (
                  <Link
                    href="/account#stores"
                    className="hidden h-10 items-center gap-1.5 rounded-full border border-linen bg-white px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine lg:inline-flex"
                  >
                    <Store className="h-4 w-4 text-pine" aria-hidden="true" />
                    <span>Stores</span>
                  </Link>
                ) : null}
                <Link
                  href="/account/orders"
                  className="hidden h-10 items-center gap-1.5 rounded-full border border-linen bg-white px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine md:inline-flex"
                >
                  <PackageCheck className="h-4 w-4 text-pine" aria-hidden="true" />
                  <span>Orders</span>
                </Link>
                <Link
                  href="/account"
                  className="hidden h-10 items-center gap-1.5 rounded-full border border-linen bg-white px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine md:inline-flex"
                >
                  <User className="h-4 w-4 text-pine" aria-hidden="true" />
                  <span>My account</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Logout"
                  className="hidden h-10 items-center gap-1.5 rounded-full border border-linen bg-surface px-3 text-xs font-semibold text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine md:inline-flex cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Logout</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden h-10 items-center gap-1.5 rounded-full border border-linen bg-white px-3.5 text-xs font-semibold text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine md:inline-flex"
                >
                  <LogIn className="h-3.5 w-3.5 text-pine" aria-hidden="true" />
                  <span>Sign in</span>
                </Link>
                <Link
                  href="/register"
                  className="hidden h-10 items-center gap-1.5 rounded-full border border-[#cfe0d4] bg-surface-sage px-3.5 text-xs font-semibold text-pine transition-colors hover:bg-[#dce8df] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine lg:inline-flex"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Create account</span>
                </Link>
              </>
            )}

            <button
              type="button"
              onClick={() => setIsBagOpen(true)}
              aria-label={`Open shopping bag (${totalBagCount} items)`}
              className="relative inline-flex h-10 items-center gap-1.5 rounded-full bg-pine px-2.5 text-xs font-semibold text-white transition-colors hover:bg-pine-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 sm:gap-2 sm:px-4 cursor-pointer"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Cart</span>
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-white/20 px-1.5 py-0.5 font-mono text-[11px] leading-none text-white">
                {totalBagCount}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen ? (
        <div
          id="mobile-navigation-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          className="fixed inset-0 z-50 flex xl:hidden"
        >
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-[#1a241e]/35 backdrop-blur-xs"
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full w-full max-w-xs flex-col justify-between bg-white p-6 shadow-2xl">
            <div>
              <div className="flex items-center justify-between border-b border-linen pb-4">
                <StoreSideLogo />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-linen text-ink-secondary hover:bg-surface cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <nav
                aria-label="Mobile menu links"
                className="mt-6 flex flex-col gap-1"
              >
                {NAV_LINKS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-xl px-3.5 py-3 text-base font-medium text-ink transition-colors hover:bg-surface hover:text-pine"
                  >
                    {item.label}
                  </Link>
                ))}
                <Link
                  href="/wishlist"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between rounded-xl px-3.5 py-3 text-base font-medium text-ink transition-colors hover:bg-surface hover:text-pine"
                >
                  <span>Saved Wishlist</span>
                  <span className="rounded-full bg-surface-sage px-2.5 py-0.5 font-mono text-xs text-pine">
                    {wishlistCount}
                  </span>
                </Link>
                <Link
                  href="/cart"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between rounded-xl px-3.5 py-3 text-base font-medium text-ink transition-colors hover:bg-surface hover:text-pine"
                >
                  <span>Shopping Cart</span>
                  <span className="rounded-full bg-surface-sage px-2.5 py-0.5 font-mono text-xs text-pine">
                    {totalBagCount}
                  </span>
                </Link>
              </nav>
            </div>

            <div className="space-y-2.5 border-t border-linen pt-5">
              {isAuthenticated ? (
                <>
                  {isSuperAdmin ? (
                    <Link
                      href="/admin"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-pine px-5 py-2.5 text-sm font-semibold text-white hover:bg-pine-hover"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      Platform Admin
                    </Link>
                  ) : null}
                  {canAccessCatalogDashboard ? (
                    <Link
                      href="/dashboard"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex w-full items-center justify-center gap-2 rounded-full border border-[#cfe0d4] bg-surface-sage px-5 py-2.5 text-sm font-semibold text-pine hover:bg-[#dce8df]"
                    >
                      <Store className="h-4 w-4" aria-hidden="true" />
                      Seller Studio
                    </Link>
                  ) : canAccessStoresNav ? (
                    <Link
                      href="/account#stores"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex w-full items-center justify-center gap-2 rounded-full border border-linen bg-white px-5 py-2.5 text-sm font-semibold text-ink hover:bg-surface"
                    >
                      <Store className="h-4 w-4 text-pine" aria-hidden="true" />
                      My Stores
                    </Link>
                  ) : null}
                  <Link
                    href="/account/orders"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex w-full items-center justify-center gap-2 rounded-full border border-linen bg-white px-5 py-2.5 text-sm font-semibold text-ink hover:bg-surface"
                  >
                    <PackageCheck className="h-4 w-4 text-pine" aria-hidden="true" />
                    My Orders
                  </Link>
                  <Link
                    href="/account"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex w-full items-center justify-center gap-2 rounded-full border border-[#cfe0d4] bg-surface-sage px-5 py-2.5 text-sm font-semibold text-pine hover:bg-[#dce8df]"
                  >
                    <User className="h-4 w-4" aria-hidden="true" />
                    My account
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center justify-center gap-2 rounded-full border border-linen bg-surface px-5 py-2.5 text-sm font-semibold text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Logout
                  </button>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center justify-center rounded-full border border-linen bg-white px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center justify-center rounded-full border border-[#cfe0d4] bg-surface-sage px-4 py-2.5 text-xs font-semibold text-pine hover:bg-[#dce8df]"
                  >
                    Create account
                  </Link>
                </div>
              )}
              <Link
                href="/products"
                onClick={() => setMobileMenuOpen(false)}
                className="flex w-full items-center justify-center rounded-full bg-pine px-5 py-3 text-sm font-semibold text-white hover:bg-pine-hover"
              >
                Browse All Goods
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      {/* Slide-over Cart Drawer */}
      {isBagOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Shopping cart drawer"
          className="fixed inset-0 z-50 flex justify-end"
        >
          <div
            onClick={() => setIsBagOpen(false)}
            className="fixed inset-0 bg-[#1a241e]/35 backdrop-blur-xs"
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-linen px-6 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-ink">
                  Your Shopping Cart
                </h2>
                <p className="text-xs text-ink-muted">
                  {totalBagCount} {totalBagCount === 1 ? "item" : "items"} saved
                  for this session
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBagOpen(false)}
                aria-label="Close shopping cart drawer"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-linen text-ink-secondary hover:bg-surface cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {bagItems.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-linen bg-surface/70 px-6 py-12 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-sage text-pine">
                    <ShoppingBag className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <p className="mt-4 font-display text-base font-semibold text-ink">
                    Your cart is empty
                  </p>
                  <p className="mt-1.5 max-w-xs text-sm text-ink-secondary">
                    Explore independent maker goods and add items to build your
                    plastic-free order.
                  </p>
                  <Link
                    href="/products"
                    onClick={() => setIsBagOpen(false)}
                    className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-surface-sage px-5 text-xs font-semibold text-pine transition-colors hover:bg-[#dce8df]"
                  >
                    Explore All Products
                  </Link>
                </div>
              ) : (
                <ul className="space-y-4">
                  {bagItems.map(({ product, quantity }) => {
                    const itemKey = getCartItemKey(product);
                    const itemCurrency = product.currency ?? bagCurrency;
                    return (
                    <li
                      key={itemKey}
                      className="flex items-start gap-4 rounded-2xl border border-linen bg-surface/50 p-3.5"
                    >
                      <Link
                        href={`/products/${product.slug}${product.storeSlug ? `?store=${encodeURIComponent(product.storeSlug)}` : ""}`}
                        onClick={() => setIsBagOpen(false)}
                        className="relative h-18 w-18 shrink-0 overflow-hidden rounded-xl bg-surface-muted"
                      >
                        <Image
                          src={product.imageSrc}
                          alt={product.imageAlt}
                          fill
                          sizes="72px"
                          className="object-cover"
                        />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/products/${product.slug}${product.storeSlug ? `?store=${encodeURIComponent(product.storeSlug)}` : ""}`}
                          onClick={() => setIsBagOpen(false)}
                          className="block truncate text-sm font-semibold text-ink hover:text-pine"
                        >
                          {product.name}
                        </Link>
                        <p className="text-xs text-ink-muted">
                          {product.variantTitle ? `${product.variantTitle} · ` : ""}
                          by {product.storeName}
                        </p>
                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-full border border-linen bg-white">
                            <button
                              type="button"
                              onClick={() =>
                                updateBagQuantity(itemKey, quantity - 1)
                              }
                              aria-label={`Decrease quantity of ${product.name}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-l-full text-ink-secondary hover:bg-surface cursor-pointer"
                            >
                              <Minus className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <span className="min-w-6 text-center font-mono text-xs font-semibold text-ink">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateBagQuantity(itemKey, quantity + 1)
                              }
                              disabled={quantity >= product.stockCount}
                              aria-label={`Increase quantity of ${product.name}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-r-full text-ink-secondary hover:bg-surface disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                          <span className="font-mono text-sm font-semibold text-pine">
                            {formatCurrencyFromCents(
                              product.priceCents * quantity,
                              itemCurrency
                            )}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFromBag(itemKey)}
                        aria-label={`Remove ${product.name} from cart`}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {bagItems.length > 0 ? (
              <div className="border-t border-linen bg-surface/60 px-6 py-5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink-secondary">Subtotal</span>
                  <span className="font-mono text-base font-semibold text-ink">
                    {formatCurrencyFromCents(bagSubtotalCents, bagCurrency)}
                  </span>
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-muted">
                  <Sparkles
                    className="h-3.5 w-3.5 text-pine"
                    aria-hidden="true"
                  />
                  Plastic-free shipping calculated in cart summary.
                </p>
                <div className="mt-4 flex gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => clearBag()}
                    className="flex-1"
                  >
                    Clear
                  </Button>
                  <Link
                    href="/cart"
                    onClick={() => setIsBagOpen(false)}
                    className="inline-flex h-9 flex-1 items-center justify-center rounded-full border border-linen bg-white px-4 text-xs font-semibold text-ink transition-colors hover:bg-surface"
                  >
                    Cart
                  </Link>
                  <Link
                    href="/checkout"
                    onClick={() => setIsBagOpen(false)}
                    className="inline-flex h-9 flex-1 items-center justify-center rounded-full bg-pine px-4 text-xs font-semibold text-white transition-colors hover:bg-pine-hover"
                  >
                    Checkout
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
