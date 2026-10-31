"use client";

import clsx from "clsx";
import { ChevronDown, FileCheck2 } from "lucide-react";
import { useState } from "react";

// What to upload, where to get it, and what makes a plan trace well. Shown next to both upload spots.

export default function FloorPlanTips({ compact, className }: { compact?: boolean; className?: string }) {
  const [open, setOpen] = useState(!compact);
  return (
    <div className={clsx("rounded-xl bg-stone-50 text-[12px] leading-relaxed text-stone-600 ring-1 ring-stone-200/70", className)}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <FileCheck2 size={14} className="shrink-0 text-teal-700" />
        <span className="flex-1 font-medium text-stone-800">Which floor plan to upload</span>
        <ChevronDown size={14} className={clsx("shrink-0 text-stone-400 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-2 border-t border-stone-200/70 px-3 pb-3 pt-2">
          <p>
            <span className="font-medium text-stone-800">Best:</span> HDB&apos;s unit floor plan PDF, the sheet with dimensions in mm and structural walls shaded black. Get it from the{" "}
            <a href="https://homes.hdb.gov.sg/" target="_blank" rel="noreferrer" className="font-medium text-teal-700 underline-offset-2 hover:underline">
              HDB Flat Portal
            </a>{" "}
            (My Flat → your unit&apos;s floor plan) or from your BTO booking documents.
          </p>
          <p>
            <span className="font-medium text-stone-800">Also works:</span> a brochure plan or a photo of a printed plan. You&apos;ll need one real measurement to set the scale, and furniture drawings make auto-detect less accurate.
          </p>
          <ul className="list-disc space-y-0.5 pl-4">
            <li>PNG, JPG or PDF (first page only), one flat per file.</li>
            <li>Straight-on view, walls clearly darker than the background, cropped to the plan if you can.</li>
            <li>At least 1,000 px across for images; HDB PDFs are always sharp.</li>
            <li>Stays on this computer. Nothing is uploaded anywhere unless you use AI auto-detect.</li>
          </ul>
        </div>
      )}
    </div>
  );
}
