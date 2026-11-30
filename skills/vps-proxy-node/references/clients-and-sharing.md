# 客户端与分享：链接格式、二维码、导入验证

> **一句话**：出链接、二维码、导入后的端到端验证与分享格式。 ｜ **何时读**：服务端已跑通、要给客户端或朋友交付。

## 1. 出链接的标准流程

```bash
# 一条命令：从服务端 config.json 反推所有入站的分享链接 + 二维码 + index.html
scripts/singbox-share.sh -c /etc/sing-box/config.json -o /root/singbox-share
```

它会自动：
- 处理 1:1 NAT 机器（取公网出口而不是内网 src）；
- 自动带上 IPv6 地址（每个节点出 v4 + v6 两行，`[]` 已包好）;
- 从 `tls.reality.private_key` **现算**公钥（不需要手工维护 pbk）；
- 支持 `vless` / `hysteria2` / `tuic` / `trojan` / `anytls` / `shadowsocks`；
- 输出 `nodes.tsv`（节点/协议/端口/说明/链接）、`links.txt`（纯链接）、每节点二维码 PNG、`index.html`（浏览器打开看图点链接）。

常用参数：`-h <公网地址>`（自动探测失败时指定）、`-6 <v6 地址>`、`-n <名字前缀>`（多机时区分）、`--no-qr`。

## 2. 链接格式（手动拼 / 校对用）

### VLESS + REALITY

```
vless://<UUID>@<host>:443?security=reality&pbk=<REALITY_PUBKEY>&fp=chrome&sid=<short_id>&sni=<SNI>&flow=xtls-rprx-vision&encryption=none&type=tcp&headerType=none#名字
```

- IPv6：`vless://<UUID>@[2001:db8::1]:443?...`（方括号必须）。
- 改私钥后 `pbk` 自动变；`sid` 是不超过 16 位十六进制；`fp` 是 uTLS 指纹（`chrome` 常用）。
- **链接里内嵌凭据**：改 UUID / 密码 / short_id 后必须重新生成并重新分发。

### Hysteria2

```
hysteria2://<密码>@<host>:443?sni=<域名或自签CN>&insecure=0&obfs=salamander&obfs-password=<密码>&alpn=h3#名字
```

- 自签证书时 `insecure=1`（或客户端 `insecure: true`）。
- obfs 密码可以与用户密码相同（简单）或不同（更细）。
- **推荐同时带 `pinSHA256=<证书公钥指纹>`**（服务端算法见 `certificates.md`）：客户端不只靠 `insecure` 盲跳，还能校验服务端身份；证书续期 / 换钥后指纹变化，需要重新出链接。
- **端口跳跃**：部分客户端用 `&mport=<起始>-<结束>`（分隔符各家不一，以目标客户端文档为准）；sing-box 配置里对应 outbound 的 `server_ports` + `hop_interval`（1.11+）。服务端要做 UDP 段重定向，见 `certificates.md`。

### TUIC

```
tuic://<uuid>:<密码>@<host>:443?sni=<域名>&alpn=h3&congestion_control=bbr#名字
```

### Trojan / AnyTLS

```
trojan://<密码>@<host>:443?sni=<域名>#名字
anytls://<密码>@<host>:443?sni=<域名>#名字
```

### Shadowsocks（2022）

```
ss://<base64url(method:password)>@<host>:<port>#名字
```

`base64url` = 标准 base64 后 `+`→`-`、`/`→`_`、去掉 `=` 填充。

## 3. 二维码

- `qrencode -o node.png -s 10 -m 2 -l M "<链接>"`；链接长度 > 约 180 字符时用 `-l L`（更低纠错等级 → 更低版本号 → 更好扫）。
- **给同事发的是二维码图片 = 凭据图片**：别发到群聊/公开仓库；发完记得对方扫的是一样的凭据。
- 终端里当场展示：`qrencode -t ANSIUTF8 "<链接>"`（`scripts/singbox-share.sh --ansi` 会批量打）。
- 更好扫的替代：把链接文本发过去（现在客户端都能粘贴链接）。二维码适合手机端、屏幕对扫。

## 4. 客户端导入与验证（**部署后必须做一次**）

需要完整客户端配置时，直接改 `../examples/client-singbox.json.tmpl`（多机时只换 env 前缀）。以下是手动导入的流程：

1. 导入链接（或二维码），选择对应节点；
2. 打开客户端日志，确认「握手成功 / 规则命中」而不是反复重试；
3. 端到端验证：

```bash
curl -x socks5h://127.0.0.1:<本地端口> https://api.ipify.org; echo
# 直连入站 → 应返回你的服务器 IP；WARP 入站 → 应返回 Cloudflare 出口 IP
```

4. 验证 v4 / v6 两条链接都能通（如果机器只有 v4，就跳过 v6）；
5. **换一个客户端再验一次**（至少验证「另一生态」能导入）—— 见 `protocols.md` 生态优先原则。

## 5. 别名与显示名

- 服务端 tag 用结构化的名字（`vless-reality-in`、`vless-warp-8443`），分享时映射成人类可读名（`VLESS+REALITY`、`VLESS+REALITY (WARP)`）——`scripts/singbox-share.sh` 的 `pretty_name()` 就是干这个的，按需改映射表。
- 多台机器时加前缀（`-n <地名>`），客户端列表里一眼能分。
- **不要把真实地名/公司名写进分享名**（脱敏的一部分）：用「A / B」或城市简称即可。

## 6. 分享礼仪（降低你未来的维护成本）

- 发链接的同时附上一句话：「链接里含凭据，别转发到群里」；
- 明确这条是直连还是 WARP 出口，避免对方用错入站后找你；
- 告诉对方你**改了凭据会重发**（别自己在客户端手改）；
- 服务端只保留一个人的凭据时简单；多人使用建议每人一个 UUID/密码（便于单独吊销）——这一点取决于协议能力（VLESS 支持多 user，hy2 支持多 user 密码）。
