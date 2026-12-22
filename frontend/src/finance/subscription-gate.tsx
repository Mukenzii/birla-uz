import { createContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError } from "./api";
import { LanguageSelect } from "./header-actions";
import { t, useLanguage } from "./i18n";
import { Button, Card, Text } from "./ui/primitives";
import { Skeleton } from "./ui/skeleton";

export type Access = {
  can_manage: boolean;
  trial_until: number | null;
  trial_days: number;
  enforced: boolean;
  allowed: boolean;
  now: number;
  valid_until: number | null;
};
type Phase = "checking" | "open" | "locked" | "error";

export const AccessContext = createContext<Access | null>(null);

// The API enforces access on each request. This also clears already rendered
// pages in an idle tab and detects a renewal without another Telegram login.
export function SubscriptionGate({ children, restricted }: { children: ReactNode; restricted: ReactNode }) {
  useLanguage();
  const [access, setAccess] = useState<Access | null>(null);
  const [phase, setPhase] = useState<Phase>("checking");
  const [logoutError, setLogoutError] = useState(false);

  useEffect(() => {
    let generation = 0;
    let timer: number;
    let deadline: number;
    let locked = false;
    let signedIn = false;

    function lock() {
      generation++;
      locked = true;
      signedIn = true;
      sessionStorage.removeItem("birla.mode");
      setPhase("locked");
      window.clearTimeout(deadline);
      window.clearTimeout(timer);
      timer = window.setTimeout(check, 10000);
    }
    async function check() {
      const ticket = ++generation;
      window.clearTimeout(timer);
      const started = performance.now();
      try {
        const state = await api<Access>("/api/birla/access");
        if (ticket !== generation) return;
        signedIn = true;
        if (!state || typeof state.allowed !== "boolean") throw new Error();
        if (locked && state.allowed) return location.replace("/overview");
        setAccess(state);
        if (!state.allowed) return lock();
        setPhase("open");
        window.clearTimeout(deadline);
        if (!state.enforced) return;
        // Use server time so changing the device clock cannot extend a session.
        if (state.valid_until !== null) {
          const remaining = (state.valid_until - state.now) * 1000 - (performance.now() - started);
          if (remaining <= 20000) {
            deadline = window.setTimeout(() => {
              setPhase("checking");
              void check();
            }, Math.max(0, remaining));
            if (remaining <= 10000) return;
          }
        }
      } catch (e) {
        if (ticket !== generation) return;
        if (e instanceof ApiError && e.status === 401) {
          if (signedIn) return location.replace("/overview");
          setPhase("open"); // the normal login screen
          return;
        }
        setPhase(locked ? "locked" : "error");
      }
      timer = window.setTimeout(check, 10000);
    }
    function resume() {
      if (!document.hidden) void check();
    }
    function recheck() {
      setPhase("checking");
      void check();
    }
    window.addEventListener("birla:subscription-required", recheck);
    window.addEventListener("birla:access-check", check);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("popstate", resume);
    window.addEventListener("hashchange", resume);
    document.addEventListener("visibilitychange", resume);
    void check();
    return () => {
      generation++;
      window.clearTimeout(timer);
      window.clearTimeout(deadline);
      window.removeEventListener("birla:subscription-required", recheck);
      window.removeEventListener("birla:access-check", check);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("popstate", resume);
      window.removeEventListener("hashchange", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);

  if (phase === "open" || phase === "locked")
    return <AccessContext.Provider value={access}>{phase === "locked" ? restricted : children}</AccessContext.Provider>;
  if (phase === "checking") return <Skeleton shape="line" card />;
  return (
    <div role="main" className="ui-page billing-locked">
      <Card className="billing-stack">
        <Text role="status">
          {t("Сервер недоступен")}
        </Text>
        <div className="acct-actions">
          <LanguageSelect />
          <Button variant="secondary" onClick={() => window.dispatchEvent(new Event("birla:access-check"))}>
            {t("Обновить")}
          </Button>
          <Button variant="ghost" onClick={async () => {
            try {
              await api("/api/auth/logout", { method: "POST" });
              location.replace("/overview");
            } catch {
              setLogoutError(true);
            }
          }}>
            {t("Выйти")}
          </Button>
        </div>
        {logoutError && <Text role="alert">{t("Сервер недоступен")}</Text>}
      </Card>

    </div>
  );
}
