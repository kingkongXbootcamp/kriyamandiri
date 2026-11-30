export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface ShippingRate {
  courier: string;
  courier_name: string;
  service: string;
  service_name: string;
  description: string;
  price: number;
  estimated_delivery: string;
  currency: string;
  shipping_type?: 'instant' | 'regular';
}

export interface BiteshipArea {
  id: string;
  name: string;
  country_name: string;
  country_code: string;
  administrative_division_level_1_name: string;
  administrative_division_level_1_type: string;
  administrative_division_level_2_name: string;
  administrative_division_level_2_type: string;
  administrative_division_level_3_name: string;
  administrative_division_level_3_type: string;
  postal_code: number;
}

export interface BiteshipAreaResponse {
  success: boolean;
  areas?: BiteshipArea[];
  error?: string;
  message?: string;
  code?: number;
}

export interface BiteshipPricingItem {
  available_for_cash_on_delivery?: boolean;
  available_for_proof_of_delivery?: boolean;
  available_for_instant_waybill_id?: boolean;
  available_for_insurance?: boolean;
  company: string;
  courier_name: string;
  courier_service_name: string;
  courier_service_code: string;
  currency?: string;
  description?: string;
  duration?: string;
  shipment_duration_range?: string;
  shipment_duration_unit?: string;
  service_type?: string;
  shipping_type?: string;
  price: number;
  type?: string;
}

export interface BiteshipCourierResponse {
  success: boolean;
  object?: string;
  message?: string;
  code?: number;
  error?: string;
  pricing?: BiteshipPricingItem[];
}

export interface FetchBiteshipRatesParams {
  originAreaId: string;
  destinationAreaId: string;
  weightGrams: number;
  courierCompany?: string;
  originCoordinates?: Coordinates | null;
  destinationCoordinates?: Coordinates | null;
  originPostalCode?: string | number | null;
  destinationPostalCode?: string | number | null;
}

export type ShippingErrorStage = 'config' | 'origin' | 'destination' | 'rates';

export interface SearchAreaResult {
  success: boolean;
  areaId: string | null;
  matchedArea?: BiteshipArea;
  areas: BiteshipArea[];
  errorStage?: ShippingErrorStage;
  error?: string;
}

export interface GetShippingRatesOptions {
  originFallbackQueries?: string[];
  destinationFallbackQueries?: string[];
  destinationHints?: {
    district?: string;
    city?: string;
    province?: string;
  };
  originCoordinates?: Coordinates | null;
  destinationCoordinates?: Coordinates | null;
  originAddressText?: string;
  destinationAddressText?: string;
  originPostalCode?: string;
  destinationPostalCode?: string;
}

export interface GetShippingRatesResult {
  success: boolean;
  rates: ShippingRate[];
  resolvedOriginAreaId?: string;
  resolvedDestinationAreaId?: string;
  resolvedDestinationPostalCode?: string;
  resolvedOriginCoordinates?: Coordinates | null;
  resolvedDestinationCoordinates?: Coordinates | null;
  errorStage?: ShippingErrorStage;
  error?: string;
}

export interface BiteshipOrderItemPayload {
  name: string;
  description?: string;
  category?: string;
  value: number;
  quantity: number;
  height?: number;
  length?: number;
  width?: number;
  weight: number;
}

export interface CreateBiteshipOrderPayload {
  shipper_contact_name: string;
  shipper_contact_phone: string;
  shipper_contact_email?: string;
  shipper_organization: string;
  origin_contact_name: string;
  origin_contact_phone: string;
  origin_address: string;
  origin_note?: string;
  origin_postal_code?: number;
  origin_area_id?: string;
  origin_coordinate?: Coordinates;
  destination_contact_name: string;
  destination_contact_phone: string;
  destination_address: string;
  destination_note?: string;
  destination_postal_code?: number;
  destination_area_id?: string;
  destination_coordinate?: Coordinates;
  courier_company: string;
  courier_type: string;
  delivery_type: 'now' | 'later';
  order_note?: string;
  reference_id?: string;
  items: BiteshipOrderItemPayload[];
}

export interface BiteshipTrackingHistoryItem {
  note: string;
  updated_at: string;
  status: string;
  service_type?: string;
}

export interface BiteshipOrderResponse {
  success: boolean;
  id?: string;
  status?: string;
  price?: number;
  reference_id?: string;
  courier?: {
    tracking_id?: string;
    waybill_id?: string | null;
    company?: string;
    type?: string;
    name?: string;
    phone?: string;
    link?: string | null;
    history?: BiteshipTrackingHistoryItem[];
  };
  error?: string;
  message?: string;
  code?: number;
}

export interface BiteshipTrackingResponse {
  success: boolean;
  id?: string;
  waybill_id?: string | null;
  status?: string;
  link?: string | null;
  courier?: {
    company?: string;
    name?: string;
    phone?: string;
  };
  history?: BiteshipTrackingHistoryItem[];
  error?: string;
  message?: string;
  code?: number;
}

export type OrderStatus = 'pending' | 'confirmed' | 'ready_to_ship' | 'shipped' | 'delivered' | 'cancelled';

export type ShipmentStatus = 'quote_selected' | 'confirmed' | 'allocated' | 'picking_up' | 'picked' | 'dropping_off' | 'delivered' | 'cancelled' | 'returned' | 'disposed';

export interface SellerOrderItemRecord {
  id: string;
  product_id: string | null;
  product_name: string;
  unit_price: number;
  weight_grams: number;
  quantity: number;
  subtotal: number;
}

export interface SellerShipmentRecord {
  id: string;
  order_id: string;
  provider: string;
  courier_company: string;
  courier_type: string;
  courier_name: string;
  estimated_delivery: string | null;
  total_weight_grams: number;
  shipping_cost: number;
  biteship_order_id: string | null;
  biteship_tracking_id: string | null;
  waybill_id: string | null;
  label_url: string | null;
  shipment_status: ShipmentStatus;
  tracking_history: BiteshipTrackingHistoryItem[];
  picked_up_at: string | null;
  delivered_at: string | null;
  updated_at: string;
}

export interface SellerOrderWithDetails {
  id: string;
  order_code: string;
  store_id: string;
  buyer_name: string;
  buyer_whatsapp: string;
  shipping_address: string;
  shipping_district: string;
  shipping_city: string;
  shipping_province: string | null;
  destination_postal_code?: string | null;
  subtotal_amount: number;
  shipping_cost: number;
  total_amount: number;
  status: OrderStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
  shipment: SellerShipmentRecord | null;
  items: SellerOrderItemRecord[];
}

export interface RequestPickupResult {
  success: boolean;
  biteshipOrderId?: string;
  trackingId?: string;
  waybillId?: string | null;
  labelUrl?: string | null;
  shipmentStatus?: ShipmentStatus;
  error?: string;
}

export interface TrackShipmentResult {
  success: boolean;
  waybillId?: string | null;
  shipmentStatus?: ShipmentStatus;
  history: BiteshipTrackingHistoryItem[];
  error?: string;
}

export interface UpdateOrderStatusResult {
  success: boolean;
  status?: OrderStatus;
  error?: string;
}
