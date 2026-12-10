import { getAllTags, ItemView, Notice, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import {
	buildHeatmap,
	countByKind,
	dayKey,
	filterEvents,
	groupByDay,
	listFolders,
	matchesFolder,
	periodRange,
	shiftAnchor,
	startOfDay,
} from "./aggregate";
import type ActivityTimelinePlugin from "./main";
import type { ActivityEvent, CustomFilter, EventKind, Period, TaskKind } from "./types";
import { ALL_KINDS, TASK_KIND_EVENTS } from "./types";
import { formatDay, formatFullDay, formatMonth, Handlers, render, ViewModel } from "./ui";

export const VIEW_TYPE = "activity-timeline-view";

const HEAT_WEEKS = 10;
const DAYS_PER_PAGE = 30;
const QUERY_DEBOUNCE_MS = 200;

interface Term {
	tag?: string;
	key?: string;
	value?: string;
	text?: string;
}

interface NoteMeta {
	tags: string[];
	props: Map<string, string>;
}

/** `#tag`, `key: value`, `key:` or plain text. Terms are combined with AND. */
export function parseQuery(query: string): Term[] {
	return query
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((tok) => {
			if (tok.startsWith("#") && tok.length > 1) return { tag: tok.slice(1).toLowerCase() };
			const i = tok.indexOf(":");
			if (i > 0) {
				return { key: tok.slice(0, i).toLowerCase(), value: tok.slice(i + 1).toLowerCase() };
			}
			return { text: tok.toLowerCase() };
		});
}

export class TimelineView extends ItemView {
	private period: Period = "week";
	private anchor = startOfDay(new Date());
	private selected = new Set<EventKind>(ALL_KINDS);
	private taskKinds: TaskKind[] = ["completed", "killed", "added"];
	private custom = new Set<string>();
	private query = "";
	private folder = "";
	private visibleDays = DAYS_PER_PAGE;
	private root!: HTMLElement;
	private refreshTimer: number | null = null;
	private queryTimer: number | null = null;
	private metaCache = new Map<string, NoteMeta>();

	constructor(leaf: WorkspaceLeaf, private plugin: ActivityTimelinePlugin) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE;
	}

	getDisplayText(): string {
		return "Activity timeline";
	}

	getIcon(): string {
		return "history";
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass("at-view");
		this.root = this.contentEl.createDiv({ cls: "at-root" });
		this.register(this.plugin.store.onChange(() => this.scheduleRefresh()));
		this.registerInterval(window.setInterval(() => this.refresh(), 5 * 60_000));
		this.refresh();
		return Promise.resolve();
	}

	onClose(): Promise<void> {
		if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
		if (this.queryTimer !== null) window.clearTimeout(this.queryTimer);
		return Promise.resolve();
	}

	private scheduleRefresh(): void {
		if (this.refreshTimer !== null) return;
		this.refreshTimer = window.setTimeout(() => {
			this.refreshTimer = null;
			this.refresh();
		}, 500);
	}

	refresh(): void {
		this.metaCache.clear();
		const main = this.root.querySelector(".at-main");
		const side = this.root.querySelector(".at-side");
		const scroll = [main?.scrollTop ?? 0, side?.scrollTop ?? 0];
		render(this.root, this.buildModel(), this.handlers, (el, name) => setIcon(el, name));
		const newMain = this.root.querySelector(".at-main");
		const newSide = this.root.querySelector(".at-side");
		if (newMain) newMain.scrollTop = scroll[0];
		if (newSide) newSide.scrollTop = scroll[1];
	}

	/** Selected kinds, with the task sub-filters applied. */
	private kinds(): EventKind[] {
		const tasks = new Set(this.taskKinds.map((k) => TASK_KIND_EVENTS[k]));
		const allTasks = new Set<EventKind>(["task-completed", "task-killed", "task-added"]);
		return [...this.selected].filter((k) => !allTasks.has(k) || tasks.has(k));
	}

	private activeCustom(): CustomFilter[] {
		return this.plugin.settings.customFilters.filter((f) => this.custom.has(f.id) && hasRule(f));
	}

	private metaOf(path: string): NoteMeta {
		const cached = this.metaCache.get(path);
		if (cached) return cached;
		const file = this.app.vault.getAbstractFileByPath(path);
		const cache = file instanceof TFile ? this.app.metadataCache.getFileCache(file) : null;
		const tags = (cache ? getAllTags(cache) ?? [] : []).map((t) => t.replace(/^#/, "").toLowerCase());
		const props = new Map<string, string>();
		for (const [key, value] of Object.entries(cache?.frontmatter ?? {})) {
			if (key === "position") continue;
			props.set(key.toLowerCase(), Array.isArray(value) ? value.join(" ") : String(value));
		}
		const meta = { tags, props };
		this.metaCache.set(path, meta);
		return meta;
	}

	private matchesTerm(term: Term, e: ActivityEvent): boolean {
		if (term.tag) return this.metaOf(e.path).tags.includes(term.tag);
		if (term.key) {
			const value = this.metaOf(e.path).props.get(term.key);
			if (value === undefined) return false;
			return !term.value || value.toLowerCase().includes(term.value);
		}
		if (term.text) return `${e.path} ${e.title}`.toLowerCase().includes(term.text);
		return true;
	}

	private matchesCustom(f: CustomFilter, e: ActivityEvent): boolean {
		const meta = this.metaOf(e.path);
		if (f.tag && !meta.tags.includes(f.tag.replace(/^#/, "").toLowerCase())) return false;
		if (f.folder && !matchesFolder(e.path, f.folder.replace(/^\/+|\/+$/g, ""))) return false;
		if (f.match) {
			const needle = f.match.toLowerCase();
			if (!`${e.path} ${e.title}`.toLowerCase().includes(needle)) return false;
		}
		return true;
	}

	private matcher(): ((e: ActivityEvent) => boolean) | undefined {
		const customs = this.activeCustom();
		const terms = parseQuery(this.query);
		if (!customs.length && !terms.length) return undefined;
		return (e) => customs.every((f) => this.matchesCustom(f, e)) && terms.every((t) => this.matchesTerm(t, e));
	}

	private buildModel(): ViewModel {
		const mondayFirst = this.plugin.settings.weekStartsOnMonday;
		const all = this.plugin.store.all();
		const range = periodRange(this.period, this.anchor, mondayFirst);
		const inRange = filterEvents(all, { from: range.from, to: range.to });
		const kinds = this.kinds();
		const matches = this.matcher();
		const filtered = filterEvents(inRange, { kinds, folder: this.folder, matches });
		const groups = groupByDay(filtered);
		const now = new Date();

		return {
			period: this.period,
			kinds: [...this.selected],
			taskKinds: this.taskKinds,
			custom: this.plugin.settings.customFilters
				.filter(hasRule)
				.map((f) => ({ filter: f, active: this.custom.has(f.id) })),
			query: this.query,
			sidebarHidden: this.plugin.settings.sidebarCollapsed,
			folder: this.folder,
			rangeLabel: this.rangeLabel(range.from, range.to),
			isCurrent: now.getTime() >= range.from && now.getTime() < range.to,
			days: groups.slice(0, this.visibleDays),
			hiddenDays: Math.max(0, groups.length - this.visibleDays),
			totalEvents: filtered.length,
			heat: buildHeatmap(filterEvents(all, { kinds, folder: this.folder, matches }), now, HEAT_WEEKS, mondayFirst),
			heatWeeks: HEAT_WEEKS,
			counts: countByKind(filterEvents(inRange, { folder: this.folder, matches })),
			folders: listFolders(inRange),
			todayKey: dayKey(now),
		};
	}

	private rangeLabel(from: number, to: number): string {
		const start = new Date(from);
		const end = new Date(to - 1);
		switch (this.period) {
			case "day":
				return formatFullDay(start);
			case "week":
				return `${formatDay(start)} – ${formatDay(end)}`;
			case "month":
				return formatMonth(start);
			case "year":
				return String(start.getFullYear());
		}
	}

	private update(fn: () => void): void {
		fn();
		this.visibleDays = DAYS_PER_PAGE;
		this.refresh();
	}

	private handlers: Handlers = {
		setPeriod: (p) =>
			this.update(() => {
				this.period = p;
				this.anchor = startOfDay(new Date());
			}),
		shift: (dir) => this.update(() => (this.anchor = shiftAnchor(this.period, this.anchor, dir))),
		goToday: () => this.update(() => (this.anchor = startOfDay(new Date()))),
		toggleKinds: (kinds) => {
			const allOn = kinds.every((k) => this.selected.has(k));
			for (const k of kinds) {
				if (allOn) this.selected.delete(k);
				else this.selected.add(k);
			}
			this.update(() => undefined);
		},
		toggleTaskKind: (k) =>
			this.update(() => {
				this.taskKinds = this.taskKinds.includes(k) ? this.taskKinds.filter((x) => x !== k) : [...this.taskKinds, k];
			}),
		toggleCustom: (id) =>
			this.update(() => {
				if (this.custom.has(id)) this.custom.delete(id);
				else this.custom.add(id);
			}),
		clearFilters: () =>
			this.update(() => {
				this.selected = new Set(ALL_KINDS);
				this.custom.clear();
				this.query = "";
			}),
		setQuery: (q) => {
			this.query = q;
			if (this.queryTimer !== null) window.clearTimeout(this.queryTimer);
			this.queryTimer = window.setTimeout(() => {
				this.queryTimer = null;
				this.visibleDays = DAYS_PER_PAGE;
				this.refresh();
			}, QUERY_DEBOUNCE_MS);
		},
		openSettings: () => {
			const app = this.app as unknown as {
				commands?: { executeCommandById(id: string): boolean };
				setting?: { open?(): void; openTabById(id: string): void };
			};
			try {
				if (typeof app.setting?.open === "function") {
					app.setting.open();
					app.setting.openTabById(this.plugin.manifest.id);
					return;
				}
				app.commands?.executeCommandById("app:open-settings");
				window.setTimeout(() => app.setting?.openTabById(this.plugin.manifest.id), 50);
			} catch (err) {
				console.error("Activity timeline: could not open the settings tab", err);
			}
		},
		toggleSide: () => {
			this.plugin.settings.sidebarCollapsed = !this.plugin.settings.sidebarCollapsed;
			void this.plugin.saveSettings();
			this.refresh();
		},
		setFolder: (f) => this.update(() => (this.folder = f)),
		pickDay: (d) =>
			this.update(() => {
				this.period = "day";
				this.anchor = startOfDay(d);
			}),
		showMore: () => {
			this.visibleDays += DAYS_PER_PAGE;
			this.refresh();
		},
		openEvent: (e, newPane) => {
			if (e.kind === "note-deleted") {
				new Notice(`${e.path} was deleted`);
				return;
			}
			const file = this.app.vault.getAbstractFileByPath(e.path);
			if (!(file instanceof TFile)) {
				new Notice(`${e.path} no longer exists`);
				return;
			}
			const leaf = this.app.workspace.getLeaf(newPane ? "split" : "tab");
			const eState = e.line ? { line: Math.max(0, e.line - 1) } : undefined;
			void leaf.openFile(file, eState ? { eState } : undefined);
		},
	};
}

function hasRule(f: CustomFilter): boolean {
	return Boolean(f.tag.trim() || f.folder.trim() || f.match.trim());
}
