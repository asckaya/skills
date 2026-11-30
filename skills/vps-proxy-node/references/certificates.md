# 证书：有域名、没域名、不要证书

> **一句话**：有域名 / 自签 / 不要证书三种情况的做法，与自动续期的 deploy hook 坑。 ｜ **何时读**：要上 Hysteria2 / TUIC / Trojan，或处理证书过期与续期。

先明确：**主力节点（VLESS+REALITY）不需要证书**。证书只服务于 Hysteria2 / TUIC / Trojan 这类「自己终结 TLS」的入站。

| 情况 | 做法 | 代价 |
|---|---|---|
| 有域名 | Let's Encrypt DNS-01 签免费证书 | 需要域名 + DNS API token |
| 没域名 | 自签证书（`openssl req -x509` 一条命令），客户端 `insecure` | 没有身份验证，只防被动探测 |
| 不要证书 | 只留 REALITY 入站，跳过 hy2 | 损失弱网下的 QUIC 优势，但最省事、最不容易坏 |

## 1. 有域名：DNS-01 + deploy hook

DNS-01 的好处：不用开放 80 端口、不影响 443 上的 REALITY、不依赖 CDN。

```bash
# /etc/letsencrypt/cloudflare.ini  —— 权限最小化：只要 Zone:DNS:Edit，chmod 600
dns_cloudflare_api_token = ${CF_DNS_API_TOKEN}

certbot certonly --dns-cloudflare \
  --dns-cloudflare-credentials /etc/letsencrypt/cloudflare.ini \
  -d ${SERVER_DOMAIN} --key-type ecdsa --agree-tos -m you@example.com
```

### 续期后自动同步（deploy hook）

```bash
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/sing-box.sh <<'EOF'
#!/bin/sh
set -e
install -m 600 "$RENEWED_LINEAGE/fullchain.pem" /etc/sing-box/certs/le-fullchain.pem
install -m 600 "$RENEWED_LINEAGE/privkey.pem"   /etc/sing-box/certs/le-privkey.pem
systemctl restart sing-box
EOF
chmod +x /etc/letsencrypt/renewal-hooks/deploy/sing-box.sh
```

**坑**：目录不存在时 `cat > file` 会失败但不报错（除非检查返回码）。先 `mkdir -p`；用 `install` 写文件、写完 `ls -l` 看一眼。
**后果很隐蔽**：hook 没生效 = 证书续期了但 sing-box 还在用旧证书，直到某天你手动重启才发现。改完跑一次全链路：

```bash
certbot renew --dry-run --no-random-sleep-on-renew
systemctl restart sing-box && journalctl -u sing-box -n 5 --no-pager
```

### 迁移与共用

- ACME 账户可以整体搬迁：`tar` 管道传 `/etc/letsencrypt/accounts`，省去重新注册。
- 多台机器可以共用同一份 DNS token / 同一个 ACME 账户。
- 域名 A/AAAA 记录指向本机（DNS-01 本身不要求，但客户端若用域名当 SNI/地址，就要指对）。

## 2. 没域名：自签一条命令

```bash
mkdir -p /etc/sing-box/certs
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 \
  -keyout /etc/sing-box/certs/self.key -out /etc/sing-box/certs/self.crt \
  -subj "/CN=node" -addext "subjectAltName=DNS:node"
chmod 600 /etc/sing-box/certs/self.*
```

- 服务端 TLS 段指到这两个文件，`server_name` 用 `node`（与证书 CN 一致）；
- 客户端对应 `"insecure": true`（或链接里 `insecure=1`）；
- **取舍**：自签防的是被动探测识别（流量看起来像 TLS），防不了中间人。给自己和朋友用够；对外提供服务就搞个域名。

## 3. 不要证书：跳过 hy2

只保留 REALITY 入站。影响：弱网（丢包、跳网）下的体验少了一个保险。适合「最少组件、长期不折腾」的场景。

## 4. sing-box 侧引用证书

```jsonc
"tls": {
  "enabled": true,
  "server_name": "${SERVER_DOMAIN}",        // 自签时填证书 CN（node）
  "certificate_path": "/etc/sing-box/certs/le-fullchain.pem",
  "key_path": "/etc/sing-box/certs/le-privkey.pem",
  "alpn": ["h3"]
}
```

- hy2 的 `alpn` 一般是 `h3`（QUIC）；链接里对应 `alpn=h3`（多个值用逗号）。
- 证书路径改了/文件换了都要 `sing-box check && systemctl restart sing-box`，**并且真启动**（证书文件读不到是启动期错误）。
- **客户端固定证书指纹（补上 `insecure` 的短板）**：`openssl x509 -in /etc/sing-box/certs/le-fullchain.pem -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64` 得到公钥指纹；客户端用 `certificate_public_key_sha256`（链接里 `pinSHA256=`）锁定。换证书 / 轮换密钥后指纹会变 —— 属于「要重发链接」的一部分。
- **与 REALITY 共用 443 的取舍**：TCP 443（REALITY 借站证书）和 UDP 443（hy2 自有证书）会让同一 IP 在两个传输层呈现两套身份。要同时探测 TCP+UDP 才能发现，多数场景可接受；要彻底干净就错开 UDP 端口。
- **端口跳跃（抗 QoS）**：服务端在防火墙上把一段 UDP 端口**重定向**到 hy2 实际监听端口（一条 nft/iptables 规则），客户端 `server_ports: ["20000:50000"]`（sing-box 1.11+）。单机自用可不上；上了记得防火墙放行整段 UDP。

## 5. 证书常见坑

- **certbot 的 `--dry-run` 不执行 deploy hook**（除非新版本显式授权），别以为跑过 dry-run 就等于同步逻辑验证过；验证 hook 可以直接手工跑一次脚本。
- **证书到期前的提醒**：`certbot certificates` 看剩余天数；系统 cron/timer 自带的续期任务确认是 enable 状态（`systemctl list-timers | grep certbot`）。
- **多域名与 SAN**：一条证书带多个域名会影响分享/客户端 SNI 选择；单机单域名最简单。
- **不要把私钥放本机文档**：证书私钥属于「不出服务器」的范畴（`credential-hygiene.md`）。
- **自签证书的 SAN 必须存在**：客户端有 SNI 校验，没有 SAN 的证书可能导致连接失败（用上面的 `-addext` 一条命令解决）。
