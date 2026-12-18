import Link from 'next/link';
import FirmTable from '@/components/platform/FirmTable';

export default function PartnerManagerFirmsPage() {
  return (
    <div className="workspace-stack">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-gray-900">Law Firms</h1><p className="mt-1 text-sm text-gray-500">View the law firms assigned to you.</p></div>
        <Link href="/partner-manager/firms/new" className="rounded-xl bg-[#0e2340] px-4 py-2.5 text-sm font-semibold text-white">Create New Firm →</Link>
      </div>
      <FirmTable />
    </div>
  );
}
