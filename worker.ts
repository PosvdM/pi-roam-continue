import { defineFacet, forbidden, until } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { AgentDoc, admitBySessionAccess, LiveDoc } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { ContinueRun, canContinue } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(
		ContinueRun,
		({ conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			return {
				resume: async ({ task }, ctx) => {
					if (ctx.principal?.kind !== "person") throw forbidden("只有用户可以继续对话");
					const id = conversationId(conversation);
					if (!Number.isSafeInteger(id)) return "unavailable";
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					if (open.closing) return "unavailable";
					const chat = await open.durable.conversation(id, ctx);
					if (!chat) return "unavailable";
					// 在同一次提交里核对失败任务并启动。另一台设备先点了，即使它又失败，也不重试新一轮。
					return chat.commit(async (tx) => {
						const { run, runFailure } = await tx.doc(LiveDoc, id);
						if (run || runFailure?.taskId !== task || !canContinue(runFailure.reason)) return "stale";
						const agent = await tx.doc(AgentDoc, id);
						const current = settings.value;
						if (!current?.known || current.ended || open.closing) return "unavailable";
						const own = current.conversations.get(conversation);
						if (own?.archived) return "unavailable";
						// 选模型后页面和会话进程会先后收到通知。以会话设置为准，避免沿用页面缓存的旧选择。
						const model = own?.model ?? (current.main === conversation ? current.model : undefined);
						if (
							!agent.model ||
							(model &&
								(agent.model.provider !== model.provider ||
									agent.model.modelId !== model.model ||
									(agent.thinkingLevel ?? "off") !== model.thinking))
						)
							return "model";
						await chat.admit(tx, { type: "continue" });
						return "started";
					}, ctx);
				},
			};
		},
		{ admit: admitBySessionAccess(ContinueRun) },
	);
});
