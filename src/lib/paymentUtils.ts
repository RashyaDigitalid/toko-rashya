import { CartItem, PaymentMethod, StoreSetting } from './types';

export function formatRupiah(amount: number): string {
  return 'Rp ' + new Intl.NumberFormat('id-ID').format(Math.round(amount));
}

export function generateUniqueVerificationCode(method: PaymentMethod): number {
  if (method === 'COD') return 0;
  return Math.floor(101 + Math.random() * 398); // 101..499
}

export function calculateCrc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = (crc << 1) ^ 0x1021;
      } else {
        crc <<= 1;
      }
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Converts a static QRIS EMVCo string into a dynamic QRIS string with exact IDR amount.
 */
export function buildDynamicQrisPayload(baseQris: string, amount: number, orderNumber: string): string {
  const cleanBase = (baseQris || '').trim();
  const amtStr = String(Math.max(1, Math.round(amount)));
  const amountTag = `54${String(amtStr.length).padStart(2, '0')}${amtStr}`;

  if (cleanBase.startsWith('000201') && cleanBase.includes('5802ID')) {
    // Strip trailing CRC tag (6304XXXX) if present
    const crcIdx = cleanBase.lastIndexOf('6304');
    let body = crcIdx > -1 ? cleanBase.slice(0, crcIdx) : cleanBase;
    // Switch static (010211) to dynamic (010212)
    body = body.replace('010211', '010212');
    // Insert tag 54 before 5802ID if not already present
    if (!/54\d{2}\d+5802ID/.test(body)) {
      body = body.replace('5802ID', `${amountTag}5802ID`);
    }
    const payloadForCrc = `${body}6304`;
    return `${payloadForCrc}${calculateCrc16Ccitt(payloadForCrc)}`;
  }

  // Structured fallback QRIS payload for instant scanner readability
  return `QRIS|${orderNumber}|IDR:${amtStr}|MERCHANT:${cleanBase || 'Rashya Store'}`;
}

export interface WhatsAppOrderMessageParams {
  store: StoreSetting;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerNotes: string;
  items: CartItem[];
  subtotal: number;
  shippingFee: number;
  uniqueCode: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  shippingMethod: string;
}

export function buildWhatsAppOrderMessage(params: WhatsAppOrderMessageParams): string {
  const itemLines = params.items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.name}${item.variant ? ` (${item.variant})` : ''} x${item.quantity} = ${formatRupiah(
          item.price * item.quantity
        )}`
    )
    .join('\n');

  const paymentLabel =
    params.paymentMethod === 'COD'
      ? 'COD (Bayar di Tempat)'
      : params.paymentMethod === 'QRIS'
      ? 'QRIS Otomatis'
      : `Transfer Bank (${params.store.bankName} ${params.store.bankAccountNumber})`;

  const lines = [
    `Halo *${params.store.storeName}*, saya mau pesan:`,
    `No. Pesanan: *#${params.orderNumber}*`,
    ``,
    `*Daftar Produk:*`,
    itemLines,
    ``,
    `Subtotal: ${formatRupiah(params.subtotal)}`,
    `Ongkos Kirim (${params.shippingMethod}): ${
      params.shippingFee === 0 ? 'Gratis' : formatRupiah(params.shippingFee)
    }`,
    ...(params.uniqueCode > 0 ? [`Kode Unik Verifikasi: ${formatRupiah(params.uniqueCode)}`] : []),
    `*Total Pembayaran: ${formatRupiah(params.totalAmount)}*`,
    `Metode Bayar: *${paymentLabel}*`,
    ``,
    `*Data Penerima:*`,
    `Nama: ${params.customerName}`,
    `No. HP: ${params.customerPhone}`,
    `Alamat: ${params.customerAddress}`,
    ...(params.customerNotes ? [`Catatan: ${params.customerNotes}`] : []),
  ];

  return lines.join('\n');
}

export function buildWhatsAppOrderUrl(params: WhatsAppOrderMessageParams): string {
  const cleanTarget = (params.store.whatsappNumber || '6281234567890').replace(/[^0-9]/g, '');
  const message = buildWhatsAppOrderMessage(params);
  return `https://wa.me/${cleanTarget}?text=${encodeURIComponent(message)}`;
}
