import React, { useState } from 'react';
import { Package, Play, Plus, ShoppingBag } from 'lucide-react';
import { Product } from '../lib/types';
import { formatRupiah } from '../lib/paymentUtils';

interface ProductCardProps {
  product: Product;
  onSelect: (product: Product) => void;
  onQuickAdd: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product, onSelect, onQuickAdd }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const outOfStock = product.stock <= 0;

  return (
    <article className="group bg-white border border-zinc-200 rounded-xl overflow-hidden flex flex-col transition-transform duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md">
      <button
        type="button"
        onClick={() => onSelect(product)}
        className="relative aspect-[4/3] w-full bg-zinc-100 overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EE4D2D]"
      >
        {!imgFailed && product.imageUrl ? (
          <img
            src={product.imageUrl}
            alt={product.name}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-100 text-zinc-400 p-4 text-center">
            <Package className="w-8 h-8 mb-2 stroke-[1.5]" />
            <span className="text-xs font-medium text-zinc-500 line-clamp-1">{product.name}</span>
          </div>
        )}

        <div className="absolute bottom-2 right-2 flex items-center gap-1">
          {product.imageUrls && product.imageUrls.length > 1 && (
            <span className="px-2 py-0.5 rounded-md bg-zinc-900/75 text-white text-[11px] font-medium font-mono-tabular backdrop-blur-xs">
              {product.imageUrls.length} Foto
            </span>
          )}
          {product.videoUrl && (
            <span
              aria-label="Produk memiliki video"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-900/75 text-white text-[11px] font-medium backdrop-blur-xs"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Video</span>
            </span>
          )}
        </div>

        {outOfStock && (
          <div className="absolute inset-0 bg-zinc-900/55 flex items-center justify-center">
            <span className="px-3 py-1 rounded-md bg-white text-zinc-900 text-xs font-semibold">
              Stok Habis
            </span>
          </div>
        )}
      </button>

      <div className="p-3 sm:p-4 flex flex-col flex-1 gap-2">
        <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-zinc-500 truncate">
          <span className="tabular-nums shrink-0">Stok {product.stock}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums truncate">Terjual {product.soldCount}</span>
        </div>

        <button
          type="button"
          onClick={() => onSelect(product)}
          className="text-left focus-visible:outline-none focus-visible:underline"
        >
          <h3 className="text-sm sm:text-[15px] font-semibold text-zinc-900 leading-snug line-clamp-2 min-h-[2.5rem] sm:min-h-[2.625rem]">
            {product.name}
          </h3>
        </button>

        <div className="mt-auto pt-2 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 border-t border-zinc-100">
          <div className="min-w-0">
            {product.originalPrice > product.price && (
              <div className="text-[11px] sm:text-xs text-zinc-400 line-through font-mono-tabular truncate">
                {formatRupiah(product.originalPrice)}
              </div>
            )}
            <div className="text-sm sm:text-base font-bold text-[#EE4D2D] font-mono-tabular truncate">
              {formatRupiah(product.price)}
            </div>
          </div>

          <button
            type="button"
            disabled={outOfStock}
            onClick={() => onQuickAdd(product)}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EE4D2D] ${
              outOfStock
                ? 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
                : 'bg-zinc-900 text-white hover:bg-[#EE4D2D]'
            }`}
          >
            {outOfStock ? (
              <>
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Habis</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>Beli</span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
};
