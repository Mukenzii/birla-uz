# Telegram report images

Scheduled hourly, morning, daily, evening and weekly sales reports arrive as one Telegram message: a PNG with the formatted report in its caption. Plans, stock alerts, market alerts and review receipts keep their existing format. The user's enabled reports, custom days/time and quiet hours continue to apply. Quiet hourly periods and hours without activity still send nothing.

## Design and data

The image uses Birla's shared light color tokens, Onest and the existing Birla logo. It includes the workspace, report period in Tashkent time, six summary cards, up to eight products plus an aggregated remainder, and totals. Product rows are scoped by store and SKU. Large catalogs never produce an unbounded image.

Numbers use the same `telegram_reports.totals` calculation as the text report: accepted units minus cancellations, price × units, payout after commission/logistics, then profit after entered cost prices. These are order-based estimates, not settled buyouts or accounting net profit. Taxes and separately entered expenses are not included in the image's profit. The daily text still includes its issued-order and expense sections. Hourly text uses two compact blocks (completed hour and day-to-date), with bold figures and an explicit store scope; product rankings remain in the image. Missing cost prices keep profit and margin unavailable.

A missing cost hides the affected product's profit/margin and the aggregate profit/margin/ROI, with a visible warning. Zero cost is valid. ROI is profit divided by product cost; it is unavailable with zero cost. Margin is profit divided by revenue. The renderer uses no remote service or generated financial content.

## Delivery

`sendPhoto` uploads the PNG and HTML-formatted report caption together in one API request. Sales reports never send a separate text message. Captions that fit Telegram's 1024-unit limit retain all formatting; longer reports first omit product rankings already shown in the image. Unusually long remaining descriptions are safely shortened to the limit without broken HTML.

Delivery is tracked per workspace/chat/report in `telegram_sent`. If image rendering or delivery fails, the complete message is retried during the existing report window. Non-sales alerts remain text-only. As with other Bot API messages, a lost response after Telegram accepts a message cannot provide a strict exactly-once guarantee.

An image builder is cached only within the current report tick and never shared between workspaces. No customer details, API keys or Telegram identifiers are drawn in the image. In-memory images are not publicly hosted.

## Run and verify

Install `requirements.txt` and restart the backend. Assets are bundled in `backend/assets/reports`; no browser or extra rendering service is needed.

```sh
.venv/bin/python -m pytest tests/test_report_image.py tests/test_telegram.py tests/test_telegram_reports.py tests/test_review_telegram.py -q
```

Transport reference: https://core.telegram.org/bots/api#sendphoto
