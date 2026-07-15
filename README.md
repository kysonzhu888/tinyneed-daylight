# Daylight Impact

Daylight Impact is a city-level calculator for comparing how permanent daylight saving time or permanent standard time would change sunrise and sunset times across the United States.

Live site: <https://daylight.tinyneed.com/>

## What it compares

- Current seasonal daylight saving time rules
- Permanent daylight saving time
- Permanent standard time
- Morning and evening impacts for representative U.S. cities

## Development

```bash
npm test
npm run build
```

The production-ready static output is written to `.deploy/`.

## Deployment

- `wrangler.worker.toml` deploys the production Worker with Static Assets.
- `wrangler.toml` keeps the Cloudflare Pages deployment configuration.

Deployment credentials and generated Cloudflare state are not committed.
