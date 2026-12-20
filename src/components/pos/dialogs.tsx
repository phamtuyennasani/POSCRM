"use client";
import { Seats } from "@/components/extensions/controls";

import { usePos } from "./pos-app";
import { ChooseOrderDialog, OpenTableDialog } from "./open-table-dialog";
import { ComboDialog, NumberDialog, OptionsDialog } from "./item-dialogs";
import { ActionsDialog, CancelItemDialog, CancelOrderDialog, ReturnDialog } from "./item-actions";
import { HistoryDialog } from "./kitchen-history";
import {
  CustomItemDialog,
  LeaveDialog,
  PrefsDialog,
  PrintersDialog,
  SoldOutDialog,
} from "./misc-dialogs";
import { TableOpsDialog, type TableOpsTab } from "./table-ops";
import {
  CashVoucherDialog,
  CloseShiftDialog,
  DrawerDialog,
  OpenShiftDialog,
} from "./shift-dialogs";
import { ItemDiscountDialog, OrderDiscountDialog } from "./discount-dialogs";
import { AppOrderDialog } from "./app-order-dialog";
import { PaymentScreen } from "./payment-screen";
import { CustomerDialog } from "./payment-dialogs";
import { ShortcutDialog } from "./shortcut-dialog";
import { ListedPriceDialog, PriceListDialog } from "./price-dialogs";
import type { CatalogProduct, OrderLine } from "./types";

export type PosDialog =
  | { kind: "open-table"; tableId: string }
  | { kind: "choose-order"; tableId: string }
  | { kind: "options"; product: CatalogProduct; edit?: OrderLine }
  | { kind: "seats"; product: CatalogProduct }
  | { kind: "combo"; product: CatalogProduct }
  | { kind: "weight"; line: OrderLine }
  | { kind: "qty"; line: OrderLine; weight: boolean }
  | { kind: "actions"; line: OrderLine }
  | { kind: "cancel-item"; line: OrderLine }
  | { kind: "return"; line: OrderLine }
  | { kind: "cancel-order" }
  | { kind: "table-ops"; tab: TableOpsTab; pay?: boolean }
  | { kind: "history" }
  | { kind: "leave"; next: () => void }
  | { kind: "help" }
  | { kind: "customer" }
  | { kind: "prefs" }
  | { kind: "sold-out" }
  | { kind: "custom-item" }
  | { kind: "printers" }
  | { kind: "discount" }
  | { kind: "price-list" }
  | { kind: "app-order"; edit?: boolean }
  | { kind: "listed-price"; product?: CatalogProduct }
  | { kind: "item-discount"; line: OrderLine }
  | { kind: "payment"; orderId?: string }
  | { kind: "shift-open"; then?: "payment" }
  | { kind: "cash-voucher" }
  | { kind: "drawer" }
  | { kind: "shift-close" };

/** Mọi hộp thoại của màn thu ngân, mở một cái một lúc. */
export function PosDialogs() {
  const { dialog: d, setDialog } = usePos();
  if (!d) return null;
  const close = () => setDialog(null);
  switch (d.kind) {
    case "open-table":
      return <OpenTableDialog tableId={d.tableId} onClose={close} />;
    case "choose-order":
      return <ChooseOrderDialog tableId={d.tableId} onClose={close} />;
    case "options":
      return <OptionsDialog product={d.product} edit={d.edit} onClose={close} />;
    case "seats":
      return <Seats product={d.product} close={close} />;
    case "combo":
      return <ComboDialog product={d.product} onClose={close} />;
    case "weight":
      return <NumberDialog line={d.line} mode="weight" onClose={close} />;
    case "qty":
      return <NumberDialog line={d.line} mode={d.weight ? "estimate" : "qty"} onClose={close} />;
    case "actions":
      return <ActionsDialog line={d.line} onClose={close} />;
    case "cancel-item":
      return <CancelItemDialog line={d.line} onClose={close} />;
    case "return":
      return <ReturnDialog line={d.line} onClose={close} />;
    case "cancel-order":
      return <CancelOrderDialog onClose={close} />;
    case "table-ops":
      return <TableOpsDialog tab={d.tab} pay={d.pay} onClose={close} />;
    case "history":
      return <HistoryDialog onClose={close} />;
    case "leave":
      return <LeaveDialog next={d.next} onClose={close} />;
    case "help":
      return <ShortcutDialog onClose={close} />;
    case "customer":
      return <CustomerDialog onClose={close} />;
    case "prefs":
      return <PrefsDialog onClose={close} />;
    case "sold-out":
      return <SoldOutDialog onClose={close} />;
    case "custom-item":
      return <CustomItemDialog onClose={close} />;
    case "printers":
      return <PrintersDialog onClose={close} />;
    case "discount":
      return <OrderDiscountDialog onClose={close} />;
    case "price-list":
      return <PriceListDialog onClose={close} />;
    case "app-order":
      return <AppOrderDialog edit={d.edit} onClose={close} />;
    case "listed-price":
      return <ListedPriceDialog product={d.product} onClose={close} />;
    case "item-discount":
      return <ItemDiscountDialog line={d.line} onClose={close} />;
    case "payment":
      return <PaymentScreen orderId={d.orderId} onClose={close} />;
    case "shift-open":
      return <OpenShiftDialog then={d.then} onClose={close} />;
    case "cash-voucher":
      return <CashVoucherDialog onClose={close} />;
    case "drawer":
      return <DrawerDialog onClose={close} />;
    case "shift-close":
      return <CloseShiftDialog onClose={close} />;
  }
}
