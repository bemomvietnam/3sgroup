require('dotenv').config();
const express = require('express');
const axios = require('axios');

const { MisaAuth } = require('./misaAuth');
const { MisaInvoiceClient, MAX_PER_PUBLISH } = require('./misaInvoiceClient');
const { moiTruongDichVu } = require('./moiTruong');
const { verifyCrmSignature, requireAdminToken } = require('./verifySignature');

const {
  MISA_BASE_URL,
  MISA_CLIENT_ID,
  MISA_CLIENT_SECRET,
  MISA_TAX_CODE,
  MISA_USERNAME,
  MISA_PASSWORD,
  MISA_TOKEN_CACHE,
  MISA_ADMIN_TOKEN,
  MISA_MOI_TRUONG,
  CRM_WEBHOOK_SECRET,
  CRM_CALLBACK_URL,
  CRM_CALLBACK_TOKEN,
  PORT = 4000
} = process.env;

const auth = new MisaAuth({
  baseUrl: MISA_BASE_URL,
  clientId: MISA_CLIENT_ID,
  clientSecret: MISA_CLIENT_SECRET,
  taxCode: MISA_TAX_CODE,
  username: MISA_USERNAME,
  password: MISA_PASSWORD,
  tokenCachePath: MISA_TOKEN_CACHE
});
const misaClient = new MisaInvoiceClient({ baseUrl: MISA_BASE_URL, clientId: MISA_CLIENT_ID, auth });

const app = express();
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => (req.rawBody = buf.toString('utf8')) }));

async function pickTemplate(invTemplateNo) {
  const templates = await misaClient.getTemplates({ invoiceWithCode: true });
  const t = invTemplateNo ? templates.find((x) => x.InvTemplateNo === invTemplateNo) : templates[0];
  if (!t) throw new Error('Không tìm thấy mẫu hóa đơn hợp lệ: kiểm tra mẫu trên MISA meInvoice.');
  return t;
}

async function notifyCrm(payload) {
  if (!CRM_CALLBACK_URL) return;
  await axios.post(CRM_CALLBACK_URL, payload, {
    headers: { ...(CRM_CALLBACK_TOKEN ? { Authorization: `Bearer ${CRM_CALLBACK_TOKEN}` } : {}), 'Content-Type': 'application/json' },
    timeout: 10_000
  });
}

/** Một đơn: token -> templates -> publishing -> status. */
app.post('/webhooks/crm/order-paid', verifyCrmSignature(CRM_WEBHOOK_SECRET), async (req, res) => {
  const order = req.body;
  try {
    if (!order.orderId || !order.customerName || !Array.isArray(order.lineItems) || order.lineItems.length === 0) {
      return res.status(400).json({ error: 'Payload thiếu orderId / customerName / lineItems' });
    }
    const template = await pickTemplate(order.invTemplateNo);
    const published = await misaClient.publishInvoice(order, template);

    let status = null;
    if (published.TransactionID) {
      status = await misaClient.pollInvoiceStatus(published.TransactionID).catch((e) => {
        console.warn(`[order-paid] Chưa xác nhận được trạng thái: ${e.message}`);
        return null;
      });
    }
    await notifyCrm({
      orderId: order.orderId,
      status: 'ISSUED',
      invTransactionId: published.TransactionID,
      invRefId: published.RefID,
      invNo: published.InvNo ?? status?.InvNo,
      invDate: published.InvDate ?? status?.InvDate,
      invSeries: template.InvSeries
    }).catch((e) => console.warn(`[order-paid] Báo CRM lỗi: ${e.message}`));
    return res.status(200).json({
      ok: true,
      transactionId: published.TransactionID,
      refId: published.RefID,
      invNo: published.InvNo ?? status?.InvNo ?? null,
      invDate: published.InvDate ?? status?.InvDate ?? null,
      invSeries: template.InvSeries,
      invTemplateNo: template.InvTemplateNo
    });
  } catch (err) {
    console.error('[order-paid] Lỗi phát hành hóa đơn:', err.message);
    if (err.code === 'TwoFactorAuthen') {
      await notifyCrm({ orderId: order.orderId, status: 'NEEDS_2FA' }).catch(() => {});
      return res.status(409).json({ error: 'Tài khoản MISA cần nhập OTP 2FA', needs2FA: true });
    }
    // Mất mạng/quá giờ: chưa biết MISA đã phát hành chưa, báo "chưa rõ" để CRM tra theo RefID, không gửi lại bừa
    const status = err.unknownOutcome ? 'UNKNOWN' : 'FAILED';
    await notifyCrm({ orderId: order.orderId, status, invRefId: err.refId, errorMessage: err.message }).catch(() => {});
    return res.status(502).json({ error: 'Phát hành hóa đơn thất bại', unknownOutcome: Boolean(err.unknownOutcome), detail: err.message });
  }
});

/** Nhiều đơn một lần (CRM bán buôn hàng loạt): tự cắt lô 30, trả kết quả từng đơn. */
app.post('/webhooks/crm/orders-paid', verifyCrmSignature(CRM_WEBHOOK_SECRET), async (req, res) => {
  const { orders, invTemplateNo } = req.body || {};
  if (!Array.isArray(orders) || orders.length === 0) return res.status(400).json({ error: 'Thiếu mảng orders' });
  if (orders.length > MAX_PER_PUBLISH * 10) return res.status(400).json({ error: `Tối đa ${MAX_PER_PUBLISH * 10} đơn mỗi yêu cầu` });
  try {
    const template = await pickTemplate(invTemplateNo);
    const results = await misaClient.publishInvoices(orders, template);
    for (const r of results) {
      await notifyCrm({
        orderId: r.orderId,
        status: r.ok ? 'ISSUED' : r.unknownOutcome ? 'UNKNOWN' : 'FAILED',
        invTransactionId: r.transactionId,
        invRefId: r.refId,
        invNo: r.invNo,
        invDate: r.invDate,
        invSeries: template.InvSeries,
        errorMessage: r.error
      }).catch((e) => console.warn(`[orders-paid] Báo CRM đơn ${r.orderId} lỗi: ${e.message}`));
    }
    return res.status(200).json({ ok: results.every((r) => r.ok), results });
  } catch (err) {
    if (err.code === 'TwoFactorAuthen') return res.status(409).json({ error: 'Tài khoản MISA cần nhập OTP 2FA', needs2FA: true });
    return res.status(502).json({ error: err.message });
  }
});

/** Tra trạng thái: ?by=ref để tra theo RefID thay vì TransactionID. */
app.get('/invoices/:code/status', async (req, res) => {
  try {
    res.json(await misaClient.getInvoiceStatus(req.params.code, { byRefId: req.query.by === 'ref' }));
  } catch (err) {
    res.status(err.code === 'TwoFactorAuthen' ? 409 : 502).json({ error: err.message, needs2FA: err.code === 'TwoFactorAuthen' });
  }
});

/** Kiểm tra kết nối (token + templates), cho nút "Kiểm tra kết nối" của CRM. Cần token quản trị. */
app.post('/admin/misa/check', requireAdminToken(MISA_ADMIN_TOKEN), async (_req, res) => {
  try {
    const templates = await misaClient.getTemplates({ invoiceWithCode: true });
    res.json({ ok: true, templateCount: templates.length });
  } catch (err) {
    res.status(err.code === 'TwoFactorAuthen' ? 409 : 502).json({ ok: false, error: err.message, needs2FA: err.code === 'TwoFactorAuthen' });
  }
});

/** Nhập OTP khi tài khoản MISA bật 2FA. Gọi /admin/misa/check trước để kích hoạt bước 2FA. */
app.post('/admin/misa/2fa', requireAdminToken(MISA_ADMIN_TOKEN), async (req, res) => {
  try {
    await auth.verify2FA({ otpCode: req.body?.otpCode, rememberDevice: Boolean(req.body?.rememberDevice) });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.get('/health', (_req, res) => res.json({ ok: true, needs2FA: auth.needs2FA, moiTruong: moiTruongDichVu(MISA_MOI_TRUONG) }));

app.listen(PORT, () => console.log(`MISA <-> CRM integration đang chạy tại cổng ${PORT}`));
