import { NextResponse } from "next/server";
import { z } from "zod";
import { api, approvalFromHeaders, readJson } from "@/server/api";
import { changeDuty, dutyOptions } from "@/modules/auth/duty";
import { setSessionCookie } from "@/server/session-cookie";

const schema = z
  .object({
    currentCashierId: z.string().length(26).nullable(),
    cashierId: z.string().length(26).nullable(),
  })
  .strict();

export const GET = api({}, async ({ user }) => ({ cashiers: await dutyOptions(user) }));

export const POST = api({}, async ({ req, user, meta }) => {
  const result = await changeDuty(
    user,
    meta,
    await readJson(req, schema),
    approvalFromHeaders(req),
  );
  return setSessionCookie(req, NextResponse.json({ ok: true }), result);
});
