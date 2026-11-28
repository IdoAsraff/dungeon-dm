/**
 * Hovering a [[link]] in a note (or in a rendered table) shows a small read-only preview of
 * its target after a short delay: SRD entries as their stat block or rules text, notes as
 * their text. It goes away as soon as the pointer leaves the link.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { resolveLink } from "./links";
import { useNotes, type DocRef } from "./store";
import { ConditionView, SrdTextView, StatblockView, TextBlocks } from "../rules/StatblockView";
import { baseName } from "../lib/wikiLinks";
import { splitSrdId, srdMonster } from "../rules/srd";

const DELAY_MS = 300;
const WIDTH = 440;
const MAX_HEIGHT = 380;

interface Shown {
  doc: DocRef;
  rect: DOMRect;
}

export function LinkPreview() {
  const [shown, setShown] = useState<Shown | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: HTMLElement | null = null;
    const over = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".cm-editor [data-target]");
      if (el === current) return;
      current = el;
      clearTimeout(timer);
      setShown(null);
      if (!el) return;
      timer = setTimeout(() => {
        const doc = resolveLink(el.dataset.target ?? "");
        if (doc && doc.kind !== "level" && el.isConnected) setShown({ doc, rect: el.getBoundingClientRect() });
      }, DELAY_MS);
    };
    const hide = () => {
      current = null;
      clearTimeout(timer);
      setShown(null);
    };
    const out = (e: MouseEvent) => {
      if (!e.relatedTarget) hide(); // left the window
    };
    document.addEventListener("mouseover", over);
    document.addEventListener("mouseout", out);
    document.addEventListener("mousedown", hide, true);
    window.addEventListener("scroll", hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mouseout", out);
      document.removeEventListener("mousedown", hide, true);
      window.removeEventListener("scroll", hide, true);
    };
  }, []);

  if (!shown) return null;
  const { rect } = shown;
  const below = window.innerHeight - rect.bottom > MAX_HEIGHT + 12 || rect.top < MAX_HEIGHT + 12;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8));
  const style = below ? { left, top: rect.bottom + 6 } : { left, bottom: window.innerHeight - rect.top + 6 };
  return createPortal(
    <div className="link-preview" style={{ ...style, width: WIDTH, maxHeight: MAX_HEIGHT }}>
      <PreviewBody doc={shown.doc} />
    </div>,
    document.body,
  );
}

function PreviewBody({ doc }: { doc: DocRef }) {
  const text = useNotes((s) => (doc.kind === "note" ? s.files[doc.path] : undefined));
  if (doc.kind === "note") {
    const body = (text ?? "")
      .replace(/^---\n[\s\S]*?\n---\n/, "") // frontmatter
      .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1") // a link shows as its text
      .slice(0, 4000);
    return (
      <div className="srd-text">
        <h2 dir="auto">{baseName(doc.path)}</h2>
        <TextBlocks text={body} />
      </div>
    );
  }
  if (doc.kind !== "srd") return null;
  const [kind, key] = splitSrdId(doc.id);
  if (kind === "condition") return <ConditionView id={key} />;
  if (kind === "monster") {
    const m = srdMonster(key);
    return m ? <StatblockView sb={m} /> : null;
  }
  return <SrdTextView kind={kind} id={key} />;
}
