'use client';

import React, { useState, useEffect } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, Legend
} from 'recharts';
import {
  LayoutDashboard, FileText, Download, Calendar,
  CreditCard, ArrowUpRight, ArrowDownRight,
  PieChart, Settings, CheckCircle2, AlertCircle,
  Briefcase, UserCheck, Search, Users, ChevronDown,
  Building, IndianRupee, Crown, Activity, Loader2
} from 'lucide-react';
import Link from 'next/link';
import { useTopbarTitle } from '@/components/platform/TopbarContext';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';

interface FinanceData {
  summary: {
    total_revenue: { amount: number; change_percentage: number; trend: string };
    net_profit: { amount: number; margin_percentage: number };
    pending_invoices: { amount: number; count: number };
    outstanding_payouts: { amount: number; count: number };
  };
  charts: {
    revenue_expenses: {
      revenue: { month: string; amount?: number; revenue?: number }[];
      expenses: { month: string; amount?: number; expense?: number }[];
    };
  };
  top_clients: { id?: number; client_id?: string; name?: string; client_name?: string; revenue: number; percentage: number }[];
  outstanding_invoices: any[];
  recent_invoices: any[];
  recent_payouts: any[];
  user_type?: string;
  subscription?: {
    plan_name: string;
    plan_type: string;
    price: number;
    billing_cycle: string;
    status: string;
    end_date: string;
    is_valid: boolean;
  };
}

export default function FinanceDashboard() {
  useTopbarTitle('Overview', 'Your financial summary for this period.');
  const [data, setData] = useState<FinanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const response = await customFetch(API.BILLING.FINANCE_OVERVIEW.DASHBOARD);
        if (!response.ok) throw new Error('Failed to fetch finance dashboard data');
        const json = await response.json();
        setData(json);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] workspace-stack">
        <Loader2 className="w-10 h-10 animate-spin text-blue-600" />
        <p className="text-sm font-bold text-gray-400 uppercase tracking-widest animate-pulse">
          Syncing Financial Records...
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-[400px] flex items-center justify-center p-6 text-center">
        <div className="bg-white rounded-3xl border border-red-100 shadow-sm p-12 max-w-md">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-4" />
          <h2 className="text-lg font-bold text-gray-900 mb-2">Sync Error</h2>
          <p className="text-sm text-gray-500 mb-6">{error || 'Unable to connect to financial hub'}</p>
          <button 
            onClick={() => window.location.reload()} 
            className="px-6 py-2.5 bg-blue-600 text-white text-xs font-bold rounded-xl hover:bg-blue-700 transition-all shadow-lg shadow-blue-600/20"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  // Map chart data safely combining all unique months
  const allMonths = Array.from(new Set([
    ...(data.charts?.revenue_expenses?.revenue || []).map((r: any) => r.month),
    ...(data.charts?.revenue_expenses?.expenses || []).map((e: any) => e.month)
  ]));

  const chartData = allMonths.map(month => {
    const revItem = (data.charts?.revenue_expenses?.revenue || []).find((r: any) => r.month === month);
    const expItem = (data.charts?.revenue_expenses?.expenses || []).find((e: any) => e.month === month);
    return {
      name: month,
      revenue: revItem?.amount || revItem?.revenue || 0,
      expenses: expItem?.amount || expItem?.expense || 0
    };
  });

  const { summary } = data;

  return (
    <div className="font-sans">
      <div className="min-w-0">
        <div className="workspace-stack">

          {/* Header */}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
              <button className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-xl font-semibold shadow-sm hover:bg-gray-50 transition-all text-sm flex-1 md:flex-none justify-center">
                <Calendar className="w-4 h-4 text-gray-500" />
                Current Period
                <ChevronDown className="w-4 h-4 ml-1 text-gray-400" />
              </button>
              <button className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-xl font-semibold shadow-sm shadow-blue-600/20 hover:bg-blue-700 hover:shadow-md transition-all text-sm flex-1 md:flex-none justify-center">
                <Download className="w-4 h-4" />
                Export
              </button>
            </div>
          </div>

          {/* 4 Summary Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {/* Total Revenue */}
            <div className="transition-all hover:shadow-md workspace-panel">
              <div className="flex justify-between items-start mb-4">
                <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center">
                  <IndianRupee className="w-5 h-5 text-blue-600" />
                </div>
                {summary.total_revenue.change_percentage !== 0 && (
                  <span className={`flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-md ${
                    summary.total_revenue.trend === 'up' ? 'text-emerald-600 bg-emerald-50' : 'text-red-600 bg-red-50'
                  }`}>
                    {summary.total_revenue.trend === 'up' ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                    {Math.abs(summary.total_revenue.change_percentage)}%
                  </span>
                )}
              </div>
              <h3 className="text-sm font-semibold text-gray-500">Total Revenue</h3>
              <p className="text-3xl font-extrabold text-gray-900 mt-1">₹{summary.total_revenue.amount.toLocaleString('en-IN')}</p>
            </div>

            {/* Net Profit */}
            <div className="transition-all hover:shadow-md workspace-panel">
              <div className="flex justify-between items-start mb-4">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center">
                  <Activity className="w-5 h-5 text-emerald-600" />
                </div>
                <span className="flex items-center gap-1 text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md">
                  Margin: {summary.net_profit.margin_percentage}%
                </span>
              </div>
              <h3 className="text-sm font-semibold text-gray-500">Net Profit</h3>
              <p className="text-3xl font-extrabold text-gray-900 mt-1">₹{summary.net_profit.amount.toLocaleString('en-IN')}</p>
            </div>

            {/* Pending Invoices */}
            <div className="transition-all hover:shadow-md workspace-panel">
              <div className="flex justify-between items-start mb-4">
                <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center">
                  <FileText className="w-5 h-5 text-amber-500" />
                </div>
                <span className="flex items-center gap-1 text-xs font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded-md">
                  {summary.pending_invoices.count} Invoices
                </span>
              </div>
              <h3 className="text-sm font-semibold text-gray-500">Pending Invoices</h3>
              <p className="text-3xl font-extrabold text-gray-900 mt-1">₹{summary.pending_invoices.amount.toLocaleString('en-IN')}</p>
            </div>

            {/* Outstanding Payouts */}
            <div className="transition-all hover:shadow-md workspace-panel">
              <div className="flex justify-between items-start mb-4">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 flex items-center justify-center">
                  <CreditCard className="w-5 h-5 text-indigo-600" />
                </div>
                <span className="flex items-center gap-1 text-xs font-bold text-gray-500 bg-gray-100 px-2 py-1 rounded-md">
                  {summary.outstanding_payouts.count} Pending
                </span>
              </div>
              <h3 className="text-sm font-semibold text-gray-500">Outstanding Payouts</h3>
              <p className="text-3xl font-extrabold text-gray-900 mt-1">₹{summary.outstanding_payouts.amount.toLocaleString('en-IN')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[2fr_1.2fr] gap-6">
            <div className="flex flex-col workspace-panel">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Revenue & Expenses</h3>
                  <p className="text-sm text-gray-500 font-medium">Performance tracking</p>
                </div>
              </div>

              <div className="flex-1 w-full h-[320px] min-h-[320px]">
                {chartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--ui-ink-secondary)', fontSize: 'calc(13px + var(--ui-font-increase))', fontWeight: 500 }}
                        dy={10}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: 'var(--ui-ink-secondary)', fontSize: 'calc(13px + var(--ui-font-increase))', fontWeight: 500 }}
                        tickFormatter={(value) => `₹${value >= 100000 ? (value / 100000).toFixed(1) + 'L' : value.toLocaleString('en-IN')}`}
                      />
                      <RechartsTooltip
                        contentStyle={{ borderRadius: '12px', border: '1px solid #F3F4F6', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontWeight: 600 }}
                        formatter={(value: any) => [`₹${value?.toLocaleString('en-IN')}`, undefined]}
                      />
                      <Legend
                        iconType="circle"
                        wrapperStyle={{ fontSize: 'calc(13px + var(--ui-font-increase))', fontWeight: 600, color: 'var(--ui-ink-secondary)', paddingTop: '20px' }}
                      />
                      <Line
                        type="monotone"
                        name="Revenue"
                        dataKey="revenue"
                        stroke="#2563EB"
                        strokeWidth={3}
                        dot={{ r: 4, strokeWidth: 2, fill: '#fff' }}
                        activeDot={{ r: 6, strokeWidth: 0 }}
                      />
                      <Line
                        type="monotone"
                        name="Expenses"
                        dataKey="expenses"
                        stroke="#94A3B8"
                        strokeWidth={3}
                        dot={{ r: 4, strokeWidth: 2, fill: '#fff' }}
                        activeDot={{ r: 6, strokeWidth: 0 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-full bg-gray-50 rounded-xl border border-dashed border-gray-200">
                    <p className="text-gray-400 font-medium text-sm">No chart data available for this period</p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col workspace-panel">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Top Clients</h3>
                  <p className="text-sm text-gray-500 font-medium">By revenue contribution</p>
                </div>
              </div>

              <div className="space-y-5 flex-1">
                {data.top_clients.length > 0 ? data.top_clients.map((client, index) => (
                  <div key={index} className="group">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-black text-gray-400 w-4">#{index + 1}</span>
                        <span className="text-sm font-bold text-gray-900 group-hover:text-blue-600 transition-colors truncate max-w-[150px]">
                          {client.name || client.client_name || 'Unknown Client'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-bold text-gray-900">₹{client.revenue.toLocaleString('en-IN')}</span>
                        <span className="text-xs font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md min-w-[36px] text-center">
                          {client.percentage}%
                        </span>
                      </div>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                      <div
                        className="bg-blue-600 h-2.5 rounded-full"
                        style={{ width: `${client.percentage}%` }}
                      ></div>
                    </div>
                  </div>
                )) : (
                  <div className="flex items-center justify-center h-full text-gray-300 italic text-sm">No client data found</div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Outstanding Invoices */}
            <div className="flex flex-col workspace-panel">
              <div className="flex items-center gap-2 mb-6">
                <AlertCircle className="w-5 h-5 text-amber-500" />
                <h3 className="text-lg font-bold text-gray-900">Outstanding</h3>
              </div>
              <div className="space-y-4">
                {data.outstanding_invoices.length > 0 ? data.outstanding_invoices.map((inv, idx) => {
                  const id = inv.invoice_number || inv.invoice_id || inv.id;
                  const client = inv.client_name || inv.client;
                  const days = inv.days_overdue || inv.days || 0;
                  const amountStr = typeof inv.amount === 'number' ? `₹${inv.amount.toLocaleString('en-IN')}` : inv.amount;
                  return (
                    <div key={idx} className="flex items-start justify-between p-4 rounded-xl border border-gray-100 hover:border-gray-200 transition-colors bg-gray-50/50">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-gray-500 mb-0.5">{id}</p>
                        <p className="text-sm font-semibold text-gray-900 truncate">{client}</p>
                        <p className="text-xs font-medium text-gray-500 mt-1.5 flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> {days > 0 ? `Due in ${days} days` : 'Overdue'}
                        </p>
                      </div>
                      <div className="text-right flex flex-col items-end gap-2 ml-4">
                        <p className="text-sm font-bold text-gray-900">{amountStr}</p>
                        <span className={`text-[10px] font-bold px-2 py-1 rounded-md uppercase tracking-wider ${
                          (inv.status || '').toLowerCase() === 'overdue' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
                        }`}>
                          {inv.status || 'Pending'}
                        </span>
                      </div>
                    </div>
                  );
                }) : <p className="text-center py-10 text-gray-300 text-sm italic">Clear portfolio</p>}
              </div>
            </div>

            {/* Recent Invoices */}
            <div className="flex flex-col workspace-panel">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold text-gray-900">Recent Invoices</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="pb-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Client</th>
                      <th className="pb-3 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">Amount</th>
                      <th className="pb-3 text-xs font-bold text-gray-400 uppercase tracking-wider text-right pr-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {data.recent_invoices.length > 0 ? data.recent_invoices.map((inv, idx) => {
                      const client = inv.client_name || inv.client;
                      const date = inv.invoice_date || inv.date;
                      const amountStr = typeof inv.amount === 'number' ? `₹${inv.amount.toLocaleString('en-IN')}` : inv.amount;
                      const status = inv.status || 'draft';
                      return (
                        <tr key={idx} className="group hover:bg-gray-50/50 transition-colors">
                          <td className="py-3.5 text-sm font-bold text-gray-700">
                            <span className="truncate block max-w-[100px]">{client}</span>
                            <span className="block text-xs font-medium text-gray-400 mt-0.5">{date}</span>
                          </td>
                          <td className="py-3.5 text-sm font-bold text-gray-900 text-right">{amountStr}</td>
                          <td className="py-3.5 text-right flex justify-end">
                            <span className={`text-[11px] font-bold px-2 py-1 rounded-lg flex items-center justify-center min-w-[60px] ${
                              status.toLowerCase() === 'paid' ? 'bg-emerald-100 text-emerald-700' :
                              status.toLowerCase() === 'partial' ? 'bg-indigo-100 text-indigo-700' :
                              'bg-gray-100 text-gray-600'
                            }`}>
                              {status}
                            </span>
                          </td>
                        </tr>
                      );
                    }) : <tr><td colSpan={3} className="text-center py-10 text-gray-300 text-xs italic">No recent activity</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Payouts */}
            <div className="flex flex-col workspace-panel">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold text-gray-900">Recent Payouts</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="pb-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Recipient</th>
                      <th className="pb-3 text-xs font-bold text-gray-400 uppercase tracking-wider text-right">Amount</th>
                      <th className="pb-3 text-xs font-bold text-gray-400 uppercase tracking-wider text-right pr-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {data.recent_payouts.length > 0 ? data.recent_payouts.map((pay, idx) => (
                      <tr key={idx} className="group hover:bg-gray-50/50 transition-colors">
                        <td className="py-3.5 text-sm font-bold text-gray-700">
                          <span className="truncate block max-w-[100px]">{pay.name}</span>
                          <span className="block text-xs font-medium text-gray-400 mt-0.5">{pay.role}</span>
                        </td>
                        <td className="py-3.5 text-sm font-bold text-gray-900 text-right">{pay.amount}</td>
                        <td className="py-3.5 text-right flex justify-end">
                          <span className={`text-[11px] font-bold px-2 py-1 rounded-lg flex items-center justify-center min-w-[70px] ${
                            pay.status.toLowerCase() === 'completed' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                          }`}>
                            {pay.status}
                          </span>
                        </td>
                      </tr>
                    )) : <tr><td colSpan={3} className="text-center py-10 text-gray-300 text-xs italic">No recent payouts</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {data.subscription ? (
          <div data-ui-tone="inverse" className="bg-gradient-to-br from-[#0f172a] to-[#1e293b] p-8 rounded-3xl shadow-xl flex flex-col md:flex-row items-center justify-between gap-8 md:gap-4 relative overflow-hidden text-white">
            <div className="absolute top-0 right-0 p-10 opacity-5">
              <Crown className="w-64 h-64 rotate-12 text-white" />
            </div>
            <div className="relative z-10 space-y-2 text-center md:text-left flex-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-500/20 border border-blue-400/30 text-blue-300 rounded-full text-xs font-bold tracking-wide uppercase mb-2">
                <CheckCircle2 className="w-3.5 h-3.5" /> {data.subscription.status === 'active' ? 'Active Plan' : 'Subscription'}
              </div>
              <h3 className="text-2xl font-extrabold text-white">{data.subscription.plan_name}</h3>
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 text-sm font-medium text-slate-300 pt-2">
                <span className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-emerald-400" /> Professional Plan</span>
              </div>
            </div>
            <div className="relative z-10 bg-white/10 backdrop-blur-md border border-white/10 p-6 rounded-2xl flex w-full min-w-0 flex-col items-center sm:w-auto sm:min-w-[240px]">
              <p className="text-slate-300 text-sm font-bold uppercase tracking-wider mb-1">Current Billing</p>
              <div className="flex items-end gap-1 mb-5">
                <span className="text-4xl font-black text-white">₹{data.subscription.price.toLocaleString('en-IN')}</span>
                <span className="text-slate-400 font-bold mb-1">/ {data.subscription.billing_cycle || 'month'}</span>
              </div>
              <Link href="/super-admin/finance/subscriptions" className="w-full py-3 px-4 bg-white text-black rounded-xl font-bold shadow-md hover:scale-[1.02] transition-transform flex items-center justify-center gap-2">
                <Settings className="w-4 h-4" /> Manage Subscription
              </Link>
            </div>
          </div>
          ) : (
          <div data-ui-tone="inverse" className="bg-gradient-to-br from-[#0f172a] to-[#1e293b] p-8 rounded-3xl shadow-xl flex flex-col md:flex-row items-center justify-between gap-8 md:gap-4 relative overflow-hidden text-white">
            <div className="absolute top-0 right-0 p-10 opacity-5">
              <Crown className="w-64 h-64 rotate-12 text-white" />
            </div>
            <div className="relative z-10 space-y-2 text-center md:text-left flex-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-500/20 border border-blue-400/30 text-blue-300 rounded-full text-xs font-bold tracking-wide uppercase mb-2">
                <CheckCircle2 className="w-3.5 h-3.5" /> No Active Plan
              </div>
              <h3 className="text-2xl font-extrabold text-white">Get a Subscription</h3>
              <p className="text-sm font-medium text-slate-300 pt-2">
                Please subscribe to a plan to unlock all features.
              </p>
            </div>
            <div className="relative z-10 bg-white/10 backdrop-blur-md border border-white/10 p-6 rounded-2xl flex w-full min-w-0 flex-col items-center sm:w-auto sm:min-w-[240px]">
              <Link href="/super-admin/finance/subscriptions" className="w-full py-3 px-4 bg-white text-black rounded-xl font-bold shadow-md hover:scale-[1.02] transition-transform flex items-center justify-center gap-2">
                <Settings className="w-4 h-4" /> View Plans
              </Link>
            </div>
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
