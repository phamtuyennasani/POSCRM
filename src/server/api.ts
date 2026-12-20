import "server-only";
import { NextResponse } from "next/server";
import { z, ZodError, type ZodType } from "zod";
import { AppError, isAppError } from "@/lib/errors";
import { Prisma } from "@/generated/prisma/client";
import {
  authorize,
  actorOf,
  metaFromRequest,
  type Approval,
  type AuthorizeResult,
  type RequestMeta,
} from "./auth";
import { canLeadShift, isAdmin, P } from "@/modules/auth/permissions";
import { requireKitchenScreen } from "@/modules/kitchen/screen";
import { findSession } from "@/modules/auth/session";
import type { AuditActor } from "@/modules/audit/audit";
import { forbidden, unauthorized } from "@/lib/errors";
import type { SessionUser } from "@/modules/auth/session";

// Bộ khung cho API JSON (0.3.10): kiểm tra đăng nhập, quyền, dữ liệu vào; trả lỗi thống nhất.

export function errorResponse(e: unknown) {
  if (isAppError(e)) {
    return NextResponse.json(
      { error: { code: e.code, message: e.message, details: e.details ?? null } },
      { status: e.status },
    );
  }
  if (e instanceof ZodError) {
    const first = e.issues[0];
    return NextResponse.json(
      {
        error: {
          code: "BAD_REQUEST",
          message: first
            ? `${first.path.join(".") || "Dữ liệu"}: ${first.message}`
            : "Dữ liệu không hợp lệ",
          details: e.issues,
        },
      },
      { status: 400 },
    );
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    return NextResponse.json(
      {
        error: {
          code: "CONFLICT",
          message: "Dữ liệu bị trùng với bản ghi đã có",
          details: e.meta ?? null,
        },
      },
      { status: 409 },
    );
  }
  console.error("[api] lỗi không mong đợi", e);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL",
        message: "Máy chủ gặp lỗi. Thử lại, nếu vẫn lỗi hãy báo quản lý.",
        details: null,
      },
    },
    { status: 500 },
  );
}

export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AppError("BAD_REQUEST", "Dữ liệu gửi lên không phải JSON hợp lệ");
  }
  return schema.parse(body);
}

type Ctx<P> = { params: Promise<P> };

export interface ApiArgs<P> {
  req: Request;
  user: SessionUser;
  params: P;
  auth: AuthorizeResult | null;
  meta: RequestMeta;
  actor: AuditActor;
}

/** API cần đăng nhập. `permission` (nếu có) được kiểm tra trước khi chạy. */
export function api<P = Record<string, string>>(
  opts: { permission?: string; anyOf?: string[]; shiftLead?: boolean },
  handler: (args: ApiArgs<P>) => Promise<unknown>,
) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      const meta = metaFromRequest(req);
      const user = await findSession(meta.token);
      if (!user) throw unauthorized();
      if (opts.shiftLead && !canLeadShift(user.roleCode)) throw forbidden();
      // Một số API quản trị dùng chung quyền gọi món hoặc chỉ yêu cầu đăng nhập.
      if (
        !isAdmin(user.roleCode) &&
        /^\/api\/(admin|reports)(?:\/|$)/.test(new URL(req.url).pathname)
      )
        throw forbidden();
      let auth: AuthorizeResult | null = null;
      if (opts.permission) {
        auth = await authorize(user, opts.permission, approvalFromHeaders(req), meta);
      }
      // Chỉ cần một trong các quyền (ví dụ báo hết món: thu ngân, bếp hoặc quản lý thực đơn).
      if (opts.anyOf) {
        const allowed = opts.anyOf.filter((p) => user.grants[p]);
        if (!allowed.length) throw forbidden();
        // Khi tắt màn bếp, thu ngân vẫn nhập cân, giao món và in lại bằng quyền gọi món.
        if (allowed.every((p) => p === P.KITCHEN)) await requireKitchenScreen(user.branchId);
      }
      const params = (await ctx?.params) ?? ({} as P);
      const actor = actorOf(user, meta);
      const result = await handler({ req, user, params, auth, meta, actor });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** API không cần đăng nhập (đăng nhập, danh sách người dùng ở màn PIN). */
export function publicApi<P = Record<string, string>>(
  handler: (args: { req: Request; params: P }) => Promise<unknown>,
) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      const params = (await ctx?.params) ?? ({} as P);
      const result = await handler({ req, params });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** PIN duyệt gửi kèm qua tiêu đề X-Approval: {"userId":"...","pin":"1234"} */
export function approvalFromHeaders(req: Request): Approval | null {
  const raw = req.headers.get("x-approval");
  if (!raw) return null;
  try {
    return approvalSchema.parse(JSON.parse(raw));
  } catch {
    throw new AppError("BAD_REQUEST", "Thông tin duyệt không hợp lệ");
  }
}

export const approvalSchema = z.object({
  userId: z.string().length(26),
  pin: z.string().min(4).max(64),
});

/** Trả file Excel để tải về. */
export function xlsxResponse(buf: Buffer, filename: string) {
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${encodeURIComponent(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}

/** Đọc file tải lên (trường "file" của form). */
export async function readUpload(req: Request, maxBytes = 5 * 1024 * 1024): Promise<ArrayBuffer> {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new AppError("BAD_REQUEST", "Chưa chọn file");
  if (file.size > maxBytes) throw new AppError("BAD_REQUEST", "File lớn quá 5 MB");
  return file.arrayBuffer();
}
