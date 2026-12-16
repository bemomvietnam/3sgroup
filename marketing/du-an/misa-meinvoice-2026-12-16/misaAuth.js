const fs = require('fs');
const { RateLimiter } = require('./rateLimiter');

/**
 * Xác thực MISA meInvoice Open API.
 *
 *   POST {BaseUrl}/invoice/token      header ClientID, ClientSecret; body { taxcode, username, password, deviceId? }
 *   POST {BaseUrl}/invoice/token/2fa  khi /invoice/token trả ErrorCode "TwoFactorAuthen"
 *
 * Chưa thử với MISA thật: tên field trả về (AccessToken/ExpiresIn, Data có thể là chuỗi JSON) viết
 * theo mô tả trong tài liệu nhóm; _extractToken đọc nhiều dạng tên để chịu được lệch nhỏ.
 *
 * Token được cache trong bộ nhớ và (tùy chọn) ghi ra tệp tokenCachePath để sống qua lần khởi động
 * lại, vì token dùng được lâu và /invoice/token bị giới hạn 10 lượt / 60 giây. Tệp token là bí mật:
 * đặt ngoài git, quyền 0600.
 */
class MisaAuth {
  constructor({ baseUrl, clientId, clientSecret, taxCode, username, password, tokenCachePath, http, limiter }) {
    const missing = Object.entries({ MISA_BASE_URL: baseUrl, MISA_CLIENT_ID: clientId, MISA_CLIENT_SECRET: clientSecret, MISA_TAX_CODE: taxCode, MISA_USERNAME: username, MISA_PASSWORD: password })
      .filter(([, v]) => !v)
      .map(([k]) => k);
    if (missing.length) throw new Error(`Thiếu biến môi trường: ${missing.join(', ')}`);

    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.taxCode = taxCode;
    this.username = username;
    this.password = password;
    this.tokenCachePath = tokenCachePath || null;
    this.http = http || require('axios');
    this.limiter = limiter || new RateLimiter({ max: 10, windowMs: 60_000 });

    this._token = null;
    this._refreshToken = null;
    this._expiresAt = 0;
    this._inflight = null;
    this._pending2FA = null; // { deviceId, info } khi đang chờ OTP
    this._loadCache();
  }

  _headers() {
    return { 'Content-Type': 'application/json', ClientID: this.clientId, ClientSecret: this.clientSecret };
  }

  _loadCache() {
    if (!this.tokenCachePath) return;
    try {
      const c = JSON.parse(fs.readFileSync(this.tokenCachePath, 'utf8'));
      // Chỉ nhận cache của đúng MST + user + client, tránh dùng nhầm token của môi trường khác
      if (c.taxCode === this.taxCode && c.username === this.username && c.clientId === this.clientId && c.expiresAt > Date.now()) {
        this._token = c.token;
        this._refreshToken = c.refreshToken ?? null;
        this._expiresAt = c.expiresAt;
      }
    } catch (_) {
      /* chưa có cache hoặc cache hỏng: bỏ qua */
    }
  }

  _saveCache() {
    if (!this.tokenCachePath) return;
    try {
      fs.writeFileSync(
        this.tokenCachePath,
        JSON.stringify({ taxCode: this.taxCode, username: this.username, clientId: this.clientId, token: this._token, refreshToken: this._refreshToken, expiresAt: this._expiresAt }),
        { mode: 0o600 }
      );
    } catch (e) {
      console.warn(`[misaAuth] Không ghi được cache token: ${e.message}`);
    }
  }

  /** Lấy token còn hạn (còn dư 60 giây trở lên). Nhiều lời gọi cùng lúc dùng chung một lượt lấy token. */
  async getAccessToken() {
    if (this._token && Date.now() < this._expiresAt - 60_000) return this._token;
    if (this._pending2FA) throw this._twoFactorError();
    if (!this._inflight) {
      this._inflight = this._fetchNewToken().finally(() => {
        this._inflight = null;
      });
    }
    return this._inflight;
  }

  _twoFactorError() {
    const err = new Error('Tài khoản MISA yêu cầu xác thực 2 lớp (2FA): cần nhập mã OTP.');
    err.code = 'TwoFactorAuthen';
    err.customData = this._pending2FA?.info;
    return err;
  }

  static _body(data) {
    // Một số API MISA trả Data là chuỗi JSON
    let d = data?.Data ?? data;
    if (typeof d === 'string') {
      try {
        d = JSON.parse(d);
      } catch (_) {
        /* giữ nguyên */
      }
    }
    return d;
  }

  static _errorCode(data) {
    return data?.ErrorCode || data?.Status?.ErrorCode || MisaAuth._body(data)?.ErrorCode || null;
  }

  _extractToken(data) {
    const d = MisaAuth._body(data) || {};
    // Sandbox thật (16/12/2026): Data là chuỗi JWT trần, không có AccessToken/ExpiresIn; hạn nằm trong claim exp
    if (typeof d === 'string') {
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(d)) return null;
      let expMs = 0;
      try {
        expMs = Number(JSON.parse(Buffer.from(d.split('.')[1], 'base64url').toString('utf8')).exp) * 1000;
      } catch (_) {
        /* không đọc được exp */
      }
      return { token: d, refreshToken: null, expiresAt: Number.isFinite(expMs) && expMs > Date.now() ? expMs : Date.now() + 3600 * 1000 };
    }
    const token = d.AccessToken ?? d.access_token ?? d.Token ?? d.token;
    if (!token) return null;
    const expiresInSec = Number(d.ExpiresIn ?? d.expires_in);
    return {
      token,
      refreshToken: d.RefreshToken ?? d.refresh_token ?? null,
      // Không có hạn thì cache 1 giờ cho an toàn (không đoán 14 ngày); 401 vẫn ép lấy lại được
      expiresAt: Date.now() + (Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : 3600) * 1000
    };
  }

  async _post(path, body) {
    await this.limiter.acquire();
    try {
      const res = await this.http.post(`${this.baseUrl}${path}`, body, { headers: this._headers(), timeout: 10_000 });
      return res.data;
    } catch (err) {
      const data = err.response?.data;
      // MISA có thể trả 2FA kèm mã HTTP lỗi: vẫn đọc ErrorCode
      if (data && MisaAuth._errorCode(data) === 'TwoFactorAuthen') return data;
      throw new Error(`Không gọi được MISA ${path}: ${JSON.stringify(data ?? err.message)}`);
    }
  }

  _store(t) {
    this._token = t.token;
    this._refreshToken = t.refreshToken;
    this._expiresAt = t.expiresAt;
    this._pending2FA = null;
    this._saveCache();
  }

  async _fetchNewToken(deviceId) {
    const data = await this._post('/invoice/token', { taxcode: this.taxCode, username: this.username, password: this.password, deviceId });

    if (MisaAuth._errorCode(data) === 'TwoFactorAuthen') {
      // Giữ deviceId để bước /token/2fa gắn đúng phiên; lưu trạng thái để các lời gọi sau không bấm thêm lượt token
      this._pending2FA = { deviceId, info: MisaAuth._body(data) };
      throw this._twoFactorError();
    }
    const t = this._extractToken(data);
    if (!t) {
      throw new Error(`MISA không trả AccessToken (Success=${data?.Success}, ErrorCode=${MisaAuth._errorCode(data)}, ${data?.DescriptionErrorCode || data?.ErrorMessage || 'không rõ lý do'})`);
    }
    this._store(t);
    return t.token;
  }

  /** Hoàn tất đăng nhập khi có 2FA: người dùng nhập OTP. */
  async verify2FA({ otpCode, rememberDevice = false }) {
    if (!otpCode) throw new Error('Thiếu mã OTP');
    const data = await this._post('/invoice/token/2fa', {
      taxcode: this.taxCode,
      username: this.username,
      otpCode,
      rememberDevice,
      deviceId: this._pending2FA?.deviceId
    });
    const t = this._extractToken(data);
    if (!t) throw new Error(`OTP không được chấp nhận (ErrorCode=${MisaAuth._errorCode(data)})`);
    this._store(t);
    return t.token;
  }

  /** Gọi khi API trả 401: bỏ token (cả cache tệp) để lấy lại. */
  invalidate() {
    this._token = null;
    this._expiresAt = 0;
    if (this.tokenCachePath) {
      try {
        fs.unlinkSync(this.tokenCachePath);
      } catch (_) {
        /* không có tệp */
      }
    }
  }

  get needs2FA() {
    return Boolean(this._pending2FA);
  }
}

module.exports = { MisaAuth };
