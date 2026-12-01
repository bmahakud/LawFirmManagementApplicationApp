const CONTINUATION = 'data-word-continuation';
const CONTENT_SECTION = 'data-word-content-section';
const BLOCK_CONTINUATION = 'data-word-block-continuation';
const ORIGINAL_INDENT = 'data-word-original-indent';
const PAGINATED = 'data-word-paginated';
const PAGE_SELECTOR = 'section:is(.imported-docx, .template-rich-sheet)';
type PageReservations = { header: number; signature: number };
const EXPORT_ALLOWANCE = 18;
const CARET_MARKER = 'antlegal-word-edit-caret';

export type WordPageCaret = { pageIndex: number; path: number[]; offset: number };

function nodePath(root: Node, node: Node) {
  const path: number[] = [];
  for (let child = node; child !== root && child.parentNode; child = child.parentNode) {
    path.unshift(Array.prototype.indexOf.call(child.parentNode.childNodes, child));
  }
  return path;
}

export function wordCaretNode(root: Node, path: number[]): Node | undefined {
  return path.reduce<Node | undefined>((node, index) => node?.childNodes[index], root);
}

export function captureWordCaret(editor: HTMLElement, pageIndex: number): WordPageCaret | undefined {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  if (document.activeElement !== editor || !selection?.isCollapsed || !anchor) return;
  const article = (anchor instanceof Element ? anchor : anchor.parentElement)?.closest(`${PAGE_SELECTOR} > article`);
  if (!article || !editor.contains(article)) return;
  return { pageIndex, path: nodePath(editor, anchor), offset: selection.anchorOffset };
}

export function paginateWordEdit(pages: string[], caret: WordPageCaret | undefined, editedPage?: number, reservations?: PageReservations) {
  if (!caret) return { pages: paginateWordPages(pages, editedPage, reservations) };

  const template = document.createElement('template');
  template.innerHTML = pages[caret.pageIndex];
  const node = wordCaretNode(template.content, caret.path);
  const maxOffset = node instanceof Text ? node.length : node?.childNodes.length ?? 0;
  if (!node || caret.offset > maxOffset) return { pages: paginateWordPages(pages, editedPage, reservations) };

  // A comment follows the edited paragraph, even when its only child is a line break.
  const marker = template.content.ownerDocument.createComment(CARET_MARKER);
  const range = template.content.ownerDocument.createRange();
  range.setStart(node, caret.offset);
  range.collapse(true);
  range.insertNode(marker);

  const markedPages = [...pages];
  markedPages[caret.pageIndex] = template.innerHTML;
  let nextCaret: WordPageCaret | undefined;
  const nextPages = paginateWordPages(markedPages, editedPage, reservations).map((html, pageIndex) => {
    if (!html.includes(`<!--${CARET_MARKER}-->`)) return html;
    template.innerHTML = html;
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_COMMENT);
    while (walker.nextNode()) {
      const comment = walker.currentNode as Comment;
      if (comment.data !== CARET_MARKER || !comment.parentNode) continue;
      const parent = comment.parentNode;
      const before = comment.previousSibling;
      const after = comment.nextSibling;
      let offset = Array.prototype.indexOf.call(parent.childNodes, comment);
      let target: Node = parent;
      if (before instanceof Text) {
        target = before;
        offset = before.length;
        if (after instanceof Text) {
          before.appendData(after.data);
          after.remove();
        }
      } else if (after instanceof Text) {
        target = after;
        offset = 0;
      }
      comment.remove();
      nextCaret = { pageIndex, path: nodePath(template.content, target), offset };
      break;
    }
    return template.innerHTML;
  });
  return { pages: nextPages, caret: nextCaret };
}

function splitTable(table: HTMLTableElement, fits: (part: HTMLElement) => boolean) {
  // Keep merged rows together. Ordinary tables can break between rows.
  if (table.querySelector('[rowspan]') || table.tBodies.length !== 1 || table.tHead || table.tFoot) return null;
  const rows = Array.from(table.tBodies[0].rows);
  if (rows.length < 2) return null;

  const fragment = (from: number, to: number) => {
    const part = table.cloneNode(true) as HTMLTableElement;
    part.tBodies[0].replaceChildren(...rows.slice(from, to).map(row => row.cloneNode(true)));
    return part;
  };
  const split = lastFittingIndex(rows.length - 1, count => fits(fragment(0, count)));
  if (!split) return null;
  const rest = fragment(split, rows.length);
  rest.removeAttribute('id');
  rest.setAttribute(BLOCK_CONTINUATION, '');
  return [fragment(0, split), rest];
}

function lastFittingIndex(max: number, fits: (index: number) => boolean) {
  let low = 1;
  let high = max;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle)) low = middle + 1;
    else high = middle - 1;
  }
  return high;
}

function splitParagraph(block: HTMLElement, fits: (part: HTMLElement) => boolean) {
  if (!block.matches('p, div, blockquote') || block.querySelector('img, svg, table, math, ul, ol')) return null;
  const style = getComputedStyle(block);
  if (style.display === 'list-item' || style.breakInside.startsWith('avoid')) return null;

  const boundaries: Array<{ node: Text; offset: number }> = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    for (const match of node.data.matchAll(/\s+/g)) {
      boundaries.push({ node, offset: match.index + match[0].length });
    }
  }
  if (!boundaries.length) return null;

  const fragment = (index: number, first: boolean) => {
    const { node, offset } = boundaries[index];
    const range = document.createRange();
    range.selectNodeContents(block);
    if (first) range.setEnd(node, offset);
    else range.setStart(node, offset);
    const part = block.cloneNode(false) as HTMLElement;
    part.append(range.cloneContents());
    return part;
  };
  const split = lastFittingIndex(boundaries.length, count => fits(fragment(count - 1, true)));
  if (!split) return null;

  const start = fragment(split - 1, true);
  const end = fragment(split - 1, false);
  if (!start.textContent?.trim() || !end.textContent?.trim()) return null;
  end.removeAttribute('id');
  end.setAttribute(BLOCK_CONTINUATION, '');
  if (end.matches('p') && !end.hasAttribute(ORIGINAL_INDENT)) {
    end.setAttribute(ORIGINAL_INDENT, end.style.textIndent);
    end.style.textIndent = '0';
  }
  return [start, end];
}

function joinInlineContent(left: HTMLElement, right: HTMLElement) {
  const leftEdge = left.lastChild;
  const rightEdge = right.firstChild;
  if (leftEdge instanceof HTMLElement && rightEdge instanceof HTMLElement &&
      leftEdge.matches('span, strong, b, em, i, u, s, sub, sup, a') &&
      !leftEdge.id && leftEdge.cloneNode(false).isEqualNode(rightEdge.cloneNode(false))) {
    joinInlineContent(leftEdge, rightEdge);
    rightEdge.remove();
  }
  left.append(...right.childNodes);
  left.normalize();
}

function mergeContinuations(articles: HTMLElement[]) {
  const blocks: Node[] = [];
  for (const article of articles) {
    let firstBlock = true;
    for (const block of Array.from(article.childNodes)) {
      const previous = blocks.at(-1);
      if (firstBlock && block instanceof HTMLElement && block.hasAttribute(BLOCK_CONTINUATION) &&
          previous instanceof HTMLElement && previous.tagName === block.tagName) {
        if (previous instanceof HTMLTableElement && block instanceof HTMLTableElement &&
            previous.tBodies.length === 1 && block.tBodies.length === 1) {
          previous.tBodies[0].append(...Array.from(block.tBodies[0].rows));
        } else {
          // Enter at the start of a continuation can leave a browser placeholder
          // in the old fragment. The newly created paragraph owns the line break.
          if (!block.textContent && block.querySelectorAll('br').length === 1) {
            block.querySelector('br')?.remove();
          }
          joinInlineContent(previous, block);
        }
      } else {
        if (block instanceof HTMLElement && block.hasAttribute(BLOCK_CONTINUATION)) {
          if (block.matches('p')) block.style.textIndent = block.getAttribute(ORIGINAL_INDENT) ?? '';
          block.removeAttribute(ORIGINAL_INDENT);
          block.removeAttribute(BLOCK_CONTINUATION);
        }
        blocks.push(block);
      }
      if (block instanceof HTMLElement || (block.nodeType === Node.TEXT_NODE && block.textContent?.trim())) {
        firstBlock = false;
      }
    }
  }
  return blocks;
}

function paginateSectionGroup(sections: HTMLElement[], measure: HTMLElement, first: boolean, last: boolean) {
  const source = sections[0];
  const articlesByIndex = new Map<number, HTMLElement[]>();
  for (const section of sections) {
    Array.from(section.querySelectorAll<HTMLElement>(':scope > article')).forEach((article, index) => {
      const sectionIndex = Number(article.getAttribute(CONTENT_SECTION) ?? index);
      const articles = articlesByIndex.get(sectionIndex) ?? [];
      articles.push(article);
      articlesByIndex.set(sectionIndex, articles);
    });
  }
  if (!articlesByIndex.size) return sections.map(section => section.outerHTML);
  measure.toggleAttribute('data-first-sheet', first);
  measure.toggleAttribute('data-last-sheet', last);
  if (sections.length === 1) {
    measure.replaceChildren(source);
    const sheetHeight = parseFloat(getComputedStyle(source).minHeight);
    if (source.getBoundingClientRect().height <= sheetHeight + 0.5) {
      source.setAttribute(PAGINATED, '');
      return [source.outerHTML];
    }
  }

  const notes = sections.flatMap(section => Array.from(section.children).filter(
    element => !element.matches('article, header, footer')
  ));
  const result: HTMLElement[] = [];
  let page: HTMLElement;
  let pageHeight = 0;
  let hasContent = false;

  const startPage = () => {
    page = source.cloneNode(false) as HTMLElement;
    page.removeAttribute(PAGINATED);
    if (result.length) page.setAttribute(CONTINUATION, '');
    const decorations = sections[result.length] ?? source;
    const header = decorations.querySelector(':scope > header');
    const footer = decorations.querySelector(':scope > footer');
    if (header) page.append(header.cloneNode(true));
    if (footer) page.append(footer.cloneNode(true));
    measure.toggleAttribute('data-first-sheet', first && !result.length);
    measure.replaceChildren(page);
    pageHeight = parseFloat(getComputedStyle(page).minHeight);
    // Reserve footer notes while measuring, then include them once on the last sheet.
    notes.forEach(note => {
      const copy = note.cloneNode(true) as HTMLElement;
      copy.setAttribute('data-measure-note', '');
      page.insertBefore(copy, page.querySelector(':scope > footer'));
    });
    hasContent = false;
    result.push(page);
    return page;
  };
  const overflows = () => page.getBoundingClientRect().height > pageHeight + 0.5;
  // Reserve a small buffer for line-wrap differences in the PDF renderer.
  measure.removeAttribute('data-last-sheet');
  startPage();
  const finalIndex = Array.from(articlesByIndex.keys()).at(-1);

  for (const [index, articles] of articlesByIndex) {
    const blocks = mergeContinuations(articles);
    const addArticle = () => {
      const article = articles[0].cloneNode(false) as HTMLElement;
      article.setAttribute(CONTENT_SECTION, String(index));
      page.insertBefore(article, page.querySelector(':scope > [data-measure-note], :scope > footer'));
      return article;
    };
    let article = addArticle();

    for (let block of blocks) {
      measure.toggleAttribute('data-last-sheet', last && index === finalIndex && block === blocks.at(-1));
      article.append(block);
      while (overflows()) {
        const fits = (part: HTMLElement) => {
          article.replaceChild(part, block);
          const fitsOnPage = !overflows();
          part.replaceWith(block);
          return fitsOnPage;
        };
        const split = block instanceof HTMLTableElement
          ? splitTable(block, fits)
          : block instanceof HTMLElement
            ? splitParagraph(block, fits)
            : null;

        if (split) {
          const [first, rest] = split;
          article.replaceChild(first, block);
          startPage();
          article = addArticle();
          block = rest;
          article.append(block);
        } else if (hasContent) {
          block.parentNode?.removeChild(block);
          if (!article.hasChildNodes()) article.remove();
          startPage();
          article = addArticle();
          article.append(block);
        } else {
          // Keep oversized, unsplittable content visible and intact.
          break;
        }
      }
      hasContent = true;
    }
  }

  const lastPage = result[result.length - 1];
  result.forEach(section => section.querySelectorAll(':scope > [data-measure-note]').forEach(note => note.remove()));
  notes.forEach(note => lastPage.insertBefore(note, lastPage.querySelector(':scope > footer')));
  for (const section of result) {
    measure.toggleAttribute('data-first-sheet', first && section === result[0]);
    measure.toggleAttribute('data-last-sheet', last && section === lastPage);
    measure.replaceChildren(section);
    const height = parseFloat(getComputedStyle(section).minHeight);
    if (section.getBoundingClientRect().height <= height + 0.5) section.setAttribute(PAGINATED, '');
  }
  return result.map(section => section.outerHTML);
}

export function paginateWordPages(pages: string[], editedPage?: number, reservations?: PageReservations): string[] {
  const measure = document.createElement('div');
  measure.style.cssText = 'position:fixed;top:0;left:-100000px;visibility:hidden;pointer-events:none;';
  measure.className = 'word-doc-layout-editor';
  measure.setAttribute('aria-hidden', 'true');
  const style = document.createElement('style');
  style.textContent = `
    .word-pagination-measure[data-first-sheet] > .template-rich-sheet::before {
      content: ""; display: block; height: ${reservations?.header ?? 0}px; flex-shrink: 0;
    }
    .word-pagination-measure > section::after {
      content: ""; display: block; height: ${EXPORT_ALLOWANCE}px; flex-shrink: 0;
    }
    .word-pagination-measure[data-last-sheet] > section::after {
      height: ${EXPORT_ALLOWANCE + (reservations?.signature ?? 0)}px;
    }`;
  measure.classList.add('word-pagination-measure');
  document.body.append(style, measure);

  try {
    const result: string[] = [];
    let group: HTMLElement[] = [];
    let groupStart = 0;
    const flush = () => {
      if (group.length && (editedPage === undefined || editedPage >= groupStart && editedPage < groupStart + group.length)) {
        result.push(...paginateSectionGroup(group, measure, groupStart === 0, groupStart + group.length === pages.length));
      } else {
        result.push(...pages.slice(groupStart, groupStart + group.length));
      }
      group = [];
    };
    for (const [pageIndex, html] of pages.entries()) {
      const template = document.createElement('template');
      template.innerHTML = html.trim();
      const section = template.content.firstElementChild;
      if (!(section instanceof HTMLElement) || !section.matches(PAGE_SELECTOR) || section.nextSibling) {
        flush();
        result.push(html);
        continue;
      }
      if (!section.hasAttribute(CONTINUATION)) flush();
      if (!group.length) groupStart = pageIndex;
      group.push(section);
    }
    flush();
    return result;
  } finally {
    measure.remove();
    style.remove();
  }
}
