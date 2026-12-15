import { serverMessage as diagnosticText } from "./i18n";
import { useState } from "react";
import { Button, Card, Field, Heading } from "./ui/primitives";
import { exportTable } from "./tools-shared";
import { t } from "./i18n";
import { getLocale } from "./locale";
export default function CargoVolume() {
  const [values, setValues] = useState([0, 0, 0, 1]),
    [error, setError] = useState("");
  const labels = [
    "Длина коробки, см",
    "Ширина коробки, см",
    "Высота коробки, см",
    "Количество коробок",
  ];
  const litres = (values[0] * values[1] * values[2]) / 1000,
    total = (litres * values[3]) / 1000;
  const ready = values.every((v) => v > 0);
  const show = (v: number) =>
    new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 4 }).format(v);
  return (
    <Card>
      <Heading level={2}>{t("Объём груза")}</Heading>
      <p>
        {t(
          "Укажите внешние размеры одинаковых коробок для планирования поставки.",
        )}
      </p>
      <div className="tool-fields">
        {labels.map((label, i) => (
          <Field
            key={label}
            label={label}
            type="number"
            min={i === 3 ? 1 : 0}
            max={i === 3 ? 100000 : 1000}
            step={i === 3 ? 1 : "any"}
            value={values[i]}
            onChange={(e) =>
              setValues(
                values.map((v, j) =>
                  j === i
                    ? Math.max(
                        i === 3 ? 1 : 0,
                        Math.min(
                          i === 3 ? 100000 : 1000,
                          Number(e.target.value),
                        ),
                      )
                    : v,
                ),
              )
            }
          />
        ))}
      </div>
      <div className="work-metrics" aria-live="polite">
        <div>
          <span>{t("Одна коробка, л")}</span>
          <strong>{ready ? show(litres) : "—"}</strong>
        </div>
        <div>
          <span>{t("Общий объём, м³")}</span>
          <strong>{ready ? show(total) : "—"}</strong>
        </div>
      </div>
      <p className="tool-muted">
        {t(
          "Объём = длина × ширина × высота. Стоимость доставки и ограничения уточняйте у перевозчика.",
        )}
      </p>
      <Button
        disabled={!ready}
        onClick={() => {
          try {
            exportTable(
              "cargo-volume",
              [...labels, "Одна коробка, л", "Общий объём, м³"],
              [[...values, litres, total]],
            );
          } catch {
            setError("Не удалось создать файл");
          }
        }}
      >
        {t("Скачать Excel")}
      </Button>
      {error && <p role="alert">{diagnosticText(error)}</p>}
    </Card>
  );
}
