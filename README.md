# 点名 CallName

[![release](https://github.com/Huiluck/cold-call-students/actions/workflows/build.yml/badge.svg)](https://github.com/Huiluck/cold-call-students/actions/workflows/build.yml)

课堂随机抽人答题的 Windows 桌面应用。每个班级一个独立的 SQLite 数据库，支持 Excel 多班自动拆分导入、触屏 / 键盘 / 翻页笔操作，完全离线。

## 功能

- **随机抽人**：空格开始，滚动 5 秒后自动停并揭晓；时长可在设置里调 2–10 秒，空格仍可提前停。
- **两种模式**：本轮不重复（默认）/ 完全随机；随机模式不置灰已抽学生。
- **键盘**：回车「已答，下一位」，← / S「换一个」，Ctrl+Z / PageUp 撤销，F 全屏，? 帮助。
- **每班一库**：`%LOCALAPPDATA%\CallName\classes\<班级名>-<8位ID>.classdb`，可单独备份、拷贝。
- **Excel 导入**：`.xlsx / .xls / .csv / .ods`；表头可选，第一列班级、第二列姓名即可；带性别/小组/学号也支持；多个班自动拆分；文件可直接拖入。
- **可回滚**：覆盖导入前自动快照，「记录」页的导入历史可回滚到任意一次导入之前。
- **名单维护**：添加、编辑、删除；有历史默认归档，归档可筛选、恢复或彻底删除。
- **统计导出**：被点次数、最近被点、历史轮次；导出 XLSX 到「下载」。
- **自动备份**：启动时每班 24 小时内无备份则自动生成，按班保留最近 20 份。

## 开发

需要 Node ≥ 20.19、pnpm ≥ 9、Rust ≥ 1.80 + MSVC 2022。

```bash
pnpm install
pnpm tauri dev          # 桌面应用
pnpm dev                # 仅前端（浏览器 mock 数据，导入会真实解析 CSV/XLSX，但不落盘）
pnpm build              # 类型检查 + 前端构建
pnpm test               # 前端单元测试
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

国内网络使用 npmmirror 与 rsproxy（见 `pnpm-workspace.yaml`、`~/.cargo/config.toml`）。`pnpm-workspace.yaml` 里的 `allowBuilds` 必须保留。

## 构建

```bash
pnpm tauri build --no-bundle   # 免安装 exe
pnpm tauri build               # NSIS 安装包
```

在 exe 同目录放空文件 `portable.txt`，数据写入 `CallNameData\`。需要 WebView2 Evergreen，无需管理员权限。

## 发布

推送 `v*` 标签即触发 GitHub Actions：跑单测、构建 NSIS 安装包与免安装 exe、生成 SHA256 校验和，并发布 Release。

```bash
git tag v1.0.0
git push origin v1.0.0
```

Release 附件：

- `CallName_<version>_x64-setup.exe`（NSIS，currentUser）
- `CallName_<version>_portable.exe`
- `SHA256SUMS.txt`

普通 push / PR 只构建并上传 artifact，不发布。

## 数据

- 班级库：`%LOCALAPPDATA%\CallName\classes\*.classdb`
- 备份：`%LOCALAPPDATA%\CallName\backups\backup-<班级ID8>-<tag>-<时间>.classdb`
- 导出：`%USERPROFILE%\Downloads\<班级>-点名记录-YYYYMMDD.xlsx`

手工恢复某个班：关闭应用，用对应 `ID8` 的快照覆盖 `classes` 里的 `.classdb`，并删除同名 `-wal` / `-shm`。

## 范围

不做考勤（到/迟到/请假/缺勤）、成绩、云同步、多端。抽中记录只用于本轮进度、被点次数与公平性展示。
