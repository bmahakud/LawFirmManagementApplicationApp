'use client';

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import {
  ChevronLeft, ChevronRight, ChevronDown, ChevronUp,
  ZoomIn, ZoomOut, RotateCw, Maximize2, Minimize2,
  Search, X, Download, Printer, Hand, MousePointer,
  PanelLeftClose, PanelLeftOpen, Bookmark, FileText,
  Folder, FolderOpen, Loader2, ArrowLeftRight, ArrowUpDown,
  Filter, Check, ExternalLink, Calendar, Plus, BookmarkPlus,
  Edit2, Trash2, FolderPlus, FolderInput,
  Bold, Italic, Underline, Layers, CheckSquare
} from 'lucide-react';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { a4PageLayout } from '@/lib/pdf-paper';
import { toast } from 'react-hot-toast';

interface OutlineItem {
  id: string;
  title: string;
  pageNumber: number | null;
  items?: OutlineItem[];
  level: number;
  fullPath?: string;
  bold: boolean;
  italic: boolean;
}

export type CompiledMasterDocument = { id: string; file_url: string; updated_at: string };

interface CustomPDFViewerProps {
  url: string;
  title?: string;
  onDownload?: () => void;
  onClose?: () => void;
  onSwitchToNative?: () => void;
  caseId?: string;
  caseTitle?: string;
  isMasterPdf?: boolean;
  canEditBookmarks?: boolean;
  showPageLabels?: boolean;
  initialZoomMode?: 'fit-width' | 'fit-page';
  initialSidebarOpen?: boolean;
  onBookmarksUpdated?: (master?: CompiledMasterDocument) => void;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export default function CustomPDFViewer({
  url,
  title = 'Document',
  onDownload,
  onClose,
  onSwitchToNative,
  caseId,
  caseTitle,
  isMasterPdf = false,
  canEditBookmarks = false,
  showPageLabels = false,
  initialZoomMode = 'fit-page',
  initialSidebarOpen = true,
  onBookmarksUpdated
}: CustomPDFViewerProps) {
  // Document state
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageInputVal, setPageInputVal] = useState<string>('1');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  // Direct Bookmarks Management & Drag/Drop state (Document-to-Document sub-bookmarks, No folders)
  const [filingItems, setFilingItems] = useState<any[]>([]);
  const [isUpdatingBookmarks, setIsUpdatingBookmarks] = useState<boolean>(false);
  const [draggedDocIds, setDraggedDocIds] = useState<string[] | null>(null);
  const [dragOverTargetId, setDragOverTargetId] = useState<string | null>(null);

  // Multi-document selection & Bulk Nesting state
  const [selectedDocIds, setSelectedDocIds] = useState<Set<string>>(new Set());
  const [isBulkNestOpen, setIsBulkNestOpen] = useState<boolean>(false);

  // Bookmark styles map { [docId]: { bold?: boolean; italic?: boolean; underline?: boolean } }
  const [bookmarkStyles, setBookmarkStyles] = useState<Record<string, { bold?: boolean; italic?: boolean; underline?: boolean }>>({});

  // Right-click context menu state
  const [contextMenu, setContextMenu] = useState<{
    isOpen: boolean;
    x: number;
    y: number;
    docId: string;
    title: string;
    isBold: boolean;
    isItalic: boolean;
    isUnderline: boolean;
    isSubBookmark: boolean;
    isMultiSelect?: boolean;
    selectedCount?: number;
  } | null>(null);

  // Layout & UI state
  const [sidebarOpen, setSidebarOpen] = useState(initialSidebarOpen);
  const [sidebarWidth, setSidebarWidth] = useState<number>(340); // Generous default so bookmarks lie in one line
  const [activeTab, setActiveTab] = useState<'outline' | 'thumbnails'>('outline');
  const [isResizing, setIsResizing] = useState<boolean>(false);

  // Zoom & View state
  const [scale, setScale] = useState<number>(1.2);
  const [zoomMode, setZoomMode] = useState<'custom' | 'fit-width' | 'fit-page'>(initialZoomMode);
  const [rotation, setRotation] = useState<number>(0);
  const [isHandTool, setIsHandTool] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Outlines & Bookmarks
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [outlineSearch, setOutlineSearch] = useState<string>('');
  const [collapsedSearchBranches, setCollapsedSearchBranches] = useState<Set<string>>(new Set());
  const searchingOutline = Boolean(outlineSearch.trim());
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());

  // Search in document
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<{ page: number; index: number }[]>([]);
  const [currentMatchIdx, setCurrentMatchIdx] = useState<number>(0);
  const [isSearching, setIsSearching] = useState<boolean>(false);

  // DOM Refs
  const viewerContainerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const thumbnailRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const thumbnailContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const rafIdRef = useRef<number | null>(null);
  const pendingWidthRef = useRef<number>(sidebarWidth);

  // Page anchoring & scroll preservation refs
  const currentPageRef = useRef<number>(1);
  const isAdjustingScrollRef = useRef<boolean>(false);
  const prevScaleRef = useRef<number>(scale);
  const pendingScrollToPageRef = useRef<{ pageNum: number; ratioInPage: number } | null>(null);
  const scrollRafIdRef = useRef<number | null>(null);

  // Keep currentPageRef in sync with currentPage state
  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  // Hand tool dragging state
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0 });

  // Fetch filing items to map outline elements to real DB items and sync styles
  const fetchFilingItems = useCallback(async (signal: AbortSignal) => {
    if (!caseId) return;
    try {
      const res = await customFetch(API.DOCUMENTS.FILING_PACK_ITEMS(caseId), { signal, cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (signal.aborted) return;
        const items = Array.isArray(data) ? data : [];
        setFilingItems(items);

        // Prepopulate local styling cache
        const stylesMap: Record<string, { bold?: boolean; italic?: boolean; underline?: boolean }> = {};
        items.forEach((item: any) => {
          if (item && item.id) {
            stylesMap[item.id] = {
              bold: Boolean(item.is_bold),
              italic: Boolean(item.is_italic),
              underline: Boolean(item.is_underline),
            };
          }
        });
        setBookmarkStyles(stylesMap);
      }
    } catch (err) {
      console.warn('Failed to fetch filing pack items for bookmark sync:', err);
    }
  }, [caseId]);

  useEffect(() => {
    const controller = new AbortController();
    fetchFilingItems(controller.signal);
    return () => controller.abort();
  }, [fetchFilingItems, reloadNonce, url]);

  const refreshBookmarkDocument = async (response: Response) => {
    const data = await response.json().catch(() => null);
    if (isMasterPdf && onBookmarksUpdated && data?.master_document?.file_url) {
      onBookmarksUpdated(data.master_document);
    } else {
      setReloadNonce(n => n + 1);
      onBookmarksUpdated?.();
    }
  };

  // Match outline leaf item to database filing item
  const getFilingItemForOutline = useCallback(
    (item: OutlineItem) => {
      if (!filingItems.length) return null;

      // Older compiled PDFs can still use their previous sequence until rebuilt.
      const cleanTitle = item.title
        .replace(/^\d+\.\s*/, '')
        .replace(/\(Page\s*\d+\)/i, '')
        .replace(/\[[^\]]*\]/g, '')
        .trim()
        .toLowerCase();
      const sameTitle = filingItems.filter(fi => fi.title.trim().toLowerCase() === cleanTitle);
      if (sameTitle.length === 1) return sameTitle[0];
      const candidates = sameTitle.length ? sameTitle : filingItems;
      const seq = Number(item.title.match(/^(\d+)\./)?.[1]);
      const byPosition = candidates.find(fi => fi.order_index === seq)
        ?? candidates.find(fi => item.pageNumber && fi.start_page === item.pageNumber);
      if (byPosition) return byPosition;

      return (
        filingItems.find(
          (fi) =>
            fi.title.toLowerCase().includes(cleanTitle) ||
            cleanTitle.includes(fi.title.toLowerCase())
        ) || null
      );
    },
    [filingItems]
  );

  // Helper to read current styling for any bookmark item
  const getDocStyles = useCallback(
    (docId: string | null | undefined, matchingDoc?: any) => {
      if (docId && bookmarkStyles[docId]) {
        return bookmarkStyles[docId];
      }
      if (matchingDoc) {
        return {
          bold: Boolean(matchingDoc.is_bold),
          italic: Boolean(matchingDoc.is_italic),
          underline: Boolean(matchingDoc.is_underline),
        };
      }
      return { bold: false, italic: false, underline: false };
    },
    [bookmarkStyles]
  );

  // Multi-document selection helpers
  const toggleSelectDoc = useCallback((docId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) {
        next.delete(docId);
      } else {
        next.add(docId);
      }
      return next;
    });
  }, []);

  const clearSelectedDocs = useCallback(() => {
    setSelectedDocIds(new Set());
    setIsBulkNestOpen(false);
  }, []);

  useEffect(() => {
    if (!canEditBookmarks) {
      clearSelectedDocs();
      setContextMenu(null);
      setDraggedDocIds(null);
      setDragOverTargetId(null);
    }
  }, [canEditBookmarks, clearSelectedDocs]);

  // Bulk style toggling
  const handleBulkToggleStyle = async (
    itemIds: string[],
    styleType: 'bold' | 'italic' | 'underline'
  ) => {
    if (!canEditBookmarks || !caseId || !itemIds.length) return;

    // Optimistic UI update
    setBookmarkStyles((prev) => {
      const next = { ...prev };
      itemIds.forEach((id) => {
        const cur = next[id] || {};
        next[id] = { ...cur, [styleType]: !cur[styleType] };
      });
      return next;
    });

    try {
      setIsUpdatingBookmarks(true);
      const res = await customFetch(API.DOCUMENTS.SET_BOOKMARK_GROUP, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          case_id: caseId,
          item_ids: itemIds,
          toggle_style: styleType,
        }),
      });

      if (res.ok) {
        toast.success(
          `Updated ${styleType} for ${itemIds.length} file${itemIds.length > 1 ? 's' : ''}`
        );
        await refreshBookmarkDocument(res);
      } else {
        toast.error(res.status === 403 ? 'You need edit access to change bookmarks.' : 'Failed to update bookmark style');
        await fetchFilingItems(new AbortController().signal);
      }
    } catch (err) {
      console.error('Error toggling bulk style:', err);
      toast.error('Network error updating style');
    } finally {
      setIsUpdatingBookmarks(false);
    }
  };

  // Toggle bold, italic, underline styling on a bookmark with instant optimistic update
  const handleToggleStyle = async (docId: string, styleType: 'bold' | 'italic' | 'underline') => {
    if (selectedDocIds.has(docId) && selectedDocIds.size > 1) {
      return handleBulkToggleStyle(Array.from(selectedDocIds), styleType);
    }
    return handleBulkToggleStyle([docId], styleType);
  };

  // Clear all text styles (bold, italic, underline) on a bookmark
  const handleClearFormatting = async (docId?: string) => {
    if (!canEditBookmarks || !caseId) return;
    const targetIds = (docId && selectedDocIds.has(docId) && selectedDocIds.size > 1)
      ? Array.from(selectedDocIds)
      : docId
      ? [docId]
      : Array.from(selectedDocIds);

    if (!targetIds.length) return;

    setBookmarkStyles((prev) => {
      const next = { ...prev };
      targetIds.forEach((id) => {
        next[id] = { bold: false, italic: false, underline: false };
      });
      return next;
    });
    setContextMenu(null);

    try {
      setIsUpdatingBookmarks(true);
      const res = await customFetch(API.DOCUMENTS.SET_BOOKMARK_GROUP, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          case_id: caseId,
          item_ids: targetIds,
          style: { bold: false, italic: false, underline: false },
        }),
      });
      if (res.ok) {
        toast.success('Cleared bookmark formatting');
        await refreshBookmarkDocument(res);
      } else {
        toast.error(res.status === 403 ? 'You need edit access to change bookmarks.' : 'Failed to clear formatting.');
        await fetchFilingItems(new AbortController().signal);
      }
    } catch (err) {
      console.error('Error clearing formatting:', err);
    } finally {
      setIsUpdatingBookmarks(false);
    }
  };

  // Handle right-click on any bookmark item: toggle off if clicked again, or open context menu
  const handleBookmarkContextMenu = (
    e: React.MouseEvent,
    item: OutlineItem,
    matchingDoc: any,
    parsed: any
  ) => {
    if (!canEditBookmarks || !matchingDoc) return;
    e.preventDefault();
    e.stopPropagation();

    const docId = matchingDoc.id;

    // IF CLICKING RIGHT CLICK AGAIN ON THE SAME OPEN MENU:
    // Smoothly toggle it closed!
    if (contextMenu && contextMenu.isOpen && contextMenu.docId === docId) {
      setContextMenu(null);
      return;
    }

    const isMulti = selectedDocIds.has(docId) && selectedDocIds.size > 1;
    const styles = getDocStyles(docId, matchingDoc);
    const isSub = Boolean(
      matchingDoc.parent_id &&
        matchingDoc.parent_id !== 'NONE' &&
        matchingDoc.parent_id !== 'root'
    );

    // Clamp coordinates within viewport
    const menuWidth = 240;
    const menuHeight = isMulti ? 300 : 250;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);

    setContextMenu({
      isOpen: true,
      x: Math.max(10, x),
      y: Math.max(10, y),
      docId,
      title: isMulti
        ? `${selectedDocIds.size} files selected`
        : (parsed.docName || matchingDoc.title),
      isBold: Boolean(styles.bold),
      isItalic: Boolean(styles.italic),
      isUnderline: Boolean(styles.underline),
      isSubBookmark: isSub,
      isMultiSelect: isMulti,
      selectedCount: selectedDocIds.size,
    });
  };

  // Dismiss context menu on outside click or escape
  useEffect(() => {
    const handleCloseMenu = () => {
      setContextMenu(null);
      setIsBulkNestOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setIsBulkNestOpen(false);
      }
    };

    window.addEventListener('click', handleCloseMenu);
    window.addEventListener('contextmenu', handleCloseMenu);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleCloseMenu);
      window.removeEventListener('contextmenu', handleCloseMenu);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Set or remove parent for MULTIPLE documents at once (Document-to-Document nesting)
  const handleSetMultipleParentDocuments = async (
    itemIds: string[],
    parentDocIdOrTitle: string
  ) => {
    if (!canEditBookmarks || !caseId || isUpdatingBookmarks || !itemIds.length) return;
    try {
      setIsUpdatingBookmarks(true);
      const isNone =
        !parentDocIdOrTitle ||
        parentDocIdOrTitle === 'NONE' ||
        parentDocIdOrTitle.toLowerCase() === 'root' ||
        parentDocIdOrTitle.toLowerCase() === 'none';

      const isIndex =
        parentDocIdOrTitle === 'INDEX' ||
        parentDocIdOrTitle.toLowerCase() === 'index';

      const count = itemIds.length;
      const toastId = toast.loading(
        isNone
          ? `Moving ${count} file${count > 1 ? 's' : ''} to Top-Level...`
          : `Nesting ${count} file${count > 1 ? 's' : ''} under parent...`
      );

      const targetGroup = isNone
        ? 'NONE'
        : isIndex
        ? 'INDEX'
        : `parent:${parentDocIdOrTitle}`;

      const res = await customFetch(API.DOCUMENTS.SET_BOOKMARK_GROUP, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          case_id: caseId,
          parent_id: isNone ? 'NONE' : parentDocIdOrTitle,
          bookmark_group: targetGroup,
          item_ids: itemIds,
        }),
      });

      if (res.ok) {
        toast.success(
          isNone
            ? `${count} file${count > 1 ? 's are' : ' is'} now Top-Level!`
            : `Nested ${count} file${count > 1 ? 's' : ''} successfully! Master PDF updated.`,
          { id: toastId }
        );
        setSelectedDocIds(new Set());
        await refreshBookmarkDocument(res);
      } else {
        toast.error(res.status === 403 ? 'You need edit access to change bookmarks.' : 'Failed to update bookmark structure.', { id: toastId });
      }
    } catch (err) {
      console.error('Error updating multiple bookmarks:', err);
      toast.error('Network error updating bookmarks.');
    } finally {
      setIsUpdatingBookmarks(false);
      setDragOverTargetId(null);
      setDraggedDocIds(null);
      setIsBulkNestOpen(false);
    }
  };

  // Set or remove document parent (Document-to-Document nesting matching Photo 3)
  const handleSetParentDocument = (docId: string, parentDocIdOrTitle: string) => {
    return handleSetMultipleParentDocuments([docId], parentDocIdOrTitle);
  };

  // 1. Initialize PDF.js and Load Document
  useEffect(() => {
    let isMounted = true;
    let loadingTask: any = null;

    const loadDocument = async () => {
      try {
        setIsLoading(true);
        setLoadError(null);

        // Dynamically load PDF.js client-side from public/pdfjs
        let pdfjs = (window as any).pdfjsLib;
        if (!pdfjs) {
          const importDynamic = new Function('modulePath', 'return import(modulePath)');
          const mod = await importDynamic('/pdfjs/pdf.min.mjs');
          pdfjs = mod.default || mod || (window as any).pdfjsLib;
          if (pdfjs && pdfjs.GlobalWorkerOptions) {
            pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
          }
          (window as any).pdfjsLib = pdfjs;
        }

        if (!pdfjs || !pdfjs.getDocument) {
          throw new Error('PDF.js library failed to initialize');
        }

        loadingTask = pdfjs.getDocument({
          url,
          cMapPacked: true,
          enableXfa: false
        });

        const doc = await loadingTask.promise;
        if (!isMounted) return;

        setPdfDoc(doc);
        setNumPages(doc.numPages);
        const preservePage = currentPageRef.current && currentPageRef.current <= doc.numPages ? currentPageRef.current : 1;
        setCurrentPage(preservePage);
        setPageInputVal(String(preservePage));

        // Extract bookmarks / outline
        try {
          const rawOutline = await doc.getOutline();
          if (rawOutline && rawOutline.length > 0) {
            const parsed = await parseOutlineRecursive(doc, rawOutline);
            if (isMounted) {
              setOutline(parsed);
              // Expand all folders by default so all bookmarks are immediately visible
              const allKeys = new Set<string>();
              const collectKeys = (items: OutlineItem[]) => {
                items.forEach((it) => {
                  if (it.items && it.items.length > 0) {
                    allKeys.add(it.id);
                    collectKeys(it.items);
                  }
                });
              };
              collectKeys(parsed);
              setExpandedKeys(allKeys);
              setActiveTab('outline');
            }
          } else {
            if (isMounted) {
              setOutline([]);
              setActiveTab('thumbnails');
            }
          }
        } catch (outlineErr) {
          console.warn('Error reading PDF outline:', outlineErr);
          if (isMounted) {
            setOutline([]);
            setActiveTab('thumbnails');
          }
        }

        setIsLoading(false);
      } catch (err: any) {
        console.error('Error loading PDF document:', err);
        if (isMounted) {
          setLoadError(err?.message || 'Unable to open PDF document');
          setIsLoading(false);
        }
      }
    };

    if (url) {
      loadDocument();
    }

    return () => {
      isMounted = false;
      if (loadingTask) {
        loadingTask.destroy?.().catch(() => { });
      }
    };
  }, [url, reloadNonce]);

  // Helper: Parse PDF.js Outline items recursively
  const parseOutlineRecursive = async (
    doc: any,
    items: any[],
    level: number = 0,
    prefix: string = 'bm',
    parentPath: string = ''
  ): Promise<OutlineItem[]> => {
    if (!items || !Array.isArray(items)) return [];
    const results: OutlineItem[] = [];

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const id = `${prefix}-${level}-${i}-${it.title || 'item'}`;
      let pageNum: number | null = null;

      if (it.dest) {
        try {
          let explicitDest = it.dest;
          if (typeof explicitDest === 'string') {
            explicitDest = await doc.getDestination(explicitDest);
          }
          if (Array.isArray(explicitDest) && explicitDest.length > 0) {
            const pageRef = explicitDest[0];
            if (typeof pageRef === 'number') {
              pageNum = pageRef + 1;
            } else if (pageRef && typeof pageRef === 'object') {
              const pIdx = await doc.getPageIndex(pageRef);
              pageNum = pIdx + 1;
            }
          }
        } catch (e) {
          // ignore dest resolution failure
        }
      }

      // Regex fallback: Check if title has "(Page X)" or "Page X" (common in legal filing packs)
      if (!pageNum && it.title) {
        const match = it.title.match(/Page\s*(\d+)/i);
        if (match && match[1]) {
          pageNum = parseInt(match[1], 10);
        }
      }

      // Compute hierarchical fullPath for folders
      const isRoot = (it.title || '').toLowerCase().includes('case filings & evidence pack');
      const cleanTitle = (it.title || '')
        .replace(/^[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]\s*/gu, '')
        .replace(/\s*\(Page\s*\d+\)\s*$/i, '')
        .trim();

      const itemPath = isRoot ? '' : parentPath ? `${parentPath} / ${cleanTitle}` : cleanTitle;

      const children =
        it.items && it.items.length > 0
          ? await parseOutlineRecursive(doc, it.items, level + 1, id, itemPath)
          : undefined;

      // If parent folder has no direct page target, fallback to first child page
      if (!pageNum && children && children.length > 0 && children[0].pageNumber) {
        pageNum = children[0].pageNumber;
      }

      results.push({
        id,
        title: it.title || 'Untitled Section',
        bold: Boolean(it.bold),
        italic: Boolean(it.italic),
        pageNumber: pageNum,
        items: children,
        level,
        fullPath: itemPath
      });
    }

    return results;
  };

  // 2. Page Anchoring & Scroll Position Preservation
  // Captures the currently viewed page and relative scroll offset inside that page
  const capturePageAnchor = useCallback(() => {
    const container = scrollContainerRef.current;
    const pageNum = currentPageRef.current;
    const targetEl = pageRefs.current.get(pageNum);

    let ratioInPage = 0;
    if (container && targetEl) {
      const elRect = targetEl.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const offset = containerRect.top - elRect.top;
      if (elRect.height > 0 && offset > 0) {
        ratioInPage = Math.max(0, Math.min(1, offset / elRect.height));
      }
    }

    const anchor = { pageNum, ratioInPage };
    pendingScrollToPageRef.current = anchor;
    isAdjustingScrollRef.current = true;
    return anchor;
  }, []);

  // Restores container scrollTop to keep the anchored page in the exact same view
  const restorePageAnchor = useCallback(() => {
    const anchor = pendingScrollToPageRef.current || {
      pageNum: currentPageRef.current,
      ratioInPage: 0
    };
    const container = scrollContainerRef.current;
    const targetEl = pageRefs.current.get(anchor.pageNum);

    if (container && targetEl) {
      isAdjustingScrollRef.current = true;

      const elRect = targetEl.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const elTopInContainer = elRect.top - containerRect.top + container.scrollTop;
      const targetScrollTop = Math.max(0, elTopInContainer + (anchor.ratioInPage * targetEl.offsetHeight));

      const prevBehavior = container.style.scrollBehavior;
      container.style.scrollBehavior = 'auto';
      container.scrollTop = targetScrollTop;
      container.style.scrollBehavior = prevBehavior;

      setCurrentPage(anchor.pageNum);
      currentPageRef.current = anchor.pageNum;
      setPageInputVal(String(anchor.pageNum));
    }

    const timer = setTimeout(() => {
      isAdjustingScrollRef.current = false;
      pendingScrollToPageRef.current = null;
    }, 250);

    return () => clearTimeout(timer);
  }, []);

  // Synchronously adjust scroll position when scale changes before browser paint
  useIsomorphicLayoutEffect(() => {
    if (prevScaleRef.current === scale) return;
    prevScaleRef.current = scale;
    restorePageAnchor();
  }, [scale, restorePageAnchor]);

  // 3. Resizable Sidebar & Fluid Grid Layout
  const COMPACT_SIDEBAR_WIDTH = 320;

  const getExpandedWidth = useCallback(() => {
    if (!viewerContainerRef.current) return 580;
    const containerWidth = viewerContainerRef.current.clientWidth || window.innerWidth;
    return Math.min(880, Math.max(480, Math.floor(containerWidth * 0.65)));
  }, []);

  const isExpandedGrid = sidebarWidth > 420;

  // Dedicated helper to reliably scroll thumbnail container to active or target page
  const scrollThumbnailIntoView = useCallback((
    pageNum?: number,
    options: { behavior?: ScrollBehavior; block?: 'center' | 'nearest' } = {}
  ) => {
    const targetPage = pageNum ?? currentPageRef.current;
    const container = thumbnailContainerRef.current;
    if (!container || !targetPage || targetPage < 1) return;

    const item = container.querySelector<HTMLElement>(`[data-thumbnail-page="${targetPage}"]`);
    if (!item) return;

    const block = options.block ?? 'nearest';
    const behavior = options.behavior ?? 'smooth';

    const containerRect = container.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();

    if (containerRect.height <= 0) return;

    const currentScrollTop = container.scrollTop;
    const itemRelativeTop = (itemRect.top - containerRect.top) + currentScrollTop;

    if (block === 'center') {
      const targetScrollTop = itemRelativeTop - (container.clientHeight / 2) + (itemRect.height / 2);
      container.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior,
      });
    } else {
      const itemTopRel = itemRect.top - containerRect.top;
      const itemBottomRel = itemRect.bottom - containerRect.top;
      const padding = 16;

      if (itemTopRel < padding) {
        container.scrollTo({
          top: Math.max(0, currentScrollTop + itemTopRel - padding),
          behavior,
        });
      } else if (itemBottomRel > container.clientHeight - padding) {
        container.scrollTo({
          top: currentScrollTop + (itemBottomRel - container.clientHeight) + padding,
          behavior,
        });
      }
    }
  }, []);

  const toggleExpandGrid = useCallback(() => {
    capturePageAnchor();
    const isExpanding = sidebarWidth <= 420;
    const targetWidth = isExpanding ? getExpandedWidth() : COMPACT_SIDEBAR_WIDTH;
    setSidebarWidth(targetWidth);

    // Staged sync during and right after drawer animation to keep active page centered
    const t1 = setTimeout(() => {
      scrollThumbnailIntoView(currentPageRef.current, { behavior: 'smooth', block: 'center' });
    }, 100);
    const t2 = setTimeout(() => {
      scrollThumbnailIntoView(currentPageRef.current, { behavior: 'smooth', block: 'center' });
      restorePageAnchor();
    }, 320);
    const t3 = setTimeout(() => {
      scrollThumbnailIntoView(currentPageRef.current, { behavior: 'smooth', block: 'center' });
      restorePageAnchor();
    }, 450);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [sidebarWidth, getExpandedWidth, capturePageAnchor, scrollThumbnailIntoView, restorePageAnchor]);

  const startResizing = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    capturePageAnchor();
    setIsResizing(true);
  }, [capturePageAnchor]);

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!viewerContainerRef.current) return;
      const containerLeft = viewerContainerRef.current.getBoundingClientRect().left;
      const containerWidth = viewerContainerRef.current.clientWidth || window.innerWidth;
      const maxAllowed = Math.min(950, Math.floor(containerWidth * 0.75));
      const newWidth = Math.max(180, Math.min(maxAllowed, e.clientX - containerLeft));
      
      pendingWidthRef.current = newWidth;
      // High-performance RAF throttle: dispatches setState at display refresh rate
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(() => {
          setSidebarWidth(pendingWidthRef.current);
          scrollThumbnailIntoView(currentPageRef.current, { behavior: 'auto', block: 'nearest' });
          rafIdRef.current = null;
        });
      }
    };

    const handleMouseUp = () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      setSidebarWidth(pendingWidthRef.current);
      setIsResizing(false);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      restorePageAnchor();
      setTimeout(() => {
        scrollThumbnailIntoView(currentPageRef.current, { behavior: 'smooth', block: 'center' });
      }, 50);
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [isResizing, scrollThumbnailIntoView, restorePageAnchor]);

  // Keep thumbnail list in sync when current page changes
  useEffect(() => {
    if (activeTab === 'thumbnails' && sidebarOpen && !isResizing) {
      scrollThumbnailIntoView(currentPage, { behavior: 'smooth', block: 'nearest' });
    }
  }, [currentPage, activeTab, sidebarOpen, isResizing, scrollThumbnailIntoView]);

  // ResizeObserver on thumbnail container to maintain current page centering across any layout shift
  useEffect(() => {
    const container = thumbnailContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;

    let prevWidth = container.clientWidth;
    let resizeTimer: NodeJS.Timeout | null = null;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const newWidth = Math.round(entry.contentRect.width);
        if (Math.abs(newWidth - prevWidth) >= 15) {
          prevWidth = newWidth;
          if (resizeTimer) clearTimeout(resizeTimer);
          resizeTimer = setTimeout(() => {
            scrollThumbnailIntoView(currentPageRef.current, { behavior: 'smooth', block: 'center' });
          }, 80);
        }
      }
    });

    ro.observe(container);
    return () => {
      ro.disconnect();
      if (resizeTimer) clearTimeout(resizeTimer);
    };
  }, [scrollThumbnailIntoView]);

  // 4. Zoom Calculations (Fit-Width, Fit-Page, Custom)
  const calculateFitScale = useCallback(
    async (mode: 'fit-width' | 'fit-page') => {
      if (!pdfDoc || pdfDoc.destroyed || !pdfDoc._transport || !scrollContainerRef.current) return;
      try {
        capturePageAnchor();
        const page1 = await pdfDoc.getPage(1);
        const vp = a4PageLayout(page1, 1, rotation);
        const container = scrollContainerRef.current;
        const availableWidth = container.clientWidth - 48;
        const availableHeight = container.clientHeight - 48;

        let computedScale = scale;
        if (mode === 'fit-width') {
          computedScale = Math.max(0.4, Math.min(3.0, (availableWidth - 32) / vp.width));
          setZoomMode('fit-width');
        } else if (mode === 'fit-page') {
          const style = window.getComputedStyle(container);
          const widthRatio = (container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / vp.width;
          const page = pageRefs.current.get(1);
          const pageStyle = page && window.getComputedStyle(page);
          const margins = pageStyle ? parseFloat(pageStyle.marginTop) + parseFloat(pageStyle.marginBottom) : 0;
          const labelHeight = showPageLabels ? page?.previousElementSibling?.getBoundingClientRect().height ?? 0 : 0;
          const heightRatio = (container.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - margins - labelHeight) / vp.height;
          computedScale = Math.max(0.01, Math.min(3, widthRatio, heightRatio));
          setZoomMode('fit-page');
        }

        if (Math.abs(computedScale - scale) > 0.005) {
          setScale(computedScale);
        } else {
          // Scale unchanged; directly restore anchor position
          restorePageAnchor();
        }
      } catch (err) {
        console.warn('Error computing fit scale:', err);
      }
    },
    [pdfDoc, rotation, scale, capturePageAnchor, restorePageAnchor, showPageLabels]
  );

  // Recalculate fit-scale when zoom mode, sidebar open, or width settles
  useEffect(() => {
    // Crucial for fluidity: avoid expensive PDF canvas re-renders while dragging
    if (isResizing) return;

    // Small debounce (180ms) lets CSS transitions settle before recomputing fit
    const timer = setTimeout(() => {
      if (zoomMode === 'fit-width') {
        calculateFitScale('fit-width');
      } else if (zoomMode === 'fit-page') {
        calculateFitScale('fit-page');
      } else {
        restorePageAnchor();
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [zoomMode, sidebarWidth, sidebarOpen, rotation, isFullscreen, isResizing, calculateFitScale, restorePageAnchor]);

  // The available space can change without a window resize, for example when a preview panel opens.
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || isResizing) return;
    let timer: ReturnType<typeof setTimeout>;
    const handleResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (zoomMode === 'custom') {
          capturePageAnchor();
          restorePageAnchor();
        } else {
          calculateFitScale(zoomMode);
        }
      }, 150);
    };
    const observer = new ResizeObserver(handleResize);
    observer.observe(container);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [zoomMode, calculateFitScale, capturePageAnchor, restorePageAnchor, isResizing]);

  // 5. Page Navigation & Smooth Scrolling
  const scrollToPage = useCallback((pageNum: number, smooth: boolean = true) => {
    if (!pageNum || pageNum < 1 || !scrollContainerRef.current) return;
    const targetEl = pageRefs.current.get(pageNum);
    const container = scrollContainerRef.current;
    if (targetEl && container) {
      isAdjustingScrollRef.current = true;
      pendingScrollToPageRef.current = { pageNum, ratioInPage: 0 };

      // Far jumps (more than 2 pages away) must jump instantly to avoid rendering dozens of intermediate pages
      const isFarJump = Math.abs(currentPageRef.current - pageNum) > 2;
      const behavior = smooth && !isFarJump ? 'smooth' : 'auto';

      const scrollTarget = showPageLabels ? targetEl.parentElement ?? targetEl : targetEl;
      scrollTarget.scrollIntoView({
        behavior,
        block: 'start'
      });

      setCurrentPage(pageNum);
      currentPageRef.current = pageNum;
      setPageInputVal(String(pageNum));

      // Subtle flash animation to indicate jumped page
      targetEl.classList.add('ring-4', 'ring-indigo-300', 'transition-all');
      setTimeout(() => {
        targetEl.classList.remove('ring-4', 'ring-indigo-300');
        isAdjustingScrollRef.current = false;
        pendingScrollToPageRef.current = null;
      }, isFarJump ? 100 : 400);
    }
  }, [showPageLabels]);

  const handlePageInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = parseInt(pageInputVal, 10);
    if (!isNaN(p) && p >= 1 && p <= numPages) {
      scrollToPage(p);
    } else {
      setPageInputVal(String(currentPageRef.current));
    }
  };

  // 6. Real-time Active Page Syncing on Scroll (Deterministic Binary Search)
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || numPages === 0) return;

    const updateCurrentPageFromScroll = () => {
      // Don't override while executing a jump or scale adjustment
      if (isAdjustingScrollRef.current) return;

      const containerRect = container.getBoundingClientRect();
      // Target line is just below top toolbar (e.g. 100px from top of scroll container)
      const targetY = containerRect.top + Math.min(120, container.clientHeight * 0.25);

      // Binary search for page intersecting targetY
      let low = 1;
      let high = numPages;
      let foundPage = 1;

      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const el = pageRefs.current.get(mid);
        if (!el) {
          high = mid - 1;
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.top <= targetY && rect.bottom >= targetY) {
          foundPage = mid;
          break;
        } else if (rect.top > targetY) {
          high = mid - 1;
        } else {
          foundPage = mid;
          low = mid + 1;
        }
      }

      if (foundPage >= 1 && foundPage <= numPages && foundPage !== currentPageRef.current) {
        setCurrentPage(foundPage);
        currentPageRef.current = foundPage;
        setPageInputVal(String(foundPage));
      }
    };

    const handleScroll = () => {
      if (scrollRafIdRef.current !== null) return;
      scrollRafIdRef.current = requestAnimationFrame(() => {
        updateCurrentPageFromScroll();
        scrollRafIdRef.current = null;
      });
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
      if (scrollRafIdRef.current !== null) {
        cancelAnimationFrame(scrollRafIdRef.current);
        scrollRafIdRef.current = null;
      }
    };
  }, [numPages, scale]);

  // 6. Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if typing in an input
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 50);
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        if (currentPage < numPages) scrollToPage(currentPage + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        if (currentPage > 1) scrollToPage(currentPage - 1);
      } else if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        capturePageAnchor();
        setZoomMode('custom');
        setScale((prev) => Math.min(3.0, prev + 0.15));
      } else if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        e.preventDefault();
        capturePageAnchor();
        setZoomMode('custom');
        setScale((prev) => Math.max(0.4, prev - 0.15));
      } else if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        e.preventDefault();
        capturePageAnchor();
        calculateFitScale('fit-width');
      } else if (e.key === 'Escape') {
        if (searchOpen) setSearchOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPage, numPages, searchOpen, calculateFitScale, scrollToPage, capturePageAnchor]);

  // 7. Hand Tool Pan Dragging
  const handleMouseDownPan = (e: React.MouseEvent) => {
    if (!isHandTool || !scrollContainerRef.current) return;
    isPanningRef.current = true;
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: scrollContainerRef.current.scrollLeft,
      scrollTop: scrollContainerRef.current.scrollTop
    };
    scrollContainerRef.current.style.cursor = 'grabbing';
    e.preventDefault();
  };

  const handleMouseMovePan = (e: React.MouseEvent) => {
    if (!isPanningRef.current || !scrollContainerRef.current) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    scrollContainerRef.current.scrollLeft = panStartRef.current.scrollLeft - dx;
    scrollContainerRef.current.scrollTop = panStartRef.current.scrollTop - dy;
  };

  const handleMouseUpPan = () => {
    if (isPanningRef.current && scrollContainerRef.current) {
      isPanningRef.current = false;
      scrollContainerRef.current.style.cursor = isHandTool ? 'grab' : 'default';
    }
  };

  // 8. Search in Document Implementation
  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (!query.trim() || !pdfDoc) {
      setSearchResults([]);
      setCurrentMatchIdx(0);
      return;
    }

    setIsSearching(true);
    const matches: { page: number; index: number }[] = [];
    const normalized = query.toLowerCase();

    try {
      for (let p = 1; p <= numPages; p++) {
        if (!pdfDoc || pdfDoc.destroyed || !pdfDoc._transport) break;
        const page = await pdfDoc.getPage(p);
        const content = await page.getTextContent();
        const fullText = content.items.map((it: any) => it.str).join(' ');
        if (fullText.toLowerCase().includes(normalized)) {
          matches.push({ page: p, index: matches.length });
        }
      }
      setSearchResults(matches);
      setCurrentMatchIdx(0);
      if (matches.length > 0) {
        scrollToPage(matches[0].page);
      }
    } catch (err) {
      console.warn('Search error:', err);
    } finally {
      setIsSearching(false);
    }
  };

  const nextMatch = () => {
    if (searchResults.length === 0) return;
    const nextIdx = (currentMatchIdx + 1) % searchResults.length;
    setCurrentMatchIdx(nextIdx);
    scrollToPage(searchResults[nextIdx].page);
  };

  const prevMatch = () => {
    if (searchResults.length === 0) return;
    const prevIdx = (currentMatchIdx - 1 + searchResults.length) % searchResults.length;
    setCurrentMatchIdx(prevIdx);
    scrollToPage(searchResults[prevIdx].page);
  };

  // 9. Fullscreen Toggle
  const toggleFullscreen = () => {
    if (!viewerContainerRef.current) return;
    if (!document.fullscreenElement) {
      viewerContainerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => { });
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => { });
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // 10. Print
  const handlePrint = () => {
    const printFrame = document.createElement('iframe');
    printFrame.style.display = 'none';
    printFrame.src = url;
    document.body.appendChild(printFrame);
    printFrame.onload = () => {
      setTimeout(() => {
        try {
          printFrame.contentWindow?.print();
        } catch (e) {
          window.open(url, '_blank')?.print();
        }
      }, 500);
    };
  };

  const bookmarkCount = useMemo(() => {
    const count = (items: OutlineItem[]): number =>
      items.reduce((total, item) => total + 1 + (item.items ? count(item.items) : 0), 0);
    return count(outline);
  }, [outline]);

  // Bookmark tree toggle
  const updateOutlineSearch = (query: string) => {
    setOutlineSearch(query);
    setCollapsedSearchBranches(new Set());
  };

  const toggleExpand = (id: string) => {
    const updateKeys = searchingOutline ? setCollapsedSearchBranches : setExpandedKeys;
    updateKeys((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Filtered bookmarks
  const filteredOutline = useMemo(() => {
    if (!outlineSearch.trim()) return outline;
    const q = outlineSearch.trim().toLowerCase();

    const filterItem = (item: OutlineItem): OutlineItem | null => {
      const matchSelf = item.title.toLowerCase().includes(q);
      const filteredChildren = item.items
        ? (item.items.map(filterItem).filter(Boolean) as OutlineItem[])
        : [];
      if (matchSelf || filteredChildren.length > 0) {
        return {
          ...item,
          items: filteredChildren.length > 0 ? filteredChildren : item.items
        };
      }
      return null;
    };

    return outline.map(filterItem).filter(Boolean) as OutlineItem[];
  }, [outline, outlineSearch]);

  // Helper to parse clean document bookmark labels
  const parseBookmarkDisplay = useCallback((rawTitle: string) => {
    let clean = (rawTitle || '')
      .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
      .replace(/\s*\(Page\s*\d+\)\s*$/i, '')
      .trim();

    if (clean.toLowerCase() === 'index' || clean.toLowerCase().includes('case overview')) {
      return {
        type: 'index' as const,
        seqNumber: '',
        docName: 'INDEX',
        annexureText: ''
      };
    }

    if (clean.toLowerCase().includes('case filings & evidence pack')) {
      return {
        type: 'pack' as const,
        seqNumber: '',
        docName: 'Case Filings & Evidence Pack',
        annexureText: ''
      };
    }

    // Extract sequence number e.g. "1. Orissa_High_Court_Petition_Template [Annexure 1]"
    const seqMatch = clean.match(/^(\d+)\.\s*(.*)$/);
    let seqNumber = '';
    let rest = clean;
    if (seqMatch) {
      seqNumber = seqMatch[1];
      rest = seqMatch[2].trim();
    }

    // Extract bracket content [Annexure description]
    const bracketMatch = rest.match(/^(.*?)\s*\[(.*?)\]\s*$/);
    let docName = rest;
    let annexureText = '';
    if (bracketMatch) {
      docName = bracketMatch[1].trim();
      annexureText = bracketMatch[2].trim();
    }

    return {
      type: 'doc' as const,
      seqNumber,
      docName,
      annexureText
    };
  }, []);

  const handleBookmarkDragOver = (event: React.DragEvent, parentId: string | null) => {
    if (!canEditBookmarks || !draggedDocIds) return;
    event.stopPropagation();
    setDragOverTargetId(parentId);
    if (parentId) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    }
  };

  const handleBookmarkDrop = (event: React.DragEvent, parentId: string | null) => {
    if (!canEditBookmarks || !draggedDocIds) return;
    event.preventDefault();
    event.stopPropagation();
    setDragOverTargetId(null);
    setDraggedDocIds(null);
    if (parentId) handleSetMultipleParentDocuments(draggedDocIds, parentId);
  };

  const renderOutlineItem = (item: OutlineItem, insideDraggedBranch: boolean) => {
    const hasChildren = Boolean(item.items && item.items.length > 0);
    const isExpanded = searchingOutline ? !collapsedSearchBranches.has(item.id) : expandedKeys.has(item.id);

    const parsed = parseBookmarkDisplay(item.title);
    const matchingDoc = parsed.type === 'doc' ? getFilingItemForOutline(item) : null;
    const inDraggedBranch = insideDraggedBranch || Boolean(matchingDoc && draggedDocIds?.includes(matchingDoc.id));
    const parentId = parsed.type === 'index' ? 'INDEX' : matchingDoc?.id;
    const dropParentId = inDraggedBranch ? null : parentId ?? null;
    const isDropTarget = Boolean(dropParentId && dragOverTargetId === dropParentId);
    const isSelected = Boolean(matchingDoc && selectedDocIds.has(matchingDoc.id));

    // Can this item be dragged? Any document item
    const isDraggable = Boolean(canEditBookmarks && caseId && matchingDoc);
    const startPage = item.pageNumber;
    const endPage = isMasterPdf && startPage && matchingDoc?.start_page === startPage &&
      Number.isInteger(matchingDoc.end_page) && matchingDoc.end_page > startPage && matchingDoc.end_page <= numPages
      ? matchingDoc.end_page : startPage;
    const isCurrentPage = startPage !== null && endPage !== null && currentPage >= startPage && currentPage <= endPage;

    // Styling properties for this bookmark
    const docStyles = getDocStyles(matchingDoc?.id, matchingDoc);
    const isDocBold = matchingDoc ? Boolean(docStyles.bold) : item.bold;
    const isDocItalic = matchingDoc ? Boolean(docStyles.italic) : item.italic;
    const isDocUnderline = Boolean(docStyles.underline);

    return (
      <li key={item.id} className="min-w-0">
        <div
          draggable={isDraggable}
          onDragStart={(e) => {
            if (isDraggable && matchingDoc) {
              const isItemInSelection = selectedDocIds.has(matchingDoc.id);
              const draggingItemIds =
                isItemInSelection && selectedDocIds.size > 1
                  ? Array.from(selectedDocIds)
                  : [matchingDoc.id];

              e.dataTransfer.setData('text/plain', JSON.stringify(draggingItemIds));
              e.dataTransfer.effectAllowed = 'move';
              setDraggedDocIds(draggingItemIds);
            }
          }}
          onDragEnd={() => {
            setDraggedDocIds(null);
            setDragOverTargetId(null);
          }}
          onDragOver={(event) => handleBookmarkDragOver(event, dropParentId)}
          onDrop={(event) => handleBookmarkDrop(event, dropParentId)}
          onContextMenu={(e) => handleBookmarkContextMenu(e, item, matchingDoc, parsed)}
          onClick={(e) => {
            // Cmd / Ctrl click toggles multi-selection
            if (canEditBookmarks && matchingDoc && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              e.stopPropagation();
              toggleSelectDoc(matchingDoc.id);
              return;
            }

            if (item.pageNumber) {
              scrollToPage(item.pageNumber);
            } else if (hasChildren) {
              toggleExpand(item.id);
            }
          }}
          className={`group/row flex min-h-6 items-start gap-1 px-1 py-0.5 text-[13px] text-slate-900 cursor-pointer ${
            isDropTarget ? 'bg-blue-100 outline-1 -outline-offset-1 outline-blue-600'
              : isSelected ? 'bg-blue-100'
              : isCurrentPage ? 'bg-sky-100 outline-1 -outline-offset-1 outline-sky-300'
              : 'hover:bg-slate-100'
          }`}
        >
          {hasChildren ? (
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${parsed.docName}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(item.id);
              }}
              className="flex size-5 shrink-0 items-center justify-center text-slate-700 hover:text-blue-700"
            >
              <span aria-hidden="true" className="flex size-3 items-center justify-center rounded-xs border border-slate-400 bg-white font-mono leading-none">
                {isExpanded ? '−' : '+'}
              </span>
            </button>
          ) : <span aria-hidden="true" className="w-5 shrink-0" />}

          <span className="relative flex h-5 w-4 shrink-0 items-center justify-center">
            <FileText aria-hidden="true" className="size-3.5 text-sky-700" />
            {canEditBookmarks && matchingDoc && (
              <button
                type="button"
                aria-label={`Select ${parsed.docName}`}
                aria-pressed={isSelected}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSelectDoc(matchingDoc.id);
                }}
                className={`absolute inset-x-0 top-0.5 flex size-4 items-center justify-center rounded-xs border focus-visible:opacity-100 ${
                  isSelected ? 'border-blue-700 bg-blue-700 text-white'
                    : `border-slate-400 bg-white ${selectedDocIds.size ? '' : 'opacity-0 group-hover/row:opacity-100'}`
                }`}
              >
                {isSelected && <Check className="size-3" />}
              </button>
            )}
          </span>

          <button
            type="button"
            aria-current={isCurrentPage ? 'location' : undefined}
            className="flex flex-1 min-w-0 items-baseline gap-2 text-left leading-5"
          >
            <span className={`flex-1 min-w-0 [overflow-wrap:anywhere] ${
              isDocBold ? 'font-bold' : 'font-normal'
            } ${isDocItalic ? 'italic' : ''} ${isDocUnderline ? 'underline underline-offset-2' : ''}`}>
              {parsed.seqNumber && `${parsed.seqNumber}. `}{parsed.docName}
              {parsed.annexureText && <span className="text-slate-600"> [{parsed.annexureText}]</span>}
            </span>
            {startPage !== null && (
              <span className="shrink-0 text-[11px] tabular-nums text-slate-600">
                <span className="sr-only">{endPage === startPage ? 'Page ' : 'Pages '}</span>
                ({startPage}{endPage !== startPage && `–${endPage}`})
              </span>
            )}
          </button>
        </div>
        {hasChildren && isExpanded && (
          <ul className="ml-3.5 border-l border-dotted border-slate-300">
            {item.items?.map(child => renderOutlineItem(child, inDraggedBranch))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div
      ref={viewerContainerRef}
      className={`flex flex-col w-full bg-slate-100 select-none overflow-hidden ${isFullscreen ? 'fixed inset-0 z-50 rounded-none h-screen' : 'relative rounded-2xl h-full min-h-0'
        }`}
      style={{ fontFamily: "var(--font-google), 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif" }}
    >
      {/* ========================================================================= */}
      {/* 1. TOP TOOLBAR (Google Native PDF Style, Clean Light Theme, UI Matching)   */}
      {/* ========================================================================= */}
      <header className="h-13 bg-white border-b border-slate-200/90 px-3 flex items-center justify-between gap-2 shrink-0 z-20 shadow-xs sticky top-0">
        {/* Left Section: Sidebar Toggle & Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => {
              capturePageAnchor();
              setSidebarOpen((prev) => !prev);
            }}
            className={`p-1.5 rounded-lg border transition-colors ${sidebarOpen
              ? 'bg-slate-100 border-slate-300 text-slate-800'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-800'
              }`}
            title={sidebarOpen ? 'Hide Sidebar' : 'Show Sidebar'}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>

          <div className="flex items-center gap-2 truncate">
            <span
              className="text-xs font-semibold text-slate-800 truncate max-w-[180px] sm:max-w-[280px]"
              title={title}
            >
              {title}
            </span>
            {numPages > 0 && (
              <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200 shrink-0">
                {numPages} pages
              </span>
            )}
          </div>
        </div>

        {/* Center Section: Page Navigation & Zoom Controls */}
        <div className="flex items-center gap-1 sm:gap-2">
          {/* Page Jumping */}
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-lg p-0.5 shadow-xs">
            <button
              onClick={() => scrollToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
              title="Previous Page (Left Arrow)"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <form onSubmit={handlePageInputSubmit} className="flex items-center px-1">
              <input
                type="text"
                value={pageInputVal}
                onChange={(e) => setPageInputVal(e.target.value)}
                onBlur={() => setPageInputVal(String(currentPageRef.current))}
                className="w-9 text-center text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded py-0.5 focus:outline-none focus:ring-1 focus:ring-slate-400"
              />
              <span className="text-xs text-slate-500 font-medium ml-1.5">
                / {numPages || 1}
              </span>
            </form>

            <button
              onClick={() => scrollToPage(currentPage + 1)}
              disabled={currentPage >= numPages}
              className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
              title="Next Page (Right Arrow)"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-4 w-px bg-slate-200 hidden sm:block" />

          {/* Zoom Controls */}
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-lg p-0.5 shadow-xs">
            <button
              onClick={() => {
                capturePageAnchor();
                setZoomMode('custom');
                setScale((prev) => Math.max(0.4, Number((prev - 0.15).toFixed(2))));
              }}
              className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-white transition-colors"
              title="Zoom Out (Ctrl -)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            {/* Zoom presets dropdown */}
            <select
              value={zoomMode === 'custom' ? `${Math.round(scale * 100)}%` : zoomMode}
              onChange={(e) => {
                capturePageAnchor();
                const val = e.target.value;
                if (val === 'fit-width') {
                  setZoomMode('fit-width');
                  calculateFitScale('fit-width');
                } else if (val === 'fit-page') {
                  setZoomMode('fit-page');
                  calculateFitScale('fit-page');
                } else {
                  setZoomMode('custom');
                  setScale(parseInt(val, 10) / 100);
                }
              }}
              className="text-[11px] font-semibold text-slate-700 bg-transparent border-none py-0.5 px-1.5 focus:outline-none cursor-pointer"
            >
              <option value="fit-width">Fit Width</option>
              <option value="fit-page">Fit Page</option>
              <option value="50%">50%</option>
              <option value="75%">75%</option>
              <option value="100%">100%</option>
              <option value="125%">125%</option>
              <option value="150%">150%</option>
              <option value="200%">200%</option>
            </select>

            <button
              onClick={() => {
                capturePageAnchor();
                setZoomMode('custom');
                setScale((prev) => Math.min(3.0, Number((prev + 0.15).toFixed(2))));
              }}
              className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-white transition-colors"
              title="Zoom In (Ctrl +)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Quick Fit Width Button */}
          <button
            onClick={() => {
              capturePageAnchor();
              setZoomMode('fit-width');
              calculateFitScale('fit-width');
            }}
            className={`p-1.5 rounded-lg border transition-colors hidden md:flex items-center gap-1 text-[11px] font-medium ${zoomMode === 'fit-width'
              ? 'bg-slate-100 border-slate-300 text-slate-900 font-semibold'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            title="Fit to Width"
          >
            <ArrowLeftRight className="w-3 h-3" />
            <span>Fit</span>
          </button>
        </div>

        {/* Right Section: Tool Mode, Rotate, Search, Print, Download, Fullscreen */}
        <div className="flex items-center gap-1 sm:gap-1.5">
          {/* Hand Tool vs Text Selection */}
          <button
            onClick={() => setIsHandTool((prev) => !prev)}
            className={`p-1.5 rounded-lg border transition-colors ${isHandTool
              ? 'bg-slate-100 border-slate-300 text-slate-900'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            title={isHandTool ? 'Switch to Text Selection Tool' : 'Switch to Hand (Pan) Tool'}
          >
            {isHandTool ? (
              <Hand className="w-3.5 h-3.5" />
            ) : (
              <MousePointer className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Rotate Clockwise */}
          <button
            onClick={() => setRotation((prev) => (prev + 90) % 360)}
            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
            title="Rotate Clockwise 90°"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          {/* Search Toggle */}
          <button
            onClick={() => {
              setSearchOpen((prev) => !prev);
              if (!searchOpen) {
                setTimeout(() => searchInputRef.current?.focus(), 50);
              }
            }}
            className={`p-1.5 rounded-lg border transition-colors ${searchOpen
              ? 'bg-slate-100 border-slate-300 text-slate-900'
              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            title="Search in Document (Ctrl + F)"
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          {/* Print */}
          <button
            onClick={handlePrint}
            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors hidden sm:block"
            title="Print Document"
          >
            <Printer className="w-3.5 h-3.5" />
          </button>



          {/* Download */}
          <button
            onClick={onDownload || (() => window.open(url, '_blank'))}
            className="p-1.5 rounded-lg bg-[#0e2340] advocate:bg-advocate-brand text-white hover:opacity-90 shadow-xs transition-opacity flex items-center gap-1 text-[11px] font-semibold px-2.5"
            title="Download PDF"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Download</span>
          </button>

          {/* Fullscreen */}
          <button
            onClick={toggleFullscreen}
            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* ========================================================================= */}
      {/* 2. FLOATING SEARCH BAR (If Active)                                        */}
      {/* ========================================================================= */}
      {searchOpen && (
        <div className="absolute top-15 right-6 z-30 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-xl p-2 flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <Search className="w-3.5 h-3.5 text-slate-400 ml-1" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Find in document..."
            value={searchQuery}
            onChange={(e) => handleSearch(e.target.value)}
            className="text-xs text-slate-800 bg-transparent border-none focus:outline-none w-44"
          />

          {isSearching ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
          ) : searchResults.length > 0 ? (
            <span className="text-[11px] text-slate-500 font-mono">
              {currentMatchIdx + 1} of {searchResults.length}
            </span>
          ) : searchQuery ? (
            <span className="text-[11px] text-amber-600 font-medium">No matches</span>
          ) : null}

          <div className="flex items-center gap-0.5 border-l border-slate-200 pl-1.5">
            <button
              onClick={prevMatch}
              disabled={searchResults.length === 0}
              className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30"
              title="Previous Match"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={nextMatch}
              disabled={searchResults.length === 0}
              className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30"
              title="Next Match"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setSearchOpen(false)}
              className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 ml-1"
              title="Close Search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. MAIN WORKSPACE: RESIZABLE SIDEBAR + DOCUMENT VIEW                       */}
      {/* ========================================================================= */}
      <div className="flex-1 min-h-0 flex w-full relative overflow-hidden bg-slate-200/70">
        {/* Floating Quick-Open Button when Sidebar is Minimized/Closed */}
        {!sidebarOpen && (
          <div className="absolute left-3 top-3 z-30">
            <button
              onClick={() => {
                capturePageAnchor();
                setSidebarOpen(true);
                setTimeout(() => {
                  scrollThumbnailIntoView(currentPageRef.current, { behavior: 'smooth', block: 'center' });
                }, 320);
              }}
              className="bg-white/95 hover:bg-white text-slate-700 hover:text-indigo-600 border border-slate-200/90 shadow-md hover:shadow-lg rounded-xl px-2.5 py-1.5 flex items-center gap-1.5 text-xs font-semibold backdrop-blur-sm transition-all group active:scale-95"
              title="Expand Sidebar"
            >
              <PanelLeftOpen className="w-4 h-4 text-slate-500 group-hover:text-indigo-600 group-hover:scale-110 transition-all" />
              <span className="text-[11px] font-medium text-slate-600 group-hover:text-slate-900">
                {activeTab === 'thumbnails' ? `Pages (${numPages})` : 'Bookmarks'}
              </span>
            </button>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* A. FLUID RESIZABLE SIDEBAR (BOOKMARKS & THUMBNAILS)           */}
        {/* ------------------------------------------------------------- */}
        <aside
          style={{
            width: sidebarOpen ? `${sidebarWidth}px` : '0px',
            opacity: sidebarOpen ? 1 : 0,
            pointerEvents: sidebarOpen ? 'auto' : 'none',
          }}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'width') {
              restorePageAnchor();
              if (activeTab === 'thumbnails' && sidebarOpen) {
                scrollThumbnailIntoView(currentPageRef.current, { behavior: 'smooth', block: 'center' });
              }
            }
          }}
          className={`h-full bg-white border-r border-slate-200 flex flex-col shrink-0 z-10 select-none overflow-hidden shadow-xs sticky left-0 top-0 will-change-[width,opacity] ${
            isResizing
              ? 'transition-none border-r-indigo-400'
              : 'transition-[width,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]'
          } ${!sidebarOpen ? 'border-r-0' : ''}`}
        >
          {/* Inner fixed-width drawer prevents content squishing during glide */}
          <div
            style={{ width: `${sidebarWidth}px` }}
            className="h-full flex flex-col min-w-0 shrink-0"
          >
            {/* Sidebar Tab Header (Google Material 3 Segmented Control) */}
            <div className="px-3 pt-3 pb-2 border-b border-slate-200/80 bg-slate-50/70 flex items-center justify-between gap-1.5 shrink-0">
              <div className="flex items-center gap-1 bg-zinc-200/70 p-1 rounded-lg flex-1 border border-zinc-200">
                <button
                  onClick={() => setActiveTab('outline')}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1 px-2.5 rounded text-xs font-semibold transition-all ${
                    activeTab === 'outline'
                      ? 'bg-white text-black shadow-xs'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5 text-black" />
                  <span>Bookmarks</span>
                  {outline.length > 0 && (
                    <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                      activeTab === 'outline' ? 'bg-zinc-200 text-black' : 'bg-zinc-100 text-zinc-600'
                    }`}>
                      {bookmarkCount}
                    </span>
                  )}
                </button>

                <button
                  onClick={() => {
                    setActiveTab('thumbnails');
                    setTimeout(() => {
                      scrollThumbnailIntoView(currentPageRef.current, { behavior: 'smooth', block: 'center' });
                    }, 50);
                  }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-1 px-2.5 rounded text-xs font-semibold transition-all ${
                    activeTab === 'thumbnails'
                      ? 'bg-white text-black shadow-xs'
                      : 'text-zinc-600 hover:text-black'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 text-black" />
                  <span>Pages</span>
                  <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                    activeTab === 'thumbnails' ? 'bg-zinc-200 text-black' : 'bg-zinc-100 text-zinc-600'
                  }`}>
                    {numPages}
                  </span>
                </button>
              </div>

              {/* Quick Actions: Expand/Minimize Grid Toggle & Sidebar Minimize */}
              <div className="flex items-center gap-1 shrink-0">
                {activeTab === 'thumbnails' && (
                  <button
                    onClick={toggleExpandGrid}
                    className={`p-1.5 rounded-lg border transition-all flex items-center gap-1 text-[11px] font-medium ${
                      isExpandedGrid
                        ? 'bg-zinc-100 border-zinc-300 text-black hover:bg-zinc-200'
                        : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-100 hover:text-black'
                    }`}
                    title={isExpandedGrid ? 'Minimize Grid to Compact View (3 Columns)' : 'Expand to Multi-Page Grid View (5+ Columns)'}
                  >
                    {isExpandedGrid ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-semibold hidden sm:inline">Compact</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-semibold hidden sm:inline">Expand</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  onClick={() => {
                    capturePageAnchor();
                    setSidebarOpen(false);
                  }}
                  className="p-1.5 rounded-lg border border-transparent hover:border-zinc-200 text-zinc-400 hover:text-black hover:bg-white transition-all"
                  title="Minimize Sidebar (Collapse)"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Tab 1: Bookmarks / Outline Tree */}
            {activeTab === 'outline' && (
              <div className="flex-1 min-h-0 flex flex-col bg-white overflow-hidden">
                {/* Bookmarks Search / Filter Bar */}
                <div className="px-3 py-2 border-b border-zinc-200 bg-white shrink-0 space-y-2">
                  <div className="relative flex items-center">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="Search bookmarks..."
                      value={outlineSearch}
                      onChange={(e) => updateOutlineSearch(e.target.value)}
                      className="w-full text-xs pl-8 pr-7 py-1.5 bg-white border border-zinc-300 rounded-lg text-black placeholder:text-zinc-400 focus:outline-none focus:border-black focus:ring-1 focus:ring-black transition-all font-medium"
                    />
                    {outlineSearch && (
                      <button
                        aria-label="Clear bookmark search"
                        onClick={() => updateOutlineSearch('')}
                        className="absolute right-2 text-zinc-400 hover:text-black"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Real-time PDF recompilation banner */}
                  {isUpdatingBookmarks && (
                    <div className="px-3 py-1.5 bg-black text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0 animate-in fade-in rounded-lg shadow-xs">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                      <span>Updating Master PDF bookmarks...</span>
                    </div>
                  )}
                </div>

                {/* Multi-Select Floating Bulk Action Bar */}
                {canEditBookmarks && selectedDocIds.size > 0 && (
                  <div className="mx-2 my-1.5 p-2 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/90 rounded-xl shadow-xs animate-in fade-in slide-in-from-top-1 duration-150 flex flex-col gap-1.5 shrink-0">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold">
                          {selectedDocIds.size}
                        </span>
                        <span className="text-xs font-bold text-slate-800">
                          {selectedDocIds.size === 1 ? '1 file selected' : `${selectedDocIds.size} files selected`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={clearSelectedDocs}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-white/80 px-1.5 py-0.5 rounded transition-colors"
                      >
                        Deselect
                      </button>
                    </div>

                    {/* Actions: Nest Under, Top-Level, Styles */}
                    <div className="flex items-center gap-1 pt-1 border-t border-blue-100 flex-wrap">
                      {/* Nest Under Button */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setIsBulkNestOpen((prev) => !prev)}
                          className="px-2 py-1 bg-blue-600 advocate:advocate-action hover:bg-blue-700 text-white text-[11px] font-semibold rounded-lg shadow-2xs flex items-center gap-1 transition-colors"
                          title="Add all selected files under one document"
                        >
                          <FolderInput className="w-3.5 h-3.5" />
                          <span>Nest Under...</span>
                          <ChevronDown className="w-3 h-3 ml-0.5" />
                        </button>

                        {/* Dropdown list of target documents */}
                        {isBulkNestOpen && (
                          <div
                            className="absolute left-0 top-full mt-1 w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 animate-in fade-in zoom-in-95 max-h-60 overflow-y-auto custom-scrollbar"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                              Choose Parent Document:
                            </div>

                            {/* Option: INDEX */}
                            <button
                              type="button"
                              onClick={() => handleSetMultipleParentDocuments(Array.from(selectedDocIds), 'INDEX')}
                              className="w-full text-left px-2.5 py-1.5 text-xs text-slate-700 hover:bg-blue-50 flex items-center gap-2 transition-colors font-medium"
                            >
                              <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span>INDEX (Case Overview)</span>
                            </button>

                            {/* Other document targets */}
                            {filingItems
                              .filter((fi) => !selectedDocIds.has(fi.id))
                              .map((fi, idx) => (
                                <button
                                  key={fi.id}
                                  type="button"
                                  onClick={() => handleSetMultipleParentDocuments(Array.from(selectedDocIds), fi.id)}
                                  className="w-full text-left px-2.5 py-1.5 text-xs text-slate-700 hover:bg-blue-50 flex items-center gap-2 transition-colors"
                                >
                                  <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                  <span className="truncate">
                                    {idx + 1}. {fi.title} {fi.annexure ? `[${fi.annexure}]` : ''}
                                  </span>
                                </button>
                              ))}
                          </div>
                        )}
                      </div>

                      {/* Make Top-Level */}
                      <button
                        type="button"
                        onClick={() => handleSetMultipleParentDocuments(Array.from(selectedDocIds), 'NONE')}
                        className="px-2 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-semibold rounded-lg shadow-2xs transition-colors"
                        title="Make all selected files Top-Level (no parent)"
                      >
                        Top-Level
                      </button>

                      {/* Bulk Bold */}
                      <button
                        type="button"
                        onClick={() => handleBulkToggleStyle(Array.from(selectedDocIds), 'bold')}
                        className="p-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg shadow-2xs transition-colors font-bold text-xs w-6 h-6 flex items-center justify-center"
                        title="Bold selected bookmarks"
                      >
                        <Bold className="w-3 h-3" />
                      </button>

                      {/* Bulk Italic */}
                      <button
                        type="button"
                        onClick={() => handleBulkToggleStyle(Array.from(selectedDocIds), 'italic')}
                        className="p-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg shadow-2xs transition-colors italic text-xs w-6 h-6 flex items-center justify-center"
                        title="Italicize selected bookmarks"
                      >
                        <Italic className="w-3 h-3" />
                      </button>

                      {/* Bulk Underline */}
                      <button
                        type="button"
                        onClick={() => handleBulkToggleStyle(Array.from(selectedDocIds), 'underline')}
                        className="p-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg shadow-2xs transition-colors underline text-xs w-6 h-6 flex items-center justify-center"
                        title="Underline selected bookmarks"
                      >
                        <Underline className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}

                <div
                  className={`flex-1 min-h-0 overflow-y-auto px-1.5 py-2 custom-scrollbar ${dragOverTargetId === 'NONE' ? 'ring-1 ring-inset ring-blue-400' : ''}`}
                  onDragOver={(event) => handleBookmarkDragOver(event, 'NONE')}
                  onDrop={(event) => handleBookmarkDrop(event, 'NONE')}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDragOverTargetId(null);
                    }
                  }}
                >
                  {filteredOutline.length > 0 ? (
                    <ul aria-label="Document bookmarks">{filteredOutline.map(item => renderOutlineItem(item, false))}</ul>
                  ) : (
                    <div className="text-center py-10 px-4">
                      <Bookmark className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      <p className="text-xs font-semibold text-slate-700">
                        {searchingOutline ? 'No matching bookmarks' : 'No bookmarks found'}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {searchingOutline ? 'Try a different bookmark title.' : 'Use page thumbnails to browse this PDF.'}
                      </p>
                      <button
                        onClick={() => setActiveTab('thumbnails')}
                        className="mt-3 text-xs font-semibold text-black underline hover:text-zinc-700"
                      >
                        Switch to Page Thumbnails →
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: Page Thumbnails (Independently scrollable multi-column grid!) */}
            {activeTab === 'thumbnails' && (
              <div
                ref={thumbnailContainerRef}
                className="flex-1 min-h-0 overflow-y-auto p-2.5 custom-scrollbar bg-slate-100/60"
              >
                <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2 items-start transition-all">
                  {Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => (
                    <ThumbnailItem
                      key={`${reloadNonce}-${pageNum}`}
                      pdfDoc={pdfDoc}
                      pageNum={pageNum}
                      rotation={rotation}
                      isCurrent={currentPage === pageNum}
                      onClick={() => scrollToPage(pageNum)}
                      containerRef={thumbnailContainerRef}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* ------------------------------------------------------------- */}
        {/* B. DRAGGABLE SPLITTER HANDLE WITH QUICK ACTIONS               */}
        {/* ------------------------------------------------------------- */}
        {sidebarOpen && (
          <div
            onMouseDown={startResizing}
            onDoubleClick={toggleExpandGrid}
            className={`group relative z-20 shrink-0 h-full flex items-center justify-center cursor-col-resize select-none transition-colors ${
              isResizing ? 'w-2 bg-indigo-500/20' : 'w-2 hover:w-2.5 hover:bg-indigo-50/70 active:bg-indigo-500/30'
            }`}
            title="Drag to resize | Double-click to toggle Expand/Compact"
          >
            {/* Splitter pill with grip dots */}
            <div
              className={`w-1 rounded-full transition-all flex flex-col items-center justify-center gap-1 ${
                isResizing
                  ? 'h-20 bg-indigo-500 shadow-sm'
                  : 'h-12 bg-slate-300 group-hover:h-20 group-hover:bg-indigo-400'
              }`}
            >
              <div className="w-0.5 h-0.5 rounded-full bg-white opacity-80" />
              <div className="w-0.5 h-0.5 rounded-full bg-white opacity-80" />
              <div className="w-0.5 h-0.5 rounded-full bg-white opacity-80" />
            </div>

            {/* Quick minimize chevron on hover */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                capturePageAnchor();
                setSidebarOpen(false);
              }}
              className="absolute left-1/2 -translate-x-1/2 top-4 opacity-0 group-hover:opacity-100 transition-all bg-white hover:bg-slate-50 border border-slate-300 text-slate-500 hover:text-slate-800 rounded-full p-1 shadow-md hover:scale-105 active:scale-95"
              title="Minimize sidebar"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* ------------------------------------------------------------- */}
        {/* C. MAIN SCROLL CONTAINER WITH PDF PAGES                       */}
        {/* ------------------------------------------------------------- */}
        <div
          ref={scrollContainerRef}
          onMouseDown={handleMouseDownPan}
          onMouseMove={handleMouseMovePan}
          onMouseUp={handleMouseUpPan}
          className={`flex-1 min-h-0 min-w-0 h-full overflow-y-auto overflow-x-auto p-4 sm:p-6 flex flex-col items-center gap-6 relative ${isHandTool ? 'cursor-grab' : 'cursor-default'
            }`}
        >
          {/* Cold initial load */}
          {isLoading && !pdfDoc && (
            <div className="flex flex-col items-center justify-center my-auto py-20 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-black mb-3" />
              <p className="text-xs font-semibold text-black">Rendering document...</p>
            </div>
          )}

          {/* Refreshing overlay: little blur so contents stay visible */}
          {isLoading && pdfDoc && (
            <div className="absolute inset-0 z-30 flex items-start justify-center pt-6 bg-white/20 backdrop-blur-[2px] pointer-events-none transition-all">
              <div className="px-4 py-2 bg-white/95 backdrop-blur-sm border border-zinc-200 rounded-full shadow-lg flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-black" />
                <span className="text-xs font-semibold text-black">Updating document...</span>
              </div>
            </div>
          )}

          {loadError && (
            <div className="max-w-md w-full bg-white p-6 rounded-2xl shadow-lg border border-red-200 text-center my-auto">
              <div className="w-12 h-12 bg-red-50 text-red-600 rounded-xl flex items-center justify-center mx-auto mb-3">
                <X className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-slate-900">Document Display Error</h3>
              <p className="text-xs text-slate-600 mt-1.5">{loadError}</p>
              <div className="mt-4 flex gap-2">
                <button
                  onClick={() => window.location.reload()}
                  className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
                >
                  Reload Page
                </button>
                <button
                  onClick={() => window.open(url, '_blank')}
                  className="flex-1 py-2 rounded-lg bg-black text-white text-xs font-semibold hover:bg-zinc-800"
                >
                  Open Direct URL
                </button>
              </div>
            </div>
          )}

          {!loadError &&
            pdfDoc &&
            Array.from({ length: numPages }, (_, i) => i + 1).map((pageNum) => {
              const pageKey = `${reloadNonce}-${pageNum}`;
              const page = <PDFPageCanvas
                key={pageKey}
                ref={(el) => {
                  if (el) pageRefs.current.set(pageNum, el);
                  else pageRefs.current.delete(pageNum);
                }}
                pdfDoc={pdfDoc}
                pageNum={pageNum}
                scale={scale}
                rotation={rotation}
                scrollContainer={scrollContainerRef.current}
              />;
              return showPageLabels ? (
                <div key={pageKey} className="flex shrink-0 flex-col items-start">
                  <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                    Page {pageNum} of {numPages}
                  </span>
                  {page}
                </div>
              ) : page;
            })}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. FLOATING RIGHT-CLICK CONTEXT MENU (Bookmark Text Styling & Nesting)     */}
      {/* ========================================================================= */}
      {canEditBookmarks && contextMenu && contextMenu.isOpen && (
        <>
          {/* Transparent Backdrop: smoothly dismiss on click or right-click anywhere */}
          <div
            className="fixed inset-0 z-[99998] cursor-default bg-black/0"
            onClick={() => setContextMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu(null);
            }}
          />

          <div
            style={{
              position: 'fixed',
              top: `${contextMenu.y}px`,
              left: `${contextMenu.x}px`,
              zIndex: 99999,
            }}
            className="w-64 bg-white/98 backdrop-blur-md rounded-2xl shadow-2xl border border-slate-200/90 py-2 px-1.5 animate-in fade-in zoom-in-95 duration-150 select-none text-slate-800"
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu(null);
            }}
          >
            {/* Context Menu Header */}
            {contextMenu.isMultiSelect ? (
              <div className="px-2.5 py-1 text-[11px] font-bold text-blue-700 uppercase tracking-wider flex items-center justify-between border-b border-slate-100 mb-1.5">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-blue-600" />
                  <span>{contextMenu.selectedCount} Files Selected</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearSelectedDocs();
                    setContextMenu(null);
                  }}
                  className="text-[10px] lowercase font-semibold text-slate-400 hover:text-slate-700 hover:bg-slate-100 px-1.5 py-0.5 rounded transition-colors"
                >
                  clear
                </button>
              </div>
            ) : (
              <div className="px-2.5 py-1 text-[11px] font-bold text-slate-600 uppercase tracking-wider truncate border-b border-slate-100 mb-1.5 flex items-center justify-between">
                <span className="truncate" title={contextMenu.title}>{contextMenu.title}</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-normal lowercase shrink-0">options</span>
              </div>
            )}

            {/* Style Options */}
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => handleToggleStyle(contextMenu.docId, 'bold')}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg transition-colors ${
                  contextMenu.isBold
                    ? 'bg-blue-50 text-blue-700 font-bold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2 font-bold">
                  <Bold className="w-3.5 h-3.5 text-slate-700" />
                  <span>Bold {contextMenu.isMultiSelect ? '(All Selected)' : ''}</span>
                </span>
                {contextMenu.isBold && <Check className="w-3.5 h-3.5 text-blue-600" />}
              </button>

              <button
                type="button"
                onClick={() => handleToggleStyle(contextMenu.docId, 'italic')}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg transition-colors ${
                  contextMenu.isItalic
                    ? 'bg-blue-50 text-blue-700 italic font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2 italic">
                  <Italic className="w-3.5 h-3.5 text-slate-700" />
                  <span>Italic {contextMenu.isMultiSelect ? '(All Selected)' : ''}</span>
                </span>
                {contextMenu.isItalic && <Check className="w-3.5 h-3.5 text-blue-600" />}
              </button>

              <button
                type="button"
                onClick={() => handleToggleStyle(contextMenu.docId, 'underline')}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-lg transition-colors ${
                  contextMenu.isUnderline
                    ? 'bg-blue-50 text-blue-700 underline font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2 underline">
                  <Underline className="w-3.5 h-3.5 text-slate-700" />
                  <span>Underline {contextMenu.isMultiSelect ? '(All Selected)' : ''}</span>
                </span>
                {contextMenu.isUnderline && <Check className="w-3.5 h-3.5 text-blue-600" />}
              </button>
            </div>

            <div className="my-1 border-t border-slate-100" />

            {/* Nesting & Structural Actions */}
            {contextMenu.isMultiSelect ? (
              <div className="space-y-0.5">
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Nest Selected Files Under:
                </div>
                <button
                  type="button"
                  onClick={() => {
                    handleSetMultipleParentDocuments(Array.from(selectedDocIds), 'INDEX');
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-blue-50 rounded-lg transition-colors font-medium text-left"
                >
                  <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>INDEX (Case Overview)</span>
                </button>

                {filingItems
                  .filter((fi) => !selectedDocIds.has(fi.id))
                  .slice(0, 4)
                  .map((fi, idx) => (
                    <button
                      key={fi.id}
                      type="button"
                      onClick={() => {
                        handleSetMultipleParentDocuments(Array.from(selectedDocIds), fi.id);
                        setContextMenu(null);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-blue-50 rounded-lg transition-colors text-left"
                    >
                      <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="truncate">{idx + 1}. {fi.title}</span>
                    </button>
                  ))}

                <button
                  type="button"
                  onClick={() => {
                    handleSetMultipleParentDocuments(Array.from(selectedDocIds), 'NONE');
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 rounded-lg transition-colors text-left"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Make All Top-Level (No Parent)</span>
                </button>
              </div>
            ) : (
              <div className="space-y-0.5">
                {contextMenu.isSubBookmark ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleSetParentDocument(contextMenu.docId, 'NONE');
                      setContextMenu(null);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                    <span>Make Top-Level Document</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleSetParentDocument(contextMenu.docId, 'INDEX');
                      setContextMenu(null);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5 text-blue-500" />
                    <span>Nest under INDEX</span>
                  </button>
                )}

                {/* Quick Toggle Select for multi-nest */}
                <button
                  type="button"
                  onClick={() => {
                    toggleSelectDoc(contextMenu.docId);
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-blue-600 hover:bg-blue-50 rounded-lg transition-colors font-medium text-left"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>{selectedDocIds.has(contextMenu.docId) ? 'Deselect File' : 'Select File for Multi-Nest'}</span>
                </button>
              </div>
            )}

            {(contextMenu.isBold || contextMenu.isItalic || contextMenu.isUnderline) && (
              <>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => handleClearFormatting(contextMenu.docId)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <X className="w-3.5 h-3.5 text-red-500" />
                  <span>Clear Formatting</span>
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// =========================================================================
// SUB-COMPONENT: PDF PAGE CANVAS (Lazy Viewport Render + High DPI)
// =========================================================================
interface PDFPageCanvasProps {
  pdfDoc: any;
  pageNum: number;
  scale: number;
  rotation: number;
  scrollContainer: HTMLDivElement | null;
}

const PDFPageCanvas = React.forwardRef<HTMLDivElement, PDFPageCanvasProps>(
  ({ pdfDoc, pageNum, scale, rotation, scrollContainer }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const textLayerRef = useRef<HTMLDivElement>(null);
    const [isVisible, setIsVisible] = useState(false);
    const [isRendered, setIsRendered] = useState(false);
    const [pageDims, setPageDims] = useState<{ width: number; height: number }>({
      width: 595,
      height: 842
    });
    const renderTaskRef = useRef<any>(null);

    // Initial page dimension measurement
    useEffect(() => {
      let isMounted = true;
      if (!pdfDoc || pdfDoc.destroyed || !pdfDoc._transport || !pdfDoc._transport?.messageHandler) return;
      try {
        pdfDoc
          .getPage(pageNum)
          .then((page: any) => {
            if (!isMounted) return;
            const vp = a4PageLayout(page, 1, rotation);
            setPageDims({ width: vp.width, height: vp.height });
          })
          .catch(() => { });
      } catch (e) {
        // synchronously caught if worker transport was destroyed
      }
      return () => {
        isMounted = false;
      };
    }, [pdfDoc, pageNum, rotation]);

    // Viewport Intersection Observer for lazy rendering (critical for large 100+ page docs!)
    useEffect(() => {
      const el = canvasRef.current?.parentElement;
      if (!el || !scrollContainer) return;

      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (entry && entry.isIntersecting) {
            setIsVisible(true);
          }
        },
        {
          root: scrollContainer,
          rootMargin: '700px 0px 700px 0px',
          threshold: 0.01
        }
      );

      observer.observe(el);
      return () => observer.disconnect();
    }, [scrollContainer]);

    // Render Canvas & Text Layer when visible
    useEffect(() => {
      if (!isVisible || !pdfDoc || pdfDoc.destroyed || !pdfDoc._transport || !pdfDoc._transport?.messageHandler) return;
      let isMounted = true;

      const renderPage = async () => {
        try {
          if (!pdfDoc || pdfDoc.destroyed || !pdfDoc._transport || !pdfDoc._transport?.messageHandler) return;
          if (renderTaskRef.current) {
            try {
              renderTaskRef.current.cancel();
            } catch (e) { }
          }

          let page: any = null;
          try {
            page = await pdfDoc.getPage(pageNum);
          } catch (e) {
            return;
          }
          if (!isMounted || !page || page.destroyed || !page._transport?.messageHandler) return;

          const canvas = canvasRef.current;
          if (!canvas) return;

          const paper = a4PageLayout(page, scale, rotation);
          const viewport = paper.viewport;
          const outputScale = window.devicePixelRatio || 1;

          canvas.width = Math.floor(paper.width * outputScale);
          canvas.height = Math.floor(paper.height * outputScale);
          canvas.style.width = `${Math.floor(paper.width)}px`;
          canvas.style.height = `${Math.floor(paper.height)}px`;
          canvas.style.backgroundColor = '#ffffff';

          // Sync exact dimensions
          setPageDims({ width: paper.width / scale, height: paper.height / scale });

          // Standard 2D context with pure white canvas fill to eliminate any black background/borders
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.restore();

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.scale(outputScale, outputScale);

          const renderContext = {
            canvasContext: ctx,
            viewport,
            transform: [1, 0, 0, 1, paper.x, paper.y],
            background: 'rgb(255, 255, 255)'
          };

          const task = page.render(renderContext);
          renderTaskRef.current = task;
          await task.promise.catch((err: any) => {
            if (err?.name !== 'RenderingCancelledException') {
              // ignore
            }
          });

          if (isMounted) {
            setIsRendered(true);

            // Render Text Selection Layer
            const textDiv = textLayerRef.current;
            if (textDiv) {
              textDiv.innerHTML = '';
              textDiv.style.left = `${paper.x}px`;
              textDiv.style.top = `${paper.y}px`;
              textDiv.style.width = `${Math.floor(viewport.width)}px`;
              textDiv.style.height = `${Math.floor(viewport.height)}px`;

              try {
                if (!page.destroyed && page._transport?.messageHandler) {
                  const textContent = await page.getTextContent();
                  const pdfjs = (window as any).pdfjsLib;
                  if (pdfjs && pdfjs.TextLayer) {
                    const textLayer = new pdfjs.TextLayer({
                      textContentSource: textContent,
                      container: textDiv,
                      viewport
                    });
                    await textLayer.render();
                  }
                }
              } catch (textErr) {
                // Text layer fallback / ignore
              }
            }
          }
        } catch (err: any) {
          if (err?.name !== 'RenderingCancelledException') {
            console.warn(`Render error on page ${pageNum}:`, err);
          }
        }
      };

      renderPage().catch(() => {});

      return () => {
        isMounted = false;
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch (e) { }
        }
      };
    }, [isVisible, pdfDoc, pageNum, scale, rotation]);

    const computedWidth = Math.floor(pageDims.width * scale);
    const computedHeight = Math.floor(pageDims.height * scale);

    return (
      <div
        ref={ref}
        data-page-number={pageNum}
        style={{
          width: `${computedWidth}px`,
          height: `${computedHeight}px`,
          backgroundColor: '#ffffff'
        }}
        className="relative bg-white rounded-md shadow-sm border border-slate-200 overflow-hidden flex items-center justify-center transition-shadow hover:shadow-md shrink-0 my-3"
      >
        <canvas ref={canvasRef} style={{ backgroundColor: '#ffffff' }} className="block select-none bg-white" />

        {/* Text Layer for Select & Copy */}
        <div
          ref={textLayerRef}
          className="pdf-text-layer absolute inset-0 select-text overflow-hidden pointer-events-auto"
          style={{
            transformOrigin: '0 0',
            lineHeight: 1
          }}
        />

        {/* Placeholder before page comes into view */}
        {!isRendered && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-white text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin mb-2" />
            <span className="text-xs font-semibold">Page {pageNum}</span>
          </div>
        )}
      </div>
    );
  }
);
PDFPageCanvas.displayName = 'PDFPageCanvas';

// =========================================================================
// SUB-COMPONENT: THUMBNAIL ITEM (Page Thumbnail Preview with Lazy Loading)
// =========================================================================
interface ThumbnailItemProps {
  pdfDoc: any;
  pageNum: number;
  rotation?: number;
  isCurrent: boolean;
  onClick: () => void;
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

function ThumbnailItem({ pdfDoc, pageNum, rotation = 0, isCurrent, onClick, containerRef }: ThumbnailItemProps) {
  const itemRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const renderTaskRef = useRef<any>(null);

  // Lazy render when scrolled into viewport or near it
  useEffect(() => {
    const el = itemRef.current;
    if (!el) return;

    if (!containerRef?.current || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      {
        root: containerRef.current,
        rootMargin: '400px 0px 400px 0px',
        threshold: 0.01,
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef]);

  // Render thumbnail canvas once visible
  useEffect(() => {
    if (!isVisible || !pdfDoc || pdfDoc.destroyed || !pdfDoc._transport || !pdfDoc._transport?.messageHandler) return;
    let isMounted = true;

    try {
      pdfDoc
        .getPage(pageNum)
        .then((page: any) => {
          if (!isMounted || !page || page.destroyed || !page._transport?.messageHandler) return;
          const paper = a4PageLayout(page, 0.25, rotation);
          const vp = paper.viewport;
          const canvas = canvasRef.current;
          if (!canvas) return;

          canvas.width = Math.floor(paper.width);
          canvas.height = Math.floor(paper.height);
          canvas.style.backgroundColor = '#ffffff';
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          if (renderTaskRef.current) {
            try {
              renderTaskRef.current.cancel();
            } catch (e) {}
          }

          const task = page.render({ canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, paper.x, paper.y], background: 'rgb(255, 255, 255)' });
          renderTaskRef.current = task;

          task.promise
            .then(() => {
              if (isMounted) setRendered(true);
            })
            .catch((err: any) => {
              if (err?.name !== 'RenderingCancelledException') {
                console.warn(`Thumbnail render failed for page ${pageNum}:`, err);
              }
            });
        })
        .catch(() => { });
    } catch (e) {
      // synchronously caught if transport was destroyed
    }

    return () => {
      isMounted = false;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch (e) {}
      }
    };
  }, [isVisible, pdfDoc, pageNum, rotation]);

  return (
    <div
      ref={itemRef}
      data-thumbnail-page={pageNum}
      onClick={onClick}
      className={`group relative flex flex-col items-center p-1.5 rounded-lg cursor-pointer transition-all duration-200 ease-out select-none transform-gpu ${
        isCurrent
          ? 'bg-indigo-50/80 ring-2 ring-indigo-600 shadow-sm scale-[1.02]'
          : 'hover:bg-slate-200/50 hover:scale-[1.01]'
      }`}
      title={`Page ${pageNum}`}
    >
      <div className={`w-full aspect-[1/1.414] bg-white rounded-[2px] shadow-xs border overflow-hidden flex items-center justify-center relative transition-all duration-200 ease-out ${
        isCurrent
          ? 'border-indigo-400 ring-1 ring-indigo-300'
          : 'border-slate-300 group-hover:border-slate-400'
      }`}>
        <canvas
          ref={canvasRef}
          style={{ backgroundColor: '#ffffff' }}
          className={`w-full h-full object-contain block bg-white transition-opacity duration-200 ${
            rendered ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {!rendered && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-50/80">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-300" />
          </div>
        )}
      </div>
      <span
        className={`text-[10px] font-semibold mt-1 tracking-tight leading-tight ${
          isCurrent ? 'text-indigo-900 font-extrabold' : 'text-slate-600 group-hover:text-slate-900'
        }`}
      >
        {pageNum}
      </span>
    </div>
  );
}

