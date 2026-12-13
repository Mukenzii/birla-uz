import { useState } from "react";
import { Button, Card, Heading } from "./ui/primitives";
import { DataStatus } from "./session";
import { t, useLanguage } from "./i18n";
import CargoVolume from "./cargo-volume";
import GrowthReport from "./growth-report";
import WorkspaceList from "./workspace-list";
import { Kind } from "./workspace-model";
import "./workspace.css";
const groups = {
  research: {
    title: "Исследование рынка",
    description:
      "Найдите товар, сравните цены и сохраните идеи для своего магазина.",
    tabs: [
      ["hits", "Растущие товары"],
      ["niches", "Ниши"],
      ["pricing", "Цены"],
      ["keywords", "Ключевые слова"],
      ["partners", "Партнёры"],
      ["favorite", "Избранное"],
      ["comparison", "Сравнения"],
    ],
  },
  growth: {
    title: "Рост магазина",
    description:
      "Понятные рекомендации по вашим товарам. Выберите действие и добавьте его в план.",
    tabs: [
      ["signals", "Сегодня"],
      ["audit", "Карточки и SEO"],
      ["task", "Задачи"],
    ],
  },
  supply: {
    title: "Закупки и поставки",
    description:
      "Рассчитайте потребность в товаре, спланируйте закупку и следите за себестоимостью.",
    tabs: [
      ["supply", "Что заказать"],
      ["supply-plan", "План поставок"],
      ["costs", "История себестоимости"],
      ["volume", "Объём груза"],
    ],
  },
  planner: {
    title: "Бизнес-план",
    description:
      "Реклама, акции, выплаты и партнёрства — с понятными расчётами и сроками.",
    tabs: [
      ["campaign", "Реклама"],
      ["promotion", "Акции"],
      ["payout", "Выплаты"],
      ["cooperation", "Партнёрства"],
    ],
  },
};
export default function GrowthPage({
  section,
}: {
  section: keyof typeof groups;
}) {
  useLanguage();
  const g = groups[section];
  const [tab, setTab] = useState(g.tabs[0][0]);
  const [category, setCategory] = useState("");
  const entry = [
    "task",
    "campaign",
    "promotion",
    "payout",
    "cooperation",
    "favorite",
    "comparison",
    "supply-plan",
  ].includes(tab);
  return (
    <div className="ui-page tool-page">
      <Card className="page-heading">
        <Heading level={1}>{t(g.title)}</Heading>
        <p>{t(g.description)}</p>
        <DataStatus banner />
        <nav className="work-tabs" aria-label={g.title}>
          {g.tabs.map(([k, label]) => (
            <Button
              key={k}
              variant={tab === k ? "primary" : "ghost"}
              aria-pressed={tab === k}
              onClick={() => setTab(k)}
            >
              {t(label)}
            </Button>
          ))}
        </nav>
      </Card>
      {tab === "volume" ? (
        <CargoVolume />
      ) : entry ? (
        <WorkspaceList
          key={tab}
          kind={(tab === "supply-plan" ? "supply" : tab) as Kind}
        />
      ) : (
        <GrowthReport
          key={tab}
          kind={tab}
          category={category}
          onCategoryChange={setCategory}
          onExplore={(c) => {
            setCategory(c);
            setTab("pricing");
          }}
        />
      )}
    </div>
  );
}
