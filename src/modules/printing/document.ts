// Mô tả một phiếu in (hóa đơn, tạm tính, phiếu bếp...) độc lập với máy in.
// Phiếu được dựng thành ảnh rồi mới in, để chữ tiếng Việt không bao giờ lỗi dấu (0.9.2).

export type Align = "left" | "center" | "right";

export type PrintBlock =
  | {
      type: "text";
      text: string;
      align?: Align;
      size?: number;
      bold?: boolean;
      invert?: boolean;
      ruled?: boolean;
      indent?: number;
    }
  | {
      type: "row";
      left: string;
      right: string;
      size?: number;
      bold?: boolean;
      leftWidth?: number;
      total?: boolean;
      caption?: string; // chú thích ngay dưới số tiền, cùng khung với dòng tổng
    }
  | {
      type: "cols";
      cols: { text: string; width: number; align?: Align }[];
      table?: "items" | "tax" | "kitchen";
      header?: boolean;
      size?: number;
      bold?: boolean;
    }
  | { type: "divider"; style?: "solid" | "dashed" }
  | { type: "space"; height?: number }
  | { type: "qr"; data: string; size?: number; caption?: string }
  | { type: "image"; dataUrl: string; width?: number };

export interface PrintDoc {
  title: string; // tên để ghi vào hàng đợi, ví dụ "Hóa đơn HD-000318"
  blocks: PrintBlock[];
}

export type PaperWidth = 58 | 80;

/** Phiếu trả về cho trình duyệt để in bằng hộp thoại in. */
export interface BrowserSlip {
  title: string;
  paper: PaperWidth;
  copies: number;
  svg: string;
  /** Lời báo kèm theo, ví dụ khi trạm in mất kết nối nên phải in bằng trình duyệt. */
  note?: string;
}

/** Kết quả một lần in tại quầy: tên máy in mạng đã nhận lệnh, hoặc phiếu để trình duyệt in. */
export interface PrintOutcome {
  printer: string | null;
  slip: BrowserSlip | null;
}

/** Số điểm in theo chiều ngang (203 dpi): khổ 80mm in được 72mm = 576 điểm, khổ 58mm in được 48mm = 384 điểm. */
export function paperDots(width: PaperWidth): number {
  return width === 58 ? 384 : 576;
}
