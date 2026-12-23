"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Printer as PrinterIcon, RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/field";
import { Pills, Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchLink, useUnsaved } from "@/lib/client/branch-scope";
import { openSlip } from "@/lib/client/print-slip";
import type { BrowserSlip } from "@/modules/printing/document";
import {
  FONT_SCALE_LABELS,
  TEMPLATE_INFO,
  TEMPLATE_KINDS,
  TEMPLATE_SECTIONS,
  type FontScale,
  type TemplateKind,
} from "@/modules/printing/templates";

type Options = Record<string, unknown>;

interface PrinterRow {
  id: string;
  name: string;
  paperWidth: 58 | 80;
  purposes: string[];
}

/** Lựa chọn "in bằng trình duyệt" trong ô chọn máy in thử. */
const BROWSER = "browser";

const KIND_PURPOSE: Record<TemplateKind, string> = {
  RECEIPT: "receipt",
  PROVISIONAL: "receipt",
  KITCHEN: "kitchen",
  CANCEL: "kitchen",
  SHIFT: "receipt",
};

export function TemplatesClient({
  templates,
  printers,
  browserPrint,
  taxMethod,
  hasLogo,
}: {
  templates: { kind: TemplateKind; options: Options; updatedAt: string | null }[];
  printers: PrinterRow[];
  browserPrint: boolean;
  taxMethod: "DIRECT" | "DEDUCTION";
  hasLogo: boolean;
}) {
  const router = useRouter();
  const apiFetch = useBranchApi();
  const link = useBranchLink();
  const [kind, setKind] = useState<TemplateKind>("RECEIPT");
  const saved = useMemo(
    () =>
      Object.fromEntries(templates.map((t) => [t.kind, t.options])) as Record<
        TemplateKind,
        Options
      >,
    [templates],
  );
  const [drafts, setDrafts] = useState<Record<TemplateKind, Options>>(saved);
  const [paper, setPaper] = useState<"80" | "58">("80");
  const [preview, setPreview] = useState<{ image: string; height: number } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [printerId, setPrinterId] = useState("");
  const reqId = useRef(0);

  const draft = drafts[kind];
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved[kind]);
  const dirtyKinds = TEMPLATE_KINDS.filter(
    (k) => JSON.stringify(drafts[k]) !== JSON.stringify(saved[k]),
  );
  useUnsaved(dirtyKinds.length > 0);
  const set = (key: string, value: unknown) =>
    setDrafts((d) => ({ ...d, [kind]: { ...d[kind], [key]: value } }));

  // Máy in hợp với loại phiếu đứng trước trong ô chọn
  const printerChoices = useMemo(() => {
    const purpose = KIND_PURPOSE[kind];
    return [...printers].sort(
      (a, b) => Number(b.purposes.includes(purpose)) - Number(a.purposes.includes(purpose)),
    );
  }, [printers, kind]);
  // Phiếu của quầy đang in từ trình duyệt thì in thử cũng bằng trình duyệt, trừ khi chọn máy khác
  const viaBrowser =
    printerId === BROWSER ||
    !printerChoices.length ||
    (!printerId && browserPrint && KIND_PURPOSE[kind] === "receipt");
  const chosenPrinter = viaBrowser
    ? null
    : (printerChoices.find((p) => p.id === printerId) ?? printerChoices[0]);

  // Xem trước: dựng lại ảnh sau khi ngừng gõ 350ms
  useEffect(() => {
    const id = ++reqId.current;
    const t = setTimeout(async () => {
      setLoadingPreview(true);
      try {
        const r = await apiFetch<{ image: string; height: number }>(
          `/api/admin/print-templates/${kind}/preview`,
          { body: { options: draft, paperWidth: Number(paper) } },
        );
        if (id === reqId.current) {
          setPreview(r);
          setPreviewError(null);
        }
      } catch (e) {
        if (id === reqId.current) setPreviewError(errorMessage(e));
      } finally {
        if (id === reqId.current) setLoadingPreview(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [apiFetch, kind, draft, paper]);

  async function save() {
    setBusy(true);
    try {
      const r = await apiFetch<{ options: Options }>(`/api/admin/print-templates/${kind}`, {
        method: "PUT",
        body: { options: draft },
      });
      setDrafts((d) => ({ ...d, [kind]: r.options }));
      toast.success(`Đã lưu mẫu ${TEMPLATE_INFO[kind].name.toLowerCase()}`);
      router.refresh();
    } catch (e) {
      toast.error("Không lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    try {
      const r = await apiFetch<{ options: Options }>(`/api/admin/print-templates/${kind}/reset`, {
        body: {},
      });
      setDrafts((d) => ({ ...d, [kind]: r.options }));
      toast.success("Đã đưa mẫu về mặc định");
      router.refresh();
    } catch (e) {
      toast.error("Không khôi phục được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function testPrint() {
    try {
      const r = await apiFetch<{
        printer: string | null;
        file: boolean;
        slip: BrowserSlip | null;
      }>(`/api/admin/print-templates/${kind}/test`, {
        body: { printerId: chosenPrinter?.id ?? null, options: draft, paperWidth: Number(paper) },
      });
      if (openSlip(r)) return;
      toast.success(
        `Đã gửi lệnh in thử tới ${r.printer}`,
        r.file
          ? "Máy in thử: ảnh phiếu được lưu trong thư mục tmp/print trên máy chủ."
          : "Xem tiến trình ở Hàng đợi, sao lưu.",
      );
    } catch (e) {
      toast.error("Không in thử được", errorMessage(e));
    }
  }

  const isBill = kind === "RECEIPT" || kind === "PROVISIONAL";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Quán", "Mẫu in"]}
        title="Mẫu in"
        description="Bật tắt từng dòng, lời chào, cỡ chữ. Xem trước bằng dữ liệu mẫu trước khi lưu."
        actions={
          <>
            <Button variant="outline" onClick={reset} disabled={busy}>
              <RotateCcw size={16} /> Mặc định
            </Button>
            <Button variant="primary" disabled={!dirty} loading={busy} onClick={save}>
              Lưu mẫu
            </Button>
          </>
        }
      />
      <Tabs<TemplateKind>
        value={kind}
        onChange={setKind}
        items={TEMPLATE_KINDS.map((k) => ({
          value: k,
          label: TEMPLATE_INFO[k].name,
          badge: dirtyKinds.includes(k) ? "chưa lưu" : undefined,
        }))}
      />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="flex flex-col gap-5">
          <p className="text-[13px] text-subtle">{TEMPLATE_INFO[kind].description}.</p>
          {isBill && taxMethod === "DIRECT" ? (
            <Notice tone="blue">
              Quán đang tính thuế theo phương pháp trực tiếp: hóa đơn không tách dòng thuế, nên bảng
              thuế GTGT và ký hiệu mức thuế không in dù đang bật. Đổi phương pháp ở Cài đặt chung,
              mục Thuế.
            </Notice>
          ) : null}
          {isBill && !hasLogo && draft.showLogo ? (
            <Notice tone="gold">
              Chưa có ảnh logo. Thêm logo ở{" "}
              <Link className="font-semibold underline" href={link("/quan-ly/cai-dat")}>
                Cài đặt chung
              </Link>{" "}
              (nên là ảnh đen trắng, rộng khoảng 300 điểm).
            </Notice>
          ) : null}
          {TEMPLATE_SECTIONS[kind].map((section) => (
            <Card key={section.title} className="pb-5">
              <CardHeader title={section.title} />
              <div className="mt-3 grid gap-x-6 gap-y-3.5 px-5 md:grid-cols-2">
                {section.fields.map((f) => {
                  if (f.type === "switch")
                    return (
                      <div key={f.key} className="flex flex-col gap-0.5">
                        <Switch
                          checked={!!draft[f.key]}
                          onChange={(v) => set(f.key, v)}
                          text={f.label}
                        />
                        {f.hint ? (
                          <span className="pl-[58px] text-xs text-subtle">{f.hint}</span>
                        ) : null}
                      </div>
                    );
                  if (f.type === "font")
                    return (
                      <Field group key={f.key} label={f.label} className="md:col-span-2">
                        <Pills<FontScale>
                          value={(draft[f.key] as FontScale) ?? "normal"}
                          onChange={(v) => set(f.key, v)}
                          items={(Object.keys(FONT_SCALE_LABELS) as FontScale[]).map((v) => ({
                            value: v,
                            label: FONT_SCALE_LABELS[v],
                          }))}
                        />
                      </Field>
                    );
                  return (
                    <Field
                      key={f.key}
                      label={f.label}
                      className="md:col-span-2"
                      hint={`${String(draft[f.key] ?? "").length}/${f.max} ký tự`}
                    >
                      {f.type === "textarea" ? (
                        <Textarea
                          value={String(draft[f.key] ?? "")}
                          maxLength={f.max}
                          placeholder={f.placeholder}
                          onChange={(e) => set(f.key, e.target.value)}
                        />
                      ) : (
                        <Input
                          value={String(draft[f.key] ?? "")}
                          maxLength={f.max}
                          placeholder={f.placeholder}
                          onChange={(e) => set(f.key, e.target.value)}
                        />
                      )}
                    </Field>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>

        <div className="xl:sticky xl:top-5 xl:self-start">
          <Card className="pb-5">
            <CardHeader
              title="Xem trước"
              description="Dữ liệu mẫu, đúng chiều rộng khổ giấy"
              actions={
                <Pills<"80" | "58">
                  value={paper}
                  onChange={setPaper}
                  items={[
                    { value: "80", label: "80mm" },
                    { value: "58", label: "58mm" },
                  ]}
                />
              }
            />
            <div className="mx-5 mt-4 flex max-h-[70vh] items-start justify-center overflow-y-auto rounded-xl border border-line bg-sunk p-4">
              {previewError ? (
                <span className="text-sm text-danger-700">{previewError}</span>
              ) : preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={preview.image}
                  alt={`Xem trước mẫu ${TEMPLATE_INFO[kind].name.toLowerCase()}`}
                  data-testid="template-preview"
                  className={`h-auto max-w-full border-x-8 border-y-3 border-white bg-white shadow-sm ${loadingPreview ? "opacity-60" : ""}`}
                  style={{ width: paper === "80" ? 340 : 232 }}
                />
              ) : (
                <span className="text-sm text-subtle">Đang dựng phiếu mẫu…</span>
              )}
            </div>
            <div className="mt-4 flex flex-wrap items-end gap-2 px-5">
              <Field label="In thử ra máy" className="min-w-[180px] flex-1">
                <Select
                  value={chosenPrinter?.id ?? BROWSER}
                  onChange={(e) => setPrinterId(e.target.value)}
                >
                  <option value={BROWSER}>Hộp thoại của trình duyệt · {paper}mm</option>
                  {printerChoices.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.paperWidth}mm
                    </option>
                  ))}
                </Select>
              </Field>
              <Button onClick={testPrint}>
                <PrinterIcon size={16} /> In thử
              </Button>
            </div>
            {dirty ? (
              <p className="mt-3 px-5 text-xs text-subtle">
                In thử dùng tùy chọn đang chỉnh, chưa cần lưu.
              </p>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
