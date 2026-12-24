'use client';

import { useState } from 'react';
import {
  ChevronDown,
  ClipboardList,
  ExternalLink,
  FileText,
  Landmark,
  MapPin,
  Scale,
  Shield,
  Video,
  type LucideIcon,
} from 'lucide-react';

export type CourtPortalsRole = 'advocate' | 'super-admin' | 'firm-admin';

type PortalLink = {
  id: string;
  title: string;
  description: string;
  url: string;
  domain: string;
  icon: LucideIcon;
  highlight?: boolean;
};

type StatePortalSection = {
  id: string;
  state: string;
  summary: string;
  badge: string;
  links: PortalLink[];
};

const PORTAL_THEMES: Record<
  CourtPortalsRole,
  {
    header: string;
    headerHover: string;
    headerMuted: string;
    badge: string;
    sectionBorder: string;
    cardBorder: string;
    cardHover: string;
    iconBox: string;
    focus: string;
    footerText: string;
  }
> = {
  advocate: {
    header: 'bg-[#1d311f] text-white',
    headerHover: 'hover:bg-[#142316]',
    headerMuted: 'text-[#d1dbd2]',
    badge: 'bg-white/15 text-white',
    sectionBorder: 'border-[#bdcabb]',
    cardBorder: 'border-[#d3ddd1]',
    cardHover: 'hover:border-[#8fa38c] hover:bg-[#edf2ed]/60',
    iconBox: 'border-[#bdcabb] bg-[#edf2ed] text-[#1d311f] group-hover:bg-[#dae3da]',
    focus: 'focus-visible:outline-[#1d311f]',
    footerText: 'text-[#4c614d] group-hover:text-[#1d311f]',
  },
  'super-admin': {
    header: 'bg-[#5c2d12] text-white',
    headerHover: 'hover:bg-[#46210e]',
    headerMuted: 'text-[#e8d5c9]',
    badge: 'bg-white/15 text-white',
    sectionBorder: 'border-[#e4d2c6]',
    cardBorder: 'border-[#e8dad0]',
    cardHover: 'hover:border-[#c8a894] hover:bg-[#f8f2ee]/80',
    iconBox: 'border-[#e4d2c6] bg-[#f8f2ee] text-[#5c2d12] group-hover:bg-[#f1e6df]',
    focus: 'focus-visible:outline-[#5c2d12]',
    footerText: 'text-[#73513e] group-hover:text-[#5c2d12]',
  },
  'firm-admin': {
    header: 'bg-[#1a2a40] text-white',
    headerHover: 'hover:bg-[#142031]',
    headerMuted: 'text-[#cbd5e1]',
    badge: 'bg-white/15 text-white',
    sectionBorder: 'border-slate-200',
    cardBorder: 'border-slate-200',
    cardHover: 'hover:border-slate-300 hover:bg-slate-50',
    iconBox: 'border-slate-200 bg-slate-100 text-[#1a2a40] group-hover:bg-slate-200/80',
    focus: 'focus-visible:outline-[#1a2a40]',
    footerText: 'text-slate-500 group-hover:text-[#1a2a40]',
  },
};

const STATE_PORTALS: StatePortalSection[] = [
  {
    id: 'odisha',
    state: 'Odisha',
    summary: 'High Court · Registration · Bhulekh · Police · Bar Council',
    badge: '7 Portals',
    links: [
      {
        id: 'orissa-hc',
        title: 'Orissa High Court',
        description: 'Case status, cause lists, and daily orders',
        url: 'https://www.orissahighcourt.nic.in/',
        domain: 'orissahighcourt.nic.in',
        icon: Landmark,
      },
      {
        id: 'igrs-odisha',
        title: 'IGRS Odisha — Registration',
        description: 'Stamp duty, property registration, and EC',
        url: 'https://www.igrodisha.gov.in/',
        domain: 'igrodisha.gov.in',
        icon: FileText,
      },
      {
        id: 'bhulekh-odisha',
        title: 'Bhulekh Odisha — Land Records',
        description: 'ROR and land records across Odisha',
        url: 'https://bhulekh.ori.nic.in/',
        domain: 'bhulekh.ori.nic.in',
        icon: MapPin,
      },
      {
        id: 'odisha-fir',
        title: 'Odisha FIR / Citizen Portal',
        description: 'FIR copy and online complaints — Odisha Police',
        url: 'https://citizenportal-op.gov.in/citizen/FIR_Copy.aspx',
        domain: 'citizenportal-op.gov.in',
        icon: Shield,
      },
      {
        id: 'bar-council-odisha',
        title: 'Bar Council of Odisha',
        description: 'Official Bar Council of Odisha portal',
        url: 'https://barcouncilofordisha.gov.in/',
        domain: 'barcouncilofordisha.gov.in',
        icon: Scale,
      },
      {
        id: 'orissa-hc-vc',
        title: 'Orissa HC — Virtual Courts',
        description: 'Virtual court proceedings and VC portal',
        url: 'https://www.orissahighcourt.nic.in/virtual-courts/',
        domain: 'orissahighcourt.nic.in',
        icon: Video,
      },
      {
        id: 'orissa-hc-causelist',
        title: 'HC Cause List',
        description: 'Open official Orissa High Court daily cause list on eCourts',
        url: 'https://hcservices.ecourts.gov.in/ecourtindiaHC/cases/highcourt_causelist.php',
        domain: 'hcservices.ecourts.gov.in',
        icon: ClipboardList,
        highlight: true,
      },
    ],
  },
];

export default function CourtPortalsPage({
  portal = 'advocate',
}: {
  portal?: CourtPortalsRole;
}) {
  const theme = PORTAL_THEMES[portal];
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    odisha: true,
  });

  const toggleSection = (id: string) => {
    setExpandedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-4">
      {STATE_PORTALS.map((section) => {
        const isOpen = !!expandedSections[section.id];
        const panelId = `court-portals-panel-${section.id}`;

        return (
          <section
            key={section.id}
            className={`overflow-hidden rounded-xl border bg-white shadow-xs ${theme.sectionBorder}`}
          >
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => toggleSection(section.id)}
              className={`flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors ${theme.header} ${theme.headerHover}`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <MapPin className={`size-4 shrink-0 ${theme.headerMuted}`} aria-hidden="true" />
                <span className="text-sm font-semibold sm:text-base">{section.state}</span>
                <span
                  className={`hidden rounded-full px-2.5 py-0.5 text-[11px] font-medium sm:inline-flex ${theme.badge}`}
                >
                  {section.badge}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className={`hidden text-xs md:inline ${theme.headerMuted}`}>
                  {section.summary}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={`size-4 transition-transform duration-200 ${theme.headerMuted} ${isOpen ? 'rotate-180' : ''}`}
                />
              </div>
            </button>

            {isOpen && (
              <div id={panelId} className="p-4 sm:p-5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                  {section.links.map((item) => {
                    const Icon = item.icon;
                    return (
                      <a
                        key={item.id}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`group flex h-full flex-col justify-between rounded-xl border p-4 transition-all hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 ${theme.focus} ${
                          item.highlight
                            ? 'border-[#edd39e] bg-[#fff8e8] hover:border-[#d9ad5b] hover:bg-[#fff3d6]'
                            : `bg-white ${theme.cardBorder} ${theme.cardHover}`
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`flex size-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                              item.highlight
                                ? 'border-[#edd39e] bg-[#fdecc2] text-[#78400e]'
                                : theme.iconBox
                            }`}
                          >
                            <Icon className="size-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h3
                              className={`text-sm font-semibold leading-snug ${
                                item.highlight ? 'text-[#78400e]' : 'text-gray-900'
                              }`}
                            >
                              {item.title}
                            </h3>
                            <p
                              className={`mt-1 text-xs leading-relaxed ${
                                item.highlight ? 'text-[#995315]' : 'text-gray-600'
                              }`}
                            >
                              {item.description}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`mt-3.5 flex items-center justify-between border-t pt-2.5 text-xs font-medium transition-colors ${
                            item.highlight
                              ? 'border-[#edd39e] text-[#78400e]'
                              : `border-gray-100 ${theme.footerText}`
                          }`}
                        >
                          <span className="truncate">{item.domain}</span>
                          <ExternalLink className="ml-2 size-3.5 shrink-0" aria-hidden="true" />
                        </div>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
