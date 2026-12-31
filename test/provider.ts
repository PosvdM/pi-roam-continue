// 仅覆盖临时测试目录下的模拟供应商。失败由请求顺序控制，不访问真实模型。
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { fauxAssistantMessage as answer, fauxProvider, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { HarnessSettings, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { FAUX_PROVIDER, FauxModelProvider } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, FauxModelProvider);
	self.contribute(HarnessSettings, { retry: { enabled: false } });
	self.contribute(ModelProviderCode, [{ kind: FauxModelProvider.name, load: async () => provider() }]);
});

const fail = (errorMessage: string) => answer("", { stopReason: "error", errorMessage });
function provider() {
	const faux = fauxProvider({ provider: FAUX_PROVIDER });
	let attempts = 0;
	return {
		...faux.provider,
		streamSimple(model, context, options) {
			const users = context.messages.filter((m) => m.role === "user");
			const tools = context.messages.filter((m) => m.role === "toolResult");
			const text = JSON.stringify(users);
			const escapeCase = text.includes("escape-case");
			if (escapeCase && tools.length && attempts < 2) {
				// 等浏览器中断流式回答。两次用不同的开头，便于分辨新旧停止标记。
				const slow = fauxProvider({ provider: FAUX_PROVIDER, tokensPerSecond: 40 });
				slow.setResponses([answer(`fragment-${++attempts} ${"streaming ".repeat(1000)}`)]);
				return slow.provider.streamSimple(model, context, options);
			}
			const outcome = () => {
				if (text.includes("tool-case") || escapeCase) {
					if (!tools.length)
						return answer(fauxToolCall("codemode", { code: 'return "checkpoint"' }), { stopReason: "toolUse" });
					if (escapeCase && JSON.stringify(context.messages).includes("fragment-"))
						return answer("unexpected partial context");
					if (!escapeCase && model.id === "faux-1")
						return fail('API error (429): {"code":"insufficient_quota","resets_at":1798595525}');
				} else if (text.includes("network-case")) {
					attempts++;
					if (attempts === 1)
						return answer("partial-fragment", { stopReason: "error", errorMessage: "Network connection lost" });
					if (JSON.stringify(context.messages).includes("partial-fragment"))
						return answer("unexpected partial context");
					if (attempts === 2) return fail("Unexpected provider fault");
				} else if (text.includes("stop-case") && model.id === "faux-1") {
					return async () => {
						await new Promise((resolve) => {
							if (options.signal.aborted) resolve(undefined);
							else options.signal.addEventListener("abort", resolve, { once: true });
						});
						return answer("", { stopReason: "aborted" });
					};
				}
				const saved = tools.some((m) => !m.isError && JSON.stringify(m.content).includes("checkpoint"));
				return answer(`answered ${model.id} users=${users.length} tools=${tools.length} saved=${saved}`);
			};
			faux.setResponses([outcome()]);
			return faux.provider.streamSimple(model, context, options);
		},
	};
}
