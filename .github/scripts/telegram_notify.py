"""Posts a short note about a GitHub event to a Telegram group.

Run by .github/workflows/telegram.yml. Reads the event from GITHUB_EVENT_PATH and sends it with the
Telegram Bot API. Uses only the standard library. With DRY_RUN=1 it prints the message instead of sending.

Environment:
  TELEGRAM_BOT_TOKEN   bot token from @BotFather (GitHub secret)
  TELEGRAM_CHAT_ID     group id, e.g. -1001234567890 (GitHub secret)
  TELEGRAM_THREAD_ID   optional topic id when the group has topics (GitHub secret)
"""

import html
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

MAX_COMMITS = 10
MAX_LENGTH = 4000  # Telegram allows 4096 characters per message


def esc(text) -> str:
    return html.escape(str(text or ""), quote=False)


def link(url: str, text) -> str:
    return f'<a href="{html.escape(url or "", quote=True)}">{esc(text)}</a>'


def first_line(text: str, limit: int = 120) -> str:
    line = (text or "").strip().splitlines()[0] if (text or "").strip() else ""
    return line if len(line) <= limit else line[: limit - 1] + "…"


def plural_commits(n: int) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return f"{n} коммит"
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return f"{n} коммита"
    return f"{n} коммитов"


def on_push(e: dict) -> str | None:
    ref = e.get("ref", "")
    who = esc((e.get("pusher") or {}).get("name") or e.get("sender", {}).get("login"))
    if ref.startswith("refs/tags/"):
        tag = ref.removeprefix("refs/tags/")
        if e.get("deleted"):
            return f"🏷 {who} удалил тег <code>{esc(tag)}</code>"
        return f"🏷 {who} создал тег <code>{esc(tag)}</code>"
    branch = esc(ref.removeprefix("refs/heads/"))
    if e.get("deleted"):
        return f"🗑 {who} удалил ветку <code>{branch}</code>"
    commits = e.get("commits") or []
    if not commits and not e.get("created"):
        return None
    head = f"📦 {who} запушил {plural_commits(len(commits))} в <code>{branch}</code>"
    if e.get("created"):
        head = f"🌱 {who} создал ветку <code>{branch}</code>" + (f", {plural_commits(len(commits))}" if commits else "")
    if e.get("forced"):
        head += " (force push)"
    lines = [head]
    for c in commits[-MAX_COMMITS:]:
        lines.append(f"• {link(c.get('url'), c.get('id', '')[:7])} {esc(first_line(c.get('message')))}")
    if len(commits) > MAX_COMMITS:
        lines.append(f"…и ещё {len(commits) - MAX_COMMITS}")
    if e.get("compare"):
        lines.append(link(e["compare"], "Посмотреть изменения"))
    return "\n".join(lines)


def on_pull_request(e: dict) -> str | None:
    pr = e.get("pull_request") or {}
    action = e.get("action")
    title = f"#{pr.get('number')} {pr.get('title', '')}"
    who = esc(e.get("sender", {}).get("login"))
    branches = f"<code>{esc(pr.get('head', {}).get('ref'))}</code> → <code>{esc(pr.get('base', {}).get('ref'))}</code>"
    if action == "opened":
        kind = "черновик PR" if pr.get("draft") else "PR"
        return f"🔀 {who} открыл {kind} {link(pr.get('html_url'), title)}\n{branches}"
    if action == "ready_for_review":
        return f"👀 PR {link(pr.get('html_url'), title)} готов к ревью\n{branches}"
    if action == "reopened":
        return f"🔁 {who} заново открыл PR {link(pr.get('html_url'), title)}"
    if action == "closed":
        if pr.get("merged"):
            return f"✅ {who} смёржил PR {link(pr.get('html_url'), title)}\n{branches}"
        return f"✖️ {who} закрыл PR без слияния: {link(pr.get('html_url'), title)}"
    return None


def on_review(e: dict) -> str | None:
    review = e.get("review") or {}
    pr = e.get("pull_request") or {}
    title = f"#{pr.get('number')} {pr.get('title', '')}"
    who = esc(review.get("user", {}).get("login"))
    state = (review.get("state") or "").lower()
    if state == "approved":
        return f"👍 {who} одобрил PR {link(review.get('html_url') or pr.get('html_url'), title)}"
    if state == "changes_requested":
        return f"✏️ {who} просит правки в PR {link(review.get('html_url') or pr.get('html_url'), title)}"
    return None


def on_issue(e: dict) -> str | None:
    issue = e.get("issue") or {}
    title = f"#{issue.get('number')} {issue.get('title', '')}"
    who = esc(e.get("sender", {}).get("login"))
    verbs = {"opened": "🐞 {} открыл задачу {}", "closed": "☑️ {} закрыл задачу {}", "reopened": "🔁 {} заново открыл задачу {}"}
    verb = verbs.get(e.get("action"))
    return verb.format(who, link(issue.get("html_url"), title)) if verb else None


def on_release(e: dict) -> str | None:
    rel = e.get("release") or {}
    name = rel.get("name") or rel.get("tag_name")
    return f"🚀 Вышел релиз {link(rel.get('html_url'), name)} (<code>{esc(rel.get('tag_name'))}</code>)"


def on_deployment_status(e: dict) -> str | None:
    status = e.get("deployment_status") or {}
    deployment = e.get("deployment") or {}
    env = esc(status.get("environment") or deployment.get("environment"))
    ref = esc(deployment.get("ref"))
    url = status.get("environment_url") or status.get("target_url") or status.get("log_url")
    state = status.get("state")
    tail = f"\n{link(url, 'Открыть')}" if url else ""
    if state == "success":
        return f"🟢 Деплой в <b>{env}</b> прошёл (<code>{ref}</code>){tail}"
    if state in ("failure", "error"):
        return f"🔴 Деплой в <b>{env}</b> упал (<code>{ref}</code>){tail}"
    return None


def on_workflow_run(e: dict) -> str | None:
    run = e.get("workflow_run") or {}
    name = esc(run.get("name"))
    branch = esc(run.get("head_branch"))
    url = run.get("html_url")
    conclusion = run.get("conclusion")
    labels = {
        "success": "✅ Проверка {} прошла в <code>{}</code>",
        "failure": "❌ Проверка {} упала в <code>{}</code>",
        "timed_out": "⏱ Проверка {} не уложилась по времени в <code>{}</code>",
        "cancelled": "⏹ Проверка {} отменена в <code>{}</code>",
    }
    label = labels.get(conclusion)
    if not label:
        return None
    commit = first_line((run.get("head_commit") or {}).get("message"))
    return label.format(name, branch) + (f"\n{esc(commit)}" if commit else "") + f"\n{link(url, 'Открыть запуск')}"


def on_dispatch(_: dict) -> str:
    return "🤖 Бот подключён: сюда будут приходить пуши, PR, задачи, релизы, деплои и проверки."


HANDLERS = {
    "push": on_push,
    "pull_request": on_pull_request,
    "pull_request_review": on_review,
    "issues": on_issue,
    "release": on_release,
    "deployment_status": on_deployment_status,
    "workflow_run": on_workflow_run,
    "workflow_dispatch": on_dispatch,
}


def build_message(event_name: str, event: dict) -> str | None:
    handler = HANDLERS.get(event_name)
    body = handler(event) if handler else None
    if not body:
        return None
    repo = event.get("repository") or {}
    header = link(repo.get("html_url"), repo.get("name") or os.environ.get("GITHUB_REPOSITORY", ""))
    text = f"<b>{header}</b>\n{body}"
    if len(text) > MAX_LENGTH:
        # Cut on a line break so no HTML tag is left open.
        text = text[:MAX_LENGTH].rsplit("\n", 1)[0] + "\n…"
    return text


def send(text: str) -> None:
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        # Pull requests from forks get no secrets; skip quietly instead of failing the run.
        print("::notice::TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set, message not sent.")
        return
    data = {"chat_id": chat_id, "text": text, "parse_mode": "HTML", "disable_web_page_preview": "true"}
    thread_id = os.environ.get("TELEGRAM_THREAD_ID", "").strip()
    if thread_id:
        data["message_thread_id"] = thread_id
    request = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendMessage",
        data=urllib.parse.urlencode(data).encode(),
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            response.read()
    except urllib.error.HTTPError as error:
        # Print Telegram's reason (wrong chat id, bot not in the group…), never the token.
        print(f"::error::Telegram answered {error.code}: {error.read().decode(errors='replace')}")
        sys.exit(1)


def main() -> None:
    event_name = os.environ.get("GITHUB_EVENT_NAME", "")
    with open(os.environ["GITHUB_EVENT_PATH"], encoding="utf-8") as f:
        event = json.load(f)
    text = build_message(event_name, event)
    if not text:
        print(f"Nothing to send for {event_name}/{event.get('action', '')}.")
        return
    if os.environ.get("DRY_RUN") == "1":
        print(text)
        return
    send(text)


if __name__ == "__main__":
    main()
