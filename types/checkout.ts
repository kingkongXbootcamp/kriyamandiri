import { VerifiedCartItem } from '@/types/cart';
import { ShippingRate } from '@/types/shipping';

export interface BuyerShippingFormData {
  fullName: string;
  whatsappNumber: string;
  fullAddress: string;
  district: string; // Kecamatan
  city: string; // Kota atau Kabupaten
  province: string; // Provinsi (opsional)
  postalCode: string; // Kode Pos (wajib, 5 digit)
}

export interface BuyerFieldErrors {
  fullName?: string;
  whatsappNumber?: string;
  fullAddress?: string;
  district?: string;
  city?: string;
  province?: string;
  postalCode?: string;
}

export interface SavedBuyerProfile extends BuyerShippingFormData {
  savedAt: string;
}

export interface VerifiedCheckoutDraft {
  storeId: string;
  storeName: string;
  storeSlug: string;
  buyer: BuyerShippingFormData;
  items: VerifiedCartItem[];
  totalQuantity: number;
  totalWeightGrams: number;
  subtotalAmount: number;
  selectedShippingRate: ShippingRate | null;
  shippingCost: number;
  totalAmount: number;
  destinationAreaId?: string;
  destinationPostalCode?: string;
  shippingIncluded: boolean;
  verifiedAt: string;
}
