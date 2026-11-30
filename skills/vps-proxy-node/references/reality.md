# REALITY 细节：密钥、SNI、常见坑

> **一句话**：密钥与 short_id 管理、SNI 挑选（含归属标准与换 SNI 流程）、链接字段映射与常见坑。 ｜ **何时读**：第一次配 REALITY、挑或更换 SNI、客户端连不上要排查字段。

## 1. 一句话原理

REALITY 让你的节点**借用真实网站的 TLS 握手**：探测者直接访问你的端口时，看到的是那次真实握手（甚至真的代理到目标站），只有携带正确凭据的客户端才会进入代理。因此：不需要域名、不需要证书，对主动探测免疫。

代价：**你依赖那个目标站活着、且从你的服务器可达**。

## 2. 密钥对与 short_id

```bash
sing-box generate uuid                # → UUID（写进 users[0].uuid）
sing-box generate reality-keypair     # → PrivateKey / PublicKey
```

- `private_key` 只写服务端配置，**不出服务器**；公钥从私钥现算，别手工抄、别两处维护：

```bash
scripts/reality-pub.sh <PrivateKey>      # → 43 字符 base64url 公钥
```

- 多入站（如 443 与 8443）可以用同一个 UUID，也可以各自生成；**换私钥 = 公钥变 = 所有链接作废重发**。
- `short_id` 是不超过 16 位的十六进制串（最多 8 字节），可配多个并存；客户端 `sid` 必须与服务端之一匹配。

## 3. SNI（server_name）怎么挑

标准：**TLS 1.3 + 证书链可信 + 支持 H2 + 从这台机器访问延迟低 + 跟你无关 + 长期稳定**。

再加两条同样硬性的**归属标准**（这才是被统计识别的真正来源）：

- **不选大厂 CDN / 热门公共域名**（`cloudflare.com`、`www.apple.com`、`www.microsoft.com`、`www.amazon.com`、`www.icloud.com` 之类）：它们解析到 CDN 的 ASN，而你的服务器 IP 不在这张网里。「SNI 说自己是 Cloudflare、连接却来自某个小 ASN」既容易被统计，又是最多人用的选择，最扎眼。
- **解析 IP 与本机同城/同地区、网络类型相近**最理想（真实小站点、本地 ISP、大学/机构域名）；至少不要「跨大洲借站」。
- **不要凭印象挑**。写个批量探测：对几十个候选域名，从服务器本机测 TLS1.3 握手、ALPN h2、证书链和延迟，按实测排序：

```bash
for d in example1.com example2.org example3.net; do
  { time timeout 5 openssl s_client -connect "$d:443" -tls1_3 -alpn h2 -servername "$d" </dev/null >/dev/null 2>&1 ; } 2>&1 | grep real | sed "s/^/$d /"
done
```

  社区里常见的「SNI 测试脚本」就是这个思路，也可以直接用现成脚本；关键是**实测**而不是抄别人的列表。
- **不同地区的机器最优候选不同**，各测各的。
- **先查归属再决定**：把候选域名的解析 IP 与本站公网 IP 各自的 ASN 和城市查出来对比（`whois` / `curl -s ipinfo.io/<IP>/json`）；命中大厂 CDN 的 ASN，或地理位置对不上，直接淘汰 —— 条件再好也不用。
- **不要拿自己的域名当 REALITY 的 SNI**：自有域名的用途是 hy2/tuic 的证书（那是真在你名下），两者不要混。
- 挑完就写进配置固定住：SNI 会被客户端缓存、被分享出去，中途更换要通知所有人重新拿链接。
- 检查目标可达性：`curl -sI https://<SNI>/` 从服务器能通，且 `handshake.server_port`（一般 443）出网没被拦。

### 换 SNI 前的安全扫描边界（只在本机 /24 内）

想找「同网段真实站点」最容易越界。安全边界：

- **只在本机 /24 内**、只对 **443** 做 TLS 握手探测；不做端口扫描 / 漏洞扫描，慢速、可停；
- **1:1 NAT 的机器（很多云，如 Oracle 的 v4）邻居 IP 根本不属于你：不要扫**，直接用「查 ASN + 城市」思路从候选清单里挑，再在本机实测；
- 合格目标的判据：TLS1.3 + h2 + 证书可信（非 CDN 边缘、非自签）+ 证书里的域名解析回**那个邻居 IP** + 延迟低。

```bash
# 单点探测（只读、无副作用；并发别超过 20）
timeout 5 openssl s_client -connect <ip>:443 -tls1_3 -alpn h2 -servername <该IP或候选域名> -brief </dev/null 2>&1 | grep -E 'Protocol|ALPN|subject='
```

### 换 SNI 的标准动作与复验

1. 备份：`cp /etc/sing-box/config.json /root/config.json.bak-$(date +%s)`
2. 改**两处**（必须一致）：`tls.server_name` 与 `reality.handshake.server`。
3. 校验并真启动：`sing-box check -c /etc/sing-box/config.json && systemctl restart sing-box`。
4. 验证借站是否生效：`echo | openssl s_client -connect 127.0.0.1:443 -servername <新SNI> -tls1_3 2>/dev/null | openssl x509 -noout -subject -issuer` 应返回**目标站的证书**（不是服务器自己的证书）。失败就回滚备份再重启。
5. 重发全部链接（`sni=` 内嵌在链接里，客户端不重导不会变）。
6. **定期复验**：借来的目标可能是临时域名（如 Vultr 的 `*.tempurl.host`），会在某天消失。每季度从服务器 `curl -sI https://<SNI>/` 复验一次，不通就尽快换。

## 4. 服务端配置要点

```jsonc
{
  "type": "vless",
  "tag": "vless-reality-in",
  "listen": "::",
  "listen_port": 443,
  "tcp_fast_open": true,
  "users": [{ "name": "${ADMIN_USER}", "uuid": "${VLESS_UUID}", "flow": "xtls-rprx-vision" }],
  "tls": {
    "enabled": true,
    "server_name": "${REALITY_SNI}",
    "reality": {
      "enabled": true,
      "handshake": { "server": "${REALITY_SNI}", "server_port": 443 },
      "private_key": "<PrivateKey>",
      "short_id": ["${REALITY_SHORT_ID}"]
    }
  }
}
```

- `listen: "::"` 双栈（默认含 v4-mapped），单机建议。
- `flow` 服务端与客户端都要写 `xtls-rprx-vision`，链接里体现为 `flow=xtls-rprx-vision`。
- 完整的可用 JSON 见 `../examples/server-minimal-vless-reality.json`。

## 5. 客户端字段映射（链接 / 配置）

| 链接参数 | 配置字段 | 来源 |
|---|---|---|
| `pbk` | `tls.reality.public_key` | `scripts/reality-pub.sh <私钥>` |
| `sid` | `tls.reality.short_id` | 服务端 short_id 之一 |
| `sni` | `tls.server_name` | 服务端 server_name |
| `fp` | `tls.utls.fingerprint` | `chrome`（或 safari / ios / android / edge / firefox / random） |
| `flow` | `flow` | `xtls-rprx-vision` |
| `type` / `headerType` | — | 通常 `tcp` / `none` |

IPv6 主机名在链接里必须用 `[]` 包裹：`vless://<uuid>@[2001:db8::1]:443?...`。

## 6. 常见坑

- **改私钥 / short_id / SNI 后忘了重发链接**：链接里内嵌这些值，客户端不重新导入就一直失败。
- **`sing-box check` 不校验私钥**：空私钥、截断的私钥都能过，启动时才报 `decode private key: illegal base64 data...`。改完必须真 `restart`。
- **从 `key = value` 里取私钥用 `cut -d=` 会吃掉 base64 末尾的 `=`**，改成 `awk -F' = ' '/^PrivateKey/{print $2}'`。
- **SNI 目标被墙 / 挂掉**：所有连接一起挂。排障第一反应是「从服务器 curl 一下 SNI 还通不通」。
- **把 REALITY 参数当机密乱传**：公钥、short_id 属于「客户端凭据」，可以给使用者，但仍按凭据管理（泄漏后轮换方式见 `credential-hygiene.md`）。
- **多机共用同一条链接**：每台机器独立 UUID/密钥/short_id，客户端当两条独立节点处理。
- **`reality-pub.sh` 没装到机器上时会走脚本内联兜底**：内联实现一旦缺 `xxd -r -p`（拿十六进制文本去 base64）就会生成 `pbk=base64(hex(公钥))` 的**错误链接**，而且不报错。两个保险：把 `scripts/reality-pub.sh` 安到 `/usr/local/bin/`（分享脚本优先用它）；生成的链接里 `pbk` 必须是 **43 字符 base64url**，长了短了都是错的。
- **macOS 上算不了 REALITY 公钥**：系统自带 LibreSSL 不支持 X25519（报 `unsupported private key algorithm: TYPE=X25519`）。在服务器上算，或让 PATH 优先用 `openssl@3`。
- **`base64 -w0` 在 macOS 会被静默忽略**（输出带换行，混进字符串就是隐藏炸弹）。脚本统一用 `openssl base64 -A`。
- **REALITY 私钥不是 Ed25519 而是 X25519**：PKCS#8 头是 `302e020100300506032b656e04220420`；照抄过时教程里的 Ed25519 前缀会算出错公钥。
