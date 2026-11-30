# WARP 出口：什么时候需要，坑在哪

> **一句话**：什么时候值得开 WARP 出口、为什么走 WARP 的入站统一用 TCP。 ｜ **何时读**：出口 IP 被风控要加 WARP，或 WARP 不生效。

## 1. 需求场景

出口 IP 段被某些服务「重点关照」（AI 服务、风控严格的站点）→ 想让出口变成 Cloudflare 的「家宽气质」IP。

做法：**单独开一个入站（如 8443/tcp），出口指到 WARP，主入站不动。**

- 主入站（443 REALITY）继续走本机直出 —— 访问一般站点更快、更稳；
- 只有需要「换气质」的流量走 8443 进、WARP 出；
- 客户端按分流规则决定走哪条入站。

## 2. 为什么用 TCP 而不是 Hysteria2 承载

- WARP 底层是 WireGuard（UDP）；外面再套 Hysteria2（QUIC/UDP）= **QUIC 套 QUIC**：下层丢包/时序/pacing 会扰动上层，两套拥塞控制互相打架，反而更慢；
- QUIC 不允许分片、握手包不能小于 1200 字节，套娃后 MTU 余量极紧；
- 低端虚拟网卡常开不了 `tx-udp-segmentation`（`[fixed]`），UDP 吞吐上限更低。

结论：**走 WARP 的入站统一用 TCP（VLESS）。**

## 3. 配置三步

```bash
mkdir -p /etc/sing-box/warp && cd /etc/sing-box/warp
wgcf register && wgcf generate      # 生成 WireGuard 身份（不用装官方客户端）
awk -F' = ' '/^PrivateKey/{print $2}' wgcf-profile.conf    # 44 字符，用 awk 别用 cut
```

1. `endpoints` 里加 wireguard 端点（`private_key` 用上面的输出，地址用 wgcf-profile 里的 `Address`）；
2. `route.rules` 把 8443 的入站指向 warp；
3. `final` 保持 `direct`。

```jsonc
"endpoints": [{
  "type": "wireguard",
  "tag": "warp",
  "system": false,
  "mtu": 1340,
  "address": ["<wgcf 给的 v4/v6 地址>"],
  "private_key": "<用 awk 取出>",
  "peers": [{
    "address": "162.159.192.1",       // 端点写 IP 字面量，别写域名
    "port": 2408,
    "public_key": "bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=",
    "allowed_ips": ["0.0.0.0/0", "::/0"]
  }]
}],
"route": {
  "rules": [{ "inbound": ["vless-warp-in"], "outbound": "warp" }],
  "final": "direct"
}
```

```bash
sing-box check -c /etc/sing-box/config.json && systemctl restart sing-box   # 必须真启动
journalctl -u sing-box -n 30 --no-pager | grep -i -E 'wireguard|warp|endpoint'
```

**端点写 IP 字面量、别写域名**：少一次 DNS 依赖，启动更快也更能自愈。

## 4. MTU：必须实测

曾出现「能连、上行有日志、下行完全没有」——日志里只有 `connection upload finished`。

MTU 从 1280 往上扫（每次 +10~20），找到稳定可用的最大值；**1340 可用、1280 不行**是常见的实测结果（封装开销比想象的吃空间）。

```bash
# 粗略扫 MTU（在服务端发起，经由 WARP 出）：ping 需要 -M do 支持，或直接按连接成功率判断
for mtu in 1280 1320 1340 1380 1420; do
  echo "--- mtu=$mtu"
  # 改配置里的 mtu → restart → 看 journalctl 是否出现 upload finished 且无下行
done
```

## 5. 排障顺序（这个顺序能省一小时）

1. 日志刷 `sending handshake initiation` 且永远无应答 —— **先别怀疑端口被封**；
2. 在服务器上验证 UDP 端口可达性：对 WARP 端点测几个常见 UDP 端口（`2408`、`500`、`1701`、`4500`），**都能通** → 端口没问题；
3. 那就只剩一个解释：**这个身份被拉黑了**（同一批注册的身份有时活不久）。重新注册换一套 key：

```bash
cd /etc/sing-box/warp
wgcf register && wgcf generate
awk -F' = ' '/^PrivateKey/{print $2}' wgcf-profile.conf
# 写回 config.json 的 endpoints[0].private_key
sing-box check -c /etc/sing-box/config.json && systemctl restart sing-box   # 必须真启动
```

4. 仍不行再看：`system` 模式是否与其它 WireGuard 冲突、`allowed_ips` 是否被改坏、路由规则是否命中。

## 6. 出口 IP 的已知局限（别过度承诺）

- 出口 IP 在共享池里漂：连续重连实测 IP 会换，但 `loc`/`colo` 位置稳定（Cloudflare 有 geoexit 机制保证出口地理位置不变）。
- **重连不保证换 IP**；要固定 IP 得买付费的 Dedicated Egress IPs。
- 某些服务对 Cloudflare 出口也不友好（可能仍报地区不支持）。**WARP 不是万能药，是提高成功率的牌** —— 说清楚预期，避免用户以为「加了 WARP 就一定能过」。
- 另外：WARP 出口会让你在某些站点的风控视角里从「VPS 机房」变成「Cloudflare 网络」，两者都不是「家宽真身」。

## 7. 验证出口是否生效

```bash
# 客户端侧（推荐，端到端验证）
curl -x socks5h://127.0.0.1:<本地端口> https://api.ipify.org; echo
# 输出应为 Cloudflare 出口 IP，而不是你的服务器 IP
```

- 服务端侧只能看到「连接建立了」，出口 IP 要在客户端侧看。
- 分流要验证两条路径都对：直连入站出口 = 服务器 IP；WARP 入站出口 = Cloudflare IP。
