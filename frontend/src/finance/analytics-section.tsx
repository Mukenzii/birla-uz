import { useState } from "react";
import AnalyticsPage from "./analytics";
import SimpleABC from "./simple-abc";
import { t, useLanguage } from "./i18n";
import { Card } from "./ui/primitives";
import { Segments } from "./ui/segments";

export default function AnalyticsSection() {
  useLanguage();
  const [view, setView] = useState<"sales" | "abc">("sales");
  return <div className="ui-page">
    <Card>
      <Segments<"sales" | "abc"> label={t("Раздел аналитики")} value={view} onChange={setView}
        items={[["sales", "Аналитика продаж"], ["abc", "ABC-анализ"]]} />
    </Card>
    {view === "sales" ? <AnalyticsPage /> : <SimpleABC />}
  </div>;
}
