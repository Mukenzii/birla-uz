import {
  Children, Fragment, cloneElement, isValidElement, useEffect, useId, useRef,
  useState, useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode,
} from "react";
import { Area, Bar, CartesianGrid, LabelList, Legend, Line, Pie, Scatter, XAxis, YAxis } from "recharts";
import {
  ChartContainer, ChartLegendContent, ChartTooltip, type ChartConfig,
} from "@/components/ui/chart";
import "./charts.css";
import { t } from "../i18n";

export { ChartTooltip as Tooltip };

// The shadcn chart composition is kept intact: Recharts series remain direct
// children. This adapter supplies only Birla's presentation, never calculations.
type ChartElement = ReactElement<Record<string, any>>;
type Props = {
  variant?: "area-gradient" | "line-multiple" | "bar-horizontal" | "bar-stacked" | "bar" | "donut" | "scatter";
  children: ReactElement;
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  minWidth?: number;
  initialDimension?: { width: number; height: number };
  config?: ChartConfig;
  emptyMessage?: ReactNode;
  "aria-label"?: string;
};

function subscribeMotion(onChange: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
const allowMotion = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const serverMotion = () => false;

function readValue(row: any, key: any) {
  return typeof key === "function" ? key(row) : String(key ?? "").split(".").reduce((v, k) => v?.[k], row);
}

export function hasChartValues(chart: ChartElement) {
  const nodes = seriesNodes(chart.props.children);
  const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value);
  return nodes.some(node => {
    if (![Area, Bar, Line, Pie, Scatter].includes(node.type as any)) return false;
    const rows = node.props.data ?? chart.props.data ?? [];
    if (node.type === Scatter) {
      const x = nodes.find(n => n.type === XAxis)?.props.dataKey;
      const y = nodes.find(n => n.type === YAxis)?.props.dataKey;
      return rows.some((row: unknown) => finite(readValue(row, x)) && finite(readValue(row, y)));
    }
    return rows.some((row: unknown) => finite(readValue(row, node.props.dataKey)));
  });
}

function seriesNodes(children: ReactNode): ChartElement[] {
  return Children.toArray(children).flatMap((node) => {
    if (!isValidElement<Record<string, any>>(node)) return [];
    return node.type === Fragment ? seriesNodes((node as ChartElement).props.children) : [node];
  });
}

export function BirlaChart({ children, variant, width = "100%", height = 280,
  minWidth = 0, initialDimension, config: suppliedConfig, emptyMessage, "aria-label": label }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const animate = useSyncExternalStore(subscribeMotion, allowMotion, serverMotion);
  const [motion, setMotion] = useState({ duration: 200, easing: "ease-in-out" });
  const id = `birla-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const chart = children as ChartElement;
  const hasData = hasChartValues(chart);
  useEffect(() => {
    if (host.current) {
      const style = getComputedStyle(host.current);
      setMotion({
        duration: parseFloat(style.getPropertyValue("--motion-normal")) || 200,
        easing: style.getPropertyValue("--ease-chart").trim() || "ease-in-out",
      });
    }
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 480));
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, [hasData]);
  const config: ChartConfig = {};
  const gradients: ReactNode[] = [];
  const nodes = seriesNodes(chart.props.children);
  const horizontal = variant === "bar-horizontal";
  const valueAxis = nodes.find(n => n.type === XAxis);
  const animation = {
    isAnimationActive: animate, animationBegin: 0,
    animationDuration: motion.duration, animationEasing: motion.easing,
  };
  let seriesIndex = 0;
  const adapted = nodes.map((node, index) => {
    const p = node.props;
    const series = [Area, Bar, Line, Pie, Scatter].includes(node.type as any);
    const color = p.stroke && p.stroke !== "none" && node.type !== Pie
      ? p.stroke : p.fill || `var(--color-chart-${Math.min(seriesIndex + 1, 7)})`;
    if (series) {
      const key = String(p.dataKey ?? `series${index}`);
      config[key] = { label: p.name ?? key, color };
      seriesIndex++;
    }
    if (node.type === Area) {
      const gradientId = `${id}-area-${index}`;
      gradients.push(<linearGradient key={gradientId} id={gradientId} x1="0" y1="0" x2="0" y2="1">
        <stop offset="5%" stopColor={color} stopOpacity={0.22} />
        <stop offset="95%" stopColor={color} stopOpacity={0.02} />
      </linearGradient>);
      return cloneElement(node, {
        ...animation,
        type: p.type ?? "monotone", fill: `url(#${gradientId})`, fillOpacity: 1,
        stroke: color, strokeWidth: 2, dot: false,
        activeDot: { r: 5, fill: "var(--color-surface)", stroke: color, strokeWidth: 2 },
        connectNulls: p.connectNulls ?? false,
      });
    }
    if (node.type === Line) return cloneElement(node, {
      ...animation, type: p.type ?? "monotone",
      strokeWidth: 2, stroke: color, dot: p.dot ?? false,
      activeDot: { r: 5, fill: "var(--color-surface)", stroke: color, strokeWidth: 2 },
      connectNulls: p.connectNulls ?? false,
    });
    if (node.type === Bar) return cloneElement(node, {
      ...animation,
      fill: p.fill ?? color, maxBarSize: p.maxBarSize ?? 28,
      radius: p.stackId ? p.radius ?? 0 : 5,
      activeBar: { fillOpacity: 0.75 },
    }, p.children, horizontal && !seriesNodes(p.children).some(n => n.type === LabelList)
      ? <LabelList key="value-label" dataKey={p.dataKey} position="right" offset={10}
          fill="var(--color-ink)" formatter={(value: unknown) => valueAxis?.props.tickFormatter
            ? valueAxis.props.tickFormatter(value, 0) : String(value ?? "—")} /> : null);
    if (node.type === Pie) return cloneElement(node, {
      ...animation, innerRadius: "60%", outerRadius: "85%",
      paddingAngle: 0, stroke: "var(--color-surface)", strokeWidth: 5,
    });
    if (node.type === Scatter) return cloneElement(node, { ...animation, fillOpacity: 0.8 });
    if (node.type === CartesianGrid) return horizontal ? null : cloneElement(node, {
      vertical: variant === "scatter", horizontal: true,
      stroke: "var(--color-border)", strokeDasharray: "0", strokeOpacity: 0.6,
    });
    if (node.type === XAxis || node.type === YAxis) {
      const axis: Record<string, unknown> = {
        axisLine: false, tickLine: false, tickMargin: 10,
        tick: p.tick === false ? false : {
          ...(typeof p.tick === "object" ? p.tick : {}),
          fontSize: "var(--text-caption)", fill: "var(--color-muted)",
          fontFamily: "var(--font-ui)",
        },
      };
      if (node.type === XAxis) axis.minTickGap = narrow ? 32 : (p.minTickGap ?? 24);
      if (node.type === XAxis && horizontal) axis.hide = true;
      if (node.type === YAxis && p.type === "category") {
        axis.width = Math.min(p.width ?? 160, narrow ? 104 : 180);
        const tickWidth = Number(axis.width) - 12;
        axis.tick = ({ x, y, payload, index: i }: any) => <foreignObject
          x={x - tickWidth} y={y - 10} width={tickWidth} height={20}>
          <div className="birla-chart-category" title={t(String(payload.value))}>
            {t(String(p.tickFormatter ? p.tickFormatter(payload.value, i) : payload.value))}
          </div>
        </foreignObject>;
      }
      return cloneElement(node, axis);
    }
    if (node.type === Legend) return cloneElement(node, {
      content: (legendProps: any) => <ChartLegendContent {...legendProps} variant="birla"
        onSelect={p.onClick ? (item) => p.onClick(item) : undefined} />,
    });
    if (node.type === ChartTooltip) return cloneElement(node, {
      cursor: false, isAnimationActive: false, offset: 12,
      wrapperStyle: { ...p.wrapperStyle, zIndex: 10, maxWidth: "min(320px, 85vw)" },
    });
    return node;
  });

  if (!hasData) return <div ref={host} className="birla-chart-empty" role="status">
    <span>{emptyMessage ?? t("Нет данных для графика")}</span>
  </div>;

  return <div ref={host} className="birla-chart-host" data-chart-variant={variant}
    data-chart-motion={animate ? "smooth" : "reduced"} style={{ width, height, minWidth }}>
    <ChartContainer id={id} variant="birla" config={suppliedConfig ?? config}
      initialDimension={initialDimension ?? { width: 640, height: typeof height === "number" ? height : 280 }}
      aria-label={label}>
      {cloneElement(chart, { accessibilityLayer: true,
        ...(horizontal ? { margin: { ...chart.props.margin, right: Math.max(chart.props.margin?.right ?? 0, 84) } } : {}),
      },
        <defs>{gradients}</defs>, ...adapted)}
    </ChartContainer>
  </div>;
}
