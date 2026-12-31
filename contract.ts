import { int, method, obj, oneOf, Session, SessionId } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { resume } from "./plugin.ts";

// 停止只结束当前运行，原问题仍可回答。供应商的报错文案不参与判断。
export function canContinue(reason: string): boolean {
	return reason !== "reset" && reason !== "nothing_to_answer";
}

export const ContinueRun = resume.remote("run", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		resume: method(obj({ task: int({ min: 1 }) }), oneOf("started", "stale", "model", "unavailable")),
	},
	ticks: { send: { gives: ["resume"] } },
});
