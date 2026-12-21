import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, ExternalLink } from "lucide-react";
import { googleBillingUrl, metaBillingUrl } from "../lib/adAccountLinks";

interface AddBudgetMenuProps {
  googleAdsCustomerId?: string;
  metaAdAccountIds?: string[];
  className?: string;
}

const BTN =
  "inline-flex items-center text-[11px] font-semibold uppercase tracking-6 px-2.5 py-1.5 border-1.5 border-ink rounded-md bg-brand text-ink hover:opacity-90 cursor-pointer";

/**
 * Single "+ Add Budget" button that opens the client's ad-account billing page in a new tab.
 * One connected platform: goes straight there. Both: click shows a Google / Meta choice.
 */
export const AddBudgetMenu: React.FC<AddBudgetMenuProps> = ({ googleAdsCustomerId, metaAdAccountIds, className = "" }) => {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const google = googleBillingUrl(googleAdsCustomerId);
  const meta = metaBillingUrl(metaAdAccountIds);

  const go = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
    setOpen(false);
  };

  const handleClick = () => {
    if (google && meta) {
      const r = btnRef.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 4, left: Math.max(8, r.right - 176) });
      setOpen((v) => !v);
    }
    else if (google) go(google);
    else if (meta) go(meta);
  };

  const disabled = !google && !meta;

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={handleClick}
        disabled={disabled}
        title={disabled ? "No Google or Meta ad account connected" : "Open the ad account billing page to add funds"}
        className={`${BTN} ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
      >
        <Plus className="w-3 h-3 mr-1" /> Add Funds
      </button>
      {open &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[90]" onClick={() => setOpen(false)} />
            <div
              style={{ top: pos.top, left: pos.left }}
              className="fixed z-[100] w-44 bg-white border-1.5 border-ink rounded-md shadow-[2px_2px_0px_#111827] overflow-hidden"
            >
              <button type="button" onClick={() => go(google!)} className="w-full text-left px-3 py-2 text-xs font-semibold hover:bg-brand flex items-center justify-between">
                Google Ads <ExternalLink className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => go(meta!)} className="w-full text-left px-3 py-2 text-xs font-semibold hover:bg-meta hover:text-white flex items-center justify-between border-t border-line">
                Meta Ads <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          </>,
          document.body
        )}
    </div>
  );
};

export default AddBudgetMenu;
