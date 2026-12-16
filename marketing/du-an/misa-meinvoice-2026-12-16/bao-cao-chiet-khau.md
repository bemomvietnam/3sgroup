# Chiết khấu cả đơn gửi sang MISA (môi trường Thử), 16/12/2026

Chủ chốt 16:35: hóa đơn ghi MỘT "Tỷ lệ CK" và MỘT "Số tiền chiết khấu" như mẫu thật, không liệt kê từng khoản.

## Gói webhook CRM gửi (order-paid), phần mới
- Cả đơn: `discountRate` (phần trăm, 2 số lẻ), `discountAmount` (đồng, chưa thuế).
- Từng dòng: `discountRate` (cùng tỷ lệ chung), `discountAmount`, `amountWithoutVat` (sau chiết khấu), `vatAmount`.

## Tên trường MISA đã dùng (lấy từ ví dụ `unpublishview`/`publishing` chủ đã dán, chưa đối chiếu trang gốc)
- Cả hóa đơn: `DiscountRate`, `TotalDiscountAmountOC`, `TotalDiscountAmount`.
- Từng dòng: `DiscountRate`, `DiscountAmountOC`, `DiscountAmount`; `AmountOC` là thành tiền chưa chiết khấu, `AmountWithoutVATOC` là sau chiết khấu.

## Điểm tài liệu chưa nói rõ (cần chủ hoặc MISA xác nhận)
1. Tài liệu đã dán chỉ có ví dụ giá trị 0 cho `DiscountRate` cấp hóa đơn, không có bảng tham số nói đó là phần trăm hay phân số. Mã đang gửi phần trăm (22 nghĩa là 22%), theo cách ghi `DiscountRate` của dòng hàng.
2. Chưa có tài liệu nói MISA có tự tính lại hay kiểm tra `DiscountRate` x thành tiền với `DiscountAmountOC` hay không. Lần 3 (hóa đơn 00000607) chỉ chứng minh sandbox nhận chiết khấu theo số tiền từng dòng; chưa thử `DiscountRate` khác 0.
3. Hiển thị "Tỷ lệ CK / Số tiền chiết khấu" trên bản in của MISA chưa xem được; chỉ biết MISA nhận dữ liệu.

## Cách chia (cùng một hàm `hoa_don_ck.py` cho xem trước và thân gửi)
- Thành tiền dòng chưa thuế, chưa trừ chiết khấu cả đơn. Giảm giá riêng của dòng đã nằm trong thành tiền dòng, không còn gửi `discountAmount` riêng của dòng như trước.
- Tiền chiết khấu = tổng thành tiền các dòng trừ tiền chưa thuế CRM đã chốt. Tỷ lệ = tiền chiết khấu / tổng thành tiền các dòng.
- Chiết khấu chia lên từng dòng cùng tỷ lệ; phần dư làm tròn chia cho dòng có phần lẻ lớn nhất, tổng dòng đúng bằng tiền chiết khấu.
- Thuế từng dòng chia từ tiền thuế CRM đã chốt theo tỷ lệ tiền chưa thuế sau chiết khấu của dòng, tổng đúng bằng tiền thuế của đơn. Vì vậy một dòng có thể lệch tối đa 1 đồng so với thuế suất x chưa thuế dòng; tổng không lệch.
- Nhiều thuế suất: CRM hiện chỉ có một thuế suất cho mỗi đơn. Dịch vụ MISA xử lý đơn nhiều thuế suất (gọi thẳng, chưa chia sẵn): chia chiết khấu theo tỷ lệ chung theo thành tiền dòng, thuế mỗi dòng theo thuế suất riêng trên phần sau chiết khấu.
