#!/bin/bash
# leak-scan.sh —— 分享/打包前，用本机真值（*.env）反查目标目录
#
# 用法:
#   leak-scan.sh [-d 真值目录] [-t 目标目录[,目标目录...]] [-m 最小长度] [-q]
#
# 例:
#   leak-scan.sh                                  # 扫当前目录（真值目录默认 ~/vps-secrets，可用 VPS_SECRETS_DIR 覆盖）
#   leak-scan.sh -d ~/vps-secrets -t <待分享目录或文件>
#
# 行为:
#   - 读取真值目录下所有 *.env，逐行取 KEY=VALUE（跳过注释/空行）；
#   - 用每个真实值去 grep 目标文件；
#   - 输出【只报：文件:行号 —— 命中了哪个变量】，刻意不打印命中行内容，避免扫描输出本身变成泄漏源；
#   - 有命中时退出码 1（可直接当发送前的门禁）。
set -uo pipefail

ENV_DIR="${VPS_SECRETS_DIR:-$HOME/vps-secrets}"
TARGETS=""
MINLEN=6
QUIET=0

while [ $# -gt 0 ]; do
  case "$1" in
    -d|--env-dir)  ENV_DIR="$2"; shift 2 ;;
    -t|--targets)  TARGETS="$2"; shift 2 ;;
    -m|--min-len)  MINLEN="$2"; shift 2 ;;
    -q|--quiet)    QUIET=1; shift ;;
    -h|--help)     sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

[ -d "$ENV_DIR" ] || { echo "真值目录不存在: $ENV_DIR（用 -d 指定，或先建 ~/vps-secrets）" >&2; exit 2; }

ENV_ABS=$(cd "$ENV_DIR" && pwd)
if [ -z "$TARGETS" ]; then TARGETS="."; fi

# 组装 grep 参数：排除 secrets 自身、.git、以及常见二进制
GREP_OPTS=(-rInI --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=secrets --exclude-dir=vps-secrets)
for ex in *.png *.jpg *.jpeg *.gif *.zip *.gz *.pdf *.woff* *.ico; do
  GREP_OPTS+=(--exclude="$ex")
done

IFS=',' read -r -a TARGET_ARR <<< "$TARGETS"
FILTERED=()
for t in "${TARGET_ARR[@]}"; do
  [ -n "$t" ] || continue
  case "$t" in
    "$ENV_ABS"|"$ENV_ABS"/*) continue ;;
  esac
  [ -e "$t" ] || { echo "目标不存在，跳过: $t" >&2; continue; }
  FILTERED+=("$t")
done
[ ${#FILTERED[@]} -gt 0 ] || { echo "没有可扫描的目标" >&2; exit 2; }

if [ "$QUIET" = 0 ]; then
  echo "== leak-scan =="
  echo "真值目录: $ENV_ABS"
  echo "目标  : ${FILTERED[*]}"
  echo
fi

total_keys=0
total_hits=0

while IFS= read -r envf; do
  [ -n "$envf" ] || continue
  if [ "$QUIET" = 0 ]; then
    echo "-- $(basename "$envf")"
  fi
  while IFS= read -r line; do
    case "$line" in ''|'#'*) continue ;; esac
    key=${line%%=*}
    val=${line#*=}
    # 去掉可能的引号与首尾空白
    val=${val%\"}; val=${val#\"}; val=${val%\'}; val=${val#\'}
    val=$(printf '%s' "$val" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
    [ -n "$key" ] || continue
    [ ${#val} -ge "$MINLEN" ] || continue        # 太短的值（如 443、bbr）误报率高，跳过
    total_keys=$((total_keys+1))
    hits=$(grep "${GREP_OPTS[@]}" -F -- "$val" "${FILTERED[@]}" 2>/dev/null | cut -d: -f1,2)
    if [ -n "$hits" ]; then
      while IFS= read -r h; do
        printf '命中: %s  <-  %s（未打印内容）\n' "$h" "$key"
        total_hits=$((total_hits+1))
      done <<< "$hits"
    fi
  done < "$envf"
done < <(find "$ENV_ABS" -maxdepth 1 -type f -name '*.env' 2>/dev/null | sort)

echo
if [ "$total_hits" -gt 0 ]; then
  echo "== 结果: 发现 $total_hits 处泄漏（检查了 $total_keys 个值），不要直接分享 =="
  exit 1
else
  echo "== 结果: 干净（检查了 $total_keys 个值）=="
  exit 0
fi
