
## Cập nhật 12/12/2026: tìm khóa và chạy thử script
- Khóa KiotViet nằm trong `server/mcp_servers.json`, mục `secrets` có `retailer`, `client_id`, `client_secret`, `base_url`.
- `client_id` và `client_secret` dài 144 ký tự, giống giá trị đã mã hóa lưu trong cấu hình. Xin token bằng hai giá trị này trả `invalid_client` (HTTP 400), nên script chưa dùng được. Giá trị thật chỉ Javis giải mã khi gọi tool (cần xác minh).
- Số bản ghi API báo qua tool Javis (đọc 12/12/2026): chi nhánh 1, nhóm hàng 7, hàng hóa 3.550, khách hàng 5.390, hóa đơn 7.204, trả hàng 77. Chưa lưu bản ghi nào ra đĩa.
- Script `saoluu_kiotviet.py` đã viết (chỉ đọc, thử lại, dọn trùng ID, tạo `_doi_soat.json`). Chạy 12/12: cả 24 nhóm lỗi 400 vì lý do trên, không ghi dữ liệu nào.

## Cập nhật 12/12/2026 (lượt sau): chưa sao lưu được bản ghi nào ra đĩa
- Tool Javis chỉ lộ 8 nhóm đọc: danh mục, hàng hóa, khách hàng, hóa đơn, chi nhánh, trả hàng (kèm get theo id/mã). Chưa thấy tool cho tồn kho riêng, bảng giá, nhân viên, nhà cung cấp, đơn đặt hàng, nhập hàng, sổ quỹ (cần xác minh, có thể API có nhưng tool chưa mở).
- `javis_code` không ghi được tệp, giới hạn 40 lệnh gọi và 120 giây mỗi lần; kết quả `javis_run_tool` đi qua chat. Ước tính 7.204 hóa đơn + 5.390 khách + 3.550 hàng, mỗi bản ghi khoảng 1 KB trở lên, nên không đưa qua chat được.
- Thử 1 lệnh trả hàng (pageSize 2): total 77 khớp số đã ghi trước. Không lưu gì.
- Cách đi tiếp: (a) chủ đặt `client_id`/`client_secret` dạng chưa mã hóa vào tệp ngoài git để `saoluu_kiotviet.py` chạy; hoặc (b) Javis mở khả năng ghi tệp cho `javis_code` / xuất JSON ra thư mục ngoài vault.

## Cập nhật 12/12/2026 (lượt có Bash): đã ghi được đĩa, vẫn thiếu khóa thật
- Thư mục `C:/Users/ductu/Documents/KiotViet-saoluu-2026-12-11` ghi được. Hiện chỉ có 24 tệp JSON rỗng (`[]`) và `_doi_soat.json` do lần chạy lỗi 400 sinh ra, chưa có bản ghi KiotViet nào.
- Không tìm thấy tệp khóa chưa mã hóa nào (không có tệp tên kiot* ngoài thư mục sao lưu). Em không dùng mã nguồn Javis để giải mã khóa.
- Cần (a): đặt `retailer`, `client_id`, `client_secret` thật vào một tệp ngoài git, rồi chạy `saoluu_kiotviet.py` (cần sửa để đọc tệp đó thay vì mcp_servers.json).
