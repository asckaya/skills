# 性能调优：先搞明白在调什么

> **一句话**：拥塞控制 → sysctl → systemd → 网卡卸载，每条都有理由、验证与对称性检查。 ｜ **何时读**：节点能跑之后榨性能，或两台机器表现不一致。

目标只有一个：**别让本地内核成为长肥管道（高延迟 + 丢包链路）的瓶颈。**

顺序：拥塞控制 → sysctl → systemd 优先级 → 网卡卸载。**先建立基线再改**，否则不知道有没有用。

## 0. 基线（改之前跑一次）

```bash
sysctl net.ipv4.tcp_congestion_control net.core.default_qdisc net.ipv4.tcp_fastopen
available=$(sysctl -n net.ipv4.tcp_available_congestion_control)   # 哪些可用
curl -s https://speed.cloudflare.com/__down?bytes=100000000 -o /dev/null -w '%{speed_download}\n'   # 服务器侧速度基线
```

**在服务器上测，不在家里测**（见第 6 节）。

## 1. 拥塞控制：BBR / BBRv3

```bash
sysctl -n net.ipv4.tcp_congestion_control     # 当前值
sysctl -n net.ipv4.tcp_available_congestion_control
modinfo tcp_bbr3 2>/dev/null && echo "内核带 tcp_bbr3" || echo "无 bbr3，用默认 bbr"
```

- **没有 bbr3 就设 `bbr`**：相比默认 `cubic` 已有明显提升，不值得为 bbr3 换系统。
- **`bbr` 是主线内核自带**（4.9+），设完重启或 `sysctl -w` 即时生效。

### BBRv3 双模块抢名（仅当内核自带 `tcp_bbr3.ko`）

个别自带优化内核的发行版（CachyOS 是已知例子——不代表你也会遇到）会同时提供 `tcp_bbr.ko`（v1）与 `tcp_bbr3.ko`（v3），**两者都注册成 `"bbr"` 这个名字**，直接 `modprobe tcp_bbr3` 会 `Invalid argument`。正确姿势是「早点加载 v3 + 黑名单 v1」：

```bash
# /etc/modules-load.d/proxy-bbr3.conf
tcp_bbr3
# /etc/modprobe.d/disable-bbr1.conf
blacklist tcp_bbr
install tcp_bbr /bin/false

# 重启后确认
sysctl net.ipv4.tcp_congestion_control    # bbr3
lsmod | grep tcp_bbr                      # 只有 tcp_bbr3
```

- 若 v1 已被现有连接占用，`modprobe -r tcp_bbr` 会报 `Module tcp_bbr is in use`。**不需要 kill 连接**，上面那套配置 + 一次重启就干净了。
- 一致性检查：另一台机器「能用」不代表它装了黑名单 —— 空着的 `/etc/modprobe.d/` 就是隐患，建议补上。
- **先确认弊大于利的情况不存在**：常见 BBRv3 补丁版本间差异大，某些版本公平性/丢包恢复表现不如 v1；如果可测量地更差，就退回 `bbr`。

## 2. sysctl（每条都有理由）

```bash
# /etc/sysctl.d/99-proxy-tuning.conf
# ---- 拥塞控制 ----
net.ipv4.tcp_congestion_control = bbr3     # 或 bbr
net.core.default_qdisc = fq
# ---- QUIC / UDP 缓冲区（hysteria2 官方推荐 16MB）----
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216
# ---- TCP 缓冲区 ----
net.ipv4.tcp_rmem = 4096 131072 16777216
net.ipv4.tcp_wmem = 4096 65536 16777216
# ---- 链路 ICMP 被过滤，PMTUD 拿不到反馈 → 主动探测 ----
net.ipv4.tcp_mtu_probing = 1
# ---- 长连接（隧道）别因空闲被打回慢启动 ----
net.ipv4.tcp_slow_start_after_idle = 0
# ---- TCP Fast Open（入站配置里也开了 tcp_fast_open，两边配合省 RTT）----
net.ipv4.tcp_fastopen = 3
# ---- 队列 / backlog ----
net.core.netdev_max_backlog = 16384
net.core.somaxconn = 8192
net.ipv4.tcp_max_syn_backlog = 8192
# ---- 出站端口范围（REALITY 每次握手都要向外拨号）----
net.ipv4.ip_local_port_range = 10240 65535
# ---- keepalive 调紧，及时清死连接 ----
net.ipv4.tcp_keepalive_time = 600
net.ipv4.tcp_keepalive_intvl = 30
net.ipv4.tcp_keepalive_probes = 5
```

```bash
sysctl --system        # 应用并检查语法
```

| 关键项 | 为什么要动它 |
|---|---|
| UDP 缓冲 16MB | QUIC 的接收窗口和内核 UDP 缓冲区直接挂钩；默认 ~208KB 会把带宽卡死在几十 Mbps |
| `tcp_mtu_probing = 1` | 这类链路 ICMP 常被过滤，PMTUD 没反馈就退化到最小 MTU，主动探测能恢复 |
| `slow_start_after_idle = 0` | 隧道是长连接，空闲一会儿被打回慢启动 = 体验断崖式下跌 |
| `ip_local_port_range` 起点抬高 | REALITY 每次握手都要出站拨号到伪装目标，端口不够容易 TIME_WAIT 耗尽 |
| `tcp_fastopen = 3` | 与服务端 `tcp_fast_open: true` 配合，省 RTT；注意中间设备可能不支持（不影响连通） |

### 关掉 MPTCP（默认动作）

```bash
printf 'net.mptcp.enabled = 0\n' > /etc/sysctl.d/99-mptcp.conf
sysctl --system && sysctl -n net.mptcp.enabled     # 应为 0
```

- **为什么**：Go 从 1.24 起默认「在 listener 上启用 MPTCP」（`GODEBUG` 的 `multipathtcp` 默认变 `2`；1.21–1.23 是默认关）。用 Go 写的代理服务端（sing-box、Xray…）的监听端口因此会尝试建 MPTCP socket，把内核 MPTCP 代码路径暴露在公网。Xray 在 v26.10.31 专门提交「DefaultListener: Disable MPTCP by default」（PR #7291）并保留手动开启选项；2026-10 的内核 TCP 漏洞讨论（CVE-2026-114938 等）是否与之强相关**未经证实**，但关掉它的代价是零。
- **怎么确认当前状态**：`sysctl net.mptcp.enabled`；`lsmod | grep mptcp`、`cat /proc/net/mptcp` 看内核侧；深挖要 `modprobe mptcp_diag` 后 `ss -Mltn`（没有 diag 模块时 `ss -M` 看不到内容）。`/proc/net/mptcp` 不存在 = 内核没加载 MPTCP，这条 sysctl 只是提前防守。
- **副作用**：明确用 MPTCP 做多路径聚合的机器不要关；TUN 类客户端注意 sing-box 1.13 起 `auto_redirect` 已默认拒绝 MPTCP 连接（`exclude_mptcp` 可放行）。
- **conntrack 别照抄**：`nf_conntrack_max`（别人的 65536/131072）只在机器做 NAT / 转发时才有连接表可调；`lsmod | grep nf_conntrack` 为空（纯出站代理常见）就跳过。

### IPv6 转发场景的高频坑

开了转发（`net.ipv6.conf.all.forwarding=1`）之后，内核会**忽略 RA**（`accept_ra` 被强制为 0/1），v6 默认路由过期不续 → v6 会莫名其妙地断。

```bash
sysctl net.ipv6.conf.all.forwarding net.ipv6.conf.<网卡>.accept_ra
# 需要 RA 的网卡显式设 2（接受 RA 且转发）
printf 'net.ipv6.conf.<网卡>.accept_ra = 2\n' > /etc/sysctl.d/99-v6-ra.conf
```

**很多云的内网管理栈会替你把 forwarding 打开**，所以这个坑常见。表现：IPv6 一开始正常，一段时间后（路由过期）静默断掉。

## 3. systemd 优先级（低配机抖动）

```bash
mkdir -p /etc/systemd/system/sing-box.service.d
cat > /etc/systemd/system/sing-box.service.d/tuning.conf <<'EOF'
[Service]
Nice=-5                 # 低配机提高进程优先级，减少高负载下的延迟抖动
LimitNOFILE=1048576     # QUIC/UDP 高并发要更多句柄
OOMScoreAdjust=-500     # 避免被 OOM killer 盯上
EOF
systemctl daemon-reload && systemctl restart sing-box
systemctl show sing-box -p Nice -p LimitNOFILE    # 验证
```

**坑**：`*.service.d/` 目录不存在时写文件会静默失败。一条命令写完不检查返回码，就会以为设好了，结果 `Nice=0` 一直没生效。先 `mkdir -p`，再 `systemctl show` 验证。

## 4. 网卡卸载（能开的开，开不了的要认）

```bash
ethtool -k <网卡> | grep -E "udp-(gro|segmentation)"
ethtool -K <网卡> rx-udp-gro-forwarding on     # 能开尽量开
```

- 低端虚拟网卡的 `tx-udp-segmentation` 常常是 `off [fixed]` —— 改不了。有实际后果：社区实测 GSO/GRO 能让 UDP 吞吐成倍提升，而 tx 侧享受不到，这也是「WARP 出口统一用 TCP」的另一个理由（`warp-egress.md`）。
- 网卡名用 `ip -br link` 查；虚拟化环境中可能是 `ens3` / `eth0` / `enp1s0` 之类。
- 卸载相关性只对 UDP/QUIC 明显；TCP 路径内核处理已经足够。

## 5. 内核无关但收益明显的三件事

1. **`tcp_fast_open`（服务端配置）**：入站里 `"tcp_fast_open": true`。
2. **`multiplex`（客户端侧）**：sing-box 客户端的 `multiplex` 减少握手开销，但服务端要支持；不是所有协议都适合（REALITY 下一般不需要）。
3. **TCP keepalive 与服务端一致**：客户端 `tcp_keep_alive_interval`，避免中间设备静默掐断长连接（表现：像「随机断流」）。

## 6. 「本地测速」为什么全是噪音

- 家庭网络到远端 ICMP 可能 100% 丢包（被限制），或 0% 丢包但 TCP 握手有秒级尖峰；测出来的延迟和吞吐波动大到无法比较。
- 本机直连测速站常常只有个位数 Mbps —— **那才是真瓶颈**，不是节点问题。
- 结论：要评节点就在**服务器上**测（速度基线）；要验证「通不通」就用**回环自测**：

```bash
# 在服务器本机起一个客户端配置走 socks 出去，看出口 IP 对不对
curl -x socks5h://127.0.0.1:<本地端口> https://api.ipify.org; echo
```

这招比翻日志可靠得多，也是验证 WARP 出口是否生效的标准动作。

## 7. 调优验收清单

```bash
sysctl net.ipv4.tcp_congestion_control net.core.default_qdisc net.ipv4.tcp_fastopen
lsmod | grep tcp_bbr
sysctl net.core.rmem_max net.ipv4.tcp_mtu_probing
sysctl net.mptcp.enabled       # 应为 0（除非刻意用 MPTCP）
systemctl show sing-box -p Nice -p LimitNOFILE -p LimitNOFILESoft
ethtool -k <网卡> | grep -E "udp-(gro|segmentation)"
ss -s                     # 连接/内存总览
```

对称性检查：**多台机器用同一套 tuning**（否则「这台快那台慢」会被误判成线路问题）。比对时把「有人刻意设过」和「内核/发行版默认」区分开 —— 看到 A 机 `tcp_tw_reuse=2`、B 机 `=1` 这类差异，先溯源：`grep -rn <参数名> /etc/sysctl.d/ /usr/lib/sysctl.d/ /usr/local/lib/sysctl.d/`；多数是发行版默认（有的发行版默认配 zram，`vm.swappiness` 就会比常见的 10 高很多，属有意设计，别照抄别人的 10），不是刻意设计，但要知道它从哪来。
