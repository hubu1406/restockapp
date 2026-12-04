import { unstable_cache, revalidateTag } from "next/cache";
import { DEFAULT_SHOP_DOMAIN, getOrCreateShop, prisma } from "./prisma";

export const CACHE_TAGS = {
  PENDING_VARIANTS: "pending-variants",
  SHOP_WIDGET_CONFIG: "shop-widget-config",
} as const;

export function normalizeShopDomain(shopDomain?: string): string {
  const domain = (shopDomain || DEFAULT_SHOP_DOMAIN).trim().toLowerCase();
  if (domain === "muskox.myshopify.com") {
    return "pakklett.no";
  }
  return domain;
}

const fetchPendingVariantIds = unstable_cache(
  async (normalizedDomain: string): Promise<string[]> => {
    const shop = await getOrCreateShop(normalizedDomain);
    const rows = await prisma.waitlistSubscription.findMany({
      where: {
        shopId: shop.id,
        status: "PENDING",
      },
      select: { variantId: true },
      distinct: ["variantId"],
    });
    return rows.map((r) => r.variantId);
  },
  ["pending-variant-ids"],
  {
    revalidate: 86400, // 24 hours (also invalidated immediately on subscribe/restock/delete)
    tags: [CACHE_TAGS.PENDING_VARIANTS],
  }
);

/**
 * Returns the distinct Shopify variant IDs that currently have PENDING waitlist subscribers.
 * Backed by Vercel's shared Data Cache so normal order webhooks never wake up Neon Postgres.
 */
export async function getPendingVariantIdsCached(shopDomain?: string): Promise<string[]> {
  return fetchPendingVariantIds(normalizeShopDomain(shopDomain));
}

const fetchShopWidgetConfig = unstable_cache(
  async (normalizedDomain: string) => {
    const shop = await getOrCreateShop(normalizedDomain);
    const expectedRows = await prisma.expectedRestock.findMany({
      where: { shopId: shop.id },
      select: { barcode: true, expectedDate: true },
    });

    const expectedRestocks: Record<string, string> = {};
    for (const row of expectedRows) {
      if (row.barcode && row.expectedDate) {
        expectedRestocks[row.barcode.trim()] = row.expectedDate.trim();
      }
    }

    return {
      shopDomain: shop.shopDomain,
      widget: {
        buttonText: shop.buttonText,
        buttonBgColor: shop.buttonBgColor,
        buttonTextColor: shop.buttonTextColor,
        modalTitle: shop.modalTitle,
        modalSubtitle: shop.modalSubtitle,
        modalSubmitText: shop.modalSubmitText,
        successMessage: shop.successMessage,
        showMarketingOptIn: shop.showMarketingOptIn,
      },
      expectedRestocks,
    };
  },
  ["shop-widget-config"],
  {
    revalidate: 86400, // 24 hours (also invalidated immediately on settings or expected restock update)
    tags: [CACHE_TAGS.SHOP_WIDGET_CONFIG],
  }
);

/**
 * Returns the public storefront widget configuration.
 * Backed by Vercel's shared Data Cache so global product page visits & bots never wake up Neon.
 */
export async function getShopWidgetConfigCached(shopDomain?: string) {
  return fetchShopWidgetConfig(normalizeShopDomain(shopDomain));
}

export function invalidatePendingVariantsCache(): void {
  try {
    revalidateTag(CACHE_TAGS.PENDING_VARIANTS);
  } catch {
    // Ignore outside Next.js request lifecycle
  }
}

export function invalidateWidgetConfigCache(): void {
  try {
    revalidateTag(CACHE_TAGS.SHOP_WIDGET_CONFIG);
  } catch {
    // Ignore outside Next.js request lifecycle
  }
}
