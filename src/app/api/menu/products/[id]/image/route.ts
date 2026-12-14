import { prisma } from "@/lib/db";
import { api } from "@/server/api";
import { notFound } from "@/lib/errors";

// Ảnh món (lưu dạng data URL), trả về ảnh để thẻ <img> dùng được, có bộ nhớ đệm ngắn.
export const GET = api<{ id: string }>({}, async ({ user, params }) => {
  const img = await prisma.productImage.findFirst({
    where: { productId: params.id, product: { branchId: user.branchId } },
    orderBy: { sortOrder: "asc" },
  });
  if (!img) throw notFound("Món chưa có ảnh");
  const m = img.data.match(/^data:([^;]+);base64,(.*)$/);
  if (!m) throw notFound("Ảnh không đúng định dạng");
  return new Response(Buffer.from(m[2], "base64"), {
    headers: { "content-type": m[1], "cache-control": "private, max-age=300" },
  });
});
