"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { Button } from "./button";
import { Dialog } from "./dialog";

interface Question {
  title: string;
  message: string;
  action: string;
  danger?: boolean;
}
type Ask = (question: Question) => Promise<boolean>;
const Context = createContext<Ask | null>(null);

export function useConfirm() {
  const ask = useContext(Context);
  if (!ask) throw new Error("Thiếu ConfirmProvider");
  return ask;
}

/** Bỏ qua lần chạm lặp và hủy yêu cầu đang chờ khi người dùng rời màn hình. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const pending = useRef<((accepted: boolean) => void) | null>(null);
  const [question, show] = useState<Question | null>(null);
  const ask = useCallback<Ask>((options) => {
    if (pending.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
      show(options);
    });
  }, []);
  const finish = useCallback((accepted: boolean) => {
    if (!pending.current) return;
    pending.current(accepted);
    pending.current = null;
    show(null);
  }, []);
  useEffect(() => () => finish(false), [path, finish]);

  return (
    <Context.Provider value={ask}>
      {children}
      {question && (
        <Dialog
          open
          size="sm"
          role="alertdialog"
          title={question.title}
          onClose={() => finish(false)}
          footer={
            <>
              <Button data-autofocus onClick={() => finish(false)}>
                Quay lại
              </Button>
              <Button
                variant={question.danger ? "danger-solid" : "primary"}
                onClick={() => finish(true)}
              >
                {question.action}
              </Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-ink-2">{question.message}</p>
        </Dialog>
      )}
    </Context.Provider>
  );
}
