import { useRef } from "react";
import { Plus, Star, Upload, X } from "@/icons";
import { Tooltip, TooltipProvider } from "./ui/tooltip";
import { t } from "./i18n";
import "./listing-gallery.css";

export function ListingGallery({
  images,
  limit,
  hint,
  disabled = false,
  onChange,
  add,
}: {
  images: string[];
  limit: number;
  hint: string;
  disabled?: boolean;
  onChange: (urls: string[]) => void;
  add: (files: File[]) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const empty = images.length === 0;
  return (
    <TooltipProvider delayDuration={200}>
      <input
        hidden
        type="file"
        ref={picker}
        disabled={disabled}
        multiple={limit > 1}
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          add(files);
        }}
      />
      <div
        className="photo-strip"
        data-empty={empty}
        onDragOver={(e) => {
          e.preventDefault();
          if (!picker.current?.matches(":disabled"))
            e.currentTarget.dataset.over = "true";
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node))
            delete e.currentTarget.dataset.over;
        }}
        onDrop={(e) => {
          e.preventDefault();
          delete e.currentTarget.dataset.over;
          if (!picker.current?.matches(":disabled"))
            add(Array.from(e.dataTransfer.files));
        }}
      >
        {images.map((url, i) => (
          <div key={url + i} className="photo-frame">
            <a href={url} target="_blank" rel="noreferrer">
              <img
                src={url}
                referrerPolicy="no-referrer"
                alt={t("Фото") + " " + (i + 1)}
              />
            </a>
            <Tooltip label={t("Удалить фото")}>
              <button
                className="photo-remove"
                type="button"
                disabled={disabled}
                aria-label={t("Удалить фото") + " " + (i + 1)}
                onClick={() => onChange(images.filter((_, j) => i !== j))}
              >
                <X />
              </button>
            </Tooltip>
            {i === 0 ? (
              <span className="photo-cover">{t("Главное")}</span>
            ) : (
              <Tooltip label={t("Сделать главным")}>
                <button
                  className="photo-star"
                  type="button"
                  disabled={disabled}
                  aria-label={t("Сделать главным") + " " + (i + 1)}
                  onClick={() =>
                    onChange([url, ...images.filter((_, j) => i !== j)])
                  }
                >
                  <Star />
                </button>
              </Tooltip>
            )}
          </div>
        ))}
        {images.length < limit && (
          <button
            className="photo-add"
            type="button"
            disabled={disabled}
            onClick={() => picker.current?.click()}
          >
            {empty ? <Upload /> : <Plus />}
            <span>{empty ? t("Загрузить фото") : t("Добавить фото")}</span>
            {empty && (
              <small>
                {t("Перетащите файлы сюда или выберите на устройстве")}
              </small>
            )}
          </button>
        )}
      </div>
      <small className="photo-hint">{hint}</small>
    </TooltipProvider>
  );
}
