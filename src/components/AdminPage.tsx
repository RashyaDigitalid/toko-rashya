import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  Lock,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Trash2,
  Upload,
  Video,
  Webhook,
} from 'lucide-react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  DEFAULT_STORE_SETTING,
  Order,
  OrderStatus,
  Product,
  STORE_CATEGORIES,
  StoreSetting,
} from '../lib/types';
import { STARTER_PRODUCTS } from '../lib/seedData';
import {
  convertAndUploadImageWebP,
  convertAndUploadVideoWebM,
  formatBytes,
} from '../lib/mediaConverter';
import { formatRupiah } from '../lib/paymentUtils';

type AdminTab = 'products' | 'orders' | 'settings' | 'integrations';

interface ProductFormState {
  id?: string;
  name: string;
  category: string;
  description: string;
  price: string;
  originalPrice: string;
  stock: string;
  soldCount: string;
  weightGrams: string;
  imageUrl: string;
  imageUrls: string[];
  videoUrl: string;
  variantsText: string;
  isActive: boolean;
  isFeatured: boolean;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  category: 'Sembako',
  description: '',
  price: '15000',
  originalPrice: '0',
  stock: '20',
  soldCount: '0',
  weightGrams: '500',
  imageUrl: '',
  imageUrls: [],
  videoUrl: '',
  variantsText: '',
  isActive: true,
  isFeatured: false,
};

interface AdminPageProps {
  onBackToStore: () => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({ onBackToStore }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authErrorCode, setAuthErrorCode] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [showLoginHelp, setShowLoginHelp] = useState(false);
  const [domainCopied, setDomainCopied] = useState(false);

  const [tab, setTab] = useState<AdminTab>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [adminPage, setAdminPage] = useState(1);
  const [orders, setOrders] = useState<Order[]>([]);
  const [storeForm, setStoreForm] = useState<StoreSetting>(DEFAULT_STORE_SETTING);

  const [showProductForm, setShowProductForm] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [savingProduct, setSavingProduct] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const [convertingImg, setConvertingImg] = useState(false);
  const [imgStats, setImgStats] = useState('');
  const [manualImgUrl, setManualImgUrl] = useState('');
  const [convertingQrisImg, setConvertingQrisImg] = useState(false);
  const [convertingVideo, setConvertingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoStats, setVideoStats] = useState('');

  const [integrationInfo, setIntegrationInfo] = useState<{
    whatsappProvider: string;
    whatsappApiReady: boolean;
    paymentWebhookProtected: boolean;
    webhookEndpoint: string;
  } | null>(null);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  useEffect(() => {
    document.title = 'Portal Admin — Rashya Store';
    let robotsEl = document.querySelector('meta[name="robots"]');
    if (!robotsEl) {
      robotsEl = document.createElement('meta');
      robotsEl.setAttribute('name', 'robots');
      document.head.appendChild(robotsEl);
    }
    robotsEl.setAttribute('content', 'noindex, nofollow');
  }, []);

  useEffect(() => {
    getRedirectResult(auth).catch((err) => {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      setAuthErrorCode(code);
      setAuthError(formatAuthError(err));
    });

    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (!u) {
        setIsAuthorized(false);
        setAuthReady(true);
        return;
      }

      if (u.emailVerified && u.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        setIsAuthorized(true);
        setAuthReady(true);
        return;
      }

      try {
        const adminSnap = await getDoc(doc(db, 'admins', u.uid));
        setIsAuthorized(adminSnap.exists() && Boolean(u.emailVerified));
      } catch {
        setIsAuthorized(false);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Load admin data once authorized
  useEffect(() => {
    if (!authReady || !isAuthorized || !user) return;

    const prodQ = query(collection(db, 'products'), limit(100));
    const unsubProd = onSnapshot(
      prodQ,
      (snap) => {
        setProducts(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'products')
    );

    const ordQ = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(50));
    const unsubOrd = onSnapshot(
      ordQ,
      (snap) => {
        setOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
    );

    getDoc(doc(db, 'storeSettings', 'public'))
      .then((snap) => {
        if (snap.exists()) {
          setStoreForm({ ...DEFAULT_STORE_SETTING, ...(snap.data() as StoreSetting) });
        }
      })
      .catch((err) => handleFirestoreError(err, OperationType.GET, 'storeSettings/public'));

    return () => {
      unsubProd();
      unsubOrd();
    };
  }, [authReady, isAuthorized, user]);

  // Sync server-verified webhook payments into Firestore & load integration status
  const syncVerifiedWebhooks = useCallback(async () => {
    if (!user || !isAuthorized) return;
    try {
      const idToken = await user.getIdToken();
      const [statusRes, verifiedRes] = await Promise.all([
        fetch('/api/admin/integration-status', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch('/api/payment/verified-list', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
      ]);

      if (statusRes.ok) {
        setIntegrationInfo(await statusRes.json());
      }

      if (verifiedRes.ok) {
        const { verified } = (await verifiedRes.json()) as {
          verified: Array<{ orderId: string; verificationSource: string }>;
        };
        for (const item of verified) {
          const matchingOrder = orders.find(
            (o) => o.id === item.orderId && o.paymentStatus !== 'verified'
          );
          if (matchingOrder) {
            const batch = writeBatch(db);
            batch.update(doc(db, 'orders', item.orderId), {
              paymentStatus: 'verified',
              verificationSource: item.verificationSource || 'webhook_auto',
              updatedAt: serverTimestamp(),
            });
            batch.update(doc(db, 'orderStatuses', item.orderId), {
              paymentStatus: 'verified',
              verificationSource: item.verificationSource || 'webhook_auto',
              updatedAt: serverTimestamp(),
            });
            await batch.commit();
          }
        }
      }
    } catch {
      // silent sync retry
    }
  }, [user, isAuthorized, orders]);

  useEffect(() => {
    if (isAuthorized) {
      syncVerifiedWebhooks();
    }
  }, [isAuthorized, syncVerifiedWebhooks]);

  const formatAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const msg = err instanceof Error ? err.message : String(err || '');

    if (code === 'auth/popup-closed-by-user' || msg.includes('auth/popup-closed-by-user')) {
      return 'Jendela login Google tertutup sebelum selesai. Klik tombol masuk sekali saja dan pilih akun Google Anda hingga selesai. Jika dibuka dari pratinjau/aplikasi lain dan tetap tertutup, buka halaman ini di tab browser baru lewat tombol di bawah.';
    }
    if (code === 'auth/popup-blocked' || msg.includes('auth/popup-blocked')) {
      return 'Pop-up login diblokir oleh browser Anda. Mohon izinkan pop-up untuk situs ini atau buka di tab browser baru lewat tombol di bawah.';
    }
    if (code === 'auth/cancelled-popup-request' || msg.includes('auth/cancelled-popup-request')) {
      return 'Permintaan login sebelumnya dibatalkan karena tombol ditekan berulang kali. Tunggu sebentar lalu tekan sekali saja.';
    }
    if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
      return 'Domain situs ini belum terdaftar di pengaturan Authorized Domains Firebase Authentication.';
    }
    if (code === 'auth/network-request-failed' || msg.includes('auth/network-request-failed')) {
      return 'Koneksi internet terputus saat membuka login Google. Periksa jaringan Anda lalu coba lagi.';
    }
    return msg || 'Gagal masuk dengan Google.';
  };

  const handleGoogleSignIn = async () => {
    if (signingIn) return;
    setAuthError('');
    setAuthErrorCode('');
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      setAuthErrorCode(code);
      setAuthError(formatAuthError(err));
      if (code === 'auth/unauthorized-domain') {
        setShowLoginHelp(true);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    if (signingIn) return;
    setAuthError('');
    setAuthErrorCode('');
    setSigningIn(true);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      setAuthErrorCode(code);
      setAuthError(formatAuthError(err));
      setSigningIn(false);
    }
  };

  const handleSeedStarterData = async () => {
    if (products.length > 0 || seeding) return;
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      STARTER_PRODUCTS.forEach((p, idx) => {
        const id = `prod_awal_${idx + 1}`;
        batch.set(doc(db, 'products', id), {
          ...p,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      batch.set(doc(db, 'storeSettings', 'public'), {
        ...DEFAULT_STORE_SETTING,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      notify('5 produk contoh dan pengaturan awal toko berhasil dimuat.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products');
    } finally {
      setSeeding(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !user) return;

    const remainingSlots = Math.max(0, 5 - form.imageUrls.length);
    if (remainingSlots === 0) {
      setImgStats('Maksimal 5 foto produk sudah terisi.');
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    setConvertingImg(true);
    setImgStats(`Mengonversi ${toProcess.length} foto ke WebP...`);
    try {
      const idToken = await user.getIdToken();
      const uploadedUrls: string[] = [];
      let totalOrig = 0;
      let totalConv = 0;

      for (const file of toProcess) {
        const result = await convertAndUploadImageWebP(file, idToken);
        uploadedUrls.push(result.url);
        totalOrig += result.originalBytes;
        totalConv += result.convertedBytes;
      }

      setForm((prev) => {
        const nextUrls = Array.from(new Set([...prev.imageUrls, ...uploadedUrls])).slice(0, 5);
        return {
          ...prev,
          imageUrls: nextUrls,
          imageUrl: nextUrls[0] || prev.imageUrl,
        };
      });

      const pctSaved = Math.max(
        0,
        Math.round((1 - totalConv / Math.max(1, totalOrig)) * 100)
      );
      setImgStats(
        `${uploadedUrls.length} foto terkonversi ke WebP: ${formatBytes(
          totalOrig
        )} -> ${formatBytes(totalConv)} (hemat ${pctSaved}%)`
      );
    } catch (err) {
      setImgStats(err instanceof Error ? err.message : 'Gagal mengonversi gambar.');
    } finally {
      setConvertingImg(false);
    }
  };

  const handleAddManualImageUrl = () => {
    const url = manualImgUrl.trim();
    if (!url) return;
    if (form.imageUrls.length >= 5) {
      notify('Maksimal 5 foto produk.');
      return;
    }
    setForm((prev) => {
      const nextUrls = Array.from(new Set([...prev.imageUrls, url])).slice(0, 5);
      return {
        ...prev,
        imageUrls: nextUrls,
        imageUrl: nextUrls[0] || '',
      };
    });
    setManualImgUrl('');
  };

  const handleRemoveProductImage = (idx: number) => {
    setForm((prev) => {
      const nextUrls = prev.imageUrls.filter((_, i) => i !== idx);
      return {
        ...prev,
        imageUrls: nextUrls,
        imageUrl: nextUrls[0] || '',
      };
    });
  };

  const handleSetCoverImage = (idx: number) => {
    setForm((prev) => {
      if (idx <= 0 || idx >= prev.imageUrls.length) return prev;
      const picked = prev.imageUrls[idx];
      const nextUrls = [picked, ...prev.imageUrls.filter((_, i) => i !== idx)];
      return {
        ...prev,
        imageUrls: nextUrls,
        imageUrl: nextUrls[0] || '',
      };
    });
  };

  const handleQrisImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    setConvertingQrisImg(true);
    try {
      const idToken = await user.getIdToken();
      const result = await convertAndUploadImageWebP(file, idToken);
      setStoreForm((prev) => ({ ...prev, qrisImageUrl: result.url }));
      notify('Foto QRIS toko berhasil diunggah.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gagal mengunggah foto QRIS.');
    } finally {
      setConvertingQrisImg(false);
    }
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    setConvertingVideo(true);
    setVideoProgress(0);
    setVideoStats('Mengompresi video ke format ringan WebM...');
    try {
      const idToken = await user.getIdToken();
      const result = await convertAndUploadVideoWebM(file, idToken, setVideoProgress);
      setForm((prev) => ({ ...prev, videoUrl: result.url }));
      setVideoStats(
        `Video siap (${result.mimeType}): ${formatBytes(result.originalBytes)} -> ${formatBytes(
          result.convertedBytes
        )}`
      );
    } catch (err) {
      setVideoStats(err instanceof Error ? err.message : 'Gagal mengonversi video.');
    } finally {
      setConvertingVideo(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = form.name.trim().slice(0, 140);
    if (cleanName.length < 2) {
      notify('Nama barang minimal 2 huruf.');
      return;
    }

    const cleanImages = Array.from(
      new Set(
        (form.imageUrls.length > 0 ? form.imageUrls : [form.imageUrl])
          .map((u) => u.trim().slice(0, 500))
          .filter(Boolean)
      )
    ).slice(0, 5);

    if (cleanImages.length === 0) {
      notify('Unggah minimal 1 foto produk WebP atau isi URL foto terlebih dahulu.');
      return;
    }

    setSavingProduct(true);
    try {
      const variants = form.variantsText
        .split(',')
        .map((v) => v.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 10);

      const payload = {
        name: cleanName,
        category: form.category.trim().slice(0, 50) || 'Sembako',
        description: form.description.trim().slice(0, 2000) || '-',
        price: Math.max(0, Math.round(Number(form.price) || 0)),
        originalPrice: Math.max(0, Math.round(Number(form.originalPrice) || 0)),
        stock: Math.max(0, Math.round(Number(form.stock) || 0)),
        soldCount: Math.max(0, Math.round(Number(form.soldCount) || 0)),
        weightGrams: Math.max(0, Math.round(Number(form.weightGrams) || 100)),
        imageUrl: cleanImages[0],
        imageUrls: cleanImages,
        videoUrl: form.videoUrl.trim().slice(0, 500),
        variants,
        isActive: form.isActive,
        isFeatured: form.isFeatured,
        updatedAt: serverTimestamp(),
      };

      if (form.id) {
        await updateDoc(doc(db, 'products', form.id), payload);
        notify('Produk berhasil diperbarui.');
      } else {
        const newId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'products', newId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        notify('Produk baru berhasil ditambahkan ke etalase.');
      }
      setShowProductForm(false);
      setForm(EMPTY_FORM);
      setManualImgUrl('');
      setImgStats('');
      setVideoStats('');
    } catch (err) {
      notify(err instanceof Error ? `Gagal menyimpan produk: ${err.message}` : 'Gagal menyimpan produk.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (id: string, name: string) => {
    try {
      await deleteDoc(doc(db, 'products', id));
      notify(`Produk "${name}" dihapus.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${id}`);
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, newStatus: OrderStatus) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', orderId), {
        orderStatus: newStatus,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'orderStatuses', orderId), {
        orderStatus: newStatus,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      notify('Status pengiriman pesanan diperbarui.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  const handleVerifyOrder = async (order: Order, viaWebhookTest: boolean) => {
    if (!user) return;
    try {
      if (viaWebhookTest) {
        const idToken = await user.getIdToken();
        await fetch('/api/admin/test-webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            orderId: order.id,
            orderNumber: order.orderNumber,
            amount: order.totalAmount,
            paymentMethod: order.paymentMethod,
            ownerWhatsapp: storeForm.whatsappNumber,
            customerPhone: order.customerPhone,
          }),
        });
      }

      const source = viaWebhookTest ? 'webhook_auto' : 'admin_manual';
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        paymentStatus: 'verified',
        verificationSource: source,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'orderStatuses', order.id), {
        paymentStatus: 'verified',
        verificationSource: source,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      notify(
        viaWebhookTest
          ? `Webhook otomatis memverifikasi pesanan #${order.orderNumber}!`
          : `Pembayaran pesanan #${order.orderNumber} ditandai lunas.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanStoreName = storeForm.storeName.trim().slice(0, 80);
    if (cleanStoreName.length < 2) {
      notify('Nama toko minimal 2 huruf.');
      return;
    }
    const cleanWa = storeForm.whatsappNumber.replace(/[^0-9]/g, '');
    if (cleanWa.length < 8 || cleanWa.length > 20) {
      notify('Nomor WhatsApp toko harus 8–20 digit angka (contoh: 6281234567890).');
      return;
    }

    setSavingSettings(true);
    try {
      const zone1Fee = Math.max(0, Math.round(Number(storeForm.zone1Fee) || 0));
      const zone2Fee = Math.max(0, Math.round(Number(storeForm.zone2Fee) || 0));
      await setDoc(doc(db, 'storeSettings', 'public'), {
        storeName: cleanStoreName,
        storeTagline: storeForm.storeTagline.trim().slice(0, 160),
        whatsappNumber: cleanWa,
        cityName: storeForm.cityName.trim().slice(0, 60),
        bankName: storeForm.bankName.trim().slice(0, 60),
        bankAccountNumber: storeForm.bankAccountNumber.trim().slice(0, 40),
        bankAccountHolder: storeForm.bankAccountHolder.trim().slice(0, 80),
        qrisPayloadBase: storeForm.qrisPayloadBase.trim().slice(0, 512),
        qrisImageUrl: (storeForm.qrisImageUrl || '').trim().slice(0, 500),
        qrisMerchantName: storeForm.qrisMerchantName.trim().slice(0, 80),
        codEnabled: Boolean(storeForm.codEnabled),
        transferEnabled: Boolean(storeForm.transferEnabled),
        qrisEnabled: Boolean(storeForm.qrisEnabled),
        flatShippingFee: zone1Fee,
        freeShippingMin: Math.max(0, Math.round(Number(storeForm.freeShippingMin) || 0)),
        deliveryAreaNote:
          storeForm.deliveryAreaNote.trim().slice(0, 200) ||
          DEFAULT_STORE_SETTING.deliveryAreaNote,
        minOrderForDelivery: Math.max(
          0,
          Math.round(Number(storeForm.minOrderForDelivery) || 0)
        ),
        zone1Label: storeForm.zone1Label.trim().slice(0, 80) || DEFAULT_STORE_SETTING.zone1Label,
        zone1Fee,
        zone2Label: storeForm.zone2Label.trim().slice(0, 80) || DEFAULT_STORE_SETTING.zone2Label,
        zone2Fee,
        updatedAt: serverTimestamp(),
      });
      notify('Pengaturan toko, zona ongkir, dan metode pembayaran tersimpan.');
    } catch (err) {
      notify(err instanceof Error ? `Gagal menyimpan pengaturan: ${err.message}` : 'Gagal menyimpan pengaturan.');
    } finally {
      setSavingSettings(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-6">
        <div className="text-sm text-zinc-500">Memeriksa sesi pengelola toko...</div>
      </div>
    );
  }

  if (!user) {
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
    const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
    const firebaseDomainsUrl =
      'https://console.firebase.google.com/project/upbeat-mantra-p1ttq/authentication/settings';

    const copyCurrentDomain = async () => {
      if (!currentHost) return;
      try {
        await navigator.clipboard.writeText(currentHost);
        setDomainCopied(true);
        setTimeout(() => setDomainCopied(false), 2000);
      } catch {
        // ignore clipboard failure
      }
    };

    return (
      <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white border border-zinc-200 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-zinc-900">Portal Pengelola Toko</h1>
            <p className="text-sm text-zinc-600 leading-relaxed">
              Halaman ini terpisah dari etalase publik dan hanya dapat diakses oleh pemilik toko
              terverifikasi (<strong className="text-zinc-900">{ADMIN_EMAIL}</strong>) untuk input
              produk WebP/Video dan kelola pesanan.
            </p>
          </div>
          {authError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed space-y-2">
              <p>{authError}</p>
            </div>
          )}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={signingIn}
              onClick={handleGoogleSignIn}
              className="w-full py-3 px-4 rounded-lg bg-[#EE4D2D] text-white text-sm font-semibold hover:bg-[#D93E1F] disabled:opacity-60 transition-colors"
            >
              {signingIn
                ? 'Membuka Login Google...'
                : 'Masuk dengan Akun Google Pemilik'}
            </button>
            {(isInIframe || authError) && (
              <a
                href="/admin"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg border border-zinc-300 bg-white text-zinc-800 text-xs font-semibold hover:bg-zinc-50 transition-colors"
              >
                <span>Buka Login di Tab Browser Baru</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {!isInIframe && authError && authErrorCode !== 'auth/unauthorized-domain' && (
              <button
                type="button"
                disabled={signingIn}
                onClick={handleGoogleRedirectSignIn}
                className="w-full py-2.5 px-4 rounded-lg border border-zinc-300 bg-zinc-50 text-zinc-800 text-xs font-semibold hover:bg-zinc-100 disabled:opacity-60 transition-colors"
              >
                Coba Login Alternatif (Tanpa Pop-up)
              </button>
            )}
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowLoginHelp((v) => !v)}
              className="text-xs font-semibold text-zinc-600 hover:text-zinc-900 underline underline-offset-2"
            >
              {showLoginHelp
                ? 'Tutup panduan login setelah deploy'
                : 'Jika gagal login setelah push GitHub / pindah domain?'}
            </button>

            {(showLoginHelp || authErrorCode === 'auth/unauthorized-domain') && (
              <div className="mt-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-zinc-700 space-y-2.5 leading-relaxed">
                <div className="font-semibold text-zinc-900">
                  Cara Mengaktifkan Login di Domain Baru (1 Kali Saja)
                </div>
                <p>
                  Jika web dipindah ke domain baru seperti{' '}
                  <strong className="text-zinc-900">rashyastore.digitale.my.id</strong> (dari
                  GitHub/VPS/hosting sendiri), Google memblokir login sampai domain tersebut
                  didaftarkan 1 kali:
                </p>
                {currentHost && (
                  <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white border border-amber-200">
                    <span className="font-mono-tabular text-[11px] text-zinc-900 truncate">
                      {currentHost}
                    </span>
                    <button
                      type="button"
                      onClick={copyCurrentDomain}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-100 hover:bg-zinc-200 text-[11px] font-semibold text-zinc-800 shrink-0"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{domainCopied ? 'Tersalin' : 'Salin Domain'}</span>
                    </button>
                  </div>
                )}
                <ol className="list-decimal pl-4 space-y-1">
                  <li>Salin alamat domain di atas.</li>
                  <li>
                    Buka halaman pengaturan domain Firebase di tombol bawah, lalu pilih{' '}
                    <strong>Settings &rarr; Authorized domains &rarr; Add domain</strong>.
                  </li>
                  <li>
                    Tempel domain tadi, simpan, lalu login kembali memakai Gmail{' '}
                    <strong>{ADMIN_EMAIL}</strong>.
                  </li>
                </ol>
                <a
                  href={firebaseDomainsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 text-white text-[11px] font-semibold hover:bg-zinc-800 transition-colors"
                >
                  <span>Buka Pengaturan Domain Firebase</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-zinc-100 text-center">
            <button
              type="button"
              onClick={onBackToStore}
              className="text-xs font-medium text-zinc-500 hover:text-zinc-900"
            >
              Kembali ke Etalase Toko
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-zinc-200 rounded-2xl p-8 space-y-5">
          <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-zinc-900">Akses Ditolak</h1>
            <p className="text-sm text-zinc-600 leading-relaxed">
              Akun <strong className="text-zinc-900">{user.email}</strong> tidak terdaftar sebagai
              pemilik toko.
            </p>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="px-4 py-2 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              Keluar Akun
            </button>
            <button
              type="button"
              onClick={onBackToStore}
              className="px-4 py-2 rounded-lg bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800"
            >
              Ke Etalase Publik
            </button>
          </div>
        </div>
      </div>
    );
  }

  const webhookUrl = `${window.location.origin}/api/payment/webhook`;

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-900 overflow-x-hidden">
      {/* Admin Top Bar: clean & safe on mobile */}
      <header className="sticky top-0 z-30 bg-white border-b border-zinc-200">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="font-extrabold text-sm sm:text-base tracking-tight text-zinc-900 whitespace-nowrap truncate min-w-0">
            Admin · {storeForm.storeName}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-semibold text-zinc-700 hover:text-[#EE4D2D] whitespace-nowrap"
            >
              <span>Toko</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              title="Keluar"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-medium hover:bg-zinc-800 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-5">
        {/* Scrollable mobile-safe admin navigation tabs */}
        <nav className="flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              { id: 'products', label: 'Daftar Barang', icon: Package },
              { id: 'orders', label: `Pesanan (${orders.length})`, icon: ShoppingCart },
              { id: 'settings', label: 'Pengaturan Toko', icon: Settings },
              { id: 'integrations', label: 'Otomatis WA & Bayar', icon: Webhook },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                  tab === item.id
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:text-zinc-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {toastMsg && (
          <div className="p-3.5 rounded-xl bg-zinc-900 text-white text-xs font-medium flex items-center justify-between">
            <span>{toastMsg}</span>
          </div>
        )}

        {/* TAB 1: PRODUCTS */}
        {tab === 'products' && (
          <section className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-lg sm:text-xl font-bold text-zinc-900">Daftar Barang Toko</h1>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Foto otomatis diperkecil agar etalase terbuka cepat di HP pembeli.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {products.length === 0 && (
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={handleSeedStarterData}
                    className="px-3.5 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-800 hover:bg-zinc-50 whitespace-nowrap"
                  >
                    {seeding ? 'Memuat...' : 'Isi 5 Barang Contoh'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setForm(EMPTY_FORM);
                    setImgStats('');
                    setVideoStats('');
                    setShowProductForm(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EE4D2D] text-white text-xs font-semibold hover:bg-[#D93E1F] whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Barang</span>
                </button>
              </div>
            </div>

            {showProductForm && (
              <form
                onSubmit={handleSaveProduct}
                className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-6 space-y-5"
              >
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <h2 className="text-base font-bold text-zinc-900">
                    {form.id ? 'Ubah Data Barang' : 'Tambah Barang Baru'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowProductForm(false)}
                    className="text-xs font-medium text-zinc-500 hover:text-zinc-900"
                  >
                    Batal
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Media Converter Panel (Max 5 Photos + 1 Video) */}
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-800 flex items-center gap-1.5">
                          <ImageIcon className="w-4 h-4 text-[#EE4D2D]" />
                          <span>Foto Produk (Maksimal 5 Foto · Auto WebP)</span>
                        </span>
                        <span className="text-[11px] font-mono-tabular font-semibold text-zinc-600">
                          {form.imageUrls.length}/5
                        </span>
                      </div>

                      <label
                        className={`flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-dashed text-xs font-medium transition-colors ${
                          form.imageUrls.length >= 5
                            ? 'border-zinc-200 bg-zinc-100 text-zinc-400 cursor-not-allowed'
                            : 'border-zinc-300 bg-white hover:border-[#EE4D2D] text-zinc-700 cursor-pointer'
                        }`}
                      >
                        <Upload className="w-4 h-4" />
                        <span>
                          {convertingImg
                            ? 'Mengonversi ke WebP...'
                            : form.imageUrls.length >= 5
                            ? 'Maksimal 5 foto tercapai'
                            : 'Pilih Foto (bisa banyak sekaligus, maks. 5) -> WebP'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleImageUpload}
                          disabled={convertingImg || form.imageUrls.length >= 5}
                          className="hidden"
                        />
                      </label>

                      {imgStats && <div className="text-[11px] text-emerald-700">{imgStats}</div>}

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={manualImgUrl}
                          onChange={(e) => setManualImgUrl(e.target.value)}
                          placeholder="Atau tempel URL gambar lalu klik Tambah"
                          disabled={form.imageUrls.length >= 5}
                          className="flex-1 px-3 py-2 text-xs border border-zinc-300 rounded-lg bg-white disabled:bg-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={handleAddManualImageUrl}
                          disabled={!manualImgUrl.trim() || form.imageUrls.length >= 5}
                          className="px-3 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-40 whitespace-nowrap"
                        >
                          + Tambah
                        </button>
                      </div>

                      {form.imageUrls.length > 0 && (
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-1">
                          {form.imageUrls.map((url, idx) => (
                            <div
                              key={`${url}-${idx}`}
                              className="relative group rounded-lg overflow-hidden border border-zinc-200 bg-white"
                            >
                              <img
                                src={url}
                                alt={`Foto ${idx + 1}`}
                                className="w-full h-20 object-cover"
                              />
                              <div className="p-1 flex items-center justify-between gap-1 bg-zinc-50 border-t border-zinc-200 text-[10px]">
                                {idx === 0 ? (
                                  <span className="font-semibold text-[#EE4D2D] truncate">
                                    Utama
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleSetCoverImage(idx)}
                                    className="font-medium text-zinc-600 hover:text-zinc-900 truncate"
                                  >
                                    Utama
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveProductImage(idx)}
                                  aria-label={`Hapus foto ${idx + 1}`}
                                  className="text-red-600 font-semibold hover:underline shrink-0"
                                >
                                  Hapus
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-800 flex items-center gap-1.5">
                          <Video className="w-4 h-4 text-[#EE4D2D]" />
                          <span>Video Produk Opsional (Maks. 1 Video · WebM)</span>
                        </span>
                        <span className="text-[11px] font-mono-tabular font-semibold text-zinc-600">
                          {form.videoUrl ? '1/1' : '0/1'}
                        </span>
                      </div>

                      <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-dashed border-zinc-300 bg-white hover:border-[#EE4D2D] cursor-pointer text-xs font-medium text-zinc-700">
                        <Upload className="w-4 h-4" />
                        <span>
                          {convertingVideo
                            ? `Mengonversi Video (${videoProgress}%)...`
                            : form.videoUrl
                            ? 'Ganti Video (MP4/MOV) -> Auto WebM Ringan'
                            : 'Pilih Video (MP4/MOV) -> Auto WebM Ringan'}
                        </span>
                        <input
                          type="file"
                          accept="video/*"
                          onChange={handleVideoUpload}
                          disabled={convertingVideo}
                          className="hidden"
                        />
                      </label>

                      {videoStats && (
                        <div className="text-[11px] text-zinc-700">{videoStats}</div>
                      )}

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={form.videoUrl}
                          onChange={(e) => setForm({ ...form, videoUrl: e.target.value })}
                          placeholder="URL video WebM (opsional)"
                          className="flex-1 px-3 py-2 text-xs border border-zinc-300 rounded-lg bg-white"
                        />
                        {form.videoUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setForm({ ...form, videoUrl: '' });
                              setVideoStats('');
                            }}
                            className="px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Product Info Fields */}
                  <div className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 mb-1">
                        Nama Barang
                      </label>
                      <input
                        type="text"
                        required
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        placeholder="Contoh: Beras Pulen 5kg / Minyak Goreng 2L"
                        className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 mb-1">
                          Kategori
                        </label>
                        <select
                          required
                          value={form.category}
                          onChange={(e) => setForm({ ...form, category: e.target.value })}
                          className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg bg-white"
                        >
                          {!STORE_CATEGORIES.some((c) => c === form.category) && form.category && (
                            <option value={form.category}>{form.category}</option>
                          )}
                          {STORE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 mb-1">
                          Berat (gram)
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={form.weightGrams}
                          onChange={(e) => setForm({ ...form, weightGrams: e.target.value })}
                          className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 mb-1">
                          Harga Jual (Rp)
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={form.price}
                          onChange={(e) => setForm({ ...form, price: e.target.value })}
                          className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 mb-1">
                          Harga Coret (Rp)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={form.originalPrice}
                          onChange={(e) => setForm({ ...form, originalPrice: e.target.value })}
                          className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 mb-1">
                          Stok Awal
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={form.stock}
                          onChange={(e) => setForm({ ...form, stock: e.target.value })}
                          className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-zinc-700 mb-1">
                        Varian (pisahkan dengan koma, opsional)
                      </label>
                      <input
                        type="text"
                        value={form.variantsText}
                        onChange={(e) => setForm({ ...form, variantsText: e.target.value })}
                        placeholder="Contoh: Pedas Sedang, Ekstra Pedas"
                        className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-xs font-semibold text-zinc-700">
                          Deskripsi &amp; Keterangan Produk
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              description: [
                                '• Berat / Isi Bersih: ',
                                '• Kondisi & Kualitas: ',
                                '• Kegunaan & Keunggulan: ',
                                '• Cara Simpan: ',
                                '• Info Pengiriman: Dikemas rapi, siap antar atau ambil di toko.',
                              ].join('\n'),
                            }))
                          }
                          className="text-[11px] font-semibold text-[#EE4D2D] hover:underline"
                        >
                          + Pakai Format Toko Online
                        </button>
                      </div>
                      <textarea
                        rows={5}
                        required
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                        placeholder="Jelaskan berat/isi, kualitas produk, cara penyimpanan, dan keunggulannya..."
                        className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                      />
                    </div>

                    <div className="flex items-center gap-6 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700">
                        <input
                          type="checkbox"
                          checked={form.isActive}
                          onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                        />
                        <span>Tampilkan di Etalase Publik</span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-4 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={() => setShowProductForm(false)}
                    className="px-4 py-2 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-700"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingProduct || convertingImg || convertingVideo}
                    className="px-5 py-2 rounded-lg bg-[#EE4D2D] text-white text-xs font-semibold hover:bg-[#D93E1F] disabled:opacity-50"
                  >
                    {savingProduct ? 'Menyimpan...' : 'Simpan Produk'}
                  </button>
                </div>
              </form>
            )}

            {/* Mobile Product Cards (no table clipping on phones) */}
            <div className="md:hidden space-y-3">
              {products.length === 0 ? (
                <div className="bg-white border border-zinc-200 rounded-xl p-6 text-center text-xs text-zinc-500">
                  Belum ada barang di database. Tekan &quot;Tambah Barang&quot; untuk input barang baru, atau &quot;Isi 5 Barang Contoh&quot; untuk langsung isi awal.
                </div>
              ) : (
                products.slice((adminPage - 1) * 10, adminPage * 10).map((p) => (
                  <div
                    key={p.id}
                    className="bg-white border border-zinc-200 rounded-xl p-3.5 space-y-3"
                  >
                    <div className="flex gap-3">
                      <img
                        src={p.imageUrl}
                        alt={p.name}
                        className="w-16 h-16 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm text-zinc-900 line-clamp-2">
                          {p.name}
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5">
                          {p.category} · Stok {p.stock} · {p.isActive ? 'Aktif' : 'Disembunyikan'}
                        </div>
                        <div className="text-sm font-bold text-[#EE4D2D] font-mono-tabular mt-1">
                          {formatRupiah(p.price)}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-100">
                      <button
                        type="button"
                        onClick={() => {
                          setForm({
                            id: p.id,
                            name: p.name,
                            category: p.category,
                            description: p.description,
                            price: String(p.price),
                            originalPrice: String(p.originalPrice || 0),
                            stock: String(p.stock),
                            soldCount: String(p.soldCount),
                            weightGrams: String(p.weightGrams || 250),
                            imageUrl: p.imageUrl,
                            imageUrls: (
                              p.imageUrls && p.imageUrls.length > 0
                                ? p.imageUrls
                                : p.imageUrl
                                ? [p.imageUrl]
                                : []
                            ).slice(0, 5),
                            videoUrl: p.videoUrl || '',
                            variantsText: (p.variants || []).join(', '),
                            isActive: p.isActive,
                            isFeatured: p.isFeatured,
                          });
                          setShowProductForm(true);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-800"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Ubah</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(p.id, p.name)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-red-200 text-xs font-semibold text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Product Table */}
            <div className="hidden md:block bg-white border border-zinc-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                      <th className="py-3 px-4 font-semibold">Nama Barang</th>
                      <th className="py-3 px-4 font-semibold">Kategori</th>
                      <th className="py-3 px-4 font-semibold">Harga</th>
                      <th className="py-3 px-4 font-semibold">Stok</th>
                      <th className="py-3 px-4 font-semibold">Terjual</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200">
                    {products.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-xs text-zinc-500">
                          Belum ada barang. Klik &quot;Tambah Barang&quot; atau &quot;Isi 5 Barang
                          Contoh&quot; untuk mulai berjualan.
                        </td>
                      </tr>
                    ) : (
                      products.slice((adminPage - 1) * 10, adminPage * 10).map((p) => (
                        <tr key={p.id} className="hover:bg-zinc-50/60">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <img
                                src={p.imageUrl}
                                alt={p.name}
                                className="w-11 h-11 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-zinc-900 truncate max-w-[220px]">
                                  {p.name}
                                </div>
                                {p.videoUrl && (
                                  <div className="text-[11px] text-zinc-500">Memiliki Video</div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-zinc-600">{p.category}</td>
                          <td className="py-3 px-4 font-mono-tabular font-semibold text-zinc-900">
                            {formatRupiah(p.price)}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-zinc-800">{p.stock}</td>
                          <td className="py-3 px-4 font-mono-tabular text-zinc-600">
                            {p.soldCount}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <span
                              className={
                                p.isActive ? 'text-emerald-700 font-semibold' : 'text-zinc-400'
                              }
                            >
                              {p.isActive ? 'Aktif' : 'Disembunyikan'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setForm({
                                    id: p.id,
                                    name: p.name,
                                    category: p.category,
                                    description: p.description,
                                    price: String(p.price),
                                    originalPrice: String(p.originalPrice || 0),
                                    stock: String(p.stock),
                                    soldCount: String(p.soldCount),
                                    weightGrams: String(p.weightGrams || 250),
                                    imageUrl: p.imageUrl,
                                    imageUrls: (
                                      p.imageUrls && p.imageUrls.length > 0
                                        ? p.imageUrls
                                        : p.imageUrl
                                        ? [p.imageUrl]
                                        : []
                                    ).slice(0, 5),
                                    videoUrl: p.videoUrl || '',
                                    variantsText: (p.variants || []).join(', '),
                                    isActive: p.isActive,
                                    isFeatured: p.isFeatured,
                                  });
                                  setShowProductForm(true);
                                }}
                                aria-label={`Edit ${p.name}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(p.id, p.name)}
                                aria-label={`Hapus ${p.name}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {products.length > 10 && (
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-zinc-500 tabular-nums">
                  Halaman {adminPage} dari {Math.ceil(products.length / 10)}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={adminPage <= 1}
                    onClick={() => setAdminPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-700 disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={adminPage >= Math.ceil(products.length / 10)}
                    onClick={() =>
                      setAdminPage((p) => Math.min(Math.ceil(products.length / 10), p + 1))
                    }
                    className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-700 disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: ORDERS */}
        {tab === 'orders' && (
          <section className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-bold text-zinc-900">Daftar Pesanan Masuk</h1>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Pembayaran QRIS dan Transfer Bank yang cocok dengan webhook otomatis ditandai
                  Lunas secara real-time.
                </p>
              </div>
              <button
                type="button"
                onClick={syncVerifiedWebhooks}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sinkron Webhook</span>
              </button>
            </div>

            <div className="space-y-3">
              {orders.length === 0 ? (
                <div className="bg-white border border-zinc-200 rounded-2xl p-10 text-center text-xs text-zinc-500">
                  Belum ada pesanan masuk dari etalase.
                </div>
              ) : (
                orders.map((ord) => (
                  <div
                    key={ord.id}
                    className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono-tabular font-bold text-zinc-900">
                          #{ord.orderNumber}
                        </span>
                        <span className="text-zinc-300">·</span>
                        <span className="font-semibold text-zinc-800">{ord.customerName}</span>
                        <span className="text-zinc-300">·</span>
                        <span className="font-mono-tabular text-zinc-600">{ord.customerPhone}</span>
                        <span className="text-zinc-300">·</span>
                        <span className="font-semibold text-[#EE4D2D]">{ord.paymentMethod}</span>
                      </div>
                      <div className="text-xs text-zinc-700">{ord.itemsSummary}</div>
                      <div className="text-[11px] text-zinc-500">
                        Alamat: {ord.customerAddress} ({ord.shippingMethod})
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-right mr-2">
                        <div className="text-sm font-bold font-mono-tabular text-zinc-900">
                          {formatRupiah(ord.totalAmount)}
                        </div>
                        <div className="text-[11px]">
                          {ord.paymentStatus === 'verified' ? (
                            <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Lunas ({ord.verificationSource})</span>
                            </span>
                          ) : (
                            <span className="text-amber-700 font-semibold">
                              Menunggu Pembayaran
                            </span>
                          )}
                        </div>
                      </div>

                      {ord.paymentStatus !== 'verified' && ord.paymentMethod !== 'COD' && (
                        <button
                          type="button"
                          onClick={() => handleVerifyOrder(ord, true)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                        >
                          Verifikasi Otomatis
                        </button>
                      )}

                      <select
                        aria-label={`Status pesanan ${ord.orderNumber}`}
                        value={ord.orderStatus}
                        onChange={(e) =>
                          handleUpdateOrderStatus(ord.id, e.target.value as OrderStatus)
                        }
                        className="px-3 py-1.5 text-xs font-medium border border-zinc-300 rounded-lg bg-white"
                      >
                        <option value="new">Baru</option>
                        <option value="processing">Dikemas</option>
                        <option value="shipped">Dikirim</option>
                        <option value="completed">Selesai</option>
                        <option value="cancelled">Dibatalkan</option>
                      </select>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* TAB 3: STORE SETTINGS */}
        {tab === 'settings' && (
          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-6 max-w-3xl"
          >
            <div>
              <h1 className="text-xl font-bold text-zinc-900">Pengaturan Toko, Ongkir &amp; Bayar</h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                Semua perubahan langsung berlaku di etalase publik dan pesan checkout WhatsApp.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Nama Toko</label>
                <input
                  type="text"
                  required
                  value={storeForm.storeName}
                  onChange={(e) => setStoreForm({ ...storeForm, storeName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Nomor WhatsApp Toko (awalan 62)
                </label>
                <input
                  type="text"
                  required
                  value={storeForm.whatsappNumber}
                  onChange={(e) => setStoreForm({ ...storeForm, whatsappNumber: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Kota Asal</label>
                <input
                  type="text"
                  value={storeForm.cityName}
                  onChange={(e) => setStoreForm({ ...storeForm, cityName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Tagline Toko
                </label>
                <input
                  type="text"
                  value={storeForm.storeTagline}
                  onChange={(e) => setStoreForm({ ...storeForm, storeTagline: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-4 pt-3 border-t border-zinc-100">
              <div>
                <div className="text-xs font-semibold text-zinc-800">
                  Pengiriman Mandiri &amp; Batas Jangkauan (Tanpa Ojol)
                </div>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Atur radius pengantaran, minimal belanja agar tidak rugi bensin, dan ongkir per zona jarak.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Catatan Batas Jangkauan Antar
                  </label>
                  <input
                    type="text"
                    value={storeForm.deliveryAreaNote}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, deliveryAreaNote: e.target.value })
                    }
                    placeholder="Contoh: Antar mandiri khusus radius maksimal 5 km sekitar toko."
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Minimal Belanja untuk Diantar (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={storeForm.minOrderForDelivery}
                    onChange={(e) =>
                      setStoreForm({
                        ...storeForm,
                        minOrderForDelivery: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Minimal Belanja Gratis Ongkir (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={storeForm.freeShippingMin}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, freeShippingMin: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Nama Zona 1 (Jarak Dekat)
                  </label>
                  <input
                    type="text"
                    value={storeForm.zone1Label}
                    onChange={(e) => setStoreForm({ ...storeForm, zone1Label: e.target.value })}
                    placeholder="Dekat (< 2 km / Sekitar Toko)"
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Ongkir Zona 1 (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={storeForm.zone1Fee}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, zone1Fee: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Nama Zona 2 (Jarak Sedang)
                  </label>
                  <input
                    type="text"
                    value={storeForm.zone2Label}
                    onChange={(e) => setStoreForm({ ...storeForm, zone2Label: e.target.value })}
                    placeholder="Sedang (2 – 5 km dari Toko)"
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Ongkir Zona 2 (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={storeForm.zone2Fee}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, zone2Fee: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-zinc-100">
              <div className="text-xs font-semibold text-zinc-800">Metode Pembayaran Aktif</div>
              <div className="flex flex-wrap gap-5 text-xs font-medium text-zinc-700">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={storeForm.qrisEnabled}
                    onChange={(e) => setStoreForm({ ...storeForm, qrisEnabled: e.target.checked })}
                  />
                  <span>QRIS Dinamis</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={storeForm.transferEnabled}
                    onChange={(e) =>
                      setStoreForm({ ...storeForm, transferEnabled: e.target.checked })
                    }
                  />
                  <span>Transfer Bank</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={storeForm.codEnabled}
                    onChange={(e) => setStoreForm({ ...storeForm, codEnabled: e.target.checked })}
                  />
                  <span>COD (Bayar di Tempat)</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-zinc-100">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Nama Bank</label>
                <input
                  type="text"
                  value={storeForm.bankName}
                  onChange={(e) => setStoreForm({ ...storeForm, bankName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Nomor Rekening
                </label>
                <input
                  type="text"
                  value={storeForm.bankAccountNumber}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, bankAccountNumber: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Atas Nama</label>
                <input
                  type="text"
                  value={storeForm.bankAccountHolder}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, bankAccountHolder: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Nama Merchant QRIS
                </label>
                <input
                  type="text"
                  value={storeForm.qrisMerchantName}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, qrisMerchantName: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-zinc-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  String QRIS Statis Merchant (opsional)
                </label>
                <input
                  type="text"
                  value={storeForm.qrisPayloadBase}
                  onChange={(e) =>
                    setStoreForm({ ...storeForm, qrisPayloadBase: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-zinc-300 rounded-lg font-mono-tabular"
                />
              </div>

              <div className="sm:col-span-2 p-4 rounded-xl bg-zinc-50 border border-zinc-200 space-y-2.5">
                <div className="text-xs font-semibold text-zinc-800">
                  Foto / Screenshot QRIS Toko Anda (Opsional)
                </div>
                <p className="text-[11px] text-zinc-500">
                  Jika belum tahu teks QRIS, Anda bisa langsung unggah foto/screenshot QRIS dari
                  HP Anda di sini.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-300 bg-white hover:border-[#EE4D2D] cursor-pointer text-xs font-semibold text-zinc-800">
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {convertingQrisImg ? 'Mengunggah QRIS...' : 'Unggah Foto QRIS'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleQrisImageUpload}
                      disabled={convertingQrisImg}
                      className="hidden"
                    />
                  </label>
                  {storeForm.qrisImageUrl && (
                    <button
                      type="button"
                      onClick={() => setStoreForm({ ...storeForm, qrisImageUrl: '' })}
                      className="px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      Hapus Foto QRIS
                    </button>
                  )}
                </div>
                {storeForm.qrisImageUrl && (
                  <img
                    src={storeForm.qrisImageUrl}
                    alt="Preview QRIS Toko"
                    className="w-36 h-36 object-contain rounded-lg border border-zinc-200 bg-white p-1"
                  />
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="px-5 py-2.5 rounded-lg bg-[#EE4D2D] text-white text-xs font-semibold hover:bg-[#D93E1F] disabled:opacity-50"
            >
              {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan Toko'}
            </button>
          </form>
        )}

        {/* TAB 4: INTEGRATIONS & WEBHOOK */}
        {tab === 'integrations' && (
          <section className="space-y-6 max-w-3xl">
            <div className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-4">
              <h1 className="text-lg font-bold text-zinc-900">
                Webhook Verifikasi Pembayaran Otomatis
              </h1>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Hubungkan endpoint webhook berikut ke payment gateway (Midtrans, Xendit, Tripay,
                Duitku) atau layanan cek mutasi bank otomatis (Moota / CekMutasi). Saat dana masuk
                sesuai nomor pesanan atau nominal kode unik, status pesanan otomatis berubah menjadi{' '}
                <strong>Lunas Terverifikasi</strong>.
              </p>

              <div className="p-3 rounded-lg bg-zinc-50 border border-zinc-200 flex items-center justify-between gap-3">
                <code className="text-xs font-mono-tabular text-zinc-800 truncate">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(webhookUrl);
                    notify('URL Webhook tersalin.');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-300 bg-white text-xs font-medium text-zinc-700 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin</span>
                </button>
              </div>

              <pre className="p-4 rounded-xl bg-zinc-900 text-zinc-100 text-xs font-mono-tabular overflow-x-auto">
{`POST ${webhookUrl}
Content-Type: application/json
x-webhook-secret: <PAYMENT_WEBHOOK_SECRET>

{
  "orderNumber": "LR-123456",
  "amount": 90241,
  "status": "PAID",
  "source": "qris_mutasi_otomatis"
}`}
              </pre>
            </div>

            <div className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-zinc-900">
                API Notifikasi WhatsApp Real-Time
              </h2>
              <div className="text-xs text-zinc-600 space-y-2 leading-relaxed">
                <p>
                  Mode aktif saat ini:{' '}
                  <strong className="text-zinc-900">
                    {integrationInfo?.whatsappApiReady
                      ? `Otomatis via ${integrationInfo.whatsappProvider}`
                      : 'Tautan Langsung wa.me (Gratis Tanpa Biaya Bulanan)'}
                  </strong>
                </p>
                <p>
                  Jika Anda ingin notifikasi pesanan &amp; pelunasan dikirim otomatis di belakang
                  layar oleh server tanpa klik pembeli, cukup tambahkan variabel rahasia{' '}
                  <code className="font-mono-tabular bg-zinc-100 px-1.5 py-0.5 rounded">
                    WHATSAPP_GATEWAY_PROVIDER
                  </code>{' '}
                  (<code>fonnte</code> / <code>wablas</code> / <code>meta_cloud</code>) dan{' '}
                  <code className="font-mono-tabular bg-zinc-100 px-1.5 py-0.5 rounded">
                    WHATSAPP_API_TOKEN
                  </code>{' '}
                  pada panel Secrets aplikasi.
                </p>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
