---
kind: package-bundle
description: 在 DSH 对话中检索卫星互联网知识、生成 SysML v2 草案并执行本体检查。
---

# 卫星互联网 SysML 工作台

[English](README.md) | 中文

## 概要

通过 DSH 当前会话的 AI 将需求转成可编辑的 SysML v2 草案。插件提供卫星互联网示例本体、带来源和关系路径的图谱检索、本体规则检查、OpenSysML 校验及受控导出。所有工具输入、检索依据和结果通过原生工具调用进入会话记录。

## 目录

- [能力](#能力)
- [加载与安装](#加载与安装)
- [使用流程](#使用流程)
- [配置](#配置)
- [开发与验证](#开发与验证)
- [限制与数据恢复](#限制与数据恢复)

## 能力

| 工具 | 结果 |
|---|---|
| `sysml_import_context` | 保存本体与知识图谱的不可变快照，返回 `contextId` |
| `sysml_context` | 返回本体规则、模型 JSON schema、命中种子、关联节点、边路径和来源 |
| `sysml_generate` | 把当前 AI 生成的结构化模型编译成 SysML，并返回独立的本体与解析器报告 |
| `sysml_validate` | 对指定 `revisionId` 重新检查 |
| `sysml_read` | 读取指定草案，并重新检查其保存的内容 |
| `sysml_export` | 两类检查均通过后，输出新 `.sysml` 文件和 SHA-256 |

示例本体含星座、卫星、地面站、网关、用户终端、通信链路和需求。规则检查类型、必填属性、关系端点、证据引用、满足关系方向及最小邻居数。示例中的 99.5% 可用性、80 ms 时延、550 km 高度和 48 颗卫星均是未批准的演示假设。

检索先进行中英文文本匹配，再沿有类型的边双向扩展。每个关联结果保留从种子出发的边 ID 路径和原始来源；跳数与返回节点总数受配置限制。

## 加载与安装

要求 Node ≥24.9、DSH **0.2.2-alpha.2**。本组合包以该宿主版本为测试目标。完整 Web 启动还需要宿主自身的构建产物，见[源码运行说明](../../README.zh.md#run-from-source)。

在本仓库根目录构建插件：

```powershell
pnpm --dir plugins/sysml-workbench run build
```

创建本地覆盖层，路径必须换成实际的绝对路径：

```yaml
- insert:
    - id: satellite-sysml
      name: 'D:/your-checkout/plugins/sysml-workbench/lib/index.js'
      config:
        workspaceRoot: 'D:/your-project'
        parserCli: 'D:/your-opensysml/sysml.exe'
```

将其保存为 `plugins/sysml-workbench/local.overlay.yml`，通过受支持的 DSH profile 启动：

```powershell
pnpm dsh web --patch ./plugins/sysml-workbench/local.overlay.yml
```

也可打包后安装到自行选择的 profile；该命令会修改所选 profile：

```powershell
pnpm --dir plugins/sysml-workbench pack
pnpm dsh plugin --profile web add ./plugins/sysml-workbench/dsh-satellite-sysml-0.3.1.tgz
```

安装组合包后，在该 profile 的 `cordis.patch.yml` 中同时配置已存在的工作区绝对路径和解析器：

```yaml
- id: satellite-sysml
  config:
    workspaceRoot: 'D:/your-project'
    parserCli: 'D:/your-opensysml/sysml.exe'
```

工作台必须配置 `workspaceRoot`。覆盖层替换整个 config；需要保留的其他配置应一起写入。OpenSysML 不随包分发；未配置时可以保留草案，但解析器状态为 `unavailable`，导出被拒绝。

## 使用流程

在 DSH 中打开本机项目目录，使用下面的提示。`examples` 目录随组合包交付；源码路径为 `plugins/sysml-workbench/examples`。

> 阅读该插件 examples 中的 ontology.json、knowledge.json 和 model.json。使用 sysml_import_context 导入卫星互联网本体与图谱，然后调用 sysml_context 检索“星地链路可用性和时延”。依据返回的 schema、来源与关系路径，为卫星、地面站、网关和用户终端生成候选模型，调用 sysml_generate 提交。区分演示假设与已确认需求，修复本体或语法错误。检查通过后调用 sysml_export，并报告文件路径、摘要、采用的证据及未验证事项。

`sysml_generate` 接收当前对话 AI 提交的模型 JSON，不另行调用隐藏模型。支持的生成子集是 package、part 用例、requirement 用例、字面值 attribute、satisfy 和 dependency；完整模型 JSON schema 由 `sysml_context` 返回。生成失败或检查不通过时，修改 JSON 并提交新版本；旧版本始终保留。

侧栏的“卫星建模”打开画布居中的工程工作台：左侧模型导航，中间结构图、需求追溯图或 SysML 源码，右侧所选对象的属性、证据或 AI 输入，底部为可折叠的问题列表。侧面板随可用宽度折叠。图使用 ELK 分层正交布局，支持平移、缩放和适配；箭头保持模型的源目标方向，并显示领域关系类型与 SysML 映射。

先加载示例或导入本体与知识图谱，再选择模型修订。模型树、画布和问题列表共享选择；源码声明支持选中定位和点击回选。属性修改写入独立草稿，草稿审阅按标识比较新增、修改和移除项，并可展开字段前后值。编译创建新修订，图与源码始终对应所选的已编译修订。证据面板按引用 ID 精确读取原始节点和来源，也可单独执行图谱增强检索。

AI 面板在 DSH 会话中准备需求、工作区、上下文、基线修订与所选对象，保留已有会话输入；选择模型并发送后，返回工作台刷新修订、选择生成结果并审阅。加载示例和本地编译不调用 AI。工作台没有单独的模型服务或凭据配置。

已使用本机现有 OpenCode Go 的 `deepseek-v4.1-flash` 跑通真实图谱检索、模型生成、校验、导出与 UI 修订审阅。模型标识、导出摘要、用量和限制见[真实 AI 验收记录](REAL-AI-VALIDATION.md)。

工作台要求配置已存在的绝对 `workspaceRoot`；工具与 UI 共用这个目录，Remote 操作仅允许 Host owner。切换修订或上下文时按上下文和基线保留未编译草稿；切换视图保留选择及缩放位置。重新校验不覆盖编辑，失败保留已有模型。未编译草稿仅保存在当前插件生命周期内，刷新浏览器前应先编译；重载后可从持久修订列表恢复。导出始终针对所选的已编译修订，外部修改导出文件不会反向改变模型。图支持浏览与属性编辑，不提供拖拽创建 SysML 元素。

## 配置

| 字段 | 默认值 | 作用 |
|---|---|---|
| `workspaceRoot` | 空字符串 | 工具默认使用会话目录；工作台要求指定已存在的本机绝对目录 |
| `parserCli` | 空字符串 | OpenSysML 可执行文件绝对路径；空值表示未配置 |
| `parserTimeoutMs` | 30000 | 单次引擎调用时限 |
| `maxBytes` | 2000000 | 单个文档、源文件及合并引擎输出的字节上限 |
| `maxNodes` / `maxEdges` | 5000 / 20000 | 知识图谱大小上限 |
| `maxElements` | 500 | 模型元素数上限 |
| `retrievalLimit` / `retrievalHops` | 20 / 2 | 检索默认节点数与跳数 |
| `maxRetrievalLimit` / `maxRetrievalHops` | 100 / 4 | 调用者可请求的最大值 |
| `promptOrder` | 650 | 建模指引在系统提示中的排序 |
| `uiHistoryLimit` / `uiScanLimit` | 50 / 5000 | 返回的上下文、修订数上限与目录扫描条目上限 |

非空路径必须是绝对路径；计数与时限必须是正整数，跳数可为零，默认检索值不得超过最大值。配置在插件加载时检查。

## 开发与验证

从本仓库根目录执行：

```powershell
pnpm --dir plugins/sysml-workbench run build
node node_modules/vitest/vitest.mjs run --config plugins/sysml-workbench/vitest.config.ts
pnpm --dir plugins/sysml-workbench run typecheck
```

构建脚本使用仓库的 tsdown CLI，与共享客户端 preset 保持同一构建器实例；插件必须放在本仓库中开发。浏览器产物合并为单个 factory，避免外部 CommonJS 辅助块不在宿主模块表中。已构建入口与真实引擎验收需要先 build，并在进程环境中将 `SYSML_PARSER_CLI` 设为 OpenSysML 路径，再运行同一组测试。未设置该变量时，真实引擎用例明确跳过。`tests/workflow.spec.ts` 使用确定性模型响应驱动真实 AgentLoop，检查请求、工具结果和会话重建；它不是付费模型 API 端到端验收。

测试数据留在被忽略的 `.test-data` 中。本仓库遵循禁止删除规则，测试不删除样例、快照或暂存文件。架构职责、布局参考及恢复方式见 [REDESIGN.md](REDESIGN.md)，实际验收结果见 [VALIDATION.md](VALIDATION.md)。

## 限制与数据恢复

本体格式是明确的项目 JSON 规则集，不是完整 OWL 推理或 SHACL 引擎。规则目前检查属性存在性，不计算单位、属性范围、链路预算、轨道覆盖或性能约束。证据引用存在不代表来源真实。`satisfy` 表达设计意图，不代表验证完成；OpenSysML 的 `passed` 仅代表本轮解析与引用检查通过。

仅支持本机工作区和本机解析器，不支持 SSH 文件系统。本版未提供向量嵌入或向量数据库；图谱增强来自词项检索与真实关系遍历。ELK 当前在浏览器主线程计算，未实现后台 Worker。OpenSysML 适配器实测版本为 0.10.0，其结构化输出协议变化时会明确报错。

数据写入工作区 `.satellite-sysml`，使用内容摘要命名；每次读取验证摘要，导出重新检查实际送入解析器的字节。存储目录与文件拒绝符号链接。完整暂存文件通过独占硬链接发布，要求文件系统支持硬链接；失败时不发布最终路径。`.pending-*` 文件为保留的恢复材料，可能含未完成内容，不能当作模型版本加载。现有文件内容不同则拒绝覆盖。

移除加载覆盖层或禁用组合包即可停用；卸载插件会撤销工具和提示注册，工作区数据保留。数据格式版本为 1，未知版本直接拒绝。该组合包不修改 DSH 核心包、全局配置、会话格式或旧 SDA 数据。

## Dev Note

无。
