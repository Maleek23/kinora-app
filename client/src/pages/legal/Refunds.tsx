import { Link } from "wouter";
import { LegalDraftNotice } from "@/components/legal/LegalDraftNotice";
import { LegalSection } from "@/components/legal/LegalSection";

export default function Refunds() {
  return (
    <div className="container mx-auto max-w-3xl px-4 py-12">
      <div className="k-page-head">
        <p className="k-eyebrow">Kinora · legal</p>
        <h1 className="k-title">Refund policy</h1>
        <p className="k-lede">Draft of 8 November 2026. If Kinora isn't right for you, here is how to get your money back.</p>
      </div>
      <LegalDraftNotice />
      <div className="mt-6 space-y-6">
        <LegalSection title="Plans bought on the web">
          <ul>
            <li><strong>New subscriptions:</strong> ask within 14 days of your first payment on a plan and we refund it in full. One refund per person.</li>
            <li><strong>Renewals:</strong> cancel any time to stop the next renewal. We don't refund part-used months. If a yearly plan renewed and you didn't mean to keep it, ask within 7 days of the renewal and we refund it.</li>
            <li><strong>Technical problems:</strong> if a paid feature doesn't work on your device and we can't fix it, we refund the affected period.</li>
          </ul>
        </LegalSection>
        <LegalSection title="Packs and the Founder lifetime offer">
          <p>Refundable within 14 days if you haven't downloaded the pack files. After a download, we'll still help if a pack doesn't work as described in your editor.</p>
        </LegalSection>
        <LegalSection title="Purchases in the iPhone app">
          <p>Apple handles billing for purchases made in the app. Request a refund from Apple at reportaproblem.apple.com. We can't refund App Store purchases ourselves.</p>
        </LegalSection>
        <LegalSection title="Customers in the EU and UK">
          <p>You have a 14-day right to withdraw from purchases made at a distance. For digital content you download straight away, checkout asks you to agree that it is supplied immediately, and the withdrawal right ends once the download starts. Your other legal rights are not affected.</p>
        </LegalSection>
        <LegalSection title="How to ask">
          <p>To cancel, use <b>Manage billing</b> in <Link href="/settings">Settings</Link>: you keep your plan to the end of the period you paid for. To ask for a refund, or if Manage billing doesn't work for you, email us from the address on your account (see <Link href="/help#contact">Help</Link>). Refunds go back to the original card, usually within 5–10 business days.</p>
        </LegalSection>
      </div>
    </div>
  );
}
