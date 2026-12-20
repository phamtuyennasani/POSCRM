import { useOrderTitle } from "./pos-app";

export function OrderDialogTitle({ children }: { children: string }) {
  const table = useOrderTitle();
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>{children}</span>
      {table && <span className="table-ticket bg-brand-700 text-sm text-white">{table}</span>}
    </span>
  );
}
