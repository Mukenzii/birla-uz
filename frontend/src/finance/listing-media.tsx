import { formatMessage as localeMessage } from "./i18n";
import { t as uiText } from "./i18n";
import { Skeleton } from "./ui/skeleton";
import { ListingGallery } from "./listing-gallery";
import { Upload } from "@/icons";
import { useRef, useState } from "react";
import { Button, Field, Text, Heading } from "./ui/primitives";

export function ListingMedia({
  label,
  heading = false,
  value,
  onChange,
  kind = "image",
  onBusy,
  onError,
  limit = 10,
}: {
  label: string;
  heading?: boolean;
  value: string[];
  onChange: (v: string[]) => void;
  kind?: "image" | "video" | "certificate" | "photo360" | "description";
  limit?: number;
  onBusy: (busy: boolean) => void;
  onError: (message: string) => void;
}) {
  const [link, setLink] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const accept =
    kind === "video"
      ? "video/mp4"
      : kind === "photo360"
        ? ".zip,.p3d"
        : kind === "description"
          ? "image/jpeg,image/webp"
          : kind === "certificate"
            ? "image/jpeg,image/png"
            : "image/jpeg,image/png,image/webp";
  async function upload(files: File[]) {
    if (!files.length) return;
    if (files.length + value.length > limit) {
      onError(localeMessage("Можно добавить до {0} файлов.", limit));
      return;
    }
    setLoading(true);
    onBusy(true);
    onError("");
    const added: string[] = [];
    try {
      for (const file of files) {
        const maximum =
          (kind === "photo360"
            ? 10
            : kind === "video" || kind === "description"
              ? 3
              : 5) *
          1024 *
          1024;
        if (file.size > maximum)
          throw new Error(
            localeMessage("Файл должен быть не больше {0} МБ.", maximum / 1024 / 1024),
          );
        const mime =
          kind === "photo360"
            ? file.name.toLowerCase().endsWith(".p3d")
              ? "application/x-p3d"
              : "application/zip"
            : file.type;
        if (kind !== "photo360" && !accept.split(",").includes(mime))
          throw new Error("Выберите файл указанного формата.");
        const r = await fetch(`/api/birla/listing-media?kind=${kind}`, {
          method: "POST",
          signal: AbortSignal.timeout(30000),
          credentials: "same-origin",
          headers: { "x-birla-request": "1", "Content-Type": mime },
          body: file,
        });
        const data = await r.json();
        if (!r.ok)
          throw new Error(
            typeof data.detail === "string"
              ? data.detail
              : "Не удалось загрузить файл.",
          );
        added.push(data.url);
      }
    } catch (e) {
      onError((e as Error).message);
    } finally {
      if (added.length) onChange([...value, ...added]);
      setLoading(false);
      onBusy(false);
    }
  }
  return (
    <div className="listing-stack">
      <div className="uc-count">
        {heading ? <Heading>{label}</Heading> : <Text>{label}</Text>}
        <Text tone="muted" size="label">
          {value.length} / {limit}
        </Text>
      </div>
      {loading && (
        <Skeleton shape="line" />
      )}
      {kind === "image" ? (
        <ListingGallery
          images={value}
          limit={limit}
          hint={uiText("JPG, PNG или WebP · до 5 МБ · от 800 px по каждой стороне · 3:4")}
          add={upload}
          onChange={onChange}
          disabled={loading}
        />
      ) : (
        <>
          {value.length < limit && (
            <>
              <input
                hidden
                ref={picker}
                type="file"
                accept={accept}
                multiple={limit > 1}
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = "";
                  void upload(files);
                }}
              />
              <button
                type="button"
                className="uc-drop"
                onClick={() => picker.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.currentTarget.dataset.over = "true";
                }}
                onDragLeave={(e) => delete e.currentTarget.dataset.over}
                onDrop={(e) => {
                  e.preventDefault();
                  delete e.currentTarget.dataset.over;
                  if (!e.currentTarget.matches(":disabled"))
                    void upload(Array.from(e.dataTransfer.files));
                }}
              >
                <Upload />
                {uiText("Выбрать")} {limit > 1 ? "файлы" : "файл"}
                <small>
                  {kind === "video"
                    ? "MP4 до 3 МБ, 1080 × 1440 px"
                    : kind === "photo360"
                      ? "P3D или ZIP до 10 МБ"
                      : kind === "description"
                        ? "JPG или WebP до 3 МБ"
                        : "JPG или PNG до 5 МБ. Для PDF загрузите скриншоты страниц."}
                </small>
              </button>
            </>
          )}
          {value.map((url, i) => (
            <div className="uc-count" key={url + i}>
              <a href={url} target="_blank" rel="noreferrer">
                {label} {i + 1}
              </a>
              <Button
                variant="text"
                size="sm"
                onClick={() => onChange(value.filter((_, n) => n !== i))}
              >
                {uiText("Убрать")}
              </Button>
            </div>
          ))}
        </>
      )}
      {value.length < limit && (
        <details className="media-toggle">
          <summary>{uiText("Добавить по ссылке")}</summary>
          <div className="listing-search">
            <Field
              label={localeMessage("HTTPS-ссылка: {0}", label)}
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            <Button
              variant="secondary"
              disabled={!link || value.length >= limit}
              onClick={() => {
                try {
                  const url = new URL(link);
                  if (url.protocol !== "https:") throw new Error();
                  onChange([...value, url.href]);
                  setLink("");
                } catch {
                  onError("Укажите полную HTTPS-ссылку.");
                }
              }}
            >
              {uiText("Добавить")}
            </Button>
          </div>
        </details>
      )}
    </div>
  );
}
