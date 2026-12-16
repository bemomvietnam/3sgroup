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

## Lần 3: hóa đơn nhiều dòng, chiết khấu, nhiều thuế suất, có thông tin người mua (chủ duyệt tin #10586)

- Không sửa mã. Mẫu `1C26MAB` / `1` (IsMoreVATRate=true). Publishing gọi đúng 1 lần, RefID `TEST-1797393753801`. IsSendEmail=false, không có email người mua, không gửi email.
- Người mua gửi: BuyerLegalName "Cong ty TNHH Thu Nghiem", BuyerTaxCode "0312345678" (MST giả lập), BuyerAddress "12 Duong Thu Nghiem, Quan 1, TP HCM".
- KẾT QUẢ: MISA sandbox chấp nhận ngay lần đầu, không báo lỗi field. TransactionID `DQF6FE97G7G7`, InvNo `00000607`, InvCode `M1-26-NWqqN-30000274928`, InvDate 2026-12-16, ErrorCode rỗng.

### Số gửi đi so với số tự tính (làm tay)
| Dòng | SL x đơn giá | Chiết khấu | Chưa thuế | Thuế suất | VAT |
|---|---|---|---|---|---|
| 1 | 2 x 150.000 = 300.000 | 30.000 | 270.000 | 10% | 27.000 |
| 2 | 1 x 200.000 = 200.000 | 0 | 200.000 | 8% | 16.000 |
| 3 | 3 x 50.000 = 150.000 | 0 | 150.000 | 5% | 7.500 |
| Tổng | 650.000 | 30.000 | 620.000 | | 50.500 |

Tổng thanh toán tự tính 670.500. Mã gửi đúng các số này (TotalSaleAmount 650.000, TotalDiscountAmount 30.000, TotalAmountWithoutVAT 620.000, TotalVATAmount 50.500, TotalAmount 670.500) và TaxRateInfo có 3 nhóm 10%, 8%, 5% khớp từng nhóm.
- ĐỐI CHIẾU VỚI SỐ MISA TRẢ: chưa làm được. Phản hồi publishing không chứa số tiền nào, và tra status không trả chi tiết hóa đơn (xem dưới), nên không có số từ MISA để so. Điều xác nhận được chỉ là MISA không từ chối bộ số này (sandbox có kiểm field và đã từng chặn khi thiếu Amount).

### Tra status (cho 00000606: RefID `TEST-1797393187106` / TransactionID `BDF5FZ0PWJ_8`; cho 00000607: RefID `TEST-1797393753801` / TransactionID `DQF6FE97G7G7`)
Tra lúc 04:02 UTC (khoảng 1 phút sau phát hành) và 04:07 UTC (khoảng 5,5 phút sau), kết quả hai lần giống hệt nhau, nên không phải do độ trễ:
- inputType=2 (RefID), invoiceWithCode=true: `[null]` cho mỗi RefID (gửi hai RefID cùng lúc trả `[null,null]`). Tức MISA nhận ra RefID nhưng không trả chi tiết.
- inputType=2 (RefID), invoiceWithCode=false: `[]`.
- inputType=1 (TransactionID), cả hai giá trị invoiceWithCode: `[]`. inputType=1 với RefID và inputType=2 với TransactionID: `[]`.
- Kết luận có căn cứ: chỉ tổ hợp RefID + inputType=2 + invoiceWithCode=true cho tín hiệu (`[null]`), các tổ hợp khác rỗng; việc chờ thêm 5 phút không đổi gì. Giả thuyết chưa kiểm chứng: hóa đơn có mã chưa được cơ quan thuế cấp mã nên chưa có chi tiết, hoặc sandbox không hỗ trợ trả chi tiết. Cần đối chiếu tài liệu MISA hoặc hỏi MISA.

### Phản hồi nguyên văn lần 3 (đã dò: log không chứa giá trị khóa nào, token không được in)
```
RAW /invoice/publishing {"Success":true,"ErrorCode":null,"DescriptionErrorCode":null,"CreateInvoiceResult":null,"PublishInvoiceResult":"[{\"RefID\":\"TEST-1797393753801\",\"TransactionID\":\"DQF6FE97G7G7\",\"InvTemplateNo\":\"1\",\"InvSeries\":\"1C26MAB\",\"InvNo\":\"00000607\",\"InvCode\":\"M1-26-NWqqN-30000274928\",\"InvDate\":\"2026-12-16T00:00:00+07:00\",\"ErrorCode\":\"\",\"DescriptionErrorCode\":\"\",\"ErrorData\":null,\"CustomData\":null}]"}
RAW /invoice/status {inputType 2, invoiceWithCode true} Data "[null,null]" (hai RefID: 00000606 và 00000607)
RAW /invoice/status {inputType 1, invoiceWithCode true} Data "[]" (hai TransactionID)
```

### Chưa kiểm chứng sau lần 3
- Số tiền do MISA tính/lưu (không có đường lấy lại); hiển thị hóa đơn trên giao diện MISA sandbox (chưa mở).
- MST người mua có bị MISA kiểm tra thật hay không (MST giả lập vẫn được nhận); `IsSendEmail=true` và email người mua (chủ yêu cầu không bật).
- Chiết khấu theo tỷ lệ (DiscountRate), dòng giá 0, dòng ghi chú/khuyến mãi (ItemType khác 1), tổng CRM gửi qua `order.totals` lệch 1 đồng.
- Hóa đơn 00000606 và 00000607 đều đang ở sandbox, không hủy, không có thao tác hủy nào trong lượt này. Không push, không tăng phiên bản.

Người làm báo cáo: Quỳnh, Trưởng phòng Marketing.
