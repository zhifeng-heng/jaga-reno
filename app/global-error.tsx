"use client";

// Last-resort error screen (used when even the root layout fails to render).
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 32, color: "#292524", background: "#f7f6f3" }}>
        <h1 style={{ fontSize: 18 }}>Reno Studio couldn&apos;t start</h1>
        <p style={{ color: "#57534e", maxWidth: 480, lineHeight: 1.5 }}>Your projects are saved on this device. Reloading usually fixes this.</p>
        <pre style={{ fontSize: 12, color: "#78716c", whiteSpace: "pre-wrap" }}>{error.message}</pre>
        <button onClick={() => location.reload()} style={{ padding: "8px 14px", borderRadius: 8, background: "#1c1917", color: "#fff", border: 0 }}>
          Reload
        </button>
      </body>
    </html>
  );
}
