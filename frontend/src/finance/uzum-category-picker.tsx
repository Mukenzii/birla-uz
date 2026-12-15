import { Skeleton } from "./ui/skeleton";
import { t as uiText } from "./i18n";
import {useLanguage} from "./i18n";
import { CategoryIcon } from "./listing-category-icon";
import { useEffect, useState, useMemo } from "react";
import { ChevronRight, ChevronLeft } from "@/icons";
import { Button, Field, Heading, Text } from "./ui/primitives";
import { Modal } from "./parts";
import type { Product } from "./listing-model";
import source from "../../../backend/catalogs/uzum-categories.json?url";

type Node = {
  id: number;
  parentId: number;
  name: { ru: string; uz: string };
  status: string;
};
function catalog(list: Node[]) {
  const nodes = new Map(
    list.filter((x) => x.status === "ACTIVE").map((x) => [x.id, x]),
  );
  const parents = new Set(
    list.filter((x) => nodes.has(x.id)).map((x) => x.parentId),
  );
  return Array.from(nodes.values(), (x) => {
    const chain = [x];
    let ancestor = nodes.get(x.parentId);
    while (ancestor && !chain.includes(ancestor)) {
      chain.unshift(ancestor);
      ancestor = nodes.get(ancestor.parentId);
    }
    return {
      ...x,
      chain,
      path: chain.map((a) => a.name.ru).join(" / "),
      search: chain
        .map((a) => a.name.ru + " " + a.name.uz)
        .join(" ")
        .toLowerCase(),
      leaf: !parents.has(x.id),
    };
  }).sort((a, b) => a.path.localeCompare(b.path, "ru"));
}
export function UzumCategoryPicker({
  product,
  change,
}: {
  product: Product;
  change: (v: Partial<Product>) => void;
}) {
  const lang = useLanguage();
  const label = (node: Node) => lang === "uz" ? node.name.uz || uiText(node.name.ru) : uiText(node.name.ru);
  const displayPath = (row: ReturnType<typeof catalog>[number]) => row.chain.map(label).join(" / ");
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [parent, setParent] = useState<Node | null>(null);
  const [rows, setRows] = useState<ReturnType<typeof catalog>>([]),
    [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<(typeof rows)[number] | null>(null);
  useEffect(() => {
    if ((!open && !(lang !== "ru" && product.category_id)) || rows.length) return;
    const controller = new AbortController();
    setFailed(false);
    fetch(source, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => setRows(catalog(data.categories)))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [open, rows.length, product.category_id, lang]);
  const selected = rows.find(r => r.id === product.category_id);
  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/);
    return rows.filter((r) =>
      query.trim()
        ? r.leaf && words.every((w) => r.search.includes(w) || (lang === "en" && displayPath(r).toLowerCase().includes(w)))
        : parent
          ? r.parentId === parent.id
          : r.parentId === 1,
    );
  }, [parent, query, rows, lang]);
  function choose(row: (typeof rows)[number]) {
    if (!row.leaf) {
      setParent(row);
      return;
    }
    if (row.id !== product.category_id) {
      if (product.category_id && !pending) {
        setPending(row);
        return;
      }
      change({
        category_id: row.id,
        category_name: row.path,
        type_id: 0,
        attributes: {},
      });
    }
    setOpen(false);
  }
  return (
    <div className="listing-stack">
      <Heading>{uiText("Категория товара *")}</Heading>
      <button
        type="button"
        className="uc-pick"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          setQuery("");
          setParent(null);
          setPending(null);
        }}
      >
        {selected ? displayPath(selected) : product.category_name || uiText("Выберите категорию")} <ChevronRight />
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={uiText("Категория товара")}
      >
        <div className="listing-stack">
          {pending ? (
            <>
              <Text>{displayPath(pending)}</Text>
              <Text tone="muted">
                {uiText("При смене категории удалятся характеристики, варианты SKU и свойства этой карточки.")}
              </Text>
              <div className="listing-inline">
                <Button variant="secondary" onClick={() => setPending(null)}>
                  {uiText("Отмена")}
                </Button>
                <Button variant="primary" onClick={() => choose(pending)}>
                  {uiText("Сменить категорию")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <Field
                label={uiText("Поиск по каталогу")}
                placeholder={uiText("Например, книги или kitoblar")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {parent && !query.trim() && (
                <div>
                  <Button
                    variant="text"
                    onClick={() =>
                      setParent(
                        rows.find((x) => x.id === parent.parentId) || null,
                      )
                    }
                  >
                    <ChevronLeft />
                    {label(parent)}
                  </Button>
                </div>
              )}
              <div key={parent?.id + query} className="uc-list">
                {(query.trim() ? results.slice(0, 100) : results).map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className="uc-option"
                    onClick={() => choose(r)}
                  >
                    <CategoryIcon root={r.chain[0].name.ru} />
                    <span>
                      {label(r)}
                      {query.trim() && <small>{displayPath(r)}</small>}
                    </span>
                    {!r.leaf && <ChevronRight />}
                  </button>
                ))}
                {!failed && !rows.length && <Skeleton shape="list" />}
                {!results.length && (failed || rows.length > 0) && (
                  <Text tone="muted" role="status">
                    {uiText(failed
                      ? "Не удалось загрузить каталог. Откройте выбор ещё раз."
                      : "Ничего не найдено")}
                  </Text>
                )}
                {query.trim() && results.length > 100 && (
                  <Text tone="muted">
                    {uiText("Показаны первые 100 категорий. Уточните запрос.")}
                  </Text>
                )}
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
