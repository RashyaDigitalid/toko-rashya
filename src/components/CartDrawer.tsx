import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Minus,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CartItem,
  DEFAULT_STORE_SETTING,
  PaymentMethod,
  PaymentStatus,
  StoreSetting,
} from '../lib/types';
import {
  buildDynamicQrisPayload,
  buildWhatsAppOrderMessage,
  buildWhatsAppOrderUrl,
  formatRupiah,
  generateUniqueVerificationCode,
} from '../lib/paymentUtils';

interface CartDrawerProps {
  isOpen: boolean;
  initialStep?: 'cart' | 'checkout';
  onClose: () => void;
  cart: CartItem[];
  store: StoreSetting;
  onUpdateQty: (productId: string, variant: string, delta: number) => void;
  onRemoveItem: (productId: string, variant: string) => void;
  onClearCart: () => void;
  onOrderCompleted: (orderId: string, orderNumber: string, orderedItems?: CartItem[]) => void;
}

interface CompletedOrderState {
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  uniqueCode: number;
  paymentMethod: PaymentMethod;
  whatsappMessage: string;
  whatsappUrl: string;
  whatsappApiDispatched: boolean;
  whatsappDetail: string;
  qrisDataUrl: string;
  paymentStatus: PaymentStatus;
  verificationSource: string;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  initialStep = 'cart',
  onClose,
  cart,
  store,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOrderCompleted,
}) => {
  const [step, setStep] = useState<'cart' | 'checkout' | 'done'>(initialStep);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [deliveryChoice, setDeliveryChoice] = useState<'zone1' | 'zone2' | 'pickup'>('zone1');
  const [inRangeConfirmed, setInRangeConfirmed] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('QRIS');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [completedOrder, setCompletedOrder] = useState<CompletedOrderState | null>(null);
  const [copiedLabel, setCopiedLabel] = useState('');

  const availablePayments = useMemo(() => {
    const list: Array<{ id: PaymentMethod; label: string; desc: string }> = [];
    if (store.qrisEnabled) {
      list.push({
        id: 'QRIS',
        label: 'QRIS Otomatis',
        desc: 'Scan QR dengan GoPay, OVO, DANA, ShopeePay, atau m-Banking (verifikasi otomatis).',
      });
    }
    if (store.transferEnabled) {
      list.push({
        id: 'TRANSFER',
        label: `Transfer Bank (${store.bankName})`,
        desc: 'Kode unik 3 digit ditambahkan agar mutasi pembayaran terverifikasi otomatis.',
      });
    }
    if (store.codEnabled) {
      list.push({
        id: 'COD',
        label: 'COD (Bayar di Tempat)',
        desc: 'Bayar tunai langsung ke kurir saat paket tiba di alamat Anda.',
      });
    }
    return list;
  }, [store]);

  useEffect(() => {
    if (availablePayments.length > 0 && !availablePayments.some((p) => p.id === paymentMethod)) {
      setPaymentMethod(availablePayments[0].id);
    }
  }, [availablePayments, paymentMethod]);

  useEffect(() => {
    if (!isOpen) return;
    if (step === 'done' && completedOrder && cart.length === 0) return;
    setCompletedOrder(null);
    setErrorMsg('');
    setStep(cart.length > 0 ? initialStep : 'cart');
  }, [isOpen, initialStep]);

  useEffect(() => {
    if (isOpen && step === 'done' && (!completedOrder || cart.length > 0)) {
      setStep(cart.length > 0 ? initialStep : 'cart');
      setCompletedOrder(null);
    }
  }, [isOpen, step, completedOrder, cart.length, initialStep]);

  // Poll server & Firestore order status while on done step for automated payment verification
  useEffect(() => {
    if (!isOpen || step !== 'done' || !completedOrder) return;
    if (completedOrder.paymentStatus === 'verified' || completedOrder.paymentMethod === 'COD') return;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/payment/status/${encodeURIComponent(completedOrder.orderId)}`);
        if (res.ok) {
          const data = (await res.json()) as {
            paymentStatus: PaymentStatus;
            verificationSource: string;
          };
          if (data.paymentStatus === 'verified') {
            setCompletedOrder((prev) =>
              prev
                ? {
                    ...prev,
                    paymentStatus: 'verified',
                    verificationSource: data.verificationSource || 'webhook_auto',
                  }
                : null
            );
            return;
          }
        }
        const statusSnap = await getDoc(doc(db, 'orderStatuses', completedOrder.orderId));
        if (statusSnap.exists()) {
          const st = statusSnap.data() as { paymentStatus?: PaymentStatus; verificationSource?: string };
          if (st.paymentStatus === 'verified') {
            setCompletedOrder((prev) =>
              prev
                ? {
                    ...prev,
                    paymentStatus: 'verified',
                    verificationSource: st.verificationSource || 'admin_verified',
                  }
                : null
            );
          }
        }
      } catch {
        // silent poll retry
      }
    }, 3000);

    return () => window.clearInterval(timer);
  }, [isOpen, step, completedOrder]);

  if (!isOpen) return null;

  const subtotal = cart.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const totalQty = cart.reduce((acc, item) => acc + item.quantity, 0);
  const freeShippingEligible = store.freeShippingMin > 0 && subtotal >= store.freeShippingMin;
  const belowMinDelivery =
    deliveryChoice !== 'pickup' &&
    store.minOrderForDelivery > 0 &&
    subtotal < store.minOrderForDelivery;

  const shippingFee =
    deliveryChoice === 'pickup'
      ? 0
      : freeShippingEligible
      ? 0
      : deliveryChoice === 'zone1'
      ? store.zone1Fee
      : store.zone2Fee;

  const shippingMethodLabel = (
    deliveryChoice === 'pickup'
      ? 'Ambil Sendiri di Toko'
      : deliveryChoice === 'zone1'
      ? `Antar Zona 1 (${store.zone1Label})`
      : `Antar Zona 2 (${store.zone2Label})`
  ).slice(0, 60);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (cart.length === 0) {
      setErrorMsg('Keranjang Anda masih kosong.');
      return;
    }
    if (customerName.trim().length < 2) {
      setErrorMsg('Nama penerima minimal 2 karakter.');
      return;
    }
    if (!/^[0-9+\-\s]{8,24}$/.test(customerPhone.trim())) {
      setErrorMsg('Nomor WhatsApp tidak valid (minimal 8 digit angka).');
      return;
    }
    if (customerAddress.trim().length < 5) {
      setErrorMsg('Alamat atau patokan lokasi minimal 5 karakter.');
      return;
    }
    if (belowMinDelivery) {
      setErrorMsg(
        `Belanja minimal ${formatRupiah(
          store.minOrderForDelivery
        )} untuk pengantaran toko, atau pilih Ambil Sendiri di Toko.`
      );
      return;
    }
    if (deliveryChoice !== 'pickup' && !inRangeConfirmed) {
      setErrorMsg(
        'Centang konfirmasi bahwa alamat Anda masih berada di area jangkauan antar toko.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const uniqueCode = generateUniqueVerificationCode(paymentMethod);
      const totalAmount = Math.round(subtotal + shippingFee + uniqueCode);
      const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const orderNumber = `LR-${String(Date.now()).slice(-6)}`;
      const itemsSummary = cart
        .map(
          (i) =>
            `${i.name}${i.variant ? ` (${i.variant})` : ''} x${i.quantity} (${formatRupiah(
              i.price * i.quantity
            )})`
        )
        .join(' | ')
        .slice(0, 1000);

      if (totalQty > 100) {
        setErrorMsg('Maksimal 100 barang dalam 1 pesanan. Kurangi sebagian jumlah barang.');
        setSubmitting(false);
        return;
      }

      // Group quantities per productId in case user bought 2 variants of same product
      const qtyByProduct = new Map<string, number>();
      for (const item of cart) {
        const nextQty = (qtyByProduct.get(item.productId) || 0) + item.quantity;
        if (nextQty > 50) {
          setErrorMsg(`Maksimal pembelian 50 unit untuk "${item.name}" dalam 1 pesanan.`);
          setSubmitting(false);
          return;
        }
        qtyByProduct.set(item.productId, nextQty);
      }

      const isPreviewCart = cart.some((i) => i.productId.startsWith('preview_'));

      if (!isPreviewCart) {
        try {
          await runTransaction(db, async (tx) => {
            const productSnaps = [];
            for (const [productId, requestedQty] of qtyByProduct.entries()) {
              const pRef = doc(db, 'products', productId);
              const pSnap = await tx.get(pRef);
              if (!pSnap.exists()) {
                throw new Error('Produk tidak lagi tersedia di katalog.');
              }
              const pData = pSnap.data() as {
                name: string;
                stock: number;
                soldCount: number;
                isActive: boolean;
              };
              if (!pData.isActive) {
                throw new Error(`Produk "${pData.name}" sedang dinonaktifkan.`);
              }
              if (pData.stock < requestedQty) {
                throw new Error(
                  `Stok "${pData.name}" tersisa ${pData.stock} unit (Anda meminta ${requestedQty}).`
                );
              }
              productSnaps.push({ pRef, pData, requestedQty });
            }

            // Atomically decrement product stock & increment soldCount
            for (const { pRef, pData, requestedQty } of productSnaps) {
              tx.update(pRef, {
                stock: pData.stock - requestedQty,
                soldCount: pData.soldCount + requestedQty,
                updatedAt: serverTimestamp(),
              });
            }

            // Write private PII order & public zero-PII orderStatus atomically
            const orderRef = doc(db, 'orders', orderId);
            const statusRef = doc(db, 'orderStatuses', orderId);

            tx.set(orderRef, {
              orderNumber,
              customerName: customerName.trim().slice(0, 100),
              customerPhone: customerPhone.trim().slice(0, 24),
              customerAddress: customerAddress.trim().slice(0, 400),
              customerNotes: customerNotes.trim().slice(0, 300),
              itemsSummary,
              itemCount: totalQty,
              subtotal: Math.round(subtotal),
              shippingFee: Math.round(shippingFee),
              uniqueCode,
              totalAmount,
              paymentMethod,
              shippingMethod: shippingMethodLabel,
              paymentStatus: 'pending',
              orderStatus: 'new',
              verificationSource: 'none',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            tx.set(statusRef, {
              orderNumber,
              totalAmount,
              uniqueCode,
              paymentMethod,
              paymentStatus: 'pending',
              orderStatus: 'new',
              verificationSource: 'none',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
        } catch (err) {
          if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
            handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
          }
          throw err;
        }
      }

      // Generate dynamic QRIS image unless owner uploaded a custom QRIS image without setting custom payload
      let qrisDataUrl = '';
      if (paymentMethod === 'QRIS') {
        const hasCustomQrisImg = Boolean(store.qrisImageUrl && store.qrisImageUrl.trim());
        const hasCustomQrisPayload =
          Boolean(store.qrisPayloadBase && store.qrisPayloadBase.trim()) &&
          store.qrisPayloadBase.trim() !== DEFAULT_STORE_SETTING.qrisPayloadBase;

        if (hasCustomQrisImg && !hasCustomQrisPayload) {
          qrisDataUrl = store.qrisImageUrl!.trim();
        } else {
          const qrisPayload = buildDynamicQrisPayload(store.qrisPayloadBase, totalAmount, orderNumber);
          qrisDataUrl = await QRCode.toDataURL(qrisPayload, {
            width: 240,
            margin: 2,
            color: { dark: '#18181b', light: '#ffffff' },
          });
        }
      }

      // Dispatch server payment ledger registration & real-time WhatsApp Gateway API (if configured)
      let whatsappApiDispatched = false;
      let whatsappDetail = 'Siap dikirim via WhatsApp langsung.';
      try {
        const dispatchResp = await fetch('/api/orders/dispatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId,
            orderNumber,
            expectedAmount: totalAmount,
            paymentMethod,
            ownerWhatsapp: store.whatsappNumber,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            customerAddress: customerAddress.trim(),
            itemsSummary,
            shippingMethod: shippingMethodLabel,
          }),
        });
        if (dispatchResp.ok) {
          const d = (await dispatchResp.json()) as {
            whatsappApiDispatched?: boolean;
            detail?: string;
          };
          whatsappApiDispatched = Boolean(d.whatsappApiDispatched);
          whatsappDetail = d.detail || whatsappDetail;
        }
      } catch {
        // Non-blocking fallback to direct wa.me link
      }

      const waParams = {
        store,
        orderNumber,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        customerNotes: customerNotes.trim(),
        items: cart,
        subtotal: Math.round(subtotal),
        shippingFee: Math.round(shippingFee),
        uniqueCode,
        totalAmount,
        paymentMethod,
        shippingMethod: shippingMethodLabel,
      };
      const whatsappMessage = buildWhatsAppOrderMessage(waParams);
      const whatsappUrl = buildWhatsAppOrderUrl(waParams);

      setCompletedOrder({
        orderId,
        orderNumber,
        totalAmount,
        uniqueCode,
        paymentMethod,
        whatsappMessage,
        whatsappUrl,
        whatsappApiDispatched,
        whatsappDetail,
        qrisDataUrl,
        paymentStatus: 'pending',
        verificationSource: 'none',
      });
      onOrderCompleted(orderId, orderNumber, cart);
      onClearCart();
      setStep('done');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses pesanan.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetDrawer = () => {
    setCompletedOrder(null);
    setStep('cart');
    setErrorMsg('');
    setInRangeConfirmed(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Keranjang dan Checkout"
    >
      <div className="w-full max-w-lg bg-white h-full flex flex-col border-l border-zinc-200 shadow-2xl">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-zinc-900">
              {step === 'cart'
                ? `Keranjang Belanja (${totalQty})`
                : step === 'checkout'
                ? 'Checkout & Pembayaran'
                : 'Pesanan Berhasil Dibuat'}
            </h2>
          </div>
          <button
            type="button"
            onClick={resetDrawer}
            aria-label="Tutup keranjang"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {step === 'cart' && (
            <>
              {cart.length === 0 ? (
                <div className="py-16 text-center space-y-3">
                  <div className="w-12 h-12 rounded-xl bg-zinc-100 text-zinc-400 flex items-center justify-center mx-auto">
                    <ShoppingBag className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-medium text-zinc-700">Keranjang Anda masih kosong</p>
                  <p className="text-xs text-zinc-500">
                    Pilih produk dari etalase untuk mulai berbelanja.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {store.freeShippingMin > 0 && (
                    <div className="p-3 rounded-lg bg-zinc-50 border border-zinc-200 text-xs text-zinc-600">
                      {subtotal >= store.freeShippingMin ? (
                        <span className="font-medium text-emerald-700">
                          Selamat! Pesanan Anda memenuhi syarat Gratis Ongkos Kirim.
                        </span>
                      ) : (
                        <span>
                          Tambah belanja{' '}
                          <strong className="font-mono-tabular text-zinc-900">
                            {formatRupiah(store.freeShippingMin - subtotal)}
                          </strong>{' '}
                          lagi untuk Gratis Ongkos Kirim.
                        </span>
                      )}
                    </div>
                  )}

                  <ul className="divide-y divide-zinc-200">
                    {cart.map((item) => (
                      <li key={`${item.productId}::${item.variant}`} className="py-4 flex gap-3.5">
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold text-zinc-900 line-clamp-1">
                              {item.name}
                            </h3>
                            <button
                              type="button"
                              onClick={() => onRemoveItem(item.productId, item.variant)}
                              aria-label={`Hapus ${item.name}`}
                              className="text-zinc-400 hover:text-red-600 p-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="text-[11px] text-zinc-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                            {item.variant && <span>Varian: {item.variant}</span>}
                            <span className="font-mono-tabular">
                              @ {formatRupiah(item.price)}
                            </span>
                          </div>
                          <div className="mt-2 flex items-center justify-between">
                            <span className="text-sm font-bold text-[#EE4D2D] font-mono-tabular">
                              {formatRupiah(item.price * item.quantity)}
                            </span>
                            <div className="inline-flex items-center border border-zinc-200 rounded-md">
                              <button
                                type="button"
                                onClick={() => onUpdateQty(item.productId, item.variant, -1)}
                                aria-label="Kurangi"
                                className="p-1.5 text-zinc-600 hover:text-zinc-900"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-8 text-center text-xs font-semibold font-mono-tabular">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={item.quantity >= item.maxStock}
                                onClick={() => onUpdateQty(item.productId, item.variant, 1)}
                                aria-label="Tambah"
                                className="p-1.5 text-zinc-600 hover:text-zinc-900 disabled:opacity-40"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          {step === 'checkout' && (
            <form id="checkout-form" onSubmit={handlePlaceOrder} className="space-y-5">
              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {errorMsg}
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-700 uppercase tracking-wider">
                    Ringkasan Belanja ({totalQty} barang)
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep('cart')}
                    className="text-[#EE4D2D] font-semibold hover:underline"
                  >
                    Ubah Barang
                  </button>
                </div>
                <ul className="space-y-1 text-xs text-zinc-600 max-h-28 overflow-y-auto pr-1">
                  {cart.map((item) => (
                    <li
                      key={`${item.productId}::${item.variant}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate">
                        {item.name}
                        {item.variant ? ` (${item.variant})` : ''} x{item.quantity}
                      </span>
                      <span className="font-mono-tabular font-medium text-zinc-900 shrink-0">
                        {formatRupiah(item.price * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="pt-1.5 border-t border-zinc-200 flex items-center justify-between text-xs font-semibold text-zinc-900">
                  <span>Subtotal Barang</span>
                  <span className="font-mono-tabular">{formatRupiah(subtotal)}</span>
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                  Data Penerima
                </h3>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EE4D2D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Nomor WhatsApp Aktif
                  </label>
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="081234567890"
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[#EE4D2D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Alamat Pengiriman Lengkap
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Nama jalan, nomor rumah, RT/RW, kelurahan, kecamatan, kota"
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EE4D2D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                    Catatan Pesanan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    placeholder="Contoh: Titip di pos satpam"
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EE4D2D]"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                    Jangkauan &amp; Pengiriman Mandiri
                  </h3>
                </div>

                {store.deliveryAreaNote && (
                  <div className="p-2.5 rounded-lg bg-zinc-50 border border-zinc-200 text-[11px] text-zinc-600 leading-relaxed">
                    {store.deliveryAreaNote}
                    {store.minOrderForDelivery > 0 && (
                      <>
                        {' '}
                        Minimal belanja untuk diantar:{' '}
                        <strong className="font-mono-tabular text-zinc-900">
                          {formatRupiah(store.minOrderForDelivery)}
                        </strong>
                        .
                      </>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryChoice('zone1')}
                    className={`w-full p-3 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                      deliveryChoice === 'zone1'
                        ? 'border-[#EE4D2D] bg-[#EE4D2D]/5'
                        : 'border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-zinc-900">
                        Antar Zona 1 · {store.zone1Label}
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5">
                        Diantar langsung oleh kurir toko
                      </div>
                    </div>
                    <div className="text-xs font-bold font-mono-tabular text-zinc-900 shrink-0">
                      {freeShippingEligible ? 'Gratis' : formatRupiah(store.zone1Fee)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeliveryChoice('zone2')}
                    className={`w-full p-3 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                      deliveryChoice === 'zone2'
                        ? 'border-[#EE4D2D] bg-[#EE4D2D]/5'
                        : 'border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-zinc-900">
                        Antar Zona 2 · {store.zone2Label}
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5">
                        Diantar langsung oleh kurir toko
                      </div>
                    </div>
                    <div className="text-xs font-bold font-mono-tabular text-zinc-900 shrink-0">
                      {freeShippingEligible ? 'Gratis' : formatRupiah(store.zone2Fee)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeliveryChoice('pickup')}
                    className={`w-full p-3 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                      deliveryChoice === 'pickup'
                        ? 'border-[#EE4D2D] bg-[#EE4D2D]/5'
                        : 'border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-zinc-900">
                        Ambil Sendiri di Toko
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5">
                        Tanpa minimal belanja &amp; bebas ongkir
                      </div>
                    </div>
                    <div className="text-xs font-bold font-mono-tabular text-emerald-700 shrink-0">
                      Gratis
                    </div>
                  </button>
                </div>

                {belowMinDelivery && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                    <div>
                      Belanja Anda {formatRupiah(subtotal)}. Pengantaran butuh minimal{' '}
                      <strong className="font-mono-tabular">
                        {formatRupiah(store.minOrderForDelivery)}
                      </strong>{' '}
                      (kurang {formatRupiah(store.minOrderForDelivery - subtotal)}).
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeliveryChoice('pickup')}
                      className="px-2.5 py-1 rounded-md bg-white border border-amber-300 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      Pilih Ambil Sendiri di Toko (Gratis)
                    </button>
                  </div>
                )}

                {deliveryChoice !== 'pickup' && (
                  <label className="flex items-start gap-2 pt-1 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inRangeConfirmed}
                      onChange={(e) => setInRangeConfirmed(e.target.checked)}
                      className="mt-0.5 shrink-0"
                    />
                    <span>
                      Saya pastikan alamat berada dalam jangkauan toko ({store.deliveryAreaNote})
                    </span>
                  </label>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                  Metode Pembayaran
                </h3>
                <div className="space-y-2">
                  {availablePayments.map((pm) => (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`w-full p-3 rounded-lg border text-left transition-colors ${
                        paymentMethod === pm.id
                          ? 'border-[#EE4D2D] bg-[#EE4D2D]/5'
                          : 'border-zinc-200 hover:border-zinc-300'
                      }`}
                    >
                      <div className="text-xs font-semibold text-zinc-900">{pm.label}</div>
                      <div className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                        {pm.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </form>
          )}

          {step === 'done' && completedOrder && (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Nomor Pesanan</span>
                  <span className="font-mono-tabular font-semibold text-zinc-900">
                    #{completedOrder.orderNumber}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>Status Pembayaran</span>
                  {completedOrder.paymentStatus === 'verified' ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Terverifikasi Otomatis</span>
                    </span>
                  ) : completedOrder.paymentMethod === 'COD' ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-zinc-800">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>COD — Bayar saat Paket Tiba</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Menunggu Pembayaran (Cek Otomatis Aktif)</span>
                    </span>
                  )}
                </div>
                <div className="pt-2 border-t border-zinc-200 flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-700">Total Pembayaran</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(String(completedOrder.totalAmount), 'nominal')}
                    className="inline-flex items-center gap-1.5 text-lg font-bold text-[#EE4D2D] font-mono-tabular"
                  >
                    <span>{formatRupiah(completedOrder.totalAmount)}</span>
                    <Copy className="w-3.5 h-3.5 text-zinc-400" />
                  </button>
                </div>
                {copiedLabel === 'nominal' && (
                  <div className="text-[11px] text-emerald-700 text-right">
                    Nominal tersalin!
                  </div>
                )}
              </div>

              {completedOrder.paymentMethod === 'QRIS' && completedOrder.qrisDataUrl && (
                <div className="p-5 rounded-xl border border-zinc-200 bg-white text-center space-y-3">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                    <QrCode className="w-4 h-4 text-[#EE4D2D]" />
                    <span>Scan QRIS Dinamis ({store.qrisMerchantName})</span>
                  </div>
                  <img
                    src={completedOrder.qrisDataUrl}
                    alt="QRIS Pembayaran"
                    className="w-48 h-48 mx-auto rounded-lg border border-zinc-200 p-2 bg-white"
                  />
                  <p className="text-xs text-zinc-500 leading-relaxed">
                    Nominal tepat hingga 3 digit kode unik ({formatRupiah(completedOrder.uniqueCode)})
                    agar verifikasi pembayaran berjalan otomatis tanpa konfirmasi manual.
                  </p>
                </div>
              )}

              {completedOrder.paymentMethod === 'TRANSFER' && (
                <div className="p-4 rounded-xl border border-zinc-200 bg-white space-y-2.5">
                  <div className="text-xs font-semibold text-zinc-900">
                    Instruksi Transfer Bank ({store.bankName})
                  </div>
                  <div className="flex items-center justify-between p-2.5 rounded-lg bg-zinc-50 border border-zinc-200">
                    <div>
                      <div className="text-xs text-zinc-500">No. Rekening</div>
                      <div className="text-sm font-bold font-mono-tabular text-zinc-900">
                        {store.bankAccountNumber}
                      </div>
                      <div className="text-xs text-zinc-600">a.n. {store.bankAccountHolder}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(store.bankAccountNumber, 'rek')}
                      className="px-2.5 py-1.5 rounded-md border border-zinc-300 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
                    >
                      {copiedLabel === 'rek' ? 'Tersalin' : 'Salin'}
                    </button>
                  </div>
                  <p className="text-xs text-zinc-500">
                    Mohon transfer tepat sampai 3 digit terakhir (
                    <strong className="font-mono-tabular text-zinc-900">
                      {formatRupiah(completedOrder.totalAmount)}
                    </strong>
                    ) untuk pencocokan mutasi otomatis.
                  </p>
                </div>
              )}

              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-emerald-900">
                    Pesan Pesanan WhatsApp (Total Akhir Termasuk)
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(completedOrder.whatsappMessage, 'wa_msg')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-emerald-300 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copiedLabel === 'wa_msg' ? 'Tersalin!' : 'Salin Pesan'}</span>
                  </button>
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  {completedOrder.whatsappApiDispatched
                    ? 'Notifikasi pesanan real-time telah dikirim otomatis ke WhatsApp toko. Anda juga dapat menyalin teks atau membuka chat WhatsApp di bawah:'
                    : 'Stok produk telah otomatis dikurangi. Klik tombol di bawah untuk langsung mengirim teks pesanan ini ke WhatsApp toko:'}
                </p>
                <pre className="whitespace-pre-wrap break-words font-sans text-xs text-zinc-800 bg-white border border-emerald-200 rounded-lg p-3 max-h-48 overflow-y-auto leading-relaxed">
                  {completedOrder.whatsappMessage}
                </pre>
                <a
                  href={completedOrder.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 transition-colors"
                >
                  <span>Kirim Rincian ke WhatsApp Toko</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>
            </div>
          )}
        </div>

        {/* Drawer Footer */}
        {step === 'cart' && cart.length > 0 && (
          <div className="p-5 sm:p-6 border-t border-zinc-200 bg-zinc-50 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-600">
                Subtotal ({cart.length} jenis · {totalQty} item)
              </span>
              <span className="font-bold text-zinc-900 font-mono-tabular">
                {formatRupiah(subtotal)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClearCart}
                className="px-3 py-2.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-600 hover:text-red-600 hover:border-red-200 transition-colors"
              >
                Kosongkan
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-800 hover:bg-zinc-100 transition-colors whitespace-nowrap"
              >
                + Tambah Barang
              </button>
              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#EE4D2D] text-white text-xs sm:text-sm font-semibold hover:bg-[#D93E1F] transition-colors whitespace-nowrap"
              >
                Checkout
              </button>
            </div>
          </div>
        )}

        {step === 'checkout' && (
          <div className="p-6 border-t border-zinc-200 bg-zinc-50 space-y-3">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-zinc-600">
                <span>Subtotal</span>
                <span className="font-mono-tabular">{formatRupiah(subtotal)}</span>
              </div>
              <div className="flex justify-between gap-2 text-zinc-600">
                <span className="truncate">Ongkos Kirim ({shippingMethodLabel})</span>
                <span className="font-mono-tabular shrink-0">
                  {shippingFee === 0 ? 'Gratis' : formatRupiah(shippingFee)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold text-zinc-900 pt-1.5 border-t border-zinc-200">
                <span>Estimasi Total</span>
                <span className="font-mono-tabular text-[#EE4D2D]">
                  {formatRupiah(subtotal + shippingFee)}
                  {paymentMethod !== 'COD' ? ' + kode unik' : ''}
                </span>
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep('cart')}
                className="px-4 py-2.5 rounded-lg border border-zinc-300 bg-white text-zinc-700 text-sm font-medium hover:bg-zinc-100"
              >
                Kembali
              </button>
              <button
                type="submit"
                form="checkout-form"
                disabled={submitting}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#EE4D2D] text-white text-sm font-semibold hover:bg-[#D93E1F] disabled:opacity-60 transition-colors"
              >
                {submitting ? 'Memproses Pesanan...' : 'Buat Pesanan & Bayar'}
              </button>
            </div>
          </div>
        )}

        {step === 'done' && (
          <div className="p-6 border-t border-zinc-200 bg-zinc-50">
            <button
              type="button"
              onClick={resetDrawer}
              className="w-full py-2.5 px-4 rounded-lg border border-zinc-300 bg-white text-zinc-900 text-sm font-semibold hover:bg-zinc-100"
            >
              Selesai & Kembali Belanja
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
