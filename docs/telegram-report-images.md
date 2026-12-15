# Telegram report images

Scheduled hourly, morning, daily, evening and weekly sales reports include a PNG after the existing full text message. Plans, stock alerts, market alerts and review receipts keep their existing format. The user's enabled reports, custom days/time and quiet hours continue to apply. Quiet hourly periods and hours without activity still send nothing.

## Design and data

The image uses Birla's shared light color tokens, Onest and the existing Birla logo. It includes the workspace, report period in Tashkent time, six summary cards, up to eight products plus an aggregated remainder, and totals. Product rows are scoped by store and SKU. Large catalogs never produce an unbounded image.

Numbers use the same `telegram_reports.totals` calculation as the text report: accepted units minus cancellations, price × units, payout after commission/logistics, then profit after entered cost prices. These are order-based estimates, not settled buyouts or accounting net profit. Taxes and separately entered expenses are not included in the image's profit. The daily text still includes its issued-order and expense sections. Hourly text uses two compact blocks (completed hour and day-to-date), with bold figures and an explicit store scope; product rankings remain in the image. Missing cost prices keep profit and margin unavailable.

A missing cost hides the affected product's profit/margin and the aggregate profit/margin/ROI, with a visible warning. Zero cost is valid. ROI is profit divided by product cost; it is unavailable with zero cost. Margin is profit divided by revenue. The renderer uses no remote service or generated financial content.

## Delivery

`sendPhoto` uploads the PNG directly as multipart data. The full text remains a separate message so it is not constrained by Telegram's photo-caption length. Text and image delivery are tracked separately per workspace/chat/report in `telegram_sent`; a known image failure retries the image during the existing report window without resending successful text. A rendering error also leaves the text available. As with other Bot API messages, a lost response after Telegram accepts a message cannot provide a strict exactly-once guarantee.

An image builder is cached only within the current report tick and never shared between workspaces. No customer details, API keys or Telegram identifiers are drawn in the image. In-memory images are not publicly hosted.

## Run and verify

Install `requirements.txt` and restart the backend. Assets are bundled in `backend/assets/reports`; no browser or extra rendering service is needed.

```sh
.venv/bin/python -m pytest tests/test_report_image.py tests/test_telegram.py tests/test_telegram_reports.py tests/test_review_telegram.py -q
```

Transport reference: https://core.telegram.org/bots/api#sendphoto
