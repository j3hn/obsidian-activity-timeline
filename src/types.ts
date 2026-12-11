export type EventKind =
	| "note-created"
	| "note-edited"
	| "note-deleted"
	| "capture"
	| "task-completed"
	| "task-killed"
	| "task-added"
	| "file-changed";

export type Origin = "live" | "git";

export interface ActivityEvent {
	id: string;
	ts: number;
	kind: EventKind;
	path: string;
	/** Note title, or the cleaned task text for task events. */
	title: string;
	origin: Origin;
	/** Number of changed non-blank lines (added + removed). */
	changes?: number;
	/** Up to two cleaned lines of changed text. */
	excerpt?: string[];
	/** 1-based line in the new version, used to jump into the note. */
	line?: number;
	/** Capture rule name. */
	source?: string;
	/** Capture rule icon (lucide name). */
	icon?: string;
	/** Normalized task key, used to match and deduplicate task events. */
	task?: string;
	/** Task status character before and after. */
	from?: string;
	to?: string;
	/** For file-changed: the file was created, not edited. */
	created?: boolean;
	/** Reconstructed from file dates, not from a commit or a live edit. */
	approx?: boolean;
}

export interface CaptureRule {
	name: string;
	/** Path prefix. `*` matches within one path segment. */
	pattern: string;
	/** Lucide icon name. */
	icon: string;
}

/** A user-defined filter shown next to All / Notes / Tasks. */
export interface CustomFilter {
	id: string;
	name: string;
	/** Tag without the leading #, for example project/website. Empty matches everything. */
	tag: string;
	/** Folder prefix. */
	folder: string;
	/** Case-insensitive text that the path or title must contain. */
	match: string;
	/** Lucide icon name. */
	icon: string;
}

export interface ActivitySettings {
	groupSeconds: number;
	mergeMinutes: number;
	excludedFolders: string[];
	fileExtensions: string[];
	captureRules: CaptureRule[];
	gitEnabled: boolean;
	gitPath: string;
	/** Ref to read history from, for example HEAD or origin/main. */
	gitRef: string;
	/** Run `git fetch` before each import. */
	gitFetch: boolean;
	gitBackfillDays: number;
	gitMaxFilesPerCommit: number;
	weekStartsOnMonday: boolean;
	/** Keep notes in memory so changes made outside the editor can be diffed. */
	preloadNotes: boolean;
	/** Record a task-added event when a new open task appears. */
	openTaskEvents: boolean;
	/** The right-hand sidebar is hidden. */
	sidebarCollapsed: boolean;
	/** Extra filter chips the user defined. */
	customFilters: CustomFilter[];
	/** Commit time (ms) up to which git history has been imported. */
	gitImportedUntil: number;
}

export const DEFAULT_SETTINGS: ActivitySettings = {
	groupSeconds: 60,
	mergeMinutes: 30,
	excludedFolders: [".trash"],
	fileExtensions: ["canvas", "base", "css"],
	captureRules: [],
	gitEnabled: true,
	gitPath: "git",
	gitRef: "HEAD",
	gitFetch: false,
	gitBackfillDays: 365,
	gitMaxFilesPerCommit: 300,
	weekStartsOnMonday: true,
	preloadNotes: true,
	openTaskEvents: true,
	sidebarCollapsed: false,
	customFilters: [],
	gitImportedUntil: 0,
};

export type Period = "day" | "week" | "month" | "year";
export type Group = "all" | "notes" | "tasks" | "captures" | "files";
/** Which task outcomes the Tasks filter shows. */
export type TaskKind = "completed" | "killed" | "added";

export const GROUP_KINDS: Record<Group, EventKind[] | null> = {
	all: null,
	notes: ["note-created", "note-edited", "note-deleted"],
	tasks: ["task-completed", "task-killed", "task-added"],
	captures: ["capture"],
	files: ["file-changed"],
};

export const TASK_KIND_EVENTS: Record<TaskKind, EventKind> = {
	completed: "task-completed",
	killed: "task-killed",
	added: "task-added",
};

export const ALL_KINDS: EventKind[] = [
	"note-created",
	"note-edited",
	"note-deleted",
	"capture",
	"task-completed",
	"task-killed",
	"task-added",
	"file-changed",
];

export function isTaskKind(kind: EventKind): boolean {
	return kind === "task-completed" || kind === "task-killed" || kind === "task-added";
}
