import { Link } from "wouter";

/** Not found: the same page header and buttons as the rest of Kinora, no alarm colours. */
export default function NotFound() {
  return (
    <main className="min-h-[70vh] w-full flex items-center justify-center px-4 py-16">
      <div className="max-w-md text-center">
        <p className="k-eyebrow">404</p>
        <h1 className="k-title mt-3">Page not found</h1>
        <p className="k-lede mx-auto">This page doesn't exist or has moved. The film lab is still where you left it.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/" className="k-btn" data-testid="button-home">Go to Home</Link>
          <Link href="/develop" className="k-btn-line">Develop a photo</Link>
        </div>
      </div>
    </main>
  );
}
