import { test } from "node:test";
import assert from "node:assert/strict";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { applyRow, buildRows, rowKeyForAccel } from "../src/settings-view.ts";
import { effectiveSidebarMode, mergeConfig } from "../src/config.ts";
import { DEFAULT_CONFIG, type CockpitConfig } from "../src/types.ts";
import { renderOpencodeHome, renderSidebar } from "../src/sidebar-render.ts";
import { renderZenStack } from "../src/zen-render.ts";
import { cockpitTuiLocale } from "../src/tui-i18n.ts";

cockpitTuiLocale.setLocale("en");

const theme = {
	fg: (_color: string, text: string) => text,
	bg: (_color: string, text: string) => text,
	bold: (text: string) => text,
	strikethrough: (text: string) => text,
} as Theme;

const opencode = (overrides: Partial<CockpitConfig> = {}): CockpitConfig => ({
	...DEFAULT_CONFIG,
	layout: "opencode",
	...overrides,
});

// 1. effectiveSidebarMode: classic keeps stored mode, opencode forces "on".
test("effectiveSidebarMode keeps classic modes and forces opencode to on", () => {
	for (const mode of ["auto", "on", "off"] as const) {
		const classic = { ...DEFAULT_CONFIG, layout: "classic", sidebar: { ...DEFAULT_CONFIG.sidebar, mode } } as CockpitConfig;
		assert.equal(effectiveSidebarMode(classic), mode, `classic ${mode} passes through`);
	}
	assert.equal(effectiveSidebarMode(opencode({ sidebar: { ...DEFAULT_CONFIG.sidebar, mode: "off" } })), "on");
	assert.equal(effectiveSidebarMode(opencode({ sidebar: { ...DEFAULT_CONFIG.sidebar, mode: "auto" } })), "on");
});

// 2. mergeConfig: a legacy config missing layout/sidebarOpencodeWidth falls back
// to defaults and the sidebar object keeps its three fields (SidebarConfig is
// untouched).
test("mergeConfig fills layout defaults for legacy configs without touching sidebar shape", () => {
	const merged = mergeConfig(DEFAULT_CONFIG, { enabled: false });
	assert.equal(merged.layout, "classic");
	assert.equal(merged.sidebarOpencodeWidth, 42);
	assert.deepEqual(merged.sidebar, { mode: "off", width: 40, density: "comfortable" });
	const clamped = mergeConfig(DEFAULT_CONFIG, { sidebarOpencodeWidth: 99, layout: "opencode" });
	assert.equal(clamped.layout, "opencode");
	assert.equal(clamped.sidebarOpencodeWidth, 44);
	const tooSmall = mergeConfig(DEFAULT_CONFIG, { sidebarOpencodeWidth: 10, layout: "opencode" });
	assert.equal(tooSmall.sidebarOpencodeWidth, 40);
});

// 3. applyRow("layout") toggles the mode and the layout row advertises the next
// value (satisfies the "every cycling row advertises next" invariant).
test("layout row cycles classic/opencode and advertises its next value", () => {
	const row = buildRows(DEFAULT_CONFIG).find((r) => r.key === "layout");
	assert.equal(row?.value, "classic");
	assert.equal(row?.next, "opencode");
	assert.equal(applyRow(DEFAULT_CONFIG, "layout").layout, "opencode");
	assert.equal(applyRow(applyRow(DEFAULT_CONFIG, "layout"), "layout").layout, "classic");
	const after = buildRows(applyRow(DEFAULT_CONFIG, "layout")).find((r) => r.key === "layout");
	assert.equal(after?.value, row?.next, "layout row advertises the value its next press produces");
});

// 4. sidebarMode row passes through unchanged in opencode (forced on, read-only).
test("sidebarMode applyRow is a pass-through in opencode layout", () => {
	const cfg = opencode({ sidebar: { ...DEFAULT_CONFIG.sidebar, mode: "off" } });
	assert.deepEqual(applyRow(cfg, "sidebarMode"), cfg, "opencode never mutates sidebar.mode from the panel");
});

// 5. sidebarMode row displays the effective "on" value in opencode.
test("sidebarMode row shows effective on in opencode layout", () => {
	const cfg = opencode({ sidebar: { ...DEFAULT_CONFIG.sidebar, mode: "off" } });
	const row = buildRows(cfg).find((r) => r.key === "sidebarMode");
	assert.equal(row?.value, "on");
	assert.equal(row?.next, "on");
});

// 6. opencode absorbs the agent roster into the zen stack: the stack widget
// render closure must feed [] when opencode is active (the agent gate). We
// cannot import the inline closure, so assert the gate expression is present
// and includes the opencode branch via the source-text contract used elsewhere.
test("agent widget gate absorbs the roster under opencode layout", async () => {
	const { readFileSync } = await import("node:fs");
	const source = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
	assert.match(
		source,
		/getAgents: \(\) => config\.stackStyle === "zen" \|\| config\.layout === "opencode" \|\| sessionUi\.mode === "window" \? \[\] : agents\.snapshot\(\)/,
	);
});

// 7. Empty-state alignment with zen: opencode renders the centered hint only
// when renderZenStack is silent; a maestro workflow keeps the zen MISSION rows.
test("opencode empty-state defers to zen presence", () => {
	const emptyInput = {
		maestro: undefined,
		todos: [],
		agents: [],
		jobs: [],
		config: { icons: { mode: "auto" as const }, staticMode: false, todoExpanded: false },
		width: 60,
		theme,
		now: 0,
	};
	assert.deepEqual(renderZenStack(emptyInput), []);
	assert.equal(renderOpencodeHome(60, theme).length, 1, "empty zen state -> centered hint row");
});

// 8. renderOpencodeHome returns a single horizontally-centered line.
test("renderOpencodeHome centers a single prompt line", () => {
	const rows = renderOpencodeHome(60, theme);
	assert.equal(rows.length, 1);
	assert.ok(rows[0]!.trim().length > 0, "the row carries text");
	// Leading spaces center the prompt within the content width; the row does
	// not pad to full width (only the horizontal centering matters).
	assert.ok(rows[0]!.startsWith(" "), "centered with leading space");
	assert.ok(visibleWidth(rows[0]!) <= 60, "fits the content width");
});

// 9. opencode Status row: buildSections appends a required Status group when a
// statusLine is present, and it survives composeByPriority height pressure.
test("opencode sidebar pins a required Status row that survives height pressure", () => {
	const input = {
		maestro: undefined,
		todos: [] as never[],
		agents: [] as never[],
		jobs: [] as never[],
		config: { sidebar: { ...DEFAULT_CONFIG.sidebar, mode: "off" as const }, icons: { mode: "auto" as const }, staticMode: false },
		width: 40,
		height: 2,
		theme,
		now: 0,
		layout: "opencode" as const,
		statusLine: "gpt-5.6 · working",
	};
	const lines = renderSidebar(input);
	assert.ok(lines.some((l) => l.includes("gpt-5.6")), "status line present even at height 2");
});

// 10. Narrow terminal: opencode effective mode "on" with dockEffectiveVisible
// false resolves to widgets (the split-pane width gate degrades to widgets).
test("opencode degrades to widgets on a narrow terminal via the surface state", async () => {
	const { resolveCockpitSurfaceState } = await import("../src/index.ts");
	// opencode effective mode is "on"; a hidden dock (narrow) => widgets, not dock.
	assert.equal(resolveCockpitSurfaceState(true, "on", false), "widgets");
	assert.equal(resolveCockpitSurfaceState(true, "on", true), "dock");
});

// 11. accel "0" reaches the layout row and all accels stay unique.
test("layout row is reachable via the 0 accel and accels stay unique", () => {
	const rows = buildRows(DEFAULT_CONFIG);
	assert.equal(rowKeyForAccel(rows, "0"), "layout");
	const nonEmpty = rows.filter((r) => r.accel);
	assert.equal(new Set(nonEmpty.map((r) => r.accel)).size, nonEmpty.length);
});
