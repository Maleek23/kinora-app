import { Link } from "wouter";

export function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="footer-instrument">
      <div className="footer-instrument-inner">
        <span className="studio-mark">Kinora</span>
        <nav aria-label="Footer">
          <Link href="/lab">Develop</Link>
          <Link href="/studio">Look Lab</Link>
          <Link href="/looks">Looks</Link>
          <Link href="/guides">Guides</Link>
          <Link href="/technical" data-testid="link-technical">Technical</Link>
          <Link href="/upgrade">Plans</Link>
          <Link href="/about" data-testid="link-about">
            About
          </Link>
          <Link href="/help" data-testid="link-help">
            Help
          </Link>
          <Link href="/privacy" data-testid="link-privacy">
            Privacy
          </Link>
          <Link href="/terms" data-testid="link-terms">
            Terms
          </Link>
          <Link href="/refunds" data-testid="link-refunds">Refunds</Link>
        </nav>
        <span className="studio-meta">
          {/* TODO(legal): replace "Kinora" with the confirmed legal entity name */}
          © {currentYear} Kinora · Film data:{" "}
          <a href="https://github.com/JanLohse/spectral_film_lut" target="_blank" rel="noopener noreferrer">spectral_film_lut</a> (MIT) · Sample frames:{" "}
          <a href="https://mango.blender.org/" target="_blank" rel="noopener noreferrer">Tears of Steel</a> (CC BY 3.0) · Photos: <a href="https://raw.pixls.us/" target="_blank" rel="noopener noreferrer">raw.pixls.us</a> (CC0) and Wikimedia Commons (CC0 / CC BY, credited on the home page)
        </span>
      </div>
    </footer>
  );
}
