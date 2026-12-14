import "server-only";
import { z } from "zod";

// Dùng chung cho các API đơn hàng: số phiên bản máy đang xem (1A.4.11).
export const versionField = { version: z.number().int().positive().nullable().optional() };
export const versionOnly = z.object(versionField);
export const versionFromUrl = (req: Request) => {
  const v = new URL(req.url).searchParams.get("version");
  return v ? Number(v) : null;
};
