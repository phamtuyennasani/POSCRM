// Mã VietQR chuyển khoản đúng số tiền (1B.3.5, KE-HOACH 5.4), theo chuẩn EMVCo mà NAPAS dùng cho
// chuyển nhanh 24/7. Hàm thuần, dùng chung cho máy chủ (in tạm tính) và màn thu ngân (hiện mã).
// Có hàm đọc ngược để kiểm thử: giải mã lại phải ra đúng ngân hàng, số tài khoản, số tiền (T1B.13).

/** Ngân hàng thường gặp và mã BIN của NAPAS. Ngân hàng khác nhập tay mã BIN 6 số. */
export const VIETQR_BANKS: { bin: string; short: string; name: string }[] = [
  { bin: "970436", short: "Vietcombank", name: "Ngân hàng TMCP Ngoại thương Việt Nam" },
  { bin: "970415", short: "VietinBank", name: "Ngân hàng TMCP Công thương Việt Nam" },
  { bin: "970418", short: "BIDV", name: "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam" },
  { bin: "970405", short: "Agribank", name: "Ngân hàng Nông nghiệp và Phát triển Nông thôn" },
  { bin: "970407", short: "Techcombank", name: "Ngân hàng TMCP Kỹ thương Việt Nam" },
  { bin: "970422", short: "MB", name: "Ngân hàng TMCP Quân đội" },
  { bin: "970416", short: "ACB", name: "Ngân hàng TMCP Á Châu" },
  { bin: "970432", short: "VPBank", name: "Ngân hàng TMCP Việt Nam Thịnh Vượng" },
  { bin: "970423", short: "TPBank", name: "Ngân hàng TMCP Tiên Phong" },
  { bin: "970403", short: "Sacombank", name: "Ngân hàng TMCP Sài Gòn Thương Tín" },
  { bin: "970437", short: "HDBank", name: "Ngân hàng TMCP Phát triển TP.HCM" },
  { bin: "970441", short: "VIB", name: "Ngân hàng TMCP Quốc tế Việt Nam" },
  { bin: "970443", short: "SHB", name: "Ngân hàng TMCP Sài Gòn - Hà Nội" },
  { bin: "970448", short: "OCB", name: "Ngân hàng TMCP Phương Đông" },
  { bin: "970426", short: "MSB", name: "Ngân hàng TMCP Hàng Hải Việt Nam" },
  { bin: "970440", short: "SeABank", name: "Ngân hàng TMCP Đông Nam Á" },
  { bin: "970431", short: "Eximbank", name: "Ngân hàng TMCP Xuất Nhập khẩu Việt Nam" },
  { bin: "970449", short: "LPBank", name: "Ngân hàng TMCP Lộc Phát Việt Nam" },
  { bin: "970428", short: "Nam A Bank", name: "Ngân hàng TMCP Nam Á" },
  { bin: "970409", short: "Bac A Bank", name: "Ngân hàng TMCP Bắc Á" },
  { bin: "970454", short: "BVBank", name: "Ngân hàng TMCP Bản Việt" },
  { bin: "970412", short: "PVcomBank", name: "Ngân hàng TMCP Đại Chúng Việt Nam" },
  { bin: "970425", short: "ABBANK", name: "Ngân hàng TMCP An Bình" },
  { bin: "970427", short: "VietABank", name: "Ngân hàng TMCP Việt Á" },
  { bin: "970452", short: "KienlongBank", name: "Ngân hàng TMCP Kiên Long" },
  { bin: "970419", short: "NCB", name: "Ngân hàng TMCP Quốc Dân" },
  { bin: "970433", short: "VietBank", name: "Ngân hàng TMCP Việt Nam Thương Tín" },
  { bin: "970438", short: "BaoViet Bank", name: "Ngân hàng TMCP Bảo Việt" },
  { bin: "970430", short: "PGBank", name: "Ngân hàng TMCP Thịnh vượng và Phát triển" },
  { bin: "970400", short: "Saigonbank", name: "Ngân hàng TMCP Sài Gòn Công Thương" },
  { bin: "970424", short: "Shinhan Bank", name: "Ngân hàng TNHH MTV Shinhan Việt Nam" },
  { bin: "970457", short: "Woori", name: "Ngân hàng TNHH MTV Woori Việt Nam" },
  { bin: "546034", short: "CAKE", name: "Ngân hàng số CAKE by VPBank" },
  { bin: "546035", short: "Ubank", name: "Ngân hàng số Ubank by VPBank" },
  { bin: "963388", short: "Timo", name: "Ngân hàng số Timo by BVBank" },
];

export function bankByBin(bin: string) {
  return VIETQR_BANKS.find((b) => b.bin === bin) ?? null;
}

export interface VietQrInput {
  bin: string; // mã BIN 6 số của ngân hàng nhận
  accountNo: string; // số tài khoản nhận
  amount?: number | null; // để trống là mã tĩnh, khách tự nhập số tiền
  content?: string | null; // nội dung chuyển khoản
}

const GUID = "A000000727"; // mã định danh của NAPAS
const SERVICE_TO_ACCOUNT = "QRIBFTTA"; // chuyển nhanh tới số tài khoản

function tlv(id: string, value: string) {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/** CRC-16/CCITT-FALSE (đa thức 0x1021, khởi tạo 0xFFFF), 4 ký tự hệ 16 viết hoa. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * Nội dung chuyển khoản theo mã đơn, chỉ chữ và số để app ngân hàng nào cũng giữ nguyên:
 * "DH-000123" thành "DH000123". Tối đa 25 ký tự theo chuẩn.
 */
export function transferContent(code: string): string {
  return code
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .replace(/[^A-Za-z0-9 ]/g, "")
    .toUpperCase()
    .slice(0, 25);
}

export function validateVietQrInput(input: VietQrInput): string | null {
  if (!/^\d{6}$/.test(input.bin)) return "Mã ngân hàng (BIN) phải gồm 6 chữ số";
  if (!/^[0-9A-Za-z]{4,19}$/.test(input.accountNo))
    return "Số tài khoản chỉ gồm chữ số hoặc chữ cái, từ 4 đến 19 ký tự";
  if (input.amount != null && (!Number.isInteger(input.amount) || input.amount <= 0))
    return "Số tiền phải là số nguyên dương";
  if (input.amount != null && String(input.amount).length > 13) return "Số tiền quá lớn";
  return null;
}

/** Dựng chuỗi VietQR; đưa chuỗi này vào mã QR là khách quét bằng app ngân hàng nào cũng được. */
export function buildVietQr(input: VietQrInput): string {
  const err = validateVietQrInput(input);
  if (err) throw new Error(err);
  const beneficiary = tlv("00", input.bin) + tlv("01", input.accountNo);
  const account = tlv("00", GUID) + tlv("01", beneficiary) + tlv("02", SERVICE_TO_ACCOUNT);
  const content = input.content ? transferContent(input.content) : "";
  let s =
    tlv("00", "01") +
    tlv("01", input.amount ? "12" : "11") +
    tlv("38", account) +
    tlv("53", "704") +
    (input.amount ? tlv("54", String(input.amount)) : "") +
    tlv("58", "VN") +
    (content ? tlv("62", tlv("08", content)) : "");
  s += "6304";
  return s + crc16(s);
}

/** Tách chuỗi dạng mã-độ dài-giá trị thành danh sách các trường. */
export function parseTlv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while (i < text.length) {
    const id = text.slice(i, i + 2);
    const len = Number(text.slice(i + 2, i + 4));
    if (id.length < 2 || !Number.isInteger(len) || i + 4 + len > text.length)
      throw new Error("Chuỗi VietQR không đúng cấu trúc");
    out[id] = text.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

/** Đọc ngược chuỗi VietQR: ngân hàng, số tài khoản, số tiền, nội dung, mã kiểm tra có đúng không. */
export function parseVietQr(payload: string) {
  const top = parseTlv(payload);
  const account = parseTlv(top["38"] ?? "");
  const beneficiary = parseTlv(account["01"] ?? "");
  const extra = top["62"] ? parseTlv(top["62"]) : {};
  const body = payload.slice(0, -4);
  return {
    guid: account["00"] ?? null,
    service: account["02"] ?? null,
    bin: beneficiary["00"] ?? null,
    accountNo: beneficiary["01"] ?? null,
    amount: top["54"] ? Number(top["54"]) : null,
    currency: top["53"] ?? null,
    country: top["58"] ?? null,
    content: extra["08"] ?? null,
    dynamic: top["01"] === "12",
    crcOk: payload.slice(-4) === crc16(body) && payload.slice(-8, -4) === "6304",
  };
}
