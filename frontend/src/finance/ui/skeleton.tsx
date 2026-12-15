import { t } from "../i18n";
import { pageFromLocation, type Page } from "../routes";
import "./skeleton.css";

type Shape = "line" | "list" | "table" | "chart" | "form" | "metrics" | "report";
const repeat = (count: number) => Array.from({length: count}, (_, i) => i);

function Blocks({ shape }: { shape: Shape }) {
  switch (shape) {
    case "line": return <i className="sk-line" />;
    case "metrics": return <span className="sk-metrics">{repeat(4).map(i =>
      <span className="sk-card" key={i}><i /><i /><i /></span>)}</span>;
    case "report": return <><Blocks shape="metrics" /><span className="sk-card"><Blocks shape="table" /></span></>;
    case "chart": return <span className="sk-chart">{[34,48,40,60,53,71,62,80,66,84,73,90].map((height,i) =>
      <i key={i} style={{height: height + "%"}} />)}</span>;
    case "form": return <span className="sk-fields">{repeat(4).map(i =>
      <span key={i}><i /><i /></span>)}</span>;
    default: return <span className={'sk-rows sk-' + shape}>{repeat(shape === "list" ? 3 : 6).map(i =>
      <span key={i}><i /><i /><i /><i /></span>)}</span>;
  }
}

export function Skeleton({ shape = "table", card = false }: { shape?: Shape; card?: boolean }) {
  return <span className={'birla-sk' + (card ? ' sk-card' : '')} role="status" aria-label={t("Загрузка данных…")} aria-busy="true">
    <Blocks shape={shape} />
  </span>;
}

function layout(page: Page): Shape {
  if (["settings", "stores", "team", "product-create", "calculator", "reviews", "help", "ui-kit"].includes(page)) return "form";
  if (["analytics", "overview", "finance", "forecast", "buyouts"].includes(page)) return "chart";
  if (["planner", "supply", "growth", "research", "competitors", "compare"].includes(page)) return "table";
  return "report";
}

export function PageSkeleton({ page = pageFromLocation(), shell = false }: { page?: Page; shell?: boolean }) {
  const shape = layout(page);
  return <div className={'birla-sk' + (shell ? ' sk-shell' : '')} role="status" aria-label={t("Загрузка данных…")} aria-busy="true">
    {shell && <div className="sk-sidebar">{repeat(11).map(i => <i key={i} />)}</div>}
    <div className="sk-body">
      {shell && <div className="sk-bar"><i /><i /></div>}
      <div className="sk-card sk-heading"><i /><i /></div>
      {shape === "chart" && <Blocks shape="metrics" />}
      {shape === "report" ? <Blocks shape="report" /> :
        <div className="sk-card"><Blocks shape={shape} /></div>}
    </div>
  </div>;
}
