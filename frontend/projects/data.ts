import { fetchJson } from "../../web/lib/api.js";

export type Paper = {
  id: string;
  title: string;
  pages: number;
  pdf: boolean;
  chunks: number;
};
export type Entry = { id: string; name: string };
export type Thread = Entry & { space_id?: string | null };
export type Ref = { doc: string; page: number; text: string; chunk?: string };
export type Note = {
  id: string;
  doc: string;
  page: number;
  quote: string;
  offset?: number;
  text: string;
};
export type Box = [number, number, number, number];
export type Cell = {
  checks?: { text: string; status: string; missing: string[] }[];
  id: string;
  text: string;
  mode:
    | "manual"
    | "model"
    | "excerpt"
    | "empty"
    | "unverified"
    | "task"
    | "discussion";
  refs: Ref[];
};
export type TaskKind = "matrix" | "report" | "tables";
export type Message = Cell & {
  kind?: TaskKind;
  question: string;
  docs: string[];
  context: string;
};
export type State = {
  model: string | null;
  projects: Thread[];
  spaces: Entry[];
  papers: Paper[];
  id: string;
  docs: string[];
  notes: Note[];
  columns: Entry[];
  cells: Record<string, Record<string, Cell>>;
  messages: Message[];
};
export const modes = {
  task: "任务",
  discussion: "自由讨论",
  manual: "手动编辑",
  model: "模型提取",
  excerpt: "原文摘录",
  empty: "无匹配",
  unverified: "待核验",
};
export {
  route,
  readRoute,
  newThreadLink,
  draftSpace,
} from "../../web/lib/project-routes.js";
export const getState = (id: string): Promise<State> =>
  fetchJson(
    "/api/v1/projects?project=" + encodeURIComponent(id),
  ) as Promise<State>;
export const post = (path: string, data: object) =>
  fetchJson("/api/v1/projects" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }) as Promise<{ id: string }>;
export type Jump = (
  doc: string,
  page?: number,
  passage?: string,
  answerId?: string,
  box?: Box,
) => void;
export function paperTitle(state: State, id: string) {
  return state.papers.find((p) => p.id === id)?.title || id;
}
export function progress(id: string, doc: string) {
  return "research.page." + id + "." + doc;
}
export function lastPage(id: string, doc: string) {
  return Number(localStorage.getItem(progress(id, doc))) || 1;
}
