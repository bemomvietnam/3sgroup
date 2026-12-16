# Danh sách mẫu hóa đơn MISA nhìn thấy được (16/12/2026, chỉ đọc)

Nguồn: GET /invoice/templates qua `getTemplates` của dịch vụ MISA, năm 2026, môi trường do tài khoản trong .env quyết định (nhãn MISA_MOI_TRUONG đã khai). Chỉ gọi lấy danh sách, không phát hành, không ghi gì lên MISA. Khóa và token không in ra.

## Kết quả theo tham số
| invoiceWithCode | ticket | Số mẫu |
|---|---|---|
| true (có mã CQT) | false | 26 |
| false (không mã) | false | 7 |
| true / false | true (vé) | 0 |

## 26 mẫu có mã CQT (khớp "Hóa đơn có mã của CQT")
Trường "loại" lấy từ InvoiceType trả về; ý nghĩa từng số là suy ra từ tên mẫu, chưa đối chiếu tài liệu MISA.

| Mẫu số | Ký hiệu | Tên mẫu | InvoiceType | Nhiều thuế suất | Ghi chú |
|---|---|---|---|---|---|
| 1 | 1C26MAB | GTGT khởi tạo từ máy tính tiền_Khách Sạn_Nhiều Thuế Suất | 10 | có | MTT, đầu danh sách |
| 1 | 1C26MEZ | GTGT khởi tạo từ máy tính tiền | 10 | có | MTT |
| 1 | 1C26MKE | GTGT MTT - Vận tải test | 10 | có | MTT, SpecificInvoiceType 2 |
| 1 | 1C26MTH | GTGT MTT_TIỂU HIỀM | 10 | có | MTT |
| 1 | 1C26MWB | GTGT MTT WEUP | 10 | có | MTT |
| 1 | 1C26MXX | GTGT MTT - MẪU NHIỀU THUẾ | 10 | có | MTT |
| 1 | 1C26MYY | GTGT MTT - cơ bản | 10 | không | MTT |
| 1 | 1C26MZZ | GTGT MTT - AHT BIOMED | 10 | có | MTT |
| 1 | 1C26TAH | GTGT Công nghiệp chế biến chế tạo, nhiều thuế suất | 1 | có | không phải MTT |
| 1 | 1C26TAK | GTGT - AKA MEDIA TEST | 1 | có | |
| 1 | 1C26TBG | GTGT KIMSTELL | 1 | không | |
| 1 | 1C26TDV | GTGT DV | 1 | có | |
| 1 | 1C26TFT | GTGT - VC | 1 | không | |
| 1 | 1C26THL | GTGT | 1 | không | |
| 1 | 1C26TNA | GTGT - Có mã - Nhiều thuế - Cơ bản | 1 | có | |
| 1 | 1C26TNT | GTGT - nhiều thuế cơ bản | 1 | có | |
| 1 | 1C26TTH | GTGT - KCN Tân Hiệp | 1 | không | |
| 1 | 1C26TTT | GTGT - mẫu test Thánh Tâm | 1 | không | |
| 1 | 1C26TVN | VietNet - Xăng dầu kiểm thử | 1 | không | IsPublished=false, mẫu xăng dầu |
| 1 | 1C26TVU | GTGT IMAP | 1 | có | |
| 1 | 1C26TXM | GTGT mẫu kinh doanh xe có mã | 1 | không | SpecificInvoiceType 1 |
| 1 | 1C26TYY | GTGT - cơ bản | 1 | không | |
| 2 | 2C26MYT | Hóa đơn bán hàng khởi tạo từ máy tính tiền | 11 | không | MTT, bán hàng |
| 2 | 2C26TYY | Hóa đơn bán hàng - cơ bản | 2 | không | bán hàng (không khấu trừ) |
| 6 | 6C26BYY | PXK hàng gửi bán đại lý | 5 | không | phiếu xuất kho |
| 6 | 6C26NYY | PXK kiêm vận chuyển nội bộ | 4 | không | phiếu xuất kho |

Có 9 mẫu có chữ M ở vị trí thứ 4 (8 mẫu mẫu số 1 và 2C26MYT), 17 mẫu còn lại không phải MTT.

## 7 mẫu không mã (loại trừ vì Hình thức đang chọn là có mã)
1K26TBH, 1K26TCT, 1K26TGP, 1K26TNC (nhiều thuế có CK), 1K26TNT, 1K26TXM, 1K26TYY.

## Mẫu CRM đang chọn khi phát hành
- Mã dịch vụ `server.js` hàm `pickTemplate`: gọi getTemplates({invoiceWithCode:true}), nếu không có invTemplateNo thì lấy phần tử đầu danh sách. CRM không gửi ký hiệu sang MISA.
- Phần tử đầu hôm nay là **1C26MAB / mẫu số 1**: mẫu "khởi tạo từ máy tính tiền_Khách Sạn_Nhiều Thuế Suất", có mã CQT, nhiều thuế suất. Trùng với 3 lần phát hành thử trước (hóa đơn 00000606, 00000607).
- Giá trị ô mặc định mẫu số và ký hiệu trong Cài đặt CRM thật: chưa đọc được (không đăng nhập CRM).

## Đối chiếu với ảnh "Tùy chọn hóa đơn điện tử"
- Hình thức "có mã của CQT": khớp, mẫu chọn thuộc nhóm có mã.
- Phương pháp khấu trừ: danh sách không có trường ghi phương pháp thuế. Suy từ tên và InvoiceType: loại 1 và 10 là GTGT (khấu trừ), loại 2 và 11 là hóa đơn bán hàng (trực tiếp). 1C26MAB là GTGT nên khớp, nhưng chưa xác minh với MISA.
- Ảnh chưa cho biết chụp từ tài khoản Thử hay thật; danh sách này đến từ tài khoản trong .env.

## Điểm cần chủ quyết
1. 1C26MAB là mẫu khách sạn và máy tính tiền, chọn chỉ vì đứng đầu danh sách, không phải vì hợp bán bỉm. Theo quy tắc chữ M đã chốt, mọi đơn qua mẫu này miễn MST người mua.
2. Mẫu hợp bán hàng hóa nhiều thuế suất, không phải MTT, có mã: 1C26TNA (GTGT có mã nhiều thuế cơ bản), 1C26TNT, 1C26TYY (một thuế suất). Mẫu nào là mẫu thật của Bemom thì chủ chọn.
3. Có mở rộng dịch vụ MISA để CRM chỉ định đúng ký hiệu khi phát hành không, thay vì lấy mẫu đầu danh sách?

Người làm báo cáo: Quỳnh, Trưởng phòng Marketing.
