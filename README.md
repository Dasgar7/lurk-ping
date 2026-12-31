# GNX Smith proxy

A small always-on proxy with one fixed address for the GNX Smith model server.

The model runs on a free Colab runtime and its tunnel URL changes. This proxy
reads the current tunnel from `serve/url.json` in the Hugging Face repo
`genex-zen/gnx-smith-3b` and forwards every request there, streaming included.

- `GET /proxy-status` shows the tunnel it currently forwards to.
- Everything else is passed through unchanged to the tunnel.

Environment: `HF_TOKEN` (read token for the Hugging Face repo), `PORT` (Render sets it).
