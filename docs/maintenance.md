# 一键继续维护说明

## 中断与继续

`web.tsx` 从当前输入框对应的 `AgentConversation.view` 读取 `pi.live`。对话空闲且存在 `runFailure` 时，页面和会话进程都用 `contract.ts` 的 `canContinue` 判断能否继续。主动停止（`aborted`）可以继续，重置（`reset`）和没有待答内容（`nothing_to_answer`）除外。报错里的 `resets_at` 只用来显示本地时间，不影响按钮是否出现。切换模型不会改变上一次报错给出的时间。

`worker.ts` 的 `ContinueRun` 沿用会话的 Send 权限，并且只接受用户操作。每次点击只传中断任务的编号。会话进程等待工具和设置就绪后，在同一次 `commit` 中核对最新中断的任务、运行状态、归档状态和模型，再用 `admit` 提交 `type: "continue"`。旧按钮不能启动后来中断的任务。用两个独立调用先读状态再执行，会给其他客户端留下插入操作的机会。

Pi Roam 的模型选择器先显示新选择，设置再到达会话进程。插件使用会话进程收到的选择，不写入模型设置。选择尚未传到会话进程时，和普通发送一样，仍可能用到原模型；设置已到但尚未应用时，按钮会提示重试。

继续会发起新一轮模型请求。Durable 在构建上下文时会排除 `stopReason` 为 `error` 或 `aborted` 的回答。页面上即使能看到中断时写到一半的那段文字，模型也不会收到这段文字。插件不定时重试，不向模型添加输入，也不消除历史错误记录。

## 兼容性与测试

升级 Pi Roam 时，核对 `pi.live` 的中断原因、`AgentDoc` 中的模型字段、`SessionSettings` 的会话选择和 `continue` 对队列的处理。布局变化时检查主对话和子代理的按钮位置，以及同一行的其他插件组件。

主动停止时，`web.tsx` 用 `runFailure.taskId` 匹配 `byTaskId` 相同且 `stopReason` 为 `aborted` 的回答。`useStoppedMarker` 只在当前输入框所属的 `data-attach-drop` 面板内查找对应对话的 `stop:<记录编号>` 行，用 `createPortal` 把 `Marker.Action` 放进该行的 `data-transcript-marker="stopped"`。对话记录和输入框可能先后挂载，因此用 `MutationObserver` 跟踪标记的挂载和移除。

模型还没输出就停止时，Roam 可能没有写入这次的停止标记。找不到对应标记时，和其他中断一样，将按钮从输入框的 `below` 插槽挂到最近的 `data-main-foot`，靠 CSS 的 `order` 排在输入框上方。找不到输入区时保留在原插槽。

按 [README](../README.md#开发) 安装依赖并运行检查。`npm run check` 依次运行 TypeScript、Biome 和 Pi Roam 插件检查。Windows 上，`test/links.mjs` 只在检查与测试的进程内用目录联接代替目录符号链接。

`npm test` 在临时目录中加载插件和测试供应商副本。`test/provider.ts` 关闭模拟环境里的自动重试，按用例制造错误或返回收到的消息数和工具结果。测试使用独立的 Pi Roam 和浏览器，不需要真实模型账号。找不到浏览器时，将 `CHROMIUM_BIN` 设为 Chrome 或 Chromium 可执行文件的绝对路径。`CONTINUE_SHOT` 和 `STOP_SHOT` 分别指定额度耗尽和按 `Esc` 停止后的截图路径。

## 发布

同步更新 `package.json`、`package-lock.json` 和 `plugin.json` 的版本号，在 `CHANGELOG.md` 记录变化。运行检查和测试，用 `npm pack --dry-run` 核对包内文件，确认没有测试数据、开发依赖或本机配置。

`.github/workflows/check.yml` 在 Linux 和 Windows 上安装依赖、检查、测试并预览打包内容。两项检查通过后，针对同一提交发布 GitHub Release，标签为 `v` 加版本号。`.github/workflows/publish.yml` 核对标签与版本号，再运行检查和测试，通过 npm Trusted Publishing 发布带来源证明的公开包。修改仓库名或发布工作流文件名时，核对 npm 上的绑定。

发布后运行 `npm view pi-roam-continue dist-tags`，确认 `latest` 指向目标版本。在空目录中运行 `npm pack pi-roam-continue`，检查下载包内的 `plugin.json` 和 `package.json`，并在独立的 Pi Roam 实例中验证安装。
