const crypto = require('crypto');

/**
 * Middleware xác thực webhook từ CRM: header X-CRM-Signature = hex(HMAC-SHA256(rawBody, secret)).
 * Cần server.js lưu req.rawBody. Thiếu secret hoặc secret còn là "change-me" thì từ chối tất cả
 * (đóng an toàn), tránh ai đó gọi webhook tạo hóa đơn thật tốn phí.
 */
function verifyCrmSignature(secret) {
  return (req, res, next) => {
    if (!secret || secret === 'change-me') {
      return res.status(503).json({ error: 'CRM_WEBHOOK_SECRET chưa được cấu hình' });
    }
    const given = String(req.get('X-CRM-Signature') || '').replace(/^sha256=/i, '');
    const expected = crypto.createHmac('sha256', secret).update(req.rawBody || '').digest('hex');
    const a = Buffer.from(given, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Chữ ký không hợp lệ' });
    }
    return next();
  };
}

/** Bảo vệ endpoint quản trị (nhập OTP 2FA) bằng token riêng; chưa cấu hình thì tắt endpoint. */
function requireAdminToken(token) {
  return (req, res, next) => {
    if (!token) return res.status(503).json({ error: 'MISA_ADMIN_TOKEN chưa được cấu hình' });
    const given = String(req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Không có quyền' });
    return next();
  };
}

module.exports = { verifyCrmSignature, requireAdminToken };
