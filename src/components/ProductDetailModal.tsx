import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Package, Play, Plus, ShoppingBag, X } from 'lucide-react';
import { Product } from '../lib/types';
import { formatRupiah } from '../lib/paymentUtils';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (product: Product, variant: string, qty: number, openCheckout?: boolean) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onAddToCart,
}) => {
  const [selectedVariant, setSelectedVariant] = useState('');
  const [qty, setQty] = useState(1);
  const [mediaMode, setMediaMode] = useState<'image' | 'video'>('image');
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  const galleryImages = useMemo(() => {
    if (!product) return [];
    const raw =
      product.imageUrls && product.imageUrls.length > 0
        ? product.imageUrls
        : product.imageUrl
        ? [product.imageUrl]
        : [];
    const unique = Array.from(new Set(raw.filter(Boolean)));
    return unique.slice(0, 5);
  }, [product]);

  useEffect(() => {
    if (product) {
      setSelectedVariant(product.variants[0] || '');
      setQty(1);
      setMediaMode('image');
      setActiveImageIdx(0);
      setImgFailed(false);
    }
  }, [product]);

  if (!product) return null;

  const activeImageUrl = galleryImages[activeImageIdx] || product.imageUrl;

  const outOfStock = product.stock <= 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
    >
      <div className="bg-white border border-zinc-200 rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-xl my-auto">
        <div className="sticky top-0 z-10 bg-white flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-zinc-200">
          <div className="text-xs font-medium text-zinc-500 truncate">
            {product.category}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="tabular-nums">Berat {product.weightGrams}g</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail produk"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2">
          {/* Media column (up to 5 photos + 1 video) */}
          <div className="bg-zinc-50 p-4 sm:p-6 flex flex-col gap-3 border-b md:border-b-0 md:border-r border-zinc-200">
            <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-zinc-100 border border-zinc-200">
              {mediaMode === 'video' && product.videoUrl ? (
                <video
                  src={product.videoUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-cover bg-black"
                />
              ) : !imgFailed && activeImageUrl ? (
                <>
                  <img
                    src={activeImageUrl}
                    alt={`${product.name} - Foto ${activeImageIdx + 1}`}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                  {galleryImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Foto sebelumnya"
                        onClick={() => {
                          setImgFailed(false);
                          setActiveImageIdx((prev) =>
                            prev === 0 ? galleryImages.length - 1 : prev - 1
                          );
                        }}
                        className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 text-zinc-800 shadow flex items-center justify-center hover:bg-white"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Foto berikutnya"
                        onClick={() => {
                          setImgFailed(false);
                          setActiveImageIdx((prev) => (prev + 1) % galleryImages.length);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 text-zinc-800 shadow flex items-center justify-center hover:bg-white"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-zinc-900/75 text-white text-[11px] font-mono-tabular">
                        {activeImageIdx + 1}/{galleryImages.length}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-zinc-400">
                  <Package className="w-10 h-10 mb-2 stroke-[1.5]" />
                  <span className="text-xs">{product.name}</span>
                </div>
              )}
            </div>

            {(galleryImages.length > 1 || product.videoUrl) && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {galleryImages.map((url, idx) => {
                  const selected = mediaMode === 'image' && activeImageIdx === idx;
                  return (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      onClick={() => {
                        setMediaMode('image');
                        setImgFailed(false);
                        setActiveImageIdx(idx);
                      }}
                      aria-label={`Lihat foto ${idx + 1}`}
                      className={`w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 bg-white transition-all ${
                        selected
                          ? 'border-[#EE4D2D] ring-1 ring-[#EE4D2D]'
                          : 'border-zinc-200 opacity-80 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={url}
                        alt={`${product.name} thumbnail ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  );
                })}

                {product.videoUrl && (
                  <button
                    type="button"
                    onClick={() => setMediaMode('video')}
                    aria-label="Putar video produk"
                    className={`w-14 h-14 rounded-lg border-2 shrink-0 flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-all ${
                      mediaMode === 'video'
                        ? 'border-[#EE4D2D] bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-zinc-900/90 text-white opacity-85 hover:opacity-100'
                    }`}
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Video</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Contiguous purchase module */}
          <div className="p-6 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div>
                <h2 id="pdp-title" className="text-xl font-bold text-zinc-900 leading-snug">
                  {product.name}
                </h2>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-zinc-500">
                  <span className="tabular-nums">Terjual {product.soldCount}</span>
                  <span aria-hidden="true">·</span>
                  <span className={`tabular-nums font-medium ${outOfStock ? 'text-red-600' : 'text-zinc-700'}`}>
                    {outOfStock ? 'Stok Habis' : `Tersedia ${product.stock} unit`}
                  </span>
                </div>
              </div>

              <div className="py-3 border-y border-zinc-100">
                {product.originalPrice > product.price && (
                  <div className="text-xs text-zinc-400 line-through font-mono-tabular">
                    {formatRupiah(product.originalPrice)}
                  </div>
                )}
                <div className="text-2xl font-bold text-[#EE4D2D] font-mono-tabular">
                  {formatRupiah(product.price)}
                </div>
              </div>

              {product.variants.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-zinc-700">Pilih Varian</div>
                  <div className="flex flex-wrap gap-2">
                    {product.variants.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setSelectedVariant(v)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          selectedVariant === v
                            ? 'border-[#EE4D2D] bg-[#EE4D2D]/5 text-[#EE4D2D]'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-zinc-700">Deskripsi Produk</div>
                <p className="text-sm text-zinc-600 leading-relaxed whitespace-pre-line">
                  {product.description}
                </p>
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-zinc-200">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-700">Jumlah Beli</span>
                <div className="inline-flex items-center border border-zinc-200 rounded-lg">
                  <button
                    type="button"
                    disabled={qty <= 1 || outOfStock}
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    aria-label="Kurangi jumlah"
                    className="p-2 text-zinc-600 hover:text-zinc-900 disabled:opacity-40"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-10 text-center text-sm font-semibold font-mono-tabular">
                    {outOfStock ? 0 : qty}
                  </span>
                  <button
                    type="button"
                    disabled={qty >= product.stock || outOfStock}
                    onClick={() => setQty((q) => Math.min(product.stock, q + 1))}
                    aria-label="Tambah jumlah"
                    className="p-2 text-zinc-600 hover:text-zinc-900 disabled:opacity-40"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={() => {
                    onAddToCart(product, selectedVariant, qty, false);
                    onClose();
                  }}
                  className="px-4 py-2.5 rounded-lg border border-zinc-300 bg-white text-zinc-900 text-sm font-semibold hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap"
                >
                  + Keranjang
                </button>
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={() => {
                    onAddToCart(product, selectedVariant, qty, true);
                    onClose();
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#EE4D2D] text-white text-sm font-semibold hover:bg-[#D93E1F] disabled:opacity-50 whitespace-nowrap"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>Beli Langsung</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
