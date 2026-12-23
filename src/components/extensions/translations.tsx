"use client";
import { Find } from "@/components/crm/common";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal, useCommand } from "@/components/inventory/common";
import { useBranchScope } from "@/lib/client/branch-scope";
import type { translations } from "@/modules/extensions/translations";
import { languages } from "@/lib/display-text";
type Desk = Awaited<ReturnType<typeof translations>>;
const lexicon: Record<string, string[]> = {
  "cà phê sữa": ["Milk coffee", "牛奶咖啡", "밀크 커피", "ミルクコーヒー"],
  "cà phê đen": ["Black coffee", "黑咖啡", "블랙커피", "ブラックコーヒー"],
  "trà đào": ["Peach tea", "桃茶", "복숭아차", "ピーチティー"],
  "trà sữa": ["Milk tea", "奶茶", "밀크티", "ミルクティー"],
  "nước suối": ["Mineral water", "矿泉水", "생수", "ミネラルウォーター"],
  "đồ uống": ["Drinks", "饮品", "음료", "飲み物"],
  "món chính": ["Main dishes", "主菜", "메인 요리", "メイン料理"],
  "không cay": ["Not spicy", "不辣", "맵지 않게", "辛くしない"],
  "ít đá": ["Less ice", "少冰", "얼음 적게", "氷少なめ"],
  "ít đường": ["Less sugar", "少糖", "설탕 적게", "砂糖少なめ"],
  "phở bò": ["Beef phở", "牛肉河粉", "소고기 쌀국수", "牛肉のフォー"],
  "cơm chiên": ["Fried rice", "炒饭", "볶음밥", "チャーハン"],
};
export function Translations({ rows, entries, receipt, intro }: Desk & { intro: string }) {
  const { place } = useBranchScope();
  const [lang, pick] = useState("en"),
    [q, search] = useState(""),
    [item, set] = useState<Desk["rows"][number]>();
  const { save, busy } = useCommand(),
    url = "/api/admin/ban-dich";
  const opts = Object.entries(languages)
    .slice(1)
    .map(([code, name]) => (
      <option value={code} key={code}>
        {name}
      </option>
    ));
  const byId = new Map(entries.filter((e) => e.lang === lang).map((t) => [t.targetId, t]));
  const selected = item && byId.get(item.id);
  const hint =
    item &&
    (rows
      .filter((r) => r.name === item.name && r.id !== item.id)
      .map((r) => byId.get(r.id)?.name)
      .find(Boolean) ||
      lexicon[item.name.toLowerCase()]?.[Object.keys(languages).indexOf(lang) - 1]);
  return (
    <div className="space-y-5">
      <PageHeader
        crumbs={["Thực đơn", "Bản dịch thực đơn"]}
        title="Bản dịch thực đơn"
        description={intro}
      />
      <Card>
        <CardHeader
          title="In song ngữ"
          description="Áp dụng cho phiếu tạm tính và hóa đơn."
          actions={
            <Select
              className="w-44 max-sm:w-full"
              aria-label="Ngôn ngữ phụ trên hóa đơn"
              value={receipt}
              disabled={busy}
              onChange={(e) => void save({ lang: e.target.value }, url)}
            >
              <option value="vi">Chỉ tiếng Việt</option>
              {opts}
            </Select>
          }
        />
        <div className="p-2" />
      </Card>
      <Card className="p-5">
        <div className="admin-filters mb-3">
          <Find q={q} set={search} hint="Tìm món, nhóm, topping, ghi chú…" label="Tìm nội dung" />
          <Select
            className="w-44"
            aria-label="Dịch sang"
            value={lang}
            onChange={(e) => pick(e.target.value)}
          >
            {opts}
          </Select>
        </div>
        {rows
          .filter((r) => (r.label + " " + r.name).toLowerCase().includes(q.toLowerCase()))
          .map((r) => (
            <button
              key={r.id}
              onClick={() => set(r)}
              className="grid w-full grid-cols-2 gap-3 border-t border-line py-3 text-left hover:text-brand-800"
            >
              <span>
                <small className="block text-subtle">{r.label}</small>
                {r.name}
              </span>
              <span className="self-center">{byId.get(r.id)?.name || "Thêm bản dịch"}</span>
            </button>
          ))}
      </Card>
      {item && (
        <Modal
          title={item.name}
          hint={(place ? place + ". " : "") + (item.description ?? "Để trống để dùng tiếng Việt.")}
          busy={busy}
          close={() => set(undefined)}
          submit={async (f) =>
            save(
              {
                lang,
                targetId: item.id,
                name: f.get("name"),
                description: f.get("description") ?? "",
              },
              url,
            )
          }
        >
          <Field
            label={
              hint && !selected?.name ? "Gợi ý tại máy · kiểm tra trước khi lưu" : "Tên bản dịch"
            }
          >
            <Input name="name" maxLength={300} defaultValue={selected?.name ?? hint} />
          </Field>
          {item.label === "Món" && (
            <Field label="Mô tả">
              <Textarea
                name="description"
                maxLength={3000}
                defaultValue={selected?.description ?? ""}
              />
            </Field>
          )}
        </Modal>
      )}
    </div>
  );
}
