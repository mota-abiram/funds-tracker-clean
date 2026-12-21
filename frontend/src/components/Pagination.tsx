import React from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";

export interface PaginationProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  itemName?: string;
  className?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions,
  itemName = "items",
  className = "",
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  if (totalItems === 0) return null;

  const startItem = (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, currentPage * pageSize);

  // Generate page numbers with intelligent truncation
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    const delta = 1;

    for (let i = 1; i <= totalPages; i++) {
      if (
        i === 1 ||
        i === totalPages ||
        (i >= currentPage - delta && i <= currentPage + delta)
      ) {
        pages.push(i);
      } else if (
        (i === currentPage - delta - 1 || i === currentPage + delta + 1) &&
        pages[pages.length - 1] !== "..."
      ) {
        pages.push("...");
      }
    }
    return pages;
  };

  return (
    <div
      className={`flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t-1.5 border-line text-xs ${className}`}
    >
      {/* Items range indicator */}
      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-sub font-medium text-center sm:text-left">
        <span>
          Showing <strong className="text-ink font-bold">{startItem}</strong> to{" "}
          <strong className="text-ink font-bold">{endItem}</strong> of{" "}
          <strong className="text-ink font-bold">{totalItems}</strong> {itemName}
        </span>

        {pageSizeOptions && onPageSizeChange && (
          <div className="flex items-center gap-1.5 ml-2 border-l border-line pl-3">
            <span className="text-sub text-[11px]">Per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                onPageChange(1);
              }}
              className="bg-white border-1.5 border-ink rounded px-1.5 py-0.5 text-xs font-semibold cursor-pointer outline-none hover:bg-off transition-colors"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Page navigation controls */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-1 font-semibold">
          {/* First Page */}
          <button
            type="button"
            onClick={() => onPageChange(1)}
            disabled={currentPage === 1}
            className="p-1.5 rounded border-1.5 border-ink bg-white text-ink hover:bg-brand disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors"
            title="First page"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>

          {/* Previous Page */}
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage === 1}
            className="p-1.5 rounded border-1.5 border-ink bg-white text-ink hover:bg-brand disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors"
            title="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          {/* Page numbers */}
          <div className="flex items-center space-x-1 px-1">
            {getPageNumbers().map((p, idx) =>
              p === "..." ? (
                <span key={`dots-${idx}`} className="px-1 text-muted select-none">
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  onClick={() => onPageChange(Number(p))}
                  className={`min-w-[28px] h-7 px-1.5 text-xs rounded border-1.5 transition-colors flex items-center justify-center font-bold ${
                    currentPage === p
                      ? "bg-brand text-ink border-ink shadow-[1px_1px_0px_#111827]"
                      : "bg-white text-ink border-line hover:border-ink hover:bg-off"
                  }`}
                >
                  {p}
                </button>
              )
            )}
          </div>

          {/* Next Page */}
          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage === totalPages}
            className="p-1.5 rounded border-1.5 border-ink bg-white text-ink hover:bg-brand disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors"
            title="Next page"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {/* Last Page */}
          <button
            type="button"
            onClick={() => onPageChange(totalPages)}
            disabled={currentPage === totalPages}
            className="p-1.5 rounded border-1.5 border-ink bg-white text-ink hover:bg-brand disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors"
            title="Last page"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

export default Pagination;

