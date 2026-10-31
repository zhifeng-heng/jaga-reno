"use client";

import { useEffect } from "react";
import { useStore } from "@/lib/store";

// Shown instead of a blank page when something in the editor throws. Offers a way back to the project
// list so one broken project can't lock the whole app.

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const backToProjects = () => {
    try {
      useStore.setState({ activeProjectId: null, selection: null, past: [], future: [] });
    } catch {
      // store may be unusable; the reload below still helps
    }
    reset();
  };
  return (
    <div className="grid min-h-screen place-items-center bg-[#f7f6f3] p-6 text-stone-800">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
        <h1 className="text-lg font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-600">
          The editor hit an error it couldn&apos;t recover from. Your projects are saved on this device; going back to the project list usually fixes it.
        </p>
        <details className="mt-3 text-xs text-stone-500">
          <summary className="cursor-pointer">Details</summary>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2">{error.message}</pre>
        </details>
        <div className="mt-4 flex gap-2">
          <button onClick={backToProjects} className="rounded-lg bg-stone-900 px-3 py-2 text-sm font-medium text-white hover:bg-stone-700">
            Back to projects
          </button>
          <button onClick={() => location.reload()} className="rounded-lg px-3 py-2 text-sm font-medium text-stone-700 ring-1 ring-stone-200 hover:bg-stone-50">
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}
