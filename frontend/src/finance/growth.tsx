import { StoreStart, needsStore } from "./store-empty";
import { useState } from "react";
import { Select } from "./ui/select";
import { Segments } from "./ui/segments";
import { Card, Heading } from "./ui/primitives";
import { DataStatus, useSession } from "./session";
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
  const disconnected = needsStore(useSession());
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
        <div className="heading-row">
          <div>
            <Heading level={1}>{t(g.title)}</Heading>
            <p>{t(g.description)}</p>
          </div>
          {!disconnected && <DataStatus banner />}
        </div>
      </Card>
      <Card className="ui-page-filters">
        <div className="work-tabs">
          <Segments
            label={g.title}
            value={tab}
            items={g.tabs.map(([key, label]) => [key, t(label)] as const)}
            onChange={setTab}
          />
          <Select
            label={g.title}
            value={tab}
            options={g.tabs.map(([value, label]) => ({ value, label: t(label) }))}
            onChange={setTab}
          />
        </div>
      </Card>
      {tab === "volume" ? (
        <CargoVolume />
      ) : entry ? (
        <WorkspaceList
          key={tab}
          kind={(tab === "supply-plan" ? "supply" : tab) as Kind}
        />
      ) : disconnected && (tab === "supply" || section === "growth") ? (
        <StoreStart page={section === "growth" ? "growth" : "supply"} title={g.tabs.find(([key]) => key === tab)![1]} />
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
