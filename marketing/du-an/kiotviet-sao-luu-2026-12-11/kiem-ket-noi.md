
## Cập nhật 12/12/2026: tìm khóa và chạy thử script
- Khóa KiotViet nằm trong `server/mcp_servers.json`, mục `secrets` có `retailer`, `client_id`, `client_secret`, `base_url`.
- `client_id` và `client_secret` dài 144 ký tự, giống giá trị đã mã hóa lưu trong cấu hình. Xin token bằng hai giá trị này trả `invalid_client` (HTTP 400), nên script chưa dùng được. Giá trị thật chỉ Javis giải mã khi gọi tool (cần xác minh).
- Số bản ghi API báo qua tool Javis (đọc 12/12/2026): chi nhánh 1, nhóm hàng 7, hàng hóa 3.550, khách hàng 5.390, hóa đơn 7.204, trả hàng 77. Chưa lưu bản ghi nào ra đĩa.
- Script `saoluu_kiotviet.py` đã viết (chỉ đọc, thử lại, dọn trùng ID, tạo `_doi_soat.json`). Chạy 12/12: cả 24 nhóm lỗi 400 vì lý do trên, không ghi dữ liệu nào.
