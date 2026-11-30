# 从零到一（单机 · 无域名 · 30 分钟路径）

> **一句话**：单机 · 无域名，30 分钟从裸机到可用节点。 ｜ **何时读**：想快速跑通第一台机器，不想通读全部参考。

前提：一台能 ssh 的 Linux VPS（任何云商都可），没有域名。

## T+0 体检（2 分钟）

```bash
systemd-detect-virt                    # openvz / lxc → 换机器或接受不能调内核
grep -m1 -o avx2 /proc/cpuinfo         # 有则以后可开 -v3 优化仓库
ip -4 addr | grep inet; ip route       # 是否 1:1 NAT（只看到内网地址）
```

## T+2 抄参数（1 分钟）

```bash
scripts/capture-machine-params.sh | tee /dev/tty > /tmp/machine-params.txt
# 把输出收进本机真值目录（示例 ~/vps-secrets/）或密码管理器（重装/迁移的唯一依据）
```

至少要有：公网 IP、网卡名、网关、网关 MAC、IPv6 地址、v6 网关、DNS。
如果网关/网关 MAC 输出是 `-`：用你发行版的包管理器补装 `iproute2`（`ip` 命令的来源；很旧的机器可能还需要 `net-tools`）。

## T+3 SSH 加固（3 分钟）

见 `ssh-hardening.md`。**做完另开一个窗口验证 key 能登、密码被拒，再关当前窗口。**

## T+6 装 sing-box（5 分钟）

```bash
# 装齐四件：sing-box jq qrencode xxd（用你发行版的包管理器）
# 例：Arch 系 pacman -S sing-box jq qrencode vim-common
#     Debian/Ubuntu 按官方文档加源后 apt install sing-box jq qrencode xxd
# 仓库里没有 sing-box → 用官方安装脚本

systemctl enable --now sing-box   # 先确认服务能起（用自带默认配置或空配置）
sing-box version
```

## T+11 生成凭据 + 写最小配置（5 分钟）

```bash
sing-box generate uuid                # → VLESS_UUID
sing-box generate reality-keypair     # → PrivateKey / PublicKey
# 挑 SNI（reality.md 第 3 节），从服务器测一下目标可达：
curl -sI https://<候选SNI> | head -1
```

把 `examples/server-minimal-vless-reality.json` 复制到 `/etc/sing-box/config.json`，填 3 个值（UUID / SNI / 私钥），short_id 自己编 8~16 位十六进制。

```bash
sing-box check -c /etc/sing-box/config.json && systemctl restart sing-box
ss -lntup | grep 443        # 看到监听
journalctl -u sing-box -n 10 --no-pager
```

## T+16 调优（3 分钟）

最小版（其余见 `tuning.md`）：

```bash
cat > /etc/sysctl.d/99-proxy-tuning.conf <<'EOF'
net.ipv4.tcp_congestion_control = bbr
net.core.default_qdisc = fq
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216
net.ipv4.tcp_mtu_probing = 1
net.ipv4.tcp_slow_start_after_idle = 0
EOF
sysctl --system
```

（内核自带 `tcp_bbr3` 且愿意折腾的，按 `tuning.md` 第 1 节处理双模块抢名。）

## T+19 出链接（2 分钟）

```bash
scripts/singbox-share.sh -c /etc/sing-box/config.json -o /root/singbox-share -n A
cat /root/singbox-share/links.txt
```

## T+21 导入验证（5 分钟）

1. 链接导入客户端；
2. `curl -x socks5h://127.0.0.1:<本地端口> https://api.ipify.org` → 返回服务器 IP；
3. 浏览器打开一个普通网站，确认能上。

## T+26 收尾（4 分钟）

- 写本机真值目录（示例 `~/vps-secrets/`，真值），可分享的文档里全用占位符；
- 备份 `config.json`：`cp /etc/sing-box/config.json /root/config.json.bak-$(date +%s)`（用完删）；
- 记下：sing-box 版本、内核版本、SNI、UUID、私钥位置；
- 分享文档前跑 `scripts/leak-scan.sh`。

## 之后想加什么

| 想做的事 | 去哪一节 |
|---|---|
| 弱网更稳（加 hy2） | `certificates.md`（证书三情况）+ `singbox-server.md` 第 3 节 |
| 换出口气质（WARP） | `warp-egress.md` |
| 上游线路慢 | 先 `troubleshooting.md` 分段，不是先调优 |
| 再买一台 | 同一套重来；**UUID/密钥/short_id 不要复用**，SNI 同地区可以相同 |
