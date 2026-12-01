# skills

Agent skills I use for reading papers, running infrastructure, and building things around them.
Each directory under `skills/` is a self-contained skill: a `SKILL.md` the agent reads,
plus whatever scripts and sources it needs.

## Install

```bash
# list what is in here
npx skills add asckaya/skills

# install one
npx skills add asckaya/skills@paper-trail
npx skills add asckaya/skills@vps-proxy-node
```

Or clone and point your agent at the folder:

```bash
git clone https://github.com/asckaya/skills ~/src/skills
# single skill
cp -R ~/src/skills/skills/paper-trail ~/.agents/skills/
cp -R ~/src/skills/skills/vps-proxy-node ~/.agents/skills/
```

## Skills

| Skill | What it does | Needs |
| --- | --- | --- |
| [`paper-trail`](skills/paper-trail/SKILL.md) | arXiv paper → single-page HTML walkthrough: KaTeX math, figures from the LaTeX source, interactive widgets, two QA gates, optional export as one self-contained `.html` | node + bun/npm, python3, poppler, ImageMagick |
| [`vps-proxy-node`](skills/vps-proxy-node/SKILL.md) | Build, harden, tune, debug and safely share a self-hosted proxy node with sing-box (VLESS+REALITY, Hysteria2, WARP egress), from a bare VPS to long-term stability | linux, jq, openssl, qrencode, xxd |

## License

MIT (`LICENSE`).
