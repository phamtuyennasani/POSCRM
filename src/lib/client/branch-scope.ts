"use client";

import { createContext, useCallback, useContext, useEffect } from "react";
import { ALL_BRANCHES, type BranchView } from "@/lib/branch-scope";
import { apiFetch } from "./api";
import { downloadFile } from "./image";

export type BranchScopeValue = BranchView & {
  /** Phần này gắn với đúng một chi nhánh (hộp thoại, form mở từ trang đang xem gộp) nên không hiện hàng lọc. */
  fixed?: boolean;
  /** Khung chung của trang Quản lý: chưa có trang nào nhận bộ lọc nên không hiện hàng lọc. */
  shell?: boolean;
};

/** Ngoài trang Quản lý (thu ngân, bếp) thì null: mọi lệnh theo chi nhánh của phiên đăng nhập. */
export const BranchScopeContext = createContext<BranchScopeValue | null>(null);

/** "Chi nhánh: Quán Bờ Hồ"; tên đã có sẵn chữ chi nhánh thì không lặp lại. */
export const placeLabel = (name: string) =>
  /^chi nhánh/i.test(name.trim()) ? name : "Chi nhánh: " + name;

export function useBranchScope() {
  const scope = useContext(BranchScopeContext);
  const nameOf = (id: string) => scope?.options.find((b) => b.id === id)?.name ?? "";
  return {
    options: scope?.options ?? [],
    selected: scope?.selected ?? null,
    /** Đang xem mọi chi nhánh: bảng cần cột chi nhánh, thêm mới phải hỏi chi nhánh. */
    all: !!scope && !scope.selected,
    nameOf,
    /** "Chi nhánh: Hồ Tây" để ghi vào hộp thoại thêm, sửa khi quán có nhiều chi nhánh; một chi nhánh thì bỏ trống. */
    place:
      scope?.selected && scope.options.length > 1 ? placeLabel(nameOf(scope.selected)) : undefined,
  };
}

/** Giá trị gửi kèm lệnh: mã chi nhánh, "all" khi đang xem gộp, bỏ trống ngoài trang Quản lý. */
export function useBranchValue() {
  const scope = useContext(BranchScopeContext);
  // Trang chưa khai phạm vi (và thu ngân, bếp) thì theo chi nhánh của phiên đăng nhập
  return scope && !scope.shell ? (scope.selected ?? ALL_BRANCHES) : undefined;
}

/**
 * apiFetch gửi đúng chi nhánh của khối đang chứa component. Đang xem gộp mà sửa một dòng thì truyền
 * `branch: dòng.branchId`; thiếu thì máy chủ từ chối chứ không đoán.
 */
export function useBranchApi() {
  const branch = useBranchValue();
  return useCallback(
    <T = unknown>(url: string, opts: Parameters<typeof apiFetch>[1] = {}) =>
      apiFetch<T>(url, { ...opts, branch: opts.branch ?? branch }),
    [branch],
  );
}

/** Địa chỉ tải thẳng (tệp Excel, ảnh) kèm chi nhánh, vì thẻ liên kết không gửi được tiêu đề. */
export function useBranchUrl() {
  const branch = useBranchValue();
  return (url: string, of?: string) => {
    const cn = of ?? branch;
    return cn ? `${url}${url.includes("?") ? "&" : "?"}cn=${cn}` : url;
  };
}

export function useBranchDownload() {
  const branch = useBranchValue();
  return (url: string, filename: string, of?: string) => downloadFile(url, filename, of ?? branch);
}

/** Giá trị ?cn= của phạm vi đang xem: mã chi nhánh, "all" khi xem gộp, bỏ trống khi quán chỉ có một chi nhánh. */
export function useBranchParam() {
  const scope = useContext(BranchScopeContext);
  if (!scope || scope.shell || scope.options.length < 2) return undefined;
  return scope.selected ? scope.options.find((b) => b.id === scope.selected)?.code : ALL_BRANCHES;
}

/** Liên kết sang trang Quản lý khác mà giữ phạm vi đang xem, vì trang kia có thể mở ra ở phạm vi khác. */
export function useBranchLink() {
  const cn = useBranchParam();
  return (href: string) =>
    cn ? `${href}${href.includes("?") ? "&" : "?"}cn=${encodeURIComponent(cn)}` : href;
}

const unsaved = new Set<symbol>();
export const hasUnsaved = () => unsaved.size > 0;

/** Trang còn thay đổi chưa lưu: bộ lọc chi nhánh hỏi trước khi đổi. */
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const key = Symbol();
    unsaved.add(key);
    return () => void unsaved.delete(key);
  }, [dirty]);
}
