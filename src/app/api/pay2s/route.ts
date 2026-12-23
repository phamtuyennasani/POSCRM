import { clientIp, limit, limitKey } from "@/modules/access/zone";
import { parseJson, readBytes, receivePackets, reply } from "@/modules/payments/incoming";
import { pay2sPackets, pay2sSender } from "@/modules/payments/pay2s";

// Webhook giao dịch của Pay2S (5.6.6): POST /api/pay2s?cn=<mã chi nhánh>, Authorization: Bearer <mã bí mật>
export async function POST(req: Request) {
  const ip = limitKey(clientIp((name) => req.headers.get(name)));
  if (!limit("pay2s:" + ip, 300)) return reply(429);
  // Kiểm tra mã bí mật trước khi đọc nội dung
  const link = await pay2sSender(
    new URL(req.url).searchParams.get("cn"),
    req.headers.get("authorization"),
  );
  if (!link) return reply(401);
  const bytes = await readBytes(req);
  if (!bytes) return reply(413);
  const packets = pay2sPackets(parseJson(bytes));
  if (!packets) return reply(400);
  try {
    return reply((await receivePackets(link, packets)) ? 200 : 400);
  } catch (e) {
    console.error("[pay2s] chưa ghi được giao dịch", e);
    return reply(500);
  }
}
