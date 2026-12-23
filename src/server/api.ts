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
import { manageBranchAs, manageBranchesAs } from "@/modules/auth/managed-branch";
import { ALL_BRANCHES, BRANCH_HEADER } from "@/lib/branch-scope";
import { memberships } from "@/modules/extensions/branches";
import type { AuditActor } from "@/modules/audit/audit";
import { badRequest, forbidden, unauthorized } from "@/lib/errors";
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
  /** Người gọi ở từng chi nhánh đang xem. Có nhiều phần tử chỉ khi API khai `total` và trang đang xem gộp. */
  branches: SessionUser[];
}

/** API không thuộc riêng chi nhánh nào: danh sách chi nhánh, kênh sự kiện, chấm công. */
const BRANCHLESS = /^\/api\/(events|branches|clock|admin\/chi-nhanh)(\/|$)/;

function fromAdminPage(req: Request) {
  const from = req.headers.get("referer");
  return !!from && URL.canParse(from) && new URL(from).pathname.startsWith("/quan-ly");
}

/**
 * Trang Quản lý gửi kèm chi nhánh của khối đang bấm, hoặc "all" khi xem gộp; khóa màn hình, đăng xuất thì luôn
 * theo phiên. Thẻ ảnh không gửi được tiêu đề nên đi theo địa chỉ (?cn=), chỉ nhận khi đọc.
 */
async function scopedUsers(
  req: Request,
  session: SessionUser,
  total: boolean,
): Promise<SessionUser[]> {
  const url = new URL(req.url);
  const wanted =
    req.headers.get(BRANCH_HEADER) ?? (req.method === "GET" ? url.searchParams.get("cn") : null);
  // Khóa màn hình, đăng xuất luôn theo phiên. Riêng danh sách người duyệt PIN lấy theo chi nhánh của lệnh cần duyệt.
  const approvers = url.pathname === "/api/auth/approvers" && wanted && wanted !== ALL_BRANCHES;
  if (url.pathname.startsWith("/api/auth/") && !approvers) return [session];
  if (!wanted) {
    // Trang Quản lý của quán nhiều chi nhánh phải ghi rõ chi nhánh cho từng lệnh. Thiếu thì từ chối, vì âm thầm
    // ghi vào chi nhánh đăng nhập trong khi màn hình đang lọc nơi khác là lỗi không ai nhìn thấy.
    if (
      isAdmin(session.roleCode) &&
      fromAdminPage(req) &&
      !BRANCHLESS.test(url.pathname) &&
      (await memberships(session.userId)).filter((b) => b.owner).length > 1
    )
      throw badRequest("Lệnh này chưa ghi rõ chi nhánh. Tải lại trang rồi thử lại.");
    return [session];
  }
  if (wanted === ALL_BRANCHES) {
    if (!isAdmin(session.roleCode)) throw forbidden();
    // Không đoán chi nhánh: lệnh thiếu chi nhánh mà ghi bừa vào một nơi thì không ai phát hiện
    if (!total || req.method !== "GET") throw badRequest("Chọn chi nhánh trước đã.");
    const owned = (await memberships(session.userId)).filter((b) => b.owner);
    return manageBranchesAs(
      session,
      owned.map((b) => b.id),
    );
  }
  const user = await manageBranchAs(session, wanted);
  if (!user) throw forbidden("Bạn không quản lý chi nhánh này. Tải lại trang rồi thử lại.");
  return [user];
}

/**
 * API cần đăng nhập. `permission` (nếu có) được kiểm tra trước khi chạy. `total` là API đọc cộng được nhiều chi
 * nhánh: đọc `branches` thay cho `user.branchId`.
 */
export function api<P = Record<string, string>>(
  opts: { permission?: string; anyOf?: string[]; shiftLead?: boolean; total?: boolean },
  handler: (args: ApiArgs<P>) => Promise<unknown>,
) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      const meta = metaFromRequest(req);
      const session = await findSession(meta.token);
      if (!session) throw unauthorized();
      const scoped = await scopedUsers(req, session, !!opts.total);
      // Xem gộp: chỉ tính những chi nhánh người này có quyền, không vì thiếu quyền ở một nơi mà chặn cả trang
      const needs = opts.permission ? [opts.permission] : (opts.anyOf ?? []);
      const branches =
        scoped.length > 1 && needs.length
          ? scoped.filter((u) => needs.some((p) => u.grants[p]))
          : scoped;
      const user = branches[0];
      if (!user) throw forbidden();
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
      const result = await handler({ req, user, params, auth, meta, actor, branches });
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
