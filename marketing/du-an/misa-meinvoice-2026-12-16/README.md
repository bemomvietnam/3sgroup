# Kết nối MISA meInvoice với CRM Mẹ và Bé (bản sửa 16/12/2026)

Chạy: `npm install`, copy `env.example` thành `.env`, điền khóa qua biến môi trường, `npm start`. Kiểm: `npm run check`, `npm test` (test dùng bản giả, không gọi MISA).

## Đã sửa so với bản gốc
- `misaAuth.js`: chống gọi /token trùng khi nhiều lời gọi đồng thời; cache token ra tệp (`MISA_TOKEN_CACHE`, quyền 0600, chỉ nhận đúng MST, user, client); 2FA giữ trạng thái chờ OTP nên không đốt lượt /token; không đoán hạn token 14 ngày, thiếu ExpiresIn thì cache 1 giờ.
- `misaInvoiceClient.js`: giới hạn 10 lượt/60 giây cho từng endpoint (hàng đợi); `publishInvoices` tự cắt lô 30, khớp kết quả theo RefID, lỗi từng hóa đơn không hỏng cả lô; mất mạng đánh dấu `unknownOutcome` (phải tra status theo RefID, không gửi lại bừa); tra status tối đa 30 mã; ngày hóa đơn theo giờ Việt Nam và nhận cả chuỗi; kiểm dữ liệu đơn trước khi gửi.
- `server.js`: thêm `/webhooks/crm/orders-paid` (hàng loạt), `/admin/misa/check`, `/admin/misa/2fa` (bảo vệ bằng `MISA_ADMIN_TOKEN`), tra status theo RefID (`?by=ref`).
- Thêm `verifySignature.js` (bản gốc gọi file này nhưng không có), `package.json`, `.gitignore`.

## Chưa thử với MISA thật (thiếu tài khoản sandbox)
Toàn bộ lời gọi thật: tên field trả về của /token, /templates, /publishing, /status; giá trị Status "Processing"; cách MISA báo 2FA; việc ClientSecret gửi ở header; ngày hết hạn token. Tên field `order.*` của CRM cũng là giả định. Cần chạy sandbox trước khi dùng thật.
