import { clientIp, limit, limitKey } from "@/modules/access/zone";
import {
  noteGateway,
  parseJson,
  readBytes,
  receivePackets,
  reply,
} from "@/modules/payments/incoming";
import { sepayGateway, sepayPacket, sepaySigned } from "@/modules/payments/sepay";

// Webhook của SePay (5.6.9): POST /api/sepay?cn=<mã chi nhánh>, ký HMAC-SHA256 ở X-SePay-Signature và
// X-SePay-Timestamp. Chữ ký tính trên nguyên văn nên phải đọc thân yêu cầu trước khi kiểm tra.
export async function POST(req: Request) {
  const ip = limitKey(clientIp((name) => req.headers.get(name)));
  if (!limit("sepay:" + ip, 300)) return reply(429);
  const gateway = await sepayGateway(new URL(req.url).searchParams.get("cn"));
  if (!gateway) return reply(401);
  const bytes = await readBytes(req);
  if (!bytes) return reply(413);
  const { link, secret } = gateway;
  const [time, signature] = ["x-sepay-timestamp", "x-sepay-signature"].map((n) =>
    req.headers.get(n),
  );
  if (!sepaySigned(secret, time, signature, bytes)) return reply(401);
  const json = parseJson(bytes);
  try {
    if (json === undefined) {
      await noteGateway(link, "Tin gửi sai dạng, chọn Content-Type là application/json trên SePay");
      return reply(400);
    }
    return reply((await receivePackets(link, [sepayPacket(json)])) ? 200 : 400);
  } catch (e) {
    console.error("[sepay] chưa ghi được giao dịch", e);
    return reply(500);
  }
}
