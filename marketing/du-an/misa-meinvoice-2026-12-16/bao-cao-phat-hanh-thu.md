# Phát hành thử MISA sandbox 16/12/2026

- RefID: TEST-1797393039602 (một hóa đơn, mẫu InvSeries 1C26MAB, InvTemplateNo 1, 100.000 + VAT 10%).
- Publishing gọi đúng 1 lần, không gọi lại. HTTP thành công, Success=true nhưng hóa đơn bị từ chối:
  ErrorCode `Invalid_[InvoiceDetail.Amount]`, "[Dòng 1 - San pham thu nghiem] Thiếu thông tin [Amount]". Không có TransactionID, InvNo.
- Status theo RefID (inputType=2): Success=true, Data="[]" (không có hóa đơn, khớp việc bị từ chối).

## InvoiceData khớp hay lệch
- LỆCH 1: dòng hàng gửi `AmountOC` nhưng MISA đòi thêm `Amount` (quy đổi VND). Tương tự nhiều khả năng các field không-OC (UnitPrice/AmountWithoutVAT/VATAmount/DiscountAmount) ở dòng hàng; chưa kiểm chứng vì MISA chỉ báo lỗi đầu tiên.
- LỆCH 2 (đọc phản hồi): `PublishInvoiceResult` là CHUỖI JSON, mã đọc như mảng nên báo sai "MISA không trả kết quả" và unknownOutcome=true. Cần JSON.parse chuỗi này.
- Chưa kiểm chứng: field InvoiceData khi phát hành thành công, status của hóa đơn có thật.

Người làm báo cáo: Quỳnh, Trưởng phòng Marketing.
