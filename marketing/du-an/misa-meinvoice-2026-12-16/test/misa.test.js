const test = require('node:test');
const assert = require('node:assert');
const { RateLimiter } = require('../rateLimiter');
const { MisaAuth } = require('../misaAuth');
const { MisaInvoiceClient, mapOrderToInvoiceData } = require('../misaInvoiceClient');

const cfg = { baseUrl: 'https://x.test/api/', clientId: 'cid', clientSecret: 'sec', taxCode: '0100', username: 'u', password: 'p' };
const noWait = () => new RateLimiter({ max: 1000 });

test('RateLimiter: lượt thứ 11 phải chờ hết cửa sổ 60 giây', async () => {
  let t = 0;
  const waits = [];
  const rl = new RateLimiter({ max: 10, windowMs: 60_000, now: () => t, sleep: async (ms) => { waits.push(ms); t += ms; } });
  for (let i = 0; i < 10; i++) await rl.acquire();
  assert.strictEqual(waits.length, 0);
  await rl.acquire();
  assert.ok(waits.length >= 1 && t >= 60_000);
});

test('Auth: gửi đúng header, cache token, chỉ gọi /token một lần cho nhiều lời gọi đồng thời', async () => {
  let calls = 0, seen;
  const http = { post: async (url, body, o) => { calls++; seen = { url, body, h: o.headers }; return { data: { Success: true, Data: JSON.stringify({ AccessToken: 'T1', ExpiresIn: 3600 }) } }; } };
  const a = new MisaAuth({ ...cfg, http, limiter: noWait() });
  const r = await Promise.all([a.getAccessToken(), a.getAccessToken(), a.getAccessToken()]);
  assert.deepStrictEqual(r, ['T1', 'T1', 'T1']);
  await a.getAccessToken();
  assert.strictEqual(calls, 1);
  assert.strictEqual(seen.url, 'https://x.test/api/invoice/token');
  assert.strictEqual(seen.h.ClientID, 'cid');
  assert.strictEqual(seen.h.ClientSecret, 'sec');
  assert.strictEqual(seen.body.taxcode, '0100');
});

test('Auth: 2FA ném TwoFactorAuthen, không gọi /token lại, verify2FA lấy được token', async () => {
  const urls = [];
  const http = { post: async (url) => { urls.push(url); return url.endsWith('/2fa') ? { data: { Data: { AccessToken: 'T2', ExpiresIn: 100 } } } : { data: { ErrorCode: 'TwoFactorAuthen', Data: { Default: 'sms' } } }; } };
  const a = new MisaAuth({ ...cfg, http, limiter: noWait() });
  await assert.rejects(a.getAccessToken(), (e) => e.code === 'TwoFactorAuthen');
  await assert.rejects(a.getAccessToken(), (e) => e.code === 'TwoFactorAuthen');
  assert.strictEqual(urls.length, 1);
  assert.strictEqual(await a.verify2FA({ otpCode: '123456' }), 'T2');
  assert.strictEqual(a.needs2FA, false);
});

const tpl = { InvSeries: '1C26TAA', InvTemplateNo: '1/001' };
const mkOrder = (i) => ({ orderId: `D${i}`, customerName: 'Khách', issueDate: '2026-12-16', lineItems: [{ productName: 'Bỉm', quantity: 2, unitPrice: 100000, vatRate: 8 }] });

test('mapOrderToInvoiceData: tổng tiền và VAT đúng, ngày dạng chuỗi không lỗi', () => {
  const inv = mapOrderToInvoiceData(mkOrder(1), tpl);
  assert.strictEqual(inv.TotalAmountWithoutVATOC, 200000);
  assert.strictEqual(inv.TotalVATAmountOC, 16000);
  assert.strictEqual(inv.TotalAmountOC, 216000);
  assert.strictEqual(inv.InvDate, '2026-12-16');
  assert.strictEqual(inv.RefID, 'D1');
});

function mkClient(handler) {
  const calls = [];
  const http = async (req) => { calls.push(req); return handler(req); };
  const auth = { getAccessToken: async () => 'TOK', invalidate() { this.inv = true; } };
  return { c: new MisaInvoiceClient({ baseUrl: 'https://x.test/api', clientId: 'cid', auth, http, limiterFactory: noWait }), calls, auth };
}

test('publishInvoices: 65 đơn cắt thành 3 lô 30/30/5, kết quả khớp theo RefID', async () => {
  const { c, calls } = mkClient((req) => ({ data: { Success: true, PublishInvoiceResult: req.data.InvoiceData.map((d) => ({ RefID: d.RefID, TransactionID: 'TX' + d.RefID, InvNo: '1' })) } }));
  const orders = Array.from({ length: 65 }, (_, i) => mkOrder(i));
  const res = await c.publishInvoices(orders, tpl);
  assert.deepStrictEqual(calls.map((x) => x.data.InvoiceData.length), [30, 30, 5]);
  assert.ok(res.every((r, i) => r.ok && r.orderId === `D${i}` && r.transactionId === `TXD${i}`));
  assert.strictEqual(calls[0].headers.Authorization, 'Bearer TOK');
  assert.strictEqual(calls[0].headers.ClientID, 'cid');
});

test('publishInvoices: lỗi một hóa đơn không hỏng cả lô; mất mạng đánh dấu unknownOutcome', async () => {
  const a = mkClient((req) => ({ data: { PublishInvoiceResult: req.data.InvoiceData.map((d, i) => (i === 1 ? { RefID: d.RefID, ErrorCode: 'Dup' } : { RefID: d.RefID, TransactionID: 'T' })) } }));
  const r1 = await a.c.publishInvoices([mkOrder(0), mkOrder(1)], tpl);
  assert.deepStrictEqual(r1.map((r) => r.ok), [true, false]);
  const b = mkClient(() => { throw new Error('ETIMEDOUT'); });
  const r2 = await b.c.publishInvoices([mkOrder(0)], tpl);
  assert.strictEqual(r2[0].ok, false);
  assert.strictEqual(r2[0].unknownOutcome, true);
});

test('401 thì invalidate token và thử lại đúng một lần', async () => {
  let n = 0;
  const { c, auth } = mkClient(() => { if (n++ === 0) { const e = new Error('401'); e.response = { status: 401, data: {} }; throw e; } return { data: { Data: [{ InvSeries: 'A', InvTemplateNo: '1' }] } }; });
  const t = await c.getTemplates();
  assert.strictEqual(t.length, 1);
  assert.strictEqual(auth.inv, true);
  assert.strictEqual(n, 2);
});

test('getInvoiceStatus: chặn quá 30 mã và dùng đúng inputType', async () => {
  const { c, calls } = mkClient(() => ({ data: { Data: [] } }));
  await assert.rejects(c.getInvoiceStatus(Array.from({ length: 31 }, (_, i) => String(i))));
  await c.getInvoiceStatus('R1', { byRefId: true });
  assert.strictEqual(calls[0].params.inputType, 2);
  assert.strictEqual(calls[0].url, 'https://x.test/api/invoice/status');
});

test('mapOrderToInvoiceData: đơn CRM giá đã gồm VAT, dùng tiền chưa thuế và tổng CRM gửi sẵn', () => {
  const tpl = { InvSeries: 'C26TAA', InvTemplateNo: '1/001' };
  const inv = mapOrderToInvoiceData({
    orderId: 'DH1', refId: 'CRM-DH1-ab12', customerName: 'An',
    lineItems: [{ productName: 'Tã', quantity: 2, unitPrice: 100, amountWithoutVat: 200, vatAmount: 20, vatRate: 10 },
                { productName: 'Quà', quantity: 1, unitPrice: 0, amountWithoutVat: 0, vatAmount: 0, vatRate: 10 }],
    totals: { amountWithoutVat: 200, vatAmount: 20, amount: 220 }
  }, tpl);
  assert.strictEqual(inv.RefID, 'CRM-DH1-ab12');
  assert.strictEqual(inv.TotalAmountOC, 220);
  assert.strictEqual(inv.TotalVATAmountOC, 20);
  assert.strictEqual(inv.TaxRateInfo[0].AmountWithoutVATOC, 200);
  assert.throws(() => mapOrderToInvoiceData({ orderId: 'X', customerName: 'A', lineItems: [{ productName: 'a', quantity: 1, unitPrice: 1 }],
    totals: { amountWithoutVat: 1, vatAmount: 1, amount: 5 } }, tpl), /khác tổng/);
});

test('Auth: sandbox thật trả Data là chuỗi JWT trần, lấy token và hạn từ claim exp', async () => {
  const exp = Math.floor(Date.now() / 1000) + 14 * 86400;
  const jwt = ['aGVhZGVy', Buffer.from(JSON.stringify({ exp })).toString('base64url'), 'c2ln'].join('.');
  const http = { post: async () => ({ data: { Success: true, ErrorCode: null, Data: jwt, CustomData: '{"TwoFactorEnabled":true}' } }) };
  const a = new MisaAuth({ baseUrl: 'https://x', clientId: 'C', clientSecret: 'S', taxCode: '1', username: 'u', password: 'p', http });
  assert.equal(await a.getAccessToken(), jwt);
  assert.ok(Math.abs(a._expiresAt - exp * 1000) < 1000);
});

test('mapOrderToInvoiceData: dòng hàng và TaxRateInfo có cả field không-OC (MISA đòi Amount)', () => {
  const inv = mapOrderToInvoiceData(mkOrder(1), tpl);
  const li = inv.OriginalInvoiceDetail[0];
  assert.strictEqual(li.Amount, li.AmountOC);
  assert.strictEqual(li.DiscountAmount, li.DiscountAmountOC);
  assert.strictEqual(li.AmountWithoutVAT, li.AmountWithoutVATOC);
  assert.strictEqual(li.VATAmount, li.VATAmountOC);
  assert.strictEqual(inv.TaxRateInfo[0].AmountWithoutVAT, inv.TaxRateInfo[0].AmountWithoutVATOC);
  assert.strictEqual(inv.TaxRateInfo[0].VATAmount, inv.TaxRateInfo[0].VATAmountOC);
});

test('publishInvoices: PublishInvoiceResult là chuỗi JSON thì parse và đọc ErrorCode từng hóa đơn', async () => {
  const { c } = mkClient((req) => ({ data: { Success: true, PublishInvoiceResult: JSON.stringify([
    { RefID: req.data.InvoiceData[0].RefID, TransactionID: null, ErrorCode: 'Invalid_[InvoiceDetail.Amount]', DescriptionErrorCode: 'Thiếu thông tin [Amount]' },
    { RefID: req.data.InvoiceData[1].RefID, TransactionID: 'TX2', InvNo: '7', ErrorCode: null }
  ]) } }));
  const [a, b] = await c.publishInvoices([mkOrder(1), mkOrder(2)], tpl);
  assert.strictEqual(a.ok, false);
  assert.match(a.error, /Invalid_\[InvoiceDetail\.Amount\]/);
  assert.ok(!a.unknownOutcome);
  assert.strictEqual(b.ok, true);
  assert.strictEqual(b.transactionId, 'TX2');
});

test('moiTruongDichVu: chỉ nhận thu/that do chủ khai, còn lại là chưa xác nhận', () => {
  const { moiTruongDichVu } = require('../moiTruong');
  assert.strictEqual(moiTruongDichVu('thu'), 'thu');
  assert.strictEqual(moiTruongDichVu(' THAT '), 'that');
  for (const v of [undefined, '', 'sandbox', 'https://developer.misa.vn']) assert.strictEqual(moiTruongDichVu(v), 'chua_xac_nhan');
});

const tplCk = { InvSeries: 'C26TAA', InvTemplateNo: '1/001' };

test('chiết khấu cả đơn: CRM gửi sẵn từng dòng, hóa đơn có DiscountRate, DiscountAmount, chưa thuế và thuế khớp tổng', () => {
  const inv = mapOrderToInvoiceData({
    orderId: 'DH2', customerName: 'An', discountRate: 22, discountAmount: 311667,
    lineItems: [{ productName: 'Thùng', quantity: 1, unitPrice: 1416667, discountRate: 22, discountAmount: 311667, amountWithoutVat: 1105000, vatAmount: 88400, vatRate: 8 }],
    totals: { amountWithoutVat: 1105000, vatAmount: 88400, amount: 1193400 }
  }, tplCk);
  assert.strictEqual(inv.DiscountRate, 22);
  assert.strictEqual(inv.TotalDiscountAmountOC, 311667);
  assert.strictEqual(inv.TotalDiscountAmount, 311667);
  assert.strictEqual(inv.TotalSaleAmountOC, 1416667);
  assert.strictEqual(inv.TotalAmountWithoutVATOC, 1105000);
  assert.strictEqual(inv.TotalAmountOC, 1193400);
  const l = inv.OriginalInvoiceDetail[0];
  assert.deepStrictEqual([l.DiscountRate, l.DiscountAmountOC, l.DiscountAmount, l.AmountOC, l.AmountWithoutVATOC], [22, 311667, 311667, 1416667, 1105000]);
  assert.strictEqual(inv.TaxRateInfo[0].AmountWithoutVATOC, 1105000);
});

test('chiết khấu cả đơn: không giảm thì DiscountRate 0, tổng chiết khấu 0', () => {
  const inv = mapOrderToInvoiceData({ orderId: 'DH3', customerName: 'An', lineItems: [{ productName: 'a', quantity: 2, unitPrice: 100, vatRate: 10 }] }, tplCk);
  assert.strictEqual(inv.DiscountRate, 0);
  assert.strictEqual(inv.TotalDiscountAmountOC, 0);
});

test('chiết khấu cả đơn, nhiều thuế suất: chia theo tỷ lệ chung lên từng dòng, thuế tính sau chiết khấu, tổng khớp', () => {
  // 3 dòng 300.000 (10%), 200.000 (8%), 150.000 (5%) chưa thuế, giảm 10% = 65.000
  const inv = mapOrderToInvoiceData({
    orderId: 'DH4', customerName: 'An', discountRate: 10, discountAmount: 65000,
    lineItems: [{ productName: 'a', quantity: 2, unitPrice: 150000, vatRate: 10 },
                { productName: 'b', quantity: 1, unitPrice: 200000, vatRate: 8 },
                { productName: 'c', quantity: 3, unitPrice: 50000, vatRate: 5 }]
  }, tplCk);
  const d = inv.OriginalInvoiceDetail;
  assert.deepStrictEqual(d.map((x) => x.DiscountAmountOC), [30000, 20000, 15000]);
  assert.deepStrictEqual(d.map((x) => x.DiscountRate), [10, 10, 10]);
  assert.deepStrictEqual(d.map((x) => x.AmountWithoutVATOC), [270000, 180000, 135000]);
  assert.deepStrictEqual(d.map((x) => x.VATAmountOC), [27000, 14400, 6750]);
  assert.strictEqual(inv.TotalDiscountAmountOC, 65000);
  assert.strictEqual(inv.TotalAmountWithoutVATOC, 585000);
  assert.strictEqual(inv.TotalVATAmountOC, 48150);
  assert.strictEqual(inv.TotalAmountOC, 633150);
  assert.strictEqual(inv.TaxRateInfo.length, 3);
  assert.strictEqual(inv.TaxRateInfo.reduce((s, x) => s + x.VATAmountOC, 0), 48150);
});

test('chiết khấu cả đơn: phần dư làm tròn chia đủ, tổng dòng đúng bằng chiết khấu cả đơn', () => {
  const inv = mapOrderToInvoiceData({
    orderId: 'DH5', customerName: 'An', discountRate: 10, discountAmount: 10,
    lineItems: [{ productName: 'a', quantity: 1, unitPrice: 100, vatRate: 8 }, { productName: 'b', quantity: 1, unitPrice: 100, vatRate: 10 },
                { productName: 'c', quantity: 1, unitPrice: 100, vatRate: 10 }]
  }, tplCk);
  const d = inv.OriginalInvoiceDetail.map((x) => x.DiscountAmountOC);
  assert.deepStrictEqual(d, [4, 3, 3]);
  assert.strictEqual(inv.TotalDiscountAmountOC, 10);
});

test('chiết khấu cả đơn: tổng chiết khấu các dòng khác chiết khấu cả đơn thì từ chối, không gửi', () => {
  assert.throws(() => mapOrderToInvoiceData({
    orderId: 'DH6', customerName: 'An', discountRate: 10, discountAmount: 500,
    lineItems: [{ productName: 'a', quantity: 1, unitPrice: 100, discountAmount: 20, amountWithoutVat: 80, vatAmount: 8, vatRate: 10 }]
  }, tplCk), /khác chiết khấu cả đơn/);
});
