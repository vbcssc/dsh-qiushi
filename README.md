# dsh-qiushi

求是模式：`dsh-zcode` 的原生工具列表之上，把求是方法论提炼成一段常驻提示词。

- 呈现：原生工具列表（`read` / `write` / `edit` / `bash` / … 直接可调），继承自 `dsh-zcode`。
- 委派：`subagent` / `subagent_fork` / `subagent_explore` / `subagent_general` 全部可用，
  `zcode-subagent-return-guidance` 在位。
- 新增：一段 order 为 `-400` 的提示词节 `qiushi:methodology`，在 persona 之前渲染。
- **没有**：`agent-team-tools` 行、`spawn_teammate` / `wait_agent` 等 Team 工具、
  Team 版委派纪律。

不改动 Harness 源码，不替换任何上游行。

## 与 dsh-qiushi-team 的区别：这一版是怎么"去掉 Team"的

关键点：**它不是从 `dsh-qiushi-team` 反向拆出来的，而是从 `dsh-zcode` 正向长出来的。**

| | `dsh-qiushi`（本包） | `dsh-qiushi-team` |
|---|---|---|
| 父预设 | `dsh-zcode` | `dsh-zcode-team` |
| 五行 `subagent*` 委派行 | 全部启用 | 全部 `disabled: true` |
| `zcode-subagent-return-guidance` | 在位 | 被丢弃 |
| persona 的 `# Delegation` 段 | 底座原版（`subagent_explore` / `subagent_general`） | 换成 Team 版 |
| `agent-team-tools` 行 | 无 | 有 |
| 委派通道 | `subagent` 系列 | 仅 `spawn_teammate` |
| 预设 id / order | `qiushi` / 7 | `qiushi-team` / 7 |

为什么不在 Team 版上做减法：Team 版达到那个形状靠三步正向操作——门控五行、丢一行、
替换 persona 委派段。反向做就是三次"撤销"，每一次都要额外证明自己没撤多或撤少，而且
每一次都是"看起来没 Team 了、其实还留着一条 Team 形状的约束"的失败点。从底座长出来，
"没有 Team" 是父预设本来就成立的事实，不需要本包的生成器去移除任何东西。

## 三个 qiushi 包的关系

| | `dsh-qiushi` | `dsh-qiushi-team` | `dsh-qiushi-ptc-team` |
|---|---|---|---|
| 父预设 | `dsh-zcode` | `dsh-zcode-team` | `dsh-zcode-ptc-team` |
| 工具呈现 | 原生工具列表 | 原生工具列表 | 只直接调 `run_code` |
| 委派 | `subagent` 系列 | `spawn_teammate` | `spawn_teammate` |
| 方法论正文 | 同一份 | 同一份 | 同一份（**权威副本**） |

正文只有一份权威拷贝，在 [dsh-qiushi-ptc-team/text/methodology.md](../dsh-qiushi-ptc-team/text/methodology.md)。
本包的 `text/methodology.md` 由 `npm run preset` 从那里复制，`npm run check` 会在两份
不一致时失败——所以不可能改了一边忘了另一边。

方法论文本刻意不出现任何调用约定（没有 `run_code`，没有 `await tools.`），也刻意不出现
任何委派机制（没有 `spawn_teammate`，没有 `send_message`），因为它描述的是"怎么决定做什么"。
`check-patch.mjs` 对这两条各有一条断言。

## 为什么是提示词，而不是把这套 skill 装进来

上游 `qiushi-skill` 是十个 skill 加两个子代理。skill 是按需加载的：

- 到达一个 skill 要一次工具调用、一次文件读、一次上下文切换；
- 它发生在模型**已经决定要做什么之后**；
- 而这五条规则（先事实后判断、主要矛盾、集中兵力、实践循环、自我批评）是**决策规则**，
  必须在决定之前就在场。

所以这里不复刻 skill 树，只把每条规则的**可操作内核**（判据、模板、停止条件）压进一段
6 KB 的常驻正文。

## 这五条规则各自改变什么行为

| 规则 | 一行说清 | 它挡住的失败 |
|---|---|---|
| 先事实后判断 | 断言之前先查；把「已核实 / 推断 / 未知」三类陈述分开写 | 一句猜测在三段之后变成事实 |
| 主要矛盾 | 多个问题竞争时先点名**一个**主要矛盾，用因果 / 根源 / 阶段三条判据筛 | 什么都做一点，什么都没解决 |
| 集中兵力 | 同一时间只有一个主攻目标，其余显式推迟 | 新活一来就换靶 |
| 实践循环 | 跑之前先写下预期与**停止条件** | 反复试错、把失败记成运气 |
| 自我批评 | 复盘时重读产物而不是自己的叙述；问题按必改 / 应改 / 建议分栏 | 报告里把已知问题放在最后 |

正文里另有一条纪律：**方法不能为了显得严谨而跑**，不会改变下一步动作就不跑；用户直接
指令高于本节。

## 目录

```
text/methodology.md           五条规则正文；从 dsh-qiushi-ptc-team 复制，勿在此编辑
src/methodology.js            把它注册成一段 prompt section（SECTION_NAME / SECTION_ORDER）
src/index.js                  包的入口，只导出 {}；内容是 patch 文档
scripts/make-preset.mjs       唯一写 cordis.patch.yml 的地方，同时同步正文副本
scripts/check-patch.mjs       静态门：身份、行位置、正文一致、规则齐全、去 Team 化、字节幂等
scripts/unit-methodology.mjs  真实 Cordis 上下文里挂载一次，验证顺序与作用域隔离
cordis.patch.yml              生成物，勿手改
```

## 生成与校验

```sh
npm run preset   # 同步正文副本 + 重写 cordis.patch.yml
npm run check    # 49 项静态断言
npm run unit     # 6 项挂载断言（含销毁后注册被移除）
```

父包 `dsh-zcode` 的 `verify-mount.mjs`（真实 `dsh` 启动校验）没有带过来：它需要一个可解析的
`dsh` 安装锚点（`DSH_INSTALL_ANCHOR`），本机不满足。

## "去 Team 化"是怎么被守住的

`check-patch.mjs` 第 6 组断言专门锁这一条，因为下面每一条对 `dsh-qiushi-team` 都**成立**——
写成"组合看起来正常"就会漏掉：

```
no Team tool row is mounted            agent-team-tools 行不存在
no Team tool module is named           不出现 dsh-agent-team-tools
package does not depend on Team bundle peerDependencies 里没有它
"tool-subagent*" present and NOT gated 五行都在，且都没有 disabled: true
the return-guidance row is still mounted
the persona keeps the base delegation body
the persona does NOT carry the Team delegation body   ← 反向断言
```

已做负例验证：给真实 patch 手工做四种变异（加 `agent-team-tools` 行、门控
`tool-subagent`、塞进 Team 版委派正文、删掉 return-guidance 行），四条断言逐个返回
`false`。

## 已知边界

- 本包**不**安装 `qiushi-skill` 本身。想在别的预设里也能用这套 skill，需要另行安装该 skill 树。
- 正文是英文。与上游 `dsh-zcode` 系列 persona 一致，避免在同一份提示词里两种语言交错。
- 这段正文为每次请求固定增加约 6 KB。若觉得过重，先删权威副本里最不改变行为的那一节，
  再在三个包里各跑一次 `npm run preset && npm run check`。
