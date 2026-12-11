import { BANNED_TEST, sanitizeWording } from "@shared/wording";

const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "NOSCRIPT"]);

function cleanTree(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const parent = n.parentElement;
    if (!parent || SKIP.has(parent.tagName) || parent.isContentEditable) continue;
    const v = n.nodeValue || "";
    if (BANNED_TEST.test(v)) n.nodeValue = sanitizeWording(v);
  }
  // Tooltips and accessibility labels are visible too.
  if (root instanceof Element) {
    root.querySelectorAll<HTMLElement>("[title],[aria-label],[placeholder]").forEach((el) => {
      for (const attr of ["title", "aria-label", "placeholder"]) {
        const v = el.getAttribute(attr);
        if (v && BANNED_TEST.test(v)) el.setAttribute(attr, sanitizeWording(v));
      }
    });
  }
}

/** Live Warren-free check: watches the page and replaces any banned wording before visitors read it. */
export function startWordingGuard() {
  const root = document.getElementById("root");
  if (!root) return;
  let scheduled = false;
  const run = () => {
    scheduled = false;
    cleanTree(root);
    if (BANNED_TEST.test(document.title)) document.title = sanitizeWording(document.title);
  };
  new MutationObserver(() => {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(run);
    }
  }).observe(root, { childList: true, subtree: true, characterData: true });
  run();
}
