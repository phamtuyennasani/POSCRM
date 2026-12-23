import type { schedule } from "@/modules/crm/reservations";
export type Data = Awaited<ReturnType<typeof schedule>>;
export type Booking = Data["bookings"][number];
export const local = (s: string) => new Date(Date.parse(s) + 7 * 36e5).toISOString().slice(0, 16);
export const date = (s: string) => local(s).slice(0, 10);
export const hour = (s: string) => local(s).slice(11);
export const plus = (d: string, n: number) =>
  new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
