const { RateLimiter } = require('./rateLimiter');

const MAX_PER_PUBLISH = 30;

/**
 * Client Open API "Hóa đơn điện tử" MISA meInvoice:
 *   GET  /invoice/templates   lấy InvSeries / InvTemplateNo hợp lệ
 *   POST /invoice/publishing  phát hành, tối đa 30 hóa đơn mỗi lần
 *   POST /invoice/status      tra trạng thái
 * Giới hạn 10 lượt / 60 giây: mỗi endpoint có bộ giới hạn riêng (RateLimiter), gọi song song cũng không vượt.
 *
 * Chưa thử với MISA thật (thiếu tài khoản sandbox). Cấu trúc trả về đọc theo tài liệu nhóm,
 * có đọc lệch nhỏ về tên field; cần chạy sandbox để chốt.
 */
class MisaInvoiceClient {
  constructor({ baseUrl, clientId, auth, http, limiterFactory }) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.clientId = clientId;
    this.auth = auth;
    this.http = http || require('axios');
    this._mkLimiter = limiterFactory || (() => new RateLimiter({ max: 10, windowMs: 60_000 }));
    this._limiters = {};
    this._templateCache = new Map();
  }

  _limiter(path) {
    return (this._limiters[path] ??= this._mkLimiter());
  }

  async _send(method, path, { params, data }) {
    await this._limiter(path).acquire();
    const token = await this.auth.getAccessToken();
    return this.http({
      method,
      url: `${this.baseUrl}${path}`,
      params,
      data,
      headers: { 'Content-Type': 'application/json', ClientID: this.clientId, Authorization: `Bearer ${token}` },
      timeout: 30_000
    });
  }

  async _request(method, path, opts = {}) {
    try {
      try {
        return (await this._send(method, path, opts)).data;
      } catch (err) {
        // Token hết hạn: lấy token mới rồi thử lại đúng một lần. Lỗi 2FA đi thẳng lên tầng gọi.
        if (err.response?.status !== 401) throw err;
        this.auth.invalidate();
        return (await this._send(method, path, opts)).data;
      }
    } catch (err) {
      if (err.code === 'TwoFactorAuthen') throw err;
      const e = new Error(`Lỗi gọi MISA ${method.toUpperCase()} ${path}: ${JSON.stringify(err.response?.data ?? err.message)}`);
      e.httpStatus = err.response?.status;
      // Không có phản hồi (timeout, mất mạng) thì chưa biết MISA đã nhận chưa
      e.unknownOutcome = !err.response;
      throw e;
    }
  }

  /** Mẫu hóa đơn hợp lệ. Cache 10 phút theo từng bộ tham số. */
  async getTemplates({ invoiceWithCode = true, ticket = false, year } = {}) {
    const y = year ?? new Date().getFullYear();
    const key = `${invoiceWithCode}|${ticket}|${y}`;
    const hit = this._templateCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.list;
    const res = await this._request('get', '/invoice/templates', { params: { invoiceWithCode, ticket, year: y } });
    const list = MisaInvoiceClient._data(res) ?? [];
    this._templateCache.set(key, { list: Array.isArray(list) ? list : [], at: Date.now() });
    return this._templateCache.get(key).list;
  }

  static _data(res) {
    let d = res?.Data ?? res;
    if (typeof d === 'string') {
      try {
        d = JSON.parse(d);
      } catch (_) {
        /* giữ */
      }
    }
    return d;
  }

  /**
   * Phát hành nhiều đơn cùng mẫu, tự cắt từng lô tối đa 30.
   * Trả về một mảng cùng thứ tự với `orders`: { orderId, ok, refId, transactionId, invNo, invDate, error, unknownOutcome }.
   * Lỗi từng hóa đơn không làm hỏng cả lô; lô bị lỗi mạng đánh dấu unknownOutcome=true
   * (KHÔNG gửi lại bừa: phải tra /invoice/status theo RefID trước).
   */
  async publishInvoices(orders, template, signType = 2) {
    const results = [];
    for (let i = 0; i < orders.length; i += MAX_PER_PUBLISH) {
      const chunk = orders.slice(i, i + MAX_PER_PUBLISH);
      const invoiceData = [];
      const prepared = chunk.map((order) => {
        try {
          const inv = mapOrderToInvoiceData(order, template);
          invoiceData.push(inv);
          return { order, refId: inv.RefID };
        } catch (e) {
          return { order, error: e.message };
        }
      });
      let res = null;
      let batchError = null;
      if (invoiceData.length) {
        try {
          res = await this._request('post', '/invoice/publishing', { data: { SignType: signType, InvoiceData: invoiceData } });
        } catch (e) {
          if (e.code === 'TwoFactorAuthen') throw e;
          batchError = e;
        }
      }
      // MISA trả PublishInvoiceResult là chuỗi JSON (đã thấy ở sandbox), có thể là mảng khi dùng bản giả
      let items = res?.PublishInvoiceResult ?? MisaInvoiceClient._data(res)?.PublishInvoiceResult;
      if (typeof items === 'string') {
        try { items = JSON.parse(items); } catch { items = null; }
      }
      const byRef = new Map((Array.isArray(items) ? items : []).map((x) => [String(x.RefID), x]));
      for (const p of prepared) {
        const orderId = p.order.orderId;
        if (p.error) {
          results.push({ orderId, ok: false, error: p.error });
        } else if (batchError) {
          results.push({ orderId, ok: false, refId: p.refId, error: batchError.message, unknownOutcome: Boolean(batchError.unknownOutcome) });
        } else {
          const r = byRef.get(p.refId);
          if (r && !r.ErrorCode) {
            results.push({ orderId, ok: true, refId: p.refId, transactionId: r.TransactionID, invNo: r.InvNo, invDate: r.InvDate });
          } else if (r) {
            results.push({ orderId, ok: false, refId: p.refId, error: `${r.ErrorCode}: ${r.DescriptionErrorCode ?? r.ErrorMessage ?? ''}`.trim() });
          } else {
            // Lô trả về nhưng không có dòng cho RefID này
            results.push({ orderId, ok: false, refId: p.refId, error: `MISA không trả kết quả cho RefID ${p.refId}: ${JSON.stringify(res)}`, unknownOutcome: true });
          }
        }
      }
    }
    return results;
  }

  /** Phát hành một đơn (ném lỗi khi thất bại). */
  async publishInvoice(order, template, signType = 2) {
    const [r] = await this.publishInvoices([order], template, signType);
    if (!r.ok) {
      const e = new Error(`MISA từ chối phát hành hóa đơn cho đơn #${order.orderId}: ${r.error}`);
      e.unknownOutcome = Boolean(r.unknownOutcome);
      e.refId = r.refId;
      throw e;
    }
    return { RefID: r.refId, TransactionID: r.transactionId, InvNo: r.invNo, InvDate: r.invDate };
  }

  /** Tra trạng thái theo TransactionID (inputType=1) hoặc RefID (inputType=2). Tối đa 30 mã mỗi lần. */
  async getInvoiceStatus(codes, { byRefId = false, invoiceWithCode = true } = {}) {
    const list = Array.isArray(codes) ? codes : [codes];
    if (list.length === 0 || list.length > MAX_PER_PUBLISH) throw new Error(`Tra trạng thái cần 1 đến ${MAX_PER_PUBLISH} mã mỗi lần`);
    return this._request('post', '/invoice/status', { params: { inputType: byRefId ? 2 : 1, invoiceWithCode, invoiceCalcu: false }, data: list });
  }

  /** Poll tối đa maxAttempts lần, cách intervalMs (tài liệu gợi ý 3-5 giây, 3 lần). */
  async pollInvoiceStatus(code, { intervalMs = 4000, maxAttempts = 3, byRefId = false, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const result = await this.getInvoiceStatus(code, { byRefId });
      const d = MisaInvoiceClient._data(result);
      const status = Array.isArray(d) ? d[0] : d;
      if (status && !/processing/i.test(String(status.Status ?? status.InvoiceStatus ?? ''))) return status;
      if (attempt < maxAttempts) await sleep(intervalMs);
    }
    throw new Error(`Hóa đơn ${code} vẫn ở trạng thái xử lý sau ${maxAttempts} lần tra cứu`);
  }
}

function toYmd(d) {
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const dt = d ? new Date(d) : new Date();
  if (Number.isNaN(dt.getTime())) throw new Error('issueDate không hợp lệ');
  // Theo giờ Việt Nam (UTC+7) để đơn chốt đêm không lệch sang ngày hôm trước
  return new Date(dt.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

/**
 * Đơn CRM -> InvoiceData của MISA. Tên field bên phải (order.xxx, li.xxx) là giả định,
 * cần đối chiếu với dữ liệu thật của CRM Mẹ và Bé.
 */
function mapOrderToInvoiceData(order, template) {
  if (!order?.orderId) throw new Error('Đơn thiếu orderId');
  if (!template?.InvSeries || !template?.InvTemplateNo) throw new Error('Thiếu InvSeries/InvTemplateNo');
  if (!Array.isArray(order.lineItems) || order.lineItems.length === 0) throw new Error(`Đơn #${order.orderId} không có dòng hàng`);

  // Chiết khấu cả đơn (CRM gửi order.discountRate % và order.discountAmount đồng chưa thuế). CRM thường gửi sẵn chiết khấu từng dòng
  // (li.discountAmount); dòng nào chưa có số chia sẵn (đơn nhiều thuế suất gọi thẳng dịch vụ) thì chia theo tỷ lệ chung theo thành tiền dòng,
  // phần dư chia cho phần lẻ lớn nhất để tổng dòng đúng bằng order.discountAmount.
  const orderDiscount = order.discountAmount === undefined || order.discountAmount === null ? null : round2(order.discountAmount);
  if (orderDiscount !== null && !(orderDiscount >= 0)) throw new Error(`Đơn #${order.orderId}: số tiền chiết khấu không hợp lệ`);
  const preSplit = order.lineItems.some((li) => li.discountAmount !== undefined && li.discountAmount !== null && Number(li.discountAmount) !== 0);
  let shareByLine = null;
  if (orderDiscount > 0 && !preSplit) {
    const gross = order.lineItems.map((li) => round2(Number(li.quantity) * Number(li.unitPrice)));
    shareByLine = allocate(orderDiscount, gross);
  }
  const items = order.lineItems.map((li, idx) => {
    const qty = Number(li.quantity);
    const price = Number(li.unitPrice);
    if (!(qty > 0) || !(price >= 0)) throw new Error(`Đơn #${order.orderId} dòng ${idx + 1}: số lượng hoặc đơn giá không hợp lệ`);
    const discountAmountOC = shareByLine ? shareByLine[idx] : round2(li.discountAmount ?? 0);
    const vatRate = li.vatRate ?? 10;
    // CRM Mẹ và Bé giá đã gồm VAT và tách VAT một lần trên tổng: CRM gửi sẵn tiền chưa thuế và tiền thuế từng dòng (amountWithoutVat, vatAmount).
    // Không gửi thì dịch vụ tự tính như cũ (giá chưa gồm VAT).
    const given = li.amountWithoutVat !== undefined && li.amountWithoutVat !== null;
    const amountWithoutVATOC = given ? round2(li.amountWithoutVat) : round2(qty * price - discountAmountOC);
    const amountOC = given ? round2(amountWithoutVATOC + discountAmountOC) : round2(qty * price);
    const vatAmountOC = given && li.vatAmount !== undefined && li.vatAmount !== null
      ? round2(li.vatAmount)
      : round2((amountWithoutVATOC * vatRate) / 100);
    return {
      ItemType: 1,
      SortOrder: idx + 1,
      LineNumber: idx + 1,
      ItemName: li.productName,
      ItemCode: li.productCode ?? '',
      UnitName: li.unit ?? 'Cái',
      Quantity: qty,
      UnitPrice: price,
      AmountOC: amountOC,
      Amount: amountOC,
      DiscountRate: li.discountRate ?? (shareByLine ? (order.discountRate ?? 0) : 0),
      DiscountAmountOC: discountAmountOC,
      DiscountAmount: discountAmountOC,
      AmountWithoutVATOC: amountWithoutVATOC,
      AmountWithoutVAT: amountWithoutVATOC,
      VATRateName: `${vatRate}%`,
      VATAmountOC: vatAmountOC,
      VATAmount: vatAmountOC
    };
  });

  const totalSaleAmountOC = round2(sum(items, (i) => i.AmountOC));
  const totalDiscountAmountOC = round2(sum(items, (i) => i.DiscountAmountOC));
  if (orderDiscount !== null && Math.abs(totalDiscountAmountOC - orderDiscount) > 0.01) {
    throw new Error(`Đơn #${order.orderId}: chiết khấu các dòng ${totalDiscountAmountOC} khác chiết khấu cả đơn ${orderDiscount}`);
  }
  let totalAmountWithoutVATOC = round2(sum(items, (i) => i.AmountWithoutVATOC));
  let totalVATAmountOC = round2(sum(items, (i) => i.VATAmountOC));
  let totalAmountOC = round2(totalAmountWithoutVATOC + totalVATAmountOC);
  // CRM gửi tổng đã tính (order.totals): dùng đúng số này làm tổng hóa đơn, vì CRM tách VAT một lần trên tổng nên tổng dòng có thể lệch 1 đồng.
  const t = order.totals;
  if (t && t.amountWithoutVat !== undefined && t.vatAmount !== undefined && t.amount !== undefined) {
    totalAmountWithoutVATOC = round2(t.amountWithoutVat);
    totalVATAmountOC = round2(t.vatAmount);
    totalAmountOC = round2(t.amount);
    if (Math.abs(totalAmountWithoutVATOC + totalVATAmountOC - totalAmountOC) > 0.01) {
      throw new Error(`Đơn #${order.orderId}: tổng chưa thuế cộng thuế khác tổng thanh toán`);
    }
  }

  const taxRateInfo = Object.values(
    items.reduce((acc, i) => {
      const a = (acc[i.VATRateName] ??= { VATRateName: i.VATRateName, AmountWithoutVATOC: 0, VATAmountOC: 0 });
      a.AmountWithoutVATOC = round2(a.AmountWithoutVATOC + i.AmountWithoutVATOC);
      a.VATAmountOC = round2(a.VATAmountOC + i.VATAmountOC);
      a.AmountWithoutVAT = a.AmountWithoutVATOC;
      a.VATAmount = a.VATAmountOC;
      return acc;
    }, {})
  );
  if (order.totals && taxRateInfo.length === 1) {   // một thuế suất: số dòng tổng của thuế suất đó phải khớp tổng hóa đơn
    taxRateInfo[0].AmountWithoutVATOC = totalAmountWithoutVATOC;
    taxRateInfo[0].VATAmountOC = totalVATAmountOC;
    taxRateInfo[0].AmountWithoutVAT = totalAmountWithoutVATOC;
    taxRateInfo[0].VATAmount = totalVATAmountOC;
  }

  return {
    RefID: String(order.refId ?? order.orderId), // MISA dùng để chống trùng: giữ ổn định cho một đơn
    InvSeries: template.InvSeries,
    InvTemplateNo: template.InvTemplateNo,
    InvDate: toYmd(order.issueDate),
    CurrencyCode: 'VND',
    IsInvoiceSummary: false,
    PaymentMethodName: order.paymentMethod ?? 'TM/CK',
    IsSendEmail: Boolean(order.customerEmail),
    ReceiverName: order.customerName,
    ReceiverEmail: order.customerEmail ?? '',
    BuyerLegalName: order.companyName ?? order.customerName,
    BuyerTaxCode: order.customerTaxCode ?? '',
    BuyerAddress: order.customerAddress ?? '',
    BuyerFullName: order.customerName,
    BuyerPhoneNumber: order.customerPhone ?? '',
    BuyerEmail: order.customerEmail ?? '',
    DiscountRate: Number(order.discountRate ?? 0),
    TotalSaleAmountOC: totalSaleAmountOC,
    TotalSaleAmount: totalSaleAmountOC,
    TotalDiscountAmountOC: totalDiscountAmountOC,
    TotalDiscountAmount: totalDiscountAmountOC,
    TotalAmountWithoutVATOC: totalAmountWithoutVATOC,
    TotalAmountWithoutVAT: totalAmountWithoutVATOC,
    TotalVATAmountOC: totalVATAmountOC,
    TotalVATAmount: totalVATAmountOC,
    TotalAmountOC: totalAmountOC,
    TotalAmount: totalAmountOC,
    OriginalInvoiceDetail: items,
    TaxRateInfo: taxRateInfo
  };
}

/** Chia số nguyên `total` theo trọng số, cộng lại đúng bằng total (phần dư cho phần lẻ lớn nhất, bằng nhau thì dòng đứng trước). */
function allocate(total, weights) {
  const s = weights.reduce((a, b) => a + b, 0);
  if (!(s > 0)) throw new Error('Không có dòng nào có giá trị để chia chiết khấu');
  const base = weights.map((w) => Math.floor((total * w) / s));
  let rest = Math.round(total - base.reduce((a, b) => a + b, 0));
  const order = weights.map((w, i) => ({ i, frac: (total * w) / s - Math.floor((total * w) / s) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (rest <= 0) break;
    base[o.i] += 1;
    rest -= 1;
  }
  return base;
}

function sum(arr, fn) {
  return arr.reduce((s, x) => s + fn(x), 0);
}
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

module.exports = { MisaInvoiceClient, mapOrderToInvoiceData, MAX_PER_PUBLISH };
