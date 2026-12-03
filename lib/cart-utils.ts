import { CartItem, CartSummary } from '@/types/cart';
import { PublicProduct, PublicStore } from '@/lib/public-catalog';

const SESSION_CART_STORAGE_KEY = 'kriyamandiri_session_cart_v1';

interface StoredSessionCartPayload {
  storeId: string;
  storeSlug: string;
  storeName: string;
  items: CartItem[];
  updatedAt: string;
}

export function getCartItemKey(productId: string, variantId?: string | null): string {
  return variantId ? `${productId}::${variantId}` : productId;
}

export function formatRupiah(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safeAmount);
}

export function calculateCartSummary(items: CartItem[]): CartSummary {
  let totalItems = 0;
  let totalAmount = 0;

  const normalizedItems: CartItem[] = items.map((item) => {
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    const price = Math.max(0, Number(item.price) || 0);
    const subtotal = qty * price;
    totalItems += qty;
    totalAmount += subtotal;

    return {
      ...item,
      quantity: qty,
      price,
      subtotal,
    };
  });

  return {
    items: normalizedItems,
    totalItems,
    subtotalAmount: totalAmount,
    totalAmount,
  };
}

export function loadSingleStoreSessionCart(store: PublicStore): {
  items: CartItem[];
  replacedPreviousStoreName: string | null;
} {
  if (typeof window === 'undefined') {
    return { items: [], replacedPreviousStoreName: null };
  }

  try {
    const raw = window.sessionStorage.getItem(SESSION_CART_STORAGE_KEY);
    if (!raw) {
      return { items: [], replacedPreviousStoreName: null };
    }

    const parsed = JSON.parse(raw) as StoredSessionCartPayload;
    if (!parsed || !Array.isArray(parsed.items)) {
      return { items: [], replacedPreviousStoreName: null };
    }

    if (parsed.storeId !== store.id && parsed.items.length > 0) {
      return {
        items: [],
        replacedPreviousStoreName: parsed.storeName || 'toko sebelumnya',
      };
    }

    const sanitizedItems: CartItem[] = parsed.items
      .filter((item) => item && typeof item.productId === 'string' && item.quantity > 0)
      .map((item) => {
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        const price = Math.max(0, Number(item.price) || 0);
        return {
          productId: item.productId,
          variant_id: item.variant_id || null,
          variant_name: item.variant_name || null,
          name: String(item.name || 'Produk'),
          price,
          weight_grams: item.weight_grams ? Number(item.weight_grams) : undefined,
          image_url: item.image_url || null,
          quantity: qty,
          subtotal: qty * price,
        };
      });

    return {
      items: sanitizedItems,
      replacedPreviousStoreName: null,
    };
  } catch {
    return { items: [], replacedPreviousStoreName: null };
  }
}

export function saveSingleStoreSessionCart(store: PublicStore, items: CartItem[]): void {
  if (typeof window === 'undefined') return;

  try {
    const payload: StoredSessionCartPayload = {
      storeId: store.id,
      storeSlug: store.slug,
      storeName: store.name,
      items,
      updatedAt: new Date().toISOString(),
    };
    window.sessionStorage.setItem(SESSION_CART_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Abaikan error kuota storage browser
  }
}

export function syncCartWithCatalog(
  sessionItems: CartItem[],
  catalogProducts: PublicProduct[],
): {
  validItems: CartItem[];
  removedUnavailableNames: string[];
} {
  const productMap = new Map(catalogProducts.map((p) => [p.id, p]));
  const validItems: CartItem[] = [];
  const removedUnavailableNames: string[] = [];

  for (const item of sessionItems) {
    const product = productMap.get(item.productId);
    if (!product || !product.is_available) {
      removedUnavailableNames.push(item.variant_name ? `${item.name} (${item.variant_name})` : item.name);
      continue;
    }

    const variants = product.variants || [];
    if (item.variant_id) {
      const matchedVariant = variants.find((v) => v.id === item.variant_id && v.is_active !== false);

      if (!matchedVariant || matchedVariant.stock_quantity === 0) {
        removedUnavailableNames.push(`${product.name} (${item.variant_name || 'Varian'})`);
        continue;
      }

      const clampedQty = Math.max(1, matchedVariant.stock_quantity > 0 ? Math.min(item.quantity, matchedVariant.stock_quantity) : item.quantity);
      const unitPrice = Number(matchedVariant.price) || 0;

      validItems.push({
        productId: product.id,
        variant_id: matchedVariant.id,
        variant_name: matchedVariant.name,
        name: product.name,
        price: unitPrice,
        weight_grams: Number(matchedVariant.weight_grams) || 250,
        image_url: product.image_url,
        quantity: clampedQty,
        subtotal: clampedQty * unitPrice,
      });
    } else {
      const qty = Math.max(1, item.quantity);
      const unitPrice = Number(product.price) || 0;

      validItems.push({
        productId: product.id,
        variant_id: null,
        variant_name: null,
        name: product.name,
        price: unitPrice,
        weight_grams: product.weight_grams,
        image_url: product.image_url,
        quantity: qty,
        subtotal: qty * unitPrice,
      });
    }
  }

  return { validItems, removedUnavailableNames };
}
import { CartItem, CartSummary } from '@/types/cart';
import { PublicProduct, PublicStore } from '@/lib/public-catalog';

const SESSION_CART_STORAGE_KEY = 'kriyamandiri_session_cart_v1';

interface StoredSessionCartPayload {
  storeId: string;
  storeSlug: string;
  storeName: string;
  items: CartItem[];
  updatedAt: string;
}

export function getCartItemKey(productId: string, variantId?: string | null): string {
  return variantId ? `${productId}::${variantId}` : productId;
}

export function formatRupiah(amount?: number | null): string {
  const numeric = Number(amount);
  const safeAmount = Number.isFinite(numeric) ? Math.max(0, Math.round(numeric)) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safeAmount);
}

export function calculateCartSummary(items: CartItem[]): CartSummary {
  let totalItems = 0;
  let totalAmount = 0;

  const normalizedItems: CartItem[] = items.map((item) => {
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    const price = Math.max(0, Number(item.price) || 0);
    const subtotal = qty * price;
    totalItems += qty;
    totalAmount += subtotal;

    return {
      ...item,
      quantity: qty,
      price,
      subtotal,
    };
  });

  return {
    items: normalizedItems,
    totalItems,
    subtotalAmount: totalAmount,
    totalAmount,
  };
}

export function loadSingleStoreSessionCart(store: PublicStore): {
  items: CartItem[];
  replacedPreviousStoreName: string | null;
} {
  if (typeof window === 'undefined') {
    return { items: [], replacedPreviousStoreName: null };
  }

  try {
    const raw = window.sessionStorage.getItem(SESSION_CART_STORAGE_KEY);
    if (!raw) {
      return { items: [], replacedPreviousStoreName: null };
    }

    const parsed = JSON.parse(raw) as StoredSessionCartPayload;
    if (!parsed || !Array.isArray(parsed.items)) {
      return { items: [], replacedPreviousStoreName: null };
    }

    if (parsed.storeId !== store.id && parsed.items.length > 0) {
      return {
        items: [],
        replacedPreviousStoreName: parsed.storeName || 'toko sebelumnya',
      };
    }

    const sanitizedItems: CartItem[] = parsed.items
      .filter((item) => item && typeof item.productId === 'string' && item.quantity > 0)
      .map((item) => {
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        const price = Math.max(0, Number(item.price) || 0);
        return {
          productId: item.productId,
          variant_id: item.variant_id || null,
          variant_name: item.variant_name || null,
          name: String(item.name || 'Produk'),
          price,
          weight_grams: item.weight_grams ? Number(item.weight_grams) : undefined,
          image_url: item.image_url || null,
          quantity: qty,
          subtotal: qty * price,
        };
      });

    return {
      items: sanitizedItems,
      replacedPreviousStoreName: null,
    };
  } catch {
    return { items: [], replacedPreviousStoreName: null };
  }
}

export function saveSingleStoreSessionCart(store: PublicStore, items: CartItem[]): void {
  if (typeof window === 'undefined') return;

  try {
    const payload: StoredSessionCartPayload = {
      storeId: store.id,
      storeSlug: store.slug,
      storeName: store.name,
      items,
      updatedAt: new Date().toISOString(),
    };
    window.sessionStorage.setItem(SESSION_CART_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Abaikan error kuota storage browser
  }
}

export function syncCartWithCatalog(
  sessionItems: CartItem[],
  catalogProducts: PublicProduct[],
): {
  validItems: CartItem[];
  removedUnavailableNames: string[];
} {
  const productMap = new Map(catalogProducts.map((p) => [p.id, p]));
  const validItems: CartItem[] = [];
  const removedUnavailableNames: string[] = [];

  for (const item of sessionItems) {
    const product = productMap.get(item.productId);
    if (!product || !product.is_available) {
      removedUnavailableNames.push(item.variant_name ? `${item.name} (${item.variant_name})` : item.name);
      continue;
    }

    const variants = product.variants || [];
    if (item.variant_id) {
      const matchedVariant = variants.find((v) => v.id === item.variant_id && v.is_active !== false);

      if (!matchedVariant || matchedVariant.stock_quantity === 0) {
        removedUnavailableNames.push(`${product.name} (${item.variant_name || 'Varian'})`);
        continue;
      }

      const clampedQty = Math.max(1, matchedVariant.stock_quantity > 0 ? Math.min(item.quantity, matchedVariant.stock_quantity) : item.quantity);
      const unitPrice = Number(matchedVariant.price) || 0;

      validItems.push({
        productId: product.id,
        variant_id: matchedVariant.id,
        variant_name: matchedVariant.name,
        name: product.name,
        price: unitPrice,
        weight_grams: Number(matchedVariant.weight_grams) || 250,
        image_url: product.image_url,
        quantity: clampedQty,
        subtotal: clampedQty * unitPrice,
      });
    } else {
      const qty = Math.max(1, item.quantity);
      const unitPrice = Number(product.price) || 0;

      validItems.push({
        productId: product.id,
        variant_id: null,
        variant_name: null,
        name: product.name,
        price: unitPrice,
        weight_grams: product.weight_grams,
        image_url: product.image_url,
        quantity: qty,
        subtotal: qty * unitPrice,
      });
    }
  }

  return { validItems, removedUnavailableNames };
}
