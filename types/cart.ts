export interface CartItem {
  productId: string;
  variant_id?: string | null;
  variant_name?: string | null;
  name: string;
  price: number;
  weight_grams?: number;
  image_url: string | null;
  quantity: number;
  subtotal?: number;
}

export interface ServerCartItemInput {
  productId: string;
  variant_id?: string | null;
  variant_name?: string | null;
  quantity: number;
}

export interface VerifiedCartItem {
  productId: string;
  variant_id?: string | null;
  variant_name?: string | null;
  name: string;
  unitPrice: number;
  weightGrams: number;
  quantity: number;
  subtotal: number;
}

export interface CartSummary {
  items: CartItem[];
  totalItems: number;
  subtotalAmount: number;
  totalAmount: number;
}
