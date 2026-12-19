"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
export function QrLink({ path, title }: { path: string; title: string }) {
  const [src, set] = useState("");
  useEffect(() => {
    let stop = false;
    void QRCode.toDataURL(new URL(path, location.origin).href, { width: 600, margin: 4 }).then(
      (s) => {
        if (!stop) set(s);
      },
    );
    return () => {
      stop = true;
    };
  }, [path]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {src && (
        <a
          href={src}
          download={title + ".png"}
          className="flex items-center gap-3 text-sm font-semibold text-brand-700"
        >
          <Image unoptimized width={112} height={112} src={src} alt={title} />
          Tải mã QR
        </a>
      )}
      <a
        href={path}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm text-brand-700 underline"
      >
        Mở trang
      </a>
    </div>
  );
}
