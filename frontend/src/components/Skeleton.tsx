import React from "react";

export interface SkeletonProps {
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Base atomic Skeleton block with smooth pulse animation and rounded geometry.
 */
export const Skeleton: React.FC<SkeletonProps> = ({ className = "", style }) => {
  return (
    <div
      className={`skeleton-shimmer rounded ${className}`}
      style={style}
    />
  );
};

/**
 * Skeleton for individual StatBox inside SummaryBar
 */
export const StatBoxSkeleton: React.FC = () => {
  return (
    <div className="card p-5 flex items-center space-x-4 border-1.5 border-line">
      <Skeleton className="w-10 h-10 rounded-lg shrink-0" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-9 w-14" />
      </div>
    </div>
  );
};

/**
 * Skeleton for SummaryBar (4 KPI cards)
 */
export const SummaryBarSkeleton: React.FC = () => {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
      <StatBoxSkeleton />
      <StatBoxSkeleton />
      <StatBoxSkeleton />
      <StatBoxSkeleton />
    </div>
  );
};

/**
 * Skeleton for a single Client Card matching ClientCard.tsx layout exactly
 */
export const ClientCardSkeleton: React.FC = () => {
  return (
    <div className="card overflow-hidden flex flex-col justify-between border-1.5 border-line">
      <div className="p-5 flex-1">
        {/* Card Header: Client Name & Active Badge */}
        <div className="flex items-start justify-between mb-4">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-5 w-16 rounded" />
        </div>

        {/* Platform Section 1 (e.g. Google Ads) */}
        <div className="py-3 border-t-1.5 border-line">
          <div className="flex items-center justify-between mb-3">
            <Skeleton className="h-5 w-24 rounded" />
            <Skeleton className="h-5 w-20 rounded" />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <Skeleton className="h-3 w-14 mb-1.5" />
              <Skeleton className="h-5 w-18" />
            </div>
            <div>
              <Skeleton className="h-3 w-16 mb-1.5" />
              <Skeleton className="h-5 w-16" />
            </div>
            <div>
              <Skeleton className="h-3 w-16 mb-1.5" />
              <Skeleton className="h-5 w-18" />
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-4 w-14 rounded" />
          </div>
        </div>

        {/* Platform Section 2 (e.g. Meta Ads) */}
        <div className="py-3 border-t-1.5 border-line">
          <div className="flex items-center justify-between mb-3">
            <Skeleton className="h-5 w-20 rounded" />
            <Skeleton className="h-5 w-20 rounded" />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <Skeleton className="h-3 w-14 mb-1.5" />
              <Skeleton className="h-5 w-18" />
            </div>
            <div>
              <Skeleton className="h-3 w-16 mb-1.5" />
              <Skeleton className="h-5 w-16" />
            </div>
            <div>
              <Skeleton className="h-3 w-16 mb-1.5" />
              <Skeleton className="h-5 w-18" />
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-4 w-14 rounded" />
          </div>
        </div>
      </div>

      {/* Card Footer: View Details Link */}
      <div className="bg-off border-t-1.5 border-line px-5 py-3 flex justify-end items-center">
        <Skeleton className="h-4 w-28" />
      </div>
    </div>
  );
};

/**
 * Full page skeleton for the Home / Agency Funds Dashboard
 */
export const DashboardSkeleton: React.FC = () => {
  return (
    <div>
      {/* Title & Sync Action Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
        <div>
          <Skeleton className="h-9 w-72 mb-2" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <div className="flex items-center space-x-3">
          <Skeleton className="h-10 w-28 rounded-md" />
          <Skeleton className="h-10 w-36 rounded-md" />
        </div>
      </div>

      {/* Summary Analytics Bar */}
      <SummaryBarSkeleton />

      {/* Filter Tabs and Search Bar Skeleton */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-9 w-24 rounded-md" />
          <Skeleton className="h-9 w-24 rounded-md" />
          <Skeleton className="h-9 w-20 rounded-md" />
          <Skeleton className="h-9 w-20 rounded-md" />
          <Skeleton className="h-9 w-20 rounded-md" />
        </div>
        <Skeleton className="h-10 w-full md:w-72 rounded-md" />
      </div>

      {/* Grid of Client Card Skeletons */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <ClientCardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
};

/**
 * Full page skeleton for ClientDetail page
 */
export const ClientDetailSkeleton: React.FC = () => {
  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Action Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <Skeleton className="h-4 w-36 mb-3" />
          <div className="flex items-center space-x-3">
            <Skeleton className="h-9 w-60" />
            <Skeleton className="h-6 w-16 rounded" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Skeleton className="h-10 w-28 rounded-md" />
          <Skeleton className="h-10 w-32 rounded-md" />
          <Skeleton className="h-10 w-36 rounded-md" />
        </div>
      </div>

      {/* Platform Switcher Tabs */}
      <div className="flex space-x-2 border-b-1.5 border-line pb-3">
        <Skeleton className="h-9 w-24 rounded-md" />
        <Skeleton className="h-9 w-28 rounded-md" />
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>

      {/* 4 Metric KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card p-5 border-1.5 border-line space-y-3">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-9 w-32" />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </div>

      {/* Trend Chart Placeholder Card */}
      <div className="card p-6 border-1.5 border-line">
        <div className="flex justify-between items-center mb-6">
          <Skeleton className="h-5 w-44" />
          <div className="flex space-x-2">
            <Skeleton className="h-7 w-16 rounded" />
            <Skeleton className="h-7 w-16 rounded" />
            <Skeleton className="h-7 w-16 rounded" />
          </div>
        </div>
        {/* Simulated chart area */}
        <div className="h-64 w-full flex items-end justify-between gap-3 pt-6 pb-2 px-2 border-b-1.5 border-line">
          {Array.from({ length: 14 }).map((_, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
              <Skeleton
                className="w-full rounded-t"
                style={{ height: `${25 + ((i * 17) % 65)}%` }}
              />
              <Skeleton className="h-2.5 w-6" />
            </div>
          ))}
        </div>
      </div>

      {/* Campaign List Table Skeleton */}
      <div className="card p-6 border-1.5 border-line">
        <div className="flex justify-between items-center mb-4">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-6 gap-4 pb-2 border-b-1.5 border-line">
            <Skeleton className="h-3.5 w-28 col-span-2" />
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-3.5 w-16" />
          </div>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="grid grid-cols-6 gap-4 py-3 border-b border-line items-center">
              <Skeleton className="h-4 w-36 col-span-2" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-14" />
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-14" />
            </div>
          ))}
        </div>
      </div>

      {/* Payment History Table Skeleton */}
      <div className="card p-6 border-1.5 border-line">
        <div className="flex justify-between items-center mb-4">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-9 w-32 rounded-md" />
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-4 gap-4 pb-2 border-b-1.5 border-line">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3.5 w-28" />
          </div>
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="grid grid-cols-4 gap-4 py-3 border-b border-line items-center">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-32" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/**
 * Full page skeleton for Reports page
 */
export const ReportsSkeleton: React.FC = () => {
  return (
    <div className="space-y-6">
      {/* Header & Export CTA Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <Skeleton className="h-9 w-64 mb-2" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <div className="flex items-center space-x-3">
          <Skeleton className="h-10 w-36 rounded-md" />
          <Skeleton className="h-10 w-44 rounded-md" />
        </div>
      </div>

      {/* 4 Report Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card p-5 border-1.5 border-line space-y-2">
            <div className="flex justify-between items-center">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-5 w-5 rounded-full" />
            </div>
            <Skeleton className="h-9 w-16" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>

      {/* Chart & Distribution Card */}
      <div className="card p-6 border-1.5 border-line">
        <Skeleton className="h-5 w-56 mb-4" />
        <Skeleton className="h-44 w-full rounded" />
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col md:flex-row justify-between gap-4">
        <div className="flex gap-2">
          <Skeleton className="h-9 w-20 rounded-md" />
          <Skeleton className="h-9 w-24 rounded-md" />
          <Skeleton className="h-9 w-24 rounded-md" />
          <Skeleton className="h-9 w-24 rounded-md" />
        </div>
        <Skeleton className="h-10 w-64 rounded-md" />
      </div>

      {/* Client Report Row Items */}
      <div className="space-y-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card p-5 border-1.5 border-line flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div className="space-y-2">
              <div className="flex items-center space-x-3">
                <Skeleton className="h-6 w-44" />
                <Skeleton className="h-5 w-20 rounded" />
                <Skeleton className="h-5 w-16 rounded" />
              </div>
              <Skeleton className="h-4 w-72" />
            </div>
            <div className="flex items-center space-x-3">
              <Skeleton className="h-9 w-28 rounded-md" />
              <Skeleton className="h-9 w-36 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * Full page skeleton for Settings page
 */
export const SettingsSkeleton: React.FC = () => {
  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <Skeleton className="h-9 w-52 mb-2" />
        <Skeleton className="h-4 w-80" />
      </div>

      {/* Migration / Supabase Diagnostics Card */}
      <div className="card p-6 border-1.5 border-line space-y-4">
        <div className="flex justify-between items-center">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-6 w-20 rounded" />
        </div>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-10 w-44 rounded-md" />
      </div>

      {/* Client Configuration Form Card */}
      <div className="card p-6 border-1.5 border-line space-y-4">
        <Skeleton className="h-6 w-40 mb-2" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Skeleton className="h-3 w-24 mb-1.5" />
            <Skeleton className="h-10 w-full rounded-md" />
          </div>
          <div>
            <Skeleton className="h-3 w-28 mb-1.5" />
            <Skeleton className="h-10 w-full rounded-md" />
          </div>
          <div>
            <Skeleton className="h-3 w-32 mb-1.5" />
            <Skeleton className="h-10 w-full rounded-md" />
          </div>
          <div>
            <Skeleton className="h-3 w-32 mb-1.5" />
            <Skeleton className="h-10 w-full rounded-md" />
          </div>
        </div>
        <Skeleton className="h-10 w-36 rounded-md" />
      </div>

      {/* Configured Clients Table */}
      <div className="card p-6 border-1.5 border-line space-y-4">
        <Skeleton className="h-6 w-44" />
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex justify-between items-center py-3 border-b border-line">
              <div className="space-y-1">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-3 w-60" />
              </div>
              <div className="flex space-x-2">
                <Skeleton className="h-8 w-16 rounded" />
                <Skeleton className="h-8 w-16 rounded" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default Skeleton;
