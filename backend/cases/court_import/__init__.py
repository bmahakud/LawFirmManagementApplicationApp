"""Offline, non-persistent court-record previews. No Django or provider imports."""

from .parser import normalize_cnr, preview_case_text

__all__ = ["normalize_cnr", "preview_case_text"]
