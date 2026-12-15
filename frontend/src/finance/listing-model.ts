import type { UzumCard } from "./uzum-card-model";
export type Market = "uzum" | "wb" | "ozon";
export const marketNames: Record<Market, string> = {
  uzum: "Uzum",
  wb: "Wildberries",
  ozon: "Ozon",
};
export type AttributeValue = { value: string; dictionary_value_id?: number };
export type Attribute = {
  id: number;
  name: string;
  required: boolean;
  dictionary: boolean;
  numeric: boolean;
  multiple: boolean;
  unit: string;
  complex: boolean;
  complex_id?: number;
  description?: string;
  group?: string;
  max_count?: number;
  multiline?: boolean;
  integer?: boolean;
  field?: keyof Product;
  unsupported?: boolean;
};
export type Category = {
  id: number;
  type_id: number;
  name: string;
  path: string;
};
export type Product = {
  uzum_card?: UzumCard;
  uzum_shop_id?: string;
  market: Market;
  title: string;
  title_uz: string;
  offer_id: string;
  description: string;
  description_uz: string;
  brand: string;
  price: number;
  currency: string;
  barcode: string;
  weight: number;
  length: number;
  width: number;
  height: number;
  category_id: number;
  type_id: number;
  category_name: string;
  images: string[];
  attributes: Record<string, AttributeValue[]>;
  vat: string;
  tech_size: string;
  wb_size: string;
  connection_id: string;
  revision: number;
};
export type Draft = {
  id: string;
  state: string;
  revision: number;
  updated: number;
  message: string;
  external_id: string;
  product: Product;
};
export type Connection = {
  market: Market;
  connected: boolean;
  direct_publish: boolean;
  accounts: { id: string; name: string }[];
};
export const emptyProduct = (market: Market = "uzum"): Product => ({
  market,
  title: "",
  title_uz: "",
  offer_id: "",
  description: "",
  description_uz: "",
  brand: "",
  price: 0,
  currency: market === "uzum" ? "UZS" : "RUB",
  barcode: "",
  weight: 0,
  length: 0,
  width: 0,
  height: 0,
  category_id: 0,
  type_id: 0,
  category_name: "",
  images: [],
  attributes: {},
  vat: "",
  tech_size: "",
  wb_size: "",
  connection_id: "",
  revision: 0,
});
export const stateLabels: Record<string, string> = {
  draft: "Черновик",
  rejected: "Нужно исправить",
  sending: "Отправляется",
  processing: "Обрабатывается",
  unknown: "Проверьте отправку",
  created: "Карточка создана",
  attention: "Проверьте в кабинете",
  media_sent: "Загружаются фото",
  media_unknown: "Проверьте фото",
};
export const editable = (draft: Draft | null) =>
  !draft || ["draft", "rejected"].includes(draft.state) || (draft.product.market === "uzum" && draft.state === "created");
export const cabinet: Record<Market, string> = {
  uzum: "https://seller.uzum.uz/",
  wb: "https://seller.wildberries.ru/",
  ozon: "https://seller.ozon.ru/",
};
