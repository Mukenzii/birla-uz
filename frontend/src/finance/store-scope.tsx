import { createContext, useContext, useState, type ReactNode } from "react";
import { SHOPS } from "./data";
const StoreContext = createContext<[string, (value: string) => void] | null>(null);
export function StoreScope({children}: {children: ReactNode}) {
  const [selected, setSelected] = useState("all");
  const shop = SHOPS.includes(selected) ? selected : "all";
  return <StoreContext.Provider value={[shop, setSelected]}>{children}</StoreContext.Provider>;
}
export function useSelectedShop() {
  const context = useContext(StoreContext);
  if (!context) throw new Error("StoreScope is required");
  return context;
}
