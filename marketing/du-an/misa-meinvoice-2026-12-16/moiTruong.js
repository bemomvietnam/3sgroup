/**
 * Môi trường của dịch vụ: do CHỦ khai bằng MISA_MOI_TRUONG ('thu' = sandbox, 'that').
 * Không suy từ MISA_BASE_URL vì địa chỉ sandbox trùng địa chỉ gốc trong tài liệu MISA.
 * Giá trị khác hoặc bỏ trống: 'chua_xac_nhan'. Chỉ trả một nhãn, không lộ khóa hay địa chỉ.
 */
function moiTruongDichVu(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  return v === 'thu' || v === 'that' ? v : 'chua_xac_nhan';
}
module.exports = { moiTruongDichVu };
