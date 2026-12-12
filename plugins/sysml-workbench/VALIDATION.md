# 验证记录

日期：2026-11-01。插件：0.3.0。目标宿主：DSH 0.2.2-alpha.2；本机 Node 24.18.0；OpenSysML 0.10.0。

下述为 0.3.0 的基线验收。后续已接入 OpenCode Go / DeepSeek V4.1 Flash 并完成真实 AI 全流程，见 [REAL-AI-VALIDATION.md](REAL-AI-VALIDATION.md)。0.3.1 同时修复真实双站模型暴露的根 SVG 缩放原点偏移，确保适配画布和选中定位使用一致的坐标计算。

0.3.1 最新验证：14 个测试文件、104 项通过，无跳过；Host／Client 类型检查通过；构建后 `build:check` 为 2 项通过、0 失败、0 跳过。真实浏览器确认宽模型适配后完整位于画布内。

## 已通过

- 插件构建：在插件目录执行 `node ../../node_modules/tsdown/dist/run.mjs --config tsdown.config.ts`，即 `build` 脚本的命令；发布入口为 `lib/index.js` 与单个 `lib/client.js`，两者 `node --check` 通过。
- 插件完整测试：配置 `SYSML_PARSER_CLI` 后，在仓库根目录执行 `node node_modules/vitest/vitest.mjs run --config plugins/sysml-workbench/vitest.config.ts`，14 个文件、103 项全部通过，无跳过。
- 严格类型检查：分别执行 `tsc -p plugins/sysml-workbench/tsconfig.host.json --noEmit` 和 `tsc -p plugins/sysml-workbench/tsconfig.client.json --noEmit`。
- 仓库 `pnpm run build:check`：Host、Client 两项均通过。
- 真实 Cordis Loader 从文件 URL 加载构建入口，六个工具完成注册；卸载撤销工具和 prompt section。
- 真实 OpenSysML 处理卫星互联网示例，模型校验与本体检查均通过；导出文件内容和 SHA-256 与选定版本一致。
- 确定性模型响应驱动真实 AgentLoop：五步工具调用、六次请求可从 Session 日志重建；不配置解析器时导出被拒绝。
- 回归覆盖篡改快照、路径逃逸、目录链接、取消、超时、输出上限、解析协议错误、关系方向、基数与中文图谱路径；新增实际输入摘要核对和中断写入可恢复检查。
- 原生 UI 在任务专属 DSH Web profile 的 `127.0.0.1:51817` 实际加载，侧栏“卫星建模”可进入页面。示例包含 8 个元素、7 条关系、7 个本体类、3 条关系规则。结构图投影为 6 个部件和 5 条关系；需求追溯投影为 3 个节点和 2 条满足关系。
- 1432 × 747 浏览器视口下，插件宽 1152px，中央画布宽 700px，占插件宽度 60.76%。图使用分层正交布局；已交互检查适配画布、共享选择、结构与追溯切换、关系方向及领域类型与 SysML 映射标签。
- 浏览器实测检索“星地链路可用性”返回直接命中、站址分集、验证计划与网关，以及来源和 `availability-diversity → gateway-diversity` 路径。
- 引用证据按选中对象的 ID 精确返回 `need-availability` 与 `need-latency` 的文本和来源。编辑草稿不会改变已编译模型所引用的证据。
- 打开缺失需求证据的修订，显示 `requirement-evidence`，本体未通过而语法通过，导出按钮禁用。点击问题会选中相应需求并切换到追溯图。
- 属性编辑、字段前后值审阅、真实 OpenSysML 编译和导出均经浏览器操作。测试手工修改星地链路描述，由基线 `cfed66a3ec1a848d7e94bf5ec354ab32a993c161058d1e788e79c2340958a1cc` 生成新修订 `0f1d17c178ceff7615d9ec0750cb455014e9703d4142d196c288df61d3769630`；草稿转为与新基线一致，候选比较保留原基线并显示一项字段变更。
- 新修订导出 SHA-256 为 `62429aac505e643859edc4e1b709a5b5c9723a9daf7b7c405713ba821f3905b1`，文件与修订记录的源码一致。源码第 22 行对应星地链路，第 42 行满足关系可点击回选，检查器显示正确的源目标。
- AI 按钮实际把需求、工作区、contextId、基线 revisionId 与选中对象放入该工作区的 DSH 会话输入框，未发送。返回工作台保留模型、选择和输入；候选修订审阅不声称工程批准，也不把本次手工修改声称为 AI 生成。
- 已检查浅色、深色主题，并恢复原来的“跟随系统”设置；390px 窄屏的 document scrollWidth 为 390px，辅助面板可打开并通过 Escape 收起。截图保存在任务专属 `.artifacts/sysml-redesign`。既有工作区数据、旧包和无关运行实例保留。
- 新增测试覆盖草稿按文档恢复、编译等待期间的新编辑、过期响应、卸载取消、精确证据和上下文隔离、稳定 ID 差异、源码定位、图投影及旧布局交互失效。独立复核发现的草稿证据混用与旧视口回调问题均已修复并加入回归检查。

## 证据范围

Loader 验收使用构建后的插件和源码面的宿主服务。此处会话回放使用确定性模型响应夹具，后续真实 API 验收单独记录。Web 原生页面已经真实交互验收；未执行 Electron Desktop 原生窗口验收或用户现有 profile 安装。未编译草稿与视口仅在当前插件生命周期内保留；ELK 在浏览器主线程计算。没有声称模型已通过工程性能验证或完整 OWL／SHACL 推理。

部分 pnpm/Vitest 命令在受限沙箱中因网络或缓存重命名 EPERM 失败，同一命令在正常主机权限下重跑通过。保留的本地测试数据和解析探针位于被 Git 忽略的目录；没有执行删除命令。
