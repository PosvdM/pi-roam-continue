# 一键继续维护说明

## 失败与继续

`web.tsx` 从当前输入框对应的 `AgentConversation.view` 读取 `pi.live`。对话空闲且存在 `runFailure` 时，`contract.ts` 的 `canContinue` 排除主动停止、重置、没有待答内容三种情况。报错里的 `resets_at` 只用来显示本地时间，不影响按钮是否出现。切换模型不会改变上一次报错给出的时间。

`worker.ts` 的 `ContinueRun` 沿用会话的 Send 权限，并且只接受用户操作。每次点击只传失败任务的编号。会话进程等待工具和设置就绪后，在同一次 `commit` 中核对最新失败、运行状态、归档状态和模型，再用 `admit` 提交 `type: "continue"`。旧按钮不能启动后来失败的任务。用两个独立调用先读状态再执行，会给其他客户端留下插入操作的机会。

Pi Roam 的模型选择器先显示新选择，设置再到达会话进程。插件使用会话进程收到的选择，不写入模型设置。选择尚未传到会话进程时，和普通发送一样，仍可能用到原模型；设置已到但尚未应用时，按钮会提示重试。

继续会发起新一轮模型请求。Durable 在构建上下文时会排除 `stopReason: "error"` 的回答。页面上即使能看到中断时写到一半的那段文字，模型也不会收到这段文字。插件不定时重试，不向模型添加输入，也不消除历史错误记录。

## 兼容性与测试

升级 Pi Roam 时，核对 `pi.live` 的失败原因、`AgentDoc` 中的模型字段、`SessionSettings` 的会话选择和 `continue` 对队列的处理。按钮从输入框的 `below` 插槽找到最近的 `data-main-foot`，用 `createPortal` 挂载到同一对话的输入区，靠 CSS 的 `order` 排在输入框上方。找不到时保留在 `below` 插槽。布局变化时检查主对话和子代理的按钮位置，以及同一行的其他插件组件。

按 [README](../README.md#开发) 安装依赖并运行检查。`npm run check` 依次运行 TypeScript、Biome 和 Pi Roam 插件检查。Windows 上，`test/links.mjs` 只在检查与测试的进程内用目录联接代替目录符号链接。

`npm test` 在临时目录中加载插件和测试供应商副本。`test/provider.ts` 关闭模拟环境里的自动重试，按用例制造错误或返回收到的消息数和工具结果。测试使用独立的 Pi Roam 和浏览器，不需要真实模型账号。找不到浏览器时，将 `CHROMIUM_BIN` 设为 Chrome 或 Chromium 可执行文件的绝对路径。设置 `CONTINUE_SHOT` 可指定额度耗尽时的截图路径。

## 发布

同步更新 `package.json`、`package-lock.json` 和 `plugin.json` 的版本号，在 `CHANGELOG.md` 记录变化。运行检查和测试，用 `npm pack --dry-run` 核对包内文件，确认没有测试数据、开发依赖或本机配置。

`.github/workflows/check.yml` 在 Linux 和 Windows 上安装依赖、检查、测试并预览打包内容。两项检查通过后，针对同一提交发布 GitHub Release，标签为 `v` 加版本号。`.github/workflows/publish.yml` 核对标签与版本号，再运行检查和测试，通过 npm Trusted Publishing 发布带来源证明的公开包。修改仓库名或发布工作流文件名时，核对 npm 上的绑定。

发布后运行 `npm view pi-roam-continue dist-tags`，确认 `latest` 指向目标版本。在空目录中运行 `npm pack pi-roam-continue`，检查下载包内的 `plugin.json` 和 `package.json`，并在独立的 Pi Roam 实例中验证安装。
