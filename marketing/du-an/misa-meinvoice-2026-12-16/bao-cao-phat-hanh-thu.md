# Phát hành thử MISA sandbox 16/12/2026

- RefID: TEST-1797393039602 (một hóa đơn, mẫu InvSeries 1C26MAB, InvTemplateNo 1, 100.000 + VAT 10%).
- Publishing gọi đúng 1 lần, không gọi lại. HTTP thành công, Success=true nhưng hóa đơn bị từ chối:
  ErrorCode `Invalid_[InvoiceDetail.Amount]`, "[Dòng 1 - San pham thu nghiem] Thiếu thông tin [Amount]". Không có TransactionID, InvNo.
- Status theo RefID (inputType=2): Success=true, Data="[]" (không có hóa đơn, khớp việc bị từ chối).

## InvoiceData khớp hay lệch
- LỆCH 1: dòng hàng gửi `AmountOC` nhưng MISA đòi thêm `Amount` (quy đổi VND). Tương tự nhiều khả năng các field không-OC (UnitPrice/AmountWithoutVAT/VATAmount/DiscountAmount) ở dòng hàng; chưa kiểm chứng vì MISA chỉ báo lỗi đầu tiên.
- LỆCH 2 (đọc phản hồi): `PublishInvoiceResult` là CHUỖI JSON, mã đọc như mảng nên báo sai "MISA không trả kết quả" và unknownOutcome=true. Cần JSON.parse chuỗi này.
- Chưa kiểm chứng: field InvoiceData khi phát hành thành công, status của hóa đơn có thật.

## Môi trường
- Chủ đã xác nhận MISA_BASE_URL dùng cho sandbox ở tin #10561. Lưu ý từ chủ ở tin #10565: domain là dùng chung cho sandbox và production, môi trường do tài khoản gọi `/invoice/token` quyết định (taxcode, username, password sandbox hay thật), không phải do domain.

## Phản hồi nguyên văn của lần 1 (đã dò bí mật bằng toàn bộ giá trị trong .env, không có giá trị nào xuất hiện)
```
RAW /invoice/publishing {"Success":true,"ErrorCode":null,"DescriptionErrorCode":null,"CreateInvoiceResult":null,"PublishInvoiceResult":"[{\"RefID\":\"TEST-1797393039602\",\"TransactionID\":null,\"InvTemplateNo\":null,\"InvSeries\":null,\"InvNo\":null,\"InvCode\":null,\"InvDate\":\"0001-01-01T00:00:00+07:06\",\"ErrorCode\":\"Invalid_[InvoiceDetail.Amount]\",\"DescriptionErrorCode\":\"[Dòng 1 - San pham thu nghiem] Thiếu thông tin [Amount]\",\"ErrorData\":null,\"CustomData\":null}]"}
RAW /invoice/status {"Success":true,"ErrorCode":null,"DescriptionErrorCode":null,"Errors":[],"Data":"[]","CustomData":""}
```

## Lần 2 (sau khi sửa mã, chủ đã duyệt)
- Sửa `misaInvoiceClient.js`: dòng hàng thêm `Amount`, `DiscountAmount`, `AmountWithoutVAT`, `VATAmount`; `TaxRateInfo` thêm `AmountWithoutVAT`, `VATAmount`; parse chuỗi JSON `PublishInvoiceResult` rồi đọc ErrorCode từng hóa đơn. Đã thêm 2 test, chạy đỏ trước khi sửa, sau sửa `node --test` đạt 12/12. Tên các field không-OC lấy theo cặp tên OC và theo yêu cầu của lỗi MISA; em không mở được tài liệu MISA trong lượt này nên chưa đối chiếu từng field với tài liệu.
- Publishing gọi đúng 1 lần, RefID `TEST-1797393187106`, mẫu `1C26MAB` / `1`, một dòng 100.000 + VAT 10%.
- KẾT QUẢ: hóa đơn được MISA chấp nhận trên sandbox. TransactionID `BDF5FZ0PWJ_8`, InvNo `00000606`, InvCode `M1-26-NWqqN-30000274924`, InvDate 2026-12-16, ErrorCode rỗng.
- Status: tra theo RefID trả `Data:"[null]"`, tra theo TransactionID trả `Data:"[]"` (hai lần tra, cách nhau vài giây). Chưa lấy được chi tiết trạng thái hóa đơn, chưa rõ do độ trễ hay do cách tra.

### Phản hồi nguyên văn lần 2 (đã dò bí mật bằng toàn bộ giá trị trong .env, không có giá trị nào xuất hiện)
```
RAW /invoice/publishing {"Success":true,"ErrorCode":null,"DescriptionErrorCode":null,"CreateInvoiceResult":null,"PublishInvoiceResult":"[{\"RefID\":\"TEST-1797393187106\",\"TransactionID\":\"BDF5FZ0PWJ_8\",\"InvTemplateNo\":\"1\",\"InvSeries\":\"1C26MAB\",\"InvNo\":\"00000606\",\"InvCode\":\"M1-26-NWqqN-30000274924\",\"InvDate\":\"2026-12-16T00:00:00+07:00\",\"ErrorCode\":\"\",\"DescriptionErrorCode\":\"\",\"ErrorData\":null,\"CustomData\":null}]"}
RAW /invoice/status {"Success":true,"ErrorCode":null,"DescriptionErrorCode":null,"Errors":[],"Data":"[null]","CustomData":""}
```

### InvoiceData khớp hay lệch
- KHỚP: bộ field gửi ở lần 2 được MISA chấp nhận, không báo thiếu field nào.
- Chưa kiểm chứng: hóa đơn nhiều dòng, có chiết khấu, nhiều thuế suất, có mã số thuế/email người mua, `IsSendEmail=true`; cách tra status trả ra chi tiết hóa đơn; ghi chú: đây là hóa đơn thật trên sandbox mang số 00000606, chủ đã quyết giữ, không hủy (tin #10577).

Người làm báo cáo: Quỳnh, Trưởng phòng Marketing.
