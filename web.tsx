import { Button, Marker } from "@earendil-works/elanor-react";
import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ConversationView,
	createPortal,
	ErrorLine,
	type LiveState,
	RefreshIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef, useState } from "react";
import { ContinueRun, canContinue } from "./contract.ts";
import { resume } from "./plugin.ts";
import styles from "./web.module.css";

const messages = resume.messages({
	en: {
		label: "Continue",
		tip: "Continue using the conversation and tool results without sending a new message",
		quota: (at: string) => `Quota reset: ${at}`,
		model: "Check your model selection and try again.",
		stale: "The conversation has moved on. Check the latest reply.",
		unavailable: "This conversation is unavailable. Reopen it and try again.",
	},
	"zh-Hans": {
		label: "继续",
		tip: "根据已有对话和工具结果继续，不发送新消息",
		quota: (at: string) => `额度重置时间：${at}`,
		model: "模型选择尚未生效，请确认模型后重试。",
		stale: "对话已有变化，请查看最新回复。",
		unavailable: "暂时无法继续，请重新打开对话后重试。",
	},
});

type Target = { session: SessionId; conversation: ConversationKey };
type Failure = NonNullable<LiveState["runFailure"]>;

function ContinuePart({ where: { session, conversation } }: ComposerButtonProps) {
	const target = session && conversation ? { session, conversation } : undefined;
	const feed = useHeld(AgentConversation, target, ["view"]);
	if (!target || feed.kind !== "ready" || !feed.held.can.send) return null;
	const view = feed.held.data.view as ConversationView | null;
	const live = view?.docs["pi.live"] as LiveState | undefined;
	const failure = live?.runFailure;
	if (live?.run || !failure || !canContinue(failure.reason)) return null;
	// 连续两次停止时，最新一轮可能还没输出，不能借用上一轮的停止标记。
	const stopped =
		failure.reason === "aborted" &&
		view?.entries.findLast((entry) => {
			const message = entry.model?.[0];
			return entry.byTaskId === failure.taskId && message?.role === "assistant" && message.stopReason === "aborted";
		});
	return (
		<ContinueButton
			key={`${session}:${conversation}:${failure.taskId}`}
			target={target}
			failure={failure}
			stoppedEntry={stopped ? stopped.id : undefined}
		/>
	);
}

// 停止标记可能比输入框晚挂载。只在当前输入框所属的对话面板内查找。
function useStoppedMarker(dock: Element | null, conversation: ConversationKey, entry: number | undefined) {
	const [marker, setMarker] = useState<Element | null>(null);
	useLayoutEffect(() => {
		const pane = dock?.closest("[data-attach-drop]");
		if (!pane || entry === undefined) {
			setMarker(null);
			return;
		}
		const selector = `[data-transcript="${CSS.escape(conversation)}"] [data-row-key="stop:${entry}"] [data-transcript-marker="stopped"]`;
		const sync = () => setMarker(pane.querySelector(selector));
		sync();
		const observer = new MutationObserver(sync);
		observer.observe(pane, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, [dock, conversation, entry]);
	return marker;
}

// 只显示报错里给出的绝对时间。重新打开旧对话时，剩余秒数已经不准。
function quotaTime(failure: Failure) {
	if (failure.reason !== "model_error") return;
	const seconds = /"resets_at":\s*(\d{10})\b/.exec(failure.detail ?? "")?.[1];
	if (!seconds) return;
	return new Date(Number(seconds) * 1000).toLocaleString(undefined, {
		month: "numeric",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	});
}

function ContinueButton({
	target,
	failure,
	stoppedEntry,
}: {
	target: Target;
	failure: Failure;
	stoppedEntry: number | undefined;
}) {
	const { t } = useMessages(messages);
	const choice = useHeld(ConversationChoice, target, ["model", "archived"]);
	const hold = useHeld(ContinueRun, target, []);
	const send = hold.kind === "ready" ? hold.held.can.send : undefined;
	const action = useAction(send);
	const [issue, setIssue] = useState<string>();
	const busy = useRef(false);
	const [dock, setDock] = useState<Element | null>(null);
	const marker = useStoppedMarker(dock, target.conversation, stoppedEntry);
	if (choice.kind !== "ready") return null;
	const { model, archived } = choice.held.data;
	if (archived) return null;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (!send) return null;
	const at = quotaTime(failure);
	const start = async () => {
		if (!model || busy.current) return;
		busy.current = true;
		setIssue(undefined);
		const result = await action.run((ctx) => send.resume({ task: failure.taskId }, ctx));
		busy.current = false;
		if (result.kind === "done" && result.value !== "started") setIssue(t(result.value));
	};
	if (marker) {
		return (
			<>
				{createPortal(
					<Marker.Action
						data-continue-run=""
						aria-label={t("label")}
						title={t("tip")}
						disabled={!model || action.pending}
						onClick={start}
					>
						<span aria-hidden="true">▷ </span>
						{t("label")}
					</Marker.Action>,
					marker,
				)}
				<ErrorLine text={issue ?? action.error} />
			</>
		);
	}
	// 尚未输出就停止时可能没有标记。和其他中断一样，放在输入框上方，找不到时保留在原插槽。
	const bar = (
		<div
			className={styles.bar}
			ref={
				dock
					? undefined
					: (node) => {
							if (node) setDock(node.closest("[data-main-foot]"));
						}
			}
		>
			{at && <span>{t("quota", at)}</span>}
			<Button
				type="button"
				data-continue-run=""
				hierarchy="secondary"
				iconStart={<RefreshIcon />}
				title={t("tip")}
				pending={action.pending}
				disabled={!model}
				onClick={start}
			>
				{t("label")}
			</Button>
			<ErrorLine text={issue ?? action.error} />
		</div>
	);
	return dock ? createPortal(bar, dock) : bar;
}

export default defineFacet((_, self) => {
	self.contribute(Translations, messages.translations);
	composerPart(self, { slot: "below", part: resume.id("button"), component: ContinuePart });
});
