import { Popover } from "radix-ui";
import { Bell, Check, CircleHelp, X } from "@/icons";
import { Button, Heading } from "./ui/primitives";
import { Select } from "./ui/select";
import { useSession } from "./session";
import { goTo } from "./routes";
import { setLanguage, useLanguage, t as translate, type Language } from "./i18n";
import { useState } from "react";
import "./header-actions.css";

export function LanguageSelect() {
  const language = useLanguage();
  return <Select className="header-island language-select" label={translate("Язык интерфейса")} caption={translate("Язык интерфейса")}
    value={language} displayValue={language.toUpperCase()} options={[{value:"ru",label:"Русский"},{value:"uz",label:"O‘zbekcha"},{value:"en",label:"English"}]}
    onChange={value => setLanguage(value as Language)} />;
}

export function Notifications() {
  const {connections} = useSession();
  const [open, setOpen] = useState(false);
  const [testNotice, setTestNotice] = useState(false);
  const [testUnread, setTestUnread] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const events = connections.filter(connection => ["error", "waiting"].includes(connection.state));
  const changeOpen = (value: boolean) => {
    setOpen(value);
    if (value) { setTestUnread(false); setShowToast(false); }
  };
  const sendTest = () => {
    setTestNotice(true);
    setTestUnread(true);
    setShowToast(true);
    setOpen(false);
  };
  return <><Popover.Root open={open} onOpenChange={changeOpen}>
    <Popover.Trigger asChild>
      <Button className="header-island notification-trigger" aria-label={translate("Уведомления")} title={translate("Уведомления")}>
        <Bell />
        {(events.length > 0 || testUnread) && <span className="notification-dot" aria-hidden="true" />}
      </Button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="notification-panel custom-popup" align="end" sideOffset={12} collisionPadding={16} aria-label={translate("Уведомления")}>
        <div className="notification-heading">
          <Heading level={2}>{translate("Уведомления")}</Heading>
          <Popover.Close asChild><Button className="icon-button" aria-label={translate("Закрыть")}><X /></Button></Popover.Close>
        </div>
        {events.length || testNotice ? <div className="notification-list">
          {testNotice && <div className="notification-test-item"><Bell /><div><strong>{translate("Тестовое уведомление")}</strong><p>{translate("Так будут выглядеть новые сообщения от Birla. Данные магазинов не изменены.")}</p><Button variant="text" onClick={() => {setTestNotice(false); setTestUnread(false);}}>{translate("Удалить тестовое")}</Button></div></div>}
          {events.map(connection => <Button key={connection.id} className="notification-item" onClick={() => {setOpen(false); goTo("stores");}}>
          <CircleHelp />
          <span><strong>{connection.name}</strong><span>{translate(connection.state === "waiting" ? "Синхронизация отложена. Повторим автоматически." : "Не удалось обновить данные. Проверьте подключение.")}</span></span>
        </Button>)}</div> : <div className="notification-empty"><Check /><strong>{translate("Пока нет уведомлений")}</strong><p>{translate("Здесь появятся сообщения о подключениях магазинов.")}</p></div>}
        {import.meta.env.DEV && <div className="notification-preview"><Button variant="text" onClick={sendTest}>{translate("Отправить тестовое уведомление")}</Button></div>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
  {showToast && <div className="notification-toast" role="status" aria-live="polite">
    <Bell />
    <div><strong>{translate("Тестовое уведомление")}</strong><p>{translate("Новое сообщение появилось в центре уведомлений.")}</p><Button variant="text" onClick={() => changeOpen(true)}>{translate("Посмотреть")}</Button></div>
    <Button variant="ghost" className="icon-button" aria-label={translate("Закрыть")} onClick={() => setShowToast(false)}><X /></Button>
  </div>}
  </>;
}
