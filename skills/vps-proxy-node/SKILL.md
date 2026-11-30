---
name: vps-proxy-node
description: 在 VPS 上从零搭建、加固、调优、排障并脱敏分享自建代理节点（sing-box 生态：VLESS+REALITY、Hysteria2、TUIC、Trojan、Shadowsocks、WARP 出口）。覆盖协议选型与理由、SNI 挑选、SSH 加固、证书三情况（有域名 / 自签 / 不要证书）、内核与 sysctl 调优（BBR / BBRv3 / QUIC 缓冲 / 网卡卸载）、按链路分段排障、分享链接与二维码生成、凭据占位符化与泄漏自检。Use when asked to set up a self-hosted proxy / 自建节点 / 翻墙节点 / 机场替代, choose or compare proxy protocols, debug or tune sing-box, add a WARP egress, harden a fresh VPS, generate share links or QR codes, or desensitize proxy docs before sharing. 默认单机视角：没有域名、只有一台机器是正常起点。
---

# 自建代理节点 · 工作手册

一台（或多台）VPS + sing-box，从裸机到长期稳定，再到把经验安全地分享出去。

**立场**：写「为什么」和「坑在哪」，不是死板的步骤表 —— 顺序会变、发行版会变、商家面板会变，但选型理由、风险点、会「静默坏掉」的地方不太会变。

## 文件地图

- `references/getting-started.md` —— 想快点跑起来：单机 · 无域名 · 30 分钟路径
- `references/machine-prep.md` —— 新机体检、重装前抄参数、虚拟化与云商限制
- `references/ssh-hardening.md` —— SSH 加固的顺序与「另开窗口验证」
- `references/singbox-server.md` —— 安装、最小配置、改配置纪律（改前 dump tag / 改后真启动）
- `references/reality.md` —— REALITY 密钥、SNI 挑选（含归属标准）、链接字段与常见坑
- `references/certificates.md` —— 证书三种情况：有域名 / 自签 / 不要证书
- `references/protocols.md` —— 协议选型：先拆四层，生态优先，组合禁区
- `references/clients-and-sharing.md` —— 出链接、二维码、导入验证
- `references/warp-egress.md` —— WARP 出口：什么时候值得开、为什么统一 TCP
- `references/tuning.md` —— 拥塞控制、sysctl、systemd 优先级、网卡卸载
- `references/troubleshooting.md` —— 按链路分段排障
- `references/credential-hygiene.md` —— 占位符化与分享前泄漏自检
- `references/further-reading.md` —— 官方文档与生态链接

每个参考文件开头都有一行「一句话 + 何时读」，按需跳转即可；`scripts/` 与 `examples/` 见下文。

## 三条心法（贯穿全程）

1. **先跑通一个入站，再叠加。** 一次只引入一个新变量，坏了才知道是谁。
2. **改配置前 dump 现状，改完真启动一次。** `check` 通过 ≠ 能启动（见 `references/singbox-server.md`）。
3. **真值只住一份地方，文档里全是占位符。** 这样文档才能随便发给别人（见 `references/credential-hygiene.md`）。

## 默认约束（除非用户另有说明）

- **单机视角**：所有方案对一台机器成立；要第二台就把同一套再做一遍（UUID / 密钥 / short_id 重新生成，别复用；伪装 SNI 同一地区可以相同）。
- **没有域名是正常情况**：主力节点 VLESS+REALITY 不需要域名、不需要证书；域名只影响 Hysteria2/TUIC/Trojan 的证书形态（有域名签免费的，没有就自签）。任何「必须有域名」的方案都要先给出替代路径。
- **不假设某家云商**：1:1 NAT、只给 IPv6、元数据 DNS、内网管理栈这些坑按「可能遇到」讲，不按「某家云」讲，也不把方案绑定到某家面板。
- **内核归因要准**：BBRv3 双模块抢名（`tcp_bbr` 与 `tcp_bbr3` 都注册成 `"bbr"`）只在**内核自带 `tcp_bbr3.ko`** 时出现——个别优化内核的发行版才有（CachyOS 只是已知例子，先 `modinfo tcp_bbr3` 确认你的机器有没有），不是主线内核的通用事实。没有就是普通 BBR。
- **发行版无关**：命令用通用写法，装包一律说「用你发行版的包管理器」；只有真正因发行版而异的地方（如 BBRv3 内核、包名差异）才点名举例。读者可能用任何发行版。

## 从零到一：阶段与对应参考

| 阶段 | 做什么 | 读哪个 |
|---|---|---|
| 0 需求 | 对号入座：抗探测 / 弱网提速 / 换出口气质 | `references/protocols.md` |
| 1 机器体检 | 虚拟化类型、1:1 NAT、重装前抄参数 | `references/machine-prep.md` |
| 2 系统与内核 | 发行版选择、BBRv3 内核、AVX2 与优化仓库 | `references/machine-prep.md`、`references/tuning.md` |
| 3 SSH 加固 | 密钥登录、禁密码、另开窗口验证 | `references/ssh-hardening.md` |
| 4 最小入站 | VLESS+REALITY 单入站先跑通 | `references/reality.md`、`references/singbox-server.md` |
| 5 叠加 | +Hysteria2（弱网）→ +WARP 出口 | `references/certificates.md`、`references/warp-egress.md` |
| 6 调优 | 拥塞控制、sysctl、systemd、网卡卸载 | `references/tuning.md` |
| 7 出链接 | 分享链接 / 二维码 / 客户端导入 | `references/clients-and-sharing.md` |
| 8 排障 | 按链路分段，不瞎改配置 | `references/troubleshooting.md` |
| 9 交付 | 占位符化、泄漏自检、单文件文档 | `references/credential-hygiene.md` |

**想直接动手**：`references/getting-started.md`（单机 · 无域名 · 30 分钟路径）。**官方文档与生态链接**：`references/further-reading.md`。

## 铁律（违反任何一条都会付出代价）

- **改 SSH 配置永远另开一个窗口验证**，当前会话不断开。被锁在外面只能找 VNC / 面板。
- **`sing-box check` 不校验 endpoint 私钥**：空私钥、截断的私钥都能过，启动时才炸（`decode private key: illegal base64 data at input byte N`）。改 endpoint（WARP / 证书）必须真 `restart` 一次。
- **改配置先 dump tag**：`jq -r '.inbounds[] | "\(.tag)\t\(.listen_port)"' /etc/sing-box/config.json`。假设 tag 名删错对象 → 端口冲突 → 服务反复重启（症状：`activating ↔ active` 循环 + 日志 `address already in use`）。
- **从 `key = value` 取 base64 用 `awk -F' = '`，不用 `cut -d=`**：`cut` 会把 base64 末尾的 `=` 当分隔符吃掉（44 字符变 43），症状是启动时报 illegal base64。
- **文档 / 截图 / 二维码分享前跑泄漏自检**（`scripts/leak-scan.sh`），输出为空才发。
- **私钥不出服务器**：REALITY 私钥、WARP 私钥、证书私钥永远只在服务器上；客户端可见的（UUID、REALITY 公钥、short_id、密码）才进本机真值目录（示例 `~/vps-secrets/`）。
- **改完基础设施（内核模块 / sysctl / sshd）重启一次再验收**：重启本身是变更的一部分，不是风险。
- **代理端口上不留多余的内核攻击面**：默认关掉 MPTCP（`net.mptcp.enabled=0`，理由与验证见 `references/tuning.md`），除非明确要用它做多路径聚合。

## 脚本（相对本 skill 目录运行）

- `scripts/singbox-share.sh` —— 从服务端 `config.json` 反推全部客户端分享链接 + 二维码 + index.html。支持 vless / hysteria2 / tuic / trojan / anytls / shadowsocks，自动处理 1:1 NAT 与 IPv6。
- `scripts/reality-pub.sh` —— 从 REALITY 私钥现算公钥（不手工抄、不互相同步；换私钥后公钥自动跟着变）。
- `scripts/capture-machine-params.sh` —— 重装 / 迁移前抄下「面板里看不到」的参数（网关、网关 MAC、v6 网关、DNS）。
- `scripts/leak-scan.sh` —— 分享前用真实值反查文档，只报「哪个文件哪一行命中了哪个变量」，不打印值本身。

示例模板在 `examples/`（全部 `${VAR}` 占位；用 `envsubst` 填值后使用，详见 `examples/README.md`）。

## 明确不做的事

- 不在客户端不支持的情况下上非标准组合（见 `references/protocols.md` 的生态优先原则）。
- 不做「安全无关紧要」的折腾（改 sshd 端口、装一堆扫描器）当加固。
- 不把本地测速当节点质量结论（见 `references/tuning.md`）。
