# 参考资料（官方文档 & 生态）

> **一句话**：官方文档与生态链接清单，版本相关细节以官方为准。 ｜ **何时读**：遇到 skill 没写或可能过时的细节。

排查未知或过时的细节时，以这些为准 —— 本 skill 里的结论来自实践经验，但协议与客户端生态在演进。

## sing-box

- 官方文档（配置项权威）：https://sing-box.sagernet.org/
  - 入站：`/configuration/inbound/`（vless、hysteria2、tuic、trojan、shadowsocks、anytls）
  - REALITY：`/configuration/shared/tls/#reality`
  - 端点（WireGuard/WARP）：`/configuration/endpoint/`
  - 路由：`/configuration/route/`
  - 版本迁移说明：`/migration/`（升级前必看）
- 安装（各发行版）：https://sing-box.sagernet.org/installation/

## 其他协议实现

- Xray-core（REALITY 发源地，配置语法不同）：https://xtls.github.io/
- Hysteria2 官方文档（Brutal、obfs、缓冲建议）：https://v2.hysteria.network/
- TUIC：https://github.com/EAimTY/tuic
- AnyTLS：https://github.com/anytls/anytls-go

## 客户端

- sing-box 客户端（各平台，与核心同源）
- mihomo / Clash.Meta 系：https://github.com/MetaCubeX/mihomo
- v2rayN（Windows）、NekoBox / NekoRay（跨平台）：社区维护，版本差异大，实测为准
- 移动端：Shadowrocket / Stash / Loon 等 —— 支持矩阵各家不同，「生态优先原则」在 `protocols.md`

## 流量与工具

- qrencode：二维码生成（`-l L` 压版本号，长链接更好扫）
- wgcf：无官方客户端生成 WARP 身份：https://github.com/ViRb3/wgcf
- Cloudflare WARP 官方说明（出口 IP / 定位机制）：https://developers.cloudflare.com/warp-client/
- certbot + Cloudflare DNS 插件：https://certbot.eff.org/ + https://github.com/certbot/certbot
- bin456789/reinstall（盲装系统）：https://github.com/bin456789/reinstall

## 内核与调优

- Linux 内核 BBR 文档：`Documentation/admin-guide/sysctl/net.rst`、`Documentation/networking/`
- BBRv2/v3 讨论与实现：https://github.com/google/bbr
- QUIC 与 UDP 缓冲（hysteria 官方建议 16MB）：https://v2.hysteria.network/docs/advanced/Performance/
- BBRv3 双模块抢名（`tcp_bbr` / `tcp_bbr3` 同名注册）属特定发行版内核特性，先 `modinfo tcp_bbr3` 确认
- MPTCP 与 Go：`GODEBUG=multipathtcp` 文档（Go 1.24 起 listener 默认启用）https://go.dev/doc/godebug ；Xray「DefaultListener: Disable MPTCP by default」https://github.com/XTLS/Xray-core/pull/7291 （v26.10.31 并入）
- 2026-10 内核 TCP 漏洞报道（CVE-2026-114938 等）https://thehackernews.com/2026/10/linux-kernel-tcp-flaw-with-98-cvss.html —— 与 MPTCP 的关联性未经证实，引用时注意

## 安全与凭据

- OpenSSH 配置优先级（“first obtained value wins”）：https://man.openbsd.org/sshd_config
- Let's Encrypt / ACME：https://letsencrypt.org/docs/
- Cloudflare API Token 最小权限：https://developers.cloudflare.com/fundamentals/api/get-started/create-token/

## 边界

- 本 skill 只覆盖「自己拥有的服务器与自己的客户端」的搭建、加固、调优、排障与安全分享。
- 不协助绕过他人网络的正常管理策略；服务器所在地与使用方式请遵守当地法律法规与服务商条款。
