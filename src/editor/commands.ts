/** Formatting shortcuts, image paste/drop and [[ link completion. */
import { EditorSelection } from "@codemirror/state";
import { Direction, EditorView, type KeyBinding } from "@codemirror/view";
import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { getContext } from "./context";

/** Wraps (or unwraps) every selection with `mark` on both sides. */
function toggleWrap(mark: string) {
  return (view: EditorView) => {
    const { state } = view;
    const tr = state.changeByRange((range) => {
      const n = mark.length;
      const before = state.sliceDoc(range.from - n, range.from);
      const after = state.sliceDoc(range.to, range.to + n);
      if (before === mark && after === mark) {
        return {
          changes: [
            { from: range.from - n, to: range.from, insert: "" },
            { from: range.to, to: range.to + n, insert: "" },
          ],
          range: EditorSelection.range(range.from - n, range.to - n),
        };
      }
      return {
        changes: [
          { from: range.from, insert: mark },
          { from: range.to, insert: mark },
        ],
        range: EditorSelection.range(range.from + n, range.to + n),
      };
    });
    view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input" }));
    return true;
  };
}

function insertLink(view: EditorView) {
  const { state } = view;
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to) || "link";
    const insert = `[${text}](https://)`;
    const urlFrom = range.from + text.length + 3;
    return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.range(urlFrom, urlFrom + 8) };
  });
  view.dispatch(tr);
  return true;
}

export const formattingKeymap: KeyBinding[] = [
  { key: "Mod-b", run: toggleWrap("**") },
  { key: "Mod-i", run: toggleWrap("*") },
  { key: "Mod-Shift-x", run: toggleWrap("~~") },
  { key: "Mod-k", run: insertLink },
];

// ---- line start / end -------------------------------------------------------------------

/**
 * The logical start or end of the screen row holding `pos` (a long line wraps into several
 * rows). Logical, not visual: in a Hebrew line that ends with an English word, the visual
 * left edge is the *start* of that word, which is why CodeMirror's default ⌘← stopped there.
 */
export function rowBoundary(view: EditorView, pos: number, assoc: number, toEnd: boolean): number {
  const line = view.state.doc.lineAt(pos);
  const here = view.coordsAtPos(pos, assoc < 0 ? -1 : 1);
  if (!here) return toEnd ? line.to : line.from;
  const sameRow = (p: number) => {
    const c = view.coordsAtPos(p, toEnd ? -1 : 1);
    return !!c && Math.abs(c.top - here.top) < 2;
  };
  if (toEnd) {
    if (sameRow(line.to)) return line.to;
    // Rows hold consecutive stretches of the line, so search for the last position on this row.
    let lo = pos;
    let hi = line.to;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (sameRow(mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
  if (sameRow(line.from)) return line.from;
  let lo = line.from;
  let hi = pos;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (sameRow(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * Moves (or extends the selection) to the start/end of the row. `side` "left"/"right" follow
 * the line's direction like a Mac text field: in a right-to-left line ⌘← goes to the end.
 * "start"/"end" (Home/End) are logical regardless of direction.
 */
function lineEdge(side: "left" | "right" | "start" | "end", extend: boolean) {
  return (view: EditorView) => {
    const ranges = view.state.selection.ranges.map((r) => {
      const rtl = view.textDirectionAt(r.head) === Direction.RTL;
      const toEnd = side === "end" || (side === "right" && !rtl) || (side === "left" && rtl);
      const pos = rowBoundary(view, r.head, r.assoc, toEnd);
      return extend ? EditorSelection.range(r.anchor, pos) : EditorSelection.cursor(pos, toEnd ? -1 : 1);
    });
    view.dispatch({ selection: EditorSelection.create(ranges, view.state.selection.mainIndex), scrollIntoView: true, userEvent: "select" });
    return true;
  };
}

/** ⌘← / ⌘→ (Mac) and Home / End: line start/end that works in Hebrew and mixed lines. */
export const lineEdgeKeymap: KeyBinding[] = [
  { mac: "Cmd-ArrowLeft", run: lineEdge("left", false), shift: lineEdge("left", true), preventDefault: true },
  { mac: "Cmd-ArrowRight", run: lineEdge("right", false), shift: lineEdge("right", true), preventDefault: true },
  { key: "Home", run: lineEdge("start", false), shift: lineEdge("start", true), preventDefault: true },
  { key: "End", run: lineEdge("end", false), shift: lineEdge("end", true), preventDefault: true },
];

function imageFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
}

async function insertImages(view: EditorView, files: File[], pos: number | null) {
  const ctx = getContext(view.state);
  const parts: string[] = [];
  for (const f of files) {
    try {
      const md = await ctx.saveImage(f);
      if (md) parts.push(md);
    } catch (e) {
      console.error("could not store image", e);
    }
  }
  if (!parts.length) return;
  const insert = parts.join("\n");
  if (pos === null) view.dispatch(view.state.replaceSelection(insert));
  else view.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length } });
}

/** Pasting or dropping image files stores them and inserts an embed. */
export const imagePaste = EditorView.domEventHandlers({
  paste(e, view) {
    const files = imageFiles(e.clipboardData?.files);
    if (!files.length) return false;
    e.preventDefault();
    void insertImages(view, files, null);
    return true;
  },
  drop(e, view) {
    const files = imageFiles(e.dataTransfer?.files);
    if (!files.length) return false;
    e.preventDefault();
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
    void insertImages(view, files, pos);
    return true;
  },
});

/** `[[` completes note names and rooms (by title or label), `[[Note#` completes its headings. */
export function wikiLinkCompletion(context: CompletionContext): CompletionResult | null {
  const before = context.matchBefore(/!?\[\[[^[\]\n]*$/);
  if (!before) return null;
  const ctx = getContext(context.state);
  const start = before.text.indexOf("[[") + 2;
  const typed = before.text.slice(start);
  const after = context.state.sliceDoc(context.pos, context.pos + 2);
  const close = after === "]]" ? "" : "]]";
  const hash = typed.indexOf("#");
  if (hash !== -1) {
    const target = typed.slice(0, hash);
    return {
      from: before.from + start + hash + 1,
      options: ctx.headingCompletions(target).map((c) => ({ label: c.label, detail: c.detail, apply: c.label + close })),
      validFor: /^[^[\]\n#|]*$/,
    };
  }
  // Playlists and ambiences replace the whole `[[...` with a markdown link.
  const playlists = ctx.musicCompletions().map((p) => ({
    label: `${p.icon} ${p.name}`,
    detail: p.detail,
    type: "music",
    boost: -1,
    apply: (view: EditorView, _c: unknown, _from: number, to: number) => {
      const end = to + (close ? 0 : 2);
      view.dispatch({
        changes: { from: before.from, to: end, insert: p.markdown },
        selection: { anchor: before.from + p.markdown.length },
        userEvent: "input.complete",
      });
    },
  }));
  return {
    from: before.from + start,
    options: [
      ...ctx.linkCompletions().map((c) => ({ label: c.label, displayLabel: c.displayLabel, detail: c.detail, boost: c.boost, apply: (c.insert ?? c.label) + close })),
      ...playlists,
    ],
    validFor: /^[^[\]\n#|]*$/,
  };
}
