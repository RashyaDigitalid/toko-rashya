import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_EMAIL = 'EndaPrometius@gmail.com';
const ROOT_DIR = process.cwd();
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const LEDGER_FILE = path.join(DATA_DIR, 'payment-ledger.json');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

interface PaymentLedgerEntry {
  orderId: string;
  orderNumber: string;
  expectedAmount: number;
  paymentMethod: 'COD' | 'TRANSFER' | 'QRIS';
  paymentStatus: 'pending' | 'verified' | 'failed';
  verificationSource: string;
  ownerWhatsapp: string;
  customerPhone: string;
  itemsSummary: string;
  createdAt: string;
  verifiedAt: string | null;
}

function readLedger(): Record<string, PaymentLedgerEntry> {
  try {
    if (!fs.existsSync(LEDGER_FILE)) return {};
    const raw = fs.readFileSync(LEDGER_FILE, 'utf-8');
    return JSON.parse(raw) as Record<string, PaymentLedgerEntry>;
  } catch {
    return {};
  }
}

function writeLedger(ledger: Record<string, PaymentLedgerEntry>) {
  const tmpFile = `${LEDGER_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(ledger, null, 2), 'utf-8');
  fs.renameSync(tmpFile, LEDGER_FILE);
}

function loadFirebaseApiKey(): string {
  try {
    const cfgPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { apiKey?: string };
      return parsed.apiKey || '';
    }
  } catch {
    // ignore
  }
  return '';
}

async function verifyAdminMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Token otentikasi admin diperlukan.' });
    return;
  }

  const apiKey = loadFirebaseApiKey();
  if (!apiKey) {
    res.status(500).json({ error: 'Konfigurasi Firebase API key tidak ditemukan.' });
    return;
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!resp.ok) {
      res.status(401).json({ error: 'Sesi login admin tidak valid atau sudah kedaluwarsa.' });
      return;
    }
    const payload = (await resp.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean }>;
    };
    const user = payload.users?.[0];
    if (
      !user ||
      !user.emailVerified ||
      user.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()
    ) {
      res.status(403).json({ error: 'Akses ditolak. Hanya pemilik toko terverifikasi yang diizinkan.' });
      return;
    }
    next();
  } catch {
    res.status(500).json({ error: 'Gagal memverifikasi otentikasi admin.' });
  }
}

async function dispatchWhatsAppGateway(targetPhone: string, message: string): Promise<{
  dispatched: boolean;
  provider: string;
  detail: string;
}> {
  const provider = (process.env.WHATSAPP_GATEWAY_PROVIDER || 'none').toLowerCase().trim();
  const token = (process.env.WHATSAPP_API_TOKEN || '').trim();
  const cleanPhone = targetPhone.replace(/[^0-9]/g, '');

  if (!cleanPhone || provider === 'none' || !token) {
    return {
      dispatched: false,
      provider: provider === 'none' ? 'wa_me_direct' : provider,
      detail: 'Gateway API tidak dikonfigurasi; menggunakan tautan langsung WhatsApp (gratis).',
    };
  }

  try {
    if (provider === 'fonnte') {
      const form = new URLSearchParams();
      form.append('target', cleanPhone);
      form.append('message', message);
      const r = await fetch('https://api.fonnte.com/send', {
        method: 'POST',
        headers: { Authorization: token },
        body: form,
      });
      const ok = r.ok;
      return {
        dispatched: ok,
        provider: 'fonnte',
        detail: ok ? 'Notifikasi WhatsApp real-time terkirim via Fonnte.' : `Fonnte HTTP ${r.status}`,
      };
    }

    if (provider === 'wablas') {
      const r = await fetch('https://pati.wablas.com/api/send-message', {
        method: 'POST',
        headers: {
          Authorization: token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ phone: cleanPhone, message }),
      });
      const ok = r.ok;
      return {
        dispatched: ok,
        provider: 'wablas',
        detail: ok ? 'Notifikasi WhatsApp real-time terkirim via Wablas.' : `Wablas HTTP ${r.status}`,
      };
    }

    if (provider === 'meta_cloud') {
      const phoneId = (process.env.WHATSAPP_CLOUD_PHONE_ID || '').trim();
      if (!phoneId) {
        return {
          dispatched: false,
          provider: 'meta_cloud',
          detail: 'WHATSAPP_CLOUD_PHONE_ID belum diisi.',
        };
      }
      const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: cleanPhone,
          type: 'text',
          text: { body: message },
        }),
      });
      const ok = r.ok;
      return {
        dispatched: ok,
        provider: 'meta_cloud',
        detail: ok ? 'Notifikasi WhatsApp real-time terkirim via Meta Cloud API.' : `Meta API HTTP ${r.status}`,
      };
    }

    return {
      dispatched: false,
      provider,
      detail: 'Provider WhatsApp Gateway tidak dikenali.',
    };
  } catch (err) {
    return {
      dispatched: false,
      provider,
      detail: err instanceof Error ? err.message : 'Gagal menghubungi gateway WhatsApp.',
    };
  }
}

function resolveSiteOrigin(req: Request): string {
  const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  if (rawHost) {
    const isLocal = rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1');
    const proto = isLocal ? rawProto || 'http' : rawProto === 'http' ? 'https' : rawProto || 'https';
    return `${proto}://${rawHost}`;
  }
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  return envUrl || `http://localhost:${PORT}`;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '18mb' }));

  app.get('/api/health', (req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'rashya-store-backend',
      origin: resolveSiteOrigin(req),
    });
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = resolveSiteOrigin(req);
    const content = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /api/',
      '',
      `Sitemap: ${origin}/sitemap.xml`,
    ].join('\n');
    res.type('text/plain').send(content);
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const origin = resolveSiteOrigin(req);
    const today = new Date().toISOString().split('T')[0];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`;
    res.type('application/xml').send(xml);
  });

  // Serve optimized uploaded WebP & WebM assets with long cache headers
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      maxAge: '365d',
      immutable: true,
    })
  );

  // Admin-only optimized media upload (stores client-converted .webp / .webm)
  app.post('/api/media/upload', verifyAdminMiddleware, (req: Request, res: Response) => {
    try {
      const { fileName, mimeType, base64Data } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
      };

      const allowedMimes: Record<string, string> = {
        'image/webp': '.webp',
        'image/jpeg': '.jpg',
        'image/png': '.png',
        'video/webm': '.webm',
        'video/mp4': '.mp4',
      };

      if (!mimeType || !allowedMimes[mimeType] || !base64Data) {
        res.status(400).json({ error: 'Format media harus WebP, JPG, PNG, WebM, atau MP4.' });
        return;
      }

      const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
        res.status(400).json({ error: 'Ukuran file media melebihi batas maksimal 15MB.' });
        return;
      }

      const ext = allowedMimes[mimeType];
      const baseSlug = (fileName || 'produk')
        .toLowerCase()
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-z0-9-_]/g, '-')
        .slice(0, 40);
      const uniqueName = `${baseSlug || 'media'}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}${ext}`;
      const targetPath = path.join(UPLOADS_DIR, uniqueName);
      fs.writeFileSync(targetPath, buffer);

      res.json({
        url: `/uploads/${uniqueName}`,
        bytes: buffer.length,
        mimeType,
      });
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan file media teroptimasi.' });
    }
  });

  // Register newly placed order & fire real-time WhatsApp Gateway API if configured
  app.post('/api/orders/dispatch', async (req: Request, res: Response) => {
    try {
      const {
        orderId,
        orderNumber,
        expectedAmount,
        paymentMethod,
        ownerWhatsapp,
        customerName,
        customerPhone,
        customerAddress,
        itemsSummary,
        shippingMethod,
      } = req.body as {
        orderId?: string;
        orderNumber?: string;
        expectedAmount?: number;
        paymentMethod?: 'COD' | 'TRANSFER' | 'QRIS';
        ownerWhatsapp?: string;
        customerName?: string;
        customerPhone?: string;
        customerAddress?: string;
        itemsSummary?: string;
        shippingMethod?: string;
      };

      if (!orderId || !orderNumber || typeof expectedAmount !== 'number' || !paymentMethod) {
        res.status(400).json({ error: 'Data pesanan tidak lengkap.' });
        return;
      }

      const ledger = readLedger();
      ledger[orderId] = {
        orderId,
        orderNumber,
        expectedAmount: Math.round(expectedAmount),
        paymentMethod,
        paymentStatus: 'pending',
        verificationSource: 'none',
        ownerWhatsapp: ownerWhatsapp || '',
        customerPhone: customerPhone || '',
        itemsSummary: itemsSummary || '',
        createdAt: new Date().toISOString(),
        verifiedAt: null,
      };
      writeLedger(ledger);

      const formattedTotal = new Intl.NumberFormat('id-ID').format(Math.round(expectedAmount));
      const waMessage = [
        `*PESANAN BARU #${orderNumber}*`,
        `Pembeli: ${customerName || '-'} (${customerPhone || '-'})`,
        `Alamat: ${customerAddress || '-'}`,
        `Pengiriman: ${shippingMethod || '-'}`,
        `Metode Bayar: ${paymentMethod}`,
        `Item:\n${itemsSummary || '-'}`,
        `Total Bayar: *Rp ${formattedTotal}*`,
      ].join('\n');

      const waResult = await dispatchWhatsAppGateway(ownerWhatsapp || '', waMessage);

      res.json({
        registered: true,
        whatsappApiDispatched: waResult.dispatched,
        provider: waResult.provider,
        detail: waResult.detail,
      });
    } catch {
      res.status(500).json({ error: 'Gagal memproses notifikasi pesanan.' });
    }
  });

  // Automated Payment Verification Webhook (Midtrans / Xendit / Tripay / Mutasi Bank)
  app.post('/api/payment/webhook', async (req: Request, res: Response) => {
    try {
      const configuredSecret = (process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
      if (configuredSecret) {
        const providedSecret = String(
          req.headers['x-webhook-secret'] || req.headers['x-callback-token'] || req.body?.secret || ''
        ).trim();
        if (providedSecret !== configuredSecret) {
          res.status(401).json({ error: 'Signature / webhook secret tidak valid.' });
          return;
        }
      }

      const { orderId, orderNumber, amount, status, source } = req.body as {
        orderId?: string;
        orderNumber?: string;
        amount?: number;
        status?: string;
        source?: string;
      };

      const normalizedStatus = (status || 'PAID').toUpperCase();
      if (!['PAID', 'SETTLEMENT', 'SUCCESS', 'VERIFIED'].includes(normalizedStatus)) {
        res.json({ updated: false, message: 'Status webhook bukan pelunasan.' });
        return;
      }

      const ledger = readLedger();
      let matchedKey: string | null = null;

      if (orderId && ledger[orderId]) {
        matchedKey = orderId;
      } else if (orderNumber) {
        matchedKey =
          Object.keys(ledger).find((k) => ledger[k].orderNumber === orderNumber) || null;
      } else if (typeof amount === 'number') {
        // Match exact unique amount (subtotal + shipping + uniqueCode) for pending non-COD orders
        matchedKey =
          Object.keys(ledger).find(
            (k) =>
              ledger[k].paymentStatus === 'pending' &&
              ledger[k].paymentMethod !== 'COD' &&
              ledger[k].expectedAmount === Math.round(amount)
          ) || null;
      }

      if (!matchedKey) {
        res.status(404).json({ updated: false, error: 'Pesanan yang cocok tidak ditemukan.' });
        return;
      }

      const entry = ledger[matchedKey];
      entry.paymentStatus = 'verified';
      entry.verificationSource = source || 'webhook_auto';
      entry.verifiedAt = new Date().toISOString();
      ledger[matchedKey] = entry;
      writeLedger(ledger);

      // Real-time WA payment confirmation if gateway is configured
      const formattedAmt = new Intl.NumberFormat('id-ID').format(entry.expectedAmount);
      if (entry.ownerWhatsapp) {
        await dispatchWhatsAppGateway(
          entry.ownerWhatsapp,
          `[AUTO-VERIFIKASI LUNAS] Pesanan #${entry.orderNumber} sebesar Rp ${formattedAmt} (${entry.paymentMethod}) telah terverifikasi otomatis.`
        );
      }
      if (entry.customerPhone) {
        await dispatchWhatsAppGateway(
          entry.customerPhone,
          `Terima kasih! Pembayaran pesanan #${entry.orderNumber} sebesar Rp ${formattedAmt} telah terverifikasi otomatis. Pesanan Anda segera kami kemas.`
        );
      }

      res.json({
        updated: true,
        orderId: entry.orderId,
        orderNumber: entry.orderNumber,
        paymentStatus: entry.paymentStatus,
        verifiedAt: entry.verifiedAt,
      });
    } catch {
      res.status(500).json({ error: 'Gagal memproses webhook pembayaran.' });
    }
  });

  // Public zero-PII payment status polling for checkout confirmation view
  app.get('/api/payment/status/:orderId', (req: Request, res: Response) => {
    const { orderId } = req.params;
    const ledger = readLedger();
    const entry = ledger[orderId];
    if (!entry) {
      res.json({ paymentStatus: 'pending', verificationSource: 'none', verifiedAt: null });
      return;
    }
    res.json({
      paymentStatus: entry.paymentStatus,
      verificationSource: entry.verificationSource,
      verifiedAt: entry.verifiedAt,
    });
  });

  // Admin: list verified orders from server ledger to sync into Firestore
  app.get('/api/payment/verified-list', verifyAdminMiddleware, (_req: Request, res: Response) => {
    const ledger = readLedger();
    const verified = Object.values(ledger)
      .filter((e) => e.paymentStatus === 'verified')
      .map((e) => ({
        orderId: e.orderId,
        orderNumber: e.orderNumber,
        verificationSource: e.verificationSource,
        verifiedAt: e.verifiedAt,
      }));
    res.json({ verified });
  });

  // Admin: trigger an automated webhook test on a pending order
  app.post('/api/admin/test-webhook', verifyAdminMiddleware, async (req: Request, res: Response) => {
    const { orderId, orderNumber, amount, paymentMethod, ownerWhatsapp, customerPhone } = req.body as {
      orderId?: string;
      orderNumber?: string;
      amount?: number;
      paymentMethod?: 'COD' | 'TRANSFER' | 'QRIS';
      ownerWhatsapp?: string;
      customerPhone?: string;
    };

    if (!orderId || !orderNumber) {
      res.status(400).json({ error: 'orderId dan orderNumber wajib diisi.' });
      return;
    }

    const ledger = readLedger();
    const existing = ledger[orderId];
    ledger[orderId] = {
      orderId,
      orderNumber,
      expectedAmount: typeof amount === 'number' ? Math.round(amount) : existing?.expectedAmount || 0,
      paymentMethod: paymentMethod || existing?.paymentMethod || 'QRIS',
      paymentStatus: 'verified',
      verificationSource: 'webhook_auto',
      ownerWhatsapp: ownerWhatsapp || existing?.ownerWhatsapp || '',
      customerPhone: customerPhone || existing?.customerPhone || '',
      itemsSummary: existing?.itemsSummary || '',
      createdAt: existing?.createdAt || new Date().toISOString(),
      verifiedAt: new Date().toISOString(),
    };
    writeLedger(ledger);

    if (ledger[orderId].ownerWhatsapp) {
      await dispatchWhatsAppGateway(
        ledger[orderId].ownerWhatsapp,
        `[AUTO-VERIFIKASI] Pesanan #${orderNumber} telah terverifikasi otomatis.`
      );
    }

    res.json({
      ok: true,
      orderId,
      orderNumber,
      paymentStatus: 'verified',
      verificationSource: 'webhook_auto',
    });
  });

  // Admin: check server gateway configuration status (no secrets exposed)
  app.get('/api/admin/integration-status', verifyAdminMiddleware, (_req: Request, res: Response) => {
    const provider = (process.env.WHATSAPP_GATEWAY_PROVIDER || 'none').toLowerCase().trim();
    const hasWaToken = Boolean((process.env.WHATSAPP_API_TOKEN || '').trim());
    const hasWebhookSecret = Boolean((process.env.PAYMENT_WEBHOOK_SECRET || '').trim());
    res.json({
      whatsappProvider: provider,
      whatsappApiReady: provider !== 'none' && hasWaToken,
      paymentWebhookProtected: hasWebhookSecret,
      webhookEndpoint: '/api/payment/webhook',
    });
  });

  // Guard missing API or upload files from falling through to SPA HTML
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });
  app.use('/uploads', (_req: Request, res: Response) => {
    res.status(404).send('Media tidak ditemukan.');
  });

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    const distIndex = path.join(distDir, 'index.html');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req: Request, res: Response) => {
      if (!fs.existsSync(distIndex)) {
        res.status(500).send('Build frontend belum tersedia. Jalankan npm run build terlebih dahulu.');
        return;
      }
      const origin = resolveSiteOrigin(req);
      const cleanPath = req.path === '/' ? '/' : req.path;
      const pageUrl = `${origin}${cleanPath}`;
      let html = fs.readFileSync(distIndex, 'utf-8');
      html = html.replaceAll('https://rashyastore.digitale.my.id', origin);
      html = html
        .replace(
          /<link rel="canonical" href="[^"]*"\s*\/>/,
          `<link rel="canonical" href="${pageUrl}" />`
        )
        .replace(
          /<meta property="og:url" content="[^"]*"\s*\/>/,
          `<meta property="og:url" content="${pageUrl}" />`
        );
      if (req.path.startsWith('/admin')) {
        html = html.replace(
          '<meta name="robots" content="index, follow" />',
          '<meta name="robots" content="noindex, nofollow" />'
        );
      }
      res.type('text/html').send(html);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
