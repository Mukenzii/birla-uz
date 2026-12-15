import { t as translate } from "../i18n";
import { Button, Heading } from "./primitives";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "@/icons";
export function Modal({
  open,
  onClose,
  title,
  children,
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      const previous = document.activeElement as HTMLElement | null;
      dialog.showModal();
      const overflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        dialog.close();
        document.body.style.overflow = overflow;
        previous?.focus();
      };
    }
  }, [open]);
  return (
    <dialog
      className={"modal " + className}
      ref={ref}
      aria-label={translate(title)}
      onCancel={(e) => {
        e.preventDefault();
        close.current();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <div className="modal-header">
        <Heading level={2}>{translate(title)}</Heading>
        <Button className="icon-button" aria-label={translate("Закрыть")} onClick={onClose}>
          <X />
        </Button>
      </div>
      {translate(children)}
    </dialog>
  );
}
