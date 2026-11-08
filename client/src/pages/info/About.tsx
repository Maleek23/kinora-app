import { Link } from "wouter";
import { Footer } from "@/components/layout/Footer";
import { useSupportEmail } from "@/hooks/use-support-email";
import { NAV } from "@/components/layout/nav-items";

// TODO(legal): confirm the legal entity that publishes Kinora and name it here and in Privacy.
export default function About() {
  const supportEmail = useSupportEmail();
  return (
    <div className="min-h-screen relative">
      <div className="container mx-auto px-4 py-20 max-w-3xl relative z-10">
        <header className="k-page-head">
          <p className="k-eyebrow">About</p>
          <h1 className="k-title">Kinora is a film lab for the photos and clips you already shoot.</h1>
          <p className="k-lede">
            Develop a photo through a film look, shoot with the look live, match a look from reference frames, then take it
            to Resolve, Premiere, CapCut and the rest as a LUT.
          </p>
        </header>

        <div className="grid gap-10">
          <section className="grid gap-3" aria-labelledby="about-why">
            <h2 id="about-why" className="k-section-title">Why it exists</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Film looks usually arrive as a preset that flattens every photo the same way. Kinora models the film itself:
              the negative, the print it was timed onto, the grain and halation. So a look reads right on a lamp-lit street at
              night and on a beach at noon, and you can see why it looks the way it does.
            </p>
          </section>

          <section className="grid gap-3" aria-labelledby="about-how">
            <h2 id="about-how" className="k-section-title">How it works</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              The colour pipeline is documented in plain words in{" "}
              <Link href="/guides?tab=learn" className="underline underline-offset-4">How Kinora works</Link> and in detail on the{" "}
              <Link href="/technical" className="underline underline-offset-4">technical page</Link>. Develop and Shoot run in your
              browser, and your photos stay on your device unless you export them.
            </p>
          </section>

          <section className="grid gap-3" aria-labelledby="about-values">
            <h2 id="about-values" className="k-section-title">What we care about</h2>
            <ul className="grid gap-3 text-sm leading-relaxed text-muted-foreground">
              <li><b className="font-medium text-foreground">Measured.</b> Looks are checked against real film data, and the failures are on purpose.</li>
              <li><b className="font-medium text-foreground">Generous.</b> You can develop photos for free. Plans pay for the heavy lifting, not for basics.</li>
              <li><b className="font-medium text-foreground">Private.</b> Your photos are yours. We don't use your work for marketing and we don't sell data.</li>
            </ul>
          </section>

          <section className="grid gap-3" aria-labelledby="about-contact">
            <h2 id="about-contact" className="k-section-title">Get in touch</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Email <a href={`mailto:${supportEmail}`} className="underline underline-offset-4">{supportEmail}</a>, or start with the{" "}
              <Link href={NAV.help.href} className="underline underline-offset-4">help centre</Link>.
            </p>
          </section>
        </div>
      </div>

      <Footer />
    </div>
  );
}
