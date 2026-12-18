import Link from 'next/link';
import { FilePenLine } from 'lucide-react';

export default function SharedAnnotationsLink() {
  return (
    <Link
      href="/shared-annotations"
      aria-label="Shared Drafts"
      title="Shared Drafts"
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 text-sm font-semibold text-gray-900 hover:bg-gray-50 advocate:border-advocate-brand-border/70 advocate:text-advocate-brand advocate:hover:bg-advocate-brand-tint"
    >
      <FilePenLine className="size-4" aria-hidden="true" />
      <span className="hidden 2xl:inline">Shared Drafts</span>
    </Link>
  );
}
