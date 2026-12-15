// Tên tiếng Việt của các thao tác trong nhật ký (dùng chung máy chủ và giao diện).

export const ACTION_LABELS: Record<string, string> = {
  "auth.login": "Đăng nhập",
  "auth.logout": "Đăng xuất",
  "auth.login_failed": "Đăng nhập sai mã",
  "auth.locked": "Bị khóa tạm do nhập sai",
  "auth.outside_hours": "Đăng nhập ngoài giờ được vào",
  "user.create": "Thêm người dùng",
  "user.update": "Sửa người dùng",
  "user.update_secret": "Sửa người dùng, đổi PIN",
  "user.activate": "Mở lại người dùng",
  "user.deactivate": "Ngừng người dùng",
  "user.unlock": "Mở khóa người dùng",
  "role.create": "Tạo vai trò",
  "role.copy": "Sao chép vai trò",
  "role.rename": "Đổi tên vai trò",
  "role.delete": "Xóa vai trò",
  "role.permissions": "Đổi quyền vai trò",
  "settings.update": "Đổi cài đặt",
  "printer.save": "Lưu máy in",
  "station.save": "Lưu khu chế biến",
  "print.test": "In thử",
  "queue.retry": "Chạy lại việc trong hàng đợi",
  "backup.run": "Sao lưu thủ công",
  "data.export": "Xuất dữ liệu",
  "category.create": "Thêm nhóm món",
  "category.update": "Sửa nhóm món",
  "product.create": "Thêm món",
  "product.update": "Sửa món",
  "product.price_change": "Sửa giá món",
  "product.bulk": "Sửa hàng loạt món",
  "product.delete": "Xóa món",
  "product.sold_out": "Báo hết món",
  "product.back_in_stock": "Mở bán lại món",
  "product.kitchen_hide": "Ẩn món khỏi màn bếp",
  "product.kitchen_show": "Hiện lại món trên màn bếp",
  "modifier_group.save": "Lưu nhóm topping, lựa chọn",
  "modifier_group.delete": "Xóa nhóm topping, lựa chọn",
  "note_group.save": "Lưu ghi chú mẫu",
  "note_group.delete": "Xóa ghi chú mẫu",
  "menu.import": "Nhập thực đơn từ Excel",
  "area.save": "Lưu khu vực",
  "table.save": "Lưu bàn",
  "table.bulk_create": "Thêm bàn hàng loạt",
  "table.delete": "Xóa bàn",
  "order.open": "Mở đơn",
  "order.send_kitchen": "Gửi bếp",
  "order.weigh": "Nhập cân",
  "order.item_void": "Hủy món đã gửi bếp",
  "order.item_return": "Kiểm đồ, khách trả lại",
  "order.cancel": "Hủy đơn",
  "order.price_edit": "Món ngoài thực đơn, sửa giá",
  "order.move_table": "Chuyển bàn",
  "order.attach_table": "Gắn thêm bàn vào đơn",
  "order.detach_table": "Bỏ bàn khỏi đơn",
  "order.change_type": "Đổi loại đơn",
  "order.merge": "Ghép đơn",
  "order.split": "Tách bàn, tách hóa đơn",
  "order.item_discount": "Giảm giá món",
  "order.discount": "Giảm giá cả đơn",
  "order.surcharge": "Bật tắt thu khác trên đơn",
  "surcharge.save": "Lưu khoản thu khác",
  "surcharge.delete": "Xóa khoản thu khác",
  "cancel_reason.save": "Sửa lý do hủy, giảm giá",
  "default_item.save": "Sửa món tự thêm khi mở đơn",
  "table.import": "Nhập bàn từ Excel",
  "print_template.save": "Lưu mẫu in",
  "order.provisional": "In tạm tính",
  "order.customer": "Gắn khách hàng vào đơn",
  "order.complete": "Thu đủ tiền, hoàn tất đơn",
  "einvoice.reissue": "Phát hành lại hóa đơn điện tử",
  "einvoice.correct": "Sửa hóa đơn điện tử đã phát hành",
  "order.reprint_receipt": "In lại hóa đơn",
  "payment.collect": "Thu tiền",
  "payment.void": "Hủy khoản đã thu",
  "payment_method.save": "Sửa hình thức thanh toán",
  "customer.create": "Thêm khách hàng",
  "shift.open": "Mở ca",
  "shift.close": "Kết ca",
  "shift.reprint": "In lại phiếu bàn giao ca",
  "cash.in": "Lập phiếu thu",
  "cash.out": "Lập phiếu chi",
  "cash.void": "Hủy phiếu thu chi",
  "cash.drawer_open": "Mở két",
  "refund.create": "Lập phiếu hoàn tiền",
  "refund.reprint": "In lại phiếu hoàn tiền",
  "report.print": "In báo cáo",
};

export const ACTION_CATEGORIES: { value: string; label: string; prefixes: string[] }[] = [
  { value: "auth", label: "Đăng nhập", prefixes: ["auth."] },
  { value: "staff", label: "Nhân viên, quyền", prefixes: ["user.", "role."] },
  {
    value: "settings",
    label: "Cài đặt",
    prefixes: ["settings.", "printer.", "station.", "print_template.", "payment_method."],
  },
  {
    value: "menu",
    label: "Thực đơn, bàn",
    prefixes: [
      "menu.",
      "product.",
      "category.",
      "modifier_group.",
      "note_group.",
      "table.",
      "area.",
    ],
  },
  { value: "order", label: "Bán hàng", prefixes: ["order.", "table_ops.", "customer."] },
  {
    value: "payment",
    label: "Thu tiền, ca",
    prefixes: ["payment.", "shift.", "cash.", "report.", "refund."],
  },
  { value: "system", label: "Hệ thống", prefixes: ["queue.", "backup.", "print.", "data."] },
];

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

/** Tên tiếng Việt của các trường ghi trong trước/sau (khóa lưu không dấu cho gọn). */
export const FIELD_LABELS: Record<string, string> = {
  lan_sai: "Lần sai",
  khoa_den: "Khóa đến",
  ket_qua: "Kết quả",
  so_quyen: "Số quyền",
  trang_thai: "Trạng thái",
  so_lan: "Số lần",
  dia_chi: "Địa chỉ",
  kho: "Khổ",
  dang_dung: "Đang dùng",
  ten: "Tên",
  may_in: "Máy in",
  du_phong: "Dự phòng",
  vai_tro: "Vai trò",
  gia: "Giá",
  so_luong: "Số lượng",
  ban: "Bàn",
  so_khach: "Số khách",
  mon: "Món",
  cho_can: "Chờ cân",
  huy: "Số lượng hủy",
  tra_lai: "Trả lại",
  con_tinh_tien: "Còn tính tiền",
  tong: "Tổng tiền",
  ly_do: "Lý do",
  dang_ban: "Đang bán",
  thue: "Thuế suất",
  nhom: "Nhóm",
  het_den: "Hết đến",
  lua_chon: "Lựa chọn",
  ghi_chu: "Ghi chú",
  them_moi: "Thêm mới",
  cap_nhat: "Cập nhật",
  khu_vuc: "Khu vực",
  so_ghe: "Số ghế",
  so_ban: "Số bản in",
  moi_mon_mot_phieu: "Mỗi món một phiếu",
  nhom_them: "Thêm nhóm món",
  nhom_bo: "Bỏ nhóm món",
  khu: "Khu chế biến",
  mau: "Mẫu in",
  thay_doi: "Thay đổi",
  loai: "Loại đơn",
  bo_ban: "Bỏ bàn",
  ghep_vao: "Ghép vào",
  nhan_tu: "Nhận từ",
  giu_ban_nguon: "Giữ bàn nguồn",
  cach_tach: "Cách tách",
  sang: "Sang",
  tu: "Từ",
  giam_gia: "Giảm giá",
  giam_gia_don: "Giảm giá cả đơn",
  gia_goc: "Giá gốc",
  thu_khac: "Thu khác",
  cach_tinh: "Cách tính",
  tu_ap_dung: "Tự áp dụng",
  lan_in: "Lần in",
  hinh_thuc: "Hình thức",
  so_tien: "Số tiền",
  khach_dua: "Khách đưa",
  tien_thua: "Tiền thừa",
  tham_chieu: "Tham chiếu",
  chia_deu: "Chia đều",
  con_phai_thu: "Còn phải thu",
  hoa_don_cong_ty: "Hóa đơn công ty",
  khach: "Khách",
  so_dien_thoai: "Số điện thoại",
  tai_khoan: "Tài khoản nhận",
  may_pos: "Máy POS",
  tien_dau_ca: "Tiền đầu ca",
  tien_ly_thuyet: "Tiền mặt lý thuyết",
  tien_dem: "Tiền đếm được",
  chenh_lech: "Chênh lệch",
  so_hoa_don: "Số hóa đơn",
  doanh_thu: "Doanh thu",
  lech_the: "Lệch tiền thẻ",
  loai_phieu: "Loại phiếu",
  nguoi: "Người nộp, nhận",
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function valueText(val: unknown): string {
  if (val === true) return "có";
  if (val === false) return "không";
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "string" && ISO_DATE.test(val)) {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit",
      });
    }
  }
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

/** Hiển thị gọn giá trị trước/sau trong bảng nhật ký. */
export function describeValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v !== "object") return valueText(v);
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length === 0) return "—";
  if (entries.length === 1 && (entries[0][0] === "ket_qua" || entries[0][0] === "so_quyen"))
    return valueText(entries[0][1]);
  return entries
    .map(([k, val]) => `${FIELD_LABELS[k] ?? k.replace(/_/g, " ")}: ${valueText(val)}`)
    .join(" · ");
}
