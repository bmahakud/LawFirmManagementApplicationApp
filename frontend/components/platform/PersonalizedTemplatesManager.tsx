'use client';

import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useId } from 'react';
import { flushSync } from 'react-dom';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { captureWordCaret, paginateWordEdit, wordCaretNode, type WordPageCaret } from '@/lib/paginateWordPages';
import {
  FileText, Plus, Sparkles,
  CheckCircle, ArrowLeft, RefreshCw, Layers, Check, FileCheck,
  AlertCircle, AlertTriangle, ExternalLink, ShieldCheck, Tag, HelpCircle,
  Clock, ZoomIn, ZoomOut,
  FileUp, Upload, PanelRightClose, PanelRightOpen,
  Bold, Italic, Underline, Strikethrough, AlignLeft, AlignCenter, AlignRight,
  AlignJustify, List, ListOrdered, IndentIncrease, IndentDecrease, RemoveFormatting,
  Type, Palette
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { useCaseNavigationGuard } from './CaseNavigationGuard';
import CaseDocumentTable from './CaseDocumentTable';

export type PersonalizedTemplateItem = {
  id: string;
  case?: string;
  case_number?: string;
  case_title?: string;
  client?: string;
  client_name?: string;
  firm?: string;
  title: string;
  template_type: string;
  custom_type_name?: string;
  type_display: string;
  description?: string;
  content: string;
  fields?: any[];
  field_values?: Record<string, any>;
  status: string;
  is_added_to_all_docs: boolean;
  generated_document?: string;
  generated_document_url?: string;
  created_by_name?: string;
  created_at: string;
  updated_at: string;
};

type TemplateEditorData = {
  title: string;
  template_type: string;
  custom_type_name: string;
  description: string;
  content: string;
  show_document_header?: boolean;
};

type Props = {
  caseId: string;
  clientId?: string;
  caseData?: any;
  role?: string;
  accent?: string;
  onAddedToAllDocuments?: () => void;
};

const PAGE_BREAK_MARKER = '\n\n---PAGE_BREAK---\n\n';
const WORD_IMPORT_STYLE_ATTRIBUTE = 'data-word-import-style';

const serializeImportedWordContent = (styles: string, htmlPages: string[]): string => {
  const pageContent = htmlPages.join(PAGE_BREAK_MARKER);
  return styles ? `${styles}\n${pageContent}` : pageContent;
};

const parseImportedWordContent = (content: string): { styles: string; pages: string[] } => {
  const importedStyles: string[] = [];
  const contentWithoutStyles = content.replace(
    /<style\b(?=[^>]*\bdata-word-import-style(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)[^>]*>[\s\S]*?<\/style>/gi,
    styleTag => {
      importedStyles.push(styleTag);
      return '';
    }
  );
  const pages = contentWithoutStyles
    .split(/\s*---PAGE_BREAK---\s*/)
    .map(page => page.trim())
    .filter(Boolean);

  return {
    styles: importedStyles.join('\n'),
    pages: pages.length > 0 ? pages : ['']
  };
};

const escapeHtml = (text: string): string => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const plainTextToRichBlocks = (text: string, selectionStart?: number, selectionEnd?: number): string => {
  const startToken = '\uE000ANTLEGAL_SELECTION_START\uE001';
  const endToken = '\uE000ANTLEGAL_SELECTION_END\uE001';
  let markedText = text;

  if (selectionStart !== undefined && selectionEnd !== undefined) {
    markedText = `${text.slice(0, selectionStart)}${startToken}${text.slice(selectionStart, selectionEnd)}${endToken}${text.slice(selectionEnd)}`;
  }

  const blocks = markedText.split('\n').map(line => {
    const content = escapeHtml(line)
      .replace(startToken, '<span data-editor-selection-start="true"></span>')
      .replace(endToken, '<span data-editor-selection-end="true"></span>');
    return `<div>${content || '<br>'}</div>`;
  }).join('');

  return `<div class="standard-rich-page">${blocks}</div>`;
};

// Normalize saved templates as well as new imports before the editor measures them.
function prepareSheet(html: string): string {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  const root = template.content.firstElementChild;
  if (root instanceof HTMLElement && root.matches('section.imported-docx')) {
    // docx-preview expresses both dimensions in points, including for landscape sections.
    const landscape = parseFloat(root.style.width) > parseFloat(root.style.minHeight);
    root.toggleAttribute('data-landscape', landscape);
    root.style.width = landscape ? '297mm' : '210mm';
    root.style.minHeight = landscape ? '210mm' : '297mm';
    root.style.removeProperty('height');
    return template.innerHTML;
  }
  if (root?.matches('section.template-rich-sheet')) return html;
  const body = root?.matches('div.standard-rich-page') && !root.nextSibling ? root.innerHTML : html;
  return `<section class="template-rich-sheet word-doc-editor"><article>${body || '<p><br></p>'}</article></section>`;
}

const createBlankImportedWordPage = (sourcePage: string): string => {
  if (typeof document === 'undefined' || !sourcePage) {
    return '<section class="imported-docx"><article><p><br></p></article></section>';
  }

  const template = document.createElement('template');
  template.innerHTML = sourcePage.trim();
  const section = template.content.querySelector('section');
  if (!section) return '<section class="imported-docx"><article><p><br></p></article></section>';

  const clone = section.cloneNode(true) as HTMLElement;
  clone.removeAttribute('data-word-continuation');
  const articles = Array.from(clone.querySelectorAll(':scope > article'));
  articles.forEach((article, index) => {
    article.innerHTML = index === 0 ? '<p><br></p>' : '';
  });
  return clone.outerHTML;
};

const WORD_ARTICLE = ':scope > section:is(.imported-docx, .template-rich-sheet) > article';
const RICH_PARAGRAPH = 'p, div, li, h1, h2, h3, h4, h5, h6, blockquote';
const INLINE_OBJECT = 'img, svg, math';

// Measure selections in document text so they survive replacement of the page DOM.
function documentTextOffset(articles: HTMLElement[], node: Node, offset: number) {
  let length = 0;
  for (const article of articles) {
    if (article.contains(node)) {
      const prefix = document.createRange();
      prefix.selectNodeContents(article);
      prefix.setEnd(node, offset);
      return length + prefix.toString().length;
    }
    length += article.textContent.length;
  }
  return null;
}

function rangeFromTextOffsets(articles: HTMLElement[], start: number, end: number) {
  const range = document.createRange();
  let offset = 0;
  let foundStart = false;
  for (const article of articles) {
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const next = offset + node.length;
      if (!foundStart && start < next) {
        range.setStart(node, start - offset);
        foundStart = true;
      }
      if (foundStart && end <= next) {
        range.setEnd(node, end - offset);
        return range;
      }
      offset = next;
    }
  }
  return null;
}

const toggleCommands = new Set(['bold', 'italic', 'underline', 'strikeThrough', 'insertOrderedList', 'insertUnorderedList']);
const blockCommands = new Set(['formatBlock', 'indent', 'outdent', 'insertOrderedList', 'insertUnorderedList',
  'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull']);
const FONT_SIZES_PT = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 48, 72];

function replaceLegacyFontSize(article: HTMLElement, size: string) {
  for (const font of article.querySelectorAll<HTMLElement>('font[size="7"]')) {
    if (!font.style.fontSize) font.style.fontSize = size;
    font.removeAttribute('size');
  }
}

function formatArticle(article: HTMLElement, range: Range, command: string, value?: string) {
  const editor = article.closest<HTMLElement>('[data-document-body-editor]')!;
  const selection = window.getSelection()!;
  const block = blockCommands.has(command);
  const previousEditable = article.getAttribute('contenteditable');
  try {
    // Native block commands may split ancestors up to the editing host. Keep
    // the sheet, its margins and its header/footer outside that boundary.
    if (block) {
      editor.contentEditable = 'false';
      article.contentEditable = 'true';
    }
    (block ? article : editor).focus({ preventScroll: true });
    selection.removeAllRanges();
    selection.addRange(range);
    if (command === 'fontSize' && value) {
      // The native command accepts sizes 1–7. Use its generated markup to
      // apply an exact point size without disturbing the surrounding styles.
      replaceLegacyFontSize(article, 'xxx-large');
      document.execCommand('styleWithCSS', false, 'false');
      try {
        document.execCommand('fontSize', false, '7');
      } finally {
        document.execCommand('styleWithCSS', false, 'true');
      }
      replaceLegacyFontSize(article, value);
    } else {
      document.execCommand('styleWithCSS', false, 'true');
      if (!document.execCommand(command, false, value) && command === 'hiliteColor') {
        document.execCommand('backColor', false, value);
      }
    }
  } finally {
    if (block) {
      const result = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
      if (previousEditable === null) article.removeAttribute('contenteditable');
      else article.setAttribute('contenteditable', previousEditable);
      editor.contentEditable = 'true';
      editor.focus({ preventScroll: true });
      if (result && article.contains(result.commonAncestorContainer)) {
        selection.removeAllRanges();
        selection.addRange(result);
      }
    }
  }
}

function getRichPageEdge(editor: HTMLElement, atEnd: boolean): Range {
  const articles = Array.from(editor.querySelectorAll(WORD_ARTICLE));
  const body = (atEnd ? articles.at(-1) : articles[0]) ?? editor;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, node => {
    if (node instanceof Element) {
      if (node.matches('style, script, input, [contenteditable="false"]')) return NodeFilter.FILTER_REJECT;
      if (node.matches(`br, ${INLINE_OBJECT}`) || (node.matches(RICH_PARAGRAPH) && !node.hasChildNodes())) {
        return NodeFilter.FILTER_ACCEPT;
      }
    }
    if (node instanceof Text && node.length &&
      (node.data.trim() || node.parentElement?.closest(RICH_PARAGRAPH)?.matches('p, li, blockquote'))) {
      return NodeFilter.FILTER_ACCEPT;
    }
    return NodeFilter.FILTER_SKIP;
  });
  let edgeNode = walker.nextNode();
  if (atEnd) {
    for (let next = walker.nextNode(); next; next = walker.nextNode()) edgeNode = next;
  }

  const range = document.createRange();
  if (edgeNode instanceof Text) {
    range.setStart(edgeNode, atEnd ? edgeNode.length : 0);
  } else if (edgeNode instanceof Element && edgeNode.matches(`br, ${INLINE_OBJECT}`)) {
    if (atEnd && !edgeNode.matches('br')) range.setStartAfter(edgeNode);
    else range.setStartBefore(edgeNode);
  } else {
    range.selectNodeContents(edgeNode ?? body);
    range.collapse(!atEnd);
  }
  range.collapse(true);
  return range;
}

function isAtRichPageEdge(caret: Range, edge: Range, wholeLine: boolean) {
  if (wholeLine) {
    const caretBounds = caret.getBoundingClientRect();
    const edgeBounds = edge.getBoundingClientRect();
    if (caretBounds.height && edgeBounds.height) {
      return Math.abs(caretBounds.top - edgeBounds.top) < Math.min(caretBounds.height, edgeBounds.height) / 2;
    }
  }

  // Browsers can represent the same end of a line at different depths in the markup.
  const between = caret.cloneRange();
  const order = caret.comparePoint(edge.startContainer, edge.startOffset);
  if (!order) return true;
  const currentParagraph = paragraphAtCaret(caret);
  const edgeParagraph = paragraphAtCaret(edge);
  if (currentParagraph && edgeParagraph && !currentParagraph.contains(edgeParagraph) &&
    !edgeParagraph.contains(currentParagraph)) return false;
  if (order < 0) between.setStart(edge.startContainer, edge.startOffset);
  else between.setEnd(edge.startContainer, edge.startOffset);
  return !between.toString() && !between.cloneContents().querySelector(`br, ${INLINE_OBJECT}`);
}

function paragraphAtCaret(range: Range) {
  const node = range.startContainer;
  return (node instanceof Element ? node : node.parentElement)?.closest(RICH_PARAGRAPH);
}

function isBlankParagraph(paragraph: Element | null | undefined) {
  return paragraph?.matches('p, div') && !paragraph.textContent?.trim() &&
    paragraph.querySelectorAll('br').length <= 1 && !paragraph.querySelector(`table, ${INLINE_OBJECT}`);
}

// Starter content for previews and new documents
const STARTER_PRESETS = [
  {
    id: 'application',
    title: 'General Legal Application',
    type: 'application',
    custom_type_name: '',
    description: 'Legal application with a case caption and prayer for relief',
    content: `IN THE COURT OF {{court_name}}
CASE NO: {{case_number}}

IN THE MATTER OF:
{{client_name}} ... PETITIONER / APPLICANT

VERSUS

... OPPOSITE PARTY / RESPONDENT

APPLICATION UNDER PROVISIONS OF LAW

MOST RESPECTFULLY SHOWETH:
1. That the Applicant has filed the present matter before this Hon'ble Court.
2. That the facts and circumstances of the case are as set out hereunder.
3. That this application is made bonafide and in the interest of justice.

PRAYER:
Wherefore, in light of the above facts, it is most respectfully prayed that this Hon'ble Court may be pleased to:
a) Grant appropriate relief as prayed for;
b) Pass any other order(s) as this Hon'ble Court may deem fit.

DATED: {{today}}
PLACE: Bhubaneswar

ADVOCATE FOR APPLICANT
{{advocate_name}}`
  },
  {
    id: 'affidavit',
    title: 'General Supporting Affidavit',
    type: 'affidavit',
    custom_type_name: 'Affidavit',
    description: 'Standard sworn affidavit in support of petition or application',
    content: `BEFORE THE HON'BLE COURT OF {{court_name}}
IN CASE NO: {{case_number}}

AFFIDAVIT

I, {{client_name}}, aged about ___ years, resident of _________________________________, do hereby solemnly affirm and state on oath as under:

1. That I am the Petitioner/Deponent in the above-mentioned case and am fully conversant with the facts of the case.
2. That the contents of the accompanying petition/application have been drafted under my instructions and the facts stated therein are true and correct to my personal knowledge.
3. That no part of it is false and nothing material has been concealed therefrom.
4. That the annexures attached herewith are true copies of their respective originals.

DEPONENT

VERIFICATION:
Verified at Bhubaneswar on this {{today}}, that the contents of the above affidavit are true and correct to the best of my knowledge, and no part of it is false.

DEPONENT
Identified by me:
{{advocate_name}} (Advocate)`
  },
  {
    id: 'legal_notice',
    title: 'Formal Legal Demand Notice',
    type: 'legal_notice',
    custom_type_name: 'Legal Notice',
    description: 'Statutory demand notice issued under advocate instructions',
    content: `SPEED POST / REGISTERED A.D.

To,
[Recipient / Opposite Party Name]
[Address Line 1]
[Address Line 2]

SUBJECT: LEGAL NOTICE FOR AND ON BEHALF OF MY CLIENT {{client_name}}

Sir / Madam,

Under instructions from and on behalf of my client {{client_name}} (hereinafter referred to as "my Client"), I do hereby serve upon you this Legal Notice:

1. That my Client is a law-abiding citizen having legitimate legal claims and rights.
2. That pursuant to agreed terms and applicable laws, you were legally obligated to perform your commitments, but you have failed and neglected to do so.
3. That due to your unilateral acts and omission, my Client has suffered significant hardship and monetary damages.

NOW THEREFORE, through this legal notice, you are hereby called upon to comply with the demands within a period of 15 (fifteen) days from the receipt of this notice, failing which my Client shall be constrained to initiate appropriate civil and criminal proceedings against you in the competent Court of {{court_name}}, at your sole risk, cost, and consequences.

A copy of this notice is retained in my office for future legal reference.

Date: {{today}}

{{advocate_name}}
Advocate for the Client`
  },
  {
    id: 'power_of_attorney',
    title: 'Special Power of Attorney',
    type: 'power_of_attorney',
    custom_type_name: 'Power of Attorney',
    description: 'Authorization deed for case representation and signing',
    content: `SPECIAL POWER OF ATTORNEY

KNOW ALL MEN BY THESE PRESENTS that I, {{client_name}}, do hereby nominate, constitute, and appoint {{advocate_name}}, Advocate, to be my true and lawful attorney in respect of Case No. {{case_number}} pending before {{court_name}}.

I hereby empower my said attorney to:
1. Appear, plead, and act on my behalf before the Court, tribunals, and authorities.
2. Present, file, verify, sign petitions, affidavits, rejoinders, and applications.
3. Receive summons, notices, documents, and copies of orders.
4. Take all necessary legal steps for the effective conduct of the aforesaid case.

AND I hereby agree that all acts, deeds, and things lawfully done by my said attorney shall be deemed to have been done by me personally.

IN WITNESS WHEREOF, I have executed this Special Power of Attorney on this {{today}}.

EXECUTANT / PRINCIPAL:
{{client_name}}

ACCEPTED:
{{advocate_name}} (Advocate)`
  },
  {
    id: 'agreement',
    title: 'Mutual Settlement / Legal Agreement',
    type: 'agreement',
    custom_type_name: 'Agreement',
    description: 'Contractual agreement outlining mutual covenants between parties',
    content: `MEMORANDUM OF AGREEMENT / SETTLEMENT

This Agreement is made and entered into on this {{today}} at Bhubaneswar:

BY AND BETWEEN:
{{client_name}} (hereinafter referred to as the "FIRST PARTY")

AND

[Second Party Name] (hereinafter referred to as the "SECOND PARTY").

WHEREAS the parties are desirous of resolving and formalizing their legal rights and obligations in relation to Case No. {{case_number}} before {{court_name}}.

NOW THIS AGREEMENT WITNESSETH AS FOLLOWS:
1. The Parties acknowledge that this agreement is executed voluntarily and without any coercion or undue influence.
2. The First Party and Second Party mutually agree to adhere strictly to the terms covenants enumerated herein.
3. Any dispute arising out of or in connection with this agreement shall be subject to the exclusive jurisdiction of the competent courts in {{court_name}}.

IN WITNESS WHEREOF, the parties hereto have signed this Agreement on the day and year first above written.

FIRST PARTY:                              SECOND PARTY:
{{client_name}}                           [Name]

WITNESS 1:                                WITNESS 2:
_________________________                 _________________________`
  }
];

// Dynamic visual line capacity limits per A4 page (synchronized 1-to-1 with ReportLab PDF):
// - Page 1 (with Header & Caption Box):
//     - If single/last page (includes Signature block): 26 lines (~570px)
//     - If multi-page (no signature on Page 1, fills completely to bottom): 36 lines (~790px)
// - Subsequent pages:
//     - If last page (includes Signature block): 36 lines (~790px)
//     - If middle page (fills completely to bottom): 42 lines (~920px)
export const PAGE_1_MAX_LINES = 26;
export const PAGE_N_MAX_LINES = 36;

export const getPageMaxLines = (pageIndex: number, isLastPage: boolean): number => {
  if (pageIndex === 0) {
    return isLastPage ? 26 : 36;
  }
  return isLastPage ? 36 : 42;
};

export const getPageMaxScrollHeight = (pageIndex: number, isLastPage: boolean): number => {
  if (pageIndex === 0) {
    return isLastPage ? 570 : 790;
  }
  return isLastPage ? 790 : 920;
};

/**
 * Estimates visual rendered line count taking soft wrapping into account (~76 chars/line matching A4 paper width)
 */
export const estimateVisualLines = (rawLine: string, charsPerLine = 76): number => {
  if (rawLine.length === 0) return 1;
  return Math.max(1, Math.ceil(rawLine.length / charsPerLine));
};

/**
 * Counts total visual lines in a block of text.
 */
export const countTotalVisualLines = (text: string): number => {
  if (!text) return 0;
  const rawLines = text.split('\n');
  return rawLines.reduce((acc, line) => acc + estimateVisualLines(line), 0);
};

/**
 * Splits text into [fit, overflow] based on visual line capacity.
 * Splits cleanly at paragraph or word boundaries without breaking words.
 */
export const splitTextByLineCapacity = (
  text: string,
  maxLines: number,
  charsPerLine = 76
): { fit: string; overflow: string } => {
  if (!text) return { fit: '', overflow: '' };

  const rawLines = text.split('\n');
  let currentLines = 0;
  const fitLines: string[] = [];
  const overflowLines: string[] = [];
  let isOverflowing = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const visualLines = estimateVisualLines(line, charsPerLine);

    if (!isOverflowing) {
      if (currentLines + visualLines <= maxLines) {
        fitLines.push(line);
        currentLines += visualLines;
      } else {
        // Line pushes past maxLines
        const linesRemaining = maxLines - currentLines;
        if (linesRemaining > 0 && line.length > charsPerLine) {
          const maxCharsCanFit = linesRemaining * charsPerLine;
          const spaceIdx = line.lastIndexOf(' ', maxCharsCanFit);
          if (spaceIdx > 15) {
            fitLines.push(line.substring(0, spaceIdx));
            overflowLines.push(line.substring(spaceIdx + 1));
          } else {
            overflowLines.push(line);
          }
        } else {
          overflowLines.push(line);
        }
        isOverflowing = true;
      }
    } else {
      overflowLines.push(line);
    }
  }

  return {
    fit: fitLines.join('\n'),
    overflow: overflowLines.join('\n')
  };
};

/**
 * Automatically paginates long text across A4 pages respecting line limits.
 * Synchronized 1-to-1 with backend ReportLab PDF engine:
 * - If total content fits on Page 1 with signature block (<= 36 lines): renders as 1 single page!
 * - If multi-page: Page 1 fills completely down to bottom boundary (41 lines), Page 2+ up to 46 lines (44 on last page).
 */
export const autoPaginateDocument = (text: string): string[] => {
  if (!text) return [''];

  // Strip artificial page break markers to extract the natural continuous stream of lines
  const rawContent = text.split(/\n*---PAGE_BREAK---\n*/).join('\n');
  const allLines = rawContent.split('\n');

  // Trim trailing empty lines
  while (allLines.length > 0 && allLines[allLines.length - 1].trim() === '') {
    allLines.pop();
  }
  if (allLines.length === 0) return [''];

  const estLineVisual = (l: string): number => {
    if (!l || !l.trim()) return 1;
    return Math.max(1, Math.ceil(l.length / 76));
  };

  const totalVisual = allLines.reduce((acc, l) => acc + estLineVisual(l), 0);

  // Single page check: fits comfortably on Page 1 with signature block (<= 26 lines)
  if (totalVisual <= 26) {
    return [allLines.join('\n')];
  }

  // If totalVisual is between 27 and 36 lines:
  // All lines fit comfortably on Page 1 (which holds up to 36 lines), but signature block moves to Page 2!
  if (totalVisual <= 36) {
    return [allLines.join('\n'), ''];
  }

  // Multi-page layout: Page 1 fills completely down to bottom (36 lines), Page 2+ up to 42 lines (36 on last page)
  const resultPages: string[] = [];
  let currentPageLines: string[] = [];
  let currentVisual = 0;
  let pageIdx = 0;

  let i = 0;
  while (i < allLines.length) {
    const line = allLines[i];
    const lineVisual = estLineVisual(line);

    const remainingVisual = allLines.slice(i).reduce((acc, l) => acc + estLineVisual(l), 0);
    const capWithSig = pageIdx === 0 ? 26 : 36;
    const capWithoutSig = pageIdx === 0 ? 36 : 42;

    if (currentVisual + remainingVisual <= capWithSig) {
      currentPageLines.push(...allLines.slice(i));
      resultPages.push(currentPageLines.join('\n'));
      currentPageLines = [];
      break;
    }

    if (currentVisual + lineVisual <= capWithoutSig) {
      currentPageLines.push(line);
      currentVisual += lineVisual;
      i++;
    } else {
      // Current page is full down to bottom boundary!
      if (currentPageLines.length > 0) {
        resultPages.push(currentPageLines.join('\n'));
      }
      currentPageLines = [line];
      currentVisual = lineVisual;
      pageIdx++;
      i++;
    }
  }

  if (currentPageLines.length > 0) {
    resultPages.push(currentPageLines.join('\n'));
  }

  return resultPages.length > 0 ? resultPages : [''];
};

/**
 * Maps (pageIndex, localCaret) to global character offset across continuous document stream
 */
export const getGlobalCaret = (pagesList: string[], pageIndex: number, localCaret: number): number => {
  let global = 0;
  for (let i = 0; i < pageIndex && i < pagesList.length; i++) {
    global += (pagesList[i] || '').length + 1; // +1 for boundary newline
  }
  return global + Math.max(0, Math.min(localCaret, (pagesList[pageIndex] || '').length));
};

/**
 * Maps global character offset back to a specific page and local caret
 */
export const getLocalCaret = (pagesList: string[], globalCaret: number): { pageIndex: number; localCaret: number } => {
  if (pagesList.length === 0) return { pageIndex: 0, localCaret: 0 };
  let accum = 0;
  for (let i = 0; i < pagesList.length; i++) {
    const pageLen = (pagesList[i] || '').length;
    if (globalCaret <= accum + pageLen || i === pagesList.length - 1) {
      return {
        pageIndex: i,
        localCaret: Math.max(0, Math.min(pageLen, globalCaret - accum))
      };
    }
    accum += pageLen + 1;
  }
  return { pageIndex: 0, localCaret: 0 };
};

export default function PersonalizedTemplatesManager({
  caseId,
  clientId,
  caseData,
  role = 'advocate',
  accent = '#7c3aed',
  onAddedToAllDocuments
}: Props) {
  const [templates, setTemplates] = useState<PersonalizedTemplateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');

  // Editor modal/view state
  const [isEditing, setIsEditing] = useState(false);
  const [activeTemplate, setActiveTemplate] = useState<PersonalizedTemplateItem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [actionInProgressId, setActionInProgressId] = useState<string | null>(null);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);
  const [previewPreset, setPreviewPreset] = useState<(typeof STARTER_PRESETS)[number] | null>(null);
  const starterDialogRef = useRef<HTMLDialogElement>(null);
  const starterDialogTitleId = useId();

  useEffect(() => {
    const dialog = starterDialogRef.current;
    if (previewPreset && dialog && !dialog.open) dialog.showModal();
  }, [previewPreset]);

  const closeStarterPreview = () => {
    setPreviewPreset(null);
    starterDialogRef.current?.close();
  };

  // Snapshot to detect unsaved changes when navigating back
  const importedFilePendingSave = useRef(false);
  const savedSignatureBlock = useRef(false);
  const initialDataRef = useRef<TemplateEditorData>({
    title: '',
    template_type: 'custom',
    custom_type_name: '',
    description: '',
    content: '',
    show_document_header: false
  });

  const [formData, setFormData] = useState<TemplateEditorData>(initialDataRef.current);
  // Multi-page state for A4 document editing
  const [pages, setPages] = useState<string[]>(['']);
  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  const [isSideRailCollapsed, setIsSideRailCollapsed] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1024);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const paperDeskRef = useRef<HTMLDivElement>(null);
  const [fitScale, setFitScale] = useState(1);
  useLayoutEffect(() => {
    const desk = paperDeskRef.current;
    if (!isEditing || !desk) return;
    const sheets = Array.from(desk.querySelectorAll<HTMLElement>('.template-a4-paper'));
    const fit = () => {
      const style = getComputedStyle(desk);
      const available = desk.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const widest = Math.max(...sheets.map(sheet => parseFloat(getComputedStyle(sheet).width)));
      if (available > 0 && widest > 0) setFitScale(Math.min(1, available / widest));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(desk);
    sheets.forEach(sheet => observer.observe(sheet));
    return () => observer.disconnect();
  }, [isEditing, pages.length]);
  const pageTextareaRefs = useRef<{ [key: number]: HTMLTextAreaElement | null }>({});
  const htmlEditorRefs = useRef<{ [key: number]: HTMLDivElement | null }>({});
  const richSelectionRef = useRef<{ pageIndex: number; range: Range } | null>(null);
  const applyingFormatRef = useRef(false);
  const pendingFontSizeRef = useRef<{
    article: HTMLElement;
    size: string;
    existingLargeSpans: Set<HTMLElement>;
  } | null>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const editorArticles = () => Object.values(htmlEditorRefs.current).flatMap(
    editor => editor ? Array.from(editor.querySelectorAll<HTMLElement>(WORD_ARTICLE)) : []
  );
  const pendingWordCaretRef = useRef<{ caret: WordPageCaret; previousPage: number } | null>(null);
  const editedWordPageRef = useRef<number | undefined>(undefined);
  const isComposingWordTextRef = useRef(false);
  const caretPositionsRef = useRef<{ [key: number]: { start: number; end: number } }>({});
  const autoRebalanceDebounceRef = useRef<NodeJS.Timeout | null>(null);
  // Word document (.docx) import state & ref
  const wordFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isImportingWord, setIsImportingWord] = useState<boolean>(false);
  // DOCX layout state: docx-preview supplies page HTML plus document-level CSS.
  const [importedHtmlPages, setImportedHtmlPages] = useState<string[]>([]);
  const [importedDocxStyles, setImportedDocxStyles] = useState<string>('');
  const [htmlContentRevision, setHtmlContentRevision] = useState<number>(0);
  const isImportedWordDocument = Boolean(
    importedDocxStyles || formData.description.toLowerCase().includes('imported from word file')
  );
  // Signature block toggle — user-controlled via side panel (off by default)
  const headingRef = useRef<HTMLDivElement>(null);
  const signatureRef = useRef<HTMLDivElement>(null);
  const [showSignatureBlock, setShowSignatureBlock] = useState<boolean>(false);

  // History stack for Undo / Redo
  type HistoryEntry = {
    pages: string[];
    content: string;
    activePageIndex: number;
    title: string;
    showDocumentHeader?: boolean;
  };
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const isHistoryNavigatingRef = useRef(false);
  const historyDebounceRef = useRef<NodeJS.Timeout | null>(null);

  // When a fresh import or edit load brings new HTML pages, push them into the contentEditable DOM nodes
  // (needed because the ref-based editor doesn't re-render on state changes — intentionally)
  useLayoutEffect(() => {
    if (importedHtmlPages.length === 0) return;
    importedHtmlPages.forEach((html, idx) => {
      const el = htmlEditorRefs.current[idx];
      if (el && el.innerHTML !== html) {
        el.innerHTML = html || '';
      }
    });
    const extent = pendingSelectionRef.current;
    pendingSelectionRef.current = null;
    if (extent) {
      const range = rangeFromTextOffsets(editorArticles(), extent.start, extent.end);
      if (range) {
        const pageIndex = importedHtmlPages.findIndex((_, i) => htmlEditorRefs.current[i]?.contains(range.startContainer));
        htmlEditorRefs.current[pageIndex]?.focus({ preventScroll: true });
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        richSelectionRef.current = { pageIndex, range: range.cloneRange() };
        setActivePageIndex(pageIndex);
      }
    }
    const pending = pendingWordCaretRef.current;
    pendingWordCaretRef.current = null;
    if (!pending) return;

    const { caret, previousPage } = pending;
    const editor = htmlEditorRefs.current[caret.pageIndex];
    const node = editor && wordCaretNode(editor, caret.path);
    const selection = window.getSelection();
    if (editor && node && selection) {
      editor.focus({ preventScroll: true });
      selection.collapse(node, caret.offset);
      richSelectionRef.current = { pageIndex: caret.pageIndex, range: selection.getRangeAt(0).cloneRange() };
      setActivePageIndex(caret.pageIndex);
      if (caret.pageIndex !== previousPage) {
        const paragraph = (node instanceof Element ? node : node.parentElement)?.closest('p, div, li, td');
        paragraph?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importedHtmlPages.length, htmlContentRevision]);

  const repaginateImportedWord = (currentPages: string[], editedPage?: number) => {
    const focusedPage = currentPages.findIndex((_, idx) => htmlEditorRefs.current[idx] === document.activeElement);
    const editor = htmlEditorRefs.current[focusedPage];
    const caret = editor ? captureWordCaret(editor, focusedPage) : undefined;
    const { pages: nextPages, caret: nextCaret } = paginateWordEdit(currentPages, caret, editedPage, {
      header: headingRef.current?.offsetHeight ?? 0,
      signature: signatureRef.current?.offsetHeight ?? 0,
    });
    if (nextPages.length === currentPages.length && nextPages.every((page, idx) => page === currentPages[idx])) {
      return currentPages;
    }

    const selection = window.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed) {
      const range = selection.getRangeAt(0);
      const articles = editorArticles();
      const start = documentTextOffset(articles, range.startContainer, range.startOffset);
      const end = documentTextOffset(articles, range.endContainer, range.endOffset);
      if (start !== null && end !== null) pendingSelectionRef.current = { start, end };
    }
    pendingWordCaretRef.current = nextCaret ? { caret: nextCaret, previousPage: focusedPage } : null;
    richSelectionRef.current = null;

    const content = serializeImportedWordContent(importedDocxStyles, nextPages);
    if (activeTemplate && initialDataRef.current.content === serializeImportedWordContent(importedDocxStyles, currentPages)) {
      initialDataRef.current = { ...initialDataRef.current, content };
    }
    setImportedHtmlPages(nextPages);
    setPages(nextPages);
    setFormData(previous => ({ ...previous, content }));
    setActivePageIndex(index => Math.min(index, nextPages.length - 1));
    setHtmlContentRevision(revision => revision + 1);
    return nextPages;
  };

  useEffect(() => {
    if (!isEditing || !importedHtmlPages.length) return;
    let cancelled = false;
    const frame = window.requestAnimationFrame(async () => {
      await document.fonts.ready;
      if (!cancelled && !isComposingWordTextRef.current) {
        const editedPage = editedWordPageRef.current;
        editedWordPageRef.current = undefined;
        repaginateImportedWord(importedHtmlPages, editedPage);
      }
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
    // Recompute when the editable page HTML or imported Word stylesheet changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, importedDocxStyles, importedHtmlPages, showSignatureBlock, formData.title]);

  const recordHistory = (
    newPages: string[],
    newContent: string,
    newPageIndex: number,
    title: string,
    immediate: boolean = false,
    showDocumentHeader = formData.show_document_header
  ) => {
    if (isHistoryNavigatingRef.current) return;

    const performRecord = () => {
      setHistory(prevHistory => {
        const sliced = historyIndex >= 0 ? prevHistory.slice(0, historyIndex + 1) : [];
        if (
          sliced.length > 0 &&
          sliced[sliced.length - 1].content === newContent &&
          sliced[sliced.length - 1].pages.join('---') === newPages.join('---') &&
          sliced[sliced.length - 1].title === title &&
          sliced[sliced.length - 1].showDocumentHeader === showDocumentHeader
        ) {
          return prevHistory;
        }
        const newEntry: HistoryEntry = {
          pages: [...newPages],
          content: newContent,
          activePageIndex: newPageIndex,
          title,
          showDocumentHeader
        };
        const updated = [...sliced, newEntry];
        if (updated.length > 60) updated.shift();
        setHistoryIndex(updated.length - 1);
        return updated;
      });
    };

    if (immediate) {
      if (historyDebounceRef.current) {
        clearTimeout(historyDebounceRef.current);
        historyDebounceRef.current = null;
      }
      performRecord();
    } else {
      if (historyDebounceRef.current) {
        clearTimeout(historyDebounceRef.current);
      }
      historyDebounceRef.current = setTimeout(() => {
        performRecord();
      }, 350);
    }
  };

  const captureRichTextSelection = (pageIndex: number = activePageIndex) => {
    const editor = htmlEditorRefs.current[pageIndex];
    const selection = window.getSelection();
    if (!editor || !selection?.rangeCount) return;

    const range = selection.getRangeAt(0);
    const first = Object.values(htmlEditorRefs.current).findIndex(el => el?.contains(range.startContainer));
    if (first >= 0 && Object.values(htmlEditorRefs.current).some(el => el?.contains(range.endContainer))) {
      richSelectionRef.current = { pageIndex: first, range: range.cloneRange() };
    }
  };

  const syncRichTextPage = (
    pageIndex: number,
    immediateHistory: boolean = false,
    sourcePages: string[] = importedHtmlPages
  ) => {
    const updatedPages = sourcePages.map((html, idx) => (
      htmlEditorRefs.current[idx]?.innerHTML || html
    ));
    const editor = htmlEditorRefs.current[pageIndex];
    if (editor) updatedPages[pageIndex] = editor.innerHTML;
    editedWordPageRef.current = pageIndex;

    const combined = serializeImportedWordContent(importedDocxStyles, updatedPages);
    setImportedHtmlPages(updatedPages);
    setPages(updatedPages);
    setFormData(previous => ({ ...previous, content: combined }));
    recordHistory(updatedPages, combined, pageIndex, formData.title, immediateHistory);
  };

  const focusRichPage = (pageIndex: number, atEnd: boolean, reveal: boolean) => {
    const editor = htmlEditorRefs.current[pageIndex];
    const selection = window.getSelection();
    if (!editor || !selection) return;
    const range = getRichPageEdge(editor, atEnd);

    editor.focus({ preventScroll: true });
    selection.removeAllRanges();
    selection.addRange(range);
    richSelectionRef.current = { pageIndex, range: range.cloneRange() };
    setActivePageIndex(pageIndex);
    if (reveal) {
      const caretY = range.getBoundingClientRect().top;
      const block = paragraphAtCaret(range) ?? editor;
      const outOfView = caretY < 144 || caretY > window.innerHeight - 48;
      block.scrollIntoView({ block: outOfView ? 'center' : 'nearest', inline: 'nearest' });
    }
  };

  const handleRichPageKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, pageIndex: number) => {
    const { key, currentTarget: editor } = event;
    const backward = key === 'ArrowUp' || key === 'ArrowLeft' || key === 'Backspace';
    if ((!backward && key !== 'ArrowDown' && key !== 'ArrowRight') ||
      event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;

    const targetPage = pageIndex + (backward ? -1 : 1);
    const adjacentEditor = htmlEditorRefs.current[targetPage];
    const selection = window.getSelection();
    if (!adjacentEditor || !selection?.isCollapsed || !selection.rangeCount) return;
    const caret = selection.getRangeAt(0);
    if (!editor.contains(caret.startContainer)) return;
    if (importedDocxStyles && !Array.from(editor.querySelectorAll(WORD_ARTICLE)).some(
      article => article.contains(caret.startContainer)
    )) return;

    const edge = getRichPageEdge(editor, !backward);
    if (!isAtRichPageEdge(caret, edge, key === 'ArrowUp' || key === 'ArrowDown')) return;
    event.preventDefault();

    if (key === 'Backspace' && editor.querySelector(':scope > section[data-word-continuation]')) {
      const firstParagraph = paragraphAtCaret(edge);
      const previousParagraph = paragraphAtCaret(getRichPageEdge(adjacentEditor, true));
      if (firstParagraph && firstParagraph !== editor && isBlankParagraph(firstParagraph)) {
        firstParagraph.remove();
        focusRichPage(targetPage, true, true);
        syncRichTextPage(targetPage);
        return;
      }
      if (previousParagraph && previousParagraph !== adjacentEditor && isBlankParagraph(previousParagraph)) {
        previousParagraph.remove();
        focusRichPage(targetPage, true, true);
        syncRichTextPage(targetPage);
        return;
      }
      if (firstParagraph?.matches('p[data-word-block-continuation], div[data-word-block-continuation], blockquote[data-word-block-continuation]')) {
        focusRichPage(targetPage, true, true);
        // This is the same paragraph on both sheets, so delete the preceding character.
        document.execCommand('delete');
        return;
      }
    }
    // At a hard break or a separate paragraph, move focus without deleting text.
    focusRichPage(targetPage, backward, true);
  };

  const executeRichTextCommand = (command: string, value?: string, sourcePages = importedHtmlPages) => {
    const selection = window.getSelection();
    if (!selection) return;
    captureRichTextSelection();
    const saved = richSelectionRef.current;
    const stored = saved?.range;
    const pageIndex = saved?.range.startContainer.isConnected ? saved.pageIndex : activePageIndex;
    const editor = htmlEditorRefs.current[pageIndex];
    if (!editor) return;
    const range = stored?.startContainer.isConnected ? stored : getRichPageEdge(editor, true);
    const articles = editorArticles();
    const targets = articles.filter(article => range.intersectsNode(article));
    if (!targets.length) return;

    const multi = targets.length > 1;
    const start = multi ? documentTextOffset(articles, range.startContainer, range.startOffset) : null;
    const end = multi ? documentTextOffset(articles, range.endContainer, range.endOffset) : null;
    applyingFormatRef.current = true;
    try {
      const parts = targets.map(article => {
        const part = range.cloneRange();
        if (!article.contains(part.startContainer)) part.setStart(article, 0);
        if (!article.contains(part.endContainer)) part.setEnd(article, article.childNodes.length);
        return { article, part };
      });
      // A mixed selection gets one toggle decision across all editing hosts.
      const states = multi && toggleCommands.has(command) ? parts.map(({ part }) => {
        selection.removeAllRanges();
        selection.addRange(part);
        return document.queryCommandState(command) && !document.queryCommandIndeterm(command);
      }) : [];
      const turnOn = states.some(enabled => !enabled);
      parts.forEach(({ article, part }, index) => {
        if (command === 'fontSize' && value) {
          pendingFontSizeRef.current = part.collapsed ? {
            article,
            size: value,
            existingLargeSpans: new Set(Array.from(article.querySelectorAll<HTMLElement>('span[style]'))
              .filter(span => span.style.fontSize === 'xxx-large')),
          } : null;
        }
        if (!states.length || states[index] !== turnOn) formatArticle(article, part, command, value);
      });
      if (start !== null && end !== null) {
        const restored = rangeFromTextOffsets(articles, start, end);
        if (restored) {
          selection.removeAllRanges();
          selection.addRange(restored);
        }
      }
    } finally {
      applyingFormatRef.current = false;
    }
    captureRichTextSelection(pageIndex);
    syncRichTextPage(pageIndex, true, sourcePages);
    if (multi) editedWordPageRef.current = undefined;
  };

  const promotePlainDocumentAndFormat = (command: string, value?: string) => {
    const pageIndex = Math.min(activePageIndex, Math.max(0, pages.length - 1));
    const textarea = pageTextareaRefs.current[pageIndex];
    const pageText = pages[pageIndex] || '';
    const start = textarea?.selectionStart ?? caretPositionsRef.current[pageIndex]?.start ?? pageText.length;
    const end = textarea?.selectionEnd ?? caretPositionsRef.current[pageIndex]?.end ?? start;
    const richPages = pages.map((plainPage, index) => prepareSheet(
      index === pageIndex
        ? plainTextToRichBlocks(plainPage, start, end)
        : plainTextToRichBlocks(plainPage)
    ));

    // Fit the pages before setting a typing style. Replacing the editor DOM
    // afterwards would clear the browser's pending bold, font or color.
    const fitted = paginateWordEdit(richPages, undefined, undefined, {
      header: headingRef.current?.offsetHeight ?? 0,
      signature: signatureRef.current?.offsetHeight ?? 0,
    }).pages;
    flushSync(() => {
      setImportedHtmlPages(fitted);
      setImportedDocxStyles('');
      setPages(fitted);
      setFormData(previous => ({ ...previous, content: serializeImportedWordContent('', fitted) }));
      setHtmlContentRevision(revision => revision + 1);
    });

    const firstPage = fitted.findIndex(html => html.includes('data-editor-selection-start'));
    const lastPage = fitted.findIndex(html => html.includes('data-editor-selection-end'));
    const editor = htmlEditorRefs.current[firstPage];
    const startMarker = editor?.querySelector('[data-editor-selection-start]');
    const endMarker = htmlEditorRefs.current[lastPage]?.querySelector('[data-editor-selection-end]');
    if (!editor || !startMarker || !endMarker) return;
    editor.focus({ preventScroll: true });
    const range = document.createRange();
    range.setStartAfter(startMarker);
    range.setEndBefore(endMarker);
    startMarker.remove();
    endMarker.remove();
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    richSelectionRef.current = { pageIndex: firstPage, range: range.cloneRange() };
    executeRichTextCommand(command, value, fitted);
  };

  const applyRichTextCommand = (command: string, value?: string) => {
    if (importedHtmlPages.length === 0) {
      promotePlainDocumentAndFormat(command, value);
      return;
    }
    executeRichTextCommand(command, value);
  };

  const handleUndo = () => {
    if (historyIndex <= 0) return;
    const targetIndex = historyIndex - 1;
    const entry = history[targetIndex];
    if (!entry) return;

    isHistoryNavigatingRef.current = true;
    setHistoryIndex(targetIndex);
    setPages(entry.pages);
    const richEntry = entry.pages.some(page => /^\s*<section\b[^>]*class=["'][^"']*(?:template-rich-sheet|imported-docx)\b/i.test(page));
    setImportedHtmlPages(richEntry ? entry.pages : []);
    setHtmlContentRevision(revision => revision + 1);
    setActivePageIndex(entry.activePageIndex);
    setFormData(prev => ({
      ...prev,
      title: entry.title !== undefined ? entry.title : prev.title,
      content: entry.content,
      show_document_header: entry.showDocumentHeader
    }));

    setTimeout(() => {
      isHistoryNavigatingRef.current = false;
      const textarea = pageTextareaRefs.current[entry.activePageIndex];
      if (textarea) {
        try {
          textarea.focus({ preventScroll: true });
        } catch (e) { }
      }
    }, 50);
  };

  const handleRedo = () => {
    if (historyIndex >= history.length - 1 || historyIndex === -1) return;
    const targetIndex = historyIndex + 1;
    const entry = history[targetIndex];
    if (!entry) return;

    isHistoryNavigatingRef.current = true;
    setHistoryIndex(targetIndex);
    setPages(entry.pages);
    const richEntry = entry.pages.some(page => /^\s*<section\b[^>]*class=["'][^"']*(?:template-rich-sheet|imported-docx)\b/i.test(page));
    setImportedHtmlPages(richEntry ? entry.pages : []);
    setHtmlContentRevision(revision => revision + 1);
    setActivePageIndex(entry.activePageIndex);
    setFormData(prev => ({
      ...prev,
      title: entry.title !== undefined ? entry.title : prev.title,
      content: entry.content,
      show_document_header: entry.showDocumentHeader
    }));

    setTimeout(() => {
      isHistoryNavigatingRef.current = false;
      const textarea = pageTextareaRefs.current[entry.activePageIndex];
      if (textarea) {
        try {
          textarea.focus({ preventScroll: true });
        } catch (e) { }
      }
    }, 50);
  };

  const handleGlobalKeyDown = React.useEffectEvent((e: KeyboardEvent) => {
    const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
    const modKey = isMac ? e.metaKey : e.ctrlKey;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const isDocumentBodyEditor = Boolean(target?.closest('[data-document-body-editor="true"]'));

    if (modKey && !e.altKey) {
      if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (e.key === 'y' || e.key === 'Y') {
        e.preventDefault();
        e.stopPropagation();
        handleRedo();
      } else if (isDocumentBodyEditor && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        applyRichTextCommand('bold');
      } else if (isDocumentBodyEditor && (e.key === 'i' || e.key === 'I')) {
        e.preventDefault();
        applyRichTextCommand('italic');
      } else if (isDocumentBodyEditor && (e.key === 'u' || e.key === 'U')) {
        e.preventDefault();
        applyRichTextCommand('underline');
      }
    }
  });

  useEffect(() => {
    if (!isEditing) return;
    window.addEventListener('keydown', handleGlobalKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleGlobalKeyDown, { capture: true });
  }, [isEditing]);

  const isAdvocateRole = role === 'advocate' || role === 'super-admin' || role === 'firm-admin' || role === 'admin';

  // Available case variables for insertion
  const caseVariables = useMemo(() => {
    const todayStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    return [
      { key: 'client_name', label: 'Client Name', value: caseData?.client_name || caseData?.client?.full_name || 'Client' },
      { key: 'case_number', label: 'Case Number', value: caseData?.case_number || 'MURD999' },
      { key: 'court_name', label: 'Court Name', value: caseData?.court_name || caseData?.court || 'District Court' },
      { key: 'case_title', label: 'Case Title', value: caseData?.title || caseData?.case_title || 'Case Title' },
      { key: 'advocate_name', label: 'Advocate Name', value: caseData?.assigned_advocate_name || 'Advocate' },
      { key: 'today', label: 'Current Date', value: todayStr },
    ];
  }, [caseData]);

  // Helper to substitute {{var}} placeholders with real case values
  const substituteVariables = (text: string) => {
    if (!text) return '';
    let result = text;
    caseVariables.forEach(v => {
      const reg = new RegExp(`\\{\\{\\s*${v.key}\\s*\\}\\}`, 'gi');
      result = result.replace(reg, v.value);
    });
    return result;
  };

  // Helper to split document content into A4 pages (with intelligent auto-pagination)
  const splitContentIntoPages = (text: string): string[] => {
    if (!text) return [''];
    return autoPaginateDocument(text);
  };

  // Continuous real-time document rebalancer across all A4 pages:
  // - Consolidates extra pages when text shrinks or fits on a single page (<= 36 lines)
  // - Eliminates bottom gaps by pulling words up from following pages
  // - Splits overflows cleanly across pages with smooth caret handover
  const performContinuousRebalance = (
    currentPagesList: string[],
    activePageIdx: number,
    localCaretPos?: number
  ) => {
    // Safety guard 1: If user is actively typing or editing on Page 2+ (activePageIdx > 0),
    // NEVER collapse the document to fewer pages than the active page index!
    if (activePageIdx > 0 && currentPagesList.length > activePageIdx) {
      const activeText = currentPagesList[activePageIdx] || '';
      // If the active page is empty (just created via Enter or Add Page), do not collapse!
      if (!activeText.trim()) {
        return;
      }
    }

    const fullText = currentPagesList.join('\n\n---PAGE_BREAK---\n\n');
    const repaginated = autoPaginateDocument(fullText);

    // Safety guard 2: Never delete the active page the user is currently focused on!
    if (activePageIdx >= repaginated.length) {
      return;
    }

    // If repaginated matches currentPagesList exactly, no update needed
    if (
      repaginated.length === currentPagesList.length &&
      repaginated.every((p, idx) => p === currentPagesList[idx])
    ) {
      return;
    }

    const curLocal = localCaretPos !== undefined
      ? localCaretPos
      : (caretPositionsRef.current[activePageIdx]?.start ?? (currentPagesList[activePageIdx] || '').length);

    const globalPos = getGlobalCaret(currentPagesList, activePageIdx, curLocal);
    const { pageIndex: targetPage, localCaret: targetLocalCaret } = getLocalCaret(repaginated, globalPos);

    setPages(repaginated);
    const combined = repaginated.join('\n\n---PAGE_BREAK---\n\n');
    setFormData(f => ({ ...f, content: combined }));
    recordHistory(repaginated, combined, targetPage, formData.title, false);

    // Only transfer focus if the target page actually changed (i.e. cross-page boundary handover)
    // If typing on the same page, do not steal or re-set selection to preserve native browser typing
    if (targetPage !== activePageIdx) {
      setActivePageIndex(targetPage);
      setTimeout(() => {
        const el = pageTextareaRefs.current[targetPage];
        if (el) {
          try {
            el.focus({ preventScroll: false });
            el.setSelectionRange(targetLocalCaret, targetLocalCaret);
          } catch (e) { }
        }
      }, 40);
    }
  };

  // Google Docs style continuous typing & live auto-paging:
  // 1. Instantly auto-flows to next page when text touches/exceeds page bottom boundary
  // 2. Automatically pulls text up to eliminate bottom gaps when text is deleted
  // 3. Automatically collapses extra pages into a single page when document fits
  const handlePageContentChange = (pageIndex: number, newPageContent: string, explicitCaret?: number) => {
    const isLastPage = pageIndex === pages.length - 1;
    const maxAllowedLines = getPageMaxLines(pageIndex, isLastPage);
    const currentLines = countTotalVisualLines(newPageContent);
    const currentCaret = explicitCaret !== undefined ? explicitCaret : (caretPositionsRef.current[pageIndex]?.start ?? newPageContent.length);

    // 1. ALWAYS update the current page text immediately for crisp, native 0-lag typing!
    const nextPages = [...pages];
    nextPages[pageIndex] = newPageContent;
    setPages(nextPages);

    const combined = nextPages.join('\n\n---PAGE_BREAK---\n\n');
    setFormData(f => ({ ...f, content: combined }));
    recordHistory(nextPages, combined, pageIndex, formData.title, false);

    // 2. Check if text has exceeded page bottom boundary:
    // If Page 1 alone exceeds 26 lines (signature needs its own page), or if pageIndex exceeds maxAllowedLines:
    const totalDocLines = nextPages.reduce((acc, p) => acc + countTotalVisualLines(p), 0);
    const singlePageNeedsSplit = pages.length === 1 && totalDocLines > 26;
    const pageExceedsBottom = currentLines > maxAllowedLines;

    if (singlePageNeedsSplit || pageExceedsBottom) {
      if (autoRebalanceDebounceRef.current) clearTimeout(autoRebalanceDebounceRef.current);
      performContinuousRebalance(nextPages, pageIndex, currentCaret);
      return;
    }

    // 3. Debounced silent rebalance (when text deleted / shrunk):
    // Only if there are multiple pages, to pull text up or collapse pages when idle (500ms)
    if (nextPages.length > 1) {
      if (autoRebalanceDebounceRef.current) clearTimeout(autoRebalanceDebounceRef.current);
      autoRebalanceDebounceRef.current = setTimeout(() => {
        performContinuousRebalance(nextPages, pageIndex, currentCaret);
      }, 500);
    }
  };

  // Dedicated paste handler: distributes pasted text cleanly across A4 pages without cutting off anything
  const handlePagePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>, pageIndex: number) => {
    const pastedText = e.clipboardData.getData('text');
    if (!pastedText) return;

    e.preventDefault();
    const textarea = e.currentTarget;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const currentVal = textarea.value;

    const newVal = currentVal.substring(0, start) + pastedText + currentVal.substring(end);
    const newCaret = start + pastedText.length;

    const nextPages = [...pages];
    nextPages[pageIndex] = newVal;

    if (autoRebalanceDebounceRef.current) clearTimeout(autoRebalanceDebounceRef.current);
    performContinuousRebalance(nextPages, pageIndex, newCaret);
  };

  // Handle Keyboard navigation & Enter / Backspace across pages (Google Docs behavior)
  const handlePageKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, pageIndex: number) => {
    const textarea = e.currentTarget;
    const isLastPage = pageIndex === pages.length - 1;
    const maxAllowedLines = getPageMaxLines(pageIndex, isLastPage);
    const maxAllowedHeight = getPageMaxScrollHeight(pageIndex, isLastPage);
    const currentLines = countTotalVisualLines(textarea.value);
    const scrollH = textarea.scrollHeight;

    // 1. Enter key: If at or reaching the bottom boundary of Page 1 (or any page):
    // Automatically transition to the next page!
    if (e.key === 'Enter') {
      const caret = textarea.selectionStart;
      const textVal = textarea.value;
      const isAtEnd = caret >= textVal.trimEnd().length;

      // Check if current lines reached capacity OR if scroll height reached bottom boundary OR if pressing Enter would push it over:
      const reachedLineLimit = currentLines >= maxAllowedLines || (currentLines + 1 >= maxAllowedLines && isAtEnd);
      const reachedHeightLimit = scrollH >= maxAllowedHeight;
      const wouldOverflow = reachedLineLimit || reachedHeightLimit;

      if (wouldOverflow) {
        e.preventDefault();
        const nextIdx = pageIndex + 1;

        if (isAtEnd) {
          // Cursor is at end of page: create / focus Page 2 at position 0
          setPages(prev => {
            const nextPages = [...prev];
            if (nextIdx >= nextPages.length) {
              nextPages.push('');
            }
            const combined = nextPages.join('\n\n---PAGE_BREAK---\n\n');
            setFormData(f => ({ ...f, content: combined }));
            recordHistory(nextPages, combined, nextIdx, formData.title, true);
            return nextPages;
          });

          setActivePageIndex(nextIdx);
          setTimeout(() => {
            const nextEl = pageTextareaRefs.current[nextIdx];
            if (nextEl) {
              try {
                nextEl.focus({ preventScroll: false });
                nextEl.setSelectionRange(0, 0);
                nextEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              } catch (err) { }
            }
          }, 40);
        } else {
          // Cursor is in the middle of text: split cleanly at cursor position
          const textBefore = textVal.substring(0, caret);
          const textAfter = textVal.substring(textarea.selectionEnd);

          setPages(prev => {
            const nextPages = [...prev];
            nextPages[pageIndex] = textBefore;
            if (nextIdx < nextPages.length) {
              nextPages[nextIdx] = textAfter + (nextPages[nextIdx] ? '\n' + nextPages[nextIdx] : '');
            } else {
              nextPages.push(textAfter);
            }
            const combined = nextPages.join('\n\n---PAGE_BREAK---\n\n');
            setFormData(f => ({ ...f, content: combined }));
            recordHistory(nextPages, combined, nextIdx, formData.title, true);
            return nextPages;
          });

          setActivePageIndex(nextIdx);
          setTimeout(() => {
            const nextEl = pageTextareaRefs.current[nextIdx];
            if (nextEl) {
              try {
                nextEl.focus({ preventScroll: false });
                nextEl.setSelectionRange(0, 0);
                nextEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              } catch (err) { }
            }
          }, 40);
        }
        return;
      }
    }

    // 2. Backspace key: If at start of page (selectionStart === 0) and pageIndex > 0, merge with previous page
    if (e.key === 'Backspace' && textarea.selectionStart === 0 && textarea.selectionEnd === 0 && pageIndex > 0) {
      e.preventDefault();
      const prevIdx = pageIndex - 1;
      const prevText = pages[prevIdx] || '';
      const currText = pages[pageIndex] || '';
      const mergedText = prevText + (prevText && currText ? '\n' : '') + currText;
      const caretTarget = prevText.length + (prevText && currText ? 1 : 0);

      setPages(prev => {
        const filtered = prev.filter((_, idx) => idx !== pageIndex);
        const nextPages = filtered.length > 0 ? filtered : [''];
        nextPages[prevIdx] = mergedText;
        const combined = nextPages.join('\n\n---PAGE_BREAK---\n\n');
        setFormData(f => ({ ...f, content: combined }));
        recordHistory(nextPages, combined, prevIdx, formData.title, true);
        return nextPages;
      });

      setActivePageIndex(prevIdx);
      setTimeout(() => {
        const prevEl = pageTextareaRefs.current[prevIdx];
        if (prevEl) {
          try {
            prevEl.focus({ preventScroll: false });
            prevEl.setSelectionRange(caretTarget, caretTarget);
            prevEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } catch (err) { }
        }
      }, 50);
      return;
    }

    // 3. ArrowDown key: If at the very end of text on this page, jump cursor to start of next page
    if ((e.key === 'ArrowDown' || e.key === 'ArrowRight') && !e.shiftKey &&
      textarea.selectionStart === textarea.value.length && pageIndex < pages.length - 1) {
      e.preventDefault();
      const nextIdx = pageIndex + 1;
      setActivePageIndex(nextIdx);
      setTimeout(() => {
        const nextEl = pageTextareaRefs.current[nextIdx];
        if (nextEl) {
          try {
            nextEl.focus({ preventScroll: false });
            nextEl.setSelectionRange(0, 0);
          } catch (err) { }
        }
      }, 30);
      return;
    }

    // 4. ArrowUp key: If at the very beginning of text on this page, jump cursor to end of previous page
    if ((e.key === 'ArrowUp' || e.key === 'ArrowLeft') && !e.shiftKey &&
      textarea.selectionStart === 0 && textarea.selectionEnd === 0 && pageIndex > 0) {
      e.preventDefault();
      const prevIdx = pageIndex - 1;
      setActivePageIndex(prevIdx);
      setTimeout(() => {
        const prevEl = pageTextareaRefs.current[prevIdx];
        if (prevEl) {
          try {
            const prevLen = prevEl.value.length;
            prevEl.focus({ preventScroll: false });
            prevEl.setSelectionRange(prevLen, prevLen);
          } catch (err) { }
        }
      }, 30);
      return;
    }
  };

  // Add an extra page (e.g. Page 2, Page 3...)
  const handleAddPage = () => {
    const nextIdx = pages.length;
    const blankPage = importedHtmlPages.length > 0
      ? createBlankImportedWordPage(importedHtmlPages[importedHtmlPages.length - 1])
      : '';
    const nextPages = [...pages, blankPage];
    if (importedHtmlPages.length > 0) setImportedHtmlPages(nextPages);
    const combined = importedHtmlPages.length > 0
      ? serializeImportedWordContent(importedDocxStyles, nextPages)
      : nextPages.join(PAGE_BREAK_MARKER);
    setPages(nextPages);
    setFormData(f => ({ ...f, content: combined }));
    setActivePageIndex(nextIdx);
    recordHistory(nextPages, combined, nextIdx, formData.title, true);
    toast.success(`Page ${nextIdx + 1} added!`);
    setTimeout(() => {
      if (importedHtmlPages.length > 0) {
        const el = htmlEditorRefs.current[nextIdx];
        if (el) el.focus();
      } else {
        const el = pageTextareaRefs.current[nextIdx];
        if (el) el.focus();
      }
    }, 100);
  };

  // Directly insert real case value (NO BRACKETS!) at cursor position in active page
  const handleInsertVariable = (valToInsert: string) => {
    const targetIdx = activePageIndex < pages.length ? activePageIndex : 0;

    if (importedHtmlPages.length > 0) {
      const editor = htmlEditorRefs.current[targetIdx];
      if (!editor) return;

      editor.focus({ preventScroll: true });
      const selection = window.getSelection();
      const hasSelectionInEditor = Boolean(
        selection?.rangeCount && editor.contains(selection.getRangeAt(0).commonAncestorContainer)
      );
      const range = hasSelectionInEditor
        ? selection!.getRangeAt(0)
        : document.createRange();

      if (!hasSelectionInEditor) {
        range.selectNodeContents(editor);
        range.collapse(false);
      } else {
        range.deleteContents();
      }
      const insertedText = document.createTextNode(valToInsert);
      range.insertNode(insertedText);
      range.setStartAfter(insertedText);
      range.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(range);

      const updatedPages = importedHtmlPages.map((html, idx) => {
        const refEl = htmlEditorRefs.current[idx];
        return idx === targetIdx ? editor.innerHTML : (refEl?.innerHTML || html);
      });
      const combined = serializeImportedWordContent(importedDocxStyles, updatedPages);
      setImportedHtmlPages(updatedPages);
      setPages(updatedPages);
      setFormData(prev => ({ ...prev, content: combined }));
      recordHistory(updatedPages, combined, targetIdx, formData.title, true);
      toast.success(`Inserted "${valToInsert}"`);
      return;
    }

    const textarea = pageTextareaRefs.current[targetIdx];
    const currentPageText = pages[targetIdx] || '';

    // Record exact window scroll position before insertion
    const scrollX = typeof window !== 'undefined' ? window.scrollX : 0;
    const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;

    let start = currentPageText.length;
    let end = currentPageText.length;

    if (textarea) {
      const savedPos = caretPositionsRef.current[targetIdx];
      if (document.activeElement === textarea) {
        start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : currentPageText.length;
        end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : currentPageText.length;
      } else if (savedPos && typeof savedPos.start === 'number' && savedPos.start <= currentPageText.length) {
        start = savedPos.start;
        end = savedPos.end;
      }
    }

    const newText = currentPageText.substring(0, start) + valToInsert + currentPageText.substring(end);
    const newPos = start + valToInsert.length;

    // Update saved caret position
    caretPositionsRef.current[targetIdx] = { start: newPos, end: newPos };

    handlePageContentChange(targetIdx, newText);
    toast.success(`Inserted "${valToInsert}"`);

    // Prevent any unwanted automatic page jumping or scrolling
    if (textarea) {
      setTimeout(() => {
        try {
          textarea.focus({ preventScroll: true });
          textarea.setSelectionRange(newPos, newPos);
        } catch (e) {
          // ignore
        }
        // Force viewport to stay pinned at current scroll position
        if (typeof window !== 'undefined') {
          window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
          requestAnimationFrame(() => {
            window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
          });
        }
      }, 0);
    }
  };

  // Replace any existing {{brackets}} in all pages with real case values
  const handleReplaceAllBrackets = () => {
    const scrollX = typeof window !== 'undefined' ? window.scrollX : 0;
    const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;

    const updatedPages = pages.map(p => substituteVariables(p));
    setPages(updatedPages);
    if (importedHtmlPages.length > 0) {
      setImportedHtmlPages(updatedPages);
      setHtmlContentRevision(revision => revision + 1);
    }
    const combined = importedHtmlPages.length > 0
      ? serializeImportedWordContent(importedDocxStyles, updatedPages)
      : updatedPages.join(PAGE_BREAK_MARKER);
    setFormData(prev => ({ ...prev, content: combined }));
    recordHistory(updatedPages, combined, activePageIndex, formData.title, true);
    toast.success('All placeholder brackets replaced with actual case details!');

    if (typeof window !== 'undefined') {
      window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
      requestAnimationFrame(() => {
        window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
      });
    }
  };

  // Auto-resize on-paper textareas smoothly without collapsing or scroll jumps
  useEffect(() => {
    let exceedsPaper = false;
    pages.forEach((_, idx) => {
      const el = pageTextareaRefs.current[idx];
      if (el) {
        el.style.height = 'auto';
        const minH = idx === 0 ? 540 : 820;
        const body = el.closest<HTMLElement>('.template-sheet-body');
        const available = body?.clientHeight ?? el.scrollHeight;
        if (el.scrollHeight > available + 1 && available > 0) exceedsPaper = true;
        el.style.height = `${Math.max(Math.min(minH, available), el.scrollHeight)}px`;
      }
    });
    // A long paragraph or unusually wide characters can exceed the plain-text
    // line estimate. Use the same measured flow as formatted text in that case.
    if (exceedsPaper && !importedHtmlPages.length) {
      if (autoRebalanceDebounceRef.current) clearTimeout(autoRebalanceDebounceRef.current);
      const richPages = pages.map(text => prepareSheet(plainTextToRichBlocks(text)));
      const focused = document.activeElement;
      const index = pages.findIndex((_, i) => pageTextareaRefs.current[i] === focused);
      if (index >= 0 && focused instanceof HTMLTextAreaElement) {
        const lines = focused.value.slice(0, focused.selectionStart).split('\n');
        const line = lines.length - 1;
        const column = lines[line].length;
        const path = [0, 0, line];
        if (column) path.push(0);
        pendingWordCaretRef.current = { caret: { pageIndex: index, path, offset: column }, previousPage: index };
      }
      const content = serializeImportedWordContent('', richPages);
      if (initialDataRef.current.content === formData.content) initialDataRef.current.content = content;
      setImportedHtmlPages(richPages);
      setPages(richPages);
      setFormData(previous => ({ ...previous, content }));
      setHtmlContentRevision(revision => revision + 1);
    }
  }, [pages, isEditing, showSignatureBlock, formData.title]);

  // Fetch templates for this case
  const fetchTemplates = async () => {
    try {
      setLoading(true);
      const res = await customFetch(API.DOCUMENTS.PERSONALIZED_TEMPLATES.BY_CASE(caseId));
      if (!res.ok) {
        throw new Error('Failed to load personalized templates');
      }
      const data = await res.json();
      setTemplates(Array.isArray(data) ? data : (data.results || []));
    } catch (err: any) {
      console.error('Error fetching personalized templates:', err);
      toast.error(err.message || 'Error fetching personalized templates');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (caseId) {
      fetchTemplates();
    }
    const handleSync = (e: any) => {
      if (!e?.detail?.caseId || e.detail.caseId === caseId) {
        fetchTemplates();
      }
    };
    window.addEventListener('documind:personalized-templates-updated', handleSync);
    return () => {
      window.removeEventListener('documind:personalized-templates-updated', handleSync);
    };
  }, [caseId]);

  // Filtered templates list
  const filteredTemplates = useMemo(() => {
    return templates.filter((tpl) => {
      const matchSearch =
        (tpl.title || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (tpl.type_display || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (tpl.description || '').toLowerCase().includes(searchQuery.toLowerCase());

      const matchType = typeFilter === 'all' || tpl.template_type === typeFilter;
      return matchSearch && matchType;
    });
  }, [templates, searchQuery, typeFilter]);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const totalPages = Math.max(1, Math.ceil(filteredTemplates.length / pageSize));
  const paginatedTemplates = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTemplates.slice(start, start + pageSize);
  }, [filteredTemplates, currentPage, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [currentPage, totalPages]);

  // Open Create Modal
  const handleOpenCreate = () => {
    importedFilePendingSave.current = false;
    savedSignatureBlock.current = false;
    setShowSignatureBlock(false);
    setActiveTemplate(null);
    setImportedHtmlPages([]);
    setImportedDocxStyles('');
    const initialPages = [''];
    const initData = {
      title: '',
      template_type: 'custom',
      custom_type_name: '',
      description: '',
      content: '',
      show_document_header: false
    };
    initialDataRef.current = initData;
    setFormData(initData);
    setPages(initialPages);
    setActivePageIndex(0);
    setHistory([{
      pages: initialPages,
      content: '',
      activePageIndex: 0,
      title: '',
      showDocumentHeader: false
    }]);
    setHistoryIndex(0);
    setIsEditing(true);
  };

  // Handle Word Document (.docx) File Import into Editor
  const handleWordFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset input value so the same file can be selected again
    e.target.value = '';

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'doc') {
      toast.error('Legacy .doc files cannot retain their layout. Save the file as .docx in Word, then import it.');
      return;
    }
    if (ext !== 'docx') {
      toast.error('Please upload a Word document in .docx format');
      return;
    }

    const toastId = toast.loading(`Importing "${file.name}" into editor...`);
    setIsImportingWord(true);

    try {
      // Layout-aware DOCX rendering. Unlike semantic conversion, docx-preview keeps
      // Word's page geometry, spacing, fonts, indents, tables, images, headers and footers.
      if (ext === 'docx') {
        const { renderAsync } = await import('docx-preview');
        const bodyContainer = document.createElement('div');
        const styleContainer = document.createElement('div');

        await renderAsync(file, bodyContainer, styleContainer, {
          className: 'imported-docx',
          inWrapper: false,
          ignoreWidth: false,
          ignoreHeight: false,
          ignoreFonts: false,
          breakPages: true,
          // Cached Word line layout can change as the document is edited.
          ignoreLastRenderedPageBreak: true,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          renderEndnotes: true,
          renderChanges: false,
          renderComments: false,
          renderAltChunks: false,
          experimental: true,
          useBase64URL: true,
        });

        const renderedSections = Array.from(bodyContainer.children).filter(
          (node): node is HTMLElement => node instanceof HTMLElement && node.matches('section.imported-docx')
        );
        if (renderedSections.length === 0) {
          throw new Error('This Word document did not contain any renderable pages');
        }

        const htmlPages = renderedSections.map(section => prepareSheet(section.outerHTML));
        styleContainer.querySelectorAll('style').forEach(style => {
          style.setAttribute(WORD_IMPORT_STYLE_ATTRIBUTE, 'true');
        });
        const importedStyles = Array.from(styleContainer.querySelectorAll('style'))
          .map(style => style.outerHTML)
          .join('\n');

        const importedTitle = file.name.replace(/\.[^/.]+$/, '');
        const combinedHtml = serializeImportedWordContent(importedStyles, htmlPages);

        const initData = {
          title: importedTitle,
          template_type: 'custom' as const,
          custom_type_name: 'Imported Template',
          description: `Imported from Word file: ${file.name}`,
          content: combinedHtml,
          show_document_header: false
        };

        importedFilePendingSave.current = true;
        savedSignatureBlock.current = false;
        initialDataRef.current = initData;
        setActiveTemplate(null);
        setFormData(initData);
        setImportedHtmlPages(htmlPages);
        setImportedDocxStyles(importedStyles);
        setPages(htmlPages);
        setActivePageIndex(0);
        setShowSignatureBlock(false);
        setHtmlContentRevision(r => r + 1);
        setHistory([{ pages: htmlPages, content: combinedHtml, activePageIndex: 0, title: importedTitle, showDocumentHeader: false }]);
        setHistoryIndex(0);
        setIsEditing(true);
        toast.success(`"${file.name}" imported`, { id: toastId });
        return;
      }

    } catch (err: any) {
      console.error('Word import error:', err);
      toast.error(err.message || 'Failed to import Word document', { id: toastId });
    } finally {
      setIsImportingWord(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (template: PersonalizedTemplateItem) => {
    setActiveTemplate(template);
    const content = template.content || '';
    const initData = {
      title: template.title || '',
      template_type: template.template_type || 'custom',
      custom_type_name: template.custom_type_name || '',
      description: template.description || '',
      content,
      show_document_header: template.field_values?.show_document_header
    };
    initialDataRef.current = initData;
    setFormData(initData);

    importedFilePendingSave.current = false;
    savedSignatureBlock.current = Boolean(template.field_values?.show_signature_block);
    setShowSignatureBlock(savedSignatureBlock.current);

    // Detect if content is rich HTML (from imported Word doc or HTML editor)
    const isHtml = /<[a-z][\s\S]*>/i.test(content);
    if (isHtml) {
      const parsedImport = parseImportedWordContent(content);
      const htmlPages = parsedImport.pages.map(prepareSheet);
      const normalizedContent = serializeImportedWordContent(parsedImport.styles, htmlPages);
      initialDataRef.current = { ...initData, content: normalizedContent };
      setFormData(initialDataRef.current);
      setImportedHtmlPages(htmlPages);
      setImportedDocxStyles(parsedImport.styles);
      setPages(htmlPages);
      setActivePageIndex(0);
      setHtmlContentRevision(r => r + 1);
      setHistory([{
        pages: htmlPages,
        content: normalizedContent,
        activePageIndex: 0,
        title: initData.title,
        showDocumentHeader: initData.show_document_header
      }]);
    } else {
      setImportedHtmlPages([]);
      setImportedDocxStyles('');
      const initialPages = splitContentIntoPages(content);
      const normalizedContent = initialPages.join('\n\n---PAGE_BREAK---\n\n');
      initialDataRef.current = { ...initData, content: normalizedContent };
      setFormData(initialDataRef.current);
      setPages(initialPages);
      setActivePageIndex(0);
      setHistory([{
        pages: initialPages,
        content: normalizedContent,
        activePageIndex: 0,
        title: initData.title,
        showDocumentHeader: initData.show_document_header
      }]);
    }
    setHistoryIndex(0);
    setIsEditing(true);
  };

  // Detect dirty / unsaved changes when clicking Back
  const hasUnsavedChanges = () => {
    let currentContent: string;
    if (importedHtmlPages.length > 0) {
      const currentHtmlPages = importedHtmlPages.map((html, idx) => {
        const refEl = htmlEditorRefs.current[idx];
        return refEl ? refEl.innerHTML : html;
      });
      currentContent = serializeImportedWordContent(importedDocxStyles, currentHtmlPages);
    } else {
      currentContent = pages.join('\n\n---PAGE_BREAK---\n\n');
    }
    return (
      importedFilePendingSave.current ||
      showSignatureBlock !== savedSignatureBlock.current ||
      formData.show_document_header !== initialDataRef.current.show_document_header ||
      formData.title.trim() !== (initialDataRef.current.title || '').trim() ||
      formData.template_type !== initialDataRef.current.template_type ||
      formData.custom_type_name.trim() !== (initialDataRef.current.custom_type_name || '').trim() ||
      formData.description.trim() !== (initialDataRef.current.description || '').trim() ||
      currentContent.trim() !== (initialDataRef.current.content || '').trim()
    );
  };

  useCaseNavigationGuard(isEditing, () => isSaving || hasUnsavedChanges());

  // Handle Back arrow click
  const handleBack = () => {
    if (hasUnsavedChanges()) {
      setShowUnsavedModal(true);
    } else {
      setIsEditing(false);
      setActiveTemplate(null);
    }
  };

  // Discard changes and close editor
  const handleDiscardAndClose = () => {
    setShowUnsavedModal(false);
    setIsEditing(false);
    setActiveTemplate(null);
    toast('Changes discarded (not saved in draft)', { icon: 'ℹ️' });
  };

  const handleApplyPreset = () => {
    const preset = previewPreset;
    if (!preset) return;
    closeStarterPreview();
    const substituted = substituteVariables(preset.content);
    const newTitle = formData.title || preset.title;
    setImportedHtmlPages([]);
    setImportedDocxStyles('');
    setFormData(prev => ({
      ...prev,
      title: newTitle,
      template_type: preset.type,
      custom_type_name: preset.custom_type_name || '',
      content: substituted,
      show_document_header: true
    }));
    const newPages = splitContentIntoPages(substituted);
    setPages(newPages);
    setActivePageIndex(0);
    recordHistory(newPages, substituted, 0, newTitle, true, true);
    toast.success(`Loaded "${preset.title}" with case details`);
  };

  // Save template (Save Draft or Save & Finalize to Case Filing Pack)
  const handleSave = async (andFinalize: boolean = false, andClose: boolean = false): Promise<boolean> => {
    if (!formData.title.trim()) {
      toast.error('Please enter a Template Title before saving');
      return false;
    }

    setIsSaving(true);
    try {
      let combinedContent: string;
      if (importedHtmlPages.length > 0) {
        const currentHtmlPages = importedHtmlPages.map((html, idx) => {
          const refEl = htmlEditorRefs.current[idx];
          return refEl ? refEl.innerHTML : html;
        });
        const fittedPages = repaginateImportedWord(currentHtmlPages);
        combinedContent = serializeImportedWordContent(importedDocxStyles, fittedPages);
      } else {
        combinedContent = pages.join(PAGE_BREAK_MARKER);
      }
      const payload: any = {
        case: caseId,
        client: clientId || null,
        title: formData.title.trim(),
        template_type: formData.template_type,
        custom_type_name: formData.template_type === 'custom' ? formData.custom_type_name.trim() : '',
        description: formData.description.trim(),
        content: combinedContent,
        field_values: {
          show_signature_block: showSignatureBlock,
          show_document_header: formData.show_document_header
        },
        status: andFinalize ? 'completed' : 'draft'
      };

      let savedTpl: PersonalizedTemplateItem;
      if (activeTemplate) {
        // Update existing
        const res = await customFetch(API.DOCUMENTS.PERSONALIZED_TEMPLATES.DETAIL(activeTemplate.id), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || 'Failed to update template');
        }
        savedTpl = await res.json();
      } else {
        // Create new
        const res = await customFetch(API.DOCUMENTS.PERSONALIZED_TEMPLATES.CREATE, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || 'Failed to create template');
        }
        savedTpl = await res.json();
      }

      if (andFinalize) {
        // Finalize: compile PDF & merge to Case Filing Pack & Master Filing Pack
        await handleToggleAddToAllDocs(savedTpl.id, true);
      } else {
        // Save as Draft:
        // If it was previously in Case Filing Pack, remove it so it's purely a draft
        if (activeTemplate?.is_added_to_all_docs) {
          await handleToggleAddToAllDocs(savedTpl.id, false);
        } else {
          toast.success('Template saved as draft successfully (not in Case Filing Pack)');
        }
      }

      importedFilePendingSave.current = false;
      savedSignatureBlock.current = showSignatureBlock;
      initialDataRef.current = {
        title: savedTpl.title || formData.title.trim(),
        template_type: savedTpl.template_type || formData.template_type,
        custom_type_name: savedTpl.custom_type_name || formData.custom_type_name.trim(),
        description: savedTpl.description || formData.description.trim(),
        content: combinedContent,
        show_document_header: formData.show_document_header
      };

      await fetchTemplates();
      setShowUnsavedModal(false);

      if (andClose) {
        setIsEditing(false);
        setActiveTemplate(null);
      } else {
        setActiveTemplate(savedTpl);
      }
      return true;
    } catch (err: any) {
      console.error('Error saving template:', err);
      toast.error(err.message || 'Failed to save template');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  // Add / Remove from Case Filing Pack (Finalize / Unfinalize)
  const handleToggleAddToAllDocs = async (templateId: string, add: boolean) => {
    setActionInProgressId(templateId);
    const toastId = toast.loading(add ? 'Compiling PDF & finalizing to Case Filing Pack...' : 'Removing from Case Filing Pack...');

    try {
      const endpoint = add
        ? API.DOCUMENTS.PERSONALIZED_TEMPLATES.ADD_TO_ALL_DOCUMENTS(templateId)
        : API.DOCUMENTS.PERSONALIZED_TEMPLATES.REMOVE_FROM_ALL_DOCUMENTS(templateId);

      const res = await customFetch(endpoint, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || err.error || 'Action failed');
      }

      const updated = await res.json();
      toast.success(
        add
          ? 'Template finalized and merged into Case Filing Pack!'
          : 'Template removed from Case Filing Pack (reverted to Draft)',
        { id: toastId }
      );

      // Refresh list
      setTemplates(prev => prev.map(t => (t.id === templateId ? updated : t)));

      if (onAddedToAllDocuments) {
        onAddedToAllDocuments();
      }
    } catch (err: any) {
      console.error('Error toggling Case Filing Pack status:', err);
      toast.error(err.message || 'Failed to update Case Filing Pack status', { id: toastId });
    } finally {
      setActionInProgressId(null);
    }
  };

  // Delete template
  const handleDelete = async (templateId: string, title: string) => {
    if (!confirm(`Are you sure you want to delete the personalized template "${title}"?`)) return;
    try {
      const res = await customFetch(API.DOCUMENTS.PERSONALIZED_TEMPLATES.DETAIL(templateId), {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Failed to delete template');
      toast.success('Template deleted');
      setTemplates(prev => prev.filter(t => t.id !== templateId));
      if (typeof window !== 'undefined' && caseId) {
        window.dispatchEvent(new CustomEvent('documind:filing-pack-reordered', { detail: { caseId, timestamp: Date.now() } }));
      }
      if (onAddedToAllDocuments) {
        onAddedToAllDocuments();
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete template');
    }
  };

  const renderPageHeading = (title: string, type: string, customType: string, ref?: React.Ref<HTMLDivElement>) => (
    <div ref={ref} className="flow-root shrink-0">
      <div className="text-center border-b-2 border-gray-900 pb-4 mb-4 space-y-1.5">
        <div className="text-xs uppercase tracking-[0.2em] text-slate-700 font-bold font-sans">
          {type === 'custom'
            ? (customType || 'Personalized Document')
            : type.replace(/_/g, ' ').toUpperCase()}
        </div>
        <h1 className="text-xl sm:text-2xl font-bold font-serif text-gray-950 uppercase tracking-wide">
          {title || 'UNTITLED LEGAL DOCUMENT'}
        </h1>
      </div>

      {/* Formal Case Details Caption Box on Paper */}
      {caseData && (
        <div className="bg-slate-50/90 border border-gray-300 rounded p-3 mb-4 text-xs font-sans grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-gray-800">
          <div>
            <span className="font-bold text-gray-900">Court / Authority: </span>
            {caseData.court_name || caseData.court || 'District Court'}
          </div>
          <div>
            <span className="font-bold text-gray-900">Case Reference: </span>
            {caseData.case_number || 'MURD999'}
          </div>
          <div>
            <span className="font-bold text-gray-900">Client / Deponent: </span>
            {caseData.client_name || caseData.client?.full_name || 'Client'}
          </div>
          <div>
            <span className="font-bold text-gray-900">Advocate / Counsel: </span>
            {caseData.assigned_advocate_name || 'Counsel for Applicant'}
          </div>
        </div>
      )}
    </div>
  );

  // ---------------- Render Editor View ----------------
  if (isEditing) {
    return (
      <div className="workspace-stack">
        <style>{`
          .template-a4-paper, .word-pagination-measure {
            --sheet-width: 210mm; --sheet-height: 297mm; --sheet-margin: 20mm;
          }
          .template-a4-paper {
            box-sizing: border-box; width: var(--sheet-width); height: var(--sheet-height); padding: var(--sheet-margin);
            display: flex; flex-direction: column; flex: none;
          }
          .template-a4-paper:has(.imported-docx) { padding: 0; }
          .template-a4-paper:has(section[data-landscape]) { width: 297mm; height: 210mm; }
          .template-sheet-body { flex: 1; min-height: 0; overflow: auto; }
          .template-sheet-body:has(section.imported-docx) > div,
          .template-sheet-body .word-doc-layout-editor { height: 100%; }
          .template-sheet-body section.imported-docx {
            height: 100%; min-height: 0 !important; box-sizing: border-box; overflow: auto;
          }
          .word-pagination-measure > .template-rich-sheet {
            box-sizing: border-box; display: flex; flex-direction: column;
            width: calc(var(--sheet-width) - 2 * var(--sheet-margin));
            min-height: calc(var(--sheet-height) - 2 * var(--sheet-margin));
          }
          .template-rich-sheet { display: flex; flex-direction: column; font: 14px/22px Georgia, "Times New Roman", serif; overflow-wrap: anywhere; }
          :where(.template-rich-sheet, .imported-docx) article :where(ul) { list-style-type: disc; padding-inline-start: 1.5em; }
          :where(.template-rich-sheet, .imported-docx) article :where(ol) { list-style-type: decimal; padding-inline-start: 1.5em; }
          :where(.template-rich-sheet, .imported-docx) article :where(blockquote) { margin-inline-start: 2em; }
          :where(.imported-docx) article :where(h1, h2, h3) { font-weight: bold; }
          :where(.imported-docx) article :where(h1) { font-size: 1.6em; }
          :where(.imported-docx) article :where(h2) { font-size: 1.4em; }
          :where(.imported-docx) article :where(h3) { font-size: 1.2em; }
          .word-doc-editor table { width: 100%; border-collapse: collapse; margin: 12px 0; }
          .word-doc-editor th, .word-doc-editor td { border: 1px solid #cbd5e1; padding: 6px 10px; }
          .word-doc-editor th { background-color: #f8fafc; font-weight: bold; }
          .word-doc-editor h1 { font-size: 1.35rem; font-weight: bold; margin-bottom: 0.5rem; text-align: center; }
          .word-doc-editor h2 { font-size: 1.2rem; font-weight: bold; margin-bottom: 0.4rem; }
          .word-doc-editor h3 { font-size: 1.05rem; font-weight: bold; margin-bottom: 0.3rem; }
          .word-doc-editor p { margin-bottom: 0.5rem; }
          .word-doc-editor ul, .word-doc-editor ol { padding-left: 24px; margin-bottom: 0.5rem; }
        `}</style>
        {/* Hidden Word Document File Input */}
        <input
          type="file"
          ref={wordFileInputRef}
          onChange={handleWordFileSelect}
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="hidden"
        />

        {/* Editor Top Bar */}
        <div className="flex items-center justify-between border-b border-gray-200 pb-4 flex-wrap gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleBack}
              className="p-2 hover:bg-gray-100 rounded-lg text-gray-600 transition-colors cursor-pointer"
              title="Back to Templates"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-purple-600" />
                  {activeTemplate ? 'Edit Personalized Template' : 'Create Personalized Template'}
                </h3>
                {activeTemplate && (
                  activeTemplate.is_added_to_all_docs || activeTemplate.status === 'added_to_documents' || activeTemplate.status === 'completed' ? (
                    <span className="text-xs text-green-700 font-semibold flex items-center gap-1 bg-green-50 px-2.5 py-0.5 rounded-md border border-green-200">
                      <CheckCircle className="w-3.5 h-3.5" />
                      Finalized &bull; In Case Filing Pack
                    </span>
                  ) : (
                    <span className="text-xs text-amber-700 font-semibold flex items-center gap-1 bg-amber-50 px-2.5 py-0.5 rounded-md border border-amber-200">
                      <Clock className="w-3.5 h-3.5" />
                      Draft
                    </span>
                  )
                )}
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Draft directly on A4 legal sheet &bull; Insert dynamic case variables &bull; Save as Draft or Finalize into Case Filing Pack
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSave(false, false)}
              className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 advocate:advocate-action-secondary text-xs sm:text-sm font-semibold disabled:opacity-50 flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer"
              title="Saves as draft (will not appear in Case Filing Pack until finalized)"
            >
              {isSaving ? <RefreshCw className="w-4 h-4 animate-spin text-amber-600 advocate:text-advocate-brand" /> : <Clock className="w-4 h-4 text-amber-600 advocate:text-advocate-brand" />}
              Save as Draft
            </button>

            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSave(true, false)}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs sm:text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-2 transition-all active:scale-95 shadow-xs cursor-pointer"
              title="Finalizes template and adds it to Case Filing Pack"
            >
              {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
              Save & Finalize
            </button>
          </div>
        </div>

        {/* Form Details Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className={formData.template_type === 'custom' ? 'md:col-span-5' : 'md:col-span-7'}>
            <label className="block text-xs font-bold text-gray-900 uppercase tracking-wider mb-1">
              Template Title *
            </label>
            <input
              type="text"
              value={formData.title}
              onChange={e => setFormData({ ...formData, title: e.target.value })}
              placeholder="e.g. Special Power of Attorney for High Court / Interim Stay Application"
              className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm font-semibold !text-gray-900 bg-white placeholder:!text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent transition-all shadow-xs"
              style={{ color: '#111827', backgroundColor: '#ffffff' }}
            />
          </div>

          <div className={formData.template_type === 'custom' ? 'md:col-span-4' : 'md:col-span-5'}>
            <label className="block text-xs font-bold text-gray-900 uppercase tracking-wider mb-1">
              Template Type / Category *
            </label>
            <select
              value={formData.template_type}
              onChange={e => setFormData({ ...formData, template_type: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm font-semibold !text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent transition-all shadow-xs cursor-pointer"
              style={{ color: '#111827', backgroundColor: '#ffffff' }}
            >
              <option value="affidavit" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Affidavit</option>
              <option value="legal_notice" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Legal Notice</option>
              <option value="petition" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Petition / Plaint</option>
              <option value="agreement" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Agreement / Contract</option>
              <option value="power_of_attorney" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Power of Attorney</option>
              <option value="vakalatnama" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Vakalatnama</option>
              <option value="application" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Application / Motion</option>
              <option value="written_statement" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Written Statement</option>
              <option value="undertaking" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Undertaking / Bond</option>
              <option value="memo" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Memorandum</option>
              <option value="custom" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Other / Custom Type...</option>
            </select>
          </div>

          {formData.template_type === 'custom' && (
            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-purple-900 uppercase tracking-wider mb-1">
                Custom Type Name
              </label>
              <input
                type="text"
                value={formData.custom_type_name}
                onChange={e => setFormData({ ...formData, custom_type_name: e.target.value })}
                placeholder="Enter any custom type (e.g. Rental Deed, Bail Surety, Mediation Note)"
                className="w-full px-3.5 py-2.5 rounded-lg border border-purple-300 bg-white text-sm font-semibold !text-gray-900 placeholder:!text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all shadow-xs"
                style={{ color: '#111827', backgroundColor: '#ffffff' }}
              />
            </div>
          )}
        </div>

        {/* Starter Presets Selector */}
        {!activeTemplate && (
          <div className="bg-purple-50/60 rounded-xl p-3 border border-purple-100 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-purple-600" />
              <span className="text-xs font-bold text-purple-900">Preview a Starter Template</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                disabled={isImportingWord}
                onClick={() => wordFileInputRef.current?.click()}
                className="px-2.5 py-1 rounded-md bg-purple-600 text-white text-xs hover:bg-purple-700 font-bold flex items-center gap-1 shadow-2xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                title="Import a Word document (.docx) directly into this editor"
              >
                {isImportingWord ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
                Import Word File (.docx)
              </button>
              <span className="text-purple-300 font-bold text-xs mx-0.5">|</span>
              {STARTER_PRESETS.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setPreviewPreset(preset)}
                  aria-haspopup="dialog"
                  className="px-2.5 py-1 rounded-md bg-white border border-purple-200 text-xs text-purple-800 hover:bg-purple-100 font-medium transition-all cursor-pointer"
                >
                  {preset.title}
                </button>
              ))}
            </div>
          </div>
        )}

        <dialog
          ref={starterDialogRef}
          aria-labelledby={starterDialogTitleId}
          onCancel={event => {
            event.preventDefault();
            closeStarterPreview();
          }}
          className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl backdrop:bg-slate-950/50"
        >
          {previewPreset && (
            <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
              <header className="shrink-0 border-b border-slate-200 px-5 py-4">
                <h3 id={starterDialogTitleId} className="text-lg font-bold text-slate-900">{previewPreset.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{previewPreset.description}</p>
              </header>
              <div className="min-h-0 overflow-y-auto bg-slate-100 p-4 sm:p-6">
                <div data-document-paper className="rounded-sm border border-slate-200 bg-white p-5 sm:p-8">
                  {renderPageHeading(formData.title || previewPreset.title, previewPreset.type, previewPreset.custom_type_name)}
                  <div className="whitespace-pre-wrap break-words text-[14px] leading-[22px] text-slate-800 sm:text-[14.5px]">
                    {substituteVariables(previewPreset.content)}
                  </div>
                </div>
              </div>
              <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-4">
                {pages.some(page => page.trim()) && (
                  <p className="mr-auto text-sm text-slate-600">Using this template replaces the current page content.</p>
                )}
                <button
                  type="button"
                  onClick={closeStarterPreview}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50"
                  autoFocus
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSaving || isImportingWord}
                  onClick={handleApplyPreset}
                  className="rounded-lg bg-purple-700 advocate:advocate-action px-4 py-2 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-50"
                >
                  Use Template
                </button>
              </footer>
            </div>
          )}
        </dialog>

        {/* Rich-text formatting toolbar */}
        <div className="!mt-3 sticky top-16 z-20 flex w-full items-start gap-4 xl:gap-6">
          <div className="flex min-w-0 flex-1 justify-center">
            <div className="w-full max-w-5xl rounded-lg border border-slate-300 bg-white/95 shadow-md backdrop-blur-md">
              <div className="flex items-center justify-between gap-0.5 overflow-x-auto overflow-y-hidden px-1.5 py-1 scrollbar-thin">
                <div
                  className="mr-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-purple-100 text-purple-700"
                  title="Document formatting"
                >
                  <Type className="h-3.5 w-3.5" />
                </div>
                <select
                  aria-label="Paragraph style"
                  defaultValue=""
                  onMouseDown={() => importedHtmlPages.length > 0 && captureRichTextSelection()}
                  onChange={event => {
                    if (event.target.value) applyRichTextCommand('formatBlock', event.target.value);
                    event.currentTarget.value = '';
                  }}
                  className="h-7 min-w-[104px] rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-semibold text-slate-700 outline-none hover:border-slate-400 focus:border-purple-400 focus:ring-2 focus:ring-purple-100"
                  title="Paragraph style"
                >
                  <option value="" disabled>Paragraph</option>
                  <option value="p">Normal text</option>
                  <option value="h1">Heading 1</option>
                  <option value="h2">Heading 2</option>
                  <option value="h3">Heading 3</option>
                  <option value="blockquote">Quote</option>
                </select>

                <select
                  aria-label="Font family"
                  defaultValue=""
                  onMouseDown={() => importedHtmlPages.length > 0 && captureRichTextSelection()}
                  onChange={event => {
                    if (event.target.value) applyRichTextCommand('fontName', event.target.value);
                    event.currentTarget.value = '';
                  }}
                  className="h-7 min-w-[94px] rounded-md border border-slate-200 bg-white px-1.5 text-[11px] text-slate-700 outline-none hover:border-slate-400 focus:border-purple-400 focus:ring-2 focus:ring-purple-100"
                  title="Font family"
                >
                  <option value="" disabled>Font</option>
                  <option value="Arial">Arial</option>
                  <option value="Georgia">Georgia</option>
                  <option value="Times New Roman">Times New Roman</option>
                  <option value="Verdana">Verdana</option>
                  <option value="Courier New">Courier New</option>
                </select>

                <select
                  aria-label="Font size"
                  defaultValue=""
                  onMouseDown={() => importedHtmlPages.length > 0 && captureRichTextSelection()}
                  onChange={event => {
                    if (event.target.value) applyRichTextCommand('fontSize', `${event.target.value}pt`);
                    event.currentTarget.value = '';
                  }}
                  className="h-7 min-w-[62px] rounded-md border border-slate-200 bg-white px-1.5 text-[11px] text-slate-700 outline-none hover:border-slate-400 focus:border-purple-400 focus:ring-2 focus:ring-purple-100"
                  title="Font size"
                >
                  <option value="" disabled>Size</option>
                  {FONT_SIZES_PT.map(size => <option key={size} value={size}>{size} pt</option>)}
                </select>

                <div className="mx-0.5 h-6 w-px shrink-0 bg-slate-200" />

                {[
                  { command: 'bold', label: 'Bold (Ctrl+B)', Icon: Bold },
                  { command: 'italic', label: 'Italic (Ctrl+I)', Icon: Italic },
                  { command: 'underline', label: 'Underline (Ctrl+U)', Icon: Underline },
                  { command: 'strikeThrough', label: 'Strikethrough', Icon: Strikethrough },
                ].map(({ command, label, Icon }) => (
                  <button
                    key={command}
                    type="button"
                    aria-label={label}
                    title={label}
                    onMouseDown={event => {
                      event.preventDefault();
                      if (importedHtmlPages.length > 0) captureRichTextSelection();
                    }}
                    onClick={() => applyRichTextCommand(command)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-transparent text-slate-700 transition-colors hover:border-slate-200 hover:bg-slate-100 hover:text-slate-950 active:bg-slate-200"
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                ))}

                <label
                  className="relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-700 hover:bg-slate-100"
                  title="Text color"
                  onMouseDown={() => importedHtmlPages.length > 0 && captureRichTextSelection()}
                >
                  <Palette className="h-4 w-4" />
                  <span className="absolute bottom-1 h-0.5 w-4 rounded-full bg-slate-900" />
                  <input
                    type="color"
                    aria-label="Text color"
                    defaultValue="#111827"
                    onChange={event => applyRichTextCommand('foreColor', event.target.value)}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>

                <label
                  className="relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[11px] font-black text-slate-700 hover:bg-slate-100"
                  title="Highlight color"
                  onMouseDown={() => importedHtmlPages.length > 0 && captureRichTextSelection()}
                >
                  A
                  <span className="absolute bottom-1 h-1 w-4 rounded-sm bg-yellow-300" />
                  <input
                    type="color"
                    aria-label="Highlight color"
                    defaultValue="#fde047"
                    onChange={event => applyRichTextCommand('hiliteColor', event.target.value)}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>

                <div className="mx-0.5 h-6 w-px shrink-0 bg-slate-200" />

                {[
                  { command: 'justifyLeft', label: 'Align left', Icon: AlignLeft },
                  { command: 'justifyCenter', label: 'Align center', Icon: AlignCenter },
                  { command: 'justifyRight', label: 'Align right', Icon: AlignRight },
                  { command: 'justifyFull', label: 'Justify', Icon: AlignJustify },
                ].map(({ command, label, Icon }) => (
                  <button
                    key={command}
                    type="button"
                    aria-label={label}
                    title={label}
                    onMouseDown={event => {
                      event.preventDefault();
                      if (importedHtmlPages.length > 0) captureRichTextSelection();
                    }}
                    onClick={() => applyRichTextCommand(command)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950"
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                ))}

                <div className="mx-0.5 h-6 w-px shrink-0 bg-slate-200" />

                {[
                  { command: 'insertUnorderedList', label: 'Bulleted list', Icon: List },
                  { command: 'insertOrderedList', label: 'Numbered list', Icon: ListOrdered },
                  { command: 'outdent', label: 'Decrease indent', Icon: IndentDecrease },
                  { command: 'indent', label: 'Increase indent', Icon: IndentIncrease },
                  { command: 'removeFormat', label: 'Clear formatting', Icon: RemoveFormatting },
                ].map(({ command, label, Icon }) => (
                  <button
                    key={command}
                    type="button"
                    aria-label={label}
                    title={label}
                    onMouseDown={event => {
                      event.preventDefault();
                      if (importedHtmlPages.length > 0) captureRichTextSelection();
                    }}
                    onClick={() => applyRichTextCommand(command)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950"
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div
            aria-hidden="true"
            className={`hidden shrink-0 lg:block ${isSideRailCollapsed ? 'w-14' : 'w-72 xl:w-80'}`}
          />
        </div>

        {/* Workspace Canvas Row: Paper Desk + Sticky Side Panel Outside */}
        <div className="!mt-3 w-full flex flex-col lg:flex-row items-start gap-4 xl:gap-6 relative">
          {/* Direct A4 Size Multi-Page Paper Desk (The Gray Box - completely separate from side panel) */}
          <div ref={paperDeskRef} className="w-full lg:flex-1 min-w-0 bg-[#f1f4f8] rounded-2xl border border-slate-300/80 p-4 sm:p-6 lg:p-8 flex flex-col items-start shadow-inner relative overflow-x-auto">
            {/* Zoomable Pages Container */}
            <div
              className="w-max flex flex-col items-center space-y-8 origin-top mx-auto"
              style={{
                zoom: fitScale * zoomLevel / 100,
              }}
            >
              {importedDocxStyles && (
                <div
                  aria-hidden="true"
                  className="hidden"
                  dangerouslySetInnerHTML={{ __html: importedDocxStyles }}
                />
              )}
              {/* Render Every A4 Page */}
              {pages.map((pageText, pageIndex) => {
                const isFirstPage = pageIndex === 0;
                const isLastPage = pageIndex === pages.length - 1;
                const isActivePage = activePageIndex === pageIndex;

                return (
                  <div
                    key={pageIndex}
                    id={`a4-page-card-${pageIndex}`}
                    data-page-index={pageIndex}
                    className="w-max flex flex-col scroll-mt-36"
                  >
                    <span className="mb-2 self-start rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 select-none print:hidden">
                      Page {pageIndex + 1} of {pages.length}
                    </span>
                    {/* Pure A4 Legal Paper - Exact Real-Life Preview */}
                    <div
                      onClick={(e) => {
                        setActivePageIndex(pageIndex);
                        const richEditor = htmlEditorRefs.current[pageIndex];
                        const target = e.target;
                        if (richEditor && target instanceof Element &&
                          (target === e.currentTarget || target === richEditor ||
                            (richEditor.contains(target) && target.matches('section.imported-docx, section.imported-docx > article')))) {
                          if (window.getSelection()?.isCollapsed) {
                            const start = getRichPageEdge(richEditor, false).getBoundingClientRect();
                            const end = getRichPageEdge(richEditor, true).getBoundingClientRect();
                            const nearEnd = Math.abs(e.clientY - end.bottom) < Math.abs(e.clientY - start.top);
                            focusRichPage(pageIndex, nearEnd, false);
                          }
                          return;
                        }
                        if (e.target === e.currentTarget) {
                          const el = pageTextareaRefs.current[pageIndex];
                          if (el) {
                            el.focus();
                            const len = el.value.length;
                            el.setSelectionRange(len, len);
                          }
                        }
                      }}
                      className={`template-a4-paper bg-white shadow-2xl rounded-[2px] outline outline-1 ${isActivePage ? 'outline-slate-400 ring-2 ring-slate-400/20' : 'outline-gray-300/80'
                        } relative text-gray-900 cursor-text`}
                    >
                      {isFirstPage && formData.show_document_header !== false && !isImportedWordDocument &&
                        renderPageHeading(formData.title, formData.template_type, formData.custom_type_name, headingRef)}

                      {/* Direct On-Paper Body Editor — or Rich HTML Layout when preserve mode is on */}
                      <div className="template-sheet-body w-full">
                        {importedHtmlPages.length > 0 && importedHtmlPages[pageIndex] !== undefined ? (
                          /* Layout-aware DOCX HTML editor (keeps the original Word page styling). */
                          <div className="relative w-full">
                            <div
                              ref={el => {
                                htmlEditorRefs.current[pageIndex] = el;
                                // Set innerHTML only on initial mount or if empty to avoid cursor reset on re-render
                                if (el && !el.innerHTML && importedHtmlPages[pageIndex]) {
                                  el.innerHTML = importedHtmlPages[pageIndex] || '';
                                }
                              }}
                              contentEditable
                              data-document-body-editor="true"
                              suppressContentEditableWarning
                              onFocus={() => {
                                setActivePageIndex(pageIndex);
                                window.setTimeout(() => captureRichTextSelection(pageIndex), 0);
                              }}
                              onMouseUp={() => captureRichTextSelection(pageIndex)}
                              onKeyDown={event => handleRichPageKeyDown(event, pageIndex)}
                              onKeyUp={() => captureRichTextSelection(pageIndex)}
                              onBlur={() => captureRichTextSelection(pageIndex)}
                              onCompositionStart={() => { isComposingWordTextRef.current = true; }}
                              onCompositionEnd={() => {
                                isComposingWordTextRef.current = false;
                                syncRichTextPage(pageIndex, false);
                              }}
                              onInput={event => {
                                if (applyingFormatRef.current) return;
                                const pending = pendingFontSizeRef.current;
                                const inputType = (event.nativeEvent as InputEvent).inputType;
                                if (pending && (inputType === 'insertText' || inputType === 'insertCompositionText') &&
                                    event.currentTarget.contains(pending.article)) {
                                  // The browser can emit a CSS span for the typing style.
                                  const anchor = window.getSelection()?.anchorNode;
                                  const run = anchor?.parentElement?.closest<HTMLElement>('span[style*="font-size"], font[size="7"]');
                                  if (run && pending.article.contains(run) && !pending.existingLargeSpans.has(run) &&
                                      (run.style.fontSize === 'xxx-large' || run.matches('font[size="7"]'))) {
                                    run.style.fontSize = pending.size;
                                    run.removeAttribute('size');
                                  }
                                }
                                syncRichTextPage(pageIndex, false);
                                captureRichTextSelection(pageIndex);
                              }}
                              className={`w-full outline-none focus:outline-none min-h-[60px] cursor-text ${importedDocxStyles ? 'word-doc-layout-editor' : 'text-slate-800 tracking-normal word-doc-editor'}`}
                              style={importedDocxStyles ? {
                                caretColor: '#334155',
                              } : {
                                fontFamily: 'Georgia, "Times New Roman", serif',
                                fontSize: '14px',
                                lineHeight: '22px',
                                color: '#1E293B',
                                caretColor: '#334155',
                                wordBreak: 'break-word',
                              }}
                              spellCheck
                            />
                          </div>
                        ) : (
                          /* ─ Standard Editable Textarea ─ */
                          <textarea
                            data-document-body-editor="true"
                            ref={el => {
                              pageTextareaRefs.current[pageIndex] = el;
                              if (el) {
                                el.style.height = 'auto';
                                el.style.height = `${Math.max(60, el.scrollHeight)}px`;
                              }
                            }}
                            value={pageText}
                            onFocus={() => setActivePageIndex(pageIndex)}
                            onClick={e => {
                              const t = e.currentTarget;
                              caretPositionsRef.current[pageIndex] = { start: t.selectionStart, end: t.selectionEnd };
                            }}
                            onKeyUp={e => {
                              const t = e.currentTarget;
                              caretPositionsRef.current[pageIndex] = { start: t.selectionStart, end: t.selectionEnd };
                            }}
                            onSelect={e => {
                              const t = e.currentTarget;
                              caretPositionsRef.current[pageIndex] = { start: t.selectionStart, end: t.selectionEnd };
                            }}
                            onKeyDown={e => handlePageKeyDown(e, pageIndex)}
                            onPaste={e => handlePagePaste(e, pageIndex)}
                            onBlur={e => {
                              const t = e.currentTarget;
                              caretPositionsRef.current[pageIndex] = { start: t.selectionStart, end: t.selectionEnd };
                            }}
                            onChange={e => {
                              const target = e.target;
                              target.style.height = 'auto';
                              target.style.height = `${Math.max(60, target.scrollHeight)}px`;
                              handlePageContentChange(pageIndex, target.value, target.selectionStart);
                            }}
                            placeholder={
                              isFirstPage
                                ? "Type or paste your document here…"
                                : `Continue drafting on Page ${pageIndex + 1}...`
                            }
                            className="w-full bg-transparent border-0 focus:outline-none focus:ring-0 p-0 font-sans text-[14px] sm:text-[14.5px] leading-[22px] text-slate-800 tracking-normal resize-none placeholder:text-gray-400 placeholder:font-sans placeholder:italic overflow-hidden"
                            style={{ minHeight: '60px', color: '#1E293B', overflow: 'hidden', resize: 'none' }}
                          />
                        )}
                      </div>

                      {/* Signature Block — only rendered when user enables it from the side panel */}
                      {isLastPage && showSignatureBlock && (
                        <div ref={signatureRef} className="pt-4 pb-2 border-t-2 border-gray-300 flex justify-between items-end text-xs font-sans text-gray-700 shrink-0">
                          <div className="space-y-1">
                            <p><span className="font-semibold text-gray-900">Date:</span> {new Date().toLocaleDateString('en-IN')}</p>
                            <p><span className="font-semibold text-gray-900">Place:</span> Bhubaneswar / District</p>
                          </div>
                          <div className="text-right space-y-1">
                            <p className="font-bold text-gray-900">Advocate / Deponent Signature</p>
                            <div className="h-10 border-b border-dashed border-gray-400 w-48 ml-auto"></div>
                            <p className="text-[11px] text-gray-500 pt-0.5">Authorized Signatory</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Bottom Optional Action */}
              <div className="w-full max-w-[820px] flex items-center justify-center pt-2 pb-6 mx-auto">
                <button
                  type="button"
                  onClick={handleAddPage}
                  className="py-2 px-4 rounded-lg border border-dashed border-slate-300 hover:border-slate-400 hover:bg-white text-slate-500 hover:text-slate-800 text-xs font-medium transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5 text-slate-600" />
                  Insert Page Break (New A4 Page)
                </button>
              </div>
            </div>
          </div>
          {/* End of Direct A4 Size Multi-Page Paper Desk */}

          {/* Sticky Side Rail OUTSIDE the Desk Container */}
          <aside
            className={`order-first lg:order-last w-full lg:sticky lg:top-20 z-30 shrink-0 flex flex-col transition-all duration-200 select-none ${isSideRailCollapsed ? 'lg:w-14' : 'lg:w-72 xl:w-80'
              }`}
            style={{
              maxHeight: 'calc(100vh - 5.5rem)',
            }}
          >
            {isSideRailCollapsed ? (
              /* Collapsed Compact Strip */
              <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200 shadow-lg p-2 flex flex-col items-center gap-2 text-slate-700">
                <button
                  type="button"
                  onClick={() => setIsSideRailCollapsed(false)}
                  className="w-full lg:w-10 h-10 gap-2 rounded-xl text-slate-700 hover:bg-slate-100 flex items-center justify-center border border-slate-200/70 shadow-2xs transition-all cursor-pointer"
                  title="Expand Desk Options"
                  aria-expanded={false}
                >
                  <PanelRightOpen className="w-4 h-4 text-slate-700" />
                  <span className="text-xs font-semibold lg:hidden">Desk Options</span>
                </button>
              </div>
            ) : (
              /* Full Expanded Sticky Inspector Panel */
              <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/90 shadow-xl overflow-hidden flex flex-col text-slate-800">
                {/* Panel Header */}
                <div className="bg-slate-50 px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <FileText className="w-4 h-4 text-slate-700 shrink-0" />
                    <span className="font-bold text-xs text-slate-900 truncate tracking-tight">
                      Desk Options
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsSideRailCollapsed(true)}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200/90 shadow-2xs transition-all cursor-pointer font-medium text-[11px]"
                    title="Minimize Desk Options"
                    aria-expanded={true}
                  >
                    <PanelRightClose className="w-3.5 h-3.5 text-slate-500" />
                    <span>Minimize</span>
                  </button>
                </div>

                <div className="p-3 space-y-3 overflow-y-auto max-h-[calc(100vh-9.5rem)]">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                      <span className="flex items-center gap-1">
                        <Tag className="w-3.5 h-3.5 text-slate-600" />
                        Insert Case Information:
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 leading-tight">
                      Click to insert real value at current cursor:
                    </p>
                    <div className="flex flex-col gap-1.5 pt-0.5">
                      {caseVariables.map(v => (
                        <button
                          key={v.key}
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => handleInsertVariable(v.value)}
                          className="w-full text-left px-3 py-2 rounded-lg bg-slate-50 hover:bg-slate-100/90 border border-slate-200/90 hover:border-slate-300 text-xs transition-all flex items-center justify-between gap-2 active:scale-[0.98] cursor-pointer group shadow-2xs"
                          title={`Click to insert "${v.value}" directly onto Page ${activePageIndex + 1}`}
                        >
                          <span className="text-[11px] text-slate-500 font-medium shrink-0 group-hover:text-slate-700">
                            {v.label}:
                          </span>
                          <span className="text-[11px] font-bold text-slate-900 font-sans text-right">
                            {v.value}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="text-[11px] font-bold text-slate-700">
                      Zoom
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-1.5 flex items-center justify-between gap-1 shadow-2xs">
                      <button
                        type="button"
                        disabled={zoomLevel <= 50}
                        onClick={() => setZoomLevel(prev => Math.max(50, prev - 10))}
                        className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-white disabled:opacity-30 transition-all cursor-pointer"
                        title="Zoom Out (-10%)"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <div className="flex items-center gap-1">
                        <select
                          value={zoomLevel}
                          onChange={e => setZoomLevel(Number(e.target.value))}
                          className="bg-transparent text-xs font-bold text-slate-800 rounded cursor-pointer focus:outline-none border-0 py-0.5 px-1"
                          title="Zoom Level"
                        >
                          <option value={50}>50%</option>
                          <option value={65}>65%</option>
                          <option value={75}>75%</option>
                          <option value={85}>85%</option>
                          <option value={90}>90%</option>
                          <option value={100}>100%</option>
                          <option value={110}>110%</option>
                          <option value={125}>125%</option>
                          <option value={150}>150%</option>
                        </select>
                        {zoomLevel !== 100 && (
                          <button
                            type="button"
                            onClick={() => setZoomLevel(100)}
                            className="text-[10px] text-slate-600 font-bold hover:text-slate-900 hover:underline cursor-pointer"
                            title="Reset Zoom to 100%"
                          >
                            100%
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={zoomLevel >= 150}
                        onClick={() => setZoomLevel(prev => Math.min(150, prev + 10))}
                        className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-white disabled:opacity-30 transition-all cursor-pointer"
                        title="Zoom In (+10%)"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 shadow-2xs">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="text-[12px] font-semibold text-slate-800 truncate">Signature Block</span>
                        <span className="text-[10px] text-slate-500 leading-tight">
                          Show date, place &amp; sign line on last page
                        </span>
                      </div>
                      {/* Toggle Switch */}
                      <button
                        type="button"
                        role="switch"
                        aria-label="Signature Block"
                        aria-checked={showSignatureBlock}
                        onClick={() => setShowSignatureBlock(prev => !prev)}
                        className={`relative inline-flex shrink-0 h-5 w-9 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${showSignatureBlock ? 'bg-slate-800' : 'bg-slate-300'
                          }`}
                        title={showSignatureBlock ? 'Hide signature block' : 'Show signature block on last page'}
                      >
                        <span
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition-transform duration-200 ease-in-out ${showSignatureBlock ? 'translate-x-4' : 'translate-x-0'
                            }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </aside>
        </div>

        {/* Unsaved Changes Confirmation Modal (Court Form System Style) */}
        {showUnsavedModal && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
            <div className="bg-white rounded-2xl border border-gray-100 shadow-2xl max-w-md w-full p-6 space-y-5 animate-in zoom-in-95">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center flex-shrink-0 text-amber-600">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-gray-900">
                    Do you want to save changes?
                  </h3>
                  <p className="text-sm text-gray-500 mt-1 leading-relaxed">
                    You have unsaved changes in this template. Your changes will be lost if you don't save them.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowUnsavedModal(false)}
                  className="px-3.5 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-all active:scale-95 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDiscardAndClose}
                  className="px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 text-sm font-semibold transition-all active:scale-95 cursor-pointer"
                  title="Discard all changes without saving anything into draft"
                >
                  Don't Save
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSave(false, true)}
                  className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 advocate:advocate-action-secondary text-sm font-semibold transition-all flex items-center gap-1.5 active:scale-95 disabled:opacity-50 cursor-pointer"
                  title="Saves template as draft"
                >
                  {isSaving ? <RefreshCw className="w-4 h-4 animate-spin text-amber-600 advocate:text-advocate-brand" /> : <Clock className="w-4 h-4 text-amber-600 advocate:text-advocate-brand" />}
                  Save as Draft
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSave(true, true)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition-all flex items-center gap-1.5 active:scale-95 disabled:opacity-50 cursor-pointer"
                  title="Finalizes template and adds it to Case Filing Pack"
                >
                  {isSaving ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Finalizing...
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-4 h-4" />
                      Save & Finalize
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------- Render List View ----------------
  return (
    <div className="workspace-stack">
      {/* Header bar */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-purple-600" />
            Personalized Templates
          </h3>
          <p className="text-sm text-gray-500 mt-1">
            {templates.length > 0
              ? `${templates.length} personalized template${templates.length !== 1 ? 's' : ''} created for this case`
              : 'Create custom legal templates of any type (Affidavits, Notices, Deeds, Petitions) and add them to Case Filing Pack'}
          </p>
        </div>

        {isAdvocateRole && (
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Hidden Word Document File Input for List View */}
            <input
              type="file"
              ref={wordFileInputRef}
              onChange={handleWordFileSelect}
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
            />

            <button
              type="button"
              disabled={isImportingWord}
              onClick={() => wordFileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-lg border border-purple-300 bg-purple-50 hover:bg-purple-100 hover:border-purple-400 text-purple-700 text-sm font-bold flex items-center gap-2 shadow-2xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
              title="Import Word document (.docx) to automatically create a new template"
            >
              {isImportingWord ? (
                <RefreshCw className="w-4 h-4 animate-spin text-purple-600" />
              ) : (
                <FileUp className="w-4 h-4 text-purple-600" />
              )}
              Import Word File
            </button>

            <button
              type="button"
              onClick={handleOpenCreate}
              className="px-4 py-2 rounded-lg bg-purple-600 text-white text-sm font-bold hover:bg-purple-700 advocate:advocate-action flex items-center gap-2 shadow-sm transition-all active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Template
            </button>
          </div>
        )}
      </div>

      {/* Category Filter Chips Bar */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto py-1">
          {[
            { id: 'all', label: 'All' },
            { id: 'affidavit', label: 'Affidavits' },
            { id: 'legal_notice', label: 'Notices' },
            { id: 'petition', label: 'Petitions' },
            { id: 'agreement', label: 'Agreements' },
            { id: 'power_of_attorney', label: 'POA' },
            { id: 'custom', label: 'Custom' },
          ].map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => { setTypeFilter(f.id); setCurrentPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${typeFilter === f.id
                ? 'bg-purple-100 text-purple-800 font-bold border border-purple-200'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Templates Table / Empty State */}
      {loading ? (
        <div className="py-16 text-center text-gray-500">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-purple-600 mb-2" />
          <p className="text-sm">Loading personalized templates...</p>
        </div>
      ) : templates.length === 0 ? (
        /* Empty State */
        <div className="space-y-4 rounded-xl border border-dashed border-gray-200 bg-white px-4 py-8 text-center">
          <div className="mx-auto w-14 h-14 bg-purple-50 rounded-2xl flex items-center justify-center text-purple-600">
            <Sparkles className="w-7 h-7" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h4 className="text-base font-bold text-gray-900">No Personalized Templates Yet</h4>
            <p className="text-xs text-gray-500">
              Create customized legal documents (Affidavits, Demand Notices, Petitions, Power of Attorney) with pre-filled case details, and optionally include them in the final filing pack.
            </p>
          </div>
          {isAdvocateRole && (
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <button
                type="button"
                disabled={isImportingWord}
                onClick={() => wordFileInputRef.current?.click()}
                className="px-4 py-2.5 rounded-lg border border-purple-300 bg-purple-50 hover:bg-purple-100 text-purple-700 text-xs font-bold inline-flex items-center gap-2 shadow-2xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                title="Import Word document (.docx) to start your first template"
              >
                {isImportingWord ? <RefreshCw className="w-4 h-4 animate-spin text-purple-600" /> : <FileUp className="w-4 h-4 text-purple-600" />}
                Import Word File
              </button>
              <button
                type="button"
                onClick={handleOpenCreate}
                className="px-4 py-2.5 rounded-lg bg-purple-600 text-white text-xs font-bold hover:bg-purple-700 advocate:advocate-action inline-flex items-center gap-2 shadow-sm transition-all active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create First Template
              </button>
            </div>
          )}
        </div>
      ) : (
        <CaseDocumentTable
          label="Personalized Templates"
          rows={paginatedTemplates.map(template => ({
            id: template.id,
            title: template.title,
            type: template.type_display,
            createdAt: template.created_at,
            createdBy: template.created_by_name,
            description: template.description && `• ${template.description}`,
            status: template.is_added_to_all_docs ? 'finalized' : 'draft',
            onOpen: () => handleOpenEdit(template),
            onFinalize: isAdvocateRole && !template.is_added_to_all_docs
              ? () => handleToggleAddToAllDocs(template.id, true) : undefined,
            onDelete: isAdvocateRole ? () => handleDelete(template.id, template.title) : undefined,
            isFinalizing: actionInProgressId === template.id,
            downloadEndpoint: API.DOCUMENTS.PERSONALIZED_TEMPLATES.DOWNLOAD_PDF(template.id),
          }))}
          total={filteredTemplates.length}
          search={searchQuery}
          onSearch={value => { setSearchQuery(value); setCurrentPage(1); }}
          page={currentPage}
          pages={totalPages}
          pageSize={pageSize}
          onPage={setCurrentPage}
          onPageSize={value => { setPageSize(value); setCurrentPage(1); }}
          emptyMessage={searchQuery ? `No personalized templates match "${searchQuery}"` : 'No personalized templates available'}
        />
      )}
    </div>
  );
}
