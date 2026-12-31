import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after, before } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	person,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { ContinueRun, canContinue } from "../contract.ts";
import pkg from "../package.json" with { type: "json" };

let dir;
let plugin;
let provider;
before(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-continue-"));
	plugin = join(dir, pkg.name);
	provider = join(dir, "test-provider");
	await mkdir(plugin);
	for (const file of ["package.json", "README.md", "LICENSE", ...pkg.files]) {
		await cp(resolve(import.meta.dirname, "..", file), join(plugin, file));
	}
	await cp(TEST_MODEL_PROVIDER, provider, { recursive: true });
	await copyFile(join(import.meta.dirname, "provider.ts"), join(provider, "worker.ts"));
});
after(async () => {
	if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

const button = "[data-continue-run]";
const final = '[data-transcript-answer="final"]';
async function session(t, prompt) {
	const page = await openPage(
		{
			plugins: [plugin],
			shipped: [provider],
			leaveOut: process.platform === "win32" ? ["ssh"] : [],
			as: owner,
			viewport: DESKTOP,
			colorScheme: "dark",
		},
		context,
	);
	t.after(() => page.close(context));
	const { server, as, browser: b } = page;
	const { pi } = await thingsStore(server.host, context);
	const id = await testModelProvider(server, { workspace: pi, by: as }, context);
	const model = prompt === "no-model" ? null : { provider: id, model: ids.model("faux-1"), thinking: "off" };
	const { workspace } = await server.host.root(
		async (ctx) =>
			makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{
					name: "Continue",
					workspace: pi,
					input: { model },
					by: { kind: "person", person: as.person },
				},
				ctx,
			),
		context,
	);
	await page.open(`/w/${pi}/${workspace}`);
	await b.settled("[data-message]");
	assert.equal(await b.evaluate(`!!document.querySelector('${button}')`), false);
	await b.type("[data-message]", prompt);
	await b.enter();
	return { b, workspace, target: { session: sessionOf(workspace), conversation: ROOT_CONVERSATION }, server, as };
}

// 模型选择器会先显示刚选的模型，等会话进程实际应用后再点继续。
async function waitForModel({ server, as, target }, name) {
	const client = await server.client(as, context);
	await client.root(async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, target), "read");
		await until(feed.view, (view) => view?.docs["pi.agent"]?.model?.modelId === name, ctx);
	}, context);
}

async function expectAnswer({ b, server }, text) {
	const answered = `Array.from(document.querySelectorAll('${final}')).some(el => el.textContent.includes('${text}'))`;
	await b.wait(`${answered} || document.querySelector('${button}')?.nextElementSibling`);
	assert.ok(await b.evaluate(answered), await b.evaluate("document.body.innerText"));
	assert.equal(await b.evaluate(`document.querySelectorAll('[data-transcript-user]').length`), 1);
	assert.equal(await b.evaluate(`!!document.querySelector('${button}')`), false);
	assert.deepEqual(b.errors, []);
	assert.deepEqual(server.errors, []);
}

test("不同失败原因的继续条件", () => {
	for (const reason of [
		"model_error",
		"no_model",
		"interrupted",
		"aborted",
		"restart_limit",
		"turn_limit",
		"faulted",
		"orphaned",
	])
		assert.ok(canContinue(reason));
	for (const reason of ["reset", "nothing_to_answer"]) assert.ok(!canContinue(reason));
});

test("工具执行后额度耗尽：刷新、换模型、连点继续，保留工具结果和草稿", async (t) => {
	const chat = await session(t, "tool-case");
	const { b } = chat;
	await b.settled(button);
	await b.reload();
	await b.settled(button);
	const box = await b.box(button);
	assert.ok(box.y + box.height <= (await b.box("[data-composer-field]")).y);
	assert.ok(await b.evaluate(`document.querySelector('${button}').parentElement.innerText.includes(':')`));
	if (process.env.CONTINUE_SHOT) await b.screenshot(process.env.CONTINUE_SHOT);
	await b.click("[data-providers-model-trigger]");
	await b.click('[data-providers-model="faux-thinking"]');
	await waitForModel(chat, "faux-thinking");
	await b.type("[data-message]", "draft only");
	await b.evaluate(`{const el = document.querySelector('${button}'); el.click(); el.click();}`);
	await expectAnswer(chat, "answered faux-thinking users=1 tools=1 saved=true");
	assert.ok(await b.evaluate(`document.querySelector('[data-message]').textContent.includes('draft only')`));
});

test("输出中途断网：多端并发只继续一次，旧按钮失效，手机重试时模型看不到半截回答", async (t) => {
	const chat = await session(t, "network-case");
	const { b, server, as, target } = chat;
	await b.settled(button);
	await b.wait(`document.querySelector('${final}')?.textContent.includes('partial-fragment')`);
	const viewer = await person(server, { name: "Visitor", in: [chat.workspace], role: "viewer" }, context);
	const guest = await server.client(viewer, context);
	await guest.root(async (ctx) => {
		assert.ok(withTicks(await ctx.get(AgentConversation, target), "read"));
		assert.equal(withTicks(await ctx.get(ContinueRun, target), "send"), undefined);
	}, context);
	const client = await server.client(as, context);
	const other = await server.client(as, context);
	await client.root(async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, target), "read");
		const getFailure = (view) => view?.docs["pi.live"]?.runFailure;
		const { taskId: task } = getFailure(await until(feed.view, (v) => !!getFailure(v), ctx));
		const send = withTicks(await ctx.get(ContinueRun, target), "send");
		const retry = () => send.resume({ task }, ctx);
		await other.root(async (second) => {
			const another = withTicks(await second.get(ContinueRun, target), "send");
			const results = await Promise.all([retry(), another.resume({ task }, second)]);
			assert.deepEqual(results.sort(), ["stale", "started"]);
		}, context);
		await until(feed.view, (v) => getFailure(v)?.detail?.includes("Unexpected provider fault"), ctx);
		assert.equal(await retry(), "stale");
	}, context);
	await b.size(PHONE);
	await b.settled(button);
	await b.click(button);
	await expectAnswer(chat, "answered faux-1 users=1 tools=0");
});

test("未选择模型：选好后能回答原问题", async (t) => {
	const chat = await session(t, "no-model");
	const { b } = chat;
	await b.wait(`document.querySelector('${button}')?.disabled`);
	await b.click("[data-providers-model-trigger]");
	await b.click('[data-providers-model="faux-1"]');
	await waitForModel(chat, "faux-1");
	await b.wait(`document.querySelector('${button}')?.disabled === false`);
	await b.click(button);
	await expectAnswer(chat, "answered faux-1 users=1 tools=0");
});

test("工具执行后双按 Esc，再次点停止：只有最新停止标记能继续，工具结果和草稿保留", async (t) => {
	const chat = await session(t, "escape-case");
	const { b } = chat;
	const marker = '[data-transcript-marker="stopped"]';
	const inline = `${marker} ${button}`;
	await b.wait(`document.querySelector('[data-transcript-answer]')?.textContent.includes('fragment-1')`);
	await b.click("[data-message]");
	await b.escape();
	await b.escape();
	await b.settled(inline);
	if (process.env.STOP_SHOT) await b.screenshot(process.env.STOP_SHOT);
	await b.reload();
	await b.click(inline);
	await b.wait(`document.querySelector('[data-transcript]')?.textContent.includes('fragment-2')`);
	assert.equal(await b.evaluate(`!!document.querySelector('${button}')`), false);
	await b.click("[data-composer-stop]");
	await b.wait(`document.querySelectorAll('${marker}').length === 2`);
	await b.size(PHONE);
	await b.settled(inline);
	assert.equal(await b.evaluate(`document.querySelectorAll('${button}').length`), 1);
	assert.ok(await b.evaluate(`!!document.querySelectorAll('${marker}')[1].querySelector('${button}')`));
	await b.type("[data-message]", "unsent draft");
	await b.click(inline);
	await expectAnswer(chat, "answered faux-1 users=1 tools=1 saved=true");
	assert.ok(await b.evaluate(`document.querySelector('[data-message]').textContent.includes('unsent draft')`));
});

test("模型还没输出就点停止：没有停止标记时在输入框上方继续", async (t) => {
	const chat = await session(t, "stop-case");
	const { b } = chat;
	await b.settled("[data-composer-stop]");
	assert.equal(await b.evaluate(`!!document.querySelector('${button}')`), false);
	await b.click("[data-composer-stop]");
	await b.settled(`[data-main-foot] ${button}`);
	assert.equal(await b.evaluate(`!!document.querySelector('[data-transcript-marker="stopped"]')`), false);
	await b.click("[data-providers-model-trigger]");
	await b.click('[data-providers-model="faux-thinking"]');
	await waitForModel(chat, "faux-thinking");
	await b.click(button);
	await expectAnswer(chat, "answered faux-thinking users=1 tools=0");
});
