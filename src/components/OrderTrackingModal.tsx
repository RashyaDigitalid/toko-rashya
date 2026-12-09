import React, { useState } from 'react';
import { CheckCircle2, Clock, Search, X } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { OrderStatusSummary, PaymentStatus } from '../lib/types';
import { formatRupiah } from '../lib/paymentUtils';

interface OrderTrackingModalProps {
  isOpen: boolean;
  onClose: () => void;
  recentOrders: Array<{ orderId: string; orderNumber: string }>;
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  new: 'Pesanan Baru Diterima',
  processing: 'Sedang Dikemas',
  shipped: 'Dalam Pengiriman',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};

export const OrderTrackingModal: React.FC<OrderTrackingModalProps> = ({
  isOpen,
  onClose,
  recentOrders,
}) => {
  const [orderIdInput, setOrderIdInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<OrderStatusSummary | null>(null);

  if (!isOpen) return null;

  const lookupOrder = async (targetId: string) => {
    const cleanId = targetId.trim();
    if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
      setError('Masukkan ID Pelacakan Pesanan yang valid.');
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const snap = await getDoc(doc(db, 'orderStatuses', cleanId));
      if (!snap.exists()) {
        setError('Pesanan tidak ditemukan. Pastikan ID pesanan benar.');
        return;
      }
      const data = snap.data() as Omit<OrderStatusSummary, 'id'>;

      // Also check server ledger for real-time webhook status
      let livePaymentStatus: PaymentStatus = data.paymentStatus;
      let liveSource = data.verificationSource;
      try {
        const res = await fetch(`/api/payment/status/${encodeURIComponent(cleanId)}`);
        if (res.ok) {
          const srv = (await res.json()) as {
            paymentStatus: PaymentStatus;
            verificationSource: string;
          };
          if (srv.paymentStatus === 'verified') {
            livePaymentStatus = 'verified';
            liveSource = srv.verificationSource || liveSource;
          }
        }
      } catch {
        // ignore server fallback
      }

      setResult({
        id: snap.id,
        ...data,
        paymentStatus: livePaymentStatus,
        verificationSource: liveSource,
      });
    } catch {
      setError('Gagal mengambil status pesanan.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cek Status Pesanan"
    >
      <div className="bg-white border border-zinc-200 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-zinc-900">Cek Status Pesanan &amp; Pembayaran</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pelacakan"
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            lookupOrder(orderIdInput);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={orderIdInput}
            onChange={(e) => setOrderIdInput(e.target.value)}
            placeholder="Tempel ID pesanan (contoh: ord_17...)"
            className="flex-1 px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[#EE4D2D]"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-900 text-white text-sm font-medium hover:bg-[#EE4D2D] transition-colors shrink-0"
          >
            <Search className="w-4 h-4" />
            <span>Cek</span>
          </button>
        </form>

        {recentOrders.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-zinc-500">Pesanan Terakhir di Perangkat Ini</div>
            <div className="flex flex-wrap gap-2">
              {recentOrders.slice(0, 4).map((ro) => (
                <button
                  key={ro.orderId}
                  type="button"
                  onClick={() => {
                    setOrderIdInput(ro.orderId);
                    lookupOrder(ro.orderId);
                  }}
                  className="px-2.5 py-1 rounded-md border border-zinc-200 bg-zinc-50 text-xs font-mono-tabular text-zinc-700 hover:border-[#EE4D2D] hover:text-[#EE4D2D]"
                >
                  #{ro.orderNumber}
                </button>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {result && (
          <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-zinc-500">No. Pesanan</span>
              <span className="font-mono-tabular font-bold text-zinc-900">#{result.orderNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Total Pembayaran</span>
              <span className="font-mono-tabular font-semibold text-zinc-900">
                {formatRupiah(result.totalAmount)} ({result.paymentMethod})
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-zinc-500">Verifikasi Pembayaran</span>
              {result.paymentStatus === 'verified' ? (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Lunas Terverifikasi</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Menunggu Pembayaran</span>
                </span>
              )}
            </div>
            <div className="flex justify-between pt-2 border-t border-zinc-200">
              <span className="text-zinc-500">Status Pengiriman</span>
              <span className="font-semibold text-zinc-900">
                {ORDER_STATUS_LABELS[result.orderStatus] || result.orderStatus}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
