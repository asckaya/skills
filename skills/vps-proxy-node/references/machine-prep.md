# 机器与系统：开工前、重装前、踩坑前

> **一句话**：虚拟化识别、1:1 NAT 判断、重装前抄下「面板里看不到」的参数。 ｜ **何时读**：拿到新机器、准备重装、或怀疑云商网络限制。

## 1. 机器体检（第一条命令就做）

```bash
# 虚拟化类型：KVM / vmware / xen 是真虚拟机；openvz / lxc 是容器
systemd-detect-virt
# CPU 指令集：决定能不能开 -v3 优化仓库
grep -m1 -o avx2 /proc/cpuinfo
# 内存 / 磁盘：QUIC 系协议吃内存，小盘注意日志
free -h; df -h /
# 网络身份：是否 1:1 NAT
ip -4 addr; ip route
curl -4 -s https://api.ipify.org; echo
```

- **`openvz` / `lxc` 直接劝退**：共享宿主内核，换不了内核、装不了模块，BBRv3 与网卡调优全做不了。买之前问清楚，比买回来折腾三天便宜。
- **没有 AVX2** 只能走发行版默认 x86-64 包，别硬开优化仓库（后果是随机 illegal instruction）。
- 位置与线路比配置重要：回程线路、晚高峰丢包率是体验上限，调优是在上限之下修地板。

## 2. 重装 / 迁移前必须抄下的参数（面板里看不到）

| 抄什么 | 命令 | 为什么关键 |
|---|---|---|
| IPv4 / 网关 / 网卡名 | `ip -4 addr; ip route` | 重装后静态配网 |
| IPv6 / v6 网关 | `ip -6 addr; ip -6 route` | v6 网关通常是 `fe80::` 链路本地，重装后推不出来 |
| 网卡 MAC | `cat /sys/class/net/<网卡>/address` | 网络配置常按 MAC 匹配 |
| 网关 MAC | `ip neigh`（或 `arp -n`） | 见下面的 EUI-64 推导 |
| DNS | `cat /etc/resolv.conf` | 有些云的内网 DNS 只有原系统里配着 |

一条命令全抄：`scripts/capture-machine-params.sh`（按上面的顺序输出，直接粘贴保存）。

**EUI-64 推导技巧**：IPv6 链路本地网关常常是从 IPv4 网关的 MAC 推出来的（`fe80::` + MAC 第 1 字节翻转 bit1 + 插入 `ff:fe`）。所以记下 v4 网关的 MAC，等于把 v6 网关也记下了。
例：MAC `52:54:00:ab:cd:ef` → `fe80::5054:ff:feab:cdef`（第 1 字节 bit1 翻转 → 去每段前导零）。

## 3. 1:1 NAT 机器：生成链接前必判

很多云默认「1:1 NAT」：网卡上只有内网地址，公网 IP 在网关上映射。

```bash
ip -4 addr | grep inet          # 只有 10.x / 172.16-31.x / 192.168.x
curl -4 -s https://api.ipify.org  # 返回公网 IP → 1:1 NAT
```

**后果**：按「默认路由源地址」取本机 IP，拿到的是内网地址，生成出来的分享链接全是废的（客户端连不上）。

**正确姿势**（所有自动出链接的脚本都要处理）：

```bash
host=$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')
case "$host" in
  10.*|192.168.*|127.*|169.254.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*) 
    host=$(curl -4 -s --max-time 6 https://api.ipify.org || true) ;;
esac
```

`scripts/singbox-share.sh` 已内置这段逻辑。

**同源问题：内网元数据 DNS（`169.254.169.254` 一类）**。它是云环境才有的解析器，关掉/改它之前先想清楚会不会把自己的 DNS 弄断（判据：`resolvectl status` / `systemd-resolved` 的上游是不是指向它）。

## 4. 盲装系统（没有 VNC / 串口时）

用社区重装脚本（如 `bin456789/reinstall`）在现有系统里直接换。经验教训：

- 脚本会往引导里塞一个 `menuentry` 并让下次启动进入它；BIOS+GRUB 和 EFI 都可以。**重装完要去把残留的引导条目清掉**（`efibootmgr` / `grub` 检查一遍），否则以后每次启动都可能跑到它上面。
- 脚本会开一个**随机路径的进度页面**（`http://<IP>/<随机串>`），别指望固定路径。
- `--ssh-key` 与 `--password` 不能同时给（会直接报错）。
- 重装后 **host key 变了**：第一反应是 `ssh-keygen -R <IP>`，否则客户端一直拒连，很容易误判成「机器没起来」。
- 进度页可能一时刷不出：用 `curl --retry 45 --retry-delay 8 --retry-all-errors` 轮询，别干等。
- **盲装会重分区，数据全没**。确认面板里至少有「重装 / VNC」这条退路再动手。

## 5. 发行版与内核选择

- 主流两条路：Debian/Ubuntu 系（稳、包旧）与 Arch 系（包新、可选带优化内核）。都能跑 sing-box；按团队熟悉度和「机器是否长期无人值守」选。
- **只跑容器 / 极少维护的机器**：选 LTS 类发行版 + 官方源；追新内核的收益（BBRv3、新文件系统）对代理节点有限。
- **想要 BBRv3**：只有某些发行版内核自带 `tcp_bbr3.ko`（如 CachyOS）。先确认：

```bash
modinfo tcp_bbr3 >/dev/null 2>&1 && echo "有 tcp_bbr3" || echo "没有，用发行版默认 BBR"
```

  没有就用默认 BBR —— 相比 cubic 已有明显提升，不值得为 BBRv3 换系统。有的话，注意双模块抢名问题（见 `tuning.md`）。
- **AVX2 与优化仓库**：有 AVX2 可以开 `-v3` 优化仓库（编译/解压/加密类操作更快）；没有就只能默认包。这一条要在买机器之前想清楚，因为指令集是买定离手的。
- 无论哪种发行版，先确认包管理器里有：`sing-box jq qrencode xxd`（Arch 是 `pacman -S`，Debian 系是 `apt install`，`qrencode`/`xxd` 可能来自 `qrencode`/`vim-common`）。

## 6. 新机器最小交付清单

1. `scripts/capture-machine-params.sh` 的输出收进本机真值目录（示例 `~/vps-secrets/`），不进可分享文档。
2. SSH 密钥登录 + 禁密码（`ssh-hardening.md`），另开窗口验证。
3. 系统更新 + 时区（`timedatectl set-timezone Asia/Shanghai` 之类，影响日志与证书时间无关但影响排障）。
4. 最小 sing-box 入站跑通（`reality.md`）。
5. 调优（`tuning.md`）—— 至少把拥塞控制与 QUIC 缓冲做了。
6. 出链接（`clients-and-sharing.md`），自己先导入验证一次。
