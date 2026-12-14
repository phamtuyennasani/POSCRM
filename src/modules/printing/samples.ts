import type { PrintDoc } from "./document";

// Hóa đơn mẫu để in thử (0.9.2, 0.9.4).
export function sampleReceipt(store: { name: string; address?: string; phone?: string }): PrintDoc {
  return {
    title: "In thử hóa đơn mẫu",
    blocks: [
      { type: "text", text: store.name || "Nhà hàng", align: "center", size: 30, bold: true },
      ...(store.address
        ? [{ type: "text" as const, text: store.address, align: "center" as const, size: 20 }]
        : []),
      ...(store.phone
        ? [
            {
              type: "text" as const,
              text: `ĐT: ${store.phone}`,
              align: "center" as const,
              size: 20,
            },
          ]
        : []),
      { type: "space", height: 6 },
      { type: "text", text: "HÓA ĐƠN BÁN HÀNG (IN THỬ)", align: "center", size: 26, bold: true },
      { type: "row", left: "Bàn 3 · 4 khách", right: "HD-000318", size: 20 },
      { type: "row", left: "Thu ngân: Mai", right: "14/12/2026 11:42", size: 20 },
      { type: "divider" },
      {
        type: "cols",
        bold: true,
        size: 20,
        cols: [
          { text: "Món", width: 50 },
          { text: "SL", width: 12, align: "center" },
          { text: "Thành tiền", width: 38, align: "right" },
        ],
      },
      {
        type: "cols",
        size: 22,
        cols: [
          { text: "Lẩu thái hải sản", width: 50 },
          { text: "2", width: 12, align: "center" },
          { text: "360.000", width: 38, align: "right" },
        ],
      },
      {
        type: "cols",
        size: 22,
        cols: [
          { text: "Cá chẽm hấp xì dầu (kg)", width: 50 },
          { text: "1,35", width: 12, align: "center" },
          { text: "432.000", width: 38, align: "right" },
        ],
      },
      {
        type: "cols",
        size: 22,
        cols: [
          { text: "Bia Tiger lon ¹⁰", width: 50 },
          { text: "5", width: 12, align: "center" },
          { text: "125.000", width: 38, align: "right" },
        ],
      },
      {
        type: "cols",
        size: 22,
        cols: [
          { text: "Rau muống xào tỏi", width: 50 },
          { text: "1", width: 12, align: "center" },
          { text: "65.000", width: 38, align: "right" },
        ],
      },
      { type: "divider" },
      { type: "row", left: "Tiền hàng", right: "982.000", size: 22 },
      { type: "row", left: "Phí phục vụ 5%", right: "49.100", size: 22 },
      { type: "row", left: "Làm tròn", right: "−100", size: 22 },
      { type: "row", left: "TỔNG THANH TOÁN", right: "1.031.000đ", size: 28, bold: true },
      { type: "divider" },
      {
        type: "text",
        text: "Đủ dấu tiếng Việt: ă â đ ê ô ơ ư · Ă Â Đ Ê Ô Ơ Ư · ỹ ỵ ự ừ ữ ẫ ậ ẻ ẽ",
        size: 20,
      },
      {
        type: "qr",
        data: "https://poscrm.local/tra-cuu/HD-000318",
        size: 200,
        caption: "Mã tra cứu hóa đơn",
      },
      {
        type: "text",
        text: "Cảm ơn quý khách, hẹn gặp lại!",
        align: "center",
        size: 22,
        bold: true,
      },
    ],
  };
}
