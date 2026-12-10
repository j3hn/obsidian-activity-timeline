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
import type { ActivityEvent, CustomFilter, EventKind, Group, Period, TaskKind } from "./types";
import { ALL_KINDS, isTaskKind, TASK_KIND_EVENTS } from "./types";
import { formatDay, formatFullDay, formatMonth, Handlers, render, ViewModel } from "./ui";

export const VIEW_TYPE = "activity-timeline-view";

const HEAT_WEEKS = 10;
const DAYS_PER_PAGE = 30;

export class TimelineView extends ItemView {
	private period: Period = "week";
	private anchor = startOfDay(new Date());
	private groups: Group[] = [];
	private taskKinds: TaskKind[] = ["completed", "killed", "added"];
	private custom = new Set<string>();
	private folder = "";
	private visibleDays = DAYS_PER_PAGE;
	private root!: HTMLElement;
	private refreshTimer: number | null = null;
	private tagCache = new Map<string, string[]>();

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
		this.tagCache.clear();
		const main = this.root.querySelector(".at-main");
		const side = this.root.querySelector(".at-side");
		const scroll = [main?.scrollTop ?? 0, side?.scrollTop ?? 0];
		render(this.root, this.buildModel(), this.handlers, (el, name) => setIcon(el, name));
		const newMain = this.root.querySelector(".at-main");
		const newSide = this.root.querySelector(".at-side");
		if (newMain) newMain.scrollTop = scroll[0];
		if (newSide) newSide.scrollTop = scroll[1];
	}

	/** Kinds selected by the chips, with the task sub-filters applied. */
	private kinds(): EventKind[] {
		let kinds: EventKind[];
		const picked = this.groups.filter((g) => g !== "all");
		if (picked.length === 0) {
			kinds = [...ALL_KINDS];
		} else {
			const out = new Set<EventKind>();
			for (const g of picked) {
				for (const k of kindsOfGroup(g)) out.add(k);
			}
			kinds = [...out];
		}
		const tasks = new Set(this.taskKinds.map((k) => TASK_KIND_EVENTS[k]));
		return kinds.filter((k) => !isTaskKind(k) || tasks.has(k));
	}

	private activeCustom(): CustomFilter[] {
		return this.plugin.settings.customFilters.filter((f) => this.custom.has(f.id) && hasRule(f));
	}

	private tagsOf(path: string): string[] {
		const cached = this.tagCache.get(path);
		if (cached) return cached;
		const file = this.app.vault.getAbstractFileByPath(path);
		const cache = file instanceof TFile ? this.app.metadataCache.getFileCache(file) : null;
		const tags = (cache ? getAllTags(cache) ?? [] : []).map((t) => t.replace(/^#/, "").toLowerCase());
		this.tagCache.set(path, tags);
		return tags;
	}

	private matchesCustom(f: CustomFilter, e: ActivityEvent): boolean {
		if (f.tag && !this.tagsOf(e.path).includes(f.tag.replace(/^#/, "").toLowerCase())) return false;
		if (f.folder && !matchesFolder(e.path, f.folder.replace(/^\/+|\/+$/g, ""))) return false;
		if (f.match) {
			const needle = f.match.toLowerCase();
			if (!`${e.path} ${e.title}`.toLowerCase().includes(needle)) return false;
		}
		return true;
	}

	private buildModel(): ViewModel {
		const mondayFirst = this.plugin.settings.weekStartsOnMonday;
		const all = this.plugin.store.all();
		const range = periodRange(this.period, this.anchor, mondayFirst);
		const inRange = filterEvents(all, { from: range.from, to: range.to });
		const kinds = this.kinds();
		const customs = this.activeCustom();
		const matches = customs.length ? (e: ActivityEvent) => customs.every((f) => this.matchesCustom(f, e)) : undefined;
		const filtered = filterEvents(inRange, { kinds, folder: this.folder, matches });
		const groups = groupByDay(filtered);
		const now = new Date();

		return {
			period: this.period,
			groups: this.groups,
			taskKinds: this.taskKinds,
			custom: this.plugin.settings.customFilters
				.filter(hasRule)
				.map((f) => ({ filter: f, active: this.custom.has(f.id) })),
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
		toggleGroup: (g) =>
			this.update(() => {
				if (g === "all") {
					this.groups = [];
					return;
				}
				this.groups = this.groups.includes(g) ? this.groups.filter((x) => x !== g) : [...this.groups, g];
			}),
		toggleTaskKind: (k) =>
			this.update(() => {
				this.taskKinds = this.taskKinds.includes(k)
					? this.taskKinds.filter((x) => x !== k)
					: [...this.taskKinds, k];
			}),
		toggleCustom: (id) =>
			this.update(() => {
				if (this.custom.has(id)) this.custom.delete(id);
				else this.custom.add(id);
			}),
		clearFilters: () =>
			this.update(() => {
				this.groups = [];
				this.custom.clear();
			}),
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

function kindsOfGroup(g: Group): EventKind[] {
	switch (g) {
		case "notes":
			return ["note-created", "note-edited"];
		case "tasks":
			return ["task-completed", "task-killed", "task-added"];
		case "captures":
			return ["capture"];
		case "files":
			return ["file-changed"];
		case "all":
			return ALL_KINDS;
	}
}
