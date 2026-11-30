#!/bin/bash
# capture-machine-params.sh —— 重装 / 迁移 / 换商家前，抄下「面板里看不到」的参数
# 用法: capture-machine-params.sh [网卡名]
# 输出可直接保存到本机真值目录（示例 ~/vps-secrets/）或密码管理器；不含任何凭据，但含网络标识，仍按敏感信息保管。
set -uo pipefail

IFACE="${1:-}"
if [ -z "$IFACE" ]; then
  IFACE=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')
fi
[ -n "$IFACE" ] || IFACE=$(ip -br link | awk '$1!="lo"{print $1; exit}')

echo "===== 机器参数快照 $(date '+%F %T') ====="
echo "主机名        : $(hostname)"
echo "虚拟化        : $(systemd-detect-virt 2>/dev/null || echo unknown)"
echo "内核          : $(uname -r)"
echo "默认网卡      : $IFACE"
echo

echo "--- IPv4 ---"
ip -4 addr show "$IFACE" 2>/dev/null | awk '/inet /{print "地址/掩码    : "$2}'
ip -4 route show default 2>/dev/null | sed 's/^/IPv4 默认路由: /'
GW4=$(ip -4 route show default 2>/dev/null | awk '{print $3}' | head -1)
echo "网关(IPv4)    : ${GW4:--}"
echo "网关 MAC      : $(ip neigh show "$GW4" 2>/dev/null | awk '{print $5}' | head -1 || echo -)"
echo

echo "--- IPv6 ---"
ip -6 addr show "$IFACE" scope global 2>/dev/null | awk '/inet6/{print "全局地址    : "$2}'
ip -6 route show default 2>/dev/null | sed 's/^/IPv6 默认路由: /'
V6GW=$(ip -6 route show default 2>/dev/null | awk '{print $3}' | head -1)
echo "网关(IPv6)    : ${V6GW:--}   # 常见为 fe80:: 链路本地，重装后推不出来"
echo

echo "--- 网卡 ---"
get_mac() {
  if [ -r "/sys/class/net/$1/address" ]; then
    cat "/sys/class/net/$1/address"
  else
    ip link show "$1" 2>/dev/null | awk '/link\/ether/{print $2; exit}'
  fi
}
echo "本机 MAC      : $(get_mac "$IFACE" || echo -)"
echo

echo "--- 其他 ---"
echo "公网 IPv4     : $(curl -4 -s --max-time 6 https://api.ipify.org || echo 探测失败)"
echo "公网 IPv6     : $(curl -6 -s --max-time 6 https://api64.ipify.org || echo '无/探测失败')"
echo "DNS           : $( (resolvectl status 2>/dev/null | awk '/DNS Servers/{print $3; exit}') || awk '/^nameserver/{print $2}' /etc/resolv.conf 2>/dev/null | head -3 | tr '\n' ' ' )"
echo
echo "===== 提示 ====="
echo "1) 面板里能看到公网 IP，但看不到：网关、网关 MAC、IPv6 网关、DNS —— 这几样只有机器内部看得到。"
echo "2) IPv6 网关常可按 EUI-64 从 IPv4 网关 MAC 推出（fe80:: + MAC 翻转 bit1 + 插入 ff:fe）。"
echo "3) 只看到 10.x/192.168.x 地址 + 公网 IP 不同 → 1:1 NAT 机器（分享链接别用本机 src 地址）。"
echo "4) 本输出含网络标识，按敏感信息保管，不要进公开仓库。"
