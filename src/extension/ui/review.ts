import { HANDOFF_TARGETS } from "../../core/handoff.ts";
import { agreeing, backing, type Board, board, crossPrompt, findCross, type Decision, type Decisions, decisionNote, findReviews, type FoundReview, newReviewId, type ReviewComment, reviewPrompt, reviewRequest, revisedText, scorecard, type Settled, settledFrom } from "../../core/review.ts";
import { type Conversation, type Source, SOURCE_LABEL } from "../../core/types.ts";
import type { Handoff } from "../content/handoff.ts";
import { el, fmtShort, onSyncedOrigin, tile } from "./common.ts";
import { t } from "./i18n.ts";
import { renderMarkdown } from "./md.ts";

/**
 * Review by several assistants, on the Library page.
 *
 * Write the text once; it is put into the message box of each chosen assistant
 * (the user presses send). When their replies are synced, the comments are
 * shown on the text itself: each pinned to the words it quotes, darker where
 * more reviewers point at the same place. Accept or dismiss each one, then
 * hand a single instruction to whichever assistant does the rewrite.
 */

export interface StoredReview {
  id: string;
  draft: string;
  instruction: string;
  at: number;
  /** The round this one follows; its dismissed points are passed on. */
  parent?: string;
  targets: Source[];
  decisions: Decisions;
}

const KEY = "reviews";
const DEFAULT_TARGETS: Source[] = ["chatgpt", "claude", "gemini"];

export interface ReviewHost {
  detail: HTMLElement;
  library(): Conversation[];
  /** Fetch new messages of one assistant now. */
  sync(source: Source): Promise<void>;
  openConversation(id: string): void;
}

type View = { kind: "home" } | { kind: "compose"; parent?: string } | { kind: "board"; id: string };
type Filter = "all" | "agreed" | "contested" | "open";

export function mountReview(host: ReviewHost) {
  let view: View | null = null;
  let stored: Record<string, StoredReview> = {};
  let filter: Filter = "all";
  let notice = "";

  const load = async () => {
    stored = ((await chrome.storage.local.get(KEY))[KEY] as Record<string, StoredReview> | undefined) ?? {};
  };
  const save = () => chrome.storage.local.set({ [KEY]: stored });

  /** Every review: the ones started here, and the ones only known from marked conversations (an import, another browser). */
  function all(): { review: StoredReview; found?: FoundReview }[] {
    const found = new Map(findReviews(host.library()).map((f) => [f.id, f]));
    const out = Object.values(stored).map((review) => ({ review, found: found.get(review.id) }));
    for (const f of found.values()) if (!stored[f.id]) out.push({ review: { id: f.id, draft: f.draft, instruction: "", at: f.at, targets: [...new Set(f.asked.map((a) => a.source))], decisions: {} }, found: f });
    return out.sort((a, b) => b.review.at - a.review.at);
  }
  const boardOf = (r: StoredReview, f?: FoundReview): Board => board(r.draft || f?.draft || "", f?.replies ?? []);

  /** Points turned down in the rounds before this one. */
  function settledBefore(id: string | undefined): Settled[] {
    const out: Settled[] = [];
    const rounds = new Map(all().map((x) => [x.review.id, x]));
    for (let at = id, hop = 0; at && hop < 10; hop++) {
      const x = rounds.get(at);
      if (!x) break;
      out.push(...settledFrom(boardOf(x.review, x.found), x.review.decisions));
      at = x.review.parent;
    }
    return out;
  }

  /** Leaves text for the message box of each assistant and opens a new chat there. Nothing is sent. */
  async function putEach(texts: Partial<Record<Source, string>>): Promise<void> {
    const targets = Object.keys(texts) as Source[];
    if (targets.length === 1) await navigator.clipboard.writeText(texts[targets[0]]!).catch(() => {});
    const set: Record<string, Handoff> = {};
    for (const s of targets) set[`handoff:${s}`] = { target: s, text: texts[s]!, at: Date.now() };
    await chrome.storage.local.set(set);
    for (const s of targets) {
      const to = HANDOFF_TARGETS.find((x) => x.source === s);
      if (to) await chrome.tabs.create({ url: await onSyncedOrigin(s, to.url), active: false });
    }
  }
  const putInto = (targets: Source[], text: string) => putEach(Object.fromEntries(targets.map((s) => [s, text])));

  // ---------- home: start a review, past reviews, scorecard ----------

  function renderCompose(box: HTMLElement, parent?: string): void {
    const from = parent ? all().find((x) => x.review.id === parent)?.review : undefined;
    const form = el("div", "rv-compose");
    const text = el("textarea", "rv-text");
    text.id = "rvText";
    text.placeholder = t("rvTextPlaceholder");
    text.spellcheck = false;
    // The next round starts from the rewrite an assistant returned for the decisions, when it has been synced.
    const revised = from ? revisedText(host.library(), from.id) : null;
    if (from) text.value = revised?.text ?? from.draft;
    const ask = el("input", "rv-ask");
    ask.id = "rvAsk";
    ask.type = "text";
    ask.placeholder = t("rvAskPlaceholder");
    if (from) ask.value = from.instruction;
    const row = el("div", "rv-targets");
    row.append(el("span", "rv-label", t("rvAskWhom")));
    const picked = new Set<Source>(from?.targets.length ? from.targets : DEFAULT_TARGETS);
    for (const target of HANDOFF_TARGETS) {
      const b = el("button", "rv-target");
      b.type = "button";
      b.dataset.source = target.source;
      b.setAttribute("aria-pressed", String(picked.has(target.source)));
      b.append(tile(target.source), SOURCE_LABEL[target.source]);
      b.onclick = () => {
        if (!picked.delete(target.source)) picked.add(target.source);
        b.setAttribute("aria-pressed", String(picked.has(target.source)));
      };
      row.append(b);
    }
    const go = el("button", "primary", t("rvStart"));
    go.id = "rvStart";
    go.type = "button";
    const settled = settledBefore(parent);
    go.onclick = async () => {
      const draft = text.value.trim();
      const targets = HANDOFF_TARGETS.map((x) => x.source).filter((s) => picked.has(s));
      if (draft.length < 20 || targets.length === 0) {
        hint.textContent = t("rvNeedText");
        return;
      }
      const id = newReviewId();
      stored[id] = { id, draft, instruction: ask.value.trim(), at: Date.now(), parent, targets, decisions: {} };
      await save();
      await putInto(targets, reviewPrompt(draft, id, { instruction: ask.value, settled }));
      notice = t("rvPlaced", { n: targets.length });
      view = { kind: "board", id };
      render();
    };
    const hint = el("p", "help", [revised ? t("rvRevisedFrom", { who: SOURCE_LABEL[revised.source] }) : "", parent && settled.length ? t("rvCarry", { n: settled.length }) : ""].filter(Boolean).join(" ") || t("rvStartHelp"));
    const foot = el("div", "rv-foot");
    foot.append(go, hint);
    form.append(text, ask, row, foot);
    box.append(form);
  }

  function renderHome(): void {
    const box = el("div", "overview rv-home");
    box.append(el("h2", undefined, t("rvTitle")), el("p", "sub", t("rvSub")));
    renderCompose(box);

    const rounds = all();
    if (rounds.length) {
      box.append(el("h3", undefined, t("rvPast")));
      const list = el("div", "rv-list");
      for (const { review, found } of rounds) {
        const b = boardOf(review, found);
        const row = el("button", "rv-row");
        row.type = "button";
        const who = el("span", "rv-who");
        for (const s of review.targets) {
          const tl = tile(s);
          if (!found?.replies.some((r) => r.source === s)) tl.classList.add("waiting");
          who.append(tl);
        }
        const decided = b.comments.filter((c) => review.decisions[c.key]).length;
        row.append(who, el("span", "rv-name", firstLine(review.draft)), el("span", "rv-count", t("rvRowCount", { n: b.comments.length, d: decided })), el("span", "rv-date", fmtShort(review.at)));
        row.onclick = () => open(review.id);
        list.append(row);
      }
      box.append(list);

      const score = scorecard(rounds.map(({ review, found }) => ({ board: boardOf(review, found), decisions: review.decisions }))).filter((s) => s.accepted + s.dismissed > 0);
      if (score.length) {
        box.append(el("h3", undefined, t("rvScore")));
        const table = el("div", "rv-score");
        table.append(el("span", "h", ""), el("span", "h", t("rvScoreComments")), el("span", "h", t("rvScoreAccepted")), el("span", "h", t("rvScoreShare")), el("span", "h", t("rvScoreOnly")));
        for (const s of score) {
          const name = el("span", "who");
          name.dataset.source = s.source;
          name.append(tile(s.source), SOURCE_LABEL[s.source]);
          const decided = s.accepted + s.dismissed;
          table.append(name, el("span", undefined, String(s.comments)), el("span", undefined, String(s.accepted)), el("span", undefined, `${Math.round((100 * s.accepted) / decided)}%`), el("span", undefined, String(s.onlyOne)));
        }
        box.append(table, el("p", "help", t("rvScoreHelp")));
      }
    }
    host.detail.replaceChildren(box);
  }

  // ---------- the board ----------

  function renderBoard(id: string): void {
    const x = all().find((r) => r.review.id === id);
    if (!x) return renderHome();
    const { review, found } = x;
    const b = boardOf(review, found);
    const cross = findCross(host.library(), review.id, b);
    const keep = host.detail.querySelector<HTMLElement>(".rv-cols")?.scrollTop ?? 0;
    const keepDraft = host.detail.querySelector<HTMLElement>(".rv-draft")?.scrollTop ?? 0;

    const page = el("div", "rv-board");
    const head = el("div", "rv-head");
    const back = el("button", "rv-back", "← " + t("rvAll"));
    back.type = "button";
    back.onclick = () => open();
    const title = el("h1", "d-title", firstLine(review.draft));
    const status = el("div", "rv-status");
    for (const s of review.targets) {
      const asked = found?.asked.find((a) => a.source === s);
      const chip = el("button", "rv-chip");
      chip.type = "button";
      chip.dataset.source = s;
      chip.dataset.state = asked?.answered ? "answered" : asked ? "sent" : "waiting";
      chip.append(tile(s), `${SOURCE_LABEL[s]} · ${t(asked?.answered ? "rvAnswered" : asked ? "rvSent" : "rvWaiting")}`);
      chip.title = asked ? t("rvOpenChat") : "";
      chip.onclick = () => asked && host.openConversation(asked.conv);
      status.append(chip);
    }
    const check = el("button", undefined, t("rvCheck"));
    check.id = "rvCheck";
    check.type = "button";
    check.onclick = async () => {
      check.disabled = true;
      for (const s of review.targets) await host.sync(s).catch(() => {});
      setTimeout(() => (check.disabled = false), 1500);
    };
    status.append(check);
    // Cross-check: each reviewer is shown the others' comments, without names, and asked whether it agrees.
    const reviewers = [...new Set(b.comments.map((c) => c.source))];
    if (reviewers.length > 1) {
      const xb = el("button", undefined, t("rvCross"));
      xb.id = "rvCross";
      xb.type = "button";
      xb.title = t("rvCrossHelp");
      xb.onclick = async () => {
        const texts: Partial<Record<Source, string>> = {};
        for (const s of reviewers) {
          const text = crossPrompt(b, s, review.id);
          if (text) texts[s] = text;
        }
        await putEach(texts);
        notice = t("rvCrossPlaced", { n: Object.keys(texts).length });
        renderBoard(id);
      };
      status.append(xb);
      if (cross.asked.length) {
        const who = new Set(cross.asked.map((a) => a.source));
        const done = new Set(cross.asked.filter((a) => a.answered).map((a) => a.source));
        status.append(el("span", "rv-cross-state", t("rvCrossState", { a: done.size, n: who.size, v: cross.votes.length })));
      }
    }
    if (b.comments.length) {
      const next = el("button", undefined, t("rvNext"));
      next.id = "rvNext";
      next.type = "button";
      next.title = t("rvNextHelp", { n: settledBefore(review.id).length });
      next.onclick = () => {
        view = { kind: "compose", parent: review.id };
        render();
      };
      status.append(next);
    }
    head.append(back, title, status);
    if (notice) head.append(el("p", "rv-notice", notice));
    if (!b.comments.length) head.append(el("p", "help", t("rvNoReplies")));

    const decide = (keys: string[], d: Decision | null) => {
      if (!stored[review.id]) stored[review.id] = review;
      for (const k of keys) {
        if (d === null || stored[review.id].decisions[k] === d) delete stored[review.id].decisions[k];
        else stored[review.id].decisions[k] = d;
      }
      void save();
      notice = "";
      renderBoard(id);
    };

    // The bar: what is decided, and where the decisions go.
    const accepted = b.comments.filter((c) => review.decisions[c.key] === "accept").length;
    const dismissed = b.comments.filter((c) => review.decisions[c.key] === "dismiss").length;
    // Backed by another reviewer: a comment of theirs on the same words, or their "agree" in the cross-check.
    const agreedKeys = b.comments.filter((c) => backing(b, c, cross.votes).length > 0).map((c) => c.key);
    const contestedKeys = b.comments.filter((c) => cross.votes.some((v) => v.key === c.key && v.verdict !== "agree")).map((c) => c.key);
    const bar = el("div", "rv-bar");
    if (b.comments.length) {
      const filters = el("div", "seg");
      for (const [f, label, n] of [
        ["all", t("rvFilterAll"), b.comments.length],
        ["agreed", t("rvFilterAgreed"), agreedKeys.length],
        ["contested", t("rvFilterContested"), contestedKeys.length],
        ["open", t("rvFilterOpen"), b.comments.length - accepted - dismissed],
      ] as [Filter, string, number][]) {
        if (f === "contested" && cross.votes.length === 0) continue;
        const fb = el("button", undefined, `${label} ${n}`);
        fb.type = "button";
        fb.setAttribute("aria-pressed", String(filter === f));
        fb.onclick = () => {
          filter = f;
          renderBoard(id);
        };
        filters.append(fb);
      }
      bar.append(filters);
      if (agreedKeys.some((k) => !review.decisions[k])) {
        const bulk = el("button", undefined, t("rvAcceptAgreed"));
        bulk.id = "rvAcceptAgreed";
        bulk.type = "button";
        bulk.onclick = () => {
          if (!stored[review.id]) stored[review.id] = review;
          for (const k of agreedKeys) if (!stored[review.id].decisions[k]) stored[review.id].decisions[k] = "accept";
          void save();
          renderBoard(id);
        };
        bar.append(bulk);
      }
      bar.append(el("span", "spacer"), el("span", "rv-tally", t("rvTally", { a: accepted, d: dismissed })));
      const send = el("span", "handoff");
      send.append(t("rvSendTo"));
      // The reviewers themselves are offered for the rewrite; the instruction can be copied for anyone else.
      for (const target of HANDOFF_TARGETS.filter((x) => review.targets.includes(x.source))) {
        const sb = el("button", "rv-send", SOURCE_LABEL[target.source]);
        sb.type = "button";
        sb.dataset.source = target.source;
        sb.disabled = accepted === 0;
        sb.onclick = async () => {
          await putInto([target.source], decisionNote(b, review.decisions, review.id));
          notice = t("rvDecisionsPlaced", { who: SOURCE_LABEL[target.source] });
          renderBoard(id);
        };
        send.append(sb);
      }
      const copy = el("button", undefined, t("copy"));
      copy.type = "button";
      copy.disabled = accepted === 0;
      copy.onclick = async () => {
        await navigator.clipboard.writeText(decisionNote(b, review.decisions, review.id));
        copy.textContent = t("copied");
        setTimeout(() => (copy.textContent = t("copy")), 1200);
      };
      send.append(copy);
      bar.append(send);
    }

    // Left: the text, marked where comments sit. Right: the comments.
    const cols = el("div", "rv-cols");
    const draft = el("div", "rv-draft");
    const cards = el("div", "rv-cards");
    const cardOf = new Map<string, HTMLElement>();
    const marksOf = new Map<string, HTMLElement[]>();
    let at = 0;
    for (const s of b.spans) {
      if (s.start > at) draft.append(b.draft.slice(at, s.start));
      const m = el("mark", `rv-mark h${Math.min(3, s.sources.length)}`, b.draft.slice(s.start, s.end));
      const states = s.comments.map((k) => review.decisions[k]);
      if (states.every((d) => d === "dismiss")) m.classList.add("off");
      else if (states.every(Boolean)) m.classList.add("done");
      m.title = s.sources.map((x) => SOURCE_LABEL[x]).join(" · ");
      m.onclick = () => {
        const card = s.comments.map((k) => cardOf.get(k)).find((c) => c?.isConnected);
        if (!card) return;
        card.scrollIntoView({ block: "center", behavior: "smooth" });
        for (const k of s.comments) flash(cardOf.get(k));
      };
      for (const k of s.comments) marksOf.set(k, [...(marksOf.get(k) ?? []), m]);
      draft.append(m);
      at = s.end;
    }
    if (at < b.draft.length) draft.append(b.draft.slice(at));
    if (b.spans.some((s) => s.sources.length > 1)) {
      const legend = el("div", "rv-legend");
      legend.append(el("mark", "rv-mark h1", t("rvLegend1")), el("mark", "rv-mark h2", t("rvLegend2")));
      if (b.spans.some((s) => s.sources.length > 2)) legend.append(el("mark", "rv-mark h3", t("rvLegend3")));
      draft.append(legend);
    }

    const shown = (c: ReviewComment) => filter === "all" || (filter === "agreed" ? agreedKeys.includes(c.key) : filter === "contested" ? contestedKeys.includes(c.key) : !review.decisions[c.key]);
    const card = (c: ReviewComment): HTMLElement => {
      const box = el("div", "rv-card");
      box.dataset.source = c.source;
      box.dataset.key = c.key;
      if (review.decisions[c.key]) box.dataset.decision = review.decisions[c.key];
      const who = el("div", "who");
      who.append(tile(c.source), SOURCE_LABEL[c.source]);
      const also = agreeing(b, c);
      if (also.length) {
        const agree = el("span", "rv-also", t("rvAlso"));
        for (const s of also) agree.append(tile(s));
        agree.title = also.map((s) => SOURCE_LABEL[s]).join(" · ");
        who.append(agree);
      }
      if (c.fit === "partial") who.append(el("span", "rv-fit", t("rvApprox")));
      box.append(who);
      if (c.quote) {
        const q = el("button", "rv-quote", c.quote.length > 140 ? c.quote.slice(0, 139) + "…" : c.quote);
        q.type = "button";
        q.onclick = () => {
          const marks = marksOf.get(c.key) ?? [];
          marks[0]?.scrollIntoView({ block: "center", behavior: "smooth" });
          marks.forEach(flash);
        };
        box.append(q);
      }
      const body = el("div", "body md");
      renderMarkdown(body, c.text, []);
      const acts = el("div", "rv-acts");
      for (const [d, label] of [["accept", "✓ " + t("rvAccept")], ["dismiss", "✕ " + t("rvDismiss")]] as [Decision, string][]) {
        const ab = el("button", `rv-${d}`, label);
        ab.type = "button";
        ab.setAttribute("aria-pressed", String(review.decisions[c.key] === d));
        ab.onclick = () => decide([c.key], d);
        acts.append(ab);
      }
      box.append(body);
      const votes = cross.votes.filter((v) => v.key === c.key);
      if (votes.length) {
        const row = el("div", "rv-votes");
        for (const v of votes) {
          const chip = el("span", `rv-vote ${v.verdict}`);
          chip.dataset.source = v.by;
          chip.append(tile(v.by), `${SOURCE_LABEL[v.by]} ${t(v.verdict === "agree" ? "rvAgrees" : v.verdict === "partly" ? "rvPartly" : "rvDisagrees")}`);
          if (v.why && v.verdict !== "agree") chip.append(el("span", "why", v.why));
          else if (v.why) chip.title = v.why;
          row.append(chip);
        }
        box.append(row);
      }
      box.append(acts);
      box.onmouseenter = () => marksOf.get(c.key)?.forEach((m) => m.classList.add("on"));
      box.onmouseleave = () => marksOf.get(c.key)?.forEach((m) => m.classList.remove("on"));
      cardOf.set(c.key, box);
      return box;
    };
    const pinned = b.comments.filter((c) => c.start !== undefined && shown(c));
    const general = b.comments.filter((c) => c.start === undefined && c.general && shown(c));
    const loose = b.comments.filter((c) => c.start === undefined && !c.general && shown(c));
    for (const c of pinned) cards.append(card(c));
    if (general.length) cards.append(el("h3", undefined, t("rvGeneral")), ...general.map(card));
    if (loose.length) cards.append(el("h3", undefined, t("rvUnplaced")), ...loose.map(card));
    cols.append(draft, cards);

    page.append(head, bar, cols);
    host.detail.replaceChildren(page);
    cards.scrollTop = keep;
    draft.scrollTop = keepDraft;
  }

  function flash(e: HTMLElement | undefined): void {
    if (!e) return;
    e.classList.remove("flash");
    void e.offsetWidth;
    e.classList.add("flash");
  }

  function render(): void {
    // A review takes the whole width; the list of conversations comes back when it is closed.
    document.body.classList.toggle("reviewing", view !== null);
    if (!view) return;
    delete host.detail.dataset.source;
    if (view.kind === "board") return renderBoard(view.id);
    if (view.kind === "compose") {
      const box = el("div", "overview rv-home");
      const back = el("button", "rv-back", "← " + t("rvAll"));
      back.type = "button";
      back.onclick = () => open(view?.kind === "compose" ? view.parent : undefined);
      box.append(back, el("h2", undefined, t("rvNextTitle")), el("p", "sub", t("rvNextSub")));
      renderCompose(box, view.parent);
      host.detail.replaceChildren(box);
      return;
    }
    renderHome();
  }

  function open(id?: string): void {
    view = id ? { kind: "board", id } : { kind: "home" };
    filter = "all";
    void load().then(render);
  }

  return {
    open,
    close: () => {
      view = null;
      notice = "";
      document.body.classList.remove("reviewing");
    },
    isOpen: () => view !== null,
    /** The library changed: new replies may have arrived. A form being filled in is left alone. */
    refresh: () => {
      notice = "";
      if (view?.kind === "board") render();
    },
    /** The review a conversation belongs to, for a link from the reader. */
    idOf: (c: Conversation) => (c.messages.some((m) => m.role === "user" && m.text.includes("(ChatTrove · review ")) ? (reviewRequest(c)?.id ?? null) : null),
  };
}

const firstLine = (s: string) => {
  const line = s.trim().split("\n")[0] ?? "";
  return line.length > 90 ? line.slice(0, 89) + "…" : line || "(empty)";
};
