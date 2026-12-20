"use client";

import { createContext, useContext } from "react";
import type { KitchenAction, KitchenItem } from "@/modules/kitchen/shared";
import type { KitchenPrefs } from "./prefs";

export interface KitchenCtx {
  /** Giờ máy chủ hiện tại (mili giây), nhảy mỗi giây */
  nowMs: number;
  prefs: KitchenPrefs;
  /** Phiếu mới chưa bấm xem */
  fresh: Set<string>;
  busy: boolean;
  kitchenPrint: boolean;
  act: (action: KitchenAction, itemIds: string[], quantity?: number) => Promise<void>;
  weigh: (item: KitchenItem, value: string) => Promise<boolean>;
  stationName: (id: string) => string;
}

export const Ctx = createContext<KitchenCtx | null>(null);

export function useKitchen(): KitchenCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("Thiếu màn bếp");
  return v;
}
