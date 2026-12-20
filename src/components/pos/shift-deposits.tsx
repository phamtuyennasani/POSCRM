import { formatMoney } from "@/lib/format";
import {
  DEPOSIT_NOTE,
  hasAppliedDeposit,
  heldDepositRow,
  shiftDepositRows,
  type ShiftDeposits,
} from "@/modules/shifts/deposits";

export function ShiftDepositDetails({ deposits }: { deposits?: ShiftDeposits }) {
  const rows = shiftDepositRows(deposits);
  const held = heldDepositRow(deposits);
  if (!rows.length && !held) return null;
  return (
    <section className="mt-1 flex flex-col gap-2">
      <h3 className="text-base font-semibold">Đối soát tiền cọc</h3>
      <dl className="num flex flex-col gap-2 rounded-card border border-line px-4 py-3 text-sm">
        {rows.map((row) => (
          <div
            key={row.label}
            className={`flex justify-between gap-3 ${row.bold ? "font-semibold" : "text-ink-2"}`}
          >
            <dt>{row.label}</dt>
            <dd className="shrink-0">{formatMoney(row.amount)}</dd>
          </div>
        ))}
        {held && (
          <div
            className={`grid grid-cols-[1fr_auto] items-baseline gap-x-3 ${rows.length ? "mt-1 border-t border-dashed border-line-strong pt-3" : ""}`}
          >
            <dt className="font-bold">{held.label}</dt>
            <dd className="text-base font-bold text-brand-700">{formatMoney(held.amount)}đ</dd>
            <dd className="col-span-2 mt-0.5 text-[13px] text-subtle">{held.caption}</dd>
          </div>
        )}
      </dl>
      {hasAppliedDeposit(deposits) && <p className="text-[13px] text-subtle">{DEPOSIT_NOTE}</p>}
    </section>
  );
}
