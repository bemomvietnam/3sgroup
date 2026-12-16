/**
 * Giới hạn số lượt gọi trong một cửa sổ trượt (mặc định 10 lượt / 60 giây).
 * Gọi song song cũng không vượt: các lượt dư tự xếp hàng đợi tới khi có chỗ.
 * `now` và `sleep` truyền vào được để test không phải chờ thật.
 */
class RateLimiter {
  constructor({ max = 10, windowMs = 60_000, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
    this.sleep = sleep;
    this.stamps = [];
    this._chain = Promise.resolve();
  }

  /** Chờ tới khi được phép gọi, rồi ghi nhận một lượt. Các lượt được cấp theo thứ tự gọi. */
  acquire() {
    const turn = this._chain.then(async () => {
      for (;;) {
        const t = this.now();
        this.stamps = this.stamps.filter((s) => t - s < this.windowMs);
        if (this.stamps.length < this.max) {
          this.stamps.push(t);
          return;
        }
        await this.sleep(this.stamps[0] + this.windowMs - t + 5);
      }
    });
    this._chain = turn.catch(() => {});
    return turn;
  }
}

module.exports = { RateLimiter };
