# SSH 加固

> **一句话**：从能登录到只剩密钥的加固顺序，以及「另开窗口验证」的纪律。 ｜ **何时读**：机器刚到手、第一次做 SSH 加固。

## 1. 目标与顺序

1. 先确认能登录（有 key、有面板 VNC 退路）；
2. 加 key、**另开一个窗口验证 key 能登**；
3. 再禁密码；
4. 最后改 sudo 与体验项。

**只做第 2 步就断开的 = 把自己锁在外面。**

## 2. 标准动作

```bash
mkdir -p /root/.ssh && chmod 700 /root/.ssh
echo 'ssh-ed25519 AAAA...' > /root/.ssh/authorized_keys && chmod 600 /root/.ssh/authorized_keys

cat > /etc/ssh/sshd_config.d/10-root-key-only.conf <<'EOF'
PermitRootLogin prohibit-password
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
EOF
```

- **文件名前缀决定优先级**：OpenSSH 的规则是「先读到的值生效」，用 `10-` 排在默认配置（`99-*`、发行版自带）前面才盖得住。
- 先只重载：`systemctl reload sshd`（比 restart 不伤现有连接），验证新窗口能登，再 `restart`。

## 3. 验证（必须另开窗口）

```bash
# 新窗口 1：key 登录
ssh root@<IP> 'true' && echo "key OK"

# 新窗口 2：密码登录应被拒
ssh -o PreferredAuthentications=password -o PubkeyAuthentication=no root@<IP>
# 期望：Permission denied (publickey).  —— 出现这个才算过
```

## 4. 常见坑

- **只改了配置没验证**：sshd 可能因语法错没起来，当前会话还活着，你以为改好了 —— 一断就再见。判据：`systemctl status sshd` 是 running，且新窗口能登。
- **`sshd_config.d` 目录不存在**：写文件会静默失败（`cat >` 报错但被忽略），配置根本没生效。先 `mkdir -p`，写完 `sshd -T | grep -E 'passwordauth|permitrootlogin'` 核对**生效值**。
- **include 顺序**：检查主配置确实包含 `Include /etc/ssh/sshd_config.d/*.conf`，且位置在默认值之后（主流发行版近年都已内置；不确定就看 `sshd -T` 的生效值）。
- **`authorized_keys` 权限**：`700` 目录 + `600` 文件，属主 root。`.ssh` 权限过宽会被拒绝使用（日志里看不到明显错误）。
- **不要改 sshd 端口当「安全措施」**：换端口带来的是日志噪音和自锁风险，真正的门槛是 key-only + 禁用密码。
- **`ssh-keygen -R <IP>`**：重装系统后 host key 变了，客户端拒连的第一原因是 known_hosts 冲突，不是服务没起来。
- **fail2ban / 端口敲门**：单机自用一般不值得；真要防爆破，key-only 已经够了。

## 5. 普通用户与 sudo

```bash
useradd -m -s /bin/bash <user>
mkdir -p /home/<user>/.ssh && cp -a /root/.ssh/authorized_keys /home/<user>/.ssh/ && chown -R <user>: /home/<user>/.ssh
echo '<user> ALL=(ALL:ALL) NOPASSWD: ALL' > /etc/sudoers.d/10-<user>
chmod 440 /etc/sudoers.d/10-<user>
visudo -c     # 语法检查，改 sudoers 后必做
```

- Debian 系把 `wheel` 换成 `sudo` 组（`usermod -aG sudo <user>`）。
- **key 复用**（root 与普通用户同一把）最省事、迁移简单；想更严格就各自一把，root 那把只留在自己手里。
- 免密 sudo 是便利换安全：单机自用可接受；若多人共用一台，评估后再开。

## 6. 本地体验：ControlMaster

频繁 ssh（改配置、看日志、跑脚本）时，握手一次复用全程：

```sshconfig
# ~/.ssh/config
Host <别名>
  HostName <IP>
  User root
  ControlMaster auto
  ControlPath ~/.ssh/cm-%r@%h:%p
  ControlPersist 10m
```

握手从 15s+（跨运营商）降到 ~1s，体验差别巨大。用完记得 `ssh -O exit <别名>` 关掉。

## 7. 密钥与指纹管理

```bash
ssh-keygen -lf ~/.ssh/ed25519.pub     # SHA256:... 指纹
```

- 指纹是「可分享」信息（用于确认身份），但仍建议在文档里占位符化（`${SSH_KEY_FINGERPRINT}`），因为它是强关联标识。
- 私钥永远不出本机；`ssh-agent` 里加 key 加口令保护（`ssh-add -t 8h`）。
