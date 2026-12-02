import { sanitizeAndValidateWhatsApp } from '@/lib/validators';
import { stripControlChars } from '@/lib/security';
import { VerifiedCartItem } from '@/types/cart';
import { BuyerShippingFormData } from '@/types/checkout';

export interface StorePaymentDetails {
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  qrisUrl?: string | null;
}

export interface WhatsAppOrderPayload extends StorePaymentDetails {
  storeName: string;
  storeWhatsappNumber: string;
  items: VerifiedCartItem[];
  totalAmount: number;
  buyer: BuyerShippingFormData;
}

export interface GeneratedWhatsAppOrder {
  recipientPhone: string;
  messageText: string;
  whatsappUrl: string;
}

export function formatPlainRupiah(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(safeAmount);
}

export function buildPaymentInstructionLines(payment: StorePaymentDetails): string[] {
  const cleanBankName = stripControlChars(payment.bankName || '').trim();
  const cleanAccountNumber = stripControlChars(payment.bankAccountNumber || '').trim();
  const cleanAccountName = stripControlChars(payment.bankAccountName || '').trim();
  const cleanQrisUrl = stripControlChars(payment.qrisUrl || '').trim();

  const hasBankInfo = Boolean(cleanBankName || cleanAccountNumber || cleanAccountName);
  const hasQrisInfo = Boolean(cleanQrisUrl);

  if (!hasBankInfo && !hasQrisInfo) {
    return ['Mohon diinformasikan total ongkir dan nomor rekening pembayarannya.'];
  }

  const lines: string[] = ['INFORMASI PEMBAYARAN PENJUAL:'];

  if (cleanBankName) {
    lines.push(`Bank: ${cleanBankName}`);
  }
  if (cleanAccountNumber) {
    lines.push(`No. Rekening: ${cleanAccountNumber}`);
  }
  if (cleanAccountName) {
    lines.push(`Atas Nama: ${cleanAccountName}`);
  }
  if (cleanQrisUrl) {
    lines.push(`QRIS Toko: ${cleanQrisUrl}`);
  }

  lines.push('Mohon konfirmasi pesanan agar saya dapat segera melakukan pembayaran.');

  return lines;
}

export function buildWhatsAppOrderMessage(payload: Omit<WhatsAppOrderPayload, 'storeWhatsappNumber'>): string {
  const cleanStoreName = stripControlChars(payload.storeName || '').trim() || 'Penjual';

  const itemLines = payload.items.map((item, index) => {
    const cleanItemName = stripControlChars(item.name || '').trim();
    const unitPriceFormatted = formatPlainRupiah(item.unitPrice);
    const subtotalFormatted = formatPlainRupiah(item.subtotal);
    return `${index + 1}. ${cleanItemName} - ${item.quantity} pcs x Rp${unitPriceFormatted}\n   Subtotal: Rp${subtotalFormatted}`;
  });

  const totalFormatted = formatPlainRupiah(payload.totalAmount);

  const shippingLines = [
    `Nama: ${stripControlChars(payload.buyer.fullName || '').trim()}`,
    `No. HP: ${stripControlChars(payload.buyer.whatsappNumber || '').trim()}`,
    `Alamat: ${stripControlChars(payload.buyer.fullAddress || '').trim()}`,
    `Kecamatan: ${stripControlChars(payload.buyer.district || '').trim()}`,
    `Kota: ${stripControlChars(payload.buyer.city || '').trim()}`,
  ];

  if (payload.buyer.province && payload.buyer.province.trim().length > 0) {
    shippingLines.push(`Provinsi: ${stripControlChars(payload.buyer.province).trim()}`);
  }

  const paymentLines = buildPaymentInstructionLines({
    bankName: payload.bankName,
    bankAccountNumber: payload.bankAccountNumber,
    bankAccountName: payload.bankAccountName,
    qrisUrl: payload.qrisUrl,
  });

  return [
    `Halo ${cleanStoreName}, saya mau pesan barang dari katalog online Anda.`,
    '',
    'DETAIL PESANAN:',
    ...itemLines,
    '',
    `TOTAL HARGA BARANG: Rp${totalFormatted}`,
    'Belum termasuk ongkir.',
    '',
    'DATA PENGIRIMAN:',
    ...shippingLines,
    '',
    ...paymentLines,
    'Terima kasih!',
    '',
    'Dibuat otomatis via aplikasi KRIYAMANDIRI.',
  ].join('\n');
}

export function generateWhatsAppOrderLink(payload: WhatsAppOrderPayload): GeneratedWhatsAppOrder {
  if (!payload.items || payload.items.length === 0) {
    throw new Error('Daftar produk pesanan tidak boleh kosong.');
  }

  const waValidation = sanitizeAndValidateWhatsApp(payload.storeWhatsappNumber);
  if (!waValidation.isValid) {
    throw new Error('Nomor WhatsApp toko tujuan tidak valid. Silakan hubungi pemilik toko.');
  }

  const messageText = buildWhatsAppOrderMessage({
    storeName: payload.storeName,
    items: payload.items,
    totalAmount: payload.totalAmount,
    buyer: payload.buyer,
    bankName: payload.bankName,
    bankAccountNumber: payload.bankAccountNumber,
    bankAccountName: payload.bankAccountName,
    qrisUrl: payload.qrisUrl,
  });

  const encodedMessage = encodeURIComponent(messageText);
  const whatsappUrl = `https://wa.me/${waValidation.formatted}?text=${encodedMessage}`;

  return {
    recipientPhone: waValidation.formatted,
    messageText,
    whatsappUrl,
  };
}
