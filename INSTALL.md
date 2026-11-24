# 安装

## 装进哪个 profile

**`desktop`**（或 `web`），与 `dsh-zcode` 相同。本 preset 沿用父预设 `dsh-zcode` 的组合：
具名子代理行、处境注入、shell 提示修正、三个守卫全部到位，再额外挂一段求是方法论的提示词。

它**不挂载**任何 Team 运行时：不需要 `@deepseek-ai/dsh-experimental-agent-team-profile`，
也不需要 `dsh-agent-team-tools`。装在任何选了 `dsh-zcode` 的 profile 上都能完整工作。

## 从桌面版界面安装（推荐）

打开「插件管理」，选择从本地目录安装，路径填：

```
D:/docker_and_big_models/开源仓库-分析区/dsh-qiushi
```

装完重启，模式选择里出现 **「求是模式」** 即成功。

**装之前先确认 profile 的 `node_modules` 里没有同名残留**，否则会报：

```
[ERR_PNPM_ENOENT] [importPackage ...\node_modules\dsh-qiushi] ENOENT:
scandir '...\node_modules\dsh-qiushi_tmp_<pid>_<n>\node_modules'
```

原因是 pnpm 用 `<name>_tmp_<pid>_<n>` 作 import 的中转目录，目标位置已被同名的目录或
junction 占住时建不起来。检查与清理：

```sh
ls -la ~/.dsh/profiles/desktop/node_modules | grep qiushi    # 有输出就是残留
rm ~/.dsh/profiles/desktop/node_modules/dsh-qiushi           # 删链接，不动源目录
```

## 命令行安装（同样可行）

```sh
dsh plugin --profile desktop add file:D:/docker_and_big_models/开源仓库-分析区/dsh-qiushi
```

## 与另外两个 qiushi 包并存

三个包注册的是不同预设（`qiushi` / `qiushi-team` / `qiushi-ptc-team`，行 id 分别是
`preset-qiushi` / `preset-qiushi-team` / `preset-qiushi-ptc-team`），order 都是 7，
可以同时装、同时存在于一个 profile，互不覆盖。模式列表按 id 字典序排列：
`qiushi` → `qiushi-ptc-team` → `qiushi-team`。

本包生成时复用 `dsh-zcode` 的 render，但那只是**生成期**的依赖：运行时它只解析自己的模块
（`dsh-qiushi/methodology`）。目标 profile 的 `node_modules` 里**不需要**有 `dsh-zcode`——
生成物是完整的 patch，不含 import。

## 确认装上了

最直接的确认是界面：模式按钮里出现 **「求是模式」**。

命令行校验在 `desktop` profile 上不可用——它由 Electron 应用独占，`--dump-config` 直接回
`profile "desktop" is managed exclusively by the Electron application`。要在命令行核组合，
就复制一份 profile 再查：

```sh
cp -r ~/.dsh/profiles/desktop ~/.dsh/profiles/qiushi-check
cd deepseek-harness && dsh --profile qiushi-check --dump-config | grep -n "qiushi"
```

应看到两处：预设行 `preset-qiushi` / 预设 id `qiushi`，以及插件行
`qiushi-methodology` → `dsh-qiushi/methodology`。

再确认 Team 确实不在场——这三条都应**无输出**：

```sh
dsh --profile qiushi-check --dump-config | grep -c "agent-team-tools"        # 应为 0
dsh --profile qiushi-check --dump-config | grep -c "spawn_teammate"          # 应为 0（含注释则仅注释行）
```

并确认委派行**没有**被门控（应为 0）：

```sh
dsh --profile qiushi-check --dump-config | grep -A2 "id: tool-subagent" | grep -c "disabled: true"
```

## 使用

启动 dsh，新建会话，点输入框上方的模式按钮，选 **「求是模式」**。

这个模式里 `spawn_teammate` **不存在**，`subagent` / `subagent_explore` /
`subagent_general` 都在模型原生工具列表里，可以直接问「你有哪些工具」。

方法论是否生效，看它在一项有多个候选方案的任务里是否先点名一个主要矛盾、是否在报告里把
「已核实 / 推断 / 未知」分开写。

## 改正文

正文只有一份权威拷贝：

```
../dsh-qiushi-ptc-team/text/methodology.md
```

改那里，然后三个包各跑一次：

```sh
cd ../dsh-qiushi-ptc-team && npm run preset && npm run check
cd ../dsh-qiushi-team    && npm run preset && npm run check
cd ../dsh-qiushi         && npm run preset && npm run check && npm run unit
```

各包的 `npm run preset` 会把正文复制过来；`npm run check` 会断言逐字节相同，
只改一边而忘了同步会直接 FAIL。

## 卸载

删掉 `bundles` 里那一行、删掉 `node_modules` 里的目录即可。本包不写 profile 的
`cordis.patch.yml`——它的 patch 只以 bundle 形式参与组合。
