# Kiểm tra phần phát hành hóa đơn điện tử trên CRM (chỉ đọc)

Ngày kiểm: 15/12/2026. Bản đang chạy: 3a9917b (VERSION 0.1.70), đọc tại CRM-mebe-chay/ban. Mã nguồn output/crm-mebe (main 6c63e84) CŨ HƠN bản chạy: thiếu phần điều chỉnh giảm. Mọi mục dưới đây dựa trên bản đang chạy.
Không sửa mã, không đưa lên, không gọi MISA. Không ghi khóa, số điện thoại, số tiền cụ thể.

## 1. Trạng thái thật: THIẾU (chưa dùng được để phát hành thật)
- Đã thấy trong mã: có đủ nút và luồng (Cài đặt, Kế toán, Hóa đơn điện tử; xem trước, phát hành một đơn, hàng loạt đơn bán buôn, làm tay, kiểm trạng thái, chờ điều chỉnh) trong hoa_don_dien_tu.py và local/hoa_don_dien_tu.js.
- Phần gọi MISA CHƯA VIẾT: misa_hoa_don.py 39 dòng, cả bốn hàm (kiểm kết nối, phát hành, tra trạng thái, lấy đầu vào) đều chỉ `raise ChuaCauHinh` (dòng 22 đến 39). Chưa có lấy token, tải PDF/XML. Lý do ghi trong file: chưa có tài liệu API chính thức của MISA.
- Môi trường: mã chỉ cho gửi ở môi trường Thử, chọn Thật thì chặn (hoa_don_dien_tu.py `_ket_noi_gui`, dòng 395 đến 402).
- Dữ liệu thật (đọc chỉ đọc crm.sqlite3 mặc định ở thư mục CRM-mebe-local; chưa xác minh biến CRM_LOCAL_DATA của tiến trình đang chạy có trỏ đúng file này): hddt_ket_noi 0 dòng (chưa cấu hình kết nối nào), hddt_hoa_don 0 dòng (chưa có hóa đơn phát hành hay ghi tay), hddt_nha_cung_cap 0, hddt_dieu_chinh 0. Chỉ có 1 đơn (NPP, trạng thái mới).
- Cấu hình công ty đã có tên nhưng CHƯA có mã số thuế người bán; chưa lưu mẫu số, ký hiệu mặc định.

## 2. Chống phát hành trùng: ỔN (ở mức mã)
- Mỗi đơn đúng một dòng hddt_hoa_don (don_hang_id duy nhất), mã tham chiếu `CRM-<mã đơn>-<8 ký tự ngẫu nhiên>` tạo một lần (dòng 365 đến 377); ghi đè chỉ khi trạng thái cũ là cho_lap hoặc loi.
- Bấm hai lần: `_giu_don` chỉ một lượt thắng, lượt sau báo "đã có hóa đơn hoặc đang được xử lý".
- Đánh dấu "đang gửi" và commit TRƯỚC khi gọi ra ngoài (dòng 409); mất mạng hoặc quá giờ thành "chưa rõ", chặn gửi lại, bắt tra theo mã tham chiếu (dòng 421, 517 đến 540). Đang gửi thì chờ 2 phút mới cho kiểm.
- Lưu ý: vì bộ nối chưa viết nên các nhánh tra lại này mới chạy được với bản giả trong test, chưa thử với MISA thật (chưa xác minh MISA có nhận mã tham chiếu này để tra trùng hay không).

## 3. Dữ liệu trên hóa đơn khớp đơn: ỔN có điều kiện
- Người mua lấy theo hồ sơ khách (tên đơn vị, MST, địa chỉ, email); khách buôn thiếu địa chỉ hoặc email bị chặn; thiếu MST khách buôn chỉ cảnh báo, không chặn (dòng 238 đến 245, 338).
- Dòng hàng: tên hóa đơn, số lượng, đơn giá, giảm dòng, hàng tặng ghi 0đ, combo ghi thành phần không tính tiền (dòng 247 đến 258). VAT lấy qua quy_don.vat_don, cùng cách CRM đang dùng (dòng 262).
- Chiết khấu quà: `giam_ca_don = giam_gia + chiet_khau_qua` (dòng 269) và tổng tính trừ cả hai (quy_don.py dòng 137, ghi rõ tiền quà trừ là chiết khấu thương mại). Đúng chốt của anh Tùng về số tiền, nhưng hóa đơn gộp chung với giảm giá, KHÔNG tách dòng riêng ghi "chiết khấu bán hàng từ quà" (cần kế toán xem có yêu cầu tách).
- Phí giao hàng nằm ngoài hóa đơn theo quy định CRM hiện hành (quy_don.py).
- Đúng bên mua: bản chụp lấy theo khách của đơn. Chưa xác minh bằng dữ liệu thật việc "công ty xuất cho NPP, NPP tự xuất cho đại lý của mình": mã không thấy chỗ phân biệt người bán là NPP, người bán luôn lấy từ cấu hình công ty (`_cong_ty`, dòng 226 đến 229). THIẾU.
- Chưa có kiểm nào đối chiếu tổng dòng với tổng hóa đơn lệch 1 đồng do làm tròn (tài liệu quy_don nói số tách từng dòng có thể lệch tổng 1 đồng).

## 4. Điều kiện chặn: ỔN, một điểm cần chủ chốt
- Chỉ phát hành khi đơn ở trạng thái "hoàn thành" (dòng 301). Đơn bán buôn chờ kế toán duyệt bị chặn cấp hàng (duyet_don.kiem_cap_hang) nên không thể tới hoàn thành: chặn gián tiếp, không có kiểm tra duyệt trực tiếp trong hoa_don_dien_tu.py. Bản bàn giao ghi "chờ anh quyết" nay đã thành chặn thực tế.
- Đơn hủy hoặc hoàn trả: không phát hành (trạng thái khác hoan_thanh); đơn hoàn mà chưa có hóa đơn có câu chặn riêng. Hóa đơn đã phát hành rồi đơn mới hủy hoặc hoàn: hủy chỉ hiện nhắc "xử lý trên phần mềm nhà cung cấp"; hoàn trả có luồng điều chỉnh.
- Phân quyền: quyền hoa_don.phat_hanh gắn quản lý và kế toán (chủ có mọi quyền), kèm quyền xem đơn, xem giá, xem công nợ chi nhánh và quyền xem khách (quyen.py dòng 58, 65; hoa_don_dien_tu.py dòng 208 đến 222). Cài đặt kết nối chỉ chủ và kế toán.

## 5. Các trường hợp kế toán dặn
- Hóa đơn 0đ cho quà tặng: THIẾU. Đơn tổng 0 bị chặn "giá trị lớn hơn 0" (dòng 266); chỉ dòng tặng trong đơn có tiền được ghi 0đ. Không có hóa đơn riêng cho quà.
- Điều chỉnh khi hàng trả lại: CÓ (bản đang chạy, không có ở main). Soạn nháp và ghi tay số hóa đơn điều chỉnh giảm toàn bộ, lập bên ngoài, không gọi MISA; chỉ hoàn cả đơn, chưa hỗ trợ điều chỉnh một phần. Căn cứ pháp lý ghi trong mã là Thông tư 91/2026/TT-BTC (chưa xác minh nguồn hiện hành).
- Hóa đơn thưởng cont và thưởng tích lũy công ty xuất cho NPP: THIẾU. Không thấy mã nào lập hóa đơn từ khoản thưởng (grep thuong, cont, tich_luy trong hoa_don_dien_tu.py không ra); luồng chỉ xuất theo đơn hàng.

## 6. Test
- Python (bản sao của bản chạy, tại thư mục tạm, không chạy trong ban): test_hoa_don_dien_tu.py (15 test) và test_dieu_chinh_hoa_don.py: 24 đạt, 0 lỗi, 326 giây. Test bộ nối chỉ kiểm bản chưa cấu hình và bản giả, không chứng minh gọi MISA thật.
- Không có test cho: người bán NPP, hóa đơn thưởng, hóa đơn 0đ, chiết khấu quà hiện ra trên bản chụp (không thấy chuỗi chiet_khau_qua trong test_hoa_don_dien_tu.py).
- local/kiem_hoa_don_dien_tu.mjs (kiểm giao diện bằng Chrome): CHƯA CHẠY ĐƯỢC. Chrome có nhưng không mở được cổng gỡ lỗi (lỗi `targets[0]` không có), lỗi môi trường chưa tìm nguyên nhân. Chưa xác minh phần giao diện.

## Danh sách thiếu sót theo mức nghiêm trọng
1. (Chặn thật) Bộ nối MISA chưa viết, chưa có kết nối nào; cần tài liệu API MISA và khóa Thử trước khi phát hành tự động. Hiện chỉ làm tay được.
2. Thiếu mã số thuế người bán ở cấu hình công ty (cảnh báo ở xem trước); mẫu số, ký hiệu mặc định chưa điền.
3. Chưa có luồng hóa đơn thưởng cont, thưởng tích lũy công ty xuất cho NPP.
4. Chưa có người bán là NPP (NPP xuất cho đại lý của mình); người bán luôn là công ty.
5. Chưa có hóa đơn 0đ cho quà tặng riêng; đơn tổng 0 bị chặn.
6. Chiết khấu quà gộp chung giảm giá trên hóa đơn, chưa tách dòng; cần kế toán xác nhận.
7. Khách buôn thiếu MST chỉ cảnh báo, không chặn.
8. Điều chỉnh chỉ cả đơn, chưa có trả một phần; hủy đơn đã phát hành chưa có luồng riêng (chỉ nhắc).
9. Nguồn output/crm-mebe (main) chưa có phần điều chỉnh của bản đang chạy: bản chạy đi trước main, cần theo dõi khi gộp.
10. Kiểm giao diện .mjs chưa chạy được; chưa có test cho các thiếu sót 3 đến 5.

Người làm báo cáo: Quỳnh, Trưởng phòng Marketing (điều phối việc CRM).
