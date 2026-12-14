import { useState } from "react";
import { Button, Field, Text } from "./ui/primitives";

export function ListingMedia({
  label,
  value,
  onChange,
  kind = "image",
  onBusy,
  onError,
  limit = 10,
}: {
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  kind?: "image" | "video" | "certificate" | "photo360" | "description";
  limit?: number;
  onBusy: (busy: boolean) => void;
  onError: (message: string) => void;
}) {
  const [link, setLink] = useState("");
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
      onError(`Можно добавить до ${limit} файлов.`);
      return;
    }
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
            `Файл должен быть не больше ${maximum / 1024 / 1024} МБ.`,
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
      onBusy(false);
    }
  }
  return (
    <div className="listing-stack">
      <Field
        label={label}
        type="file"
        accept={accept}
        multiple={limit > 1}
        disabled={value.length >= limit}
        hint={
          kind === "image"
            ? "JPG, PNG или WebP до 5 МБ. Не менее 800 px по каждой стороне. Пропорции 3:4."
            : kind === "video"
              ? "MP4 до 3 МБ, 1080 × 1440 px."
              : kind === "photo360"
                ? "Архив P3D или ZIP до 10 МБ."
                : kind === "description"
                  ? "JPG или WebP до 3 МБ."
                  : "JPG или PNG до 5 МБ. Для PDF загрузите скриншоты страниц."
        }
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          void upload(files);
        }}
      />
      {value.length > 0 && (
        <div className="listing-media-grid">
          {value.map((url, i) => (
            <div className="listing-media-item" key={`${i}:${url}`}>
              {kind === "image" && (
                <img
                  src={url}
                  alt={`Фото товара ${i + 1}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              )}
              <a href={url} target="_blank" rel="noreferrer">
                {kind === "image"
                  ? i
                    ? `Фото ${i + 1}`
                    : "Главное фото"
                  : `${kind === "video" ? "Видео" : kind === "photo360" ? "Фото 360" : kind === "description" ? "Изображение" : "Сертификат"} ${i + 1}`}
              </a>
              <div className="listing-inline">
                {kind === "image" && i > 0 && (
                  <Button
                    variant="text"
                    size="sm"
                    onClick={() =>
                      onChange([url, ...value.filter((_, n) => n !== i)])
                    }
                  >
                    Сделать главным
                  </Button>
                )}
                <Button
                  variant="text"
                  size="sm"
                  aria-label={`Убрать файл ${i + 1}`}
                  onClick={() => onChange(value.filter((_, n) => n !== i))}
                >
                  Убрать
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <details>
        <summary>Добавить по ссылке</summary>
        <div className="listing-search">
          <Field
            label={`HTTPS-ссылка: ${label}`}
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
            Добавить
          </Button>
        </div>
      </details>
      {kind === "image" && (
        <Text size="caption" tone="muted">
          Общие фото используются для вариантов без собственных фотографий.
        </Text>
      )}
    </div>
  );
}
