import { Plus, Star, Upload, X } from "@/icons";
import { Tooltip, TooltipProvider } from "./ui/tooltip";
import { t } from "./i18n";
import { Button } from "./ui/primitives";
import { FilePicker } from "./ui/file-picker";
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
  const empty = images.length === 0;
  return (
    <TooltipProvider delayDuration={200}>
      <div
        className="photo-strip"
        data-empty={empty}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !e.currentTarget.closest("fieldset:disabled"))
            e.currentTarget.dataset.over = "true";
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node))
            delete e.currentTarget.dataset.over;
        }}
        onDrop={(e) => {
          e.preventDefault();
          delete e.currentTarget.dataset.over;
          if (!disabled && !e.currentTarget.closest("fieldset:disabled"))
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
              <Button
                variant="outline"
                size="icon"
                className="photo-remove"
                type="button"
                disabled={disabled}
                aria-label={t("Удалить фото") + " " + (i + 1)}
                onClick={() => onChange(images.filter((_, j) => i !== j))}
              >
                <X />
              </Button>
            </Tooltip>
            {i === 0 ? (
              <span className="photo-cover">{t("Главное")}</span>
            ) : (
              <Tooltip label={t("Сделать главным")}>
                <Button
                  variant="outline"
                  size="icon"
                  className="photo-star"
                  type="button"
                  disabled={disabled}
                  aria-label={t("Сделать главным") + " " + (i + 1)}
                  onClick={() =>
                    onChange([url, ...images.filter((_, j) => i !== j)])
                  }
                >
                  <Star />
                </Button>
              </Tooltip>
            )}
          </div>
        ))}
        {images.length < limit && (
          <FilePicker
            className="photo-add"
            disabled={disabled}
            multiple={limit > 1}
            accept="image/jpeg,image/png,image/webp"
            onFiles={add}
            icon={empty ? <Upload /> : <Plus />}
            label={empty ? t("Загрузить фото") : t("Добавить фото")}
            hint={empty ? t("Перетащите файлы сюда или выберите на устройстве") : undefined}
          />
        )}
      </div>
      <small className="photo-hint">{hint}</small>
    </TooltipProvider>
  );
}
