# 一键继续

[Pi Roam](https://www.npmjs.com/package/@earendil-works/pi-roam) 回答失败后，点输入框上方的「继续」，用已有对话和工具结果重试。无需再发一条消息，输入框里的草稿也会保留。

![模型额度用完后，输入框上方显示额度重置时间和继续按钮](https://raw.githubusercontent.com/PosvdM/pi-roam-continue/main/docs/preview.png)

网络断开时，可以等连接恢复再点「继续」。模型额度用完时，可以等额度重置，也可以切换模型，等选择生效再继续。报错里有 `resets_at` 时，按钮旁会显示本地时间。

## 安装

需要 Pi Roam 1.12.0 或兼容的 1.x 版本。插件 ID 为 `posvdm.continue`，无需其他第三方插件，也没有配置项。

```sh
pi-roam plugin install npm:pi-roam-continue
```

如果提示 `npm isn't available to this Pi`，或在 Windows 上解压、创建符号链接失败，请改用手动安装。即使终端能运行 npm，Pi Roam 自带的 Node.js 也可能没有附带 npm。

1. 在终端运行 `npm pack pi-roam-continue`，或从 [npm 软件包页面](https://www.npmjs.com/package/pi-roam-continue) 下载压缩包。
2. 将压缩包内 `package/` 的内容解压到 `~/.config/pi/plugins/pi-roam-continue/`，确保 `plugin.json` 就在这个目录下。无需运行 `npm install`。
3. 如果 Pi Roam 正在运行，执行 `pi-roam apply` 加载插件。

只用一种方式安装。手动更新时，先把旧目录移到插件目录之外，再解压新版本。

## 重试时会发生什么

- 只有最近一次运行失败且仍有待答内容时，才会出现按钮。正常回答、主动停止、重置对话，或发送前就被拒绝的请求不适用。
- 插件不会自动重试。手动重试可能消耗模型额度。导致上次失败的问题仍然存在时，重试也可能失败。
- 模型能看到已有上下文里的工具结果，但看不到中断时没写完的那段回答，可能会重新生成这一段。涉及付款、发布等不能重复执行的操作，继续前请先确认上次操作的结果。
- Pi Roam 会处理先前仍在排队的消息。在子代理面板点「继续」时，新回答会留在该对话里，不会自动补发给主代理。

## 开发

需要 Node.js 26.15.1 或更高版本，以及 Chrome 或 Chromium。

```sh
npm ci --ignore-scripts
npm run check
npm test
```

测试使用临时 Pi Roam 实例和模拟模型，不访问日常会话。实现、兼容性和发布流程见[维护说明](https://github.com/PosvdM/pi-roam-continue/blob/main/docs/maintenance.md)。

## 许可证

[AGPL-3.0-or-later](https://github.com/PosvdM/pi-roam-continue/blob/main/LICENSE)
