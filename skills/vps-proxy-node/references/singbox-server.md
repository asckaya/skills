# sing-box 服务端：安装、最小配置、改配置纪律

> **一句话**：安装、最小配置、改配置的标准动作与「静默坏掉」的典型案例。 ｜ **何时读**：装 sing-box、增删入站、改任何服务端配置前后。

## 1. 安装

用**你发行版**的包管理器装齐四件：`sing-box jq qrencode xxd`（`xxd` 的包名各发行版不一，常被并进 `vim-common` 之类的包里；仓库里没有 sing-box 就用官方安装脚本）。任何发行版都一样，只是包名略有差异。

```bash
sing-box version
systemctl status sing-box --no-pager
```

## 2. 最小可用配置（无域名、单入站）

就是「不需要任何域名和证书」的最小形态，填三个值就能跑（完整文件见 `../examples/server-minimal-vless-reality.json`）：

```json
{
  "log": { "level": "info", "timestamp": true },
  "inbounds": [{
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
        "private_key": "<sing-box generate reality-keypair 产出的 PrivateKey>",
        "short_id": ["${REALITY_SHORT_ID}"]
      }
    }
  }],
  "outbounds": [{ "type": "direct", "tag": "direct" }]
}
```

```bash
sing-box generate uuid                # → ${VLESS_UUID}
sing-box generate reality-keypair     # → 私钥进配置；公钥用 scripts/reality-pub.sh 现算
sing-box check -c /etc/sing-box/config.json
systemctl enable --now sing-box
ss -lntup | grep 443
```

### 顺手加固 route（第一次配置就做）

最小配置能跑通，但默认 `final: direct` 意味着**任何能通过握手的客户端都能借你的机器出去** —— 包括你家内网地址和对端 25 端口。在 `route` 里加几条规则，成本极低：

```jsonc
"route": {
  "rules": [
    { "action": "sniff" },                                  // 先嗅探，后面的 protocol 规则依赖它
    { "ip_is_private": true, "action": "reject" },          // 不许借你机器进私网/内网
    { "protocol": "bittorrent", "action": "reject" },       // BT 特征流量：保护商家带宽与信誉
    { "port": [25], "action": "reject" },                   // 出站 SMTP：防被当垃圾邮件跳板
    { "inbound": ["vless-warp-8443"], "outbound": "warp" }  // 你自己的出站规则照旧
  ],
  "final": "direct"
}
```

- 这是 sing-box 1.11+ 的 **rule actions 语法**（老写法把 `sniff` 写在 inbound 里，1.13 已移除）。
- `sniff` 不终止匹配，`reject` / `route` 才终止；规则按从前到后匹配。
- 先上这几条，对现有直连 / WARP 功能零影响；更完整的分流（防回国 `geoip:cn`、rule_set、DNS）按需再加，见官方 route 文档。

## 3. 叠加第二、第三个入站

顺序：443 REALITY 通了 → 加 hy2（`certificates.md`）→ 加 WARP 出口（`warp-egress.md`）。

加 WARP 只动三个地方：

1. `endpoints` 里加 wireguard 端点（`wgcf` 生成身份，不用装官方客户端）；
2. `route.rules` 把那个入站指向 warp；
3. `final` 保持 `direct`（其余流量不受影响）。

```json
"route": {
  "rules": [{ "inbound": ["vless-warp-in"], "outbound": "warp" }],
  "final": "direct"
}
```

**一次只加一个变量**：新入站先用官方客户端 / 旧链接验证老入站没坏，再继续。

## 4. 改配置的标准动作（肌肉记忆）

```bash
# 1) 备份
cp /etc/sing-box/config.json /root/config.json.bak-$(date +%s)
# 2) 改：优先 jq 或改本地副本再传，别手改大文件
jq '...' /etc/sing-box/config.json > /tmp/c.json && mv /tmp/c.json /etc/sing-box/config.json
# 3) 校验 + 真启动（check 不算数，见下）
sing-box check -c /etc/sing-box/config.json && systemctl restart sing-box
# 4) 看日志 + 清理备份
journalctl -u sing-box -n 20 --no-pager
rm -f /root/config.json.bak-*      # 用完就删，攒一堆会被误伤
```

改前先 dump 实际 tag：

```bash
jq -r '.inbounds[] | "\(.tag)\t\(.listen_port)"' /etc/sing-box/config.json
```

## 5. 「静默坏掉」的典型案例

- **`check` 通过 ≠ 能启动**。`sing-box check` 不校验 endpoint 私钥：空私钥、截断的私钥都能过，启动时才炸：
  `FATAL initialize endpoint[0]: decode private key: illegal base64 data at input byte 40`
  改完 endpoint 类的东西（WARP / 证书路径 / 私钥），**必须真 `restart` 一次**。
- **base64 的 padding 会被随手吃掉**：从 `PrivateKey = xxx=` 里取值时，`cut -d= -f2` 会把末尾的 `=` 当分隔符丢掉（44 字符变 43）。用：
  `awk -F' = ' '/^PrivateKey/{print $2}' wgcf-profile.conf`
- **假设 tag 名 → 删错对象 → 端口冲突 → 服务反复重启**。症状：`activating ↔ active` 循环 + `address already in use`。先 dump tag 再改。
- **`*.service.d/` 目录不存在时写 override 会静默失败**（`tuning.md`）。
- **`interpret` 报错的方向**：报 `initialize inbound[0]` 是入站配置问题，`initialize endpoint[0]` 是 WARP/证书类，`start route` 是路由规则 —— 看前缀定位。

## 6. 日志与观测

```bash
journalctl -u sing-box -f                 # 实时
journalctl -u sing-box --since '10 min ago' -p warning
jq -r '.log' /etc/sing-box/config.json    # level / timestamp
```

- 排查连接问题时常要看「哪个入站、哪个用户、去哪个目标」；日志级别 `info` 够用，`debug` 会很吵。
- **日志不要粘到公开处**：里面可能有客户端 IP、访问域名。分享日志前按 `credential-hygiene.md` 检查。

## 7. 升级与回滚

```bash
# 升级前
cp -a /etc/sing-box /etc/sing-box.bak-$(date +%s)   # 配置+证书
<发行版升级命令>   # 例：apt upgrade / pacman -Syu / dnf upgrade
sing-box check -c /etc/sing-box/config.json && systemctl restart sing-box
```

- 大版本升级可能改配置字段名/结构：升级前 `sing-box check` 一次、升级后再 check 一次，出问题按 `[inbound]/[outbound]` 前缀定位报错行。
- 保留最近一次可用的配置和二进制版本号（`sing-box version` 记在本地笔记里），回滚才有依据。
- **不要用 `latest` 脚本无人值守自动升级**：代理节点最重要的是长期稳定，不是最新版。
