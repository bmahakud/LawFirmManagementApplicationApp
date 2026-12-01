'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Scale,
  ChevronDown,
  Search,
  X,
  Check,
  Plus,
  Sparkles,
  Tag,
  ArrowRight,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import {
  CASE_TYPES,
  CASE_TYPE_DESCRIPTIONS,
  CustomCaseType,
  getStoredCustomCaseTypes,
  saveStoredCustomCaseType,
} from '@/lib/caseTypes';

interface CaseTypeSelectProps {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  error?: string;
  label?: string;
  disabled?: boolean;
  allowCustom?: boolean;
  className?: string;
}

export default function CaseTypeSelect({
  value,
  onChange,
  required = false,
  error,
  label = 'Case Type',
  disabled = false,
  allowCustom = true,
  className = '',
}: CaseTypeSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [customTypes, setCustomTypes] = useState<CustomCaseType[]>([]);
  const [isCustomFormOpen, setIsCustomFormOpen] = useState(false);
  const [customCode, setCustomCode] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customError, setCustomError] = useState('');

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const customCodeInputRef = useRef<HTMLInputElement>(null);

  // Load custom case types from localStorage on client mount
  useEffect(() => {
    const loaded = getStoredCustomCaseTypes();
    setCustomTypes(loaded);
  }, []);

  // Close when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsCustomFormOpen(false);
        setCustomError('');
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      // Auto-focus search input when opened (unless custom form is open)
      if (!isCustomFormOpen) {
        setTimeout(() => {
          searchInputRef.current?.focus();
        }, 50);
      }
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, isCustomFormOpen]);

  // Focus custom code input when custom form opens
  useEffect(() => {
    if (isCustomFormOpen) {
      setTimeout(() => {
        customCodeInputRef.current?.focus();
      }, 50);
    }
  }, [isCustomFormOpen]);

  // Map of descriptions (built-in + custom)
  const descriptionsMap = useMemo(() => {
    const map: Record<string, string> = { ...CASE_TYPE_DESCRIPTIONS };
    customTypes.forEach(c => {
      if (c.description) map[c.code] = c.description;
    });
    return map;
  }, [customTypes]);

  // Set of custom type codes for fast lookup
  const customCodesSet = useMemo(() => {
    const set = new Set<string>();
    customTypes.forEach(c => set.add(c.code.toUpperCase()));
    return set;
  }, [customTypes]);

  // Combine options: custom types at the top, followed by standard types, and current value if not present
  const allOptions = useMemo(() => {
    const customList = customTypes.map(c => c.code);
    const set = new Set<string>([...customList, ...CASE_TYPES]);
    if (value && !set.has(value)) {
      return [value, ...customList, ...CASE_TYPES];
    }
    return [...customList, ...CASE_TYPES];
  }, [customTypes, value]);

  // Filtered options based on user search (matches code and full description)
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter(type => {
      const desc = descriptionsMap[type] || '';
      return type.toLowerCase().includes(q) || desc.toLowerCase().includes(q);
    });
  }, [allOptions, search, descriptionsMap]);

  // Check if current search exact-matches an existing code
  const exactMatchExists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return allOptions.some(type => type.toLowerCase() === q);
  }, [allOptions, search]);

  const handleSelect = (selectedType: string) => {
    onChange(selectedType);
    setIsOpen(false);
    setIsCustomFormOpen(false);
    setSearch('');
    setCustomError('');
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('');
  };

  // Quick-add custom case type directly from search query
  const handleQuickAdd = (rawCode: string) => {
    const cleanCode = rawCode.trim();
    if (!cleanCode) return;

    const newCustom: CustomCaseType = {
      code: cleanCode,
      description: cleanCode,
    };
    const updated = saveStoredCustomCaseType(newCustom);
    setCustomTypes(updated);
    onChange(cleanCode);
    toast.success(`Custom case type "${cleanCode}" added and selected`);
    setIsOpen(false);
    setSearch('');
    setIsCustomFormOpen(false);
  };

  // Add custom case type via the full form (code + optional description)
  const handleSaveFullCustom = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanCode = customCode.trim();
    if (!cleanCode) {
      setCustomError('Case type code is required');
      return;
    }

    const newCustom: CustomCaseType = {
      code: cleanCode,
      description: customDesc.trim() || cleanCode,
    };
    const updated = saveStoredCustomCaseType(newCustom);
    setCustomTypes(updated);
    onChange(cleanCode);
    toast.success(`Custom case type "${cleanCode}" created and selected`);
    setCustomCode('');
    setCustomDesc('');
    setCustomError('');
    setIsCustomFormOpen(false);
    setIsOpen(false);
    setSearch('');
  };

  const isCurrentValueCustom = value && !CASE_TYPES.includes(value);

  return (
    <div className={`flex flex-col gap-1.5 w-full ${className}`} ref={containerRef}>
      {label && (
        <label className="text-xs font-semibold text-gray-700 flex items-center justify-between">
          <span className="flex items-center gap-1">
            {label}
            {required && <span className="text-red-500 font-bold">*</span>}
          </span>
          <span className="text-[10px] text-gray-400 font-normal">
            {CASE_TYPES.length + customTypes.length} court types available
            {customTypes.length > 0 && ` (${customTypes.length} custom)`}
          </span>
        </label>
      )}

      <div className="relative">
        {/* Main Trigger Button */}
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          onClick={() => {
            if (!disabled) {
              setIsOpen(prev => !prev);
              setSearch('');
              setIsCustomFormOpen(false);
              setCustomError('');
            }
          }}
          onKeyDown={e => {
            if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setIsOpen(prev => !prev);
            }
          }}
          className={`h-11 w-full rounded-xl border pl-11 pr-10 text-left text-sm font-semibold transition-all flex items-center justify-between cursor-pointer outline-none select-none ${
            disabled
              ? 'bg-gray-100 text-gray-400 cursor-not-allowed border-gray-200'
              : error
              ? 'border-red-200 bg-red-50/50 text-gray-900 focus:ring-4 focus:ring-red-100'
              : isOpen
              ? 'border-[#0e2340] bg-white ring-4 ring-[#0e2340]/5 shadow-sm text-gray-900'
              : 'border-gray-200 bg-gray-50/50 hover:bg-white focus:bg-white focus:border-[#0e2340] focus:ring-4 focus:ring-[#0e2340]/5 text-gray-900'
          }`}
        >
          <Scale className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />

          <div className="flex items-center gap-2 truncate pr-2 min-w-0">
            <span className={value ? 'text-gray-900 font-bold truncate' : 'text-gray-400 font-normal'}>
              {value || 'Select Case Type...'}
            </span>
            {isCurrentValueCustom && (
              <span className="text-[10px] bg-purple-50 text-purple-700 border border-purple-200/80 px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider shrink-0">
                Custom
              </span>
            )}
            {value && descriptionsMap[value] && descriptionsMap[value] !== value && (
              <span className="text-[11px] text-gray-400 truncate hidden sm:inline font-normal">
                ({descriptionsMap[value]})
              </span>
            )}
          </div>

          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {value && !disabled && (
              <button
                type="button"
                onClick={handleClear}
                title="Clear case type"
                className="p-1 hover:bg-gray-200/60 rounded-full text-gray-400 hover:text-gray-600 transition-colors cursor-pointer mr-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <ChevronDown
              className={`w-4 h-4 text-gray-400 transition-transform pointer-events-none shrink-0 ${
                isOpen ? 'rotate-180 text-[#0e2340]' : ''
              }`}
            />
          </div>
        </div>

        {/* Dropdown Menu */}
        {isOpen && (
          <div className="absolute left-0 right-0 top-full mt-2 z-50 bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden animate-in fade-in zoom-in-95 duration-100 flex flex-col max-h-[460px]">
            {/* Header: Search Box & + Custom Action */}
            <div className="p-3 border-b border-gray-100 bg-gray-50/70 shrink-0">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Type to filter e.g. BLAPL, WP(C), Bail, or custom..."
                    className="w-full h-9 pl-9 pr-8 text-xs font-semibold bg-white border border-gray-200 rounded-lg text-gray-900 placeholder:text-gray-400 outline-none focus:border-[#0e2340] focus:ring-2 focus:ring-[#0e2340]/10"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {allowCustom && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomFormOpen(prev => !prev);
                      if (!isCustomFormOpen && search.trim()) {
                        setCustomCode(search.trim());
                      }
                      setCustomError('');
                    }}
                    className={`h-9 px-3 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
                      isCustomFormOpen
                        ? 'bg-[#0e2340] text-white shadow-xs'
                        : 'bg-purple-50 hover:bg-purple-100/80 text-purple-700 border border-purple-200'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isCustomFormOpen ? 'Catalog' : 'Custom'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Inline Custom Creation Form */}
            {isCustomFormOpen ? (
              <div className="p-4 bg-purple-50/40 border-b border-purple-100/80 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-xs font-bold text-gray-900">
                      Add Custom Case Type
                    </span>
                  </div>
                  <span className="text-[10px] text-gray-500 font-medium">
                    Will be added to your firm catalog
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                      Case Type Code / Acronym *
                    </label>
                    <input
                      ref={customCodeInputRef}
                      type="text"
                      value={customCode}
                      onChange={e => {
                        setCustomCode(e.target.value);
                        if (customError) setCustomError('');
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveFullCustom();
                        }
                      }}
                      placeholder="e.g. SLP(C), PIL, ARB_COMM, TAX_APP"
                      className="w-full h-9 px-3 text-xs font-semibold bg-white border border-gray-200 rounded-lg text-gray-900 placeholder:text-gray-400 outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/10"
                    />
                    {customError && (
                      <p className="text-[10px] text-red-500 font-bold mt-1">{customError}</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                      Full Description / Title (Optional)
                    </label>
                    <input
                      type="text"
                      value={customDesc}
                      onChange={e => setCustomDesc(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveFullCustom();
                        }
                      }}
                      placeholder="e.g. Special Leave Petition (Civil)"
                      className="w-full h-9 px-3 text-xs font-semibold bg-white border border-gray-200 rounded-lg text-gray-900 placeholder:text-gray-400 outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-600/10"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomFormOpen(false);
                        setCustomError('');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveFullCustom()}
                      className="px-4 py-1.5 rounded-lg bg-purple-700 hover:bg-purple-800 text-xs font-bold text-white shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add & Select
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Quick-add bar when user has typed something that isn't an exact match */}
            {allowCustom && !isCustomFormOpen && search.trim() && !exactMatchExists && (
              <div className="p-2 border-b border-purple-100 bg-purple-50/60 shrink-0">
                <button
                  type="button"
                  onClick={() => handleQuickAdd(search.trim())}
                  className="w-full text-left px-3 py-2.5 rounded-xl bg-white hover:bg-purple-100/70 border border-purple-200/90 text-purple-950 flex items-center justify-between transition-all group cursor-pointer shadow-2xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0 pr-2">
                    <div className="w-6 h-6 rounded-lg bg-purple-100 flex items-center justify-center text-purple-700 shrink-0 group-hover:bg-purple-200 transition-colors">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-bold truncate">
                        Add &ldquo;<span className="text-purple-700">{search.trim()}</span>&rdquo; as Custom Case Type
                      </span>
                      <span className="text-[10px] text-gray-500 truncate">
                        Not in standard catalog — click to add and select immediately
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] uppercase font-bold bg-purple-100 text-purple-700 px-2.5 py-1 rounded-full shrink-0 border border-purple-200 group-hover:bg-purple-700 group-hover:text-white transition-colors flex items-center gap-1">
                    <span>Add</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </button>
              </div>
            )}

            {/* Options List */}
            <div className="overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar flex-1">
              {filtered.length === 0 ? (
                <div className="p-6 text-center">
                  <div className="w-10 h-10 rounded-full bg-purple-50 text-purple-700 flex items-center justify-center mx-auto mb-2">
                    <Tag className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-bold text-gray-900 mb-1">
                    No matching case type in catalog
                  </p>
                  <p className="text-xs text-gray-500 mb-3 max-w-[260px] mx-auto">
                    &ldquo;{search}&rdquo; is not in the standard list. You can add it as a custom type.
                  </p>
                  {allowCustom && search.trim() && (
                    <button
                      type="button"
                      onClick={() => handleQuickAdd(search.trim())}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add &ldquo;{search.trim()}&rdquo; as Custom Case Type
                    </button>
                  )}
                </div>
              ) : (
                filtered.map(type => {
                  const isSelected = value === type;
                  const isCustom = customCodesSet.has(type.toUpperCase()) || (!CASE_TYPES.includes(type) && type === value);
                  const desc = descriptionsMap[type];

                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => handleSelect(type)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-between cursor-pointer ${
                        isSelected
                          ? 'bg-[#0e2340] text-white shadow-xs font-bold'
                          : isCustom
                          ? 'bg-purple-50/40 text-gray-800 hover:bg-purple-100/60 hover:text-gray-900'
                          : 'text-gray-800 hover:bg-gray-100 hover:text-gray-900'
                      }`}
                    >
                      <div className="flex flex-col min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-bold">{type}</span>
                          {isCustom && (
                            <span
                              className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase tracking-wider ${
                                isSelected
                                  ? 'bg-white/20 text-white'
                                  : 'bg-purple-100 text-purple-700 border border-purple-200'
                              }`}
                            >
                              Custom
                            </span>
                          )}
                        </div>
                        {desc && desc !== type && (
                          <span
                            className={`text-[11px] truncate font-normal mt-0.5 ${
                              isSelected ? 'text-gray-200' : 'text-gray-500'
                            }`}
                          >
                            {desc}
                          </span>
                        )}
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-white shrink-0 ml-2" />}
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer with summary & custom shortcut */}
            <div className="px-3.5 py-2.5 border-t border-gray-100 bg-gray-50 flex items-center justify-between text-[11px] text-gray-500 shrink-0">
              <span className="truncate pr-2">
                Showing {filtered.length} of {allOptions.length} case types
                {customTypes.length > 0 && ` (${customTypes.length} custom)`}
              </span>
              {allowCustom && !isCustomFormOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomFormOpen(true);
                    if (search.trim()) setCustomCode(search.trim());
                  }}
                  className="text-xs font-bold text-purple-700 hover:text-purple-900 hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  + Add Custom
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {error && <p className="text-[10px] text-red-500 font-bold ml-1">{error}</p>}
    </div>
  );
}
