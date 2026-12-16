import { useRef, type ReactNode } from "react";
import { Upload } from "@/icons";
import { Button, Input } from "./primitives";

/** Accessible file selection and drop target. Uploading belongs to the caller. */
export function FilePicker({
  label,
  hint,
  accept,
  multiple = false,
  disabled = false,
  onFiles,
  icon = <Upload />,
  className = "",
}: {
  label: string;
  hint?: string;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  icon?: ReactNode;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Input
        hidden
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <Button
        variant="outline"
        className={`ui-file-picker ${className}`}
        disabled={disabled}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!e.currentTarget.matches(":disabled"))
            e.currentTarget.dataset.over = "true";
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node))
            delete e.currentTarget.dataset.over;
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          delete e.currentTarget.dataset.over;
          if (!e.currentTarget.matches(":disabled")) {
            const files = Array.from(e.dataTransfer.files);
            if (files.length) onFiles(files);
          }
        }}
      >
        {icon}
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </Button>
    </>
  );
}
