export type PaymentMethod = 'COD' | 'TRANSFER' | 'QRIS';
export type PaymentStatus = 'pending' | 'verified' | 'failed';
export type OrderStatus = 'new' | 'processing' | 'shipped' | 'completed' | 'cancelled';

export interface Product {
  id: string;
  name: string;
  category: string;
  description: string;
  price: number;
  originalPrice: number;
  stock: number;
  soldCount: number;
  weightGrams: number;
  imageUrl: string;
  imageUrls?: string[];
  videoUrl: string;
  variants: string[];
  isActive: boolean;
  isFeatured: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  productId: string;
  name: string;
  price: number;
  imageUrl: string;
  variant: string;
  quantity: number;
  maxStock: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerNotes: string;
  itemsSummary: string;
  itemCount: number;
  subtotal: number;
  shippingFee: number;
  uniqueCode: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  shippingMethod: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  verificationSource: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderStatusSummary {
  id: string;
  orderNumber: string;
  totalAmount: number;
  uniqueCode: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  verificationSource: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const STORE_CATEGORIES = [
  'Sembako',
  'Buah & Sayur Segar',
  'Frozen Food',
  'Minuman & Mie',
  'Jajanan & Roti',
  'Bumbu & Dapur',
  'Peralatan Rumah Tangga',
  'Alat Tulis & Kantor',
  'Kebersihan & Sabun',
  'Kesehatan & Obat',
  'Lainnya',
] as const;

export interface StoreSetting {
  storeName: string;
  storeTagline: string;
  whatsappNumber: string;
  cityName: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  qrisPayloadBase: string;
  qrisImageUrl?: string;
  qrisMerchantName: string;
  codEnabled: boolean;
  transferEnabled: boolean;
  qrisEnabled: boolean;
  flatShippingFee: number;
  freeShippingMin: number;
  deliveryAreaNote: string;
  minOrderForDelivery: number;
  zone1Label: string;
  zone1Fee: number;
  zone2Label: string;
  zone2Fee: number;
  updatedAt?: unknown;
}

export const DEFAULT_STORE_SETTING: StoreSetting = {
  storeName: 'Rashya Store',
  storeTagline: 'Belanja sembako, buah, frozen food, peralatan rumah tangga, dan alat tulis langsung dari toko kami.',
  whatsappNumber: '6281234567890',
  cityName: 'Toko Kelontong',
  bankName: 'BCA',
  bankAccountNumber: '1234567890',
  bankAccountHolder: 'Rashya Store',
  qrisPayloadBase: '00020101021126570011ID.CO.QRIS.WWW011893600000000000000002150000000000000000303UMI51440014ID.CO.QRIS.WWW0215ID10200000000010303UMI5204599953033605802ID5912Rashya Store6009Indonesia6105101106304',
  qrisImageUrl: '',
  qrisMerchantName: 'Rashya Store',
  codEnabled: true,
  transferEnabled: true,
  qrisEnabled: true,
  flatShippingFee: 5000,
  freeShippingMin: 100000,
  deliveryAreaNote: 'Antar mandiri khusus radius maksimal 5 km sekitar toko.',
  minOrderForDelivery: 20000,
  zone1Label: 'Dekat (< 2 km / Sekitar Toko)',
  zone1Fee: 3000,
  zone2Label: 'Sedang (2 – 5 km dari Toko)',
  zone2Fee: 7000,
};
