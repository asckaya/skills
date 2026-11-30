# 排障：按链路分段，不瞎改配置

> **一句话**：沿「客户端→本地→线路→服务端→出口→目标」分段定位，先复验再动配置。 ｜ **何时读**：连不上、时断时续、表现突然变差。

一次连接要经过：

```
客户端 → 本地网络 → 运营商线路 → 服务器入站(443) → [可选出口 WARP] → 目标站
```

**先确定断在哪一段**，再看那一段的资料。一上来就改配置是最慢的路。

## 1. 分段定位表

| 症状 | 最可能断在哪 | 先怎么确诊 |
|---|---|---|
| 连 ssh 都上不去 | 机器本身 | 面板看状态；`ping` + `nc -vz <IP> 22` |
| ssh 通，客户端完全连不上 | sing-box 没跑 / 没监听 | `systemctl status sing-box`；`ss -lntup` |
| 443 通、8443 不通 | WARP 出口 | 见 `warp-egress.md` 第 5 节 |
| 能连但慢、抖动大 | 线路 | 从服务器侧 `mtr`；见 `tuning.md` |
| 只有某些网站打不开 | DNS / 分流 | 看客户端日志的规则命中，**别先改服务端** |
| 一段时间后就断 | 内核路由过期 / keepalive | IPv6 `accept_ra`、`tcp_keepalive`（`tuning.md`） |
| 突然全部失败，之前正常 | 凭据 / SNI 目标 / WARP 身份 | 见下「三类批量失效」 |

## 2. 三类「批量失效」的快速判据

1. **所有客户端同时失效** → 服务端问题：`systemctl status sing-box`、`journalctl -u sing-box -n 50`、`ss -lntup | grep 443`。
2. **服务端正常但全部连不上** → REALITY 的 SNI 目标失联（从服务器 `curl -sI https://<SNI>`）或链路层被封。
3. **只有走某个入站的失效** → 那条路径专有问题（如 WARP 身份被拉黑）。

## 3. 容易骗人的假象

- **本地环境会给假结论**（TUN 模式、公司 VPN、DNS 劫持）。判断「某个 IP 能不能连」要在**公网侧**验证：

```bash
# 从另一台机器（不是你本地）测
openssl s_client -connect <IP>:443 -servername <SNI> </dev/null | head -5
nc -vz <IP> 443
```

- **批量自测全失败，先怀疑测试脚本自己**：测试脚本自身的 bug（如传参错误）会算出空公钥，让「所有链接验证失败」—— 链接本身往往完全没问题。
- **客户端字段名要看文档**：查连接列表时字段是 `.metadata.destinationIP`，写成 `.destination` 会静默返回空行，让人误判「没捕获到任何连接」。
- **host key 冲突伪装成「机器没起来」**：重装后 `ssh-keygen -R <IP>`。
- **时间不同步**：证书校验、TLS 握手对时间敏感（偏差大时 REALITY 也可能异常）。`timedatectl` 看一眼。

## 4. 服务端侧常用检查

```bash
systemctl status sing-box --no-pager -l
journalctl -u sing-box -n 50 --no-pager
ss -lntup | grep -E '443|8443'
sing-box check -c /etc/sing-box/config.json          # 语法
jq -r '.inbounds[] | "\(.tag)\t\(.listen_port)"' /etc/sing-box/config.json   # 实际 tag/端口
ip -br addr; ip route; ip -6 route                    # 地址与路由（v6 默认路由是否还在）
```

## 5. 客户端侧常用检查

- 导入链接后用**客户端自带的连接日志 / 连接列表**看：是否握手、是否命中规则、访问目标是什么。
- 端到端出口验证：

```bash
curl -x socks5h://127.0.0.1:<本地端口> https://api.ipify.org; echo    # 出口 IP
curl -x socks5h://127.0.0.1:<本地端口> -sI https://www.google.com | head -1   # 能否出网
```

- **对照实验**：同一条链接换一个客户端；同一客户端换一条已知可用的链接。这比读日志快。

## 6. 两条可以写进肌肉记忆的纪律

1. **改前 dump、改后真启动**：`jq -r '.inbounds[].tag'` → 改 → `check` → `restart` → 看日志。
2. **备份文件用完就删**：堆多了容易被批量清理误伤。`rm -f /root/config.json.bak-*`。

## 7. 升级/变更后的回归验证（5 行）

```bash
systemctl is-active sing-box
ss -lntup | grep -E '443|8443'
journalctl -u sing-box --since '5 min ago' -p warning
curl -x socks5h://127.0.0.1:<本地端口> https://api.ipify.org; echo   # 客户端侧
sysctl -n net.ipv4.tcp_congestion_control
```

## 8. 免责与边界

- 只排查你自己的机器与客户端的配置问题；不协助绕过他人网络的正常管理策略。
- 日志、截图、链接都可能含凭据与访问记录 —— 分享前走 `credential-hygiene.md` 的自检。
