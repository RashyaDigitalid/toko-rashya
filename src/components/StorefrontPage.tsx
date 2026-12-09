import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Lock,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CartItem,
  DEFAULT_STORE_SETTING,
  Product,
  STORE_CATEGORIES,
  StoreSetting,
} from '../lib/types';
import { STARTER_PRODUCTS } from '../lib/seedData';
import { ProductCard } from './ProductCard';
import { ProductDetailModal } from './ProductDetailModal';
import { CartDrawer } from './CartDrawer';
import { OrderTrackingModal } from './OrderTrackingModal';
import { formatRupiah } from '../lib/paymentUtils';

const CART_STORAGE_KEY = 'rashyastore_cart_v1';
const RECENT_ORDERS_KEY = 'rashyastore_recent_orders_v1';
const PRODUCTS_PER_PAGE = 6;

interface StorefrontPageProps {
  onOpenAdmin?: () => void;
}

export const StorefrontPage: React.FC<StorefrontPageProps> = ({ onOpenAdmin }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [previewStockOverride, setPreviewStockOverride] = useState<Record<string, number>>({});
  const [store, setStore] = useState<StoreSetting>(DEFAULT_STORE_SETTING);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Semua');
  const [sortBy, setSortBy] = useState<'popular' | 'price_asc' | 'price_desc'>('popular');
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartInitialStep, setCartInitialStep] = useState<'cart' | 'checkout'>('cart');
  const [trackingOpen, setTrackingOpen] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  const [recentOrders, setRecentOrders] = useState<Array<{ orderId: string; orderNumber: string }>>(
    () => {
      try {
        const saved = localStorage.getItem(RECENT_ORDERS_KEY);
        return saved ? (JSON.parse(saved) as Array<{ orderId: string; orderNumber: string }>) : [];
      } catch {
        return [];
      }
    }
  );

  const [cartNotice, setCartNotice] = useState<string>('');

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CART_STORAGE_KEY) return;
      try {
        setCart(e.newValue ? (JSON.parse(e.newValue) as CartItem[]) : []);
      } catch {
        // ignore malformed external value
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    let active = true;
    getDoc(doc(db, 'storeSettings', 'public'))
      .then((snap) => {
        if (active && snap.exists()) {
          setStore({ ...DEFAULT_STORE_SETTING, ...(snap.data() as StoreSetting) });
        }
      })
      .catch(() => {
        // Fallback to defaults if not configured yet
      });
    return () => {
      active = false;
    };
  }, []);

  // Sync dynamic SEO title, canonical link, and meta tags when store settings load
  useEffect(() => {
    const title = `${store.storeName} — Toko Kelontong, Sembako & Kebutuhan Harian`;
    document.title = title;
    const desc = `${store.storeTagline} Pesan mudah lewat COD, Transfer Bank, atau QRIS ke WhatsApp ${store.storeName}.`.slice(
      0,
      160
    );
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    const heroImageAbs = `${window.location.origin}/src/assets/images/hero_kelontong_store_1796704649212.jpg`;

    const upsertMeta = (attrName: 'name' | 'property', attrVal: string, content: string) => {
      let el = document.querySelector(`meta[${attrName}="${attrVal}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attrName, attrVal);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    upsertMeta('name', 'robots', 'index, follow');
    upsertMeta('name', 'description', desc);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', desc);
    upsertMeta('property', 'og:site_name', store.storeName);
    upsertMeta('property', 'og:image', heroImageAbs);
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', desc);
    upsertMeta('name', 'twitter:image', heroImageAbs);

    let canonicalEl = document.querySelector('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);
  }, [store.storeName, store.storeTagline]);

  useEffect(() => {
    const q = query(collection(db, 'products'), where('isActive', '==', true), limit(80));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Product[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Product, 'id'>),
        }));
        setProducts(list);
        setLoadingProducts(false);
      },
      (error) => {
        setLoadingProducts(false);
        handleFirestoreError(error, OperationType.LIST, 'products');
      }
    );
    return unsubscribe;
  }, []);

  const isPreviewMode = !loadingProducts && products.length === 0;

  const displayProducts = useMemo<Product[]>(() => {
    if (products.length > 0) return products;
    if (loadingProducts) return [];
    return STARTER_PRODUCTS.map((p, idx) => {
      const id = `preview_${idx + 1}`;
      const used = previewStockOverride[id] || 0;
      return {
        ...p,
        id,
        stock: Math.max(0, p.stock - used),
        soldCount: p.soldCount + used,
      };
    });
  }, [products, loadingProducts, previewStockOverride]);

  // Keep persisted local cart synchronized with latest stock & price updates
  useEffect(() => {
    if (loadingProducts || displayProducts.length === 0) return;
    setCart((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next: CartItem[] = [];
      for (const item of prev) {
        const live = displayProducts.find((p) => p.id === item.productId);
        if (!live || live.stock <= 0) {
          changed = true;
          continue;
        }
        const clampedQty = Math.min(item.quantity, live.stock);
        if (
          clampedQty !== item.quantity ||
          live.stock !== item.maxStock ||
          live.price !== item.price ||
          live.imageUrl !== item.imageUrl
        ) {
          changed = true;
          next.push({
            ...item,
            quantity: clampedQty,
            maxStock: live.stock,
            price: live.price,
            imageUrl: live.imageUrl,
          });
        } else {
          next.push(item);
        }
      }
      return changed ? next : prev;
    });
  }, [displayProducts, loadingProducts]);

  const categories = useMemo(() => {
    const set = new Set<string>(['Semua', ...STORE_CATEGORIES]);
    displayProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [displayProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = displayProducts.filter((p) => {
      const catOk = selectedCategory === 'Semua' || p.category === selectedCategory;
      const searchOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return catOk && searchOk;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return a.price - b.price;
      if (sortBy === 'price_desc') return b.price - a.price;
      return (b.soldCount || 0) - (a.soldCount || 0);
    });
  }, [displayProducts, searchQuery, selectedCategory, sortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * PRODUCTS_PER_PAGE;
    return filteredProducts.slice(start, start + PRODUCTS_PER_PAGE);
  }, [filteredProducts, safePage]);

  const goToPage = (page: number) => {
    const target = Math.max(1, Math.min(totalPages, page));
    setCurrentPage(target);
    const el = document.getElementById('katalog');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleAddToCart = (
    product: Product,
    variant = product.variants[0] || '',
    qty = 1,
    openCheckout = false
  ) => {
    if (product.stock <= 0) return;
    setCart((prev) => {
      const idx = prev.findIndex(
        (i) => i.productId === product.id && i.variant === variant
      );
      if (idx > -1) {
        const next = [...prev];
        const newQty = Math.min(product.stock, next[idx].quantity + qty);
        next[idx] = { ...next[idx], quantity: newQty, maxStock: product.stock, price: product.price };
        return next;
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          price: product.price,
          imageUrl: product.imageUrl,
          variant,
          quantity: Math.min(product.stock, qty),
          maxStock: product.stock,
        },
      ];
    });
    if (openCheckout) {
      setCartInitialStep('checkout');
      setCartOpen(true);
    } else {
      setCartNotice(`${product.name} masuk keranjang`);
    }
  };

  useEffect(() => {
    if (!cartNotice) return;
    const timer = window.setTimeout(() => setCartNotice(''), 2600);
    return () => window.clearTimeout(timer);
  }, [cartNotice]);

  const handleUpdateQty = (productId: string, variant: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId === productId && item.variant === variant) {
            const nextQty = Math.min(item.maxStock, item.quantity + delta);
            return nextQty <= 0 ? null : { ...item, quantity: nextQty };
          }
          return item;
        })
        .filter((x): x is CartItem => x !== null)
    );
  };

  const handleRemoveItem = (productId: string, variant: string) => {
    setCart((prev) =>
      prev.filter((item) => !(item.productId === productId && item.variant === variant))
    );
  };

  const handleOrderCompleted = (
    orderId: string,
    orderNumber: string,
    orderedItems?: CartItem[]
  ) => {
    if (orderedItems && isPreviewMode) {
      setPreviewStockOverride((prev) => {
        const next = { ...prev };
        for (const item of orderedItems) {
          if (item.productId.startsWith('preview_')) {
            next[item.productId] = (next[item.productId] || 0) + item.quantity;
          }
        }
        return next;
      });
    }
    const updated = [{ orderId, orderNumber }, ...recentOrders].slice(0, 8);
    setRecentOrders(updated);
    try {
      localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-zinc-900 overflow-x-hidden">
      {/* Strictly 3-zone Top Bar Contract, safe on 360px phones */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-zinc-200">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-8">
          <a
            href="#top"
            className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-900 whitespace-nowrap truncate min-w-0"
          >
            {store.storeName}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
            <a
              href="#katalog"
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Daftar Barang
            </a>
            <a
              href="#kategori"
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Kategori
            </a>
            <a
              href="#cara-pesan"
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Cara Belanja
            </a>
            <a
              href="#faq"
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
            <button
              type="button"
              onClick={() => setTrackingOpen(true)}
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Cek Pesanan
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setCartInitialStep('cart');
                setCartOpen(true);
              }}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-lg bg-[#EE4D2D] text-white text-xs font-semibold hover:bg-[#D93E1F] transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Keranjang</span>
              <span className="font-mono-tabular">({cartCount})</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Top Real-Time Search Strip */}
        <section className="bg-white border-b border-zinc-200">
          <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2.5 sm:py-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const el = document.getElementById('katalog');
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Cari produk di Rashya Store"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari sembako, buah, frozen food, alat dapur, atau alat tulis..."
                  className="w-full pl-9 pr-9 py-2 sm:py-2.5 text-sm bg-zinc-50 border border-zinc-300 rounded-lg text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#EE4D2D]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus kata pencarian"
                    className="p-1 text-zinc-400 hover:text-zinc-700 absolute right-2 top-1/2 -translate-y-1/2"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="px-4 py-2 sm:py-2.5 rounded-lg bg-zinc-900 text-white text-xs sm:text-sm font-semibold hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                Cari
              </button>
            </form>
            {searchQuery.trim() && (
              <div className="mt-1.5 flex items-center justify-between text-xs text-zinc-500">
                <span className="tabular-nums">
                  Ditemukan <strong className="text-zinc-900">{filteredProducts.length}</strong> barang untuk &quot;{searchQuery.trim()}&quot;
                </span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-[#EE4D2D] font-medium hover:underline"
                >
                  Reset pencarian
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Section 1: Compact Hero Banner */}
        <section className="border-b border-zinc-200 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-3">
              <div className="text-xs font-medium text-zinc-500">
                {store.cityName}
                <span className="mx-2" aria-hidden="true">·</span>
                <span>Bisa Belanja Langsung Tanpa Login</span>
              </div>

              <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-zinc-900 leading-snug [text-wrap:balance]">
                Belanja sembako dan kebutuhan harian mudah dari rumah.
              </h1>

              <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed max-w-xl">
                {store.storeTagline} Pilih barang yang Anda butuhkan, bayar lewat COD, Transfer
                Bank, atau QRIS, lalu pesanan langsung terkirim ke WhatsApp kami.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <a
                  href="#katalog"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#EE4D2D] text-white text-xs sm:text-sm font-semibold hover:bg-[#D93E1F] transition-colors whitespace-nowrap"
                >
                  <span>Lihat Daftar Barang</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setTrackingOpen(true)}
                  className="px-4 py-2.5 rounded-lg border border-zinc-300 bg-white text-zinc-800 text-xs sm:text-sm font-semibold hover:bg-zinc-50 transition-colors whitespace-nowrap"
                >
                  Cek Pesanan
                </button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="h-full min-h-[160px] max-h-[220px] rounded-xl overflow-hidden border border-zinc-200 bg-zinc-100">
                <img
                  src="/src/assets/images/hero_kelontong_store_1796704649212.jpg"
                  alt="Rak barang toko kelontong Rashya Store"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Categories & Product Grid */}
        <section id="katalog" className="max-w-6xl mx-auto px-3 sm:px-6 py-6 sm:py-8 space-y-4 sm:space-y-5">
          <div id="kategori" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div>
              <h2 className="text-lg sm:text-2xl font-bold text-zinc-900">Daftar Barang</h2>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                {searchQuery.trim()
                  ? `Menampilkan hasil untuk "${searchQuery.trim()}"${selectedCategory !== 'Semua' ? ` di kategori ${selectedCategory}` : ''}.`
                  : 'Klik barang untuk lihat keterangan lengkap, atau klik + Beli untuk masuk keranjang.'}
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <div className="relative flex items-center">
                <SlidersHorizontal className="w-4 h-4 text-zinc-400 absolute left-3 pointer-events-none" />
                <select
                  aria-label="Urutkan barang"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as 'popular' | 'price_asc' | 'price_desc')
                  }
                  className="pl-9 pr-8 py-2 text-sm bg-white border border-zinc-300 rounded-lg text-zinc-800 focus:outline-none focus:ring-2 focus:ring-[#EE4D2D]"
                >
                  <option value="popular">Paling Laris</option>
                  <option value="price_asc">Harga Termurah</option>
                  <option value="price_desc">Harga Termahal</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === cat
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:border-zinc-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {loadingProducts ? (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="bg-white border border-zinc-200 rounded-xl overflow-hidden animate-pulse"
                >
                  <div className="aspect-[4/3] bg-zinc-200" />
                  <div className="p-3 sm:p-4 space-y-3">
                    <div className="h-3 bg-zinc-200 rounded w-1/2" />
                    <div className="h-4 bg-zinc-200 rounded w-5/6" />
                    <div className="h-6 bg-zinc-200 rounded w-1/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="bg-white border border-zinc-200 rounded-2xl p-8 text-center space-y-3">
              <h3 className="text-base font-semibold text-zinc-900">
                {!searchQuery.trim() && selectedCategory !== 'Semua'
                  ? `Belum Ada Barang di Kategori "${selectedCategory}"`
                  : 'Barang Tidak Ditemukan'}
              </h3>
              <p className="text-sm text-zinc-500 max-w-md mx-auto">
                {!searchQuery.trim() && selectedCategory !== 'Semua'
                  ? 'Stok kategori ini belum ditambahkan. Silakan lihat kategori lain atau tampilkan semua barang.'
                  : 'Coba ketik kata kunci lain atau pilih kategori "Semua".'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('Semua');
                }}
                className="px-4 py-2 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
              >
                Tampilkan Semua Barang
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-6">
                {paginatedProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onSelect={setSelectedProduct}
                    onQuickAdd={(p) => handleAddToCart(p, p.variants[0] || '', 1, false)}
                  />
                ))}
              </div>

              {filteredProducts.length > 0 && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-zinc-200">
                  <div className="text-xs text-zinc-500 tabular-nums">
                    Halaman {safePage} dari {totalPages} · Menampilkan {paginatedProducts.length} dari{' '}
                    {filteredProducts.length} barang
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-center">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => goToPage(safePage - 1)}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      Sebelumnya
                    </button>
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => goToPage(pageNum)}
                        className={`w-8 h-8 rounded-lg text-xs font-semibold font-mono-tabular transition-colors ${
                          pageNum === safePage
                            ? 'bg-[#EE4D2D] text-white'
                            : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => goToPage(safePage + 1)}
                      className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                    >
                      Berikutnya
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section 3: How to Order */}
        <section id="cara-pesan" className="border-t border-zinc-200 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-5">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-zinc-900">Cara Belanja di {store.storeName}</h2>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                Mudah dan cepat tanpa perlu daftar akun.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
              <div className="p-4 sm:p-5 rounded-xl border border-zinc-200 bg-[#FAFAFA] space-y-1.5">
                <div className="text-xs font-semibold text-[#EE4D2D] font-mono-tabular">01. Pilih Barang</div>
                <h3 className="text-sm font-bold text-zinc-900">Masukkan ke Keranjang</h3>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Pilih barang dan jumlah yang diinginkan. Stok langsung berkurang otomatis saat Anda pesan.
                </p>
              </div>

              <div className="p-4 sm:p-5 rounded-xl border border-zinc-200 bg-[#FAFAFA] space-y-1.5">
                <div className="text-xs font-semibold text-[#EE4D2D] font-mono-tabular">02. Pilih Pembayaran</div>
                <h3 className="text-sm font-bold text-zinc-900">COD, Transfer, atau QRIS</h3>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Bisa bayar di tempat (COD), transfer bank, atau scan QRIS yang terverifikasi otomatis.
                </p>
              </div>

              <div className="p-4 sm:p-5 rounded-xl border border-zinc-200 bg-[#FAFAFA] space-y-1.5">
                <div className="text-xs font-semibold text-[#EE4D2D] font-mono-tabular">03. Kirim via WhatsApp</div>
                <h3 className="text-sm font-bold text-zinc-900">Langsung Diproses Toko</h3>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  Daftar barang, jumlah, dan total harga otomatis terkirim ke WhatsApp toko kami.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: FAQ (Tanya Jawab) */}
        <section id="faq" className="border-t border-zinc-200 bg-[#FAFAFA]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-5">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-zinc-900">
                Pertanyaan yang Sering Ditanyakan (FAQ)
              </h2>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                Informasi lengkap seputar belanja, pengantaran, dan pembayaran di {store.storeName}.
              </p>
            </div>

            <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-xl bg-white overflow-hidden">
              {[
                {
                  q: 'Apakah harus daftar akun atau login dulu untuk belanja?',
                  a: 'Tidak perlu. Siapa saja bisa langsung melihat barang, memasukkan ke keranjang, dan mengirim pesanan ke WhatsApp kami tanpa daftar atau login.',
                },
                {
                  q: 'Metode pembayaran apa saja yang diterima?',
                  a: `Anda bisa bayar lewat ${[
                    store.codEnabled ? 'COD (bayar tunai saat barang datang)' : null,
                    store.transferEnabled ? `Transfer Bank (${store.bankName})` : null,
                    store.qrisEnabled ? 'Scan QRIS' : null,
                  ]
                    .filter(Boolean)
                    .join(', ')}. Setelah selesai, konfirmasi pesanan langsung diarahkan ke WhatsApp toko.`,
                },
                {
                  q: 'Area mana saja yang bisa diantar dan berapa ongkos kirimnya?',
                  a: `${store.deliveryAreaNote} Tarif antar: Zona 1 (${store.zone1Label}) ${formatRupiah(
                    store.zone1Fee
                  )}, Zona 2 (${store.zone2Label}) ${formatRupiah(
                    store.zone2Fee
                  )}. Anda juga selalu bisa memilih Ambil Sendiri di Toko (Gratis).`,
                },
                {
                  q: 'Apakah ada minimal belanja untuk diantar atau gratis ongkir?',
                  a: `${
                    store.minOrderForDelivery > 0
                      ? `Minimal belanja untuk pengantaran kurir toko adalah ${formatRupiah(
                          store.minOrderForDelivery
                        )}. Jika belanja di bawah angka tersebut, Anda tetap bisa memilih Ambil Sendiri di Toko.`
                      : 'Tidak ada minimal belanja untuk pengantaran.'
                  }${
                    store.freeShippingMin > 0
                      ? ` Khusus belanja minimal ${formatRupiah(
                          store.freeShippingMin
                        )}, Anda otomatis mendapatkan Gratis Ongkos Kirim.`
                      : ''
                  }`,
                },
                {
                  q: 'Apakah stok barang langsung berkurang kalau saya pesan?',
                  a: 'Ya. Saat Anda klik Buat Pesanan, jumlah stok barang langsung berkurang otomatis sehingga tidak bentrok jika ada beberapa pembeli yang memesan di waktu yang bersamaan.',
                },
                {
                  q: 'Bagaimana cara mengecek status pesanan saya?',
                  a: 'Klik tombol "Cek Pesanan" di bagian atas atau bawah halaman untuk melihat status pembayaran dan pengiriman dari nomor pesanan Anda.',
                },
              ].map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      className="w-full px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-zinc-50 transition-colors"
                    >
                      <span className="text-xs sm:text-sm font-semibold text-zinc-900">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-4 sm:px-5 pb-4 text-xs sm:text-sm text-zinc-600 leading-relaxed">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-[#FAFAFA]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-500">
          <div>
            &copy; {new Date().getFullYear()} {store.storeName}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => setTrackingOpen(true)}
              className="hover:text-zinc-900 transition-colors"
            >
              Cek Status Pesanan
            </button>
            <a href="#katalog" className="hover:text-zinc-900 transition-colors">
              Kembali ke Atas
            </a>
            {onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-700 transition-colors"
              >
                <Lock className="w-3 h-3" />
                <span>Masuk Pemilik</span>
              </button>
            )}
          </div>
        </div>
      </footer>

      {cartCount > 0 && !cartOpen && (
        <div className="fixed bottom-3 left-3 right-3 sm:left-auto sm:right-6 sm:bottom-5 z-40 sm:w-auto">
          <div className="max-w-md sm:min-w-[340px] mx-auto bg-zinc-900 text-white rounded-xl shadow-xl border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-zinc-300 truncate">
                {cartNotice || `Keranjang tersimpan · ${cartCount} barang`}
              </div>
              <div className="text-sm font-bold font-mono-tabular text-white">
                {formatRupiah(cartSubtotal)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setCartInitialStep('checkout');
                setCartOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EE4D2D] text-white text-xs font-semibold hover:bg-[#D93E1F] transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Checkout ({cartCount})</span>
            </button>
          </div>
        </div>
      )}

      <ProductDetailModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <CartDrawer
        isOpen={cartOpen}
        initialStep={cartInitialStep}
        onClose={() => setCartOpen(false)}
        cart={cart}
        store={store}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={() => setCart([])}
        onOrderCompleted={handleOrderCompleted}
      />

      <OrderTrackingModal
        isOpen={trackingOpen}
        onClose={() => setTrackingOpen(false)}
        recentOrders={recentOrders}
      />
    </div>
  );
};
