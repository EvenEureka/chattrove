/**
 * The search panel as a layer over the current page.
 *
 * The keyboard shortcut gives the extension access to the tab in front for
 * that one moment (activeTab), so no "read all websites" permission is asked
 * for. The panel itself is an extension page in a frame: the page under it
 * cannot read or script it. A page that the browser does not let extensions
 * touch (its own settings, the web store) gets the toolbar popup instead.
 */
export const OVERLAY_KEY = "overlay";
export const OVERLAY_FRESH_MS = 15_000;

/** Runs in the page. Self-contained: it is sent over as source text. Resolves "ok", "closed" or "failed". */
function mount(url: string): Promise<string> {
  return new Promise((resolve) => {
    const ID = "chattrove-overlay";
    const old = document.getElementById(ID);
    if (old) {
      old.dispatchEvent(new Event("chattrove-close"));
      return resolve("closed");
    }
    const host = document.createElement("div");
    host.id = ID;
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      .back{position:absolute;inset:0;background:rgba(18,16,14,.38);backdrop-filter:blur(7px) saturate(1.1);-webkit-backdrop-filter:blur(7px) saturate(1.1);opacity:0;transition:opacity .16s ease}
      iframe{position:absolute;left:50%;top:max(24px,12vh);width:min(860px,calc(100vw - 32px));height:min(580px,calc(100vh - 48px - 6vh));
        border:0;border-radius:16px;background:transparent;color-scheme:normal;
        box-shadow:0 30px 80px rgba(0,0,0,.38),0 8px 24px rgba(0,0,0,.2),0 0 0 1px rgba(255,255,255,.08);
        transform:translateX(-50%) translateY(10px) scale(.985);opacity:0;transition:opacity .16s ease,transform .2s cubic-bezier(.2,.9,.3,1)}
      .on .back{opacity:1}
      .on iframe{opacity:1;transform:translateX(-50%)}
      @media (prefers-reduced-motion:reduce){.back,iframe{transition:none}}`;
    const wrap = document.createElement("div");
    const back = document.createElement("div");
    back.className = "back";
    const frame = document.createElement("iframe");
    frame.setAttribute("allow", "clipboard-write");
    frame.title = "ChatTrove";
    frame.src = url;
    wrap.append(back, frame);
    root.append(style, wrap);

    const previous = document.activeElement as HTMLElement | null;
    /** Writes text into the page's message box: the field the cursor was in, else the first one that looks like a chat box. */
    const insert = async (text: string): Promise<boolean> => {
      const editable = (e: Element | null): e is HTMLElement =>
        !!e && (e instanceof HTMLTextAreaElement || (e instanceof HTMLElement && e.isContentEditable)) && (e as HTMLElement).offsetParent !== null;
      let box: HTMLElement | null = editable(previous) ? previous : null;
      for (const sel of ["#prompt-textarea", '[data-testid="chat-input"]', "rich-textarea .ql-editor", 'div.ProseMirror[contenteditable="true"]', '[contenteditable="true"][role="textbox"]', "textarea"]) {
        if (box) break;
        const e = document.querySelector(sel);
        if (editable(e)) box = e;
      }
      if (!box) return false;
      const typed = (e: HTMLElement) => (e instanceof HTMLTextAreaElement ? e.value : (e.innerText ?? "")).trim().length;
      box.focus();
      const before = typed(box);
      if (box instanceof HTMLTextAreaElement) {
        const next = box.value ? box.value.replace(/\s*$/, "\n\n") + text : text;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, next);
        box.dispatchEvent(new Event("input", { bubbles: true }));
        return typed(box) > before;
      }
      // Put the cursor at the end, then hand the text over as a paste so the site's own editor code takes it.
      const range = document.createRange();
      range.selectNodeContents(box);
      range.collapse(false);
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      const data = new DataTransfer();
      const piece = before ? "\n\n" + text : text;
      data.setData("text/plain", piece);
      // dispatchEvent is false when the site's editor took the paste for itself. Several do the work a moment
      // later (Claude, Gemini, Kimi), so the box is given time to grow before anything else is tried: typing
      // the text in as well would put it there twice.
      const taken = !box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      for (let i = 0; i < (taken ? 10 : 2) && typed(box) <= before; i++) await new Promise((r) => setTimeout(r, 60));
      if (typed(box) > before) return true;
      document.execCommand("insertText", false, piece);
      return typed(box) > before;
    };
    const toast = (message: string) => {
      if (!message) return;
      const t = document.createElement("div");
      t.textContent = message;
      t.style.cssText =
        "all:initial;position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2147483647;font:500 14px system-ui,sans-serif;color:#fff;background:#1f1d1a;padding:10px 16px;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.3)";
      document.documentElement.append(t);
      setTimeout(() => t.remove(), 3200);
    };
    let ready = false;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey, true);
      wrap.className = "";
      setTimeout(() => host.remove(), 170);
      try {
        previous?.focus?.();
      } catch {}
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || !e.data || typeof e.data !== "object") return;
      if (e.data.chattrove === "ready") {
        ready = true;
        wrap.className = "on";
        frame.focus();
        resolve("ok");
      } else if (e.data.chattrove === "close") close();
      else if (e.data.chattrove === "insert" && typeof e.data.text === "string") {
        close();
        void insert(e.data.text).then((done) => done || toast(String(e.data.copied ?? "")));
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey, true);
    host.addEventListener("chattrove-close", close);
    back.addEventListener("click", close);
    document.documentElement.append(host);
    // A page whose rules forbid the frame never hears from it.
    setTimeout(() => {
      if (ready || closed) return;
      closed = true;
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey, true);
      host.remove();
      resolve("failed");
    }, 2000);
  });
}

async function fallback(): Promise<void> {
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.tabs.create({ url: chrome.runtime.getURL("ui/popup.html") });
  }
}

/** Opens the panel over `tab`, or the toolbar popup when that page cannot host it. Returns what happened. */
export async function openSearch(tab?: chrome.tabs.Tab): Promise<string> {
  if (tab?.id === undefined || !/^https?:/.test(tab.url ?? "")) {
    await fallback();
    return "popup";
  }
  const nonce = crypto.randomUUID();
  // The panel only works when it was opened this way: a web page that frames it by itself has no valid note.
  await chrome.storage.session.set({ [OVERLAY_KEY]: { nonce, at: Date.now() } });
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: mount, args: [chrome.runtime.getURL("ui/popup.html") + "#overlay=" + nonce] });
    if (r?.result === "failed") throw new Error("frame blocked");
    return String(r?.result);
  } catch {
    await fallback();
    return "popup";
  }
}
